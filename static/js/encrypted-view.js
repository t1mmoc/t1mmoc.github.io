(function () {
  'use strict';
  var API = 'https://blog.tmoc.qzz.io';
  var API_TIMEOUT = 10000;
  var IDLE_TIMEOUT = 15000;
  var RENDER_TIMEOUT = 15000;
  var MAX_ATTEMPTS = 2;

  function b64ToBytes(b) {
    var s = String(b == null ? '' : b).trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!s) throw new Error('empty base64');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('bad base64');
    while (s.length % 4) s += '=';
    var bin = atob(s);
    var u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function bytesHuman(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }
  function concat(chunks) {
    var total = 0, i;
    for (i = 0; i < chunks.length; i++) total += chunks[i].length;
    var out = new Uint8Array(total), off = 0;
    for (i = 0; i < chunks.length; i++) { out.set(chunks[i], off); off += chunks[i].length; }
    return out;
  }
  function errorName(e) {
    if (!e) return 'unknown';
    return e.name || e.message || String(e);
  }
  function fetchWithTimeout(url, options, timeout) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeout);
    options = options || {};
    options.signal = ctrl.signal;
    return fetch(url, options).finally(function () { clearTimeout(timer); });
  }
  function injectProbe(html) {
    var probe = '<script>(function(){function ping(){try{parent.postMessage({type:"ev:ready"},"*")}catch(e){}}if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",ping);else ping();})();<\/script>';
    var m = /<head[^>]*>/i.exec(html);
    if (m) {
      var at = m.index + m[0].length;
      return html.slice(0, at) + probe + html.slice(at);
    }
    return probe + html;
  }
  function clearSession() {
    try { localStorage.removeItem('blog_session'); } catch (e) {}
  }
  function getSession() {
    try { return localStorage.getItem('blog_session'); } catch (e) { return null; }
  }

  function init(root) {
    if (root.getAttribute('data-ev-ready') === '1') return;
    root.setAttribute('data-ev-ready', '1');
    var article = root.getAttribute('data-article') || '';
    var mode = root.getAttribute('data-ev-mode') || 'page';
    var status = root.querySelector('[data-ev-status]');
    var login = root.querySelector('[data-ev-login]');
    var retry = root.querySelector('[data-ev-retry]');
    var play = root.querySelector('[data-ev-play]');
    var frame = root.querySelector('[data-ev-frame]');
    var video = root.querySelector('[data-ev-video]');
    var busy = false;
    var state = { k: null, iv: null, blobUrl: null };

    if (login) login.href = API + '/api/auth/authorize?redirect=' + encodeURIComponent(location.href) + '&admin=0';

    function setStatus(text, kind) {
      if (!status) return;
      status.textContent = text || '';
      status.className = 'ev-status' + (kind ? ' ' + kind : '');
      status.hidden = !text;
    }
    function log(stage, err, extra) {
      try { console.error('[encrypted-view]', stage, article, extra || '', err || ''); } catch (e) {}
    }
    function showLogin(text, err) {
      setStatus(text || '需要登录：请用 TD 账号登录后解锁', 'err');
      if (login) login.hidden = false;
      if (retry) retry.hidden = true;
      if (play) play.hidden = true;
      if (err) log('login', err);
    }
    function showRetry(text, stage, err) {
      setStatus(text, 'err');
      if (login) login.hidden = true;
      if (retry) retry.hidden = false;
      if (play) play.hidden = true;
      if (stage) log(stage, err, text);
    }

    function unlock(session) {
      var lastErr = null;
      var attempt = 0;
      function once() {
        return fetchWithTimeout(API + '/api/unlock?article=' + encodeURIComponent(article), {
          headers: { 'x-session': session }, cache: 'no-store'
        }, API_TIMEOUT).then(function (res) {
          return res.json().catch(function () { return null; }).then(function (data) {
            if (res.ok) {
              if (!data || !data.k || !data.iv) throw new Error('unlock payload missing k/iv');
              return { ok: true, k: data.k, iv: data.iv };
            }
            if (res.status < 500 && res.status !== 408 && res.status !== 429) {
              return { ok: false, status: res.status, error: (data && data.error) || ('http_' + res.status) };
            }
            throw new Error('HTTP ' + res.status);
          });
        }).catch(function (e) {
          lastErr = e;
          attempt++;
          if (attempt < MAX_ATTEMPTS) {
            setStatus('解锁接口网络错误，重试中…');
            return new Promise(function (r) { setTimeout(r, 250); }).then(once);
          }
          throw lastErr;
        });
      }
      return once();
    }

    function fetchCipher() {
      var attempt = 0;
      function once() {
        var ctrl = new AbortController();
        var idle = null;
        function touch() {
          if (idle) clearTimeout(idle);
          idle = setTimeout(function () { ctrl.abort(); }, IDLE_TIMEOUT);
        }
        touch();
        return fetch('/cipher/' + encodeURIComponent(article) + '.bin', { signal: ctrl.signal, cache: 'no-store' })
          .then(function (res) {
            if (!res.ok) {
              var e = new Error('HTTP ' + res.status);
              e.httpStatus = res.status;
              throw e;
            }
            var total = Number(res.headers.get('content-length') || 0) || 0;
            if (!res.body || !res.body.getReader) {
              return res.arrayBuffer().then(function (ab) { clearTimeout(idle); return new Uint8Array(ab); });
            }
            var reader = res.body.getReader();
            var chunks = [];
            var received = 0;
            function pump() {
              touch();
              return reader.read().then(function (r) {
                if (r.done) { clearTimeout(idle); return concat(chunks); }
                if (r.value && r.value.length) {
                  chunks.push(r.value); received += r.value.length;
                  var pct = total ? Math.min(100, Math.round(received / total * 100)) + '% ' : '';
                  setStatus('正在获取密文… ' + pct + '(' + bytesHuman(received) + (total ? ' / ' + bytesHuman(total) : '') + ')');
                }
                return pump();
              });
            }
            return pump();
          })
          .catch(function (e) {
            if (idle) clearTimeout(idle);
            if (e.httpStatus && e.httpStatus >= 400 && e.httpStatus < 500 && e.httpStatus !== 408 && e.httpStatus !== 429) throw e;
            attempt++;
            if (attempt >= MAX_ATTEMPTS) throw e;
            setStatus('获取密文失败，重试中（' + (attempt) + '/' + (MAX_ATTEMPTS - 1) + '）…');
            return new Promise(function (r) { setTimeout(r, 250); }).then(once);
          });
      }
      return once();
    }

    function decrypt(k, iv) {
      var kb, ib;
      try { kb = b64ToBytes(k); ib = b64ToBytes(iv); }
      catch (e) { var e1 = new Error('bad key/iv base64'); e1.stage = 'decrypt'; throw e1; }
      if (kb.length !== 32 || ib.length !== 12) {
        var e2 = new Error('bad key/iv size'); e2.stage = 'decrypt'; throw e2;
      }
      return crypto.subtle.importKey('raw', kb, { name: 'AES-GCM' }, false, ['decrypt']).then(function (key) {
        return crypto.subtle.decrypt({ name: 'AES-GCM', iv: ib }, key, state.ct || new Uint8Array());
      }).catch(function (e) {
        var e3 = new Error(errorName(e)); e3.stage = 'decrypt'; throw e3;
      });
    }

    function renderPage(html) {
      return new Promise(function (resolve, reject) {
        if (!frame) { reject(new Error('iframe missing')); return; }
        if (state.blobUrl) { try { URL.revokeObjectURL(state.blobUrl); } catch (e) {} }
        state.blobUrl = URL.createObjectURL(new Blob([injectProbe(html)], { type: 'text/html' }));
        var done = false, timer = null;
        function finish(ok, why) {
          if (done) return;
          done = true;
          if (timer) clearTimeout(timer);
          frame.onload = null;
          frame.onerror = null;
          window.removeEventListener('message', onMsg);
          if (ok) {
            frame.hidden = false;
            setStatus('正文已显示', 'ok');
            resolve();
          } else {
            var e = new Error(why || 'render failed');
            e.stage = 'render';
            reject(e);
          }
        }
        function onMsg(ev) {
          if (ev.source && frame.contentWindow && ev.source === frame.contentWindow && ev.data && ev.data.type === 'ev:ready') finish(true);
          else if (ev.source && frame.contentWindow && ev.source === frame.contentWindow && ev.data && ev.data.type === 'ev:error') finish(false, '页面脚本报告错误');
        }
        window.addEventListener('message', onMsg);
        frame.onload = function () { finish(true); };
        frame.onerror = function () { finish(false, 'iframe load error'); };
        frame.src = state.blobUrl;
        timer = setTimeout(function () { finish(false, '渲染 15 秒超时'); }, RENDER_TIMEOUT);
      });
    }

    function renderVideo(blob) {
      return new Promise(function (resolve, reject) {
        if (!video) { reject(new Error('video missing')); return; }
        if (state.blobUrl) { try { URL.revokeObjectURL(state.blobUrl); } catch (e) {} }
        state.blobUrl = URL.createObjectURL(blob);
        var done = false, timer = null;
        function finish(ok, why) {
          if (done) return;
          done = true;
          if (timer) clearTimeout(timer);
          video.onloadedmetadata = null;
          video.onerror = null;
          if (ok) {
            video.hidden = false;
            if (play) play.hidden = true;
            setStatus('视频已就绪，可以播放', 'ok');
            resolve();
          } else {
            var e = new Error(why || 'video render failed');
            e.stage = 'render';
            reject(e);
          }
        }
        video.onloadedmetadata = function () { finish(true); };
        video.onerror = function () { finish(false, 'video load error'); };
        video.src = state.blobUrl;
        try { video.load(); } catch (e) {}
        timer = setTimeout(function () { finish(false, '视频 15 秒内未加载'); }, RENDER_TIMEOUT);
      });
    }

    function loadAndDecrypt() {
      setStatus('解锁成功，正在获取密文…');
      return fetchCipher().then(function (ct) {
        setStatus('密文已获取，正在解密…');
        state.ct = ct;
        return decrypt(state.k, state.iv);
      }).then(function (pt) {
        if (mode === 'video') {
          var blob = new Blob([pt], { type: 'video/mp4' });
          setStatus('解密成功，正在加载视频…');
          return renderVideo(blob);
        }
        var html = new TextDecoder().decode(pt);
        setStatus('解密成功，正在渲染页面…');
        return renderPage(html);
      });
    }

    function handleFailure(e) {
      if (e && e.stage === 'decrypt') {
        showRetry('解密失败：解锁返回的密钥与密文不匹配（文章 id 与密文不同步）', 'decrypt', e);
      } else if (e && e.httpStatus) {
        if (e.httpStatus === 404) showRetry('获取密文失败：HTTP 404（cipher 文件不存在，id 可能已作废）', 'cipher', e);
        else showRetry('获取密文失败：HTTP ' + e.httpStatus, 'cipher', e);
      } else if (e && e.name === 'AbortError') {
        showRetry('获取密文失败：15 秒没有新数据（网络超时）', 'cipher', e);
      } else if (e && e.stage === 'render') {
        showRetry('渲染失败：' + (e.message || '页面未加载'), 'render', e);
      } else {
        showRetry('获取密文失败：网络错误（' + errorName(e) + '）', 'cipher', e);
      }
    }

    function start(session) {
      if (busy) return;
      busy = true;
      if (login) login.hidden = true;
      if (retry) retry.hidden = true;
      if (play) play.hidden = true;
      if (frame) frame.hidden = true;
      if (video) { video.hidden = true; try { video.removeAttribute('src'); video.load(); } catch (e) {} }
      if (!session) { busy = false; showLogin('需要登录：请用 TD 账号登录后解锁'); return; }
      setStatus('正在解锁…');
      unlock(session).then(function (u) {
        if (!u.ok) {
          if (u.error === 'no_session' || u.error === 'bad_session') {
            if (u.error === 'bad_session') clearSession();
            busy = false;
            log('unlock', null, u.error);
            showLogin(u.error === 'bad_session' ? '解锁失败：登录已过期，请重新登录' : '需要登录：请用 TD 账号登录后解锁');
            return;
          }
          if (u.error === 'forbidden') {
            busy = false;
            log('unlock', null, 'forbidden');
            showLogin('解锁失败：当前账号不在授权名单（ACL）');
            return;
          }
          if (u.error === 'not_found') {
            busy = false;
            showRetry('解锁失败：没有找到文章密钥（id 可能已作废）', 'unlock', null);
            return;
          }
          if (u.error === 'rate_limited') {
            busy = false;
            showRetry('解锁接口失败：请求过于频繁，请稍后再试', 'unlock', null);
            return;
          }
          busy = false;
          showRetry('解锁接口失败：HTTP ' + u.status + ' ' + (u.error || ''), 'unlock', null);
          return;
        }
        state.k = u.k; state.iv = u.iv;
        if (mode === 'video') {
          busy = false;
          setStatus('解锁成功，点击按钮加载视频');
          if (play) play.hidden = false;
          return;
        }
        return loadAndDecrypt().then(function () {
          busy = false;
        }).catch(function (e) {
          busy = false;
          handleFailure(e);
        });
      }).catch(function (e) {
        busy = false;
        showRetry('解锁接口失败：网络错误/超时（10 秒）', 'unlock', e);
      });
    }

    if (retry) retry.addEventListener('click', function () { start(getSession()); });
    if (play) play.addEventListener('click', function () {
      if (busy) return;
      if (!state.k) { showLogin('请先登录解锁'); return; }
      busy = true;
      if (play) play.hidden = true;
      setStatus('解锁成功，正在获取密文…');
      loadAndDecrypt().then(function () { busy = false; }).catch(function (e) {
        busy = false;
        handleFailure(e);
      });
    });

    var s = getSession();
    if (!s) showLogin('需要登录：请用 TD 账号登录后解锁');
    else start(s);
  }

  function initAll() {
    var nodes = document.querySelectorAll('[data-ev]');
    for (var i = 0; i < nodes.length; i++) init(nodes[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAll);
  else initAll();
})();
