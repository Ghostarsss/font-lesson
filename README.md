# 实验室管理系统（前端综合实训 2 · B0304115）

依据《计算与智能技术学院实验室管理系统 PRD V0.4》与《软件前端综合实训（2）》任务书。单人完成，指导教师：刘昭希。

## 技术路线
- 前端：原生 HTML5 + CSS3 + JavaScript(ES6+) + Fetch，无 Vue/React、无 CDN 硬依赖。Hash 路由单页应用，模块：`config/api/auth/ui/utils/i18n/router` + `views/*`。
- 后端（自建轻量后端）：Node 24 + Express + **Node 内置 `node:sqlite`**（未用 better-sqlite3，避免原生编译；实际所用即 node:sqlite）+ jsonwebtoken + bcryptjs + cors。Express 同时托管 `public/`，一条命令启动全栈。
- 自建理由：PRD 含院长双审批（创建+借用）、两级管理员范围、用后确认、双维度库存等特定规则，通用开源项目难以精确匹配；任务书允许使用团队/自建服务并要求说明来源与适配，故按 PRD 精确实现接口，接口清单见 `docs/接口清单.md`。

## 启动
```bash
npm install
npm run seed   # 幂等清库重建演示数据（生成 server/lab.db）
npm start      # 默认 http://127.0.0.1:3000 ，可用 PORT 环境变量改端口
npm test       # 接口集成测试（独立端口3100+临时库，不影响演示库）
```
数据库初始化即 `npm run seed`；删除 `server/lab.db` 后重跑 seed 可重建。切勿把真实密码/Token 提交到仓库。

## 演示账号（密码均为 123456，仅演示）
| 用户名 | 角色 | 说明 |
|---|---|---|
| super1 | 超级管理员 | 账号/角色/范围授权、审计 |
| dean1 | 院长 | 创建审批、借用审批 |
| teacher1 / teacher2 | 教师 | 预约、借用、用后确认 |
| admin1 | 二级管理员 | 负责实验室 1、2 |
| admin2 | 二级管理员 | 负责实验室 3 |
| adminTeacher | 教师+二级管理员 | 负责实验室1，用于验证本人审核被拒 |
| student1 | 学生 | 应被服务端拒绝登录 |

种子实验室：3 个已发布（教学30人/科研20人/教学40人）+1 个未发布，周一至周五 08:00–22:00；设备 8 台含正常/损坏/维修中/使用中示例。

## 集中配置（Q 项不写死）
`server/config.js` + `GET /api/config`：advanceHours=2、maxDays=14、cancelHours=1（Q3）、reviewDeadlineHours=1（Q7）、slotMinutes=30（Q3）、allowAdminRevoke（Q6）、postUseItems（Q14）、classInputMode（Q1）。Q1–Q16 均为待学院确认的建议值，代码注释已标 Q 编号，改配置即可调整。

## 功能清单
实验室筛选/详情/时段、创建申请与院长审批、档案发布/下架、开放规则/日期例外/教学维护/临时关闭预览确认、预约提交/撤回/取消/改期/审核/管理员撤销、用后确认与异常结案、设备库存双维度状态、借用申请/院长审批/交付/归还、站内消息去重、超管授权、审计日志。权限服务端校验角色+范围+归属，越权 403 不改状态并记审计；时段按 [start,end) 半开区间。

## 依赖及许可证
express(MIT)、jsonwebtoken(MIT)、bcryptjs(MIT)、cors(MIT)；Node 内置 node:sqlite。均为开源许可，本项目代码为实训自建。

## 无障碍与国际化
语义化 header/nav/main、label 关联、aria-label、键盘焦点可见、状态文字+颜色双标识、窄屏响应式；中英切换覆盖导航/登录/主要模块/常用提示并持久化。

## 已知限制
- 并发一致性为单进程顺序执行+状态校验，未做分布式锁；消息为站内消息同步写入（Q4 外部渠道待确认）。
- 周期排课/配额/统计导出等 PRD 待确认能力未实现（Q9/Q12），按任务书不作硬性要求。
- 演示密码与 JWT 密钥仅供本地演示，生产须更换并启用 HTTPS。

## AI 辅助标注提示（报告须如实填写）
本工程骨架与部分代码经 AI 辅助生成/修改，报告中须标注本人独立完成、复用与 AI 辅助的边界；答辩须能解释每个页面、事件函数与 API 调用并现场修改。Git 提交历史保留增量过程，请勿一次性提交冒充全过程。

## 文档
`docs/角色功能矩阵.md`、`docs/页面清单.md`、`docs/接口清单.md`、`docs/测试记录.md`
