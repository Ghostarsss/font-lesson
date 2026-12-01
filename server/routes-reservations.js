// 预约、改期、用后确认路由（状态机严格按 PRD §3.4）
const express = require('express');
const { db } = require('./db');
const config = require('./config');
const { err, nowISO, hasRole, isLabAdmin, adminLabIds, audit, notify, isWithinOpen, hardConflict, refreshReservation, validateSlotTimes, overlaps } = require('./helpers');
const { authRequired, requireRole } = require('./auth');
const router = express.Router();

function resView(r, user) {
  const lab = db.prepare('SELECT name FROM labs WHERE id=?').get(r.lab_id);
  const applicant = db.prepare('SELECT display_name FROM users WHERE id=?').get(r.applicant_id);
  return { ...r, labName: lab ? lab.name : '', applicantName: applicant ? applicant.display_name : '' };
}
function canSeeDetail(user, r) {
  if (r.applicant_id === user.id) return true;
  if (isLabAdmin(user.id, r.lab_id)) return true;
  return false; // 超管仅摘要，不可见用途/联系方式（A17）
}
function deadlineFor(startISO, originalStartISO) {
  const base = originalStartISO ? Math.min(new Date(startISO), new Date(originalStartISO)) : new Date(startISO);
  return new Date(base - config.reviewDeadlineHours * 3600e3).toISOString();
}
function validateCreate(user, body, original) {
  const lab = db.prepare('SELECT * FROM labs WHERE id=?').get(body.labId);
  if (!lab) return '实验室不存在';
  if (!lab.published) return '实验室未发布，不可预约';
  if (!body.startAt || !body.endAt) return '起止时间必填';
  const tErr = validateSlotTimes(body.startAt, body.endAt);
  if (tErr) return tErr;
  if (!isWithinOpen(lab.id, body.startAt, body.endAt)) return '所选时间不在开放窗口内';
  const people = Number(body.people);
  if (!Number.isInteger(people) || people <= 0) return '参与人数须为正整数';
  if (people > lab.capacity) return '参与人数超过实验室容量';
  if (!['教师组织实验','教师代学生班级申请'].includes(body.purposeCategory)) return '用途类别无效';
  if (body.purposeCategory === '教师代学生班级申请' && (!body.className || !String(body.className).trim())) return '代学生班级申请须填写班级（Q1）';
  if (!body.purpose || !String(body.purpose).trim()) return '用途说明必填';
  if (!body.contactName || !body.contactPhone) return '联系人及联系方式必填';
  const deadline = deadlineFor(body.startAt, original ? original.start_at : null);
  if (new Date() >= new Date(deadline)) return '已过审核截止点，无法提交';
  return null;
}

