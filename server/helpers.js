// 通用工具：时间、冲突、权限、审计、通知（中文注释便于答辩讲解）
const { db } = require('./db');
const config = require('./config');

function nowISO() { return new Date().toISOString(); }
function err(res, status, message) { return res.status(status).json({ error: status, message }); }
function rolesOf(user) { try { return JSON.parse(user.roles || '[]'); } catch { return []; } }
function hasRole(user, role) { return rolesOf(user).includes(role); }
function adminLabIds(userId) {
  return db.prepare('SELECT lab_id FROM lab_admins WHERE user_id=?').all(userId).map(r => r.lab_id);
}
function isLabAdmin(userId, labId) {
  return !!db.prepare('SELECT 1 FROM lab_admins WHERE user_id=? AND lab_id=?').get(userId, labId);
}
function audit(actorId, labId, action, targetType, targetId, detail) {
  // 日志摘要不存联系方式与用途正文（PRD §5）
  db.prepare('INSERT INTO audit_logs(actor_id,lab_id,action,target_type,target_id,detail,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(actorId ?? null, labId ?? null, action, targetType || '', targetId ?? null, String(detail || '').slice(0, 500), nowISO());
}
function notify(userId, eventKey, title, body, refType, refId) {
  // 按业务事件+收件人去重（PRD §3.2）
  try {
    db.prepare('INSERT INTO notifications(user_id,event_key,title,body,ref_type,ref_id,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(userId, eventKey, title, body, refType || '', refId ?? null, nowISO());
  } catch { /* 已存在则忽略 */ }
}
// 半开区间重叠判断 [start,end)
function overlaps(aStart, aEnd, bStart, bEnd) { return aStart < bEnd && bStart < aEnd; }
function toDate(s) { return new Date(s); }
function fmtDate(d) { return d.toISOString().slice(0, 10); }
function timeToMin(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }

// 计算某日开放窗口：日期例外优先于周规则；closed=1 且无时间表示整日不开放
function openWindow(labId, dateStr) {
  const ex = db.prepare('SELECT * FROM date_exceptions WHERE lab_id=? AND date=? ORDER BY id DESC').get(labId, dateStr);
  if (ex) {
    if (ex.closed && !ex.start_time) return null;
    if (ex.start_time && ex.end_time) return { start: ex.start_time, end: ex.end_time };
    return null;
  }
  const weekday = new Date(dateStr + 'T12:00:00').getDay(); // 0周日..6周六
  const rule = db.prepare('SELECT * FROM open_rules WHERE lab_id=? AND weekday=? ORDER BY start_time').get(labId, weekday);
  if (!rule) return null;
  return { start: rule.start_time, end: rule.end_time };
}
function isWithinOpen(labId, startISO, endISO) {
  const s = toDate(startISO), e = toDate(endISO);
  if (fmtDate(s) !== fmtDate(e) && !(e.getHours() === 0 && e.getMinutes() === 0)) return false;
  const dateStr = fmtDate(s);
  const win = openWindow(labId, dateStr);
  if (!win) return false;
  const dayStart = new Date(dateStr + 'T' + win.start + ':00');
  const dayEnd = new Date(dateStr + 'T' + win.end + ':00');
  return s >= dayStart && e <= dayEnd;
}
// 硬冲突：已通过预约 + 教学/维护/关闭占用（excludeId 用于改期排除原预约自身新记录检查）
function hardConflict(labId, startISO, endISO, excludeReservationId) {
  const res = db.prepare("SELECT * FROM reservations WHERE lab_id=? AND status='已通过'").all(labId);
  for (const r of res) {
    if (excludeReservationId && r.id === excludeReservationId) continue;
    if (overlaps(startISO, endISO, r.start_at, r.end_at)) return { type: 'reservation', id: r.id };
  }
  const occ = db.prepare('SELECT * FROM occupancies WHERE lab_id=? AND active=1').all(labId);
  for (const o of occ) {
    if (overlaps(startISO, endISO, o.start_at, o.end_at)) return { type: o.kind, id: o.id };
  }
  return null;
}
// 懒失效：待审核且已到截止点 -> 已失效；已通过且已到结束 -> 待使用确认
function refreshReservation(r) {
  if (!r) return r;
  const now = nowISO();
  if (r.status === '待审核' && now >= r.review_deadline) {
    db.prepare("UPDATE reservations SET status='已失效', updated_at=? WHERE id=? AND status='待审核'").run(now, r.id);
    notify(r.applicant_id, `res-expired-${r.id}`, '预约已失效', `预约 #${r.id} 已过审核截止点自动失效`, 'reservation', r.id);
    audit(null, r.lab_id, 'reservation_expired', 'reservation', r.id, '到达审核截止点');
    r = db.prepare('SELECT * FROM reservations WHERE id=?').get(r.id);
  }
  if (r.status === '已通过' && now >= r.end_at) {
    db.prepare("UPDATE reservations SET status='待使用确认', updated_at=? WHERE id=? AND status='已通过'").run(now, r.id);
    notify(r.applicant_id, `res-postuse-${r.id}`, '待使用确认', `预约 #${r.id} 已结束，请完成使用后确认`, 'reservation', r.id);
    audit(null, r.lab_id, 'reservation_to_postuse', 'reservation', r.id, '到达结束时间');
    r = db.prepare('SELECT * FROM reservations WHERE id=?').get(r.id);
  }
  return r;
}
function validateSlotTimes(startISO, endISO) {
  const s = toDate(startISO), e = toDate(endISO);
  if (isNaN(s) || isNaN(e) || s >= e) return '起止时间无效';
  if (s.getMinutes() % config.slotMinutes !== 0 || e.getMinutes() % config.slotMinutes !== 0 || s.getSeconds() || e.getSeconds()) return `时间须按 ${config.slotMinutes} 分钟边界选择（Q3）`;
  if (fmtDate(s) !== fmtDate(e)) return '起止时间须在同一天';
  const now = new Date();
  if ((s - now) < config.advanceHours * 3600e3) return `开始时间须至少提前 ${config.advanceHours} 小时（Q3）`;
  const maxDate = new Date(now); maxDate.setHours(23, 59, 59, 999); maxDate.setDate(maxDate.getDate() + config.maxDays);
  if (s > maxDate) return `最远可约 ${config.maxDays} 天内（Q3）`;
  return null;
}
module.exports = { nowISO, err, rolesOf, hasRole, adminLabIds, isLabAdmin, audit, notify, overlaps, openWindow, isWithinOpen, hardConflict, refreshReservation, validateSlotTimes, fmtDate };
