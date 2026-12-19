import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

export const MS_STATE_COOKIE_NAME = 'evolys_ms_state_nonce';
export const MS_SESSION_COOKIE_NAME = 'evolys_ms_session';

export const MICROSOFT_CALLBACK_PATH = '/auth/microsoft/callback';
export const MICROSOFT_SCOPES = [
  'openid',
  'profile',
  'email',
  'offline_access',
  'User.Read',
  'Mail.ReadWrite',
  'Mail.Send',
].join(' ');

export interface PendingOutlookState {
  nonceHash: string;
  codeVerifier: string;
  expiresAt: number;
}

export interface OutlookSessionEntry {
  accessToken: string;
  refreshToken?: string;
  expiresAtMs: number;
  sessionExpiresAt: number;
  email?: string;
  displayName?: string;
}

const globalStore = globalThis as typeof globalThis & {
  __evolysMsPendingStates?: Map<string, PendingOutlookState>;
  __evolysMsSessions?: Map<string, OutlookSessionEntry>;
};

const pendingStates = (globalStore.__evolysMsPendingStates ??= new Map());
const outlookSessions = (globalStore.__evolysMsSessions ??= new Map());

export function getAppUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env['APP_URL'] || 'http://localhost:3000').trim();
  if (!raw || raw.startsWith('MY_')) return 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedAppOrigin(env: NodeJS.ProcessEnv = process.env): string {
  try {
    return new URL(getAppUrl(env)).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export function isAllowedOAuthOrigin(
  originHeader: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (!originHeader) return false;
  return originHeader.trim() === getExpectedAppOrigin(env);
}

export function getMicrosoftRedirectUri(env: NodeJS.ProcessEnv = process.env): string {
  return `${getAppUrl(env)}${MICROSOFT_CALLBACK_PATH}`;
}

export function getMicrosoftOAuthConfig(env: NodeJS.ProcessEnv = process.env) {
  const clientId = (env['MICROSOFT_CLIENT_ID'] || '').trim();
  const clientSecret = (env['MICROSOFT_CLIENT_SECRET'] || '').trim();
  const tenantRaw = (env['MICROSOFT_TENANT_ID'] || 'common').trim();
  const tenantId = /^[A-Za-z0-9._-]{3,80}$/.test(tenantRaw) ? tenantRaw : 'common';
  const configured = Boolean(
    clientId &&
      clientSecret &&
      !clientId.startsWith('MY_') &&
      !clientSecret.startsWith('MY_')
  );
  return {
    clientId,
    clientSecret,
    tenantId,
    configured,
    authorizeUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/authorize`,
    tokenUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
    redirectUri: getMicrosoftRedirectUri(env),
  };
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(48).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function createMicrosoftOAuthState(): {
  state: string;
  nonce: string;
  codeChallenge: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const { codeVerifier, codeChallenge } = generatePkcePair();

  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });

  return { state, nonce, codeChallenge };
}

export function consumeMicrosoftOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): { valid: boolean; codeVerifier?: string } {
  if (!incomingState || !cookieNonce) return { valid: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false };
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return { valid: false };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (expectedBuf.length !== actualBuf.length) return { valid: false };
  if (!crypto.timingSafeEqual(expectedBuf, actualBuf)) return { valid: false };

  return { valid: true, codeVerifier: entry.codeVerifier };
}

export function saveOutlookSession(
  sessionId: string,
  entry: Omit<OutlookSessionEntry, 'sessionExpiresAt'>
): void {
  const now = Date.now();
  for (const [key, existing] of outlookSessions.entries()) {
    if (existing.sessionExpiresAt <= now) outlookSessions.delete(key);
  }
  while (outlookSessions.size >= MAX_SESSIONS) {
    const oldestKey = outlookSessions.keys().next().value;
    if (!oldestKey) break;
    outlookSessions.delete(oldestKey);
  }
  outlookSessions.set(sessionId, {
    ...entry,
    sessionExpiresAt: now + SESSION_TTL_MS,
  });
}

export function getOutlookSession(sessionId: string | undefined): OutlookSessionEntry | null {
  if (!sessionId) return null;
  const entry = outlookSessions.get(sessionId);
  if (!entry) return null;
  if (entry.sessionExpiresAt <= Date.now()) {
    outlookSessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteOutlookSession(sessionId: string | undefined): void {
  if (sessionId) outlookSessions.delete(sessionId);
}

export function parseCookieHeader(headerValue: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headerValue || typeof headerValue !== 'string') return out;
  const parts = headerValue.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function sanitizeEmailAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (/[\r\n\0]/.test(raw)) return null;
  const clean = raw.trim();
  if (!clean || clean.length > 200) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) ? clean : null;
}

export function sanitizeHeaderLine(raw: unknown, maxLen = 200): string {
  return String(raw || '')
    .replace(/[\r\n\0]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider: 'microsoft' }
    : {
        type: 'OAUTH_AUTH_ERROR',
        provider: 'microsoft',
        error: sanitizeHeaderLine(errorMessage || 'Authentication failed', 180),
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Connexion Outlook réussie. Cette fenêtre va se fermer automatiquement.'
    : 'Connexion Outlook annulée ou impossible. Vous pouvez fermer cette fenêtre.';

  return `<!doctype html>
<html lang="fr">
  <head><meta charset="utf-8" /><title>Outlook OAuth</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #111827;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
