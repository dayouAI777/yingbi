/* 简易离线缓存：安装时缓存全部资源，后续优先走缓存 */
const CACHE = 'coinflip-v10';
const ASSETS = [
  './', './index.html', './style.css', './app.js', './updater.js', './version.json',
  './manifest.webmanifest', './icon-192.png', './icon-512.png',
  './coins/cny_front.png', './coins/cny_back.png',
  './coins/usd_front.png', './coins/usd_back.png',
  './coins/eur_front.png', './coins/eur_back.png',
  './coins/gbp_front.png', './coins/gbp_back.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  // 跨域请求（版本检查 CDN 等）直接走网络，不缓存不拦截
  if (new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req).then(cached => cached || fetch(req).then(res => {
      if (res && res.status === 200) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});
