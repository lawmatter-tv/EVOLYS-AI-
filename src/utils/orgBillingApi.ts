import type { OrgAtsFeature, OrgSubscriptionRecord, OrgSubscriptionStatus } from '../types';
import { resolveApiUrl } from './api';

export interface PublicPaystackAtsPlan {
  planCode: string;
  label: string;
  currency?: string;
  amountMinor?: number;
  interval: 'monthly';
  description?: string;
  enabledFeatures?: OrgAtsFeature[];
}

export interface OrgBillingStatusPayload {
  provider: 'paystack';
  environment: 'test' | 'live';
  paystackConfigured: boolean;
  plansConfigured: boolean;
  billingEnforced: boolean;
  freeFeaturesPreserved: boolean;
  availablePlans: PublicPaystackAtsPlan[];
  subscription: Omit<
    OrgSubscriptionRecord,
    'paystackCustomerCode' | 'paystackSubscriptionCode' | 'paystackReference'
  > | null;
  effectiveStatus: OrgSubscriptionStatus;
  atsAccessAllowed: boolean;
  entitlementsPreview: Array<{
    feature: OrgAtsFeature;
    allowed: boolean;
    isFree: boolean;
  }>;
}

export interface OrgCheckoutInitPayload {
  authorizationUrl: string;
  reference: string;
  planCode: string;
  planLabel: string;
}

async function billingFetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    body?: unknown;
    bearerToken?: string | null;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (options.bearerToken) {
    headers.Authorization = `Bearer ${options.bearerToken}`;
  }
  const res = await fetch(resolveApiUrl(path), {
    method: options.method || 'GET',
    credentials: 'include',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.error === 'string' && data.error
        ? data.error
        : `Erreur serveur (${res.status}).`
    );
  }
  return data as T;
}

export function fetchOrgBillingStatus(orgId: string, bearerToken?: string | null) {
  return billingFetch<OrgBillingStatusPayload>(
    `/api/org/${encodeURIComponent(orgId)}/billing/status`,
    { bearerToken }
  );
}

export function initiateOrgAtsCheckout(
  orgId: string,
  payload: { planCode: string; email?: string },
  bearerToken?: string | null
) {
  return billingFetch<OrgCheckoutInitPayload>(
    `/api/org/${encodeURIComponent(orgId)}/billing/checkout`,
    { method: 'POST', body: payload, bearerToken }
  );
}

export function verifyOrgAtsPayment(
  orgId: string,
  reference: string,
  bearerToken?: string | null
) {
  return billingFetch<{
    subscription: OrgBillingStatusPayload['subscription'];
    verified: boolean;
  }>(`/api/org/${encodeURIComponent(orgId)}/billing/verify`, {
    method: 'POST',
    body: { reference },
    bearerToken,
  });
}

export function cancelOrgAtsSubscription(orgId: string, bearerToken?: string | null) {
  return billingFetch<{
    subscription: OrgBillingStatusPayload['subscription'];
    freeFeaturesPreserved: boolean;
  }>(`/api/org/${encodeURIComponent(orgId)}/billing/cancel`, {
    method: 'POST',
    bearerToken,
  });
}
