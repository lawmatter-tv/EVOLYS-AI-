import crypto from 'node:crypto';
import type { OrgAtsFeature } from '../../../src/types.js';
import { sanitizeSafeId } from '../../db/collections.js';
import { PAID_ATS_FEATURES } from '../core/entitlements.js';

export interface PaystackAtsPlanConfig {
  planCode: string;
  label: string;
  currency?: string;
  amountMinor?: number;
  interval: 'monthly';
  description?: string;
  enabledFeatures?: OrgAtsFeature[];
}

export interface PaystackServerConfig {
  secretKey: string;
  publicKey: string;
  environment: 'test' | 'live';
  configured: boolean;
  apiBaseUrl: string;
}

export interface PaystackOrgMetadata {
  scope: 'org_ats';
  orgId: string;
  planCode: string;
  actorUid?: string;
}

const PLAN_CODE_REGEX = /^[A-Za-z0-9_-]{3,80}$/;
const REFERENCE_REGEX = /^[A-Za-z0-9._-]{3,120}$/;
const CURRENCY_REGEX = /^[A-Z]{3}$/;

export function getPaystackServerConfig(env: NodeJS.ProcessEnv = process.env): PaystackServerConfig {
  const secretKey = (env.PAYSTACK_SECRET_KEY || '').trim();
  const publicKey = (env.PAYSTACK_PUBLIC_KEY || '').trim();
  const configured = Boolean(secretKey && !secretKey.startsWith('MY_'));
  const envRaw = (
    env.PAYSTACK_ENVIRONMENT ||
    (secretKey.startsWith('sk_live_') ? 'live' : 'test')
  )
    .trim()
    .toLowerCase();
  const environment: 'test' | 'live' = envRaw === 'live' ? 'live' : 'test';
  return {
    secretKey,
    publicKey,
    environment,
    configured,
    apiBaseUrl: 'https://api.paystack.co',
  };
}

function sanitizeEnabledFeatures(raw: unknown): OrgAtsFeature[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const filtered = raw.filter(
    (item): item is OrgAtsFeature =>
      typeof item === 'string' && PAID_ATS_FEATURES.has(item as OrgAtsFeature)
  );
  return filtered.length > 0 ? Array.from(new Set(filtered)) : undefined;
}

function normalizeSinglePlan(raw: unknown): PaystackAtsPlanConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  const planCode = typeof entry.planCode === 'string' ? entry.planCode.trim() : '';
  if (!PLAN_CODE_REGEX.test(planCode) || planCode.startsWith('MY_')) return null;

  const labelRaw = typeof entry.label === 'string' ? entry.label.trim() : '';
  const label = labelRaw ? labelRaw.slice(0, 80) : planCode;

  const currencyRaw = typeof entry.currency === 'string' ? entry.currency.trim().toUpperCase() : '';
  const currency = CURRENCY_REGEX.test(currencyRaw) ? currencyRaw : undefined;

  const amountNum = Number(entry.amountMinor);
  const amountMinor =
    Number.isFinite(amountNum) && Number.isInteger(amountNum) && amountNum > 0
      ? amountNum
      : undefined;

  const descriptionRaw = typeof entry.description === 'string' ? entry.description.trim() : '';
  const description = descriptionRaw ? descriptionRaw.slice(0, 260) : undefined;

  const enabledFeatures = sanitizeEnabledFeatures(entry.enabledFeatures);

  return {
    planCode,
    label,
    currency,
    amountMinor,
    interval: 'monthly',
    description,
    enabledFeatures,
  };
}

/**
 * Parses flexible, non-hardcoded monthly ATS plans strictly from server env.
 * Returns [] when unset — never invents or hardcodes prices or legacy personal plan codes.
 */
