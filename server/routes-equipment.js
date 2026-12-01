// 设备库存与借用、消息、用户授权、审计路由（PRD §5.3 双维度状态）
const express = require('express');
const { db } = require('./db');
const { err, nowISO, hasRole, isLabAdmin, adminLabIds, audit, notify, rolesOf } = require('./helpers');
const { authRequired, requireRole, publicUser } = require('./auth');
const router = express.Router();

function eqView(e) { return { ...e, borrowable: !!e.borrowable, canBorrow: !!(e.borrowable && e.occupancy_status === '空闲' && e.condition_status === '正常') }; }
function borrowingView(b) {
  const items = db.prepare('SELECT bi.*, e.asset_code, e.name AS equipment_name FROM borrowing_items bi JOIN equipments e ON e.id=bi.equipment_id WHERE bi.borrowing_id=?').all(b.id);
  const borrower = db.prepare('SELECT display_name FROM users WHERE id=?').get(b.borrower_id);
  const lab = db.prepare('SELECT name FROM labs WHERE id=?').get(b.lab_id);
  const overdue = (b.status === '借用中' && nowISO() > b.return_at);
  return { ...b, items, borrowerName: borrower ? borrower.display_name : '', labName: lab ? lab.name : '', overdue };
}

router.get('/equipments', authRequired, (req, res) => {
  const { name = '', labId = '', status = '' } = req.query;
  let items = db.prepare('SELECT * FROM equipments ORDER BY id').all();
  if (name) items = items.filter(e => e.name.includes(name) || e.asset_code.includes(name));
  if (labId) items = items.filter(e => e.lab_id === Number(labId));
  if (status) items = items.filter(e => e.occupancy_status === status || e.condition_status === status);
  res.json({ items: items.map(eqView) });
});
router.put('/equipments/:id/status', authRequired, requireRole('lab_admin'), (req, res) => {
  const e = db.prepare('SELECT * FROM equipments WHERE id=?').get(req.params.id);
  if (!e) return err(res, 404, '设备不存在');
  if (!isLabAdmin(req.user.id, e.lab_id)) { audit(req.user.id, e.lab_id, 'equipment_status_denied', 'equipment', e.id, '越权'); return err(res, 403, '无该实验室设备管理权限'); }
  const { occupancyStatus, conditionStatus, reason, borrowable } = req.body || {};
  if (occupancyStatus && !['空闲','已预留','使用中'].includes(occupancyStatus)) return err(res, 400, '占用状态无效');
  if (conditionStatus && !['正常','损坏','维修中','停用'].includes(conditionStatus)) return err(res, 400, '设备状况无效');
  db.prepare('UPDATE equipments SET occupancy_status=?, condition_status=?, status_reason=?, borrowable=?, updated_by=?, updated_at=? WHERE id=?')
    .run(occupancyStatus ?? e.occupancy_status, conditionStatus ?? e.condition_status, reason ?? e.status_reason, borrowable !== undefined ? (borrowable ? 1 : 0) : e.borrowable, req.user.id, nowISO(), e.id);
  audit(req.user.id, e.lab_id, 'equipment_status', 'equipment', e.id, `${occupancyStatus || ''}/${conditionStatus || ''}`);
  res.json(eqView(db.prepare('SELECT * FROM equipments WHERE id=?').get(e.id)));
});
router.post('/borrowings', authRequired, requireRole('teacher'), (req, res) => {
  const { labId, equipmentIds, purpose, pickupAt, returnAt } = req.body || {};
  if (!labId || !Array.isArray(equipmentIds) || !equipmentIds.length) return err(res, 400, '须选择同一实验室的设备');
  if (!purpose || !String(purpose).trim()) return err(res, 400, '借用用途必填');
  if (!pickupAt || !returnAt || pickupAt >= returnAt) return err(res, 400, '应还时间须晚于预计领用时间');
  for (const eid of equipmentIds) {
    const e = db.prepare('SELECT * FROM equipments WHERE id=?').get(eid);
    if (!e) return err(res, 400, `设备 ${eid} 不存在`);
    if (e.lab_id !== Number(labId)) return err(res, 400, '每笔申请仅包含同一实验室设备');
  }
  const info = db.prepare('INSERT INTO borrowings(borrower_id,lab_id,purpose,pickup_at,return_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
    .run(req.user.id, labId, purpose, pickupAt, returnAt, nowISO(), nowISO());
  const id = Number(info.lastInsertRowid);
  const ins = db.prepare('INSERT INTO borrowing_items(borrowing_id,equipment_id,quantity) VALUES(?,?,1)');
  equipmentIds.forEach(eid => ins.run(id, eid));
  audit(req.user.id, labId, 'borrowing_create', 'borrowing', id, purpose.slice(0, 50));
  db.prepare("SELECT id FROM users WHERE roles LIKE '%dean%'").all().forEach(d => notify(d.id, `borrow-new-${id}`, '新设备借用待审批', `借用 #${id}`, 'borrowing', id));
  res.status(201).json(borrowingView(db.prepare('SELECT * FROM borrowings WHERE id=?').get(id)));
});
router.get('/borrowings/mine', authRequired, (req, res) => res.json({ items: db.prepare('SELECT * FROM borrowings WHERE borrower_id=? ORDER BY id DESC').all(req.user.id).map(borrowingView) }));
router.get('/borrowings/pending', authRequired, requireRole('dean'), (req, res) => res.json({ items: db.prepare("SELECT * FROM borrowings WHERE status='待院长审批' ORDER BY id").all().map(borrowingView) }));
router.get('/borrowings', authRequired, (req, res) => {
  if (hasRole(req.user, 'dean') || hasRole(req.user, 'super_admin')) return res.json({ items: db.prepare('SELECT * FROM borrowings ORDER BY id DESC').all().map(borrowingView) });
  if (hasRole(req.user, 'lab_admin')) {
    const labs = adminLabIds(req.user.id);
    if (!labs.length) return res.json({ items: [] });
    return res.json({ items: db.prepare(`SELECT * FROM borrowings WHERE lab_id IN (${labs.map(() => '?').join(',')}) ORDER BY id DESC`).all(...labs).map(borrowingView) });
  }
  return res.json({ items: db.prepare('SELECT * FROM borrowings WHERE borrower_id=? ORDER BY id DESC').all(req.user.id).map(borrowingView) });
});
router.get('/borrowings/:id', authRequired, (req, res) => {
  const b = db.prepare('SELECT * FROM borrowings WHERE id=?').get(req.params.id);
  if (!b) return err(res, 404, '借用单不存在');
  if (!(b.borrower_id === req.user.id || hasRole(req.user, 'dean') || hasRole(req.user, 'super_admin') || isLabAdmin(req.user.id, b.lab_id))) return err(res, 403, '无权限查看该借用单');
  res.json(borrowingView(b));
});
router.post('/borrowings/:id/review', authRequired, requireRole('dean'), (req, res) => {
  const b = db.prepare('SELECT * FROM borrowings WHERE id=?').get(req.params.id);
  if (!b) return err(res, 404, '借用单不存在');
  if (b.borrower_id === req.user.id) return err(res, 403, '禁止审批本人申请');
  if (b.status !== '待院长审批') return err(res, 409, '申请已处理，请刷新');
  const { decision, reason } = req.body || {};
  if (decision === 'reject') {
    if (!reason || !String(reason).trim()) return err(res, 400, '驳回须填写原因');
    db.prepare("UPDATE borrowings SET status='已驳回', reviewer_id=?, review_reason=?, reviewed_at=?, updated_at=? WHERE id=?").run(req.user.id, String(reason).trim(), nowISO(), nowISO(), b.id);
    notify(b.borrower_id, `borrow-reject-${b.id}`, '借用已驳回', String(reason).trim(), 'borrowing', b.id);
    audit(req.user.id, b.lab_id, 'borrowing_reject', 'borrowing', b.id, String(reason).trim());
    return res.json({ id: b.id, status: '已驳回' });
  }
  if (decision !== 'approve') return err(res, 400, 'decision 须为 approve 或 reject');
  const items = db.prepare('SELECT * FROM borrowing_items WHERE borrowing_id=?').all(b.id);
  for (const it of items) {
    const e = db.prepare('SELECT * FROM equipments WHERE id=?').get(it.equipment_id);
    if (!e.borrowable || e.condition_status !== '正常' || e.occupancy_status !== '空闲') return err(res, 409, `设备 ${e.asset_code} 当前不可借，申请保留待审`);
  }
  // 全部满足才预留（原子语义：单进程顺序执行）
  items.forEach(it => db.prepare("UPDATE equipments SET occupancy_status='已预留', updated_at=? WHERE id=?").run(nowISO(), it.equipment_id));
  db.prepare("UPDATE borrowings SET status='待交付', reviewer_id=?, reviewed_at=?, updated_at=? WHERE id=?").run(req.user.id, nowISO(), nowISO(), b.id);
  notify(b.borrower_id, `borrow-approve-${b.id}`, '借用已通过待交付', `借用 #${b.id} 已通过`, 'borrowing', b.id);
  audit(req.user.id, b.lab_id, 'borrowing_approve', 'borrowing', b.id, '审批通过并预留');
  res.json({ id: b.id, status: '待交付' });
});
router.post('/borrowings/:id/cancel', authRequired, (req, res) => {
  const b = db.prepare('SELECT * FROM borrowings WHERE id=?').get(req.params.id);
  if (!b) return err(res, 404, '借用单不存在');
  const isOwner = b.borrower_id === req.user.id;
  const isAdmin = isLabAdmin(req.user.id, b.lab_id);
  if (!isOwner && !isAdmin) return err(res, 403, '无权限取消该借用单');
  if (!['待院长审批','待交付'].includes(b.status)) return err(res, 409, '当前状态不可取消');
  const { reason } = req.body || {};
  if (isAdmin && !isOwner && (!reason || !String(reason).trim())) return err(res, 400, '管理员取消须记录原因');
  if (b.status === '待交付') db.prepare('SELECT * FROM borrowing_items WHERE borrowing_id=?').all(b.id).forEach(it => db.prepare("UPDATE equipments SET occupancy_status='空闲', updated_at=? WHERE id=? AND occupancy_status='已预留'").run(nowISO(), it.equipment_id));
  db.prepare("UPDATE borrowings SET status='已取消', updated_at=? WHERE id=?").run(nowISO(), b.id);
  notify(b.borrower_id, `borrow-cancel-${b.id}`, '借用已取消', reason || '已取消', 'borrowing', b.id);
  audit(req.user.id, b.lab_id, 'borrowing_cancel', 'borrowing', b.id, reason || '');
  res.json({ id: b.id, status: '已取消' });
});
router.post('/borrowings/:id/deliver', authRequired, requireRole('lab_admin'), (req, res) => {
  const b = db.prepare('SELECT * FROM borrowings WHERE id=?').get(req.params.id);
  if (!b) return err(res, 404, '借用单不存在');
  if (!isLabAdmin(req.user.id, b.lab_id)) return err(res, 403, '无该实验室交付权限');
  if (b.borrower_id === req.user.id) return err(res, 403, '禁止交付本人申请');
  if (b.status !== '待交付') return err(res, 409, '仅待交付借用单可交付（重复交付被拒绝）');
  const { handoverNote } = req.body || {};
  db.prepare('SELECT * FROM borrowing_items WHERE borrowing_id=?').all(b.id).forEach(it => db.prepare("UPDATE equipments SET occupancy_status='使用中', updated_at=? WHERE id=?").run(nowISO(), it.equipment_id));
  db.prepare("UPDATE borrowings SET status='借用中', delivered_by=?, delivered_at=?, handover_note=?, updated_at=? WHERE id=?").run(req.user.id, nowISO(), handoverNote || '', nowISO(), b.id);
  notify(b.borrower_id, `borrow-deliver-${b.id}`, '设备已交付', `借用 #${b.id} 已交付`, 'borrowing', b.id);
  audit(req.user.id, b.lab_id, 'borrowing_deliver', 'borrowing', b.id, handoverNote || '');
  res.json({ id: b.id, status: '借用中' });
});
router.post('/borrowings/:id/return', authRequired, requireRole('lab_admin'), (req, res) => {
  const b = db.prepare('SELECT * FROM borrowings WHERE id=?').get(req.params.id);
  if (!b) return err(res, 404, '借用单不存在');
  if (!isLabAdmin(req.user.id, b.lab_id)) return err(res, 403, '无该实验室归还验收权限');
  if (b.borrower_id === req.user.id) return err(res, 403, '禁止验收本人申请');
  if (b.status !== '借用中') return err(res, 409, '仅借用中可归还验收（重复归还被拒绝）');
  const { damaged, note } = req.body || {};
  db.prepare('SELECT * FROM borrowing_items WHERE borrowing_id=?').all(b.id).forEach(it => {
    if (damaged) db.prepare("UPDATE equipments SET occupancy_status='空闲', condition_status='损坏', status_reason='归还验收损坏', updated_at=? WHERE id=?").run(nowISO(), it.equipment_id);
    else db.prepare("UPDATE equipments SET occupancy_status='空闲', updated_at=? WHERE id=?").run(nowISO(), it.equipment_id);
  });
  db.prepare("UPDATE borrowings SET status='已归还', returned_by=?, returned_at=?, return_note=?, updated_at=? WHERE id=?").run(req.user.id, nowISO(), note || '', nowISO(), b.id);
  notify(b.borrower_id, `borrow-return-${b.id}`, '设备已归还验收', note || '正常归还', 'borrowing', b.id);
  audit(req.user.id, b.lab_id, 'borrowing_return', 'borrowing', b.id, damaged ? '损坏' : '正常');
  res.json({ id: b.id, status: '已归还' });
});
// 消息
router.get('/notifications', authRequired, (req, res) => res.json({ items: db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC').all(req.user.id) }));
router.post('/notifications/:id/read', authRequired, (req, res) => {
  db.prepare('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});
router.post('/notifications/read-all', authRequired, (req, res) => { db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(req.user.id); res.json({ ok: true }); });
// 用户与授权（超管）
router.get('/users', authRequired, requireRole('super_admin'), (req, res) => {
  const items = db.prepare('SELECT * FROM users ORDER BY id').all().map(u => ({ ...publicUser(u), adminLabIds: adminLabIds(u.id) }));
  res.json({ items });
});
router.put('/users/:id/roles', authRequired, requireRole('super_admin'), (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return err(res, 404, '用户不存在');
  const { roles } = req.body || {};
  if (!Array.isArray(roles)) return err(res, 400, 'roles 须为数组');
  db.prepare('UPDATE users SET roles=? WHERE id=?').run(JSON.stringify(roles), u.id);
  audit(req.user.id, null, 'user_roles_update', 'user', u.id, roles.join(','));
  res.json(publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id)));
});
router.post('/users/:id/lab-admin', authRequired, requireRole('super_admin'), (req, res) => {
  const { labId } = req.body || {};
  if (!labId) return err(res, 400, 'labId 必填');
  try { db.prepare('INSERT INTO lab_admins(user_id,lab_id,granted_by) VALUES(?,?,?)').run(req.params.id, labId, req.user.id); } catch { return err(res, 409, '已授权，请勿重复'); }
  audit(req.user.id, labId, 'lab_admin_grant', 'user', Number(req.params.id), `实验室 ${labId}`);
  res.status(201).json({ ok: true });
});
router.delete('/users/:id/lab-admin/:labId', authRequired, requireRole('super_admin'), (req, res) => {
  const count = db.prepare('SELECT COUNT(*) c FROM lab_admins WHERE lab_id=?').get(req.params.labId).c;
  const lab = db.prepare('SELECT * FROM labs WHERE id=?').get(req.params.labId);
  if (lab && lab.published && count <= 1) return err(res, 409, '撤销最后一名管理员前须先交接（Q8）');
  db.prepare('DELETE FROM lab_admins WHERE user_id=? AND lab_id=?').run(req.params.id, req.params.labId);
  audit(req.user.id, Number(req.params.labId), 'lab_admin_revoke', 'user', Number(req.params.id), '');
  res.json({ ok: true });
});
// 审计
router.get('/audit-logs', authRequired, (req, res) => {
  if (hasRole(req.user, 'super_admin')) return res.json({ items: db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 500').all() });
  if (hasRole(req.user, 'lab_admin')) {
    const labs = adminLabIds(req.user.id);
    if (!labs.length) return res.json({ items: [] });
    return res.json({ items: db.prepare(`SELECT * FROM audit_logs WHERE lab_id IN (${labs.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 500`).all(...labs) });
  }
  return res.json({ items: db.prepare('SELECT * FROM audit_logs WHERE actor_id=? ORDER BY id DESC LIMIT 200').all(req.user.id) });
});
module.exports = router;
