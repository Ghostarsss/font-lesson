// 种子数据：幂等清库重建。账号密码均为 123456（仅演示，生产须改密）
const bcrypt = require('bcryptjs');
const { db } = require('./db');
const { nowISO } = require('./helpers');

function seed() {
  const tables = ['notifications','audit_logs','borrowing_items','borrowings','post_use_checks','reservations','occupancies','date_exceptions','open_rules','lab_admins','lab_applications','equipments','labs','users'];
  db.exec('PRAGMA foreign_keys=OFF;');
  for (const t of tables) db.exec(`DELETE FROM ${t}; DELETE FROM sqlite_sequence WHERE name='${t}';`);
  db.exec('PRAGMA foreign_keys=ON;');
  const hash = bcrypt.hashSync('123456', 8);
  const insUser = db.prepare('INSERT INTO users(username,password_hash,display_name,roles,created_at) VALUES(?,?,?,?,?)');
  const users = {};
  const defs = [
    ['super1','超级管理员',['super_admin']],
    ['dean1','院长',['dean']],
    ['teacher1','教师一',['teacher']],
    ['teacher2','教师二',['teacher']],
    ['admin1','管理员一',['lab_admin']],
    ['admin2','管理员二',['lab_admin']],
    ['adminTeacher','管理员兼教师',['teacher','lab_admin']],
    ['student1','学生一',['student']],
  ];
  for (const [u,n,r] of defs) { const info = insUser.run(u, hash, n, JSON.stringify(r), nowISO()); users[u] = Number(info.lastInsertRowid); }
  const insLab = db.prepare('INSERT INTO labs(name,type,location,capacity,purpose,instructions,published,updated_at) VALUES(?,?,?,?,?,?,?,?)');
  const lab1 = Number(insLab.run('计算实验室A','教学实验室','实验楼301',30,'程序设计实验','请保持整洁，离场关机',1,nowISO()).lastInsertRowid);
  const lab2 = Number(insLab.run('智能科研实验室','科研实验室','实验楼402',20,'科研项目','需提前预约',1,nowISO()).lastInsertRowid);
  const lab3 = Number(insLab.run('网络实验室','教学实验室','实验楼305',40,'网络实验','',1,nowISO()).lastInsertRowid);
  const lab4 = Number(insLab.run('新建未发布实验室','教学实验室','实验楼310',25,'待配置','',0,nowISO()).lastInsertRowid);
  const insAdmin = db.prepare('INSERT INTO lab_admins(user_id,lab_id,granted_by) VALUES(?,?,?)');
  insAdmin.run(users.admin1, lab1, users.super1); insAdmin.run(users.admin1, lab2, users.super1);
  insAdmin.run(users.admin2, lab3, users.super1);
  insAdmin.run(users.adminTeacher, lab1, users.super1);
  insAdmin.run(users.admin1, lab4, users.super1);
  const insRule = db.prepare('INSERT INTO open_rules(lab_id,weekday,start_time,end_time) VALUES(?,?,?,?)');
  for (const labId of [lab1,lab2,lab3,lab4]) for (let d=1;d<=5;d++) insRule.run(labId, d, '08:00','22:00');
  const insEq = db.prepare('INSERT INTO equipments(asset_code,name,lab_id,location,borrowable,occupancy_status,condition_status,updated_at) VALUES(?,?,?,?,?,?,?,?)');
  insEq.run('EQ001','示波器',lab1,'柜1',1,'空闲','正常',nowISO());
  insEq.run('EQ002','信号发生器',lab1,'柜1',1,'空闲','正常',nowISO());
  insEq.run('EQ003','开发板套件',lab1,'柜2',1,'使用中','正常',nowISO());
  insEq.run('EQ004','高性能工作站',lab2,'工位1',1,'空闲','正常',nowISO());
  insEq.run('EQ005','GPU服务器',lab2,'机房',0,'空闲','正常',nowISO());
  insEq.run('EQ006','交换机',lab3,'柜1',1,'空闲','损坏',nowISO());
  insEq.run('EQ007','路由器',lab3,'柜1',1,'空闲','维修中',nowISO());
  insEq.run('EQ008','网线测试仪',lab3,'柜2',1,'空闲','正常',nowISO());
  console.log('seed done. labs:', lab1, lab2, lab3, lab4, 'users:', users);
}
if (require.main === module) seed();
module.exports = { seed };
