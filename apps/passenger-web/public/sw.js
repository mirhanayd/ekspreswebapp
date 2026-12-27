/*
 * Passenger PWA service worker.
 * Receives Web Push alerts for the alighting stop (5 km / 1 km) and answers a page that cannot be
 * loaded with a static offline page. It never stores pages or API responses: tickets, positions and
 * prices are personal and must always be fresh.
 */
const CACHE = 'ske-passenger-v1';
const OFFLINE_PAGE = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll([OFFLINE_PAGE, '/icons/icon-192.png'])),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_PAGE)));
    return;
  }
  // The one picture on the offline page.
  if (new URL(request.url).pathname === '/icons/icon-192.png') {
    event.respondWith(fetch(request).catch(() => caches.match('/icons/icon-192.png')));
  }
});

function parsePayload(event) {
  try {
    return event.data ? event.data.json() : null;
  } catch {
    return null;
  }
}

self.addEventListener('push', (event) => {
  const payload = parsePayload(event);
  if (!payload || !payload.title) return;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const visible = windows.filter((client) => client.visibilityState === 'visible');
      // An open app shows its own banner; the notification still lands in the tray, but silently,
      // so the alert is not lost if the passenger leaves the app before reading it.
      for (const client of visible) client.postMessage({ type: 'alighting-push', payload });
      const quiet = visible.length > 0 || payload.sound === false;
      await self.registration.showNotification(payload.title, {
        body: payload.body,
        tag: payload.tag,
        icon: '/icons/icon-192.png',
        badge: '/icons/favicon-32.png',
        lang: 'tr',
        renotify: false,
        requireInteraction: payload.threshold === 1,
        // Silent still vibrates on most phones; sound-off passengers get neither a chime nor a buzz.
        silent: quiet,
        vibrate: quiet ? undefined : [200, 100, 200],
        data: { url: payload.url || '/', dispatchId: payload.dispatchId },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(
    (event.notification.data && event.notification.data.url) || '/',
    self.location.origin,
  ).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          await client.focus();
          if ('navigate' in client) await client.navigate(target).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
