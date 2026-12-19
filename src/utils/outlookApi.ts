import { resolveApiUrl } from './api';

export interface OutlookOAuthStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
  displayName: string | null;
  redirectUri: string;
}

async function outlookFetch<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown } = {}
): Promise<T> {
  const res = await fetch(resolveApiUrl(path), {
    method: options.method || 'GET',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.error === 'string' && data.error
        ? data.error
        : `Erreur Outlook (${res.status}).`
    );
  }
  return data as T;
}

export function fetchOutlookStatus() {
  return outlookFetch<OutlookOAuthStatus>('/api/oauth/microsoft/status');
}

export function fetchOutlookAuthUrl() {
  return outlookFetch<{ url: string }>('/api/oauth/microsoft/url');
}

export function disconnectOutlookAccount() {
  return outlookFetch<{ ok: boolean }>('/api/oauth/microsoft/disconnect', {
    method: 'POST',
  });
}

export function createOutlookDraft(payload: {
  to?: string;
  subject: string;
  body: string;
}) {
  return outlookFetch<{ id: string; subject: string }>('/api/oauth/microsoft/draft', {
    method: 'POST',
    body: payload,
  });
}

export function sendOutlookEmail(payload: {
  to: string;
  subject: string;
  body: string;
  confirmed: true;
}) {
  return outlookFetch<{ sent: boolean; to: string }>('/api/oauth/microsoft/send', {
    method: 'POST',
    body: payload,
  });
}
