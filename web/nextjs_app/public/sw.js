const KIDSLOC_ICON = new URL('kidsloc-logo.jpg', self.registration.scope).href;
const KIDSLOC_BADGE = new URL('kidsloc-notification-badge.svg', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }

  const title = data.title || 'KidsLoc';
  const options = {
    body: data.body || 'Você tem uma nova atualização.',
    icon: KIDSLOC_ICON,
    badge: KIDSLOC_BADGE,
    image: data.image || undefined,
    tag: data.tag || 'kidsloc-notification',
    renotify: false,
    data: { url: data.url || './', companyName: data.companyName || '' },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client && client.url.startsWith(self.location.origin)) {
        await client.focus();
        if ('navigate' in client && client.url !== target) await client.navigate(target);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
