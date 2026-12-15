/* eslint-disable no-restricted-globals */
const EVOLYS_SW_DB_NAME = 'evolys_sw_db_v1';
const EVOLYS_STATE_STORE = 'state';
const EVOLYS_REMINDERS_STORE = 'reminders';

let lastReminderSweepAt = 0;

function openEvolysSwDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(EVOLYS_SW_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(EVOLYS_STATE_STORE)) {
        db.createObjectStore(EVOLYS_STATE_STORE);
      }
      if (!db.objectStoreNames.contains(EVOLYS_REMINDERS_STORE)) {
        db.createObjectStore(EVOLYS_REMINDERS_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open SW DB'));
  });
}

async function readSwState(key, fallbackValue) {
  try {
    const db = await openEvolysSwDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(EVOLYS_STATE_STORE, 'readonly');
      const req = tx.objectStore(EVOLYS_STATE_STORE).get(key);
      req.onsuccess = () => resolve(req.result !== undefined ? req.result : fallbackValue);
      req.onerror = () => resolve(fallbackValue);
    });
  } catch {
    return fallbackValue;
  }
}

async function writeSwState(key, value) {
  try {
    const db = await openEvolysSwDb();
    await new Promise((resolve) => {
      const tx = db.transaction(EVOLYS_STATE_STORE, 'readwrite');
      tx.objectStore(EVOLYS_STATE_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB storage failures
  }
}

async function getAllOfflineReminders() {
  try {
    const db = await openEvolysSwDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(EVOLYS_REMINDERS_STORE, 'readonly');
      const req = tx.objectStore(EVOLYS_REMINDERS_STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

async function replaceOfflineReminders(reminders) {
  try {
    const db = await openEvolysSwDb();
    const existing = await getAllOfflineReminders();
    const firedMap = new Map(existing.map((r) => [r.id, Boolean(r.fired)]));
    await new Promise((resolve) => {
      const tx = db.transaction(EVOLYS_REMINDERS_STORE, 'readwrite');
      const store = tx.objectStore(EVOLYS_REMINDERS_STORE);
      store.clear();
      for (const item of Array.isArray(reminders) ? reminders : []) {
        if (!item || !item.id) continue;
        store.put({
          ...item,
          fired: Boolean(item.fired || firedMap.get(item.id)),
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB write failures
  }
}

async function markReminderFired(id) {
  try {
    const db = await openEvolysSwDb();
    await new Promise((resolve) => {
      const tx = db.transaction(EVOLYS_REMINDERS_STORE, 'readwrite');
      const store = tx.objectStore(EVOLYS_REMINDERS_STORE);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        if (getReq.result) {
          store.put({ ...getReq.result, fired: true, firedAt: Date.now() });
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB update failures
  }
}

async function recordNotificationInSwCache(item) {
  if (!item || !item.id) return;
  const seen = (await readSwState('seenIds', [])) || [];
  const seenSet = new Set(Array.isArray(seen) ? seen : []);
  seenSet.add(item.id);
  await writeSwState('seenIds', Array.from(seenSet).slice(-120));

  const cached = (await readSwState('cachedNotifications', [])) || [];
  const next = [item, ...(Array.isArray(cached) ? cached : []).filter((n) => n && n.id !== item.id)].slice(0, 60);
  await writeSwState('cachedNotifications', next);
}

async function displayEvolysSystemNotification(payload) {
  const title = String(payload?.title || 'EVOLYS');
  const body = String(payload?.body || 'Nouvelle mise à jour EVOLYS');
  const view = payload?.actionView || 'applications';
  const tag = payload?.tag || (payload?.id ? `notif_${payload.id}` : `evolys_push_${Date.now()}`);

  if (payload?.id) {
    await recordNotificationInSwCache({
      id: payload.id,
      title,
      body,
      category: payload.category || 'application',
      actionView: view,
      read: false,
      createdAt: payload.createdAt || new Date().toISOString(),
    });
  }

  return self.registration.showNotification(title, {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    vibrate: [140, 60, 140],
    data: {
      url: view ? `/?view=${encodeURIComponent(view)}` : '/',
      view,
    },
  });
}

async function checkAndFireDueOfflineReminders() {
  const now = Date.now();
  const reminders = await getAllOfflineReminders();
  for (const rem of reminders) {
    if (!rem || rem.fired) continue;
    const triggerAt = Number(rem.triggerAt || 0);
    // Fire if due (and not stale by > 7 days)
    if (triggerAt > 0 && triggerAt <= now && now - triggerAt < 7 * 24 * 3600 * 1000) {
      await markReminderFired(rem.id);
      await displayEvolysSystemNotification({
        id: `offline_${rem.id}`,
        title: rem.title,
        body: rem.body,
        actionView: rem.actionView || 'applications',
        category: rem.category || 'coach',
        tag: `evolys_rem_${rem.id}`,
      });
    }
  }
}

async function syncMissedNotificationsFromServer() {
  await checkAndFireDueOfflineReminders();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }

  const bearerToken = await readSwState('bearerToken', '');
  const apiBaseUrl = await readSwState('apiBaseUrl', '');

  const base = typeof apiBaseUrl === 'string' && apiBaseUrl ? apiBaseUrl.replace(/\/+$/, '') : '';
  const url = `${base}/api/notifications`;

  try {
    const headers = {};
    if (typeof bearerToken === 'string' && bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }
    const resp = await fetch(url, {
      method: 'GET',
      headers,
      credentials: 'include',
    });
    if (!resp.ok) return;
    const json = await resp.json().catch(() => null);
    const list = Array.isArray(json?.notifications) ? json.notifications : [];
    if (list.length === 0) return;

    const seen = (await readSwState('seenIds', [])) || [];
    const seenSet = new Set(Array.isArray(seen) ? seen : []);

    await writeSwState('cachedNotifications', list.slice(0, 60));

    for (const n of list) {
      if (n && n.id && !n.read && !seenSet.has(n.id)) {
        await displayEvolysSystemNotification(n);
        seenSet.add(n.id);
      } else if (n && n.id) {
        seenSet.add(n.id);
      }
    }
    await writeSwState('seenIds', Array.from(seenSet).slice(-120));
  } catch {
    // Still offline or transient server issue; next sync/online event will retry
  }
}

// 1. Real Web Push (received even when app is completely closed & queued by OS push servers while offline)
self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const raw = event.data ? event.data.json() : {};
        await displayEvolysSystemNotification(raw);
      } catch {
        const body = event.data ? event.data.text() : 'Nouvelle alerte EVOLYS';
        await displayEvolysSystemNotification({
          title: 'EVOLYS',
          body,
          actionView: 'applications',
        });
      }
    })()
  );
});

// 2. Background Sync (fires automatically when device regains internet after being offline, even with app closed)
self.addEventListener('sync', (event) => {
  if (event.tag === 'evolys-sync-notifications' || event.tag === 'evolys-offline-reminders') {
    event.waitUntil(syncMissedNotificationsFromServer());
  }
});

// 3. Periodic Background Sync (checks server in background when installed PWA is closed)
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'evolys-sync-notifications') {
    event.waitUntil(syncMissedNotificationsFromServer());
  }
});

// 4. Wake-up reminder check on SW activation or cached fetches (works 100% offline)
self.addEventListener('activate', (event) => {
  event.waitUntil(checkAndFireDueOfflineReminders());
});

self.addEventListener('fetch', () => {
  const now = Date.now();
  if (now - lastReminderSweepAt > 60000) {
    lastReminderSweepAt = now;
    void checkAndFireDueOfflineReminders();
  }
});

// 5. Messages from the app
self.addEventListener('message', (event) => {
  const payload = event.data;
  if (!payload || typeof payload.type !== 'string') return;

  if (payload.type === 'SHOW_EVOLYS_NOTIFICATION') {
    event.waitUntil(displayEvolysSystemNotification(payload));
    return;
  }

  if (payload.type === 'SYNC_EVOLYS_STATE') {
    event.waitUntil(
      (async () => {
        if (typeof payload.bearerToken === 'string' && payload.bearerToken) {
          await writeSwState('bearerToken', payload.bearerToken);
        }
        if (typeof payload.apiBaseUrl === 'string') {
          await writeSwState('apiBaseUrl', payload.apiBaseUrl);
        }
        if (typeof payload.vapidPublicKey === 'string' && payload.vapidPublicKey) {
          await writeSwState('vapidPublicKey', payload.vapidPublicKey);
        }
        if (Array.isArray(payload.seenIds)) {
          const prev = (await readSwState('seenIds', [])) || [];
          const merged = Array.from(new Set([...(Array.isArray(prev) ? prev : []), ...payload.seenIds])).slice(-120);
          await writeSwState('seenIds', merged);
        }
        if (Array.isArray(payload.notifications)) {
          await writeSwState('cachedNotifications', payload.notifications.slice(0, 60));
        }
        await checkAndFireDueOfflineReminders();
      })()
    );
    return;
  }

  if (payload.type === 'SCHEDULE_OFFLINE_REMINDERS') {
    event.waitUntil(
      (async () => {
        await replaceOfflineReminders(payload.reminders || []);
        await checkAndFireDueOfflineReminders();
      })()
    );
    return;
  }

  if (payload.type === 'CHECK_OFFLINE_REMINDERS') {
    event.waitUntil(checkAndFireDueOfflineReminders());
  }
});

// 5b. Auto re-subscribe if browser rotates Web Push keys in background
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const bearerToken = await readSwState('bearerToken', '');
        const apiBaseUrl = await readSwState('apiBaseUrl', '');
        const base = typeof apiBaseUrl === 'string' && apiBaseUrl ? apiBaseUrl.replace(/\/+$/, '') : '';
        let newSub = event.newSubscription;
        if (!newSub && self.registration?.pushManager) {
          let appServerKey = event.oldSubscription?.options?.applicationServerKey;
          if (!appServerKey) {
            const keyResp = await fetch(`${base}/api/notifications/push-public-key`).catch(() => null);
            const keyJson = keyResp && keyResp.ok ? await keyResp.json().catch(() => null) : null;
            const b64 = keyJson?.publicKey || (await readSwState('vapidPublicKey', ''));
            if (b64) {
              const padding = '='.repeat((4 - (b64.length % 4)) % 4);
              const raw = atob((b64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
              const bytes = new Uint8Array(raw.length);
              for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
              appServerKey = bytes.buffer;
            }
          }
          if (appServerKey) {
            newSub = await self.registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: appServerKey,
            });
          }
        }
        if (newSub) {
          const headers = { 'Content-Type': 'application/json' };
          if (typeof bearerToken === 'string' && bearerToken) {
            headers.Authorization = `Bearer ${bearerToken}`;
          }
          await fetch(`${base}/api/notifications/push-subscribe`, {
            method: 'POST',
            headers,
            credentials: 'include',
            body: JSON.stringify({ subscription: newSub.toJSON() }),
          });
        }
      } catch {
        // Retry on next app open or sync
      }
    })()
  );
});

// 6. Click on notification opens or focuses EVOLYS right on the relevant tab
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
