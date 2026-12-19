import crypto from 'node:crypto';
import type { Db } from 'mongodb';
import type { OrgAuditLogRecord } from '../../../src/types.js';
import { B2B_COLLECTIONS } from '../../db/collections.js';

const SENSITIVE_KEY_PATTERN = /(password|secret|token|apikey|authorization|cookie|privatekey|cvtext|rawcv)/i;

function sanitizeAuditMeta(
  input: Record<string, unknown> | undefined,
  depth = 0
): Record<string, unknown> | undefined {
  if (!input || typeof input !== 'object' || depth > 3) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      out[k] = '[REDACTED]';
      continue;
    }
    if (v === null || v === undefined || typeof v === 'boolean' || typeof v === 'number') {
      out[k] = v;
    } else if (typeof v === 'string') {
      out[k] = v.length > 240 ? `${v.slice(0, 240)}…` : v;
    } else if (Array.isArray(v)) {
      out[k] = v.slice(0, 20).map((item) =>
        typeof item === 'string' ? (item.length > 120 ? `${item.slice(0, 120)}…` : item) : typeof item === 'number' || typeof item === 'boolean' ? item : '[OBJ]'
      );
    } else if (typeof v === 'object') {
      out[k] = sanitizeAuditMeta(v as Record<string, unknown>, depth + 1);
    }
  }
  return out;
}

/**
 * Non-blocking direct write to evolys_org_audit_logs with automatic secret/PII redaction.
 */
export async function recordOrgAuditLog(
  db: Db | null,
  params: {
    orgId: string;
    actorUid: string;
    action: string;
    resourceType: OrgAuditLogRecord['resourceType'];
    resourceId?: string;
    meta?: Record<string, unknown>;
  }
): Promise<void> {
  if (!db) return;
  try {
    const doc: OrgAuditLogRecord & { _id: string } = {
      _id: `audit_${crypto.randomBytes(12).toString('hex')}`,
      id: '',
      orgId: params.orgId,
      actorUid: params.actorUid,
      action: String(params.action || '').slice(0, 100),
      resourceType: params.resourceType,
      resourceId: params.resourceId ? String(params.resourceId).slice(0, 100) : undefined,
      meta: sanitizeAuditMeta(params.meta),
      createdAt: new Date().toISOString(),
    };
    doc.id = doc._id;
    await db
      .collection<OrgAuditLogRecord & { _id: string }>(B2B_COLLECTIONS.orgAuditLogs)
      .insertOne(doc);
  } catch {
    // Audit write failures must not break user-facing operations
  }
}
