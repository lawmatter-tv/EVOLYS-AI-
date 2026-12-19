import { Db, MongoClient } from 'mongodb';
import { B2B_COLLECTIONS } from './collections.js';

export interface MongoConnectionConfig {
  uri: string;
  dbName: string;
  configured: boolean;
}

export function getMongoEnvConfig(): MongoConnectionConfig {
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  const rawUri = (
    process.env.MONGODB_URI ||
    process.env.MONGO_URL ||
    (dbUrl.startsWith('mongodb://') || dbUrl.startsWith('mongodb+srv://') ? dbUrl : '')
  ).trim();
  const validScheme =
    rawUri.startsWith('mongodb://') || rawUri.startsWith('mongodb+srv://');
  let dbName = (process.env.MONGODB_DB || '').trim();
  if (!dbName && validScheme) {
    try {
      const parsed = new URL(rawUri);
      const pathPart = parsed.pathname.replace(/^\/+/, '').split('/')[0]?.trim();
      if (pathPart) dbName = pathPart;
    } catch {
      // Fall back to default db name
    }
  }
  return {
    uri: rawUri,
    dbName: dbName || 'evolys',
    configured: Boolean(validScheme),
  };
}

let cachedClientPromise: Promise<MongoClient> | null = null;
let cachedUri = '';
let b2bIndexesPromise: Promise<boolean> | null = null;
let b2bIndexesReady = false;

export function isB2BIndexesReady(): boolean {
  return b2bIndexesReady;
}

/**
 * Creates strictly additive indexes on the new B2B/ATS collections.
 * Never modifies or drops any legacy collection or index.
 */
export async function ensureB2BIndexes(db: Db): Promise<boolean> {
  if (b2bIndexesReady) return true;
  if (b2bIndexesPromise) return b2bIndexesPromise;

  b2bIndexesPromise = (async () => {
    try {
      await Promise.all([
        // Organizations
        db
          .collection(B2B_COLLECTIONS.organizations)
          .createIndex({ slug: 1 }, { unique: true, background: true }),
        db
          .collection(B2B_COLLECTIONS.organizations)
          .createIndex({ ownerUid: 1, status: 1 }, { background: true }),
        db
          .collection(B2B_COLLECTIONS.organizations)
          .createIndex({ verificationStatus: 1, createdAt: -1 }, { background: true }),

        // Organization members (RBAC & multi-org membership)
        db
          .collection(B2B_COLLECTIONS.orgMembers)
          .createIndex({ orgId: 1, uid: 1 }, { unique: true, sparse: true, background: true }),
        db
          .collection(B2B_COLLECTIONS.orgMembers)
          .createIndex({ uid: 1, status: 1 }, { background: true }),
        db
          .collection(B2B_COLLECTIONS.orgMembers)
          .createIndex({ orgId: 1, status: 1, role: 1 }, { background: true }),
        db
          .collection(B2B_COLLECTIONS.orgMembers)
          .createIndex({ inviteTokenHash: 1 }, { sparse: true, background: true }),

        // Job postings (free publication forever)
        db
          .collection(B2B_COLLECTIONS.jobPostings)
          .createIndex({ orgId: 1, status: 1, updatedAt: -1 }, { background: true }),
        db
          .collection(B2B_COLLECTIONS.jobPostings)
          .createIndex({ status: 1, publishedAt: -1 }, { background: true }),
        db
          .collection(B2B_COLLECTIONS.jobPostings)
          .createIndex({ status: 1, country: 1, sector: 1 }, { background: true }),
        db
          .collection(B2B_COLLECTIONS.jobPostings)
          .createIndex({ deadlineAt: 1 }, { sparse: true, background: true }),

        // ATS Applications (tenant-isolated by orgId)
        db
          .collection(B2B_COLLECTIONS.atsApplications)
          .createIndex({ orgId: 1, jobId: 1, stage: 1 }, { background: true }),
        db
          .collection(B2B_COLLECTIONS.atsApplications)
          .createIndex({ orgId: 1, createdAt: -1 }, { background: true }),
        db
          .collection(B2B_COLLECTIONS.atsApplications)
          .createIndex({ candidateUid: 1, createdAt: -1 }, { sparse: true, background: true }),
        db
          .collection(B2B_COLLECTIONS.atsApplications)
          .createIndex(
            { jobId: 1, candidateUid: 1 },
            {
              unique: true,
              partialFilterExpression: { candidateUid: { $type: 'string' } },
              background: true,
            }
          ),

        // ATS internal notes (private to org members)
        db
          .collection(B2B_COLLECTIONS.atsNotes)
          .createIndex({ orgId: 1, applicationId: 1, createdAt: -1 }, { background: true }),

        // ATS interviews
        db
          .collection(B2B_COLLECTIONS.atsInterviews)
          .createIndex({ orgId: 1, scheduledAt: 1 }, { background: true }),
        db
          .collection(B2B_COLLECTIONS.atsInterviews)
          .createIndex({ orgId: 1, applicationId: 1 }, { background: true }),

        // Organization ATS subscriptions (Paystack, flexible config)
        db
          .collection(B2B_COLLECTIONS.orgSubscriptions)
          .createIndex({ orgId: 1 }, { unique: true, background: true }),
        db
          .collection(B2B_COLLECTIONS.orgSubscriptions)
          .createIndex({ status: 1, currentPeriodEnd: 1 }, { background: true }),
        db
          .collection(B2B_COLLECTIONS.orgSubscriptions)
          .createIndex({ paystackReference: 1 }, { sparse: true, background: true }),

        // Organization audit logs
        db
          .collection(B2B_COLLECTIONS.orgAuditLogs)
          .createIndex({ orgId: 1, createdAt: -1 }, { background: true }),
        db
          .collection(B2B_COLLECTIONS.orgAuditLogs)
          .createIndex({ actorUid: 1, createdAt: -1 }, { background: true }),

        // Future API keys & webhooks (M9)
        db
          .collection(B2B_COLLECTIONS.apiKeys)
          .createIndex({ orgId: 1, status: 1 }, { background: true }),
        db
          .collection(B2B_COLLECTIONS.apiKeys)
          .createIndex({ keyHash: 1 }, { unique: true, sparse: true, background: true }),
        db
          .collection(B2B_COLLECTIONS.webhookEndpoints)
          .createIndex({ orgId: 1, active: 1 }, { background: true }),
      ]);
      b2bIndexesReady = true;
      return true;
    } catch {
      b2bIndexesPromise = null;
      return false;
    }
  })();

  return b2bIndexesPromise;
}

/**
 * Direct pooled MongoDB handle for B2B/ATS modular collections.
 * Bypasses the legacy in-memory global snapshot for concurrency & scalability.
 */
export async function getDirectMongoDb(): Promise<Db | null> {
  const cfg = getMongoEnvConfig();
  if (!cfg.configured) return null;

  if (!cachedClientPromise || cachedUri !== cfg.uri) {
    cachedUri = cfg.uri;
    b2bIndexesReady = false;
    b2bIndexesPromise = null;
    const client = new MongoClient(cfg.uri, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });
    cachedClientPromise = client.connect().catch((err) => {
      cachedClientPromise = null;
      throw err;
    });
  }

  const connected = await cachedClientPromise;
  const db = connected.db(cfg.dbName);
  void ensureB2BIndexes(db);
  return db;
}
