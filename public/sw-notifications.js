/* eslint-disable no-restricted-globals */
self.addEventListener('push', (event) => {
  try {
    const raw = event.data ? event.data.json() : {};
    const title = String(raw.title || 'EVOLYS');
    const body = String(raw.body || 'Nouvelle mise à jour EVOLYS');
    const view = raw.actionView || 'applications';
    const tag = raw.tag || `evolys_push_${Date.now()}`;
    event.waitUntil(
      self.registration.showNotification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag,
        data: {
          url: view ? `/?view=${encodeURIComponent(view)}` : '/',
          view,
        },
      })
    );
  } catch {
    // Fallback for plain text payloads
    const body = event.data ? event.data.text() : 'Nouvelle alerte EVOLYS';
    event.waitUntil(
      self.registration.showNotification('EVOLYS', {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
      })
    );
  }
});

self.addEventListener('message', (event) => {
  const payload = event.data;
  if (!payload || payload.type !== 'SHOW_EVOLYS_NOTIFICATION') return;
  const title = String(payload.title || 'EVOLYS');
  const body = String(payload.body || '');
  const view = payload.actionView || 'applications';
  const tag = payload.tag || `evolys_${Date.now()}`;
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag,
      data: {
        url: view ? `/?view=${encodeURIComponent(view)}` : '/',
        view,
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = typeof data.url === 'string' && data.url ? data.url : '/';
  const targetView = typeof data.view === 'string' ? data.view : '';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if (targetView && 'postMessage' in client) {
            client.postMessage({ type: 'EVOLYS_NAVIGATE', view: targetView });
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
