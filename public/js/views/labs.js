// 实验室列表+详情+时段：筛选条件真实传后端；时段状态文字+颜色双标识
Views.labs = async function(el){
  el.innerHTML=`<div class="card"><h2>${I18N.t('labs')}</h2><form id="f"><div class="row">
  <div><label for="qname">名称</label><input id="qname"></div>
  <div><label for="qtype">属性</label><select id="qtype"><option value="">全部</option><option>教学实验室</option><option>科研实验室</option></select></div>
  <div><label for="qloc">位置</label><input id="qloc"></div>
  <div><label for="qpeople">所需人数</label><input id="qpeople" type="number" min="1"></div></div>
  <button type="submit">${I18N.t('search')}</button></form><div id="list">${UI.loading()}</div></div>`;
  async function load(){
    const qs=new URLSearchParams(); const v=id=>document.getElementById(id).value.trim();
    if(v('qname'))qs.set('name',v('qname')); if(v('qtype'))qs.set('type',v('qtype')); if(v('qloc'))qs.set('location',v('qloc')); if(v('qpeople'))qs.set('people',v('qpeople'));
    try{ const d=await Api.get('/api/labs?'+qs.toString());
      document.getElementById('list').innerHTML = d.items.length? `<table><thead><tr><th>名称</th><th>属性</th><th>位置</th><th>容量</th><th>状态</th><th>操作</th></tr></thead><tbody>${d.items.map(l=>`<tr><td>${Utils.esc(l.name)}</td><td>${Utils.esc(l.type)}</td><td>${Utils.esc(l.location)}</td><td>${l.capacity}</td><td>${l.published?'已发布':'未发布'}</td><td><a href="#/labs/${l.id}">详情/时段</a></td></tr>`).join('')}</tbody></table>` : UI.empty();
    }catch(e){ document.getElementById('list').innerHTML=`<p class="error">${Utils.esc(e.message)}</p>`; }
  }
  document.getElementById('f').addEventListener('submit',e=>{e.preventDefault();load();}); load();
};
Views.labDetail = async function(el, id){
  el.innerHTML=UI.loading();
  try{
    const lab=await Api.get('/api/labs/'+id); const date=Utils.nextWeekday();
    const slots=await Api.get(`/api/labs/${id}/slots?date=${date}`);
    el.innerHTML=`<div class="card"><h2>${Utils.esc(lab.name)}</h2><p>${Utils.esc(lab.type)} · ${Utils.esc(lab.location)} · 容量 ${lab.capacity}人</p><p>${Utils.esc(lab.purpose||'')}</p><p>${Utils.esc(lab.instructions||'')}</p>
    <label for="slotDate">日期</label><input id="slotDate" type="date" value="${date}"><button id="reloadSlots" type="button">查看时段</button>
    <div id="slotBox" style="margin-top:12px"></div></div>`;
    function renderSlots(d){ document.getElementById('slotBox').innerHTML=`<div class="slot-grid">${d.slots.map(s=>`<div class="slot ${s.status}"><div>${s.start}-${s.end}</div>${Utils.badge(s.status)}${s.pendingCount!==undefined?`<div>待审 ${s.pendingCount}</div>`:''}${s.status==='可申请'&&Auth.hasRole('teacher')?`<div><a href="#/reserve?labId=${id}&date=${d.date}&start=${s.start}&end=${s.end}">预约</a></div>`:''}</div>`).join('')}</div>`; }
    renderSlots(slots);
    document.getElementById('reloadSlots').addEventListener('click', async()=>{ const d2=await Api.get(`/api/labs/${id}/slots?date=${document.getElementById('slotDate').value}`); renderSlots(d2); });
  }catch(e){ el.innerHTML=`<div class="card"><p class="error">${Utils.esc(e.message)}</p></div>`; }
};
