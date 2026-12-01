// 登录态管理：Token 存 localStorage，刷新后恢复；未登录由路由拦截
window.Auth = {
  user(){ try{ return JSON.parse(localStorage.getItem('user')||'null'); }catch{ return null; } },
  set(token,user){ localStorage.setItem('token',token); localStorage.setItem('user',JSON.stringify(user)); },
  clear(){ localStorage.removeItem('token'); localStorage.removeItem('user'); },
  hasRole(r){ const u=this.user(); return !!u && (u.roles||[]).includes(r); },
  async restore(){ if(!localStorage.getItem('token')) return null; try{ const d=await Api.get('/api/auth/me'); localStorage.setItem('user',JSON.stringify(d.user)); return d.user; }catch{ this.clear(); return null; } }
};
