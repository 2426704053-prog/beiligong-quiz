/* 京考政治·阅卷组 —— 离线缓存
 * 静态资源网络优先（保证更新），断网时回退缓存；API 请求不缓存。
 */
const CACHE = 'zz2027-v3';
const CORE = [
  './',
  './index.html',
  './assets/style.css',
  './assets/data.js',
  './assets/sources.js',
  './assets/guide.js',
  './assets/prompts.js',
  './assets/store.js',
  './assets/api.js',
  './assets/app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()).catch(() => { }));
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
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;       // API / 外链不缓存
  if (url.pathname.includes('/api/')) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => { });
      }
      return res;
    }).catch(() => caches.match(req).then(hit => hit || caches.match('./index.html')))
  );
});
