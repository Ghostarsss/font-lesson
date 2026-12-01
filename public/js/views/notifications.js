// 站内消息：仅本人可见，可标记已读
Views.notifications = async function(el){
  el.innerHTML=UI.loading();
  try{ const d=await Api.get('/api/notifications');
    el.innerHTML=`<div class="card"><h2>${I18N.t('notifications')}</h2><button id="readAll">全部已读</button>${d.items.length?d.items.map(n=>`<div class="card"><strong>${Utils.esc(n.title)}</strong> ${n.is_read?'(已读)':'(未读)'}<p>${Utils.esc(n.body)}</p><small>${Utils.fmtDT(n.created_at)}</small> ${n.ref_id?`<a href="#/reservations/${n.ref_id}">查看</a>`:''}</div>`).join(''):UI.empty()}</div>`;
    document.getElementById('readAll').addEventListener('click',async()=>{ await Api.post('/api/notifications/read-all'); Views.notifications(el); });
  }catch(e){ el.innerHTML=`<p class="error">${Utils.esc(e.message)}</p>`; }
};
