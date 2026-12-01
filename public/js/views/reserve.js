// 预约表单：代班级必填、时间先后、人数校验；失败保留输入展示服务端 message
Views.reserve = function(el, params){
  const labId=params.get('labId')||''; const date=params.get('date')||Utils.nextWeekday(); const start=params.get('start')||'10:00'; const end=params.get('end')||'11:00';
  const u=Auth.user();
  el.innerHTML=`<div class="card"><h2>预约申请</h2><form id="f">
  <label for="labId">实验室ID</label><input id="labId" type="number" value="${Utils.esc(labId)}" required>
  <div class="row"><div><label for="date">日期</label><input id="date" type="date" value="${date}" required></div>
  <div><label for="start">开始</label><input id="start" type="time" step="1800" value="${start}" required></div>
  <div><label for="end">结束</label><input id="end" type="time" step="1800" value="${end}" required></div></div>
  <label for="cat">用途类别</label><select id="cat"><option>教师组织实验</option><option>教师代学生班级申请</option></select>
  <div id="classBox" hidden><label for="className">相关班级（代申请必填）</label><input id="className"></div>
  <label for="purpose">用途说明</label><textarea id="purpose" required></textarea>
  <label for="people">参与人数</label><input id="people" type="number" min="1" value="10" required>
  <div class="row"><div><label for="cname">联系人</label><input id="cname" value="${Utils.esc(u.displayName)}" required></div>
  <div><label for="cphone">联系方式</label><input id="cphone" required></div></div>
  <p class="error" id="err" role="alert"></p><button type="submit">${I18N.t('submit')}</button></form></div>`;
  const cat=document.getElementById('cat');
  cat.addEventListener('change',()=>{ document.getElementById('classBox').hidden = cat.value!=='教师代学生班级申请'; });
  document.getElementById('f').addEventListener('submit', async e=>{ e.preventDefault();
    const d=document.getElementById('date').value, s=document.getElementById('start').value, en=document.getElementById('end').value;
    if(s>=en){ document.getElementById('err').textContent='结束时间须晚于开始时间'; return; }
    if(cat.value==='教师代学生班级申请' && !document.getElementById('className').value.trim()){ document.getElementById('err').textContent='代学生班级申请须填写班级'; return; }
    await UI.withButton(e.target.querySelector('button'), async()=>{
      try{ await Api.post('/api/reservations',{labId:Number(document.getElementById('labId').value),startAt:`${d}T${s}:00`,endAt:`${d}T${en}:00`,purposeCategory:cat.value,className:document.getElementById('className').value.trim(),purpose:document.getElementById('purpose').value,people:Number(document.getElementById('people').value),contactName:document.getElementById('cname').value,contactPhone:document.getElementById('cphone').value});
        UI.toast(I18N.t('success')); location.hash='#/my-reservations';
      }catch(err){ document.getElementById('err').textContent=err.message; } });
  });
};
