/**
 * オフラインで開けるようにするための Service Worker。
 *
 * 方針:
 *   - インストール時にアプリ本体を全部キャッシュする（cache-first）。
 *   - CACHE_VERSION を上げると古いキャッシュを捨てて入れ替える。
 *     → アプリを更新したら必ずこの数字を上げること。
 *   - ナビゲーションはオフラインでも index.html を返す。
 */

const CACHE_VERSION = 'v2';
const CACHE_NAME = `chibi-board-${CACHE_VERSION}`;

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/css/app.css',
  './assets/icons/icon-180.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './src/main.js',
  './src/store/soa.js',
  './src/store/serialize.js',
  './src/store/crypto.js',
  './src/store/persist.js',
  './src/store/backup.js',
  './src/ui/board-week.js',
  './src/ui/board-month.js',
  './src/ui/tray.js',
  './src/ui/kids.js',
  './src/ui/drag.js',
  './src/ui/token.js',
  './src/ui/editor-sticker.js',
  './src/ui/emoji-catalog.js',
  './src/ui/settings.js',
  './src/util/date.js',
  './src/util/dom.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      // 1 つ失敗しても残りは入れる（addAll は全滅するので個別に）
      await Promise.all(
        ASSETS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => {
            /* 取れなかったものは次回に任せる */
          })
        )
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)));
      await self.clients.claim();
    })()
  );
});

/** 事前キャッシュした URL の集合（パス単位で照合する） */
const SHELL_PATHS = new Set(ASSETS.map((path) => new URL(path, self.location.href).pathname));

/**
 * アプリ本体だけを引き受ける。
 * それ以外（tests/ や将来の追加ファイル）には一切手を出さない。
 * 何でもキャッシュ優先で返すと、更新したのに古いものが出続けるため。
 */
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isNavigation = request.mode === 'navigate';
  if (!isNavigation && !SHELL_PATHS.has(url.pathname)) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        // まずネットワーク。取れたら差し替える（更新がすぐ届く）
        const response = await fetch(request);
        if (response && response.ok && SHELL_PATHS.has(url.pathname)) {
          cache.put(request, response.clone());
        }
        return response;
      } catch (error) {
        // オフライン: キャッシュで代替する
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (isNavigation) {
          const fallback = await cache.match('./index.html');
          if (fallback) return fallback;
        }
        return new Response('オフラインです', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    })()
  );
});

// ページから「すぐ入れ替えて」と言われたら従う
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});
