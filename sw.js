// 서비스워커: 앱 설치 조건 + 푸시 알림 수신 (캐시 없음, 항상 최신 화면)
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function () {});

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
        data: { url: './' }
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
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var url = new URL('./', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if (appClients[list[i].id] && 'focus' in list[i]) return list[i].focus();
      }
      return self.clients.openWindow(url);
    })
  );
});
