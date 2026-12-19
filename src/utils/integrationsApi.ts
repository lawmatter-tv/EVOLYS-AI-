import { resolveApiUrl } from './api';

export type ApiKeyScope = 'jobs:read' | 'applications:read' | 'ats:analytics_read';
export type WebhookEventName =
  | 'job.published'
  | 'application.created'
  | 'application.stage_changed'
  | 'interview.scheduled';

export interface PublicApiKey {
  id: string;
  orgId: string;
  label: string;
  prefix: string;
  scopes: ApiKeyScope[];
  status: 'active' | 'revoked';
  lastUsedAt?: string;
  createdAt: string;
  revokedAt?: string;
}

export interface PublicWebhook {
  id: string;
  orgId: string;
  label: string;
  url: string;
  events: WebhookEventName[];
  active: boolean;
  lastDeliveryAt?: string;
  lastDeliveryStatus?: number;
  createdAt: string;
  updatedAt: string;
}

async function integrationsFetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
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

export function listOrgApiKeys(orgId: string, bearerToken?: string | null) {
  return integrationsFetch<{ apiKeys: PublicApiKey[] }>(
    `/api/org/${encodeURIComponent(orgId)}/integrations/api-keys`,
    { bearerToken }
  );
}

export function createOrgApiKey(
  orgId: string,
  payload: { label: string; scopes: ApiKeyScope[] },
  bearerToken?: string | null
) {
  return integrationsFetch<{ apiKey: PublicApiKey; plaintextKey: string }>(
    `/api/org/${encodeURIComponent(orgId)}/integrations/api-keys`,
    { method: 'POST', body: payload, bearerToken }
  );
}

export function revokeOrgApiKey(orgId: string, keyId: string, bearerToken?: string | null) {
  return integrationsFetch<{ ok: boolean }>(
    `/api/org/${encodeURIComponent(orgId)}/integrations/api-keys/${encodeURIComponent(keyId)}`,
    { method: 'DELETE', bearerToken }
  );
}

export function listOrgWebhooks(orgId: string, bearerToken?: string | null) {
  return integrationsFetch<{ webhooks: PublicWebhook[] }>(
    `/api/org/${encodeURIComponent(orgId)}/integrations/webhooks`,
    { bearerToken }
  );
}

export function createOrgWebhook(
  orgId: string,
  payload: { label: string; url: string; events: WebhookEventName[] },
  bearerToken?: string | null
) {
  return integrationsFetch<{ webhook: PublicWebhook; signingSecret: string }>(
    `/api/org/${encodeURIComponent(orgId)}/integrations/webhooks`,
    { method: 'POST', body: payload, bearerToken }
  );
}

export function updateOrgWebhook(
  orgId: string,
  webhookId: string,
  payload: { active?: boolean; events?: WebhookEventName[] },
  bearerToken?: string | null
) {
  return integrationsFetch<{ webhook: PublicWebhook }>(
    `/api/org/${encodeURIComponent(orgId)}/integrations/webhooks/${encodeURIComponent(webhookId)}`,
    { method: 'PATCH', body: payload, bearerToken }
  );
}

export function deleteOrgWebhook(
  orgId: string,
  webhookId: string,
  bearerToken?: string | null
) {
  return integrationsFetch<{ ok: boolean }>(
    `/api/org/${encodeURIComponent(orgId)}/integrations/webhooks/${encodeURIComponent(webhookId)}`,
    { method: 'DELETE', bearerToken }
  );
}

export function testOrgWebhook(
  orgId: string,
  webhookId: string,
  bearerToken?: string | null
) {
  return integrationsFetch<{ ok: boolean; statusCode: number; latencyMs: number }>(
    `/api/org/${encodeURIComponent(orgId)}/integrations/webhooks/${encodeURIComponent(webhookId)}/test`,
    { method: 'POST', bearerToken }
  );
}
