/* 示例AI 客服工作台 Service Worker：PWA 离线壳 + Web Push 接收端 */
const CACHE = 'examplekefu-wb-v4';
const ASSETS = ['/workbench.html', '/gaps.html', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.pathname.startsWith('/api/')) return;      // 接口永远走网络
  if (e.request.method !== 'GET') return;
  // 页面网络优先（工作台还在改，别让缓存把新版挡住）；图标等静态资源缓存优先
  const isPage = u.pathname === '/' || u.pathname.endsWith('.html');
  if (isPage) {
    e.respondWith(
      fetch(e.request).then((r) => {
        const cp = r.clone();
        caches.open(CACHE).then((c) => c.put(e.request, cp)).catch(() => {});
        return r;
      }).catch(() => caches.match(e.request))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
      const cp = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, cp)).catch(() => {});
      return r;
    }).catch(() => hit))
  );
});

/* Web Push：后端推送格式 { title, body, tag, url } */
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || '示例AI 客服 · 有新的待回复', {
    body: d.body || '点开看看',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: d.tag || 'kefu',
    data: { url: d.url || '/workbench.html' },
    vibrate: [120, 60, 120],
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/workbench.html';
  // 只聚焦「同一个页面」的窗口；点缺口通知时别把工作台窗口抢过来
  let targetPath = url;
  try { targetPath = new URL(url, self.location.origin).pathname; } catch {}
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    for (const c of cs) {
      try { if (new URL(c.url).pathname === targetPath) return c.focus(); } catch {}
    }
    return clients.openWindow(url);
  }));
});
