// 服务入口：Express 托管 API + public 静态前端，一条命令启动全栈
const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('./db');
const config = require('./config');
const { err, rolesOf, audit, adminLabIds } = require('./helpers');
const { authRequired, publicUser } = require('./auth');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/config', (req, res) => res.json({
  advanceHours: config.advanceHours, maxDays: config.maxDays, cancelHours: config.cancelHours,
  reviewDeadlineHours: config.reviewDeadlineHours, slotMinutes: config.slotMinutes,
  allowAdminRevoke: config.allowAdminRevoke, postUseItems: config.postUseItems, classInputMode: config.classInputMode,
}));
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return err(res, 400, '用户名和密码必填');
  const user = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) return err(res, 401, '用户名或密码错误');
  if (user.status !== 'active') return err(res, 403, '账号已停用，请联系管理员');
  if (rolesOf(user).includes('student')) { audit(user.id, null, 'login_denied_student', 'user', user.id, '学生账号拒绝登录'); return err(res, 403, '学生账号一期无系统访问权限'); }
  const token = jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
  res.json({ token, user: { ...publicUser(user), adminLabIds: adminLabIds(user.id) } });
});
app.get('/api/auth/me', authRequired, (req, res) => res.json({ user: { ...publicUser(req.user), adminLabIds: adminLabIds(req.user.id) } }));

app.use('/api', require('./routes-labs'));
app.use('/api', require('./routes-reservations'));
app.use('/api', require('./routes-equipment'));
app.get('*', (req, res) => { if (req.path.startsWith('/api')) return err(res, 404, '接口不存在'); res.sendFile(path.join(__dirname, '..', 'public', 'index.html')); });
app.use((e, req, res, next) => { console.error(e); err(res, 500, '服务器内部错误，请稍后重试'); });

if (require.main === module) app.listen(config.port, () => console.log(`Lab system running at http://127.0.0.1:${config.port}`));
module.exports = app;
