// Service worker for timer alerts (docs/push.md). It only shows notifications; it caches nothing.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = typeof data.title === 'string' ? data.title : 'Your laundry is done';
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === 'string' ? data.body : 'Your timer has finished. Check the machine.',
    tag: typeof data.tag === 'string' ? data.tag : 'laundry-timer',
    icon: '/icon-192.png', badge: '/icon-192.png', renotify: true, requireInteraction: true,
    data: { url: '/' },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find(w => new URL(w.url).origin === self.location.origin);
    if (open) { await open.focus(); return; }
    await self.clients.openWindow('/');
  })());
});
