// 離線快取（2026-11-29：手機要能獨立玩，第一次開過之後沒網路也能玩、大檔案不用每次重下載）
// 程式（html、js、css）先用網路拿最新的，拿不到才用快取；素材（人物、音效、three.js）先用快取
const CACHE = 'tennis-v17';

self.addEventListener('install', () => self.skipWaiting());
// 換新版快取：舊的整個刪掉
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const path = new URL(req.url).pathname;
  const isAsset = /\/(assets|vendor)\//.test(path);
  e.respondWith(isAsset ? cacheFirst(req) : networkFirst(req));
});

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    // no-cache：每次都跟伺服器確認有沒有新版（GitHub Pages 會讓瀏覽器把程式快取 10 分鐘，剛更新時會拿到舊的）
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw new Error('offline');
  }
}
