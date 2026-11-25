import express, { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import {
  analyzeCvLocally,
  companyCompatibilityLocally,
  compareOfferLocally,
  coverLetterLocally,
  extractExternalOfferWithUrlContext,
  extractLinkedInPublicProfile,
  extractTextFromUpload,
  formatStructuredCvTextServer,
  interviewPrepLocally,
  recreateCvLocally,
  runResilientJsonAi,
  scrapeExternalOfferHtml,
  searchJobsWithGoogleGrounding,
  searchWebJobsFallback,
} from './aiEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_DATA_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'evolys-data')
  : path.resolve(__dirname, '..', '.data');
const FALLBACK_TMP_DIR = path.join(os.tmpdir(), 'evolys-data');

const SESSION_SECRET =
  process.env.AUTH_SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TRIAL_DAYS = 3;
const SESSION_COOKIE_NAME = 'evolys_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

interface ServerUserRecord {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  identifierKey: string;
  passwordHash: string;
  salt: string;
  verified: boolean;
  otpCode?: string;
  otpExpiresAt?: number;
  otpAttempts?: number;
  locality: string;
  plan: 'trial' | 'standard' | 'premium';
  subscriptionStatus: 'trialing' | 'active' | 'expired' | 'canceled';
  trialStartedAt: string;
  trialEndsAt: string;
  stripeCustomerId?: string;
  fedapayTransactionId?: string;
  createdAt: string;
}

interface PendingCheckoutRecord {
  sessionId: string;
  plan: 'standard' | 'premium';
  paymentMethod: string;
  amountXof: number;
  fedapayTransactionId?: string;
  uid?: string;
  email?: string;
  createdAt: number;
}

interface StoreShape {
  users: Record<string, ServerUserRecord>;
  workspaces: Record<
    string,
    {
      cvs: unknown[];
      applications: unknown[];
    }
  >;
  pendingCheckouts: Record<string, PendingCheckoutRecord>;
}

let activeDataDir = DEFAULT_DATA_DIR;

function getStorePath(): string {
  return path.join(activeDataDir, 'evolys-store.json');
}

function readStore(): StoreShape {
  try {
    const storePath = getStorePath();
    if (!fs.existsSync(storePath)) {
      return { users: {}, workspaces: {}, pendingCheckouts: {} };
    }
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      users: parsed.users || {},
      workspaces: parsed.workspaces || {},
      pendingCheckouts: parsed.pendingCheckouts || {},
    };
  } catch {
    return { users: {}, workspaces: {}, pendingCheckouts: {} };
  }
}

function writeStore(store: StoreShape): void {
  const persistToDir = (dir: string) => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const target = path.join(dir, 'evolys-store.json');
    const tmpPath = `${target}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmpPath, target);
  };

  try {
    persistToDir(activeDataDir);
  } catch {
    activeDataDir = FALLBACK_TMP_DIR;
    persistToDir(activeDataDir);
  }
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function signAuthToken(user: ServerUserRecord): string {
  const exp = Date.now() + 30 * 24 * 60 * 60 * 1000;
  const payload = Buffer.from(
    JSON.stringify({
      uid: user.uid,
      exp,
      profile: sanitizeUserResponse(user),
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAuthToken(
  token: string
): { uid: string; profile?: ReturnType<typeof sanitizeUserResponse> } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
      profile?: ReturnType<typeof sanitizeUserResponse>;
    };
    if (!decoded.uid || !decoded.exp || Date.now() > decoded.exp) {
      return null;
    }
    return { uid: String(decoded.uid), profile: decoded.profile };
  } catch {
    return null;
  }
}

function sanitizeUserResponse(user: ServerUserRecord) {
  return {
    uid: user.uid,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    authMethod: 'email_otp' as const,
    locality: user.locality,
    plan: user.plan,
    subscriptionStatus: user.subscriptionStatus,
    trialStartedAt: user.trialStartedAt,
    trialEndsAt: user.trialEndsAt,
    stripeCustomerId: user.stripeCustomerId,
  };
}

interface AuthenticatedRequest extends Request {
  authUid?: string;
  authProfile?: ReturnType<typeof sanitizeUserResponse>;
}

function parseCookiesHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (proto === 'https') return true;
  if (req.secure) return true;
  const origin = String(req.headers.origin || '');
  return origin.startsWith('https://');
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const secure = isHttpsRequest(req);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    partitioned: secure,
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    partitioned: secure,
    path: '/',
  });
}

function isSameOriginMutation(req: Request): boolean {
  if (String(req.headers['x-requested-with'] || '').toLowerCase() === 'xmlhttprequest') {
    return true;
  }
  const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const origin = String(req.headers.origin || '').trim();
  if (origin && reqHost) {
    try {
      return new URL(origin).host.toLowerCase() === reqHost;
    } catch {
      return false;
    }
  }
  return false;
}

function requireBearerAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  let token = '';
  let usedCookieAuth = false;

  if (header.startsWith('Bearer ')) {
    token = header.slice(7).trim();
  } else {
    const cookies = parseCookiesHeader(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
      usedCookieAuth = true;
    }
  }

  if (!token) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }

  if (
    usedCookieAuth &&
    req.method !== 'GET' &&
    req.method !== 'HEAD' &&
    !isSameOriginMutation(req)
  ) {
    res.status(403).json({ error: 'Requête cross-origin non autorisée.' });
    return;
  }

  const decoded = verifyAuthToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'Session expirée ou invalide.' });
    return;
  }
  req.authUid = decoded.uid;
  req.authProfile = decoded.profile;
  next();
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (net.isIPv4(lower)) {
    const octets = lower.split('.').map(Number);
    if (octets[0] === 127 || octets[0] === 10 || octets[0] === 0) return true;
    if (octets[0] === 169 && octets[1] === 254) return true;
    if (octets[0] === 192 && octets[1] === 168) return true;
    if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return true;
  }
  if (net.isIPv6(lower)) {
    if (
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80')
    ) {
      return true;
    }
  }
  return false;
}

function validateSafeExternalUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Lien URL invalide. Veuillez coller une adresse commençant par https://');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Seuls les liens HTTP/HTTPS sont autorisés.');
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('Adresse réseau privée ou locale non autorisée.');
  }
  return parsed.toString();
}

function getLanguageDirective(language: 'fr' | 'en'): string {
  return language === 'en'
    ? 'Respond strictly in clear, professional English.'
    : 'Réponds strictement en français professionnel, naturel et précis.';
}

function handleApiError(res: Response, err: unknown) {
  console.error('[EVOLYS API Error]', err);
  const message =
    err instanceof Error ? err.message : 'Une erreur inattendue est survenue lors du traitement.';
  res.status(500).json({ error: message });
}

function getFedaPayConfig() {
  const secretKey = (process.env.FEDAPAY_SECRET_KEY || '').trim();
  const publicKey = (process.env.FEDAPAY_PUBLIC_KEY || '').trim();
  const webhookSecret = (process.env.FEDAPAY_WEBHOOK_SECRET || '').trim();
  const configured = Boolean(secretKey && !secretKey.startsWith('MY_'));
  const envRaw = (
    process.env.FEDAPAY_ENVIRONMENT ||
    (secretKey.startsWith('sk_live_') ? 'live' : 'sandbox')
  )
    .trim()
    .toLowerCase();
  const environment: 'sandbox' | 'live' = envRaw === 'live' ? 'live' : 'sandbox';
  const apiBaseUrl =
    environment === 'live'
      ? 'https://api.fedapay.com/v1'
      : 'https://sandbox-api.fedapay.com/v1';

  return {
    secretKey,
    publicKey,
    webhookSecret,
    configured,
    environment,
    apiBaseUrl,
  };
}

function extractFedaPayTxObject(payload: Record<string, unknown>): Record<string, unknown> {
  if (payload && typeof payload === 'object') {
    const v1Slash = payload['v1/transaction'];
    if (v1Slash && typeof v1Slash === 'object') {
      return v1Slash as Record<string, unknown>;
    }
    const v1 = (payload as { v1?: unknown }).v1;
    if (v1 && typeof v1 === 'object') {
      const inner = (v1 as { transaction?: unknown }).transaction;
      if (inner && typeof inner === 'object') return inner as Record<string, unknown>;
      return v1 as Record<string, unknown>;
    }
    const tx = (payload as { transaction?: unknown }).transaction;
    if (tx && typeof tx === 'object') return tx as Record<string, unknown>;
    const data = (payload as { data?: unknown }).data;
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      return data as Record<string, unknown>;
    }
  }
  return payload;
}

function verifyFedaPayWebhookSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string,
  webhookSecret: string
): boolean {
  if (!rawBody || !signatureHeader || !webhookSecret) return false;
  const trimmedHeader = signatureHeader.trim();
  const parts = Object.fromEntries(
    trimmedHeader
      .split(',')
      .map((pair) => pair.split('=').map((s) => s.trim()))
      .filter((kv) => kv.length === 2)
  );

  const candidateSig = parts.s || trimmedHeader;
  const signedPayload = parts.t ? `${parts.t}.${rawBody.toString('utf8')}` : rawBody.toString('utf8');
  const expectedHex = crypto
    .createHmac('sha256', webhookSecret)
    .update(signedPayload)
    .digest('hex');

  const a = Buffer.from(candidateSig, 'utf8');
  const b = Buffer.from(expectedHex, 'utf8');
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
    return true;
  }

  const fallbackHex = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');
  const c = Buffer.from(fallbackHex, 'utf8');
  return a.length === c.length && crypto.timingSafeEqual(a, c);
}

function getLinkedInConfig() {
  const clientId = (process.env.LINKEDIN_CLIENT_ID || '86lws4bsa5lxm7').trim();
  const clientSecret = (process.env.LINKEDIN_CLIENT_SECRET || '').trim();
  const configured = Boolean(
    clientId &&
      clientSecret &&
      !clientId.startsWith('MY_') &&
      !clientSecret.startsWith('MY_')
  );
  return { clientId, clientSecret, configured };
}

function getSupabaseServerConfig() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  return {
    url,
    anonKey,
    configured: Boolean(url && anonKey && url.startsWith('http')),
  };
}

function signSharePayload(shareData: Record<string, unknown>, ttlDays = 7): {
  token: string;
  expiresAt: string;
} {
  const clampedDays = Math.max(1, Math.min(30, Math.round(ttlDays)));
  const expMs = Date.now() + clampedDays * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(expMs).toISOString();
  const envelope = {
    v: 1,
    exp: expMs,
    expiresAt,
    data: shareData,
  };
  const compressed = zlib.deflateRawSync(Buffer.from(JSON.stringify(envelope), 'utf8')).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`share:${compressed}`)
    .digest('base64url');
  return {
    token: `v1.${compressed}.${sig}`,
    expiresAt,
  };
}

function verifyShareToken(token: string): {
  valid: boolean;
  expired?: boolean;
  expiresAt?: string;
  data?: Record<string, unknown>;
} {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    return { valid: false };
  }
  const [, compressed, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`share:${compressed}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false };
  }
  try {
    const raw = zlib.inflateRawSync(Buffer.from(compressed, 'base64url')).toString('utf8');
    const parsed = JSON.parse(raw) as {
      exp?: number;
      expiresAt?: string;
      data?: Record<string, unknown>;
    };
    if (!parsed.exp || Date.now() > parsed.exp) {
      return { valid: false, expired: true, expiresAt: parsed.expiresAt };
    }
    return {
      valid: true,
      expiresAt: parsed.expiresAt,
      data: parsed.data || {},
    };
  } catch {
    return { valid: false };
  }
}

