(function () {
  'use strict';
  var API = 'https://blog.tmoc.qzz.io';
  var API_TIMEOUT = 10000;
  var IDLE_TIMEOUT = 15000;
  var RENDER_TIMEOUT = 15000;
  var MAX_ATTEMPTS = 2;

  var ROUTES = {
    '/posts/2026-12-26-tdstudio-home/': { article: 'tdstudio-studio-v3', title: 'TD 工作室 · 首页' },
    '/posts/2026-12-26-tdstudio-sans/': { article: 'tdstudio-sans-v3', title: 'TD 工作室 · Sans' },
    '/posts/2026-12-26-tdstudio-zy1/': { article: 'tdstudio-zy1-v3', title: 'ZY1 · 音乐餐吧' },
    '/posts/2026-12-26-tdstudio-zy2/': { article: 'tdstudio-zy2-v5', videoArticle: 'tdstudio-zy2-video-v2', title: 'ZY2 · QQ飞车' },
    '/posts/2026-12-26-tdstudio-zy3/': { article: 'tdstudio-zy3-v3', title: 'ZY3 · LPL' },
    '/posts/2026-12-26-tdstudio-zy4/': { article: 'tdstudio-zy4-v5', title: 'ZY4 · 比特币商城' },
    '/posts/2026-12-26-tdstudio-zy4-register/': { article: 'tdstudio-zy4-register-v3', title: 'ZY4 · 比特币注册' },
    '/posts/2026-12-26-tdstudio-zy2-video/': { view: 'video', videoArticle: 'tdstudio-zy2-video-v2', title: 'ZY2 · 洛杉矶极限视频' },
    '/studio/': { article: 'tdstudio-studio-v3', title: 'TD 工作室 · 首页' },
    '/sans/': { article: 'tdstudio-sans-v3', title: 'TD 工作室 · Sans' },
    '/zy1/': { article: 'tdstudio-zy1-v3', title: 'ZY1 · 音乐餐吧' },
    '/zy2/': { article: 'tdstudio-zy2-v5', videoArticle: 'tdstudio-zy2-video-v2', title: 'ZY2 · QQ飞车' },
    '/zy3/': { article: 'tdstudio-zy3-v3', title: 'ZY3 · LPL' },
    '/zy4/': { article: 'tdstudio-zy4-v5', title: 'ZY4 · 比特币商城' },
    '/zy2-video/': { view: 'video', videoArticle: 'tdstudio-zy2-video-v2', title: 'ZY2 · 洛杉矶极限视频' }
  };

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
  function clearSession() {
    try { localStorage.removeItem('blog_session'); } catch (e) {}
  }
  function getSession() {
    try { return localStorage.getItem('blog_session'); } catch (e) { return null; }
  }

  // The probe runs inside the sandboxed page: it reports DOM-ready, intercepts
  // in-site page links and routes them to the parent card, and bridges lazy video.
  function injectProbe(html) {
    var probe = '<script>(function(){' +
      'function ping(){try{parent.postMessage({type:"ev:ready"},"*")}catch(e){}}' +
      'function isInternal(p){return /^\\/posts\\/2026-12-26-tdstudio-/.test(p)||/^\\/(studio|sans|zy1|zy2|zy3|zy4|zy2-video)\\/$/.test(p);}' +
      'function pathOf(a){var h=a.getAttribute("href")||"";if(!h||h.charAt(0)==="#"||h.slice(0,2)==="//")return null;if(h.charAt(0)==="/")return h.split(/[?#]/)[0];try{var u=new URL(h);if(u.protocol==="http:"||u.protocol==="https:")return u.pathname;}catch(e){}return null;}' +
      'function init(){' +
        'var links=document.querySelectorAll("a[href]");' +
        'for(var i=0;i<links.length;i++){(function(a){' +
          'var h=a.getAttribute("href")||"";' +
          'if(h==="#ev-video"||h==="#zy2-video-block"){a.addEventListener("click",function(ev){ev.preventDefault();try{parent.postMessage({type:"ev:video-request"},"*")}catch(e){}});return;}' +
          'var p=pathOf(a);if(!p||!isInternal(p))return;' +
          'a.removeAttribute("target");' +
          'a.addEventListener("click",function(ev){ev.preventDefault();try{parent.postMessage({type:"tdstudio:navigate",path:p},"*")}catch(e){}});' +
        '})(links[i]);}' +
        'var btn=document.querySelector("[data-ev-video-request]");var v=document.querySelector("[data-ev-video]");' +
        'if(btn&&v){btn.addEventListener("click",function(){btn.disabled=true;try{parent.postMessage({type:"ev:video-request"},"*")}catch(e){}});}' +
        'window.addEventListener("message",function(ev){var d=ev.data||{};' +
          'if(d.type==="ev:video-bytes"&&d.bytes){try{var b=new Blob([d.bytes],{type:"video/mp4"});v.src=URL.createObjectURL(b);v.style.display="block";if(btn)btn.style.display="none";try{v.play()}catch(e){}}catch(e){if(btn)btn.disabled=false;}}' +
          'else if(d.type==="ev:video-error"){if(btn)btn.disabled=false;}' +
          'else if(d.type==="ev:scroll"&&d.hash){try{var t=document.querySelector(d.hash);if(t)t.scrollIntoView({behavior:"smooth",block:"start"});}catch(e){}}' +
        '});' +
      '}' +
      'if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",init);document.addEventListener("DOMContentLoaded",ping);}else{init();ping();}' +
    '})();<\/script>';
    var m = /<head[^>]*>/i.exec(html);
    if (m) {
      var at = m.index + m[0].length;
      return html.slice(0, at) + probe + html.slice(at);
    }
    return probe + html;
  }

  function init(root) {
    if (root.getAttribute('data-ev-ready') === '1') return;
    root.setAttribute('data-ev-ready', '1');
    var article = root.getAttribute('data-article') || '';
    var mode = root.getAttribute('data-ev-mode') || 'page';
    var initialVideo = root.getAttribute('data-video-article') || '';
    var status = root.querySelector('[data-ev-status]');
    var login = root.querySelector('[data-ev-login]');
    var retry = root.querySelector('[data-ev-retry]');
    var play = root.querySelector('[data-ev-play]');
    var back = root.querySelector('[data-ev-back]');
    var progress = root.querySelector('[data-ev-progress]');
    var progressFill = root.querySelector('[data-ev-progress-fill]');
    var embedPanel = root.querySelector('[data-ev-video-view]');
    var embedButton = root.querySelector('[data-ev-video-play]');
    var embedPlayer = root.querySelector('[data-ev-video-player]');
    var frame = root.querySelector('[data-ev-frame]');
    var video = root.querySelector('[data-ev-video]');
    var busy = false;
    var videoBusy = false;
    var state = {
      k: null, iv: null, blobUrl: null, videoArticle: initialVideo, embedBlobUrl: null,
      stack: [], hash: '', renderSettle: null, view: 'page'
    };

    if (login) login.href = API + '/api/auth/authorize?redirect=' + encodeURIComponent(location.href) + '&admin=0';

    function setStatus(text, kind) {
      if (!status) return;
      status.textContent = text || '';
      status.className = 'ev-status' + (kind ? ' ' + kind : '');
      status.hidden = !text;
    }
    function setProgress(mode, value) {
      if (!progress) return;
      if (mode === 'hide') {
        progress.hidden = true;
        progress.classList.remove('indeterminate');
        if (progressFill) progressFill.style.width = '0%';
        progress.removeAttribute('aria-valuenow');
        return;
      }
      progress.hidden = false;
      if (mode === 'indeterminate') {
        progress.classList.add('indeterminate');
        if (progressFill) progressFill.style.width = '';
        progress.removeAttribute('aria-valuenow');
      } else {
        progress.classList.remove('indeterminate');
        var pct = Math.max(0, Math.min(100, Number(value) || 0));
        if (progressFill) progressFill.style.width = pct + '%';
        progress.setAttribute('aria-valuenow', String(Math.round(pct)));
      }
    }
    function log(stage, err, extra) {
      try { console.error('[encrypted-view]', stage, article, extra || '', err || ''); } catch (e) {}
    }
    function showLogin(text, err) {
      setProgress('hide');
      setStatus(text || '需要登录：请用 TD 账号登录后解锁', 'err');
      if (login) login.hidden = false;
      if (retry) retry.hidden = true;
      if (play) play.hidden = true;
      if (embedButton) embedButton.disabled = false;
      if (err) log('login', err);
    }
    function showRetry(text, stage, err) {
      setProgress('hide');
      setStatus(text, 'err');
      if (login) login.hidden = true;
      if (retry) retry.hidden = false;
      if (play) play.hidden = true;
      if (embedButton) embedButton.disabled = false;
      if (stage) log(stage, err, text);
    }
    function updateBack() {
      if (back) back.hidden = state.stack.length === 0;
    }
    function sendFrame(msg, transfer) {
      if (frame && frame.contentWindow) {
        try { frame.contentWindow.postMessage(msg, '*', transfer || []); } catch (e) { log('postMessage', e); }
      }
    }

    function unlock(session, articleId) {
      var lastErr = null;
      var attempt = 0;
      function once() {
        return fetchWithTimeout(API + '/api/unlock?article=' + encodeURIComponent(articleId), {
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

    function fetchCipher(articleId, label) {
      var attempt = 0;
      var prefix = label || '正在获取密文…';
      function once() {
        setProgress('indeterminate');
        var ctrl = new AbortController();
        var idle = null;
        function touch() {
          if (idle) clearTimeout(idle);
          idle = setTimeout(function () { ctrl.abort(); }, IDLE_TIMEOUT);
        }
        touch();
        return fetch('/cipher/' + encodeURIComponent(articleId) + '.bin', { signal: ctrl.signal, cache: 'no-store' })
          .then(function (res) {
            if (!res.ok) {
              var e = new Error('HTTP ' + res.status);
              e.httpStatus = res.status;
              throw e;
            }
            var total = Number(res.headers.get('content-length') || 0) || 0;
            setProgress(total ? 'determinate' : 'indeterminate', total ? 0 : undefined);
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
                  var pct = total ? Math.min(100, Math.round(received / total * 100)) : null;
                  if (total) setProgress('determinate', pct);
                  else setProgress('indeterminate');
                  setStatus(prefix + ' ' + (total ? pct + '% ' : '') + '(' + bytesHuman(received) + (total ? ' / ' + bytesHuman(total) : '') + ')');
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
            setProgress('indeterminate');
            setStatus(prefix + '失败，重试中（' + attempt + '/' + (MAX_ATTEMPTS - 1) + '）…');
            return new Promise(function (r) { setTimeout(r, 250); }).then(once);
          });
      }
      return once();
    }

    function decrypt(k, iv, ct) {
      var kb, ib;
      try { kb = b64ToBytes(k); ib = b64ToBytes(iv); }
      catch (e) { var e1 = new Error('bad key/iv base64'); e1.stage = 'decrypt'; throw e1; }
      if (kb.length !== 32 || ib.length !== 12) {
        var e2 = new Error('bad key/iv size'); e2.stage = 'decrypt'; throw e2;
      }
      return crypto.subtle.importKey('raw', kb, { name: 'AES-GCM' }, false, ['decrypt']).then(function (key) {
        return crypto.subtle.decrypt({ name: 'AES-GCM', iv: ib }, key, ct);
      }).catch(function (e) {
        var e3 = new Error(errorName(e)); e3.stage = 'decrypt'; throw e3;
      });
    }

    function fetchAndDecrypt(articleId, k, iv, label) {
      setStatus(label ? label : '解锁成功，正在获取密文…');
      setProgress('indeterminate');
      return fetchCipher(articleId, label).then(function (ct) {
        setStatus('密文已获取，正在解密…');
        setProgress('indeterminate');
        return decrypt(k, iv, ct);
      });
    }

    function renderPage(html) {
      return new Promise(function (resolve, reject) {
        if (!frame) { reject(new Error('iframe missing')); return; }
        setProgress('indeterminate');
        if (state.blobUrl) { try { URL.revokeObjectURL(state.blobUrl); } catch (e) {} }
        state.blobUrl = URL.createObjectURL(new Blob([injectProbe(html)], { type: 'text/html' }));
        var done = false, timer = null;
        function settle(ok, err) {
          if (done) return;
          done = true;
          if (timer) clearTimeout(timer);
          state.renderSettle = null;
          frame.onload = null;
          frame.onerror = null;
          if (ok) {
            frame.hidden = false;
            setProgress('hide');
            setStatus('正文已显示', 'ok');
            if (embedPanel) embedPanel.hidden = true;
            resolve();
          } else {
            setProgress('hide');
            if (embedPanel) embedPanel.hidden = true;
            if (err && !err.stage) err.stage = 'render';
            reject(err || new Error('render failed'));
          }
        }
        state.renderSettle = settle;
        frame.onload = function () { settle(true); };
        frame.onerror = function () {
          var e = new Error('iframe load error'); e.stage = 'render'; settle(false, e);
        };
        frame.src = state.blobUrl;
        timer = setTimeout(function () {
          var e = new Error('渲染 15 秒超时'); e.stage = 'render'; settle(false, e);
        }, RENDER_TIMEOUT);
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
            setProgress('hide');
            setStatus('视频已就绪，可以播放', 'ok');
            resolve();
          } else {
            setProgress('hide');
            var e = new Error(why || 'video render failed'); e.stage = 'render'; reject(e);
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
      return fetchAndDecrypt(article, state.k, state.iv).then(function (pt) {
        if (mode === 'video') {
          var blob = new Blob([pt], { type: 'video/mp4' });
          setStatus('解密成功，正在加载视频…');
          setProgress('indeterminate');
          return renderVideo(blob);
        }
        var html = new TextDecoder().decode(pt);
        setStatus('解密成功，正在渲染页面…');
        setProgress('indeterminate');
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

    function unlockFailure(u, prefix) {
      if (u.error === 'no_session' || u.error === 'bad_session') {
        if (u.error === 'bad_session') clearSession();
        log('unlock', null, u.error);
        showLogin(prefix + (u.error === 'bad_session' ? '登录已过期，请重新登录' : '需要登录：请用 TD 账号登录后解锁'));
        return;
      }
      if (u.error === 'forbidden') {
        log('unlock', null, 'forbidden');
        showLogin(prefix + '当前账号不在授权名单（ACL）');
        return;
      }
      if (u.error === 'not_found') {
        showRetry(prefix + '没有找到文章密钥（id 可能已作废）', 'unlock', null);
        return;
      }
      if (u.error === 'rate_limited') {
        showRetry(prefix + '请求过于频繁，请稍后再试', 'unlock', null);
        return;
      }
      showRetry(prefix + 'HTTP ' + u.status + ' ' + (u.error || ''), 'unlock', null);
    }

    function scrollCurrentHash() {
      if (state.hash === '#ev-video') {
        if (embedPanel) {
          embedPanel.hidden = false;
          try { embedPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
        }
        return;
      }
      if (state.hash && frame && frame.contentWindow) {
        try { frame.contentWindow.postMessage({ type: 'ev:scroll', hash: state.hash }, '*'); } catch (e) {}
      }
    }

    function loadArticle(target, push) {
      if (busy || videoBusy || !target || !target.article) return;
      if (push) {
        state.stack.push({ view: 'page', article: article, videoArticle: state.videoArticle, hash: '' });
        updateBack();
      }
      state.view = 'page';
      article = target.article;
      state.videoArticle = target.videoArticle || '';
      state.hash = target.hash || '';
      state.k = null;
      state.iv = null;
      if (embedPanel) embedPanel.hidden = true;
      var session = getSession();
      if (!session) {
        showLogin('需要登录：请用 TD 账号登录后解锁');
        return;
      }
      busy = true;
      if (login) login.hidden = true;
      if (retry) retry.hidden = true;
      if (play) play.hidden = true;
      if (frame) frame.hidden = true;
      if (embedPanel) embedPanel.hidden = true;
      if (embedPlayer) {
        embedPlayer.hidden = true;
        embedPlayer.onloadedmetadata = null;
        embedPlayer.onerror = null;
        try { embedPlayer.removeAttribute('src'); embedPlayer.load(); } catch (e) {}
      }
      if (state.embedBlobUrl) { try { URL.revokeObjectURL(state.embedBlobUrl); } catch (e) {} state.embedBlobUrl = null; }
      if (embedButton) { embedButton.hidden = false; embedButton.disabled = false; }
      if (video) { video.hidden = true; try { video.removeAttribute('src'); video.load(); } catch (e) {} }
      setProgress('indeterminate');
      setStatus('正在解锁…');
      unlock(session, article).then(function (u) {
        if (!u.ok) {
          busy = false;
          unlockFailure(u, '解锁失败：');
          return;
        }
        state.k = u.k;
        state.iv = u.iv;
        if (mode === 'video') {
          busy = false;
          setProgress('hide');
          setStatus('解锁成功，点击按钮加载视频');
          if (play) play.hidden = false;
          return;
        }
        return loadAndDecrypt().then(function () {
          busy = false;
          scrollCurrentHash();
        }).catch(function (e) {
          busy = false;
          handleFailure(e);
        });
      }).catch(function (e) {
        busy = false;
        showRetry('解锁接口失败：网络错误/超时（10 秒）', 'unlock', e);
      });
    }

    function openVideoView(target, push) {
      if (busy || videoBusy || !target || !target.videoArticle) return;
      if (push) {
        state.stack.push({ view: 'page', article: article, videoArticle: state.videoArticle, hash: '' });
        updateBack();
      }
      state.view = 'video';
      state.videoArticle = target.videoArticle;
      state.hash = '';
      state.k = null;
      state.iv = null;
      if (frame) frame.hidden = true;
      if (login) login.hidden = true;
      if (retry) retry.hidden = true;
      if (play) play.hidden = true;
      if (embedPanel) embedPanel.hidden = false;
      if (embedPlayer) {
        embedPlayer.hidden = true;
        embedPlayer.onloadedmetadata = null;
        embedPlayer.onerror = null;
        try { embedPlayer.removeAttribute('src'); embedPlayer.load(); } catch (e) {}
      }
      if (state.embedBlobUrl) { try { URL.revokeObjectURL(state.embedBlobUrl); } catch (e) {} state.embedBlobUrl = null; }
      if (embedButton) { embedButton.hidden = false; embedButton.disabled = false; }
      setProgress('hide');
      setStatus('点击播放加载视频');
    }

    function navigateTo(path) {
      if (busy || videoBusy) return;
      var target = ROUTES[path];
      if (!target) {
        console.error('[encrypted-view] unknown route', path);
        setStatus('卡片内无法打开该链接：' + path, 'err');
        return;
      }
      if (target.view === 'video') {
        openVideoView(target, true);
        return;
      }
      if (target.article === article && !target.hash) return;
      loadArticle(target, true);
    }

    function videoError(msg, stage, err) {
      setProgress('hide');
      setStatus(msg, 'err');
      if (login) login.hidden = true;
      if (retry) retry.hidden = true;
      if (embedButton) embedButton.disabled = false;
      sendFrame({ type: 'ev:video-error' });
      videoBusy = false;
      log(stage, err, msg);
    }

    function renderEmbeddedVideo(pt) {
      return new Promise(function (resolve, reject) {
        if (!embedPlayer) { reject(new Error('embedded video player missing')); return; }
        if (state.embedBlobUrl) { try { URL.revokeObjectURL(state.embedBlobUrl); } catch (e) {} }
        state.embedBlobUrl = URL.createObjectURL(new Blob([pt], { type: 'video/mp4' }));
        var done = false, timer = null;
        function finish(ok, why) {
          if (done) return;
          done = true;
          if (timer) clearTimeout(timer);
          embedPlayer.onloadedmetadata = null;
          embedPlayer.onerror = null;
          if (ok) {
            embedPlayer.hidden = false;
            if (embedButton) { embedButton.hidden = true; embedButton.disabled = false; }
            setProgress('hide');
            setStatus('视频已就绪，可以播放', 'ok');
            try { embedPlayer.play().catch(function () {}); } catch (e) {}
            resolve();
          } else {
            var e = new Error(why || 'video load error'); e.stage = 'video-render';
            setProgress('hide');
            reject(e);
          }
        }
        embedPlayer.onloadedmetadata = function () { finish(true); };
        embedPlayer.onerror = function () { finish(false, 'video load error'); };
        embedPlayer.src = state.embedBlobUrl;
        try { embedPlayer.load(); } catch (e) {}
        timer = setTimeout(function () { finish(false, '视频 15 秒内未加载'); }, RENDER_TIMEOUT);
      });
    }

    function loadEmbeddedVideo() {
      if (videoBusy || busy) return;
      if (!state.videoArticle) { videoError('视频未配置', 'video', null); return; }
      if (embedPanel) {
        embedPanel.hidden = false;
        try { embedPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
      }
      if (embedPlayer && embedPlayer.getAttribute('src') && !embedPlayer.hidden) {
        setStatus('视频已就绪，可以播放', 'ok');
        try { embedPlayer.play().catch(function () {}); } catch (e) {}
        return;
      }
      var session = getSession();
      if (!session) {
        showLogin('解锁视频失败：需要登录');
        return;
      }
      videoBusy = true;
      if (embedButton) embedButton.disabled = true;
      setProgress('indeterminate');
      setStatus('正在解锁视频…');
      unlock(session, state.videoArticle).then(function (u) {
        if (!u.ok) {
          if (u.error === 'no_session' || u.error === 'bad_session') {
            if (u.error === 'bad_session') clearSession();
            log('video-unlock', null, u.error);
            showLogin('解锁视频失败：登录已过期，请重新登录');
            videoBusy = false;
            return;
          }
          if (u.error === 'forbidden') {
            log('video-unlock', null, 'forbidden');
            showLogin('解锁视频失败：当前账号不在授权名单（ACL）');
            videoBusy = false;
            return;
          }
          if (u.error === 'not_found') return videoError('解锁视频失败：没有找到视频密钥', 'video-unlock', null);
          if (u.error === 'rate_limited') return videoError('解锁视频失败：请求过于频繁，请稍后再试', 'video-unlock', null);
          return videoError('解锁视频失败：HTTP ' + u.status + ' ' + (u.error || ''), 'video-unlock', null);
        }
        setProgress('indeterminate');
        return fetchAndDecrypt(state.videoArticle, u.k, u.iv, '正在获取视频密文…').then(function (pt) {
          setStatus('视频密文已获取，正在加载视频…');
          setProgress('indeterminate');
          return renderEmbeddedVideo(pt);
        }).then(function () {
          videoBusy = false;
        }).catch(function (e) {
          var msg;
          if (e && e.stage === 'decrypt') msg = '解密视频失败：解锁返回的密钥与视频密文不匹配';
          else if (e && e.httpStatus === 404) msg = '获取视频密文失败：HTTP 404';
          else if (e && e.httpStatus) msg = '获取视频密文失败：HTTP ' + e.httpStatus;
          else if (e && e.name === 'AbortError') msg = '获取视频密文失败：15 秒没有新数据（网络超时）';
          else if (e && e.stage === 'video-render') msg = '渲染视频失败：' + (e.message || '视频未加载');
          else msg = '获取视频密文失败：网络错误（' + errorName(e) + '）';
          videoError(msg, 'video-cipher', e);
        });
      }).catch(function (e) {
        videoError('解锁视频失败：网络错误/超时（10 秒）', 'video-unlock', e);
      });
    }

    function onFrameMessage(ev) {
      if (!frame || !frame.contentWindow || ev.source !== frame.contentWindow) return;
      var d = ev.data || {};
      if (d.type === 'ev:ready') {
        if (state.renderSettle) state.renderSettle(true);
      } else if (d.type === 'ev:error') {
        if (state.renderSettle) {
          var e = new Error('页面脚本报告错误'); e.stage = 'render'; state.renderSettle(false, e);
        }
      } else if (d.type === 'ev:video-request') {
        loadEmbeddedVideo();
      } else if (d.type === 'tdstudio:navigate') {
        navigateTo(d.path);
      }
    }
    window.addEventListener('message', onFrameMessage);

    if (back) back.addEventListener('click', function () {
      if (busy || videoBusy || !state.stack.length) return;
      var prev = state.stack.pop();
      updateBack();
      if (prev.view === 'video') openVideoView(prev, false);
      else loadArticle(prev, false);
    });
    if (retry) retry.addEventListener('click', function () {
      loadArticle({ article: article, videoArticle: state.videoArticle, hash: state.hash }, false);
    });
    if (embedButton) embedButton.addEventListener('click', function () { loadEmbeddedVideo(); });
    if (play) play.addEventListener('click', function () {
      if (busy || videoBusy) return;
      if (!state.k) { showLogin('请先登录解锁'); return; }
      busy = true;
      if (play) play.hidden = true;
      setStatus('解锁成功，正在获取密文…');
      loadAndDecrypt().then(function () { busy = false; }).catch(function (e) {
        busy = false;
        handleFailure(e);
      });
    });

    var initial = { article: article, videoArticle: initialVideo, hash: '' };
    updateBack();
    if (!getSession()) {
      showLogin('需要登录：请用 TD 账号登录后解锁');
    } else {
      loadArticle(initial, false);
    }
  }

  function initAll() {
    var nodes = document.querySelectorAll('[data-ev]');
    for (var i = 0; i < nodes.length; i++) init(nodes[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAll);
  else initAll();
})();
