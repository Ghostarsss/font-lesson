// UI 工具：toast 提示、空态、按钮防重复提交
window.UI = {
  toast(msg){ const el=document.getElementById('toast'); el.textContent=msg; el.style.display='block'; setTimeout(()=>el.style.display='none', 3200); },
  empty(msg){ return `<div class="empty">${Utils.esc(msg||I18N.t('empty'))}</div>`; },
  loading(){ return `<div class="empty">${I18N.t('loading')}</div>`; },
  async withButton(btn, fn){ btn.disabled=true; const old=btn.textContent; btn.textContent='提交中...'; try{ await fn(); } finally { btn.disabled=false; btn.textContent=old; } }
};
