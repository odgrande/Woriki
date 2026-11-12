// Woriki service worker: keeps the app shell on the phone so the dashboard
// opens without data. It never caches API or payment traffic; stock and
// prices always come live from the database, and offline stall sales wait
// in the app's own queue until the network returns.
const SHELL = 'woriki-shell-v2';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/manifest.webmanifest', '/favicon.svg', '/woriki-icon-512.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, Bachs, fonts: always network

  // A bank alert shared to Woriki arrives in the address (/app/alert?text=…). It must
  // never leave the phone: open the page without it, and the app reads it from here.
  if (req.mode === 'navigate' && url.pathname === '/app/alert' && url.search) {
    e.respondWith(fetch('/app/alert').catch(() => caches.match('/')));
    return;
  }

  // Pages: network first, fall back to the cached app shell.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      // Only a good page becomes the offline copy, never an error.
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put('/', copy)); }
      return res;
    }).catch(() => caches.match('/')));
    return;
  }

  // Built assets have content hashes in their names: cache first.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/img/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      // A file that no longer exists comes back as the HTML page: never keep that as a script or image.
      const html = (res.headers.get('content-type') || '').includes('text/html');
      if (res.ok && !html) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); }
      return res;
    })));
  }
});

// Phone alerts (web push): new orders for sellers, order steps for buyers.
// The message arrives encrypted for this phone; tapping it opens the page.
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = { title: 'Woriki', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(m.title || 'Woriki', {
    body: m.body || '', tag: m.tag || undefined, renotify: !!m.tag,
    icon: '/woriki-icon-512.png', badge: '/woriki-badge-96.png', data: { url: m.url || '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin);
  // Only our own pages open from an alert.
  // Our own pages, or woriki.app itself (alerts from a store on its own web address link there).
  const target = url.origin === self.location.origin || url.origin === 'https://woriki.app' || url.origin === 'https://www.woriki.app' ? url.href : self.location.origin + '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    const same = wins.find((w) => w.url === target);
    if (same) return same.focus();
    return self.clients.openWindow(target);
  }));
});
