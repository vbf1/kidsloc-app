self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'KidsLoc';
  const defaultIcon = new URL('kidsloc-logo.jpg', self.registration.scope).href;
  const options = {
    body: data.body || 'Você tem uma nova atualização.',
    // Keep the notification identity fixed to KidsLoc; company logos belong in the image area.
    icon: defaultIcon,
    image: data.image || undefined,
    tag: data.tag || 'kidsloc-notification',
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
