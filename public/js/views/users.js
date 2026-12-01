// 超管账号授权：角色与实验室范围分配（服务端校验，前端仅展示）
Views.users = async function(el){
  el.innerHTML=UI.loading();
  try{ const d=await Api.get('/api/users');
    el.innerHTML=`<div class="card"><h2>账号与授权</h2><table><thead><tr><th>用户</th><th>角色</th><th>负责实验室</th><th>授权</th></tr></thead><tbody>${d.items.map(u=>`<tr><td>${Utils.esc(u.displayName)}(${Utils.esc(u.username)})</td><td>${Utils.esc((u.roles||[]).join(','))}</td><td>${(u.adminLabIds||[]).join(',')}</td><td><input id="lab-${u.id}" type="number" placeholder="实验室ID" aria-label="实验室ID" style="width:90px"><button data-grant="${u.id}">授权</button></td></tr>`).join('')}</tbody></table></div>`;
    el.querySelectorAll('[data-grant]').forEach(b=>b.addEventListener('click',async()=>{ try{ await Api.post(`/api/users/${b.dataset.grant}/lab-admin`,{labId:Number(document.getElementById('lab-'+b.dataset.grant).value)}); UI.toast('已授权'); Views.users(el);}catch(e){UI.toast(e.message);} }));
  }catch(e){ el.innerHTML=`<p class="error">${Utils.esc(e.message)}</p>`; }
};
