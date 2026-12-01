// 角色工作台：按角色展示快捷入口与待办计数
Views.dashboard = async function(el){
  const u=Auth.user(); el.innerHTML=UI.loading();
  let extra='';
  try{
    if(Auth.hasRole('lab_admin')){ const q=await Api.get('/api/reservations/queue'); extra+=`<p>待审核预约：<strong>${q.pendingCount}</strong></p>`; }
    if(Auth.hasRole('dean')){ const a=await Api.get('/api/lab-applications/pending'); const b=await Api.get('/api/borrowings/pending'); extra+=`<p>待审批创建申请：${a.items.length}；待审批借用：${b.items.length}</p>`; }
    const n=await Api.get('/api/notifications'); extra+=`<p>未读消息：${n.items.filter(x=>!x.is_read).length}</p>`;
  }catch(e){ extra=`<p class="error">${Utils.esc(e.message)}</p>`; }
  el.innerHTML=`<div class="card"><h2>${I18N.t('dashboard')}</h2><p>欢迎，${Utils.esc(u.displayName)}（${Utils.esc((u.roles||[]).join('、'))}）</p>${extra}
  <div class="row"><a href="#/labs"><button>${I18N.t('labs')}</button></a><a href="#/notifications"><button class="secondary">${I18N.t('notifications')}</button></a></div></div>`;
};
