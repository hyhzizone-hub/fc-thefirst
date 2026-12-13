// 껍데기 페이지의 푸시 알림 담당: 앱 화면(iframe)과 postMessage로 대화합니다.
(function () {
  var C = self.FC_PUSH || {};
  var okCfg = false;
  function readCfg() {
    C = self.FC_PUSH || {};
    okCfg = !!(C.firebase && C.firebase.projectId && C.firebase.projectId !== '여기에' && C.vapidKey && C.vapidKey !== '여기에');
  }
  readCfg();
  // 앱을 열 때 통신이 잠깐 끊기면 설정 파일(push-config.js)을 못 받아 '알림 사용 불가'로 보일 수 있어서, 필요할 때 다시 받아 옴
  function ensureCfg() {
    if (okCfg) return Promise.resolve();
    // 통신이 불안정할 때를 대비해 최대 3번 (사이에 잠깐 쉬고) 다시 받아 봄
    var n = 0;
    function once() {
      n++;
      return withTimeout(loadScript('push-config.js?r=' + Date.now()), 6000).then(readCfg, function () {}).then(function () {
        if (okCfg || n >= 3) return;
        return new Promise(function (r) { setTimeout(r, 1500); }).then(once);
      });
    }
    return once();
  }
  // 응답이 오지 않고 멈춰 있는 경우(통신 끊김 등)를 막기 위한 시간 제한
  function withTimeout(p, ms) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { rej(new Error('timeout')); }, ms);
      Promise.resolve(p).then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
    });
  }
  var ORIGIN_RE = /^https:\/\/[a-z0-9-]+\.googleusercontent\.com$/;
  var SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
  var messaging = null, loading = null;
  // 사용자가 앱에서 직접 알림을 끈 기기 표시. 폰 권한은 '허용'으로 남아 있어서,
  // 이 표시가 없으면 다음 접속 때 새 알림 주소가 만들어져 저절로 다시 켜짐.
  var OFF_KEY = 'fc_push_off';
  function isOff() { try { return localStorage.getItem(OFF_KEY) === '1'; } catch (e) { return false; } }
  function setOff(v) { try { if (v) localStorage.setItem(OFF_KEY, '1'); else localStorage.removeItem(OFF_KEY); } catch (e) {} }

  function supported() {
    return okCfg && 'serviceWorker' in navigator && 'Notification' in window && 'PushManager' in window;
  }
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = function () { rej(new Error('load ' + src)); };
      document.head.appendChild(s);
    });
  }
  function sdk() {
    if (messaging) return Promise.resolve(messaging);
    if (!loading) {
      loading = loadScript(SDK + 'firebase-app-compat.js')
        .then(function () { return loadScript(SDK + 'firebase-messaging-compat.js'); })
        .then(function () {
          if (!firebase.apps.length) firebase.initializeApp(C.firebase);
          messaging = firebase.messaging();
          return messaging;
        });
    }
    return loading;
  }
  function getToken() {
    return sdk().then(function (m) {
      return navigator.serviceWorker.ready.then(function (reg) {
        return m.getToken({ vapidKey: C.vapidKey, serviceWorkerRegistration: reg });
      });
    });
  }
  function status() {
    return ensureCfg().then(status0);
  }
  function status0() {
    var s = { fcType: 'push-status', supported: supported(), permission: 'default', token: null, standalone: false };
    try { s.standalone = (window.navigator.standalone === true) || window.matchMedia('(display-mode: standalone)').matches; } catch (e) {}
    if (!s.supported) return Promise.resolve(s);
    s.permission = Notification.permission;
    if (s.permission !== 'granted' || isOff()) return Promise.resolve(s);
    // 알림 서버(구글)에 연결이 안 되면 '꺼짐'으로 보이지 않도록 error를 붙여 알려 줌
    return withTimeout(getToken(), 12000).then(function (t) {
      s.token = t || null;
      if (!t) s.error = 'notoken';
      return s;
    }, function (e) {
      s.error = (e && e.message === 'timeout') ? 'timeout' : 'token';
      if (!messaging) loading = null;   // SDK를 못 받았으면 다음 시도 때 다시 받게
      return s;
    });
  }

  // 사용자가 직접 누르는 버튼(제스처)이 있어야 권한 요청이 되므로 껍데기 화면에 버튼을 띄움
  function askPermission(reply) {
    var box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:24px;font-family:-apple-system,"Segoe UI",sans-serif';
    box.innerHTML =
      '<div style="background:#fff;border-radius:18px;padding:22px;max-width:320px;width:100%;text-align:center;color:#111">' +
      '<div style="font-size:34px">🔔</div>' +
      '<div style="font-weight:800;margin:8px 0 4px">FC 더퍼스트 알림</div>' +
      '<div style="font-size:13px;color:#555;line-height:1.5;margin-bottom:16px">공지·경기 일정·경기 결과·팀 의견이<br>생기면 폰으로 알려드려요.</div>' +
      '<button id="fc-push-go" style="width:100%;padding:12px;border:0;border-radius:12px;background:#dc2626;color:#fff;font-weight:800;font-size:15px">알림 허용하기</button>' +
      '<button id="fc-push-no" style="width:100%;padding:10px;border:0;background:none;color:#888;font-size:13px;margin-top:6px">나중에</button>' +
      '</div>';
    document.body.appendChild(box);
    function done(msg) { try { document.body.removeChild(box); } catch (e) {} reply(msg); }
    box.querySelector('#fc-push-no').onclick = function () { done({ fcType: 'push-token', ok: false, error: 'cancel' }); };
    box.querySelector('#fc-push-go').onclick = function () {
      var p;
      try { p = Notification.requestPermission(); } catch (e) { p = Promise.reject(e); }
      Promise.resolve(p).then(function (perm) {
        if (perm !== 'granted') return done({ fcType: 'push-token', ok: false, error: 'denied' });
        return getToken().then(function (t) {
          if (t) setOff(false);
          done({ fcType: 'push-token', ok: !!t, token: t || null, error: t ? '' : 'notoken' });
        });
      }).catch(function (e) {
        done({ fcType: 'push-token', ok: false, error: String((e && e.message) || e).slice(0, 120) });
      });
    };
  }

  window.addEventListener('message', function (e) {
    if (!ORIGIN_RE.test(e.origin)) return;
    var d = e.data || {};
    function reply(m) { try { e.source.postMessage(m, e.origin); } catch (x) {} }
    if (d.fcType === 'push-status') {
      status().then(reply);
    } else if (d.fcType === 'push-enable') {
      ensureCfg().then(function () {
        if (!supported()) return reply({ fcType: 'push-token', ok: false, error: 'unsupported' });
        askPermission(reply);
      });
    } else if (d.fcType === 'push-disable') {
      if (!supported()) return reply({ fcType: 'push-status', supported: false });
      setOff(true);
      sdk().then(function (m) { return m.deleteToken(); }).catch(function () {}).then(function () { reply({ fcType: 'push-status', supported: true, permission: Notification.permission, token: null, standalone: true }); });
    }
  });
})();

