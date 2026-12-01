// 实验室与创建申请、开放配置、占用与临时关闭路由
const express = require('express');
const crypto = require('crypto');
const { db } = require('./db');
const config = require('./config');
const { err, nowISO, hasRole, isLabAdmin, adminLabIds, audit, notify, openWindow, overlaps, refreshReservation } = require('./helpers');
const { authRequired, requireRole } = require('./auth');
const router = express.Router();

function labView(l, user) {
  const admins = db.prepare('SELECT user_id FROM lab_admins WHERE lab_id=?').all(l.id).map(r => r.user_id);
  return { id: l.id, name: l.name, type: l.type, location: l.location, capacity: l.capacity, purpose: l.purpose, instructions: l.instructions, published: !!l.published, adminIds: admins, sourceApplicationId: l.source_application_id };
}
function canManageLab(user, labId) { return isLabAdmin(user.id, labId); }

// GET /api/labs 筛选：name/type/location/people + date/start/end 仅可申请
router.get('/labs', authRequired, (req, res) => {
  const { name = '', type = '', location = '', people = '', date = '', start = '', end = '', onlyAvailable = '' } = req.query;
  let labs = db.prepare('SELECT * FROM labs ORDER BY id').all();
  // 非管理员仅见已发布；管理员见负责实验室全部 + 其他已发布；超管见全部
  const myLabs = new Set(adminLabIds(req.user.id));
  if (!hasRole(req.user, 'super_admin')) labs = labs.filter(l => l.published || myLabs.has(l.id));
  if (name) labs = labs.filter(l => l.name.includes(name));
  if (type) labs = labs.filter(l => l.type === type);
  if (location) labs = labs.filter(l => l.location.includes(location));
  if (people) { const p = Number(people); if (p > 0) labs = labs.filter(l => l.capacity >= p); }
  let result = labs.map(l => labView(l, req.user));
  if (date && start && end) {
    const sISO = `${date}T${start}:00`, eISO = `${date}T${end}:00`;
    const { isWithinOpen, hardConflict } = require('./helpers');
    result = result.map(v => {
      const avail = v.published && isWithinOpen(v.id, sISO, eISO) && !hardConflict(v.id, sISO, eISO);
      return { ...v, availability: avail ? '可申请' : '不可申请' };
    });
    if (onlyAvailable === '1' || onlyAvailable === 'true') result = result.filter(v => v.availability === '可申请');
  }
  res.json({ items: result });
});
router.get('/labs/:id', authRequired, (req, res) => {
  const l = db.prepare('SELECT * FROM labs WHERE id=?').get(req.params.id);
  if (!l) return err(res, 404, '实验室不存在');
  if (!l.published && !hasRole(req.user, 'super_admin') && !canManageLab(req.user, l.id)) return err(res, 403, '无权限查看未发布实验室');
  const rules = db.prepare('SELECT * FROM open_rules WHERE lab_id=? ORDER BY weekday').all(l.id);
  res.json({ ...labView(l, req.user), openRules: rules });
});
// 时段状态：按 slotMinutes 切分，状态优先级 停用>已占用>未开放>暂不可约>可申请（PRD §4.4）
router.get('/labs/:id/slots', authRequired, (req, res) => {
  const l = db.prepare('SELECT * FROM labs WHERE id=?').get(req.params.id);
  if (!l) return err(res, 404, '实验室不存在');
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const win = openWindow(l.id, date);
  const slots = [];
  const approved = db.prepare("SELECT * FROM reservations WHERE lab_id=? AND status='已通过'").all(l.id).map(refreshReservation).filter(r => r.status === '已通过');
  const occs = db.prepare('SELECT * FROM occupancies WHERE lab_id=? AND active=1').all(l.id);
  const pendingCount = {};
  const pendings = db.prepare("SELECT * FROM reservations WHERE lab_id=? AND status='待审核'").all(l.id).map(refreshReservation).filter(r => r.status === '待审核');
  const isManager = canManageLab(req.user, l.id);
  for (let m = 8 * 60; m < 22 * 60; m += config.slotMinutes) {
    const hh = String(Math.floor(m / 60)).padStart(2, '0'), mm = String(m % 60).padStart(2, '0');
    const eMin = m + config.slotMinutes;
    const eh = String(Math.floor(eMin / 60)).padStart(2, '0'), em = String(eMin % 60).padStart(2, '0');
    const sISO = `${date}T${hh}:${mm}:00`, eISO = `${date}T${eh}:${em}:00`;
    let status = '可申请';
    if (!win || m < Number(win.start.slice(0,2))*60+Number(win.start.slice(3,5)) || eMin > Number(win.end.slice(0,2))*60+Number(win.end.slice(3,5))) status = '未开放';
    else if (occs.some(o => (o.kind === 'maintenance' || o.kind === 'closure') && overlaps(sISO, eISO, o.start_at, o.end_at))) status = '停用';
    else if (approved.some(r => overlaps(sISO, eISO, r.start_at, r.end_at)) || occs.some(o => o.kind === 'teaching' && overlaps(sISO, eISO, o.start_at, o.end_at))) status = '已占用';
    else {
      const sDate = new Date(sISO);
      if ((sDate - new Date()) < config.advanceHours * 3600e3) status = '暂不可约';
    }
    const pc = pendings.filter(r => overlaps(sISO, eISO, r.start_at, r.end_at)).length;
    const slot = { start: `${hh}:${mm}`, end: `${eh}:${em}`, status };
    if (isManager) slot.pendingCount = pc; // 普通查询者不展示申请人数
    slots.push(slot);
  }
  res.json({ date, labId: l.id, slots });
});
// 创建申请
router.post('/lab-applications', authRequired, requireRole('teacher'), (req, res) => {
  const { name, type, location, capacity, purpose } = req.body || {};
  if (!name || !location || !capacity) return err(res, 400, '名称、位置、容量必填');
  if (!['教学实验室','科研实验室'].includes(type)) return err(res, 400, '实验室属性须为教学实验室或科研实验室');
  if (!Number.isInteger(Number(capacity)) || Number(capacity) <= 0) return err(res, 400, '容量须为正整数');
  const info = db.prepare('INSERT INTO lab_applications(applicant_id,name,type,location,capacity,purpose,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(req.user.id, name, type, location, Number(capacity), purpose || '', nowISO());
  const id = Number(info.lastInsertRowid);
  audit(req.user.id, null, 'lab_application_create', 'lab_application', id, name);
  // 通知院长
  db.prepare("SELECT id FROM users WHERE roles LIKE '%dean%'").all().forEach(d => notify(d.id, `labapp-new-${id}`, '新实验室创建申请', `申请 #${id}：${name}`, 'lab_application', id));
  res.status(201).json({ id, status: 'pending' });
});
router.get('/lab-applications/mine', authRequired, (req, res) => {
  res.json({ items: db.prepare('SELECT * FROM lab_applications WHERE applicant_id=? ORDER BY id DESC').all(req.user.id) });
});
router.get('/lab-applications/pending', authRequired, requireRole('dean'), (req, res) => {
  res.json({ items: db.prepare("SELECT a.*, u.display_name AS applicant_name FROM lab_applications a JOIN users u ON u.id=a.applicant_id WHERE a.status='pending' ORDER BY a.id").all() });
});
router.get('/lab-applications', authRequired, (req, res) => {
  if (hasRole(req.user, 'dean')) return res.json({ items: db.prepare('SELECT a.*, u.display_name AS applicant_name FROM lab_applications a JOIN users u ON u.id=a.applicant_id ORDER BY a.id DESC').all() });
  return res.json({ items: db.prepare('SELECT * FROM lab_applications WHERE applicant_id=? ORDER BY id DESC').all(req.user.id) });
});
router.post('/lab-applications/:id/review', authRequired, requireRole('dean'), (req, res) => {
  const app = db.prepare('SELECT * FROM lab_applications WHERE id=?').get(req.params.id);
  if (!app) return err(res, 404, '申请不存在');
  if (app.applicant_id === req.user.id) { audit(req.user.id, null, 'lab_application_review_denied_self', 'lab_application', app.id, '禁止审批本人申请'); return err(res, 403, '禁止审批本人提交的申请'); }
  const { decision, reason } = req.body || {};
  if (app.status !== 'pending') {
    // 重复审批幂等：已通过返回原档案
    if (app.status === 'approved') return res.json({ id: app.id, status: 'approved', createdLabId: app.created_lab_id, message: '已处理' });
    return err(res, 409, '申请已处理，请刷新');
  }
  if (decision === 'reject') {
    if (!reason || !String(reason).trim()) return err(res, 400, '驳回须填写原因');
    db.prepare("UPDATE lab_applications SET status='rejected', reviewer_id=?, review_reason=?, reviewed_at=? WHERE id=?").run(req.user.id, String(reason).trim(), nowISO(), app.id);
    notify(app.applicant_id, `labapp-reject-${app.id}`, '实验室创建申请已驳回', String(reason).trim(), 'lab_application', app.id);
    audit(req.user.id, null, 'lab_application_reject', 'lab_application', app.id, String(reason).trim());
    return res.json({ id: app.id, status: 'rejected' });
  }
  if (decision !== 'approve') return err(res, 400, 'decision 须为 approve 或 reject');
  const info = db.prepare('INSERT INTO labs(name,type,location,capacity,purpose,published,source_application_id,updated_by,updated_at) VALUES(?,?,?,?,?,0,?,?,?)')
    .run(app.name, app.type, app.location, app.capacity, app.purpose, app.id, req.user.id, nowISO());
  const labId = Number(info.lastInsertRowid);
  db.prepare("UPDATE lab_applications SET status='approved', reviewer_id=?, reviewed_at=?, created_lab_id=? WHERE id=?").run(req.user.id, nowISO(), labId, app.id);
  notify(app.applicant_id, `labapp-approve-${app.id}`, '实验室创建申请已通过', `已生成未发布档案 #${labId}`, 'lab_application', app.id);
  audit(req.user.id, labId, 'lab_application_approve', 'lab_application', app.id, `生成档案 ${labId}`);
  res.json({ id: app.id, status: 'approved', createdLabId: labId });
});
// 档案维护/发布/下架
router.put('/labs/:id', authRequired, (req, res) => {
  const l = db.prepare('SELECT * FROM labs WHERE id=?').get(req.params.id);
  if (!l) return err(res, 404, '实验室不存在');
  if (!canManageLab(req.user, l.id)) { audit(req.user.id, l.id, 'lab_update_denied', 'lab', l.id, '无管理范围'); return err(res, 403, '无该实验室管理权限'); }
  const { name, type, location, capacity, purpose, instructions } = req.body || {};
  if (type && !['教学实验室','科研实验室'].includes(type)) return err(res, 400, '属性无效');
  if (capacity !== undefined) {
    const cap = Number(capacity);
    const bad = db.prepare("SELECT * FROM reservations WHERE lab_id=? AND status='已通过' AND start_at>? AND people>?").all(l.id, nowISO(), cap);
    if (bad.length) return err(res, 409, `容量下调影响 ${bad.length} 条未来预约，请先处理`);
  }
  db.prepare('UPDATE labs SET name=?,type=?,location=?,capacity=?,purpose=?,instructions=?,updated_by=?,updated_at=? WHERE id=?')
    .run(name ?? l.name, type ?? l.type, location ?? l.location, capacity !== undefined ? Number(capacity) : l.capacity, purpose ?? l.purpose, instructions ?? l.instructions, req.user.id, nowISO(), l.id);
  audit(req.user.id, l.id, 'lab_update', 'lab', l.id, '档案更新');
  res.json(labView(db.prepare('SELECT * FROM labs WHERE id=?').get(l.id), req.user));
});
router.post('/labs/:id/publish', authRequired, (req, res) => {
  const l = db.prepare('SELECT * FROM labs WHERE id=?').get(req.params.id);
  if (!l) return err(res, 404, '实验室不存在');
  if (!canManageLab(req.user, l.id)) return err(res, 403, '无该实验室管理权限');
  if (!l.name || !l.type || !l.location || !l.capacity) return err(res, 400, '档案必填项不完整');
  const adminCount = db.prepare('SELECT COUNT(*) c FROM lab_admins WHERE lab_id=?').get(l.id).c;
  if (!adminCount) return err(res, 400, '至少需一名有效二级管理员');
  const ruleCount = db.prepare('SELECT COUNT(*) c FROM open_rules WHERE lab_id=?').get(l.id).c;
  if (!ruleCount) return err(res, 400, '须先配置开放规则');
  db.prepare('UPDATE labs SET published=1, updated_at=? WHERE id=?').run(nowISO(), l.id);
  audit(req.user.id, l.id, 'lab_publish', 'lab', l.id, '发布');
  res.json({ id: l.id, published: true });
});
router.post('/labs/:id/offline', authRequired, (req, res) => {
  const l = db.prepare('SELECT * FROM labs WHERE id=?').get(req.params.id);
  if (!l) return err(res, 404, '实验室不存在');
  if (!canManageLab(req.user, l.id)) return err(res, 403, '无该实验室管理权限');
  const future = db.prepare("SELECT * FROM reservations WHERE lab_id=? AND status IN ('待审核','已通过') AND end_at>?").all(l.id, nowISO());
  if (future.length) return res.status(409).json({ error: 409, message: `有 ${future.length} 条未来有效/在审预约，请先处理`, affected: future.map(r => r.id) });
  db.prepare('UPDATE labs SET published=0, updated_at=? WHERE id=?').run(nowISO(), l.id);
  audit(req.user.id, l.id, 'lab_offline', 'lab', l.id, '下架');
  res.json({ id: l.id, published: false });
});
// 开放规则/例外/占用
router.get('/labs/:id/open-rules', authRequired, (req, res) => res.json({ items: db.prepare('SELECT * FROM open_rules WHERE lab_id=? ORDER BY weekday').all(req.params.id) }));
router.post('/labs/:id/open-rules', authRequired, (req, res) => {
  if (!canManageLab(req.user, Number(req.params.id))) return err(res, 403, '无该实验室管理权限');
  const { weekday, startTime, endTime } = req.body || {};
  if (weekday === undefined || !startTime || !endTime || startTime >= endTime) return err(res, 400, '开放规则参数无效');
  const info = db.prepare('INSERT INTO open_rules(lab_id,weekday,start_time,end_time) VALUES(?,?,?,?)').run(req.params.id, weekday, startTime, endTime);
  audit(req.user.id, Number(req.params.id), 'open_rule_create', 'open_rule', Number(info.lastInsertRowid), `${weekday} ${startTime}-${endTime}`);
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});
router.delete('/labs/:id/open-rules/:ruleId', authRequired, (req, res) => {
  if (!canManageLab(req.user, Number(req.params.id))) return err(res, 403, '无该实验室管理权限');
  db.prepare('DELETE FROM open_rules WHERE id=? AND lab_id=?').run(req.params.ruleId, req.params.id);
  res.json({ ok: true });
});
router.get('/labs/:id/exceptions', authRequired, (req, res) => res.json({ items: db.prepare('SELECT * FROM date_exceptions WHERE lab_id=? ORDER BY date').all(req.params.id) }));
router.post('/labs/:id/exceptions', authRequired, (req, res) => {
  if (!canManageLab(req.user, Number(req.params.id))) return err(res, 403, '无该实验室管理权限');
  const { date, closed, startTime, endTime, reason } = req.body || {};
  if (!date) return err(res, 400, '日期必填');
  // 整日关闭若影响未来已通过预约则阻止（A19）
  if (closed && !startTime) {
    const bad = db.prepare("SELECT * FROM reservations WHERE lab_id=? AND status='已通过' AND substr(start_at,1,10)=?").all(req.params.id, date);
    if (bad.length) return res.status(409).json({ error: 409, message: '该日有已通过预约，请先处理', affected: bad.map(r => r.id) });
  }
  const info = db.prepare('INSERT INTO date_exceptions(lab_id,date,closed,start_time,end_time,reason) VALUES(?,?,?,?,?,?)').run(req.params.id, date, closed ? 1 : 0, startTime || null, endTime || null, reason || '');
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});
router.get('/labs/:id/occupancies', authRequired, (req, res) => res.json({ items: db.prepare('SELECT * FROM occupancies WHERE lab_id=? ORDER BY start_at').all(req.params.id) }));
router.post('/labs/:id/occupancies', authRequired, (req, res) => {
  const labId = Number(req.params.id);
  if (!canManageLab(req.user, labId)) return err(res, 403, '无该实验室管理权限');
  const { kind, startAt, endAt, reason } = req.body || {};
  if (!['teaching','maintenance'].includes(kind)) return err(res, 400, 'kind 须为 teaching 或 maintenance（关闭走 closure 接口）');
  if (!startAt || !endAt || startAt >= endAt) return err(res, 400, '占用时间无效');
  const { hardConflict } = require('./helpers');
  const c = hardConflict(labId, startAt, endAt);
  if (c) return err(res, 409, '与已有硬占用冲突，无法登记');
  const info = db.prepare('INSERT INTO occupancies(lab_id,kind,start_at,end_at,reason,created_by,created_at) VALUES(?,?,?,?,?,?,?)').run(labId, kind, startAt, endAt, reason || '', req.user.id, nowISO());
  audit(req.user.id, labId, 'occupancy_create', 'occupancy', Number(info.lastInsertRowid), kind);
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});
router.delete('/labs/:id/occupancies/:occId', authRequired, (req, res) => {
  if (!canManageLab(req.user, Number(req.params.id))) return err(res, 403, '无该实验室管理权限');
  db.prepare('UPDATE occupancies SET active=0 WHERE id=? AND lab_id=?').run(req.params.occId, req.params.id);
  res.json({ ok: true });
});
// 临时关闭 preview/confirm
function closureAffected(labId, startAt, endAt) {
  const all = db.prepare("SELECT * FROM reservations WHERE lab_id=? AND status IN ('待审核','已通过')").all(labId).map(refreshReservation);
  const resAffected = all.filter(r => overlaps(startAt, endAt, r.start_at, r.end_at));
  const occAffected = db.prepare("SELECT * FROM occupancies WHERE lab_id=? AND active=1 AND kind='teaching'").all(labId).filter(o => overlaps(startAt, endAt, o.start_at, o.end_at));
  return { reservations: resAffected, occupancies: occAffected };
}
function closureHash(affected) { return crypto.createHash('sha256').update(JSON.stringify(affected.reservations.map(r => r.id + r.status).sort())).digest('hex'); }
router.post('/labs/:id/closure/preview', authRequired, (req, res) => {
  const labId = Number(req.params.id);
  if (!canManageLab(req.user, labId)) return err(res, 403, '无该实验室管理权限');
  const { startAt, endAt } = req.body || {};
  if (!startAt || !endAt || startAt >= endAt) return err(res, 400, '关闭时间无效');
  const affected = closureAffected(labId, startAt, endAt);
  res.json({ affectedReservations: affected.reservations, affectedOccupancies: affected.occupancies, previewHash: closureHash(affected) });
});
router.post('/labs/:id/closure/confirm', authRequired, (req, res) => {
  const labId = Number(req.params.id);
  if (!canManageLab(req.user, labId)) return err(res, 403, '无该实验室管理权限');
  const { startAt, endAt, reason, previewHash } = req.body || {};
  if (!startAt || !endAt || startAt >= endAt) return err(res, 400, '关闭时间无效');
  if (!reason || !String(reason).trim()) return err(res, 400, '关闭原因必填');
  const affected = closureAffected(labId, startAt, endAt);
  if (previewHash && previewHash !== closureHash(affected)) {
    return res.status(409).json({ error: 409, message: '影响名单已变化，请重新确认', affectedReservations: affected.reservations, affectedOccupancies: affected.occupancies, previewHash: closureHash(affected) });
  }
  const now = nowISO();
  const info = db.prepare('INSERT INTO occupancies(lab_id,kind,start_at,end_at,reason,created_by,created_at) VALUES(?,?,?,?,?,?,?)').run(labId, 'closure', startAt, endAt, String(reason).trim(), req.user.id, now);
  const occId = Number(info.lastInsertRowid);
  for (const r of affected.reservations) {
    if (r.status === '已通过' && r.start_at <= now && now < r.end_at) {
      db.prepare("UPDATE reservations SET status='待使用确认', result_reason='临时关闭提前终止', updated_at=? WHERE id=?").run(now, r.id);
      notify(r.applicant_id, `closure-early-${occId}-${r.id}`, '预约因关闭提前终止', String(reason).trim(), 'reservation', r.id);
    } else {
      db.prepare("UPDATE reservations SET status='已取消', result_reason=?, updated_at=? WHERE id=?").run('临时关闭：' + String(reason).trim(), now, r.id);
      notify(r.applicant_id, `closure-cancel-${occId}-${r.id}`, '预约因临时关闭取消', String(reason).trim(), 'reservation', r.id);
    }
    // 同步取消关联待审改期
    db.prepare("UPDATE reservations SET status='已取消', result_reason='原预约因关闭取消', updated_at=? WHERE original_id=? AND status='待审核'").run(now, r.id);
  }
  audit(req.user.id, labId, 'closure_confirm', 'occupancy', occId, String(reason).trim());
  res.json({ occupancyId: occId, affectedCount: affected.reservations.length });
});
module.exports = router;
