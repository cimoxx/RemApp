// Service worker RemApp.
// App shell (HTML, CSS, JS, ikony) = cache-first, verzia cache sa odvodzuje od APP_VERSION.
// Dáta idú cez POST na Apps Script (SW ich nekešuje – offline režim rieši IndexedDB + outbox).
// Ostatné GET požiadavky mimo app shellu = network-first s návratom ku cache.
// Push notifikácie: dátové správy z Firebase Cloud Messaging, text skladá js/notify-text.js.
importScripts('./js/version.js', './js/notify-text.js');

const SHELL_CACHE = `remapp-shell-v${self.APP_VERSION}`;
const RUNTIME_CACHE = 'remapp-runtime-v1';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json',
  './js/version.js',
  './js/config.js',
  './js/boot-guard.js',
  './js/changelog.js',
  './js/notify-text.js',
  './js/push.js',
  './js/util.js',
  './js/categories.js',
  './js/history.js',
  './js/db.js',
  './js/store.js',
  './js/api.js',
  './js/auth.js',
  './js/sync.js',
  './js/pull-refresh.js',
  './js/ui.js',
  './js/views/home.js',
  './js/views/list.js',
  './js/views/list-form.js',
  './js/views/share.js',
  './js/views/import.js',
  './js/import.js',
  './js/organize.js',
  './js/ui-prefs.js',
  './js/theme.js',
  './js/start-screen.js',
  './js/theme-boot.js',
  './js/kinds.js',
  './js/views/item-editor.js',
  './js/views/settings.js',
  './js/views/voice-review.js',
  './js/voice.js',
  './js/wake.js',
  './js/autocorrect.js',
  './js/hidden.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/badge-96.png',
  './icons/sc-list.png',
  './icons/sc-mic.png',
  './icons/sc-plus.png'
];

self.addEventListener('install', event => {
  // Bez skipWaiting: nová verzia čaká, kým používateľ v appke ťukne na „Načítať“.
  event.waitUntil(caches.open(SHELL_CACHE).then(cache => cache.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== SHELL_CACHE && k !== RUNTIME_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

async function cacheFirst(request) {
  const cached = await caches.match(request, { ignoreSearch: true });
  return cached || fetch(request);
}

async function networkFirst(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const res = await fetch(request);
    if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
    return res;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  const fresh = fetch(request)
    .then(res => {
      if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
      return res;
    })
    .catch(() => cached);
  return cached || fresh;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return; // API (POST) ide vždy priamo na sieť
  const url = new URL(request.url);

  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(caches.match('./index.html').then(r => r || fetch(request)));
  } else if (url.origin === self.location.origin && /\/js\/config\.js$/.test(url.pathname)) {
    // Nastavenie vždy najprv zo siete: oprava v config.js sa prejaví hneď, nie až s novou cache.
    event.respondWith(fetch(request, { cache: 'no-store' })
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then(c => c.put(request, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => cacheFirst(request)));
  } else if (url.origin === self.location.origin) {
    event.respondWith(cacheFirst(request));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(staleWhileRevalidate(request));
  } else {
    event.respondWith(networkFirst(request));
  }
});

/* ------------------------------------------------------------ PUSH NOTIFIKÁCIE */

// Safari (iPhone, Mac) zruší odber, ak push neukáže notifikáciu – tam ju zobrazíme vždy.
const UA = self.navigator.userAgent || '';
const MUST_SHOW = /iPhone|iPad|iPod/.test(UA) || (/Safari\//.test(UA) && !/Chrome|Chromium|Edg\/|OPR\/|Firefox/.test(UA));

const tagFor = d => (d.listId ? 'list-' + d.listId : 'remapp-' + d.type);

async function updateBadge() {
  if (!self.navigator.setAppBadge) return;
  const ns = await self.registration.getNotifications();
  const n = ns.reduce((sum, x) => sum + (x.data && x.data.type === 'add' ? Number(x.data.count) || 1 : x.data && x.data.type === 'test' ? 0 : 1), 0);
  try {
    if (n) await self.navigator.setAppBadge(n);
    else await self.navigator.clearAppBadge();
  } catch (_) { /* odznaky nie sú podporované */ }
}

/** Id skrytých zoznamov z IndexedDB appky (Prefs „hiddenLists“). */
function hiddenLists() {
  return new Promise(resolve => {
    try {
      const req = indexedDB.open('remapp');
      req.onerror = () => resolve([]);
      req.onsuccess = () => {
        try {
          const g = req.result.transaction('prefs').objectStore('prefs').get('hiddenLists');
          g.onsuccess = () => {
            try {
              const v = g.result ? JSON.parse(g.result.value) : [];
              resolve(Array.isArray(v) ? v : []);
            } catch (_) {
              resolve([]);
            }
          };
          g.onerror = () => resolve([]);
        } catch (_) {
          resolve([]);
        }
      };
    } catch (_) {
      resolve([]);
    }
  });
}

async function handlePush(d) {
  if (!d || !d.type) return;
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const visible = windows.filter(c => c.visibilityState === 'visible');
  // Otvorená appka: synchronizuje sa a ukáže toast namiesto systémovej notifikácie.
  visible.forEach(c => c.postMessage({ type: 'remapp-push', data: d }));
  if (visible.length && d.type !== 'test' && !MUST_SHOW) return;

  // Skrytý zoznam: notifikácia bez názvu zoznamu a položiek.
  if (d.listId && (await hiddenLists()).includes(d.listId)) {
    d = { type: 'hidden', listId: d.listId, at: d.at };
  }
  const tag = tagFor(d);
  const prev = (await self.registration.getNotifications({ tag }))[0];
  const data = self.RemNotify.merge(prev && prev.data, d);
  const { title, body } = self.RemNotify.build(data);
  await self.registration.showNotification(title, {
    body,
    tag,
    renotify: true,
    icon: './icons/icon-192.png',
    badge: './icons/badge-96.png',
    lang: 'sk',
    timestamp: Number(d.at) || Date.now(),
    data
  });
  await updateBadge();
}

self.addEventListener('push', event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) { /* neplatná správa */ }
  // FCM posiela { data: {...}, from, fcmMessageId }; pre istotu berieme aj holé dáta.
  const d = payload && payload.data && typeof payload.data === 'object' ? payload.data : payload;
  event.waitUntil(handlePush(d));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const d = event.notification.data || {};
  const url = new URL('./' + (d.listId ? '#/list/' + d.listId : ''), self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = windows.find(c => c.url.startsWith(self.registration.scope));
    if (win) {
      await win.focus();
      win.postMessage({ type: 'remapp-open', listId: d.listId || '' });
    } else {
      await self.clients.openWindow(url);
    }
    await updateBadge();
  })());
});

self.addEventListener('notificationclose', event => {
  event.waitUntil(updateBadge());
});
