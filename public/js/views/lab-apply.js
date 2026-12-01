// 创建申请+我的申请+院长审批
Views.labApply = function(el){
  el.innerHTML=`<div class="card"><h2>实验室创建申请</h2><form id="f">
  <label for="name">实验室名称</label><input id="name" required>
  <label for="type">属性</label><select id="type" required><option value="">请选择</option><option>教学实验室</option><option>科研实验室</option></select>
  <label for="location">位置</label><input id="location" required>
  <label for="capacity">容量</label><input id="capacity" type="number" min="1" required>
  <label for="purpose">用途说明</label><textarea id="purpose"></textarea>
  <p class="error" id="err"></p><button type="submit">${I18N.t('submit')}</button></form></div>`;
  document.getElementById('f').addEventListener('submit', async e=>{ e.preventDefault();
    await UI.withButton(e.target.querySelector('button'), async()=>{
      try{ await Api.post('/api/lab-applications',{name:document.getElementById('name').value.trim(),type:document.getElementById('type').value,location:document.getElementById('location').value.trim(),capacity:Number(document.getElementById('capacity').value),purpose:document.getElementById('purpose').value}); UI.toast(I18N.t('success')); location.hash='#/my-lab-applications'; }
      catch(err){ document.getElementById('err').textContent=err.message; } });
  });
};
Views.myLabApplications = async function(el){
  el.innerHTML=UI.loading();
  try{ const d=await Api.get('/api/lab-applications/mine');
    el.innerHTML=`<div class="card"><h2>我的创建申请</h2>${d.items.length?`<table><thead><tr><th>名称</th><th>属性</th><th>状态</th><th>原因/档案</th></tr></thead><tbody>${d.items.map(a=>`<tr><td>${Utils.esc(a.name)}</td><td>${Utils.esc(a.type)}</td><td>${Utils.esc(a.status)}</td><td>${Utils.esc(a.review_reason||(a.created_lab_id?('档案 #'+a.created_lab_id):''))}</td></tr>`).join('')}</tbody></table>`:UI.empty()}</div>`;
  }catch(e){ el.innerHTML=`<p class="error">${Utils.esc(e.message)}</p>`; }
};
Views.deanLabReview = async function(el){
  el.innerHTML=UI.loading();
  try{ const d=await Api.get('/api/lab-applications/pending');
    el.innerHTML=`<div class="card"><h2>院长创建审批</h2>${d.items.length?d.items.map(a=>`<div class="card"><strong>${Utils.esc(a.name)}</strong> ${Utils.esc(a.type)} 申请人:${Utils.esc(a.applicant_name)}<div class="row"><button data-act="approve" data-id="${a.id}">通过</button><input id="reason-${a.id}" placeholder="驳回原因" aria-label="驳回原因"><button class="danger" data-act="reject" data-id="${a.id}">驳回</button></div></div>`).join(''):UI.empty()}</div>`;
    el.querySelectorAll('button[data-act]').forEach(b=>b.addEventListener('click', async()=>{
      const id=b.dataset.id; const body={decision:b.dataset.act}; if(b.dataset.act==='reject') body.reason=document.getElementById('reason-'+id).value;
      try{ await Api.post(`/api/lab-applications/${id}/review`, body); UI.toast(I18N.t('success')); Views.deanLabReview(el); }catch(e){ UI.toast(e.message); }
    }));
  }catch(e){ el.innerHTML=`<p class="error">${Utils.esc(e.message)}</p>`; }
};
