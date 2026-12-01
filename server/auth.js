// 认证中间件：JWT 校验 + 角色校验；学生账号在登录层拒绝（PRD §2）
const jwt = require('jsonwebtoken');
const { db } = require('./db');
const config = require('./config');
const { err, rolesOf } = require('./helpers');

function authRequired(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) return err(res, 401, '未登录，请先登录');
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(payload.sub);
    if (!user || user.status !== 'active') return err(res, 401, '账号不存在或已停用');
    if (rolesOf(user).includes('student')) return err(res, 403, '学生账号一期无系统访问权限');
    req.user = user;
    next();
  } catch { return err(res, 401, '登录已过期，请重新登录'); }
}
function requireRole(...roles) {
  return (req, res, next) => {
    const mine = rolesOf(req.user);
    if (!roles.some(r => mine.includes(r))) return err(res, 403, '无权限执行此操作');
    next();
  };
}
function publicUser(u) {
  return { id: u.id, username: u.username, displayName: u.display_name, roles: rolesOf(u), status: u.status };
}
module.exports = { authRequired, requireRole, publicUser };
