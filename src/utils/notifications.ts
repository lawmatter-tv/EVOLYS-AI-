import {
  AppLanguage,
  CandidateApplication,
  SmartNotification,
  UserAccountProfile,
} from '../types';
import {
  fetchPushPublicKeyRequest,
  getApiBaseUrl,
  subscribeWebPushRequest,
} from './api';

const OFFLINE_NOTIF_CACHE_PREFIX = 'evolys_offline_notifs_v1_';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

async function getReadyNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing?.active) return existing;
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

export async function registerBackgroundNotificationSync(): Promise<void> {
  try {
    const reg = await getReadyNotificationServiceWorker();
    if (!reg) return;
    const syncCapable = reg as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
      periodicSync?: { register: (tag: string, options?: { minInterval?: number }) => Promise<void> };
    };
    if (syncCapable.sync?.register) {
      await syncCapable.sync.register('evolys-sync-notifications').catch(() => {});
    }
    if (syncCapable.periodicSync?.register) {
      await syncCapable.periodicSync
        .register('evolys-sync-notifications', { minInterval: 15 * 60 * 1000 })
        .catch(() => {});
    }
  } catch {
    // Background Sync unsupported in some browsers; Push + reconnect catch-up still run
  }
}

export async function requestBrowserNotificationPermission(
  bearerToken?: string | null
): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }
  let perm: NotificationPermission = Notification.permission;
  if (perm !== 'granted') {
    try {
      perm = await Notification.requestPermission();
    } catch {
      return 'denied';
    }
  }
  if (perm === 'granted') {
    await subscribeDeviceToWebPush(bearerToken);
  }
  return perm;
}

export async function subscribeDeviceToWebPush(
  bearerToken?: string | null
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  if (!bearerToken) return false;

  try {
    const reg = await getReadyNotificationServiceWorker();
    if (!reg) return false;

    void registerBackgroundNotificationSync();

    if (!('PushManager' in window) || !reg.pushManager) {
      return false;
    }

    const { publicKey } = await fetchPushPublicKeyRequest().catch(() => ({ publicKey: '' }));
    if (!publicKey) return false;
    const expectedServerKey = urlBase64ToUint8Array(publicKey);

    // Sync VAPID public key into SW so pushsubscriptionchange can auto-resubscribe offline->online
    const swTarget = reg.active || navigator.serviceWorker?.controller;
    if (swTarget) {
      swTarget.postMessage({
        type: 'SYNC_EVOLYS_STATE',
        vapidPublicKey: publicKey,
        bearerToken: bearerToken || '',
        apiBaseUrl: getApiBaseUrl() || '',
      });
    }

    let sub = await reg.pushManager.getSubscription();
    if (sub) {
      const existingKeyBuf = sub.options?.applicationServerKey;
      const keyMatches =
        existingKeyBuf instanceof ArrayBuffer &&
        uint8ArraysEqual(new Uint8Array(existingKeyBuf), expectedServerKey);
      if (!keyMatches) {
        await sub.unsubscribe().catch(() => false);
        sub = null;
      }
    }

    if (!sub) {
      try {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedServerKey.buffer as ArrayBuffer,
        });
      } catch {
        // Fallback: clear any stale subscription and retry once
        const stale = await reg.pushManager.getSubscription().catch(() => null);
        if (stale) await stale.unsubscribe().catch(() => false);
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedServerKey.buffer as ArrayBuffer,
        });
      }
    }

    const subJson = sub.toJSON();
    if (subJson?.endpoint && subJson?.keys?.p256dh && subJson?.keys?.auth) {
      await subscribeWebPushRequest(bearerToken, subJson);
      return true;
    }
  } catch {
    // Non-fatal: browser or private mode may restrict PushManager while local SW notifications still work
  }
  return false;
}

