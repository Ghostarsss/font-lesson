// 我的预约+详情时间线+撤回/取消/改期/用后确认入口
Views.myReservations = async function(el){
  el.innerHTML=UI.loading();
  try{ const d=await Api.get('/api/reservations/mine');
    el.innerHTML=`<div class="card"><h2>${I18N.t('myReservations')}</h2>${d.items.length?`<table><thead><tr><th>编号</th><th>实验室</th><th>时间</th><th>状态</th><th>操作</th></tr></thead><tbody>${d.items.map(r=>`<tr><td>#${r.id}</td><td>${Utils.esc(r.labName)}</td><td>${Utils.fmtDT(r.start_at)} ~ ${Utils.fmtDT(r.end_at)}</td><td>${Utils.badge(r.status)}</td><td><a href="#/reservations/${r.id}">详情</a></td></tr>`).join('')}</tbody></table>`:UI.empty()}</div>`;
  }catch(e){ el.innerHTML=`<p class="error">${Utils.esc(e.message)}</p>`; }
};
Views.reservationDetail = async function(el, id){
  el.innerHTML=UI.loading();
  try{ const r=await Api.get('/api/reservations/'+id);
    const isOwner = Auth.user().id===r.applicant_id;
    let actions='';
    if(isOwner && r.status==='待审核') actions+=`<button id="withdrawBtn">撤回</button>`;
    if(isOwner && r.status==='已通过') actions+=`<button id="cancelBtn" class="danger">取消预约</button> <button id="reschedBtn" class="secondary">发起改期</button>`;
    if(Auth.hasRole('lab_admin') && r.status==='已通过') actions+=` <input id="revokeReason" placeholder="撤销原因" aria-label="撤销原因"><button id="revokeBtn" class="danger">管理员撤销</button>`;
    let postUse='';
    if(isOwner && r.status==='待使用确认'){
      postUse=`<div class="card"><h3>使用后确认</h3><form id="puForm">${r.postUseItems.map((it,i)=>`<fieldset><legend>${Utils.esc(it)}</legend><label><input type="radio" name="item${i}" value="true"> 是</label><label><input type="radio" name="item${i}" value="false"> 否</label></fieldset>`).join('')}<label for="exNote">异常说明（有否必填）</label><textarea id="exNote"></textarea><p class="error" id="puErr"></p><button type="submit">提交确认</button></form></div>`;
    }
    el.innerHTML=`<div class="card"><h2>预约 #${r.id}</h2><p>${Utils.esc(r.labName)} ${Utils.fmtDT(r.start_at)} ~ ${Utils.fmtDT(r.end_at)}</p><p>状态：${Utils.badge(r.status)} ${r.result_reason?('原因：'+Utils.esc(r.result_reason)):''}</p>
    ${r.summaryOnly?'<p>超级管理员仅见摘要</p>':`<p>用途：${Utils.esc(r.purpose||'')} 班级：${Utils.esc(r.class_name||'-')} 人数：${r.people||'-'}</p>`}
    <div>${actions}</div><h3>时间线</h3><ul>${(r.timeline||[]).map(t=>`<li>${Utils.fmtDT(t.created_at)} ${Utils.esc(t.action)} ${Utils.esc(t.detail||'')}</li>`).join('')||'<li>暂无</li>'}</ul></div>${postUse}
    <div class="card" id="reschedBox" hidden><h3>改期（原预约保留至审核结果）</h3><label>新日期</label><input id="rd" type="date" value="${Utils.nextWeekday()}"><div class="row"><div><label>开始</label><input id="rs" type="time" step="1800" value="14:00"></div><div><label>结束</label><input id="re" type="time" step="1800" value="15:00"></div></div><button id="doResched">提交改期</button></div>`;
    const bind=(bid,fn)=>{ const b=document.getElementById(bid); if(b) b.addEventListener('click',fn); };
    bind('withdrawBtn', async()=>{ try{ await Api.post(`/api/reservations/${id}/withdraw`); UI.toast('已撤回'); Views.reservationDetail(el,id);}catch(e){UI.toast(e.message);} });
    bind('cancelBtn', async()=>{ try{ await Api.post(`/api/reservations/${id}/cancel`); UI.toast('已取消'); Views.reservationDetail(el,id);}catch(e){UI.toast(e.message);} });
    bind('revokeBtn', async()=>{ try{ await Api.post(`/api/reservations/${id}/revoke`,{reason:document.getElementById('revokeReason').value}); UI.toast('已撤销'); Views.reservationDetail(el,id);}catch(e){UI.toast(e.message);} });
    bind('reschedBtn', ()=>{ document.getElementById('reschedBox').hidden=false; });
    bind('doResched', async()=>{ try{ await Api.post(`/api/reservations/${id}/reschedule`,{startAt:`${document.getElementById('rd').value}T${document.getElementById('rs').value}:00`,endAt:`${document.getElementById('rd').value}T${document.getElementById('re').value}:00`}); UI.toast('改期已提交，原预约仍有效'); location.hash='#/my-reservations'; }catch(e){UI.toast(e.message);} });
    const pu=document.getElementById('puForm');
    if(pu) pu.addEventListener('submit', async e=>{ e.preventDefault();
      const items=r.postUseItems.map((_,i)=>{ const sel=pu.querySelector(`input[name=item${i}]:checked`); return sel? sel.value==='true' : null; });
      if(items.some(v=>v===null)){ document.getElementById('puErr').textContent='请逐项选择，不可漏选'; return; }
      if(items.some(v=>v===false) && !document.getElementById('exNote').value.trim()){ document.getElementById('puErr').textContent='有异常须填写说明'; return; }
      try{ await Api.post(`/api/reservations/${id}/post-use`,{items,exceptionNote:document.getElementById('exNote').value}); UI.toast('已提交'); Views.reservationDetail(el,id); }catch(err){ document.getElementById('puErr').textContent=err.message; }
    });
  }catch(e){ el.innerHTML=`<div class="card"><p class="error">${Utils.esc(e.message)}</p></div>`; }
};