function isAllowedClientOrigin(origin: string, reqHost?: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'http:') {
      return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    }
    if (parsed.protocol === 'https:') {
      const envHost = (() => {
        try {
          return process.env.APP_URL ? new URL(process.env.APP_URL).hostname : '';
        } catch {
          return '';
        }
      })();
      return (
        parsed.hostname.endsWith('.run.app') ||
        parsed.hostname.endsWith('.vercel.app') ||
        parsed.hostname === 'localhost' ||
        (Boolean(envHost) && parsed.hostname === envHost) ||
        (Boolean(reqHost) && parsed.host === reqHost)
      );
    }
    return false;
  } catch {
    return false;
  }
}

function resolveAppOrigin(req: Request, explicitOrigin?: string): string {
  const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (explicitOrigin && isAllowedClientOrigin(explicitOrigin, reqHost)) {
    return new URL(explicitOrigin).origin;
  }
  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl && envUrl.startsWith('http') && !envUrl.includes('MY_APP_URL')) {
    try {
      return new URL(envUrl).origin;
    } catch {
      // ignore invalid APP_URL
    }
  }
  const reqProto = String(req.headers['x-forwarded-proto'] || 'https')
    .split(',')[0]
    .trim();
  if (reqHost) {
    const proto = reqHost.startsWith('localhost') || reqHost.startsWith('127.0.0.1') ? 'http' : reqProto;
    return `${proto}://${reqHost}`;
  }
  return `http://localhost:${process.env.PORT || 3000}`;
}

function signLinkedInState(payloadObj: {
  origin: string;
  redirectUri: string;
  nonce: string;
  mode?: 'popup' | 'redirect';
}): string {
  const exp = Date.now() + 10 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ ...payloadObj, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyLinkedInState(stateToken: string): {
  origin: string;
  redirectUri: string;
  nonce: string;
  mode?: 'popup' | 'redirect';
} | null {
  const parts = stateToken.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      origin?: string;
      redirectUri?: string;
      nonce?: string;
      mode?: 'popup' | 'redirect';
      exp?: number;
    };
    if (!parsed.origin || !parsed.redirectUri || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return {
      origin: parsed.origin,
      redirectUri: parsed.redirectUri,
      nonce: String(parsed.nonce || ''),
      mode: parsed.mode === 'redirect' ? 'redirect' : 'popup',
    };
  } catch {
    return null;
  }
}

function signLinkedInProfileToken(profile: Record<string, unknown>): string {
  const exp = Date.now() + 5 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ profile, exp })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`li-prof:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyLinkedInProfileToken(token: string): Record<string, unknown> | null {
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`li-prof:${payload}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      profile?: Record<string, unknown>;
      exp?: number;
    };
    if (!parsed.profile || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed.profile;
  } catch {
    return null;
  }
}

function renderOAuthPopupHtml(
  messagePayload: Record<string, unknown>,
  targetOrigin: string,
  title: string,
  subtitle: string,
  fallbackRedirectUrl?: string
): string {
  const safeJson = JSON.stringify(messagePayload).replace(/</g, '\\u003c');
  const safeOrigin = JSON.stringify(targetOrigin || '*').replace(/</g, '\\u003c');
  const safeFallbackUrl = JSON.stringify(fallbackRedirectUrl || '').replace(/</g, '\\u003c');
  const safeTitle = title.replace(/[<>&]/g, '');
  const safeSubtitle = subtitle.replace(/[<>&]/g, '');
  return `<!DOCTYPE html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${safeTitle}</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background: #0B120E; color: #F2F5F3; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      .card { max-width: 380px; background: #141C18; border: 1px solid rgba(255,255,255,0.12); border-radius: 16px; padding: 24px; }
      h1 { font-size: 16px; margin: 0 0 8px; }
      p { font-size: 13px; color: #A6B2AA; margin: 0 0 16px; line-height: 1.5; }
      button { background: #147A4B; color: #fff; border: 0; border-radius: 10px; padding: 10px 16px; font-weight: 600; cursor: pointer; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${safeTitle}</h1>
      <p>${safeSubtitle}</p>
      <button type="button" onclick="window.close()">Fermer cette fenêtre</button>
    </div>
    <script>
      (function() {
        var payload = ${safeJson};
        var targetOrigin = ${safeOrigin};
        var fallbackUrl = ${safeFallbackUrl};
        var sentToOpener = false;
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(payload, targetOrigin);
            window.opener.postMessage(payload, '*');
            sentToOpener = true;
          }
        } catch (e) {}
        if (sentToOpener) {
          setTimeout(function() { window.close(); }, 350);
        } else if (fallbackUrl) {
          window.location.replace(fallbackUrl);
        }
      })();
    </script>
  </body>
</html>`;
}

