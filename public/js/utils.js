// 工具函数：时间格式化、校验、转义（答辩可讲：统一处理避免各页重复）
window.Utils = {
  esc(s){ return String(s??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); },
  fmtDT(s){ if(!s) return '-'; return s.replace('T',' ').slice(0,16); },
  today(){ return new Date().toISOString().slice(0,10); },
  plusDays(n){ const d=new Date(); d.setDate(d.getDate()+n); return d.toISOString().slice(0,10); },
  // 下一个工作日（种子开放周一至周五，演示默认选工作日）
  nextWeekday(){ const d=new Date(); d.setDate(d.getDate()+3); while([0,6].includes(d.getDay())) d.setDate(d.getDate()+1); return d.toISOString().slice(0,10); },
  badge(status){ const ok=['已通过','已结束','已归还','可申请','正常','空闲']; const bad=['已驳回','已失效','损坏','停用']; const warn=['待审核','待使用确认','待异常处理','待交付','借用中','待院长审批','已预留','使用中','维修中']; const cls=ok.includes(status)?'ok':bad.includes(status)?'bad':warn.includes(status)?'warn':'muted'; return `<span class="badge ${cls}">${Utils.esc(status)}</span>`; }
};