export function parsePaystackAtsPlans(env: NodeJS.ProcessEnv = process.env): PaystackAtsPlanConfig[] {
  const jsonRaw = (env.PAYSTACK_ATS_PLAN_CODES_JSON || '').trim();
  if (jsonRaw && !jsonRaw.startsWith('MY_')) {
    try {
      const parsed = JSON.parse(jsonRaw);
      if (Array.isArray(parsed)) {
        const seen = new Set<string>();
        const out: PaystackAtsPlanConfig[] = [];
        for (const item of parsed) {
          const normalized = normalizeSinglePlan(item);
          if (normalized && !seen.has(normalized.planCode)) {
            seen.add(normalized.planCode);
            out.push(normalized);
          }
        }
        return out;
      }
    } catch {
      return [];
    }
  }

  const singleCode = (env.PAYSTACK_ATS_PLAN_CODE || '').trim();
  if (singleCode && PLAN_CODE_REGEX.test(singleCode) && !singleCode.startsWith('MY_')) {
    const labelRaw = (env.PAYSTACK_ATS_PLAN_LABEL || '').trim();
    return [
      {
        planCode: singleCode,
        label: labelRaw ? labelRaw.slice(0, 80) : 'EVOLYS ATS Mensuel',
        interval: 'monthly',
      },
    ];
  }

  return [];
}

/**
 * Timing-safe HMAC-SHA512 verification for Paystack webhooks.
 */
export function verifyPaystackSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined,
  secretKey: string
): boolean {
  if (!rawBody || !signatureHeader || !secretKey) return false;
  const candidate = signatureHeader.trim().toLowerCase();
  if (!/^[a-f0-9]{128}$/.test(candidate)) return false;

  const expectedHex = crypto
    .createHmac('sha512', secretKey)
    .update(rawBody)
    .digest('hex')
    .toLowerCase();

  try {
    const candidateBuf = Buffer.from(candidate, 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (candidateBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(candidateBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function sanitizePaystackReference(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!REFERENCE_REGEX.test(trimmed)) return null;
  return trimmed;
}

export function computeMonthlyPeriod(
  fromIso?: string,
  graceDays = 5
): { currentPeriodStart: string; currentPeriodEnd: string; gracePeriodEnd: string } {
  const base = fromIso ? new Date(fromIso) : new Date();
  const startMs = Number.isNaN(base.getTime()) ? Date.now() : base.getTime();
  const startDate = new Date(startMs);

  const endDate = new Date(startMs);
  endDate.setUTCDate(endDate.getUTCDate() + 30);

  const safeGraceDays = Math.max(0, Math.min(30, Math.floor(graceDays)));
  const graceDate = new Date(endDate.getTime() + safeGraceDays * 24 * 60 * 60 * 1000);

  return {
    currentPeriodStart: startDate.toISOString(),
    currentPeriodEnd: endDate.toISOString(),
    gracePeriodEnd: graceDate.toISOString(),
  };
}

export function extractOrgMetadataFromPaystack(data: unknown): PaystackOrgMetadata | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const rawMeta = record.metadata;

  let metaObj: Record<string, unknown> | null = null;
  if (typeof rawMeta === 'string') {
    try {
      const parsed = JSON.parse(rawMeta);
      if (parsed && typeof parsed === 'object') metaObj = parsed as Record<string, unknown>;
    } catch {
      return null;
    }
  } else if (rawMeta && typeof rawMeta === 'object') {
    metaObj = rawMeta as Record<string, unknown>;
  }

  if (!metaObj) return null;
  if (metaObj.scope !== 'org_ats') return null;

  const orgId = sanitizeSafeId(metaObj.orgId);
  const planCode = typeof metaObj.planCode === 'string' ? metaObj.planCode.trim() : '';
  if (!orgId || !PLAN_CODE_REGEX.test(planCode)) return null;

  const actorUid = sanitizeSafeId(metaObj.actorUid) || undefined;
  return {
    scope: 'org_ats',
    orgId,
    planCode,
    actorUid,
  };
}

/**
 * Ensures any checkout authorization URL returned to the browser strictly points
 * to HTTPS on Paystack's official domains.
 */
export function sanitizePaystackCheckoutUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const allowed =
      host === 'checkout.paystack.com' ||
      host.endsWith('.paystack.com') ||
      host === 'paystack.shop';
    return allowed ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function buildSafeCallbackUrl(origin: string | undefined, orgId: string): string | undefined {
  if (!origin) return undefined;
  try {
    const parsed = new URL(origin.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    const safeOrg = sanitizeSafeId(orgId);
    if (!safeOrg) return undefined;
    return `${parsed.origin}/?workspace=company&orgId=${encodeURIComponent(safeOrg)}&tab=billing`;
  } catch {
    return undefined;
  }
}
