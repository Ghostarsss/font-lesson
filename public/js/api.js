// Fetch 封装：自动带 Token、统一错误 {error,message}、统一 loading 提示
window.Api = {
  async request(method, path, body){
    const headers = { 'Content-Type':'application/json' };
    const token = localStorage.getItem('token');
    if(token) headers.Authorization = 'Bearer '+token;
    let res;
    try { res = await fetch(AppConfig.apiBase+path, { method, headers, body: body?JSON.stringify(body):undefined }); }
    catch(e){ throw new Error('网络异常，请检查服务是否启动'); }
    const data = await res.json().catch(()=>({}));
    if(!res.ok){ if(res.status===401){ Auth.clear(); } throw new Error(data.message || ('请求失败 '+res.status)); }
    return data;
  },
  get(p){ return this.request('GET', p); }, post(p,b){ return this.request('POST', p, b||{}); },
  put(p,b){ return this.request('PUT', p, b||{}); }, del(p){ return this.request('DELETE', p); }
};
