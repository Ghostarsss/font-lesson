// Hash 路由：未登录拦截 + 按角色生成菜单（前端隐藏不等于安全边界，服务端仍校验）
window.Router = {
  menus(){
    const items=[['#/dashboard',I18N.t('dashboard')],['#/labs',I18N.t('labs')],['#/equipments',I18N.t('equipments')],['#/notifications',I18N.t('notifications')]];
    if(Auth.hasRole('teacher')) items.push(['#/lab-apply','创建申请'],['#/my-lab-applications','我的创建申请'],['#/my-reservations',I18N.t('myReservations')],['#/borrow-apply','借用申请'],['#/my-borrowings','我的借用']);
    if(Auth.hasRole('dean')) items.push(['#/dean-lab-review','创建审批'],['#/dean-borrow-review','借用审批']);
    if(Auth.hasRole('lab_admin')) items.push(['#/admin-labs','档案维护'],['#/review-queue','审核队列'],['#/post-use-todos','异常待办'],['#/handover','交付归还'],['#/audit-logs','操作记录']);
    if(Auth.hasRole('super_admin')) items.push(['#/users','账号授权'],['#/audit-logs','操作记录']);
    return items;
  },
  renderNav(){
    const nav=document.getElementById('sideNav'); const u=Auth.user();
    document.getElementById('userInfo').textContent = u? `${u.displayName}（${(u.roles||[]).join('、')}）`:'';
    document.getElementById('logoutBtn').hidden=!u;
    nav.innerHTML = u? this.menus().map(([h,t])=>`<a href="${h}" class="${location.hash===h?'active':''}">${Utils.esc(t)}</a>`).join('') : '';
  },
  async render(){
    this.renderNav();
    const el=document.getElementById('app'); const hash=location.hash||'#/dashboard';
    const [path, qs] = hash.slice(2).split('?'); const params=new URLSearchParams(qs||'');
    if(path==='login'){ Views.login(el); return; }
    if(!Auth.user()){ location.hash='#/login'; Views.login(el); return; }
    const parts=path.split('/');
    try{
      if(path==='dashboard') await Views.dashboard(el);
      else if(path==='labs') await Views.labs(el);
      else if(parts[0]==='labs'&&parts[1]) await Views.labDetail(el, parts[1]);
      else if(path==='lab-apply') Views.labApply(el);
      else if(path==='my-lab-applications') await Views.myLabApplications(el);
      else if(path==='dean-lab-review') await Views.deanLabReview(el);
      else if(path==='admin-labs') await Views.adminLabs(el);
      else if(path==='reserve') Views.reserve(el, params);
      else if(path==='my-reservations') await Views.myReservations(el);
      else if(parts[0]==='reservations'&&parts[1]) await Views.reservationDetail(el, parts[1]);
      else if(path==='review-queue') await Views.reviewQueue(el);
      else if(path==='post-use-todos') await Views.postUseTodos(el);
      else if(path==='equipments') await Views.equipments(el);
      else if(path==='borrow-apply') await Views.borrowApply(el);
      else if(path==='my-borrowings') await Views.myBorrowings(el);
      else if(path==='dean-borrow-review') await Views.deanBorrowReview(el);
      else if(path==='handover') await Views.handover(el);
      else if(path==='notifications') await Views.notifications(el);
      else if(path==='users') await Views.users(el);
      else if(path==='audit-logs') await Views.auditLogs(el);
      else el.innerHTML=UI.empty('页面不存在');
    }catch(e){ el.innerHTML=`<div class="card"><p class="error">${Utils.esc(e.message)}</p></div>`; }
    el.focus();
  }
};
