export const B2B_COLLECTIONS = {
  organizations: 'evolys_organizations',
  orgMembers: 'evolys_org_members',
  jobPostings: 'evolys_job_postings',
  atsApplications: 'evolys_ats_applications',
  atsNotes: 'evolys_ats_notes',
  atsInterviews: 'evolys_ats_interviews',
  orgSubscriptions: 'evolys_org_subscriptions',
  orgAuditLogs: 'evolys_org_audit_logs',
  apiKeys: 'evolys_api_keys',
  webhookEndpoints: 'evolys_webhook_endpoints',
} as const;

export type B2BCollectionKey = keyof typeof B2B_COLLECTIONS;
export type B2BCollectionName = (typeof B2B_COLLECTIONS)[B2BCollectionKey];

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{3,96}$/;

/**
 * Validates identifiers used in MongoDB queries to block NoSQL operator objects
 * and malformed IDs before hitting the driver.
 */
export function sanitizeSafeId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!SAFE_ID_REGEX.test(trimmed)) return null;
  return trimmed;
}

/**
 * Escapes user text for safe literal MongoDB $regex matching.
 */
export function escapeRegexLiteral(raw: string): string {
  return String(raw || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
