(function () {
  'use strict';
  // OAuth 回调页（静态，托管在发起源域名下）：把 code+state 交给 blog-server 换取 session，
  // session 存进当前域的 localStorage，然后回发起页。这样 github.io 发起的登录全程留在 github.io。
  var BLOG = 'https://blog.tmoc.qzz.io';
  var ALLOWED = ['https://t1mmoc.github.io', 'https://blog.tmoc.qzz.io'];
  var provider = document.documentElement.getAttribute('data-provider') || 'github';
  var q = new URLSearchParams(location.search);
  var code = q.get('code');
  var state = q.get('state');
  var err = q.get('error');
  var msg = document.getElementById('authMsg');

  function setMsg(text, kind) {
    if (!msg) return;
    msg.textContent = text || '';
    msg.className = 'msg' + (kind ? ' ' + kind : '');
  }

  if (err) {
    setMsg(err === 'access_denied' ? '已取消授权，未登录。' : ('登录失败：' + err), 'err');
    return;
  }
  if (!code || !state) {
    setMsg('登录回调参数不完整，请重新登录。', 'err');
    return;
  }
  // 与发起时写入 sessionStorage 的 state 比对（只对经 /login 或 /settings 发起、有记录的流生效）
  try {
    var saved = sessionStorage.getItem('tmoc_auth_state');
    if (saved && saved !== state) {
      setMsg('登录状态与当前浏览器不匹配，请回到登录页重新登录。', 'err');
      return;
    }
    sessionStorage.removeItem('tmoc_auth_state');
  } catch (e) {}
  // 先把 code/state 从地址栏抹掉
  try { history.replaceState({}, '', location.pathname); } catch (e) {}

  var api = BLOG + (provider === 'td' ? '/api/auth/callback/platform' : '/api/auth/callback') +
    '?code=' + encodeURIComponent(code) + '&state=' + encodeURIComponent(state) + '&json=1';
  setMsg('正在完成登录…', '');
  fetch(api, { cache: 'no-store', headers: { Accept: 'application/json' } })
    .then(function (r) { return r.json().catch(function () { return null; }); })
    .then(function (d) {
      if (!d || !d.ok) {
        setMsg((d && d.message) || '登录失败，请重试。', 'err');
        return;
      }
      if (d.session) {
        try {
          localStorage.setItem('blog_session', d.session);
          localStorage.removeItem('tmoc_bg_me');
        } catch (e) {}
      }
      setMsg('登录成功，正在返回…', 'ok');
      var target = (typeof d.redirect === 'string' && d.redirect) ? d.redirect : '/';
      // 只允许白名单内的回跳（后端也会校验，这里再兜一层）
      try {
        var u = new URL(target, location.origin);
        if (ALLOWED.indexOf(u.origin) < 0 && u.origin !== location.origin) target = '/';
      } catch (e) { target = '/'; }
      location.replace(target);
    })
    .catch(function () {
      setMsg('无法连接登录服务（blog.tmoc.qzz.io），请检查网络后重试。', 'err');
    });
})();
