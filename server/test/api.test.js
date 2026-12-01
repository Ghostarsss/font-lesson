// 接口集成测试：启动真实服务（独立端口+临时库），用 fetch 覆盖 F01-F11
// 运行：npm test（无需预先启动服务）
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const PORT = 3100;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDb = path.join(__dirname, 'test.db');
for (const f of [tmpDb, tmpDb + '-wal', tmpDb + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const env = { ...process.env, PORT: String(PORT), DB_PATH: tmpDb };
// 先 seed（子进程，同一 DB_PATH）
require('child_process').execSync('node server/seed.js', { cwd: path.join(__dirname, '..', '..'), env, stdio: 'inherit' });
const server = spawn('node', ['server/app.js'], { cwd: path.join(__dirname, '..', '..'), env, stdio: 'pipe' });
let passed = 0, failed = 0;
function check(name, cond, extra) { if (cond) { passed++; console.log('PASS', name); } else { failed++; console.log('FAIL', name, extra || ''); } }
async function req(method, p, token, body) {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}
async function login(u) { const r = await req('POST', '/api/auth/login', null, { username: u, password: '123456' }); return r.data.token; }
function nextWeekdayStr() { const d = new Date(); d.setDate(d.getDate() + 3); while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); }
async function main() {
  await new Promise(r => setTimeout(r, 1500));
  try {
    // F01 四角色登录 + 学生被拒
    const tTeacher = await login('teacher1'), tDean = await login('dean1'), tAdmin = await login('admin1'), tSuper = await login('super1'), tAdmin2 = await login('admin2'), tAT = await login('adminTeacher'), tTeacher2 = await login('teacher2');
    check('F01 教师登录', !!tTeacher); check('F01 院长登录', !!tDean); check('F01 管理员登录', !!tAdmin); check('F01 超管登录', !!tSuper);
    const stu = await req('POST', '/api/auth/login', null, { username: 'student1', password: '123456' });
    check('F01 学生被拒403', stu.status === 403, JSON.stringify(stu.data));
    // F02 筛选
    const labs = await req('GET', '/api/labs?type=' + encodeURIComponent('教学实验室') + '&people=35', tTeacher);
    check('F02 筛选教学+35人仅容量40', labs.data.items.length === 1 && labs.data.items[0].capacity === 40, JSON.stringify(labs.data.items));
    // F03 创建审批
    const app = await req('POST', '/api/lab-applications', tTeacher, { name: '测试实验室', type: '科研实验室', location: '实验楼501', capacity: 15, purpose: '测试' });
    check('F03 提交创建申请', app.status === 201);
    const badReview = await req('POST', `/api/lab-applications/${app.data.id}/review`, tTeacher, { decision: 'approve' });
    check('F03 非院长审批被拒', badReview.status === 403);
    const rev = await req('POST', `/api/lab-applications/${app.data.id}/review`, tDean, { decision: 'approve' });
    check('F03 院长通过生成档案', rev.data.status === 'approved' && !!rev.data.createdLabId, JSON.stringify(rev.data));
    const rev2 = await req('POST', `/api/lab-applications/${app.data.id}/review`, tDean, { decision: 'approve' });
    check('F03 重复审批幂等同档案', rev2.data.createdLabId === rev.data.createdLabId);
    // F04/F05 预约 + 代班级必填 + 重复提交
    const date = nextWeekdayStr();
    const noClass = await req('POST', '/api/reservations', tTeacher, { labId: 1, startAt: `${date}T10:00:00`, endAt: `${date}T11:00:00`, purposeCategory: '教师代学生班级申请', purpose: '实验', people: 10, contactName: '教师一', contactPhone: '13800000000' });
    check('F05 代班级缺班级被拒', noClass.status === 400, JSON.stringify(noClass.data));
    const res1 = await req('POST', '/api/reservations', tTeacher, { labId: 1, startAt: `${date}T10:00:00`, endAt: `${date}T11:00:00`, purposeCategory: '教师代学生班级申请', className: '软件24-1', purpose: '实验', people: 10, contactName: '教师一', contactPhone: '13800000000' });
    check('F04 预约提交待审核', res1.status === 201 && res1.data.status === '待审核', JSON.stringify(res1.data));
    const dup = await req('POST', '/api/reservations', tTeacher, { labId: 1, startAt: `${date}T10:00:00`, endAt: `${date}T11:00:00`, purposeCategory: '教师组织实验', purpose: '实验', people: 10, contactName: '教师一', contactPhone: '13800000000' });
    check('F11 重复提交被拒409', dup.status === 409);
    // F10 越权：admin2 不负责实验室1
    const deny = await req('POST', `/api/reservations/${res1.data.id}/review`, tAdmin2, { decision: 'approve' });
    check('F10 无范围管理员审核被拒403', deny.status === 403, JSON.stringify(deny.data));
    const denyView = await req('GET', `/api/reservations/${res1.data.id}`, tTeacher2);
    check('F10 非申请人看详情被拒403', denyView.status === 403);
    // F06 审核通过 + 重复审核
    const ok = await req('POST', `/api/reservations/${res1.data.id}/review`, tAdmin, { decision: 'approve' });
    check('F06 管理员审核通过', ok.data.status === '已通过', JSON.stringify(ok.data));
    const again = await req('POST', `/api/reservations/${res1.data.id}/review`, tAdmin, { decision: 'approve' });
    check('F06 重复审核409已处理', again.status === 409);
    // 本人审核被拒：adminTeacher 提交后自己审
    const resSelf = await req('POST', '/api/reservations', tAT, { labId: 1, startAt: `${date}T14:00:00`, endAt: `${date}T15:00:00`, purposeCategory: '教师组织实验', purpose: '实验', people: 5, contactName: '管理员兼教师', contactPhone: '13800000001' });
    const selfReview = await req('POST', `/api/reservations/${resSelf.data.id}/review`, tAT, { decision: 'approve' });
    check('F10 本人审核被拒403', selfReview.status === 403, JSON.stringify(selfReview.data));
    // 撤回
    const wd = await req('POST', `/api/reservations/${resSelf.data.id}/withdraw`, tAT);
    check('F04 撤回成功', wd.data.status === '已撤回');
    // 取消已通过
    const res2 = await req('POST', '/api/reservations', tTeacher, { labId: 1, startAt: `${date}T16:00:00`, endAt: `${date}T17:00:00`, purposeCategory: '教师组织实验', purpose: '实验', people: 5, contactName: '教师一', contactPhone: '13800000000' });
    await req('POST', `/api/reservations/${res2.data.id}/review`, tAdmin, { decision: 'approve' });
    const cancel = await req('POST', `/api/reservations/${res2.data.id}/cancel`, tTeacher);
    check('F04 取消已通过成功', cancel.data.status === '已取消');
    // F07/F08 用后确认：直接改库结束时间到过去，触发待使用确认
    const { DatabaseSync } = require('node:sqlite');
    const db2 = new DatabaseSync(tmpDb);
    db2.prepare("UPDATE reservations SET end_at='2020-01-01T11:00:00' WHERE id=?").run(res1.data.id);
    db2.close();
    const detail = await req('GET', `/api/reservations/${res1.data.id}`, tTeacher);
    check('F07 到时转待使用确认', detail.data.status === '待使用确认', detail.data.status);
    const miss = await req('POST', `/api/reservations/${res1.data.id}/post-use`, tTeacher, { items: [true, true] });
    check('F07 漏选被拒', miss.status === 400);
    const noNote = await req('POST', `/api/reservations/${res1.data.id}/post-use`, tTeacher, { items: [true, false, true] });
    check('F07 异常无说明被拒', noNote.status === 400);
    const pu = await req('POST', `/api/reservations/${res1.data.id}/post-use`, tTeacher, { items: [true, false, true], exceptionNote: '设备未归位' });
    check('F07 异常转待异常处理', pu.data.status === '待异常处理', JSON.stringify(pu.data));
    const handleDeny = await req('POST', `/api/post-use/${res1.data.id}/handle`, tAdmin2, { result: '已处理' });
    check('F08 无范围结案被拒403', handleDeny.status === 403);
    const handle = await req('POST', `/api/post-use/${res1.data.id}/handle`, tAdmin, { result: '已归位结案' });
    check('F08 管理员结案已结束', handle.data.status === '已结束');
    // F09 借用闭环
    const eqs = await req('GET', '/api/equipments?labId=1', tTeacher);
    const eqId = eqs.data.items.find(e => e.canBorrow).id;
    const bor = await req('POST', '/api/borrowings', tTeacher, { labId: 1, equipmentIds: [eqId], purpose: '实验', pickupAt: `${date}T09:00:00`, returnAt: `${date}T18:00:00` });
    check('F09 借用申请待审批', bor.status === 201 && bor.data.status === '待院长审批', JSON.stringify(bor.data));
    const earlyDeliver = await req('POST', `/api/borrowings/${bor.data.id}/deliver`, tAdmin, {});
    check('F09 审批前交付被拒409', earlyDeliver.status === 409);
    const bApprove = await req('POST', `/api/borrowings/${bor.data.id}/review`, tDean, { decision: 'approve' });
    check('F09 院长通过待交付', bApprove.data.status === '待交付');
    const deliver = await req('POST', `/api/borrowings/${bor.data.id}/deliver`, tAdmin, { handoverNote: '完好' });
    check('F09 交付借用中', deliver.data.status === '借用中');
    const deliver2 = await req('POST', `/api/borrowings/${bor.data.id}/deliver`, tAdmin, {});
    check('F09 重复交付被拒409', deliver2.status === 409);
    const ret = await req('POST', `/api/borrowings/${bor.data.id}/return`, tAdmin, { damaged: false, note: '正常' });
    check('F09 归还验收已归还', ret.data.status === '已归还');
    // 首页可访问
    const home = await fetch(BASE + '/');
    const html = await home.text();
    check('F12 首页含实验室管理系统', html.includes('实验室管理系统'));
  } finally {
    server.kill();
    console.log(`\nTOTAL: ${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
}
main().catch(e => { console.error(e); server.kill(); process.exit(1); });
