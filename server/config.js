// 集中配置：PRD 待确认参数一律走这里，禁止在业务代码写死为确定规则
// Q3: advanceHours/maxDays/cancelHours/slotMinutes；Q7: reviewDeadlineHours；Q6: 管理员撤销开关
module.exports = {
  port: Number(process.env.PORT || 3000),
  jwtSecret: process.env.JWT_SECRET || 'lab-demo-secret-change-in-production',
  jwtExpiresIn: '12h',
  // Q3 建议值（待学院确认）
  advanceHours: 2,        // 提交须至少提前小时数
  maxDays: 14,            // 最远可约天数（提交日为第0日）
  cancelHours: 1,         // 本人取消/改期须至少提前小时数
  slotMinutes: 30,        // 时间粒度
  // Q7 建议值（待确认）：审核截止点 = 开始时间 - reviewDeadlineHours
  reviewDeadlineHours: 1,
  // Q6 建议：是否允许管理员撤销未开始的已通过预约
  allowAdminRevoke: true,
  // Q14 建议：用后确认检查项
  postUseItems: ['场地及桌椅是否已复原', '设备及配件是否已按要求归位', '是否已完成清洁及离场检查'],
  // Q1 建议：班级录入方式（手填），待确认
  classInputMode: 'manual',
};
