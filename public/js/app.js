// 应用入口：恢复登录态、拉取服务端配置、绑定全局按钮、监听路由变化
(async function(){
  document.getElementById('langBtn').addEventListener('click', ()=>I18N.toggle());
  document.getElementById('logoutBtn').addEventListener('click', ()=>{ Auth.clear(); location.hash='#/login'; Router.render(); });
  try{ AppConfig.serverConfig = await Api.get('/api/config'); }catch(e){ console.warn('配置拉取失败', e); }
  await Auth.restore();
  window.addEventListener('hashchange', ()=>Router.render());
  Router.render();
})();