router.post('/reservations', authRequired, requireRole('teacher'), (req, res) => {
  const b = req.body || {};
  const v = validateCreate(req.user, b, null);
  if (v) return err(res, 400, v);
  // 重复提交保护：同账号同实验室同精确区间待审核/已通过
  const dup = db.prepare("SELECT * FROM reservations WHERE applicant_id=? AND lab_id=? AND start_at=? AND end_at=? AND status IN ('待审核','已通过')").get(req.user.id, b.labId, b.startAt, b.endAt);
  if (dup) return err(res, 409, '同一时段已提交过，请勿重复提交');
  const deadline = deadlineFor(b.startAt, null);
  const info = db.prepare('INSERT INTO reservations(lab_id,applicant_id,contact_name,contact_phone,purpose_category,purpose,class_name,people,start_at,end_at,status,review_deadline,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(b.labId, req.user.id, b.contactName, b.contactPhone, b.purposeCategory, b.purpose, b.className || '', Number(b.people), b.startAt, b.endAt, '待审核', deadline, nowISO(), nowISO());
  const id = Number(info.lastInsertRowid);
  audit(req.user.id, b.labId, 'reservation_create', 'reservation', id, b.purposeCategory);
  // 通知有范围且非申请人的管理员（Q7 待办）
  db.prepare('SELECT user_id FROM lab_admins WHERE lab_id=?').all(b.labId).forEach(a => { if (a.user_id !== req.user.id) notify(a.user_id, `res-new-${id}-${a.user_id}`, '新预约待审核', `预约 #${id} 待审核`, 'reservation', id); });
  res.status(201).json(resView(db.prepare('SELECT * FROM reservations WHERE id=?').get(id), req.user));
});
router.get('/reservations/mine', authRequired, (req, res) => {
  const items = db.prepare('SELECT * FROM reservations WHERE applicant_id=? ORDER BY id DESC').all(req.user.id).map(r => resView(refreshReservation(r), req.user));
  res.json({ items });
});
router.get('/reservations/queue', authRequired, requireRole('lab_admin'), (req, res) => {
  const labs = adminLabIds(req.user.id);
  if (!labs.length) return res.json({ items: [] });
  const items = db.prepare(`SELECT * FROM reservations WHERE lab_id IN (${labs.map(() => '?').join(',')}) AND status='待审核' ORDER BY created_at`).all(...labs).map(r => resView(refreshReservation(r), req.user)).filter(r => r.status === '待审核');
  res.json({ items, pendingCount: items.length });
});
router.get('/reservations/:id', authRequired, (req, res) => {
  let r = db.prepare('SELECT * FROM reservations WHERE id=?').get(req.params.id);
  if (!r) return err(res, 404, '预约不存在');
  r = refreshReservation(r);
  if (hasRole(req.user, 'super_admin') && !canSeeDetail(req.user, r)) {
    return res.json({ id: r.id, labId: r.lab_id, status: r.status, startAt: r.start_at, endAt: r.end_at, summaryOnly: true });
  }
  if (!canSeeDetail(req.user, r)) { audit(req.user.id, r.lab_id, 'reservation_view_denied', 'reservation', r.id, '越权查看'); return err(res, 403, '无权限查看该预约详情'); }
  const check = db.prepare('SELECT * FROM post_use_checks WHERE reservation_id=?').get(r.id);
  const timeline = db.prepare("SELECT * FROM audit_logs WHERE target_type='reservation' AND target_id=? ORDER BY id").all(r.id);
  res.json({ ...resView(r, req.user), postUseCheck: check || null, timeline, postUseItems: config.postUseItems });
});
router.post('/reservations/:id/withdraw', authRequired, (req, res) => {
  let r = db.prepare('SELECT * FROM reservations WHERE id=?').get(req.params.id);
  if (!r) return err(res, 404, '预约不存在');
  r = refreshReservation(r);
  if (r.applicant_id !== req.user.id) return err(res, 403, '仅本人可撤回');
  if (r.status !== '待审核') return err(res, 409, '仅待审核申请可撤回');
  if (nowISO() >= r.review_deadline) return err(res, 409, '已过审核截止点，无法撤回');
  db.prepare("UPDATE reservations SET status='已撤回', updated_at=? WHERE id=?").run(nowISO(), r.id);
  audit(req.user.id, r.lab_id, 'reservation_withdraw', 'reservation', r.id, '本人撤回');
  res.json({ id: r.id, status: '已撤回' });
});
router.post('/reservations/:id/cancel', authRequired, (req, res) => {
  let r = db.prepare('SELECT * FROM reservations WHERE id=?').get(req.params.id);
  if (!r) return err(res, 404, '预约不存在');
  r = refreshReservation(r);
  if (r.applicant_id !== req.user.id) return err(res, 403, '仅本人可取消');
  if (r.status !== '已通过') return err(res, 409, '仅已通过预约可取消');
  const limit = new Date(new Date(r.start_at) - config.cancelHours * 3600e3);
  if (new Date() > limit) return err(res, 409, `已超过自助取消期限（须提前 ${config.cancelHours} 小时），请联系实验室管理员`);
  db.prepare("UPDATE reservations SET status='已取消', result_reason='本人取消', updated_at=? WHERE id=?").run(nowISO(), r.id);
  db.prepare("UPDATE reservations SET status='已取消', result_reason='原预约取消', updated_at=? WHERE original_id=? AND status='待审核'").run(nowISO(), r.id);
  notify(r.applicant_id, `res-cancel-${r.id}`, '预约已取消', `预约 #${r.id} 已取消`, 'reservation', r.id);
  audit(req.user.id, r.lab_id, 'reservation_cancel', 'reservation', r.id, '本人取消');
  res.json({ id: r.id, status: '已取消' });
});
router.post('/reservations/:id/reschedule', authRequired, requireRole('teacher'), (req, res) => {
  let orig = db.prepare('SELECT * FROM reservations WHERE id=?').get(req.params.id);
  if (!orig) return err(res, 404, '原预约不存在');
  orig = refreshReservation(orig);
  if (orig.applicant_id !== req.user.id) return err(res, 403, '仅本人可改期');
  if (orig.status !== '已通过') return err(res, 409, '仅已通过预约可改期');
  const limit = new Date(new Date(orig.start_at) - config.cancelHours * 3600e3);
  if (new Date() > limit) return err(res, 409, '已超过自助改期期限，请联系实验室管理员');
  const b = req.body || {};
  if (b.labId && Number(b.labId) !== orig.lab_id) return err(res, 400, '改期仅限同一实验室，换实验室请另提申请');
  if (overlaps(b.startAt, b.endAt, orig.start_at, orig.end_at)) return err(res, 400, '新时段不得与原时段重叠（Q13）');
  const existing = db.prepare("SELECT * FROM reservations WHERE original_id=? AND status='待审核'").get(orig.id);
  if (existing) return err(res, 409, '已有待审核的改期申请');
  const body = { labId: orig.lab_id, startAt: b.startAt, endAt: b.endAt, people: b.people ?? orig.people, purposeCategory: orig.purpose_category, className: orig.class_name, purpose: b.purpose ?? orig.purpose, contactName: b.contactName ?? orig.contact_name, contactPhone: b.contactPhone ?? orig.contact_phone };
  const v = validateCreate(req.user, body, orig);
  if (v) return err(res, 400, v);
  const deadline = deadlineFor(body.startAt, orig.start_at);
  const info = db.prepare('INSERT INTO reservations(lab_id,applicant_id,contact_name,contact_phone,purpose_category,purpose,class_name,people,start_at,end_at,status,original_id,review_deadline,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(body.labId, req.user.id, body.contactName, body.contactPhone, body.purposeCategory, body.purpose, body.className, Number(body.people), body.startAt, body.endAt, '待审核', orig.id, deadline, nowISO(), nowISO());
  const id = Number(info.lastInsertRowid);
  audit(req.user.id, orig.lab_id, 'reservation_reschedule_create', 'reservation', id, `原预约 ${orig.id}`);
  res.status(201).json(resView(db.prepare('SELECT * FROM reservations WHERE id=?').get(id), req.user));
});
router.post('/reservations/:id/review', authRequired, requireRole('lab_admin'), (req, res) => {
  let r = db.prepare('SELECT * FROM reservations WHERE id=?').get(req.params.id);
  if (!r) return err(res, 404, '预约不存在');
  r = refreshReservation(r);
  if (!isLabAdmin(req.user.id, r.lab_id)) { audit(req.user.id, r.lab_id, 'reservation_review_denied', 'reservation', r.id, '无管理范围'); return err(res, 403, '无该实验室审核权限'); }
  if (r.applicant_id === req.user.id) { audit(req.user.id, r.lab_id, 'reservation_review_denied_self', 'reservation', r.id, '禁止审核本人申请'); return err(res, 403, '禁止审核本人提交的申请'); }
  if (r.status !== '待审核') return err(res, 409, '申请已处理，请刷新');
  if (nowISO() >= r.review_deadline) return err(res, 409, '已过审核截止点，无法审核');
  const { decision, reason } = req.body || {};
  if (decision === 'reject') {
    if (!reason || !String(reason).trim()) return err(res, 400, '驳回须填写原因');
    db.prepare("UPDATE reservations SET status='已驳回', result_reason=?, updated_at=? WHERE id=?").run(String(reason).trim(), nowISO(), r.id);
    notify(r.applicant_id, `res-reject-${r.id}`, '预约已驳回', String(reason).trim(), 'reservation', r.id);
    audit(req.user.id, r.lab_id, 'reservation_reject', 'reservation', r.id, String(reason).trim());
    return res.json({ id: r.id, status: '已驳回' });
  }
  if (decision !== 'approve') return err(res, 400, 'decision 须为 approve 或 reject');
  // 改期通过须确认原预约仍有效
  if (r.original_id) {
    const orig = refreshReservation(db.prepare('SELECT * FROM reservations WHERE id=?').get(r.original_id));
    if (!orig || orig.status !== '已通过' || nowISO() >= orig.start_at) return err(res, 409, '原预约已失效，改期无法生效');
  }
  const conflict = hardConflict(r.lab_id, r.start_at, r.end_at, r.original_id || null);
  if (conflict) {
    const msg = '审核时发现时段冲突，已驳回';
    db.prepare("UPDATE reservations SET status='已驳回', result_reason=?, updated_at=? WHERE id=?").run(msg, nowISO(), r.id);
    notify(r.applicant_id, `res-reject-${r.id}`, '预约已驳回', msg, 'reservation', r.id);
    audit(req.user.id, r.lab_id, 'reservation_reject_conflict', 'reservation', r.id, conflict.type);
    return res.json({ id: r.id, status: '已驳回', message: msg });
  }
  db.prepare("UPDATE reservations SET status='已通过', result_reason='', updated_at=? WHERE id=?").run(nowISO(), r.id);
  if (r.original_id) {
    db.prepare("UPDATE reservations SET status='已取消', result_reason='改期生效', updated_at=? WHERE id=?").run(nowISO(), r.original_id);
    audit(req.user.id, r.lab_id, 'reservation_reschedule_effect', 'reservation', r.original_id, `由 ${r.id} 替换`);
  }
  notify(r.applicant_id, `res-approve-${r.id}`, '预约已通过', `预约 #${r.id} 已通过`, 'reservation', r.id);
  audit(req.user.id, r.lab_id, 'reservation_approve', 'reservation', r.id, '审核通过');
  res.json({ id: r.id, status: '已通过' });
});
router.post('/reservations/:id/revoke', authRequired, requireRole('lab_admin'), (req, res) => {
  // Q6 管理员撤销（建议纳入，开关见 config.allowAdminRevoke）
  if (!config.allowAdminRevoke) return err(res, 403, '管理员撤销未启用（Q6）');
  let r = db.prepare('SELECT * FROM reservations WHERE id=?').get(req.params.id);
  if (!r) return err(res, 404, '预约不存在');
  r = refreshReservation(r);
  if (!isLabAdmin(req.user.id, r.lab_id)) return err(res, 403, '无该实验室管理权限');
  if (r.applicant_id === req.user.id) return err(res, 403, '禁止撤销本人申请');
  if (r.status !== '已通过') return err(res, 409, '仅已通过预约可撤销');
  if (nowISO() >= r.start_at) return err(res, 409, '预约已开始，不可单笔撤销');
  const { reason } = req.body || {};
  if (!reason || !String(reason).trim()) return err(res, 400, '撤销须填写原因');
  db.prepare("UPDATE reservations SET status='已取消', result_reason=?, updated_at=? WHERE id=?").run('管理员撤销：' + String(reason).trim(), nowISO(), r.id);
  db.prepare("UPDATE reservations SET status='已取消', result_reason='原预约被撤销', updated_at=? WHERE original_id=? AND status='待审核'").run(nowISO(), r.id);
  notify(r.applicant_id, `res-revoke-${r.id}`, '预约被管理员撤销', String(reason).trim(), 'reservation', r.id);
  audit(req.user.id, r.lab_id, 'reservation_revoke', 'reservation', r.id, String(reason).trim());
  res.json({ id: r.id, status: '已取消' });
});
router.post('/reservations/:id/post-use', authRequired, (req, res) => {
  let r = db.prepare('SELECT * FROM reservations WHERE id=?').get(req.params.id);
  if (!r) return err(res, 404, '预约不存在');
  r = refreshReservation(r);
  if (r.applicant_id !== req.user.id) return err(res, 403, '仅申请人可提交用后确认');
  if (r.status !== '待使用确认') return err(res, 409, '当前状态不可提交用后确认');
  const existing = db.prepare('SELECT * FROM post_use_checks WHERE reservation_id=?').get(r.id);
  if (existing) return err(res, 409, '已提交过用后确认，请勿重复提交');
  const { items, exceptionNote } = req.body || {};
  if (!Array.isArray(items) || items.length !== config.postUseItems.length || items.some(v => v !== true && v !== false)) return err(res, 400, '请逐项选择是/否，不可漏选（Q14）');
  const hasFalse = items.some(v => v === false);
  if (hasFalse && (!exceptionNote || !String(exceptionNote).trim())) return err(res, 400, '有异常时须填写异常说明');
  db.prepare('INSERT INTO post_use_checks(reservation_id,items,exception_note,checked_by,checked_at) VALUES(?,?,?,?,?)')
    .run(r.id, JSON.stringify(items), exceptionNote || '', req.user.id, nowISO());
  const next = hasFalse ? '待异常处理' : '已结束';
  db.prepare('UPDATE reservations SET status=?, updated_at=? WHERE id=?').run(next, nowISO(), r.id);
  if (hasFalse) db.prepare('SELECT user_id FROM lab_admins WHERE lab_id=?').all(r.lab_id).forEach(a => notify(a.user_id, `postuse-ex-${r.id}-${a.user_id}`, '用后异常待处理', `预约 #${r.id} 报告异常`, 'reservation', r.id));
  audit(req.user.id, r.lab_id, 'post_use_submit', 'reservation', r.id, next);
  res.json({ id: r.id, status: next });
});
router.get('/post-use/todos', authRequired, requireRole('lab_admin'), (req, res) => {
  const labs = adminLabIds(req.user.id);
  if (!labs.length) return res.json({ items: [] });
  const items = db.prepare(`SELECT r.*, c.items, c.exception_note, c.checked_at FROM reservations r JOIN post_use_checks c ON c.reservation_id=r.id WHERE r.lab_id IN (${labs.map(() => '?').join(',')}) AND r.status='待异常处理' ORDER BY r.id`).all(...labs);
  res.json({ items });
});
router.post('/post-use/:reservationId/handle', authRequired, requireRole('lab_admin'), (req, res) => {
  const r = db.prepare('SELECT * FROM reservations WHERE id=?').get(req.params.reservationId);
  if (!r) return err(res, 404, '预约不存在');
  if (!isLabAdmin(req.user.id, r.lab_id)) return err(res, 403, '无该实验室管理权限');
  if (r.applicant_id === req.user.id) return err(res, 403, '禁止结案本人申请的异常');
  if (r.status !== '待异常处理') return err(res, 409, '当前状态不可结案');
  const { result } = req.body || {};
  if (!result || !String(result).trim()) return err(res, 400, '须填写处置结果');
  db.prepare('UPDATE post_use_checks SET handled_by=?, handle_result=?, handled_at=? WHERE reservation_id=?').run(req.user.id, String(result).trim(), nowISO(), r.id);
  db.prepare("UPDATE reservations SET status='已结束', updated_at=? WHERE id=?").run(nowISO(), r.id);
  notify(r.applicant_id, `postuse-done-${r.id}`, '用后异常已结案', String(result).trim(), 'reservation', r.id);
  audit(req.user.id, r.lab_id, 'post_use_handle', 'reservation', r.id, String(result).trim());
  res.json({ id: r.id, status: '已结束' });
});
module.exports = router;