export async function syncSwNotificationState(params: {
  bearerToken: string | null;
  seenIds: string[];
  notifications: SmartNotification[];
}): Promise<void> {
  try {
    const reg = await getReadyNotificationServiceWorker();
    const target = reg?.active || navigator.serviceWorker?.controller;
    if (!target) return;
    target.postMessage({
      type: 'SYNC_EVOLYS_STATE',
      bearerToken: params.bearerToken || '',
      apiBaseUrl: getApiBaseUrl() || '',
      seenIds: params.seenIds.slice(-120),
      notifications: params.notifications.slice(0, 60),
    });
  } catch {
    // Ignore SW postMessage failure
  }
}

export interface OfflineNotificationReminder {
  id: string;
  title: string;
  body: string;
  actionView: SmartNotification['actionView'];
  category: SmartNotification['category'];
  triggerAt: number;
}

export async function syncOfflineNotificationReminders(params: {
  applications: CandidateApplication[];
  currentUser: UserAccountProfile | null;
  language: AppLanguage;
}): Promise<void> {
  if (!params.currentUser) return;
  const isEn = params.language === 'en';
  const now = Date.now();
  const reminders: OfflineNotificationReminder[] = [];

  for (const app of params.applications || []) {
    if (!app?.id) continue;

    // 1. Interview reminders (24h before & 2h before) — triggers even 100% offline
    const interviewDate = app.recruiterFeedback?.interviewDate;
    const interviewTime = app.recruiterFeedback?.interviewTime;
    if (interviewDate && /^\d{4}-\d{2}-\d{2}$/.test(interviewDate)) {
      const timeStr = (interviewTime || '09:00').replace(/[^0-9:]/g, '').slice(0, 5) || '09:00';
      const interviewMs = Date.parse(`${interviewDate}T${timeStr}:00`);
      if (Number.isFinite(interviewMs)) {
        const oneDayBefore = interviewMs - 24 * 3600 * 1000;
        const twoHoursBefore = interviewMs - 2 * 3600 * 1000;
        if (oneDayBefore > now - 3600 * 1000) {
          reminders.push({
            id: `interview_24h_${app.id}`,
            title: isEn
              ? `Interview tomorrow · ${app.company}`
              : `Entretien demain · ${app.company}`,
            body: isEn
              ? `Get ready for your ${app.jobTitle} interview (${interviewDate} at ${timeStr}).`
              : `Préparez votre entretien pour « ${app.jobTitle} » (${interviewDate} à ${timeStr}).`,
            actionView: 'applications',
            category: 'interview',
            triggerAt: oneDayBefore,
          });
        }
        if (twoHoursBefore > now - 1800 * 1000) {
          reminders.push({
            id: `interview_2h_${app.id}`,
            title: isEn
              ? `Interview in 2h · ${app.company}`
              : `Entretien dans 2 h · ${app.company}`,
            body: isEn
              ? `Your interview for ${app.jobTitle} starts at ${timeStr}. Good luck!`
              : `Votre entretien pour « ${app.jobTitle} » commence à ${timeStr}. Bon courage !`,
            actionView: 'applications',
            category: 'interview',
            triggerAt: twoHoursBefore,
          });
        }
      }
    }

    // 2. Follow-up reminder J+3 after sent application (triggers even offline)
    if (app.status === 'envoye' && app.appliedDate) {
      const appliedMs = Date.parse(app.appliedDate);
      if (Number.isFinite(appliedMs)) {
        const followUpAt = appliedMs + 3 * 24 * 3600 * 1000;
        if (followUpAt > now - 24 * 3600 * 1000 && followUpAt <= now + 14 * 24 * 3600 * 1000) {
          reminders.push({
            id: `followup_3d_${app.id}`,
            title: isEn
              ? `Follow up with ${app.company}`
              : `Relance conseillée · ${app.company}`,
            body: isEn
              ? `It has been 3 days since your application for ${app.jobTitle}. Open EVOLYS to follow up.`
              : `Votre candidature pour « ${app.jobTitle} » a été envoyée il y a 3 jours. Pensez à vérifier le suivi.`,
            actionView: 'applications',
            category: 'application',
            triggerAt: followUpAt,
          });
        }
      }
    }
  }

  try {
    const reg = await getReadyNotificationServiceWorker();
    const target = reg?.active || navigator.serviceWorker?.controller;
    if (target) {
      target.postMessage({
        type: 'SCHEDULE_OFFLINE_REMINDERS',
        reminders: reminders.slice(0, 40),
      });
    }
  } catch {
    // Ignore SW message error
  }
}

