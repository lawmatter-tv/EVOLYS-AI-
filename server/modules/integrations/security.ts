import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

export const ALLOWED_API_KEY_SCOPES = [
  'jobs:read',
  'applications:read',
  'ats:analytics_read',
] as const;

export type ApiKeyScope = (typeof ALLOWED_API_KEY_SCOPES)[number];

export const ALLOWED_WEBHOOK_EVENTS = [
  'job.published',
  'application.created',
  'application.stage_changed',
  'interview.scheduled',
] as const;

export type WebhookEventName = (typeof ALLOWED_WEBHOOK_EVENTS)[number];

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generatePartnerApiKey(): {
  plaintext: string;
  prefix: string;
  keyHash: string;
} {
  const random = crypto.randomBytes(24).toString('base64url');
  const plaintext = `ev_live_${random}`;
  return {
    plaintext,
    prefix: plaintext.slice(0, 14),
    keyHash: sha256Hex(plaintext),
  };
}

export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString('hex')}`;
}

export function signWebhookPayload(
  rawBody: string,
  secret: string,
  timestampSec: number
): string {
  const signed = `${timestampSec}.${rawBody}`;
  const digest = crypto.createHmac('sha256', secret).update(signed, 'utf8').digest('hex');
  return `t=${timestampSec},v1=${digest}`;
}

export function sanitizeApiKeyScopes(raw: unknown): ApiKeyScope[] {
  if (!Array.isArray(raw)) return ['jobs:read'];
  const allowed = new Set<string>(ALLOWED_API_KEY_SCOPES);
  const filtered = raw.filter(
    (item): item is ApiKeyScope => typeof item === 'string' && allowed.has(item)
  );
  return filtered.length > 0 ? Array.from(new Set(filtered)) : ['jobs:read'];
}

export function sanitizeWebhookEvents(raw: unknown): WebhookEventName[] {
  if (!Array.isArray(raw)) return ['application.created'];
  const allowed = new Set<string>(ALLOWED_WEBHOOK_EVENTS);
  const filtered = raw.filter(
    (item): item is WebhookEventName => typeof item === 'string' && allowed.has(item)
  );
  return filtered.length > 0 ? Array.from(new Set(filtered)) : ['application.created'];
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (version === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(normalized.slice(7));
    }
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA
    if (normalized.startsWith('fe80:')) return true; // link-local
    return false;
  }
  return true;
}

const BLOCKED_HOST_SUFFIXES = [
  'localhost',
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
  'metadata.google.internal',
];

export function validateWebhookUrl(raw: unknown): { ok: true; url: string; hostname: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'URL de webhook invalide.' };
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) {
    return { ok: false, error: 'URL de webhook invalide.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Format d’URL invalide.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Seules les URL HTTPS sécurisées sont acceptées pour les webhooks.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'L’URL du webhook ne doit pas contenir d’identifiants.' };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    return { ok: false, error: 'Nom d’hôte invalide.' };
  }
  for (const suffix of BLOCKED_HOST_SUFFIXES) {
    if (hostname === suffix || hostname.endsWith(suffix)) {
      return { ok: false, error: 'Cette adresse de destination n’est pas autorisée.' };
    }
  }
  const bareHost = hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
  if (net.isIP(bareHost) !== 0 && isPrivateOrReservedIp(bareHost)) {
    return { ok: false, error: 'Les adresses IP privées ou locales sont bloquées.' };
  }
  return { ok: true, url: parsed.toString(), hostname: bareHost };
}

export async function verifyPublicHostResolvesSafely(hostname: string): Promise<boolean> {
  if (net.isIP(hostname) !== 0) {
    return !isPrivateOrReservedIp(hostname);
  }
  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    if (!Array.isArray(records) || records.length === 0) return false;
    return records.every((rec) => !isPrivateOrReservedIp(rec.address));
  } catch {
    return false;
  }
}
