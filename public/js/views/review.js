// 审核队列：通过/带原因驳回，服务端状态为准
Views.reviewQueue = async function(el){
  el.innerHTML=UI.loading();
  try{ const d=await Api.get('/api/reservations/queue');
    el.innerHTML=`<div class="card"><h2>审核队列（待审 ${d.pendingCount}）</h2>${d.items.length?d.items.map(r=>`<div class="card"><strong>#${r.id} ${Utils.esc(r.labName)}</strong> ${Utils.fmtDT(r.start_at)}~${Utils.fmtDT(r.end_at)} 申请人:${Utils.esc(r.applicantName)} 班级:${Utils.esc(r.class_name||'-')} 截止:${Utils.fmtDT(r.review_deadline)}<div class="row"><button data-a="approve" data-id="${r.id}">通过</button><input id="rr-${r.id}" placeholder="驳回原因" aria-label="驳回原因"><button class="danger" data-a="reject" data-id="${r.id}">驳回</button><a href="#/reservations/${r.id}">详情</a></div></div>`).join(''):UI.empty()}</div>`;
    el.querySelectorAll('button[data-a]').forEach(b=>b.addEventListener('click',async()=>{ const body={decision:b.dataset.a}; if(b.dataset.a==='reject') body.reason=document.getElementById('rr-'+b.dataset.id).value; try{ await Api.post(`/api/reservations/${b.dataset.id}/review`,body); UI.toast('已处理'); Views.reviewQueue(el);}catch(e){UI.toast(e.message);} }));
  }catch(e){ el.innerHTML=`<p class="error">${Utils.esc(e.message)}</p>`; }
};
