// 异常待办：管理员登记处置结果结案
Views.postUseTodos = async function(el){
  el.innerHTML=UI.loading();
  try{ const d=await Api.get('/api/post-use/todos');
    el.innerHTML=`<div class="card"><h2>用后异常待办</h2>${d.items.length?d.items.map(r=>`<div class="card">预约 #${r.id} 异常：${Utils.esc(r.exception_note)}<div class="row"><input id="hr-${r.id}" placeholder="处置结果" aria-label="处置结果"><button data-id="${r.id}">结案</button></div></div>`).join(''):UI.empty()}</div>`;
    el.querySelectorAll('button[data-id]').forEach(b=>b.addEventListener('click',async()=>{ try{ await Api.post(`/api/post-use/${b.dataset.id}/handle`,{result:document.getElementById('hr-'+b.dataset.id).value}); UI.toast('已结案'); Views.postUseTodos(el);}catch(e){UI.toast(e.message);} }));
  }catch(e){ el.innerHTML=`<p class="error">${Utils.esc(e.message)}</p>`; }
};
