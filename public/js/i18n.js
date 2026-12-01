// 中英字典与切换（覆盖导航/登录/主要模块/常用提示），持久化到 localStorage
window.I18N = {
  dict: {
    zh: { appTitle:'实验室管理系统', logout:'退出登录', login:'登录', username:'用户名', password:'密码', dashboard:'工作台', labs:'实验室', myReservations:'我的预约', equipments:'设备', notifications:'站内消息', submit:'提交', cancel:'取消', search:'查询', loading:'加载中...', empty:'暂无数据', success:'操作成功' },
    en: { appTitle:'Lab Management System', logout:'Log out', login:'Log in', username:'Username', password:'Password', dashboard:'Dashboard', labs:'Labs', myReservations:'My Reservations', equipments:'Equipment', notifications:'Notifications', submit:'Submit', cancel:'Cancel', search:'Search', loading:'Loading...', empty:'No data', success:'Success' }
  },
  lang: localStorage.getItem('lang') || 'zh',
  t(k){ return (this.dict[this.lang] && this.dict[this.lang][k]) || k; },
  toggle(){ this.lang = this.lang==='zh'?'en':'zh'; localStorage.setItem('lang', this.lang); document.documentElement.lang = this.lang==='zh'?'zh-CN':'en'; document.getElementById('langBtn').textContent = this.lang==='zh'?'EN':'中文'; if(window.Router) Router.render(); }
};
