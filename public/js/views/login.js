// 登录页：调用真实登录接口，学生账号由服务端拒绝并展示 message
window.Views = window.Views || {};
Views.login = function(el){
  el.innerHTML = `<div class="card" style="max-width:420px;margin:40px auto"><h2>${I18N.t('login')}</h2>
  <form id="loginForm"><label for="username">${I18N.t('username')}</label><input id="username" required autocomplete="username">
  <label for="password">${I18N.t('password')}</label><input id="password" type="password" required autocomplete="current-password">
  <p class="error" id="loginErr" role="alert"></p><button type="submit" style="width:100%">${I18N.t('login')}</button></form>
  <p>演示账号（密码 123456）：teacher1 / dean1 / admin1 / super1 / student1(应被拒)</p></div>`;
  document.getElementById('loginForm').addEventListener('submit', async (e)=>{
    e.preventDefault(); const btn=e.target.querySelector('button');
    await UI.withButton(btn, async()=>{
      try{ const d=await Api.post('/api/auth/login',{username:document.getElementById('username').value.trim(),password:document.getElementById('password').value});
        Auth.set(d.token,d.user); location.hash='#/dashboard'; Router.render();
      }catch(err){ document.getElementById('loginErr').textContent=err.message; }
    });
  });
};
