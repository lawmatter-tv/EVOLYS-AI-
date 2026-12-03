export async function requestBrowserNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }
  if (Notification.permission === 'granted') {
    return 'granted';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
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
