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
  function originOk(e) { return e.origin === location.origin; }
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
    if (!originOk(e)) return;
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
//
// 하얀 화면이 되던 이유: 막이 칸보다 앞에는 앱이 불러와지기 전의 빈 화면 칸이 남아 있어서,
// 뒤로 가기가 그 칸까지 넘어가면 빈 화면(하얀색)만 남았음. 그래서
//  1) 막이는 앱 화면이 다 불러와진 뒤(back-hello)에 깔고,
//  2) 표시 없는 칸으로 넘어가면 곧바로 앞으로 돌아와 앱 안에서 뒤로 가기를 처리하고,
//  3) 종료할 때는 설치한 앱에서만 빈 칸들을 건너뛰어 나가고,
//  4) 앱 화면이 응답하지 않으면(빈 화면 상태) 앱 화면을 다시 불러옴.
(function () {
  var appWin = null;
  function originOk(e) { return e.origin === location.origin; }
  var pending = null;
  var queuedBacks = 0;   // 처리 중에 눌린 뒤로 가기 수
  var inited = false;
  var depth = 0;
  var stale = false;        // 지금 막이가 사용자 동작 없이 만들어졌는지
  var lastExitTap = 0;
  var exitArmed = false;     // 홈에서 종료 안내를 띄우고 첫 칸으로 돌아온 상태 (다음 뒤로 가기가 그대로 종료됨)
  var exiting = false;      // 종료하려고 기록을 거슬러 나가는 중인지
  var exitSteps = 0;
  var expectForward = false; // 빈 칸에서 앞으로 돌아오는 중인지
  var lastReload = 0;
  var hiddenAt = 0;          // 다른 앱으로 넘어간 시각
  var resumePending = false; // 배경에서 돌아온 뒤 아직 응답 확인을 시작하지 않았는지
  var resumeSeq = 0;         // 돌아온 뒤 응답 확인 번호
  var resumeWaiting = 0;     // 응답을 기다리는 확인 번호 (0이면 없음)
  var resumeStage = 0;       // 0: 첫 응답 확인, 1: 강제로 다시 그린 뒤 두 번째 응답 확인
  var resumeTimer = null;
  var shellStartedAt = Date.now();
  var lastAliveAt = Date.now(); // 화면이 살아 있던 마지막 시각 (오래 멈췄다 돌아온 경우 찾기)
  var autoReloads = 0;       // 준비 신호 없이 자동으로 다시 불러온 횟수

  function activeNow() {
    try { return !!(navigator.userActivation && navigator.userActivation.isActive); } catch (e) { return false; }
  }
  function standalone() {
    try { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; } catch (e) { return false; }
  }
  function pushGuard(limit) {
    // 막이가 너무 쌓이면 종료할 때 거슬러 나갈 칸 수와 어긋날 수 있어 상한을 둠
    if (depth >= (limit || 16)) return false;
    depth++;
    try { history.pushState({ fcb: depth }, ''); } catch (e) { depth--; return false; }
    stale = !activeNow();
    return true;
  }
  function stateDepth() {
    return (history.state && typeof history.state.fcb === 'number') ? history.state.fcb : -1;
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
    if (!originOk(e)) return;
    var d = e.data || {};
    if (d.fcType === 'back-hello') {
      appWin = e.source;
      autoReloads = 0;
      resumeWaiting = 0;
      resumeStage = 0;
      clearTimeout(resumeTimer);
      init();   // 앱 화면이 다 불러와진 뒤에야 막이를 깔아야 빈 화면 칸을 만들지 않음
      if (pendingGo) { var g = pendingGo; pendingGo = ''; sendGo(g); }
    }
    else if (d.fcType === 'resume-pong' && resumeWaiting && d.id === resumeWaiting) {
      // 안쪽 화면이 응답해도 그림만 비어 있을 수 있음(홈에서 다른 앱을 오갈 때 가끔 빈 화면).
      // 첫 응답에서는 가린 채로 강제로 다시 그리게 하고, 두 번째 응답까지 받은 뒤에만 가림을 풂.
      // 정상 복귀라 다시 불러오지는 않음.
      resumeWaiting = 0;
      clearTimeout(resumeTimer);
      if (resumeStage === 0) {
        resumeStage = 1;
        forceRepaintThenPing();
      } else {
        resumeStage = 0;
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            if (window.fcHideSplash) window.fcHideSplash();
          });
        });
      }
    }
    else if (d.fcType === 'back-result' && pending) pending(!!d.handled);
    else if (d.fcType === 'tap' && inited && !exiting) {
      exitArmed = false; lastExitTap = 0;   // 화면을 누르면 종료 의사를 거두고 막이를 다시 쌓음
      // 화면을 누를 때 막이를 넉넉히 미리 쌓아 둠. 안쪽 화면을 누른 동작도
      // 이 페이지의 사용자 동작이라, 이때 만든 칸은 뒤로 가기에서 건너뛰지 않음.
      // 뒤로 가기를 처리한 뒤에 새 막이를 만들면 사용자 동작 없이 만든 칸이 돼서
      // 같은 화면의 기록 칸 전체가 건너뛰기 대상이 되고, 더보기에서 종료될 수 있음.
      // 그래서 뒤로 가기는 미리 쌓은 칸을 하나씩 쓰기만 하고 새 칸을 만들지 않음.
      while (pushGuard(40)) {}
      stale = false;
    }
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

  function init() {
    if (inited) return;
    inited = true;
    depth = 0;
    try { history.replaceState({ fcb: 0 }, ''); } catch (e) {}
    pushGuard();
  }
  // 앱 화면 소식이 끝내 안 오면(통신 문제 등) 늦게라도 막이를 깖
  window.addEventListener('load', function () { setTimeout(init, 6000); });
  if (document.readyState === 'complete') setTimeout(init, 6000);

  // 앱 화면이 응답하지 않으면 빈 화면 상태로 보고 앱 화면만 다시 불러옴 (로그인은 유지됨)
  function reloadApp() {
    var now = Date.now();
    if (now - lastReload < 10000) return false;
    lastReload = now;
    resumeWaiting = 0;
    resumeStage = 0;
    clearTimeout(resumeTimer);
    if (window.fcShowSplash) window.fcShowSplash(true, true);   // 다시 불러오는 동안 빈 화면을 가림
    inited = false; depth = 0; appWin = null; exitArmed = false; lastExitTap = 0; queuedBacks = 0;
    var fr = document.getElementById('app');
    try {
      if (fr) {
        // 같은 주소를 다시 넣으면 오래 멈춘 화면이 그대로 남을 수 있어, 표시값을 붙여 확실히 새로 불러옴
        var appHtml = window.APP_HTML || 'app.html?v=2026122119';
        fr.src = appHtml + (appHtml.indexOf('?') >= 0 ? '&' : '?') + 'fcResume=' + now;
      } else location.reload();
    } catch (e) { try { location.reload(); } catch (x) {} }
    setTimeout(init, 6000);
    setTimeout(watchHello, 12000);
    return true;
  }

  // 처음 열었거나 다시 불러온 뒤 준비 신호가 끝내 안 오면 빈 화면으로 보고 다시 불러옴.
  // 통신이 느린 경우를 생각해 자동으로 다시 불러오는 횟수는 두 번까지만 둠.
  function watchHello() {
    if (appWin || document.visibilityState !== 'visible') return;
    if (autoReloads >= 2) return;
    autoReloads++;
    if (!reloadApp()) setTimeout(watchHello, 10500 - (Date.now() - lastReload));
  }
  setTimeout(watchHello, 12000);

  // 다른 앱을 오래 쓰다가 돌아오면 안쪽 화면이 멈추거나 버려져 빈 화면만 남을 때가 있음.
  // 배경으로 넘어갈 때부터 불러오기 화면으로 가려 두어 돌아오는 첫 화면에 빈 화면이 보이지 않게 하고,
  // 돌아온 직후 응답을 확인해서 실제로 다시 그려졌다는 응답이 오면 그대로 두고
  // 응답이 없으면 가린 채 안쪽 화면만 다시 불러옴 (로그인은 유지됨).
  function coverForResume() {
    if (window.fcShowSplash) window.fcShowSplash(true, true);
  }
  // 응답 확인 신호를 보내고, 정해진 시간 안에 응답이 없으면 가린 채 다시 불러옴
  function sendResumePing() {
    var id = ++resumeSeq;
    resumeWaiting = id;
    resumeTimer = setTimeout(function () {
      if (resumeWaiting !== id) return;
      resumeWaiting = 0;
      resumeStage = 0;
      coverForResume();
      if (!reloadApp()) {
        // 방금 다시 불러온 직후라 막힌 경우: 잠시 뒤 한 번 더 확인함
        setTimeout(function () { checkResume(true); }, 10500 - (Date.now() - lastReload));
      }
    }, 1800);
    try { appWin.postMessage({ fcType: 'resume-ping', id: id }, '*'); } catch (e) {}
  }
  // 그림만 비어 있는 화면을 가린 상태에서 강제로 다시 그리게 함.
  // 크기·보임·합성 층을 한 번씩 건드려 브라우저가 안쪽 화면을 새로 칠하게 하고,
  // 그 뒤 두 번째 응답까지 확인한 다음에야 가림을 풂.
  function forceRepaintThenPing() {
    var fr = document.getElementById('app');
    if (!fr || !appWin) { resumeStage = 0; if (window.fcHideSplash) window.fcHideSplash(); return; }
    fr.style.visibility = 'hidden';
    fr.style.width = 'calc(100% - 1px)';
    fr.style.transform = 'translateZ(0)';
    fr.style.opacity = '0.999';
    void fr.offsetHeight;
    requestAnimationFrame(function () {
      fr.style.visibility = '';
      fr.style.width = '';
      void fr.offsetHeight;
      requestAnimationFrame(function () {
        fr.style.transform = '';
        fr.style.opacity = '';
        // 새로 칠할 시간을 조금 준 뒤 두 번째 응답을 확인함
        setTimeout(function () {
          if (document.visibilityState !== 'visible') { resumePending = true; resumeStage = 0; return; }
          if (appWin && !resumeWaiting) sendResumePing();
        }, 150);
      });
    });
  }
  function markHidden() {
    if (!hiddenAt) hiddenAt = Date.now();
    resumePending = true;
    // 배경으로 넘어가는 중에 진행하던 확인은 버리고, 돌아올 때 처음부터 다시 확인함
    resumeWaiting = 0;
    resumeStage = 0;
    clearTimeout(resumeTimer);
    if (inited || appWin) coverForResume();
  }
  function checkResume(force) {
    // 초점이 먼저 돌아오고 화면 표시가 늦게 바뀌는 경우에도 확인을 잃지 않음
    if (document.visibilityState !== 'visible') { resumePending = true; return; }
    var now = Date.now();
    var awayFor = hiddenAt ? now - hiddenAt : now - lastAliveAt;
    if (!force && !resumePending && awayFor < 8000) return;
    resumePending = false;
    hiddenAt = 0;
    lastAliveAt = now;
    coverForResume();
    if (resumeWaiting) return;
    if (!appWin) {
      // 처음 불러오는 중이면 잠시 기다리고, 오래 소식이 없으면 다시 불러옴
      if (!lastReload && now - shellStartedAt < 12000) { setTimeout(watchHello, 12000 - (now - shellStartedAt)); return; }
      if (!reloadApp()) setTimeout(function () { checkResume(true); }, 10500 - (Date.now() - lastReload));
      return;
    }
    resumeStage = 0;
    sendResumePing();
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { markHidden(); return; }
    checkResume(false);
  });
  window.addEventListener('pagehide', markHidden);
  document.addEventListener('freeze', markHidden);
  document.addEventListener('resume', function () { checkResume(true); });
  window.addEventListener('focus', function () { checkResume(false); });
  setInterval(function () {
    if (document.visibilityState === 'visible') lastAliveAt = Date.now();
  }, 2000);

  // 뒤로 가기 한 번을 앱 안에서 처리: 팝업 닫기 → 메인 화면 → 종료 안내 순
  function processBack() {
    if (pending) { queuedBacks++; return; }
    var done = false;
    function finish(handled, noResponse) {
      if (done) return;
      done = true; pending = null; clearTimeout(timer);
      if (noResponse) { queuedBacks = 0; reloadApp(); return; }
      if (handled) {
        // 새 막이를 만들지 않음: 미리 쌓은 칸을 다음 뒤로 가기가 그대로 씀
        if (queuedBacks > 0) { queuedBacks--; processBack(); }
        return;
      }
      // 첫 화면: 안내를 띄우고 첫 칸(fcb:0)까지 한 번에 돌아감.
      // 예전에는 여기서 한 칸 더 거슬러 가라고 했는데, 앞에 칸이 없으면
      // 그 이동이 통째로 무시돼서 몇 번을 눌러도 종료가 안 됐음.
      // 첫 칸에 서 있으면 다음 뒤로 가기는 막이에 걸리지 않고 그대로 종료됨
      // (앞에 빈 칸이 있으면 아래 popstate에서 그 칸을 건너뛰어 나감).
      var now = Date.now();
      lastExitTap = now;
      queuedBacks = 0;
      exitArmed = true;
      exitToast();
      if (depth > 0) { var d = depth; depth = 0; history.go(-d); }
    }
    var timer = setTimeout(function () { finish(false, true); }, 800);
    pending = function (handled) { finish(handled, false); };
    if (!appWin) { finish(false, true); return; }
    try { appWin.postMessage({ fcType: 'back' }, '*'); } catch (e) { finish(false, true); }
  }

  window.addEventListener('popstate', function () {
    var s = stateDepth();
    if (exiting) {
      // 종료 중: 표시 없는 빈 칸에 닿으면 한 칸 더 거슬러 나감 (최대 4칸)
      if (s < 0 && exitSteps < 4) { exitSteps++; history.back(); }
      return;
    }
    if (exitArmed) {
      if (s === 0) { depth = 0; return; }   // 첫 칸 도착: 다음 뒤로 가기가 그대로 종료됨
      if (s < 0) {
        // 첫 칸 앞에 빈 칸이 있는 경우: 설치한 앱에서는 그 칸들을 건너뛰어 나감
        exitArmed = false;
        if (standalone()) { exiting = true; exitSteps = 0; history.back(); }
        return;
      }
      exitArmed = false; depth = s; return;   // 앞으로 가기 등: 종료 의사 취소
    }
    if (expectForward) {
      // 빈 칸에서 앞으로 돌아온 자리: 여기서 뒤로 가기를 앱 안에서 처리
      expectForward = false;
      if (!inited) init();
      else if (s >= 0) depth = s;
      processBack();
      return;
    }
    if (s < 0) {
      // 막이보다 앞의 빈 화면 칸까지 넘어간 경우: 하얀 화면에 머물지 않고 곧바로 돌아옴
      expectForward = true;
      history.forward();
      setTimeout(function () {
        if (!expectForward) return;
        expectForward = false;   // 앞으로 갈 칸이 없으면 앱 화면을 다시 불러옴
        reloadApp();
      }, 600);
      return;
    }
    if (!inited) { init(); return; }
    if (s > depth) { depth = s; return; }   // 앞으로 가기는 무시
    depth = s;
    processBack();
  });

  // 종료하려다 되돌아온 경우(뒤로 가기 보관본에서 복원) 상태 초기화
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    exiting = false; expectForward = false; pending = null; queuedBacks = 0; lastExitTap = 0; exitArmed = false;
    var s = stateDepth();
    if (s >= 0) depth = s;
    resumePending = true;
    checkResume(true);
  });
})();