// ===== 뒤로 가기: 앱 안에서 한 단계 이전 화면으로, 첫 화면에서는 '한 번 더 누르면 종료' =====
// 기록 칸 구조: {fcb:0} (첫 칸) 위에 {fcb:1}, {fcb:2}… '막이' 칸을 쌓음. depth = 지금 있는 칸 번호.
// 크롬은 사용자 동작 없이 만든 칸을 뒤로 가기에서 건너뛰므로, 앱에서 화면을 누르면(tap) 막이를 새로 깔아 둠.
(function () {
  var appWin = null;
  var ORIGIN_OK = /^https:\/\/([a-z0-9-]+\.)*(googleusercontent\.com|google\.com)$/;
  var pending = null;
  var inited = false;
  var depth = 0;
  var stale = false;        // 지금 막이가 사용자 동작 없이 만들어졌는지
  var lastExitTap = 0;

  function activeNow() {
    try { return !!(navigator.userActivation && navigator.userActivation.isActive); } catch (e) { return false; }
  }
  function pushGuard() {
    depth++;
    try { history.pushState({ fcb: depth }, ''); } catch (e) {}
    stale = !activeNow();
  }

  // 알림을 눌러 열었을 때: 해당 메뉴로 이동 (주소의 #go=… 또는 서비스워커가 보낸 메시지)
  var pendingGo = '';
  try {
    var gm = /#go=([^&]+)/.exec(location.hash || '');
    if (gm) {
      pendingGo = decodeURIComponent(gm[1]);
      history.replaceState(history.state, '', location.pathname + location.search);
    }
  } catch (e) {}
  function sendGo(tag) {
    if (!tag) return;
    if (!appWin) { pendingGo = tag; return; }
    try { appWin.postMessage({ fcType: 'go', tag: tag }, '*'); } catch (e) {}
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', function (e) {
      var d = e.data || {};
      if (d.fcGo) sendGo(String(d.fcGo));
    });
  }

  window.addEventListener('message', function (e) {
    if (!ORIGIN_OK.test(e.origin)) return;
    var d = e.data || {};
    if (d.fcType === 'back-hello') {
      appWin = e.source;
      if (pendingGo) { var g = pendingGo; pendingGo = ''; sendGo(g); }
    }
    else if (d.fcType === 'back-result' && pending) pending(!!d.handled);
    else if (d.fcType === 'tap' && inited && stale && activeNow()) pushGuard();
  });

  // '한 번 더 누르면 종료' 안내 (2초)
  function exitToast() {
    var t = document.getElementById('fc-exit-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'fc-exit-toast';
      t.style.cssText = 'position:fixed;left:50%;bottom:calc(72px + env(safe-area-inset-bottom));transform:translateX(-50%);' +
        'z-index:2147483647;background:rgba(17,17,17,.88);color:#fff;font:600 13px/1.4 system-ui,-apple-system,sans-serif;' +
        'padding:10px 16px;border-radius:999px;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .2s';
      t.textContent = '뒤로 버튼을 한 번 더 누르면 종료돼요';
      document.body.appendChild(t);
    }
    t.style.opacity = '1';
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.style.opacity = '0'; }, 2000);
  }

  // 앱 화면(iframe)이 다 불러와진 뒤에 기록 칸을 쌓아야, iframe이 만드는 이동 기록에 밀리지 않음
  function init() {
    if (inited) return;
    inited = true;
    depth = 0;
    try { history.replaceState({ fcb: 0 }, ''); } catch (e) {}
    pushGuard();
  }
  var fr = document.getElementById('app');
  if (fr) fr.addEventListener('load', function () { setTimeout(init, 1500); });
  window.addEventListener('load', function () { setTimeout(init, 6000); });   // 안전장치
  if (document.readyState === 'complete') setTimeout(init, 1500);

  window.addEventListener('popstate', function () {
    if (!inited) return;
    var s = (history.state && typeof history.state.fcb === 'number') ? history.state.fcb : 0;
    if (s > depth) { depth = s; return; }   // 앞으로 가기는 무시
    depth = s;
    var done = false;
    function finish(handled) {
      if (done) return;
      done = true; pending = null; clearTimeout(timer);
      if (handled) { if (depth === 0) pushGuard(); return; }
      // 첫 화면: 2초 안에 한 번 더 누르면 종료, 아니면 안내만
      var now = Date.now();
      if (now - lastExitTap < 2000) { history.go(-(depth + 1)); return; }
      lastExitTap = now;
      if (depth === 0) pushGuard();
      exitToast();
    }
    var timer = setTimeout(function () { finish(false); }, 500);
    pending = finish;
    try { appWin.postMessage({ fcType: 'back' }, '*'); } catch (e) { finish(false); }
  });
})();
