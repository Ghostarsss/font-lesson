// 操作记录：按权限范围展示审计摘要
Views.auditLogs = async function(el){
  el.innerHTML=UI.loading();
  try{ const d=await Api.get('/api/audit-logs');
    el.innerHTML=`<div class="card"><h2>操作记录</h2>${d.items.length?`<table><thead><tr><th>时间</th><th>动作</th><th>对象</th><th>详情</th></tr></thead><tbody>${d.items.map(a=>`<tr><td>${Utils.fmtDT(a.created_at)}</td><td>${Utils.esc(a.action)}</td><td>${Utils.esc(a.target_type)}#${a.target_id||''}</td><td>${Utils.esc(a.detail||'')}</td></tr>`).join('')}</tbody></table>`:UI.empty()}</div>`;
  }catch(e){ el.innerHTML=`<p class="error">${Utils.esc(e.message)}</p>`; }
};
