import type {
  OrgAuditLogRecord,
  OrgMemberRecord,
  OrgMemberRole,
  OrganizationRecord,
  OrgPermission,
  OrgSubscriptionStatus,
} from '../types';
import { resolveApiUrl } from './api';

export interface OrgMembershipSummary {
  orgId: string;
  role: OrgMemberRole;
  status: OrgMemberRecord['status'];
  joinedAt?: string;
  organization: Pick<
    OrganizationRecord,
    | 'id'
    | 'legalName'
    | 'tradeName'
    | 'slug'
    | 'sector'
    | 'country'
    | 'logoUrl'
    | 'verificationStatus'
    | 'status'
  > | null;
}

export interface OrgDetailPayload {
  organization: OrganizationRecord;
  membership: Omit<OrgMemberRecord, 'inviteTokenHash'>;
  permissions: OrgPermission[];
  entitlements: {
    freeJobPostingEnabled: boolean;
    atsSubscriptionStatus: OrgSubscriptionStatus;
    currentPeriodEnd: string | null;
  };
}

export interface CreateOrgInput {
  legalName: string;
  tradeName?: string;
  sector: string;
  description?: string;
  address?: string;
  country: string;
  website?: string;
  businessEmail: string;
  businessPhone?: string;
  representativeName: string;
  representativeTitle?: string;
}

async function orgFetch<T>(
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

export function fetchMyOrgMemberships(bearerToken?: string | null) {
  return orgFetch<{ storageConfigured: boolean; memberships: OrgMembershipSummary[] }>(
    '/api/org/me/memberships',
    { method: 'GET', bearerToken }
  );
}

export function createOrganizationRequest(
  input: CreateOrgInput,
  bearerToken?: string | null
) {
  return orgFetch<{
    organization: OrganizationRecord;
    membership: Omit<OrgMemberRecord, 'inviteTokenHash'>;
  }>('/api/org', { method: 'POST', body: input, bearerToken });
}

export function fetchOrgDetailRequest(orgId: string, bearerToken?: string | null) {
  return orgFetch<OrgDetailPayload>(`/api/org/${encodeURIComponent(orgId)}`, {
    method: 'GET',
    bearerToken,
  });
}

export function updateOrgRequest(
  orgId: string,
  patch: Partial<CreateOrgInput>,
  bearerToken?: string | null
) {
  return orgFetch<{ organization: OrganizationRecord }>(
    `/api/org/${encodeURIComponent(orgId)}`,
    { method: 'PATCH', body: patch, bearerToken }
  );
}

export function submitOrgVerificationRequest(
  orgId: string,
  note: string,
  bearerToken?: string | null
) {
  return orgFetch<{ organization: OrganizationRecord }>(
    `/api/org/${encodeURIComponent(orgId)}/verification/submit`,
    { method: 'POST', body: { note }, bearerToken }
  );
}

export function fetchOrgMembersRequest(orgId: string, bearerToken?: string | null) {
  return orgFetch<{ members: Array<Omit<OrgMemberRecord, 'inviteTokenHash'>> }>(
    `/api/org/${encodeURIComponent(orgId)}/members`,
    { method: 'GET', bearerToken }
  );
}

export function inviteOrgMemberRequest(
  orgId: string,
  payload: { email: string; role: OrgMemberRole },
  bearerToken?: string | null
) {
  return orgFetch<{
    member: Omit<OrgMemberRecord, 'inviteTokenHash'>;
    inviteToken: string;
  }>(`/api/org/${encodeURIComponent(orgId)}/members/invite`, {
    method: 'POST',
    body: payload,
    bearerToken,
  });
}

export function acceptOrgInviteRequest(token: string, bearerToken?: string | null) {
  return orgFetch<{
    membership: Omit<OrgMemberRecord, 'inviteTokenHash'> | null;
    organization: OrganizationRecord | null;
  }>('/api/org/invitations/accept', {
    method: 'POST',
    body: { token },
    bearerToken,
  });
}

export function updateOrgMemberRoleRequest(
  orgId: string,
  memberId: string,
  role: OrgMemberRole,
  bearerToken?: string | null
) {
  return orgFetch<{ member: Omit<OrgMemberRecord, 'inviteTokenHash'> | null }>(
    `/api/org/${encodeURIComponent(orgId)}/members/${encodeURIComponent(memberId)}/role`,
    { method: 'PATCH', body: { role }, bearerToken }
  );
}

export function removeOrgMemberRequest(
  orgId: string,
  memberId: string,
  bearerToken?: string | null
) {
  return orgFetch<{ ok: boolean; memberId: string }>(
    `/api/org/${encodeURIComponent(orgId)}/members/${encodeURIComponent(memberId)}`,
    { method: 'DELETE', bearerToken }
  );
}

export function fetchOrgAuditLogsRequest(orgId: string, bearerToken?: string | null) {
  return orgFetch<{ logs: OrgAuditLogRecord[] }>(
    `/api/org/${encodeURIComponent(orgId)}/audit-logs`,
    { method: 'GET', bearerToken }
  );
}