export async function triggerOfflineReminderCheck(): Promise<void> {
  try {
    const reg = await getReadyNotificationServiceWorker();
    const target = reg?.active || navigator.serviceWorker?.controller;
    if (target) {
      target.postMessage({ type: 'CHECK_OFFLINE_REMINDERS' });
    }
  } catch {
    // Ignore
  }
}

export function readCachedNotificationsOffline(uid?: string): SmartNotification[] {
  if (!uid || typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${OFFLINE_NOTIF_CACHE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SmartNotification[]) : [];
  } catch {
    return [];
  }
}

export function writeCachedNotificationsOffline(uid: string | undefined, list: SmartNotification[]): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${OFFLINE_NOTIF_CACHE_PREFIX}${uid}`, JSON.stringify(list.slice(0, 60)));
  } catch {
    // Ignore storage quota errors
  }
}

export async function showBrowserPushNotification(
  title: string,
  body: string,
  options?: { tag?: string; actionView?: string }
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const tag = options?.tag || `evolys_${Date.now()}`;
  const actionView = options?.actionView || '';
  const url = actionView ? `/?view=${encodeURIComponent(actionView)}` : '/';

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        if (reg.active) {
          reg.active.postMessage({
            type: 'SHOW_EVOLYS_NOTIFICATION',
            title,
            body,
            tag,
            actionView,
          });
          return;
        }
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
          data: { url, view: actionView },
        });
        return;
      }
    }
    const notif = new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag,
    });
    notif.onclick = () => {
      try {
        window.focus();
        if (actionView) {
          window.dispatchEvent(new CustomEvent('evolys:navigate', { detail: { view: actionView } }));
        }
      } catch {
        // Ignore focus restriction
      }
    };
  } catch {
    // Ignore restricted browser notification environment
  }
}

export function downloadInterviewIcs(params: {
  company: string;
  jobTitle: string;
  interviewDate?: string;
  interviewTime?: string;
  interviewMode?: 'in_person' | 'online';
  interviewLocation?: string;
  interviewLink?: string;
  notes?: string;
}): void {
  const baseDate = params.interviewDate && /^\d{4}-\d{2}-\d{2}$/.test(params.interviewDate)
    ? params.interviewDate.replace(/-/g, '')
    : new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10).replace(/-/g, '');

  const timeParts = (params.interviewTime || '10:00').replace(/[^0-9:]/g, '').split(':');
  const hh = (timeParts[0] || '10').padStart(2, '0').slice(0, 2);
  const mm = (timeParts[1] || '00').padStart(2, '0').slice(0, 2);
  const startDt = `${baseDate}T${hh}${mm}00`;
  const endHour = String((Number(hh) + 1) % 24).padStart(2, '0');
  const endDt = `${baseDate}T${endHour}${mm}00`;

  const location =
    params.interviewMode === 'online'
      ? params.interviewLink || 'Entretien en ligne'
      : params.interviewLocation || params.company;

  const description = [
    `Entretien EVOLYS — ${params.jobTitle} chez ${params.company}`,
    params.interviewLink ? `Lien visio : ${params.interviewLink}` : '',
    params.notes || '',
  ]
    .filter(Boolean)
    .join('\\n');

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//EVOLYS//Interview Scheduler//FR',
    'BEGIN:VEVENT',
    `UID:evolys-${Date.now()}@evolys.app`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART:${startDt}`,
    `DTEND:${endDt}`,
    `SUMMARY:Entretien ${params.company} — ${params.jobTitle}`,
    `LOCATION:${location.replace(/\n/g, ' ')}`,
    `DESCRIPTION:${description.replace(/\n/g, '\\n')}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Entretien_${params.company.replace(/[^a-zA-Z0-9_-]+/g, '_')}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
