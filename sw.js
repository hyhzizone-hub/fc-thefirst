// 서비스워커: 앱 설치 조건 + 푸시 알림 수신 (캐시 없음, 항상 최신 화면)
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
// 다른 앱에서 공유로 들어온 사진·글 받기: 잠깐 보관해 두고 앱 화면으로 넘김 (서버로 보내지 않음)
self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  // 껍데기·안쪽 화면·스크립트는 보관본(max-age 600초)을 거치지 않고 항상 새로 받는다.
  // 그래야 배포 뒤 앱을 다시 열면 바로 새 판이 보인다. 실패하면 보관본으로 돌아간다.
  if (e.request.method === 'GET' && url.origin === self.location.origin &&
      (e.request.mode === 'navigate' || /\/(index\.html|app\.html|push\.js|push-config\.js|manifest\.webmanifest)$/.test(url.pathname) || /\/$/.test(url.pathname))) {
    e.respondWith(fetch(e.request.url, { cache: 'no-store', credentials: 'same-origin' })
      .catch(function () { return fetch(e.request); }));
    return;
  }
  if (e.request.method === 'POST' && url.pathname.slice(-13) === '/share-target') {
    e.respondWith((async function () {
      try {
        var fd = await e.request.formData();
        var cache = await caches.open('fc-share-v1');
        var meta = {
          title: String(fd.get('title') || ''), text: String(fd.get('text') || ''),
          url: String(fd.get('url') || ''), at: Date.now()
        };
        await cache.put('/__fc_shared_meta__', new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }));
        var file = fd.get('media');
        if (file && typeof file === 'object' && file.size) {
          await cache.put('/__fc_shared_file__', new Response(file, { headers: { 'Content-Type': file.type || 'image/jpeg' } }));
        } else {
          await cache.delete('/__fc_shared_file__');
        }
      } catch (err) {}
      return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
    })());
  }
});

try {
  importScripts('push-config.js');
  importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
  importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
  var C = self.FC_PUSH;
  if (C && C.firebase && C.firebase.projectId && C.firebase.projectId !== '여기에') {
    firebase.initializeApp(C.firebase);
    var messaging = firebase.messaging();
    // 서버가 보낸 데이터(title/body/tag)로 알림을 직접 표시
    messaging.onBackgroundMessage(function (payload) {
      var d = (payload && payload.data) || {};
      return self.registration.showNotification(d.title || 'FC 더퍼스트', {
        body: d.body || '',
        tag: d.tag || 'fc-thefirst',
        renotify: true,
        icon: 'icon-192.png',
        badge: 'badge-96.png',
        data: { url: './', tag: d.tag || '' }
      });
    });
  }
} catch (e) {}

// 앱(홈 화면 설치본)으로 열린 화면 목록. 크롬 탭은 여기에 없음.
var appClients = {};
self.addEventListener('message', function (e) {
  var d = e.data || {};
  if (d.fcMode && e.source && e.source.id) {
    if (d.fcMode === 'standalone') appClients[e.source.id] = true;
    else delete appClients[e.source.id];
  }
});

// 알림을 누르면 앱 열기
// - 이미 앱이 열려 있으면 그 화면으로
// - 아니면 앱 주소를 새로 열기 (설치된 폰에서는 크롬 대신 앱으로 열림)
// - 크롬 탭으로 열어 둔 화면은 고르지 않음
// - 알림 종류(tag)를 넘겨서 앱이 해당 메뉴로 이동하게 함
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var tag = (event.notification.data && event.notification.data.tag) || event.notification.tag || '';
  var url = new URL('./', self.registration.scope).href + (tag ? '#go=' + encodeURIComponent(tag) : '');
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if (appClients[list[i].id] && 'focus' in list[i]) {
          if (tag) { try { list[i].postMessage({ fcGo: tag }); } catch (e) {} }
          return list[i].focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
