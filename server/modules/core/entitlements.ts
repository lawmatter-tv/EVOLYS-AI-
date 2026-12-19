import type {
  OrgAtsFeature,
  OrgSubscriptionRecord,
  OrgSubscriptionStatus,
} from '../../../src/types.js';

/**
 * Free company features ALWAYS enabled regardless of ATS subscription state.
 * Preserves the core EVOLYS business principle: free job posting & never locking
 * existing received applications even after an ATS plan expires.
 */
export const FREE_COMPANY_FEATURES: ReadonlySet<OrgAtsFeature> = new Set<OrgAtsFeature>([
  'job:create',
  'job:edit',
  'job:suspend',
  'job:close',
  'job:duplicate',
  'application:receive',
  'application:list_basic',
  'application:view_basic',
]);

export const PAID_ATS_FEATURES: ReadonlySet<OrgAtsFeature> = new Set<OrgAtsFeature>([
  'ats:cv_parsing',
  'ats:explainable_matching',
  'ats:ranking',
  'ats:custom_pipeline',
  'ats:team_collaboration',
  'ats:internal_notes',
  'ats:interviews',
  'ats:analytics',
  'ats:exports',
  'integrations:api',
  'integrations:webhooks',
]);

export interface OrgEntitlementDecision {
  allowed: boolean;
  isFreeFeature: boolean;
  effectiveStatus: OrgSubscriptionStatus;
  reason?: string;
}

/**
 * Flexible entitlement check backed by Paystack-managed org subscriptions.
 * Pricing is intentionally NOT hardcoded here — plans are configured in env/DB (M5).
 */
export function isPaystackAtsEnforced(): boolean {
  if ((process.env.EVOLYS_ATS_ENFORCE_BILLING || '').trim().toLowerCase() === 'true') {
    return true;
  }
  return isPaystackAtsPricingConfigured();
}

export function evaluateOrgEntitlement(
  subscription: Pick<
    OrgSubscriptionRecord,
    'status' | 'currentPeriodEnd' | 'gracePeriodEnd' | 'enabledFeatures'
  > | null | undefined,
  feature: OrgAtsFeature,
  nowMs = Date.now(),
  options?: { enforceBilling?: boolean }
): OrgEntitlementDecision {
  if (FREE_COMPANY_FEATURES.has(feature)) {
    return {
      allowed: true,
      isFreeFeature: true,
      effectiveStatus: subscription?.status || 'none',
    };
  }

  const enforce =
    options?.enforceBilling !== undefined ? options.enforceBilling : isPaystackAtsEnforced();

  if (!subscription || subscription.status === 'none') {
    if (!enforce) {
      return {
        allowed: true,
        isFreeFeature: false,
        effectiveStatus: 'none',
      };
    }
    return {
      allowed: false,
      isFreeFeature: false,
      effectiveStatus: 'none',
      reason:
        'Cette fonctionnalité fait partie d’EVOLYS ATS (abonnement mensuel). La publication d’offres et la consultation des candidatures reçues restent accessibles gratuitement.',
    };
  }

  const periodEndMs = subscription.currentPeriodEnd
    ? Date.parse(subscription.currentPeriodEnd)
    : NaN;
  const graceEndMs = subscription.gracePeriodEnd
    ? Date.parse(subscription.gracePeriodEnd)
    : NaN;

  let effectiveStatus: OrgSubscriptionStatus = subscription.status;
  if (
    (effectiveStatus === 'active' || effectiveStatus === 'past_due') &&
    Number.isFinite(periodEndMs) &&
    periodEndMs < nowMs
  ) {
    if (Number.isFinite(graceEndMs) && graceEndMs >= nowMs) {
      effectiveStatus = 'grace';
    } else {
      effectiveStatus = 'expired';
    }
  }

  const hasActiveAtsAccess = effectiveStatus === 'active' || effectiveStatus === 'grace';
  if (!hasActiveAtsAccess) {
    return {
      allowed: false,
      isFreeFeature: false,
      effectiveStatus,
      reason:
        'Votre abonnement EVOLYS ATS est arrivé à échéance. Vos offres publiées et vos candidatures déjà reçues restent accessibles.',
    };
  }

  if (
    Array.isArray(subscription.enabledFeatures) &&
    subscription.enabledFeatures.length > 0 &&
    !subscription.enabledFeatures.includes(feature)
  ) {
    return {
      allowed: false,
      isFreeFeature: false,
      effectiveStatus,
      reason: 'Cette fonctionnalité ATS n’est pas incluse dans votre formule actuelle.',
    };
  }

  return {
    allowed: true,
    isFreeFeature: false,
    effectiveStatus,
  };
}

/**
 * Checks whether Paystack ATS monthly plans have been configured via env.
 * Never invents or exposes hardcoded pricing.
 */
export function isPaystackAtsPricingConfigured(): boolean {
  const raw = (process.env.PAYSTACK_ATS_PLAN_CODES_JSON || process.env.PAYSTACK_ATS_PLAN_CODE || '').trim();
  return Boolean(raw && !raw.startsWith('MY_'));
}
