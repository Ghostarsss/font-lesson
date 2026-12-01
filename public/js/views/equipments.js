// 设备列表：双维度状态展示，可借以服务端 canBorrow 为准
Views.equipments = async function(el){
  el.innerHTML=UI.loading();
  try{ const d=await Api.get('/api/equipments');
    el.innerHTML=`<div class="card"><h2>${I18N.t('equipments')}</h2><table><thead><tr><th>资产标识</th><th>名称</th><th>实验室ID</th><th>占用状态</th><th>设备状况</th><th>可借</th></tr></thead><tbody>${d.items.map(e=>`<tr><td>${Utils.esc(e.asset_code)}</td><td>${Utils.esc(e.name)}</td><td>${e.lab_id}</td><td>${Utils.badge(e.occupancy_status)}</td><td>${Utils.badge(e.condition_status)}</td><td>${e.canBorrow?'可借':'不可借'}</td></tr>`).join('')}</tbody></table></div>`;
  }catch(e){ el.innerHTML=`<p class="error">${Utils.esc(e.message)}</p>`; }
};