export function createApiApp() {
  const app = express();
  app.use(
    express.json({
      limit: '20mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'evolys-cv-studio',
      trialDays: TRIAL_DAYS,
      runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-server',
    });
  });

  // --- AUTH & OTP ENDPOINTS ---
  app.post('/api/auth/register', (req: Request, res: Response) => {
    try {
      const {
        firstName = '',
        lastName = '',
        identifier = '',
        password = '',
        locality = "Côte d'Ivoire",
      } = req.body || {};

      const cleanFirst = String(firstName).trim();
      const cleanLast = String(lastName).trim();
      const cleanId = String(identifier).trim();
      const cleanPassword = String(password);

      if (!cleanFirst || !cleanLast || !cleanId || cleanPassword.length < 6) {
        res.status(400).json({
          error:
            'Veuillez renseigner prénom, nom, e-mail ou téléphone et un mot de passe (6 caractères min.).',
        });
        return;
      }

      const isEmail = cleanId.includes('@');
      const identifierKey = cleanId.toLowerCase();
      const store = readStore();

      const existingUser = Object.values(store.users).find(
        (u) => u.identifierKey === identifierKey
      );
      if (existingUser && existingUser.verified) {
        res.status(409).json({
          error: 'Un compte vérifié existe déjà avec cet identifiant. Veuillez vous connecter.',
        });
        return;
      }

      const uid = existingUser?.uid || `usr_${crypto.randomBytes(10).toString('hex')}`;
      const salt = crypto.randomBytes(16).toString('hex');
      const passwordHash = hashPassword(cleanPassword, salt);
      const now = new Date();
      const trialEnds = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);

      const newUser: ServerUserRecord = {
        uid,
        firstName: cleanFirst.slice(0, 100),
        lastName: cleanLast.slice(0, 100),
        email: isEmail ? cleanId.slice(0, 200) : '',
        phone: isEmail ? '' : cleanId.slice(0, 40),
        identifierKey,
        passwordHash,
        salt,
        verified: true,
        locality: String(locality || "Côte d'Ivoire").slice(0, 120),
        plan: 'trial',
        subscriptionStatus: 'trialing',
        trialStartedAt: now.toISOString(),
        trialEndsAt: trialEnds.toISOString(),
        createdAt: now.toISOString(),
      };
      store.users[uid] = newUser;
      if (!store.workspaces[uid]) {
        store.workspaces[uid] = { cvs: [], applications: [] };
      }
      writeStore(store);

      const token = signAuthToken(newUser);
      setSessionCookie(req, res, token);
      res.json({
        verified: true,
        token,
        user: sanitizeUserResponse(newUser),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/verify-otp', (req: Request, res: Response) => {
    try {
      const { pendingUid } = req.body || {};
      const store = readStore();
      const user = store.users[String(pendingUid || '')];
      if (!user) {
        res.status(404).json({ error: 'Demande de vérification introuvable.' });
        return;
      }
      user.verified = true;
      delete user.otpCode;
      delete user.otpExpiresAt;
      delete user.otpAttempts;
      if (!store.workspaces[user.uid]) {
        store.workspaces[user.uid] = { cvs: [], applications: [] };
      }
      writeStore(store);

      const token = signAuthToken(user);
      setSessionCookie(req, res, token);
      res.json({
        token,
        user: sanitizeUserResponse(user),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/resend-otp', (req: Request, res: Response) => {
    try {
      const { pendingUid } = req.body || {};
      const store = readStore();
      const user = store.users[String(pendingUid || '')];
      if (!user) {
        res.status(404).json({ error: 'Compte introuvable.' });
        return;
      }
      user.verified = true;
      writeStore(store);
      res.json({
        ok: true,
        verified: true,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    try {
      const { identifier = '', password = '' } = req.body || {};
      const key = String(identifier).trim().toLowerCase();
      const store = readStore();
      const user = Object.values(store.users).find((u) => u.identifierKey === key);

      if (!user || !verifyPassword(String(password), user.salt, user.passwordHash)) {
        res.status(401).json({ error: 'Identifiant ou mot de passe incorrect.' });
        return;
      }

      if (!user.verified) {
        user.verified = true;
        delete user.otpCode;
        delete user.otpExpiresAt;
        writeStore(store);
      }

      const token = signAuthToken(user);
      setSessionCookie(req, res, token);
      res.json({
        token,
        user: sanitizeUserResponse(user),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/providers-status', (_req: Request, res: Response) => {
    const sb = getSupabaseServerConfig();
    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    res.json({
      instantBackend: true,
      supabaseConfigured: sb.configured,
      emailOtpConfigured: Boolean(resendKey && !resendKey.startsWith('MY_')),
    });
  });

  app.post('/api/auth/supabase-bridge', async (req: Request, res: Response) => {
    try {
      const sb = getSupabaseServerConfig();
      if (!sb.configured) {
        res.status(503).json({ error: 'Supabase Auth non configuré sur le serveur.' });
        return;
      }
      const { accessToken = '', locality = "Côte d'Ivoire" } = req.body || {};
      if (!accessToken || typeof accessToken !== 'string') {
        res.status(400).json({ error: 'Jeton Supabase manquant.' });
        return;
      }

      const sbResp = await fetch(`${sb.url.replace(/\/+$/, '')}/auth/v1/user`, {
        method: 'GET',
        headers: {
          apikey: sb.anonKey,
          Authorization: `Bearer ${accessToken}`,
        },
      });
      const sbUser = (await sbResp.json().catch(() => ({}))) as {
        id?: string;
        email?: string;
        phone?: string;
        app_metadata?: { provider?: string };
        user_metadata?: { full_name?: string; name?: string; given_name?: string; family_name?: string };
      };
      if (!sbResp.ok || !sbUser.id) {
        res.status(401).json({ error: 'Session Supabase invalide ou expirée.' });
        return;
      }

      const fullName = String(
        sbUser.user_metadata?.full_name ||
          sbUser.user_metadata?.name ||
          `${sbUser.user_metadata?.given_name || ''} ${sbUser.user_metadata?.family_name || ''}`.trim() ||
          (sbUser.email ? sbUser.email.split('@')[0] : 'Membre EVOLYS')
      ).trim();
      const parts = fullName.split(/\s+/).filter(Boolean);
      const firstName = parts[0] || 'Membre';
      const lastName = parts.slice(1).join(' ') || 'EVOLYS';

      const store = readStore();
      const uid = `sb_${sbUser.id}`;
      const existing = store.users[uid];
      const now = new Date();
      const trialEnds = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);

      const userRecord: ServerUserRecord = existing || {
        uid,
        firstName: firstName.slice(0, 100),
        lastName: lastName.slice(0, 100),
        email: String(sbUser.email || '').slice(0, 200),
        phone: String(sbUser.phone || '').slice(0, 40),
        identifierKey: String(sbUser.email || sbUser.phone || uid).toLowerCase(),
        passwordHash: crypto.randomBytes(32).toString('hex'),
        salt: crypto.randomBytes(16).toString('hex'),
        verified: true,
        locality: String(locality || "Côte d'Ivoire").slice(0, 120),
        plan: 'trial',
        subscriptionStatus: 'trialing',
        trialStartedAt: now.toISOString(),
        trialEndsAt: trialEnds.toISOString(),
        createdAt: now.toISOString(),
      };
      store.users[uid] = userRecord;
      if (!store.workspaces[uid]) {
        store.workspaces[uid] = { cvs: [], applications: [] };
      }
      writeStore(store);

      const providerRaw = String(sbUser.app_metadata?.provider || 'email');
      const resolvedMethod =
        providerRaw === 'google' ? 'google' : providerRaw === 'apple' ? 'apple' : 'email_otp';
      const userPayload = {
        ...sanitizeUserResponse(userRecord),
        authMethod: resolvedMethod,
      };
      const token = signAuthToken(userRecord);
      setSessionCookie(req, res, token);
      res.json({ token, user: userPayload });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/email-otp/send', async (req: Request, res: Response) => {
    try {
      const resendKey = (process.env.RESEND_API_KEY || '').trim();
      const fromEmail = (process.env.RESEND_FROM_EMAIL || 'EVOLYS CV <onboarding@resend.dev>').trim();
      const { email = '', firstName = 'Candidat' } = req.body || {};
      const cleanEmail = String(email).trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        res.status(400).json({ error: 'Veuillez saisir une adresse e-mail valide.' });
        return;
      }
      if (!resendKey || resendKey.startsWith('MY_')) {
        res.status(503).json({
          configured: false,
          error:
            'L’envoi d’e-mail OTP nécessite RESEND_API_KEY ou Supabase Auth (utilisez la connexion en 1 clic ci-dessus).',
        });
        return;
      }

      const otpCode = String(crypto.randomInt(100000, 999999));
      const salt = crypto.randomBytes(12).toString('hex');
      const exp = Date.now() + 10 * 60 * 1000;
      const codeHash = crypto
        .createHmac('sha256', SESSION_SECRET)
        .update(`otp:${cleanEmail}:${salt}:${otpCode}`)
        .digest('hex');

      const challengePayload = Buffer.from(
        JSON.stringify({ email: cleanEmail, salt, codeHash, exp })
      ).toString('base64url');
      const challengeSig = crypto
        .createHmac('sha256', SESSION_SECRET)
        .update(`otp-token:${challengePayload}`)
        .digest('base64url');

      const mailResp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [cleanEmail],
          subject: 'Votre code de connexion EVOLYS CV Studio',
          html: `<div style="font-family:sans-serif;padding:24px;max-width:480px;margin:auto;">
            <h2 style="color:#0a4d30;">EVOLYS CV Studio</h2>
            <p>Bonjour ${String(firstName).replace(/[<>&]/g, '')},</p>
            <p>Voici votre code OTP à 6 chiffres (valable 10 minutes) :</p>
            <p style="font-size:28px;font-weight:bold;letter-spacing:6px;color:#0a4d30;">${otpCode}</p>
          </div>`,
        }),
      });
      if (!mailResp.ok) {
        const errBody = await mailResp.text().catch(() => '');
        throw new Error(`Échec envoi OTP Resend (${mailResp.status}): ${errBody.slice(0, 140)}`);
      }

      res.json({
        ok: true,
        otpToken: `${challengePayload}.${challengeSig}`,
        maskedEmail: cleanEmail.replace(/(.{2}).*(@.*)/, '$1***$2'),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/email-otp/verify', (req: Request, res: Response) => {
    try {
      const { otpToken = '', otpCode = '', firstName = '', lastName = '', locality = "Côte d'Ivoire" } =
        req.body || {};
      const parts = String(otpToken).split('.');
      if (parts.length !== 2) {
        res.status(400).json({ error: 'Jeton OTP invalide.' });
        return;
      }
      const [challengePayload, challengeSig] = parts;
      const expectedSig = crypto
        .createHmac('sha256', SESSION_SECRET)
        .update(`otp-token:${challengePayload}`)
        .digest('base64url');
      if (
        Buffer.from(challengeSig).length !== Buffer.from(expectedSig).length ||
        !crypto.timingSafeEqual(Buffer.from(challengeSig), Buffer.from(expectedSig))
      ) {
        res.status(400).json({ error: 'Jeton OTP corrompu.' });
        return;
      }
      const parsed = JSON.parse(Buffer.from(challengePayload, 'base64url').toString('utf8')) as {
        email: string;
        salt: string;
        codeHash: string;
        exp: number;
      };
      if (Date.now() > parsed.exp) {
        res.status(410).json({ error: 'Code OTP expiré. Veuillez en demander un nouveau.' });
        return;
      }
      const suppliedHash = crypto
        .createHmac('sha256', SESSION_SECRET)
        .update(`otp:${parsed.email}:${parsed.salt}:${String(otpCode).trim()}`)
        .digest('hex');
      if (
        Buffer.from(suppliedHash).length !== Buffer.from(parsed.codeHash).length ||
        !crypto.timingSafeEqual(Buffer.from(suppliedHash), Buffer.from(parsed.codeHash))
      ) {
        res.status(401).json({ error: 'Code OTP incorrect.' });
        return;
      }

      const store = readStore();
      let user = Object.values(store.users).find((u) => u.identifierKey === parsed.email);
      const now = new Date();
      if (!user) {
        const uid = `usr_${crypto.randomBytes(10).toString('hex')}`;
        const salt = crypto.randomBytes(16).toString('hex');
        user = {
          uid,
          firstName: String(firstName || parsed.email.split('@')[0] || 'Candidat').slice(0, 100),
          lastName: String(lastName || 'EVOLYS').slice(0, 100),
          email: parsed.email,
          phone: '',
          identifierKey: parsed.email,
          passwordHash: crypto.randomBytes(32).toString('hex'),
          salt,
          verified: true,
          locality: String(locality || "Côte d'Ivoire").slice(0, 120),
          plan: 'trial',
          subscriptionStatus: 'trialing',
          trialStartedAt: now.toISOString(),
          trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString(),
          createdAt: now.toISOString(),
        };
        store.users[uid] = user;
        store.workspaces[uid] = { cvs: [], applications: [] };
        writeStore(store);
      }

      const token = signAuthToken(user);
      setSessionCookie(req, res, token);
      res.json({ token, user: sanitizeUserResponse(user) });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/auth/me', requireBearerAuth, (req: AuthenticatedRequest, res: Response) => {
    const store = readStore();
    const user = store.users[req.authUid!];
    if (user) {
      res.json({ user: sanitizeUserResponse(user) });
      return;
    }
    if (req.authProfile) {
      res.json({ user: req.authProfile });
      return;
    }
    res.status(404).json({ error: 'Utilisateur introuvable.' });
  });

  app.get('/api/workspace/data', requireBearerAuth, (req: AuthenticatedRequest, res: Response) => {
    const store = readStore();
    const ws = store.workspaces[req.authUid!] || { cvs: [], applications: [] };
    res.json(ws);
  });

  app.post('/api/workspace/sync', requireBearerAuth, (req: AuthenticatedRequest, res: Response) => {
    const { cvs, applications, locality } = req.body || {};
    const store = readStore();
    const existingWs = store.workspaces[req.authUid!] || { cvs: [], applications: [] };
    store.workspaces[req.authUid!] = {
      cvs: Array.isArray(cvs) ? cvs.slice(0, 20) : existingWs.cvs,
      applications: Array.isArray(applications) ? applications.slice(0, 100) : existingWs.applications,
    };
    if (locality && store.users[req.authUid!]) {
      store.users[req.authUid!].locality = String(locality).slice(0, 120);
    }
    writeStore(store);
    res.json({ ok: true });
  });

  // --- BILLING & SUBSCRIPTIONS VIA FEDAPAY (Single $0.99 / 600 FCFA plan after 3-day Trial) ---
  app.get('/api/billing/provider-status', (_req: Request, res: Response) => {
    const fp = getFedaPayConfig();
    res.json({
      provider: 'fedapay',
      configured: fp.configured,
      publicKeyConfigured: Boolean(fp.publicKey && !fp.publicKey.startsWith('MY_')),
      environment: fp.environment,
      apiBaseUrl: fp.apiBaseUrl,
      trialDays: TRIAL_DAYS,
      plans: {
        standard: { usd: '0.99', xof: 600 },
      },
      endpoints: {
        createCheckout: '/api/billing/create-checkout-session',
        confirmSession: '/api/billing/confirm-session',
        webhook: '/api/billing/fedapay-webhook',
      },
    });
  });

  app.post('/api/billing/create-checkout-session', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        plan: _requestedPlan = 'standard',
        paymentMethod = 'fedapay_hosted',
        email = '',
        phone = '',
        firstName = '',
        lastName = '',
        uid = '',
        successUrl,
      } = req.body || {};

      // Single unified $0.99 / 600 FCFA subscription plan
      const plan: 'standard' = 'standard';
      const amountCents = 99;
      const amountXof = 600;
      const amountUsd = (amountCents / 100).toFixed(2);
      const planTitle = 'EVOLYS — Forfait Unique Illimité (0,99 $/mois · 600 FCFA)';

      const fp = getFedaPayConfig();
      const sessionId = `fp_chk_${crypto.randomBytes(12).toString('hex')}`;
      const cleanMethod =
        paymentMethod === 'card' || paymentMethod === 'mobile_money'
          ? paymentMethod
          : 'fedapay_hosted';

      const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim();
      const reqProto = String(req.headers['x-forwarded-proto'] || 'https')
        .split(',')[0]
        .trim();
      const defaultOrigin =
        process.env.APP_URL && process.env.APP_URL.startsWith('http')
          ? process.env.APP_URL
          : reqHost
            ? `${reqProto}://${reqHost}`
            : `http://localhost:${process.env.PORT || 3000}`;

      let callbackOrigin = defaultOrigin;
      if (typeof successUrl === 'string' && successUrl.startsWith('http')) {
        try {
          callbackOrigin = new URL(successUrl).origin;
        } catch {
          // Keep safe server origin
        }
      }

      const store = readStore();
      const existingUser = uid ? store.users[String(uid)] : undefined;
      const resolvedFirst = String(firstName || existingUser?.firstName || 'Candidat')
        .trim()
        .slice(0, 60);
      const resolvedLast = String(lastName || existingUser?.lastName || 'EVOLYS')
        .trim()
        .slice(0, 60);
      const resolvedEmail = String(email || existingUser?.email || '')
        .trim()
        .slice(0, 160);
      const normalizedPhone = String(phone || existingUser?.phone || '')
        .replace(/[^\d+]/g, '')
        .slice(0, 24);

      if (fp.configured) {
        const customerPayload: Record<string, unknown> = {
          firstname: resolvedFirst || 'Candidat',
          lastname: resolvedLast || 'EVOLYS',
          email: resolvedEmail.includes('@') ? resolvedEmail : 'client@evolys-cv.com',
        };
        if (normalizedPhone.length >= 8) {
          customerPayload.phone_number = {
            number: normalizedPhone,
            country: 'ci',
          };
        }

        const createTxResp = await fetch(`${fp.apiBaseUrl}/transactions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${fp.secretKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            description: planTitle,
            amount: amountXof,
            currency: { iso: 'XOF' },
            callback_url: `${callbackOrigin}/?fedapay_session=${encodeURIComponent(sessionId)}&plan=${plan}`,
            custom_metadata: {
              sessionId,
              uid: String(uid || ''),
              plan,
              paymentMethod: cleanMethod,
            },
            customer: customerPayload,
          }),
        });

        const txJson = (await createTxResp.json().catch(() => ({}))) as Record<string, unknown>;
        if (!createTxResp.ok) {
          const fpMsg =
            (txJson.message as string) ||
            'Impossible de créer la transaction FedaPay. Vérifiez vos clés API.';
          throw new Error(fpMsg);
        }

        const txObj = extractFedaPayTxObject(txJson);
        const txId = txObj.id ? String(txObj.id) : '';
        if (!txId) {
          throw new Error('Réponse FedaPay incomplète : identifiant de transaction absent.');
        }

        const tokenResp = await fetch(
          `${fp.apiBaseUrl}/transactions/${encodeURIComponent(txId)}/token`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${fp.secretKey}`,
              'Content-Type': 'application/json',
            },
          }
        );

        const tokenJson = (await tokenResp.json().catch(() => ({}))) as Record<string, unknown>;
        const nestedV1Token =
          (tokenJson['v1/token'] as Record<string, unknown> | undefined) ||
          (tokenJson.v1 as Record<string, unknown> | undefined) ||
          (typeof tokenJson.token === 'object'
            ? (tokenJson.token as Record<string, unknown>)
            : undefined);
        const resolvedCheckoutUrl =
          (typeof tokenJson.url === 'string' && tokenJson.url) ||
          (typeof nestedV1Token?.url === 'string' && nestedV1Token.url) ||
          (typeof txObj.payment_url === 'string' && txObj.payment_url) ||
          '';

        if (!tokenResp.ok || !resolvedCheckoutUrl) {
          throw new Error(
            (tokenJson.message as string) ||
              'Impossible de générer le lien de paiement FedaPay.'
          );
        }

        store.pendingCheckouts[sessionId] = {
          sessionId,
          plan,
          paymentMethod: cleanMethod,
          amountXof,
          fedapayTransactionId: txId,
          uid: uid ? String(uid) : undefined,
          email: resolvedEmail || undefined,
          createdAt: Date.now(),
        };
        writeStore(store);

        res.json({
          mode: fp.environment === 'live' ? 'fedapay_live' : 'fedapay_sandbox',
          provider: 'fedapay',
          sessionId,
          transactionId: txId,
          checkoutUrl: resolvedCheckoutUrl,
          plan,
          paymentMethod: cleanMethod,
          amountUsd,
          amountXof,
        });
        return;
      }

      store.pendingCheckouts[sessionId] = {
        sessionId,
        plan,
        paymentMethod: cleanMethod,
        amountXof,
        uid: uid ? String(uid) : undefined,
        email: resolvedEmail || undefined,
        createdAt: Date.now(),
      };
      writeStore(store);

      res.json({
        mode: 'sandbox',
        provider: 'fedapay',
        sessionId,
        plan,
        paymentMethod: cleanMethod,
        amountUsd,
        amountXof,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/billing/confirm-session', async (req: Request, res: Response) => {
    try {
      const { sessionId = '', transactionId = '', uid = '' } = req.body || {};
      const cleanSessionId = String(sessionId).trim();
      const cleanTxIdInput = String(transactionId).trim();

      if (!cleanSessionId && !cleanTxIdInput) {
        res.status(400).json({ error: 'Identifiant de session ou de transaction FedaPay manquant.' });
        return;
      }

      if (cleanTxIdInput && !/^[a-zA-Z0-9_-]{1,64}$/.test(cleanTxIdInput)) {
        res.status(400).json({ error: 'Identifiant de transaction FedaPay invalide.' });
        return;
      }

      const fp = getFedaPayConfig();
      const store = readStore();
      const pending =
        (cleanSessionId ? store.pendingCheckouts[cleanSessionId] : undefined) ||
        (cleanTxIdInput
          ? Object.values(store.pendingCheckouts).find(
              (item) => item.fedapayTransactionId === cleanTxIdInput
            )
          : undefined);

      const resolvedTxId = pending?.fedapayTransactionId || cleanTxIdInput;
      let verifiedPlan: 'standard' = 'standard';

      if (fp.configured && resolvedTxId) {
        const txCheck = await fetch(
          `${fp.apiBaseUrl}/transactions/${encodeURIComponent(resolvedTxId)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${fp.secretKey}`,
              'Content-Type': 'application/json',
            },
          }
        );

        const txJson = (await txCheck.json().catch(() => ({}))) as Record<string, unknown>;
        if (!txCheck.ok) {
          res.status(502).json({
            error: 'Impossible de vérifier le statut de la transaction auprès de FedaPay.',
          });
          return;
        }

        const txObj = extractFedaPayTxObject(txJson);
        const status = String(txObj.status || '').toLowerCase();
        if (status !== 'approved' && status !== 'transferred') {
          res.status(402).json({
            error: `Paiement FedaPay non finalisé (statut : ${status || 'en attente'}).`,
          });
          return;
        }
        verifiedPlan = 'standard';
      } else if (!pending) {
        res.status(404).json({ error: 'Session de paiement FedaPay introuvable ou expirée.' });
        return;
      }

      const finalPlan: 'standard' = verifiedPlan;
      if (pending) {
        delete store.pendingCheckouts[pending.sessionId];
      }

      const targetUid = String(uid || pending?.uid || '').trim();
      if (targetUid && store.users[targetUid]) {
        store.users[targetUid].plan = finalPlan;
        store.users[targetUid].subscriptionStatus = 'active';
        if (resolvedTxId) {
          store.users[targetUid].fedapayTransactionId = resolvedTxId;
          store.users[targetUid].stripeCustomerId = `fedapay_tx_${resolvedTxId}`.slice(0, 120);
        }
      }
      writeStore(store);

      res.json({
        ok: true,
        plan: finalPlan,
        subscriptionStatus: 'active',
        transactionId: resolvedTxId || undefined,
        stripeCustomerId: resolvedTxId ? `fedapay_tx_${resolvedTxId}`.slice(0, 120) : undefined,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/billing/fedapay-webhook', async (req: Request, res: Response) => {
    try {
      const fp = getFedaPayConfig();
      if (!fp.configured && !fp.webhookSecret) {
        res.status(503).json({ error: 'FedaPay webhook non configuré sur ce serveur.' });
        return;
      }

      if (fp.webhookSecret) {
        const sigHeader = String(req.headers['x-fedapay-signature'] || '');
        const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
        if (!verifyFedaPayWebhookSignature(rawBody, sigHeader, fp.webhookSecret)) {
          res.status(401).json({ error: 'Signature webhook FedaPay invalide.' });
          return;
        }
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const entity = (body.entity || body.object || body.data || {}) as Record<string, unknown>;
      const txId = entity.id ? String(entity.id) : '';
      if (!txId || !/^[a-zA-Z0-9_-]{1,64}$/.test(txId)) {
        res.status(400).json({ error: 'Identifiant de transaction webhook invalide.' });
        return;
      }

      let verifiedStatus = String(entity.status || '').toLowerCase();
      let meta = (entity.custom_metadata || {}) as Record<string, unknown>;

      if (fp.configured) {
        const verifyResp = await fetch(
          `${fp.apiBaseUrl}/transactions/${encodeURIComponent(txId)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${fp.secretKey}`,
              'Content-Type': 'application/json',
            },
          }
        );
        if (!verifyResp.ok) {
          res.status(502).json({ error: 'Échec vérification FedaPay API.' });
          return;
        }
        const verifiedJson = (await verifyResp.json().catch(() => ({}))) as Record<
          string,
          unknown
        >;
        const txObj = extractFedaPayTxObject(verifiedJson);
        verifiedStatus = String(txObj.status || '').toLowerCase();
        meta = (txObj.custom_metadata || meta || {}) as Record<string, unknown>;
      }

      if (verifiedStatus === 'approved' || verifiedStatus === 'transferred') {
        const store = readStore();
        const matchingPending = Object.values(store.pendingCheckouts).find(
          (item) => item.fedapayTransactionId === txId
        );
        const targetUid = String(meta.uid || matchingPending?.uid || '').trim();
        const plan: 'standard' = 'standard';

        if (targetUid && store.users[targetUid]) {
          store.users[targetUid].plan = plan;
          store.users[targetUid].subscriptionStatus = 'active';
          store.users[targetUid].fedapayTransactionId = txId;
          store.users[targetUid].stripeCustomerId = `fedapay_tx_${txId}`.slice(0, 120);
        }
        if (matchingPending) {
          delete store.pendingCheckouts[matchingPending.sessionId];
        }
        writeStore(store);
      }

      res.json({ received: true });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 1. Analyze CV (Open-Source LLM Chain + Zero-Quota Deterministic NLP Fallback) ---
  app.post('/api/cv/analyze', async (req: Request, res: Response) => {
    try {
      const {
        fileName = 'CV_importe.pdf',
        mimeType,
        fileBase64,
        rawText,
        targetRole = '',
        language = 'fr',
      } = req.body || {};

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const extracted = await extractTextFromUpload(fileName, mimeType, fileBase64, rawText);
      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es un auditeur ATS expert et conseiller en employabilité chez EVOLYS.
${langRule}
RÈGLE D'OR ABSOLUE : N'INVENTE JAMAIS aucune information, chiffre, diplôme, entreprise, date ou compétence qui ne figure pas dans le CV fourni.
Retourne EXCLUSIVEMENT un objet JSON valide respectant exactement ces clés :
{
  "extractedText": string,
  "formatScore": integer (somme exacte des 10 pointsEarned),
  "contentScore": integer (0-100),
  "formatVerdict": string,
  "contentVerdict": string,
  "summaryBanner": string,
  "potentialGainPoints": integer (100 - formatScore),
  "radarMetrics": {
    "atsCompatibility": integer,
    "skillRelevance": integer,
    "experienceImpact": integer,
    "quantifiedResults": integer,
    "sectionStructure": integer,
    "readability": integer
  },
  "atsChecks": [
    { "id": "readable_text|email|phone|experience_section|education_section|skills_section|clear_headings|reasonable_length|no_image_text|chronology", "label": string, "pointsEarned": integer, "maxPoints": integer (20,10,6,14,10,12,8,8,6,6), "status": "passed|warning|failed", "finding": string, "explanation": string, "howToFix": string }
  ],
  "contentPassedChecks": [{ "title": string, "detail": string }],
  "contentIssues": [{ "id": string, "title": string, "summary": string, "whyItMatters": string, "fromYourCv": string, "howToImprove": string, "severity": "high|medium" }],
  "quickWins": [{ "id": string, "title": string, "pointsGain": integer, "description": string, "targetSection": string }],
  "lineByLineFeedback": [{ "id": string, "section": string, "originalLine": string, "issue": string, "improvedLine": string, "rationale": string }],
  "structuredCv": {
    "fullName": string, "headline": string, "email": string, "phone": string, "location": string, "links": string[], "summary": string,
    "experiences": [{ "role": string, "company": string, "period": string, "location": string, "bullets": string[] }],
    "education": [{ "degree": string, "school": string, "period": string, "details": string }],
    "skills": string[], "languages": string[], "certifications": string[]
  }
}`;

      const userPrompt = `${targetRole ? `Poste ciblé : "${targetRole}".\n` : ''}${
        extracted.text
          ? `Contenu texte du CV :\n"""\n${extracted.text.slice(0, 14000)}\n"""`
          : 'Analyse le document CV joint ci-dessus.'
      }`;

      const aiResp = await runResilientJsonAi({
        systemPrompt,
        userPrompt,
        inlinePart: extracted.inlinePart,
      });

      if (extracted.isImageOnly && (!aiResp?.data || !aiResp.data.structuredCv)) {
        res.status(422).json({
          error:
            lang === 'en'
              ? 'This file appears to be a scanned image or image-only PDF with no selectable text. Please export as a text-based PDF/DOCX or paste your CV text.'
              : 'Ce fichier semble être une image ou un PDF scanné sans texte sélectionnable. Exportez votre CV au format PDF texte / DOCX ou utilisez l’onglet « Coller le texte ».',
        });
        return;
      }

      const localBaseline = analyzeCvLocally(extracted.text || '', targetRole, lang);
      const aiData = aiResp?.data && aiResp.data.structuredCv ? aiResp.data : null;

      const parsed = aiData
        ? {
            ...localBaseline,
            ...aiData,
            extractedText:
              String(aiData.extractedText || '').trim() ||
              extracted.text ||
              formatStructuredCvTextServer(aiData.structuredCv),
            atsChecks:
              Array.isArray(aiData.atsChecks) && aiData.atsChecks.length >= 6
                ? aiData.atsChecks
                : localBaseline.atsChecks,
            radarMetrics:
              aiData.radarMetrics && typeof aiData.radarMetrics === 'object'
                ? aiData.radarMetrics
                : localBaseline.radarMetrics,
          }
        : localBaseline;

      res.json({
        fileName,
        analyzedAt: new Date().toISOString(),
        ...parsed,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 2. Recreate / Improve Entire CV in One Gesture ---
  app.post('/api/cv/recreate', async (req: Request, res: Response) => {
    try {
      const {
        extractedText,
        structuredCv,
        acceptedLineRewrites = [],
        targetRole = '',
        tone = 'ats-classic',
        customInstructions = '',
        language = 'fr',
      } = req.body || {};

      if (!extractedText && !structuredCv) {
        res.status(400).json({ error: 'Données du CV manquantes pour la recréation.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es le moteur de recréation de CV d'EVOLYS.
${langRule}
RÈGLE CRITIQUE : N'INVENTE JAMAIS aucun diplôme, entreprise, date, certification ni faux chiffre statistique.
Retourne UNIQUEMENT un objet JSON :
{
  "cv": { "fullName": string, "headline": string, "email": string, "phone": string, "location": string, "links": string[], "summary": string, "experiences": [{ "role": string, "company": string, "period": string, "location": string, "bullets": string[] }], "education": [{ "degree": string, "school": string, "period": string, "details": string }], "skills": string[], "languages": string[], "certifications": string[] },
  "projectedFormatScore": integer,
  "projectedContentScore": integer,
  "improvementsSummary": string[]
}`;

      const userPrompt = `Style: ${tone}. ${targetRole ? `Poste ciblé: ${targetRole}.` : ''} ${customInstructions ? `Consignes: ${customInstructions}.` : ''}
${acceptedLineRewrites.length > 0 ? `Réécritures validées :\n${JSON.stringify(acceptedLineRewrites)}` : ''}
CV original :\n"""\n${extractedText || JSON.stringify(structuredCv)}\n"""`;

      const aiResp = await runResilientJsonAi({ systemPrompt, userPrompt });
      const result =
        aiResp?.data && aiResp.data.cv
          ? aiResp.data
          : recreateCvLocally({
              extractedText: extractedText || '',
              structuredCv,
              acceptedLineRewrites,
              targetRole,
              lang,
            });

      res.json(result);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 2B. Tailor / Re-adapt Entire CV to a Selected or External Job Offer ---
  app.post('/api/cv/tailor-to-offer', async (req: Request, res: Response) => {
    try {
      const {
        extractedText,
        structuredCv,
        jobOfferText,
        jobTitle = '',
        company = '',
        tone = 'evolys-modern',
        language = 'fr',
      } = req.body || {};

      if ((!extractedText && !structuredCv) || !jobOfferText) {
        res.status(400).json({ error: 'Le CV et le texte de l’offre sont requis pour l’adaptation.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es l'architecte carrière senior d'EVOLYS.
${langRule}
Réadapte ce CV pour le poste "${jobTitle}" chez "${company}" en réorganisant les compétences réelles et reformulant les puces existantes pour l'ATS.
RÈGLE D'OR (ANTI-FABRICATION) : N'INVENTE JAMAIS un diplôme, outil non maîtrisé, entreprise ou faux chiffre.
Retourne UNIQUEMENT un objet JSON :
{
  "cv": { "fullName": string, "headline": string, "email": string, "phone": string, "location": string, "links": string[], "summary": string, "experiences": [{ "role": string, "company": string, "period": string, "location": string, "bullets": string[] }], "education": [{ "degree": string, "school": string, "period": string, "details": string }], "skills": string[], "languages": string[], "certifications": string[] },
  "projectedFormatScore": integer,
  "projectedContentScore": integer,
  "matchScoreAfterTailoring": integer,
  "improvementsSummary": string[]
}`;

      const userPrompt = `Style: ${tone}\nOffre d'emploi:\n"""\n${jobOfferText}\n"""\n\nCV candidat:\n"""\n${extractedText || JSON.stringify(structuredCv)}\n"""`;

      const aiResp = await runResilientJsonAi({ systemPrompt, userPrompt });
      const parsed =
        aiResp?.data && aiResp.data.cv
          ? aiResp.data
          : recreateCvLocally({
              extractedText: extractedText || '',
              structuredCv,
              jobOfferText,
              company,
              jobTitle,
              lang,
            });

      res.json({
        cv: parsed.cv,
        projectedFormatScore: parsed.projectedFormatScore,
        projectedContentScore: parsed.projectedContentScore,
        improvementsSummary: parsed.improvementsSummary,
        tailoredFor: {
          company: company || 'Offre ciblée',
          jobTitle:
            jobTitle || (parsed.cv as { headline?: string } | undefined)?.headline || 'Poste visé',
          matchScoreAfterTailoring: parsed.matchScoreAfterTailoring,
        },
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 3. Compare CV to a Job Offer ---
  app.post('/api/cv/compare-offer', async (req: Request, res: Response) => {
    try {
      const {
        cvText = '',
        structuredCv,
        jobOfferText,
        jobTitle = '',
        company = '',
        language = 'fr',
      } = req.body || {};

      const effectiveCvText =
        String(cvText || '').trim() ||
        (structuredCv ? formatStructuredCvTextServer(structuredCv) : '');

      if (!effectiveCvText || !jobOfferText) {
        res.status(400).json({ error: 'Veuillez fournir le texte du CV et la description de l’offre.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es un expert ATS et recrutement chez EVOLYS.
${langRule}
Retourne UNIQUEMENT un objet JSON :
{
  "matchScore": integer,
  "roleFitSummary": string,
  "matchedKeywords": string[],
  "missingKeywords": string[],
  "exactAdditions": [{ "targetSection": string, "suggestion": string, "reason": string }]
}`;

      const userPrompt = `Poste: ${jobTitle} | Entreprise: ${company}\nOffre:\n"""\n${jobOfferText}\n"""\n\nCV:\n"""\n${effectiveCvText}\n"""`;

      const aiResp = await runResilientJsonAi({ systemPrompt, userPrompt });
      const localMatch = compareOfferLocally(
        effectiveCvText,
        jobOfferText,
        jobTitle,
        company,
        lang,
        structuredCv
      );
      const parsed =
        aiResp?.data &&
        typeof aiResp.data.matchScore === 'number' &&
        Array.isArray(aiResp.data.matchedKeywords)
          ? { ...localMatch, ...aiResp.data }
          : localMatch;

      res.json(parsed);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 4. Company Compatibility (5 Giants) ---
  app.post('/api/cv/company-compatibility', async (req: Request, res: Response) => {
    try {
      const {
        cvText = '',
        structuredCv,
        targetRole = '',
        companies = ['Google', 'Microsoft', 'Orange', 'Deloitte', 'Société Générale'],
        language = 'fr',
      } = req.body || {};

      const effectiveCvText =
        String(cvText || '').trim() ||
        (structuredCv ? formatStructuredCvTextServer(structuredCv) : '');

      if (!effectiveCvText) {
        res.status(400).json({ error: 'CV requis pour évaluer la compatibilité entreprise.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es un recruteur senior chez EVOLYS.
${langRule}
Évalue la compatibilité du CV face à : ${companies.join(', ')}.
Retourne UNIQUEMENT un objet JSON :
{
  "overallReadiness": string,
  "companies": [{ "company": string, "sector": string, "compatibilityScore": integer, "verdict": string, "keyStrengths": string[], "priorityGaps": string[] }]
}`;

      const userPrompt = `${targetRole ? `Poste ciblé : ${targetRole}\n` : ''}CV :\n"""\n${effectiveCvText}\n"""`;

      const aiResp = await runResilientJsonAi({ systemPrompt, userPrompt });
      const parsed =
        aiResp?.data && Array.isArray(aiResp.data.companies) && aiResp.data.companies.length > 0
          ? aiResp.data
          : companyCompatibilityLocally(effectiveCvText, targetRole, companies, lang, structuredCv);

      res.json(parsed);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 5. Tailored Cover Letter ---
  app.post('/api/cv/cover-letter', async (req: Request, res: Response) => {
    try {
      const {
        cvText = '',
        structuredCv,
        jobOfferText = '',
        companyName = '',
        jobTitle = '',
        tone = 'professionnel',
        language = 'fr',
      } = req.body || {};

      const effectiveCvText =
        String(cvText || '').trim() ||
        (structuredCv ? formatStructuredCvTextServer(structuredCv) : '');

      if (!effectiveCvText) {
        res.status(400).json({ error: 'Le CV est requis pour générer une lettre de motivation.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es un expert en rédaction de candidatures chez EVOLYS.
${langRule}
Rédige une lettre de motivation en utilisant UNIQUEMENT les faits réels du CV. N'invente rien.
Retourne UNIQUEMENT un objet JSON :
{ "subject": string, "greeting": string, "paragraphs": string[], "closing": string, "fullText": string }`;

      const userPrompt = `Ton: ${tone} | Entreprise: ${companyName} | Poste: ${jobTitle}
${jobOfferText ? `Offre:\n"""\n${jobOfferText}\n"""\n` : ''}CV:\n"""\n${effectiveCvText}\n"""`;

      const aiResp = await runResilientJsonAi({ systemPrompt, userPrompt });
      const parsed =
        aiResp?.data && typeof aiResp.data.fullText === 'string' && aiResp.data.fullText.trim()
          ? aiResp.data
          : coverLetterLocally({
              cvText: effectiveCvText,
              structuredCv,
              jobOfferText,
              companyName,
              jobTitle,
              tone,
              lang,
            });

      res.json(parsed);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 6. Personalized Interview Prep + STAR Breakdown ---
  app.post('/api/cv/interview-prep', async (req: Request, res: Response) => {
    try {
      const {
        cvText = '',
        structuredCv,
        targetRole = '',
        jobOfferText = '',
        language = 'fr',
      } = req.body || {};

      const effectiveCvText =
        String(cvText || '').trim() ||
        (structuredCv ? formatStructuredCvTextServer(structuredCv) : '');

      if (!effectiveCvText) {
        res.status(400).json({ error: 'Le CV est requis pour préparer l’entretien.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es un coach d'entretien senior chez EVOLYS.
${langRule}
Génère 6 questions personnalisées basées uniquement sur le CV réel et l'offre cible, avec réponses méthode STAR.
Retourne UNIQUEMENT un objet JSON :
{
  "focusSummary": string,
  "questions": [{ "id": string, "category": string, "question": string, "whyRecruiterAsks": string, "starAnswerGuide": string, "starBreakdown": { "situation": string, "task": string, "action": string, "result": string } }]
}`;

      const userPrompt = `${targetRole ? `Poste ciblé: ${targetRole}\n` : ''}${jobOfferText ? `Offre:\n"""\n${jobOfferText}\n"""\n` : ''}CV:\n"""\n${effectiveCvText}\n"""`;

      const aiResp = await runResilientJsonAi({ systemPrompt, userPrompt });
      const localPrep = interviewPrepLocally({
        cvText: effectiveCvText,
        structuredCv,
        targetRole,
        jobOfferText,
        lang,
      });
      const parsed =
        aiResp?.data && Array.isArray(aiResp.data.questions) && aiResp.data.questions.length > 0
          ? aiResp.data
          : localPrep;

      res.json(parsed);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 7. Localized Live Job Feed Prioritizing User Profile & Local Portals ---
  app.post('/api/jobs/search', async (req: Request, res: Response) => {
    try {
      const {
        query = 'emploi',
        locality = "Côte d'Ivoire",
        targetRole = '',
        cvHeadline = '',
        skills = [],
        language = 'fr',
      } = req.body || {};

      const cleanTargetRole = String(targetRole || '').trim();
      const cleanHeadline = String(cvHeadline || '').trim();
      const cleanSkills = Array.isArray(skills)
        ? skills.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 12)
        : [];
      const cleanQuery =
        String(query || '').trim() || cleanTargetRole || cleanHeadline || 'emploi';
      const cleanLocality = String(locality || '').trim() || "Côte d'Ivoire";
      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';

      const profileContext = {
        targetRole: cleanTargetRole,
        cvHeadline: cleanHeadline,
        skills: cleanSkills,
      };

      const groundedFeed = await searchJobsWithGoogleGrounding(
        cleanQuery,
        cleanLocality,
        lang,
        profileContext
      );
      const fallbackFeed =
        !groundedFeed || groundedFeed.jobs.length < 5
          ? await searchWebJobsFallback(cleanQuery, cleanLocality, lang, profileContext)
          : { sourcesUsed: [], jobs: [], groundingLinks: [] };

      const combinedRaw = groundedFeed
        ? [
            ...groundedFeed.jobs,
            ...fallbackFeed.jobs.filter(
              (fb) => !groundedFeed.jobs.some((g) => g.url === fb.url)
            ),
          ]
        : fallbackFeed.jobs;

      // Always keep local-country jobs prioritized BEFORE international/remote jobs
      const mergedJobs = [
        ...combinedRaw.filter((j) => j.scope === 'local'),
        ...combinedRaw.filter((j) => j.scope !== 'local'),
      ].slice(0, 10);

      const mergedSources = Array.from(
        new Set([...(groundedFeed?.sourcesUsed || []), ...fallbackFeed.sourcesUsed])
      );

      const mergedLinks = Array.from(
        new Map(
          [...(groundedFeed?.groundingLinks || []), ...fallbackFeed.groundingLinks].map((item) => [
            item.url,
            item,
          ])
        ).values()
      ).slice(0, 8);

      res.json({
        locality: cleanLocality,
        query: cleanQuery,
        jobs: mergedJobs,
        sourcesUsed: mergedSources,
        groundingLinks: mergedLinks,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 8. Parse External Job Posting URL ---
  app.post('/api/jobs/parse-url', async (req: Request, res: Response) => {
    try {
      const { url, language = 'fr' } = req.body || {};
      if (!url || typeof url !== 'string') {
        res.status(400).json({ error: 'Veuillez coller le lien URL d’une offre d’emploi.' });
        return;
      }

      const safeUrl = validateSafeExternalUrl(url);
      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';

      let scraped = { title: '', company: '', location: '', description: '' };
      try {
        scraped = await scrapeExternalOfferHtml(safeUrl);
      } catch (err) {
        console.warn('[EVOLYS URL Scrape]', err instanceof Error ? err.message : err);
      }

      if (scraped.description.trim().length < 60) {
        const groundedOffer = await extractExternalOfferWithUrlContext(safeUrl, lang);
        if (groundedOffer && (groundedOffer.description || groundedOffer.title)) {
          scraped = {
            title: groundedOffer.title || scraped.title,
            company: groundedOffer.company || scraped.company,
            location: groundedOffer.location || scraped.location,
            description: groundedOffer.description || scraped.description,
          };
        }
      }

      const aiResp = scraped.description
        ? await runResilientJsonAi({
            systemPrompt: `${getLanguageDirective(lang)}
Extrais les informations structurées de cette offre d'emploi web et retourne UNIQUEMENT un objet JSON :
{ "jobTitle": string, "company": string, "location": string, "description": string }`,
            userPrompt: `URL: ${safeUrl}\nTitre détecté: ${scraped.title}\nEntreprise: ${scraped.company}\nLieu: ${scraped.location}\nContenu extrait:\n${scraped.description}`,
          })
        : null;

      res.json({
        jobTitle: String(aiResp?.data?.jobTitle || scraped.title || ''),
        company: String(aiResp?.data?.company || scraped.company || ''),
        location: String(aiResp?.data?.location || scraped.location || ''),
        description: String(aiResp?.data?.description || scraped.description || ''),
        sourceUrl: safeUrl,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 9. LinkedIn Profile Import (Zero-Config URL/Search + Optional OAuth 2.0) ---
  app.post('/api/linkedin/import-url', async (req: Request, res: Response) => {
    try {
      const { profileUrl = '', language = 'fr' } = req.body || {};
      if (!profileUrl || typeof profileUrl !== 'string') {
        res.status(400).json({
          error: 'Veuillez coller l’adresse de votre profil LinkedIn (ex : https://www.linkedin.com/in/nom).',
        });
        return;
      }
      const safeUrl = validateSafeExternalUrl(profileUrl);
      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const result = await extractLinkedInPublicProfile(safeUrl, lang);
      res.json(result);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- TEMPORARY PUBLIC ATS SHARE LINKS (7-day signed snapshot, zero sensitive PII) ---
  app.post('/api/share/ats', (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const formatScore = Number(body.formatScore);
      const contentScore = Number(body.contentScore);
      if (Number.isNaN(formatScore) || Number.isNaN(contentScore)) {
        res.status(400).json({ error: 'Scores ATS invalides pour le partage.' });
        return;
      }

      const sanitizedPayload = {
        fileName: String(body.fileName || 'CV.pdf').slice(0, 120),
        candidateLabel: String(body.candidateLabel || 'Profil Candidat').slice(0, 80),
        targetRole: String(body.targetRole || '').slice(0, 120),
        analyzedAt: String(body.analyzedAt || new Date().toISOString()).slice(0, 40),
        language: body.language === 'en' ? 'en' : 'fr',
        formatScore: Math.max(0, Math.min(100, Math.round(formatScore))),
        contentScore: Math.max(0, Math.min(100, Math.round(contentScore))),
        formatVerdict: String(body.formatVerdict || '').slice(0, 60),
        contentVerdict: String(body.contentVerdict || '').slice(0, 60),
        summaryBanner: String(body.summaryBanner || '').slice(0, 320),
        potentialGainPoints: Math.max(0, Math.min(100, Number(body.potentialGainPoints || 0))),
        radarData: Array.isArray(body.radarData)
          ? body.radarData.slice(0, 8).map((r: Record<string, unknown>) => ({
              axis: String(r?.axis || '').slice(0, 40),
              score: Math.max(0, Math.min(100, Number(r?.score || 0))),
              target: Math.max(0, Math.min(100, Number(r?.target || 85))),
            }))
          : [],
        atsChecks: Array.isArray(body.atsChecks)
          ? body.atsChecks.slice(0, 12).map((c: Record<string, unknown>) => ({
              id: String(c?.id || '').slice(0, 40),
              label: String(c?.label || '').slice(0, 80),
              status: c?.status === 'passed' || c?.status === 'warning' ? c.status : 'failed',
              pointsEarned: Number(c?.pointsEarned || 0),
              maxPoints: Number(c?.maxPoints || 10),
            }))
          : [],
        missingKeywords: Array.isArray(body.missingKeywords)
          ? body.missingKeywords.slice(0, 15).map((k: unknown) => String(k || '').slice(0, 50))
          : [],
        quickWins: Array.isArray(body.quickWins)
          ? body.quickWins.slice(0, 5).map((q: Record<string, unknown>) => ({
              title: String(q?.title || '').slice(0, 100),
              pointsGain: Number(q?.pointsGain || 0),
            }))
          : [],
      };

      const ttlDays = Number(body.ttlDays || 7);
      const { token, expiresAt } = signSharePayload(sanitizedPayload, ttlDays);
      res.json({
        shareToken: token,
        expiresAt,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/share/ats/:token', (req: Request, res: Response) => {
    try {
      const rawToken = String(req.params.token || '');
      if (!rawToken) {
        res.status(400).json({ error: 'Jeton de partage manquant.' });
        return;
      }
      const verified = verifyShareToken(rawToken);
      if (verified.expired) {
        res.status(410).json({ error: 'Ce lien public temporaire a expiré.' });
        return;
      }
      if (!verified.valid || !verified.data) {
        res.status(404).json({ error: 'Lien de partage ATS invalide ou introuvable.' });
        return;
      }
      res.json({
        share: verified.data,
        expiresAt: verified.expiresAt,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/linkedin/status', (req: Request, res: Response) => {
    const li = getLinkedInConfig();
    const origin = resolveAppOrigin(
      req,
      typeof req.query.origin === 'string' ? req.query.origin : undefined
    );
    res.json({
      configured: li.configured,
      clientIdConfigured: Boolean(li.clientId),
      secretConfigured: Boolean(li.clientSecret),
      clientId: li.clientId,
      scopes: ['openid', 'profile', 'email'],
      redirectUri: `${origin}/api/linkedin/callback`,
    });
  });

  app.get('/api/linkedin/auth-url', (req: Request, res: Response) => {
    try {
      const li = getLinkedInConfig();
      const clientOrigin =
        typeof req.query.origin === 'string' ? req.query.origin : undefined;
      const mode: 'popup' | 'redirect' =
        req.query.mode === 'redirect' ? 'redirect' : 'popup';
      const appOrigin = resolveAppOrigin(req, clientOrigin);
      const redirectUri = `${appOrigin}/api/linkedin/callback`;

      if (!li.configured) {
        res.status(200).json({
          configured: false,
          clientIdConfigured: Boolean(li.clientId),
          secretConfigured: Boolean(li.clientSecret),
          redirectUri,
          error:
            'Utilisez l’importation directe par lien LinkedIn (linkedin.com/in/...) ou votre PDF LinkedIn (Plus → Enregistrer au format PDF). Pour activer OAuth, ajoutez LINKEDIN_CLIENT_SECRET sur le serveur.',
        });
        return;
      }

      const state = signLinkedInState({
        origin: appOrigin,
        redirectUri,
        nonce: crypto.randomBytes(12).toString('hex'),
        mode,
      });

      const params = new URLSearchParams({
        response_type: 'code',
        client_id: li.clientId,
        redirect_uri: redirectUri,
        state,
        scope: 'openid profile email',
      });

      res.json({
        configured: true,
        redirectUri,
        url: `https://www.linkedin.com/oauth/v2/authorization?${params.toString()}`,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/linkedin/redeem-token', (req: Request, res: Response) => {
    try {
      const { token = '' } = req.body || {};
      const profile = verifyLinkedInProfileToken(String(token));
      if (!profile) {
        res.status(400).json({ error: 'Jeton de profil LinkedIn expiré ou invalide.' });
        return;
      }
      res.json({ profile });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get(
    [
      '/api/linkedin/callback',
      '/api/linkedin/callback/',
      '/auth/linkedin/callback',
      '/auth/linkedin/callback/',
    ],
    async (req: Request, res: Response) => {
      const stateRaw = typeof req.query.state === 'string' ? req.query.state : '';
      const parsedState = stateRaw ? verifyLinkedInState(stateRaw) : null;
      const targetOrigin = parsedState?.origin || resolveAppOrigin(req);
      const isRedirectMode = parsedState?.mode === 'redirect';

      const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
      const oauthDesc =
        typeof req.query.error_description === 'string' ? req.query.error_description : '';
      if (oauthError) {
        if (isRedirectMode) {
          res.redirect(
            `${targetOrigin}/?linkedin_oauth_error=${encodeURIComponent(
              oauthDesc || oauthError || 'Connexion LinkedIn annulée.'
            )}`
          );
          return;
        }
        res
          .status(400)
          .send(
            renderOAuthPopupHtml(
              {
                type: 'LINKEDIN_OAUTH_ERROR',
                error: oauthDesc || oauthError || 'Connexion LinkedIn annulée.',
              },
              targetOrigin,
              'Connexion LinkedIn interrompue',
              oauthDesc || 'L’autorisation LinkedIn n’a pas abouti.',
              `${targetOrigin}/?linkedin_oauth_error=${encodeURIComponent(
                oauthDesc || oauthError || 'Connexion LinkedIn annulée.'
              )}`
            )
          );
        return;
      }

      const code = typeof req.query.code === 'string' ? req.query.code : '';
      if (!code || !parsedState) {
        if (isRedirectMode) {
          res.redirect(
            `${targetOrigin}/?linkedin_oauth_error=${encodeURIComponent(
              'Paramètres OAuth LinkedIn invalides ou expirés.'
            )}`
          );
          return;
        }
        res
          .status(400)
          .send(
            renderOAuthPopupHtml(
              {
                type: 'LINKEDIN_OAUTH_ERROR',
                error: 'Paramètres OAuth LinkedIn invalides ou expirés. Veuillez réessayer.',
              },
              targetOrigin,
              'Session OAuth invalide',
              'Le jeton de sécurité LinkedIn a expiré. Fermez et relancez la connexion.',
              `${targetOrigin}/?linkedin_oauth_error=${encodeURIComponent(
                'Paramètres OAuth LinkedIn invalides ou expirés.'
              )}`
            )
          );
        return;
      }

      const li = getLinkedInConfig();
      if (!li.configured) {
        res
          .status(503)
          .send(
            renderOAuthPopupHtml(
              {
                type: 'LINKEDIN_OAUTH_ERROR',
                error: 'LINKEDIN_CLIENT_ID / LINKEDIN_CLIENT_SECRET manquants sur le serveur.',
              },
              targetOrigin,
              'Configuration LinkedIn manquante',
              'Ajoutez LINKEDIN_CLIENT_ID et LINKEDIN_CLIENT_SECRET sur le serveur.'
            )
          );
        return;
      }

      try {
        const tokenBody = new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: parsedState.redirectUri,
          client_id: li.clientId,
          client_secret: li.clientSecret,
        });

        const tokenResp = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: tokenBody.toString(),
        });

        const tokenJson = (await tokenResp.json().catch(() => ({}))) as {
          access_token?: string;
          error?: string;
          error_description?: string;
        };

        if (!tokenResp.ok || !tokenJson.access_token) {
          throw new Error(
            tokenJson.error_description ||
              tokenJson.error ||
              'Échec de l’échange du code OAuth LinkedIn.'
          );
        }

        const profileResp = await fetch('https://api.linkedin.com/v2/userinfo', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${tokenJson.access_token}`,
          },
        });

        const userinfo = (await profileResp.json().catch(() => ({}))) as {
          sub?: string;
          name?: string;
          given_name?: string;
          family_name?: string;
          email?: string;
          email_verified?: boolean;
          picture?: string;
          locale?: string | { country?: string; language?: string };
        };

        if (!profileResp.ok || !userinfo.sub) {
          throw new Error('Impossible de lire le profil LinkedIn (/v2/userinfo).');
        }

        const localeCountry =
          typeof userinfo.locale === 'string'
            ? userinfo.locale
            : userinfo.locale?.country || '';

        const profile = {
          sub: String(userinfo.sub),
          fullName: String(
            userinfo.name ||
              `${userinfo.given_name || ''} ${userinfo.family_name || ''}`.trim() ||
              'Candidat LinkedIn'
          ),
          givenName: String(userinfo.given_name || ''),
          familyName: String(userinfo.family_name || ''),
          email: String(userinfo.email || ''),
          picture: String(userinfo.picture || ''),
          locale: localeCountry,
        };

        const profileToken = signLinkedInProfileToken(profile);
        const redirectTarget = `${parsedState.origin}/?linkedin_profile_token=${encodeURIComponent(
          profileToken
        )}`;

        if (isRedirectMode) {
          res.redirect(redirectTarget);
          return;
        }

        res
          .status(200)
          .send(
            renderOAuthPopupHtml(
              { type: 'LINKEDIN_OAUTH_SUCCESS', profile },
              parsedState.origin,
              'Profil LinkedIn connecté',
              `Bienvenue ${profile.fullName}. Vos données sont importées dans EVOLYS.`,
              redirectTarget
            )
          );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Erreur lors de la récupération du profil LinkedIn.';
        if (isRedirectMode) {
          res.redirect(`${parsedState.origin}/?linkedin_oauth_error=${encodeURIComponent(msg)}`);
          return;
        }
        res
          .status(500)
          .send(
            renderOAuthPopupHtml(
              { type: 'LINKEDIN_OAUTH_ERROR', error: msg },
              parsedState.origin,
              'Erreur LinkedIn',
              msg,
              `${parsedState.origin}/?linkedin_oauth_error=${encodeURIComponent(msg)}`
            )
          );
      }
    }
  );

  // Global JSON error fallback middleware (prevents non-JSON Express/body-parser 500 crashes)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    handleApiError(res, err);
  });

  return app;
}

