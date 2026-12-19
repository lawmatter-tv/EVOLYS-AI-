import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import type {
  AtsApplicationRecord,
  JobPostingRecord,
} from '../../../src/types.js';
import { B2B_COLLECTIONS, sanitizeSafeId } from '../../db/collections.js';
import { getDirectMongoDb } from '../../db/mongo.js';
import { recordOrgAuditLog } from '../core/auditLog.js';
import {
  createRequireOrgContext,
  requireOrgEntitlement,
  requireOrgPermission,
  type EvolysRequestWithAuth,
} from '../core/middleware.js';
import {
  generatePartnerApiKey,
  generateWebhookSecret,
  sanitizeApiKeyScopes,
  sanitizeWebhookEvents,
  sha256Hex,
  signWebhookPayload,
  validateWebhookUrl,
  verifyPublicHostResolvesSafely,
  type ApiKeyScope,
  type WebhookEventName,
} from './security.js';

export interface OrgApiKeyRecord {
  _id?: string;
  id: string;
  orgId: string;
  label: string;
  prefix: string;
  keyHash: string;
  scopes: ApiKeyScope[];
  status: 'active' | 'revoked';
  createdByUid: string;
  lastUsedAt?: string;
  createdAt: string;
  revokedAt?: string;
}

export interface OrgWebhookRecord {
  _id?: string;
  id: string;
  orgId: string;
  label: string;
  url: string;
  events: WebhookEventName[];
  signingSecret: string;
  active: boolean;
  createdByUid: string;
  lastDeliveryAt?: string;
  lastDeliveryStatus?: number;
  createdAt: string;
  updatedAt: string;
}

interface PartnerAuthRequest extends Request {
  partnerContext?: {
    orgId: string;
    keyId: string;
    scopes: ApiKeyScope[];
  };
}

export interface IntegrationsRouterDeps {
  requireBearerAuth: RequestHandler;
}

function publicKeyProjection(doc: OrgApiKeyRecord) {
  return {
    id: doc.id,
    orgId: doc.orgId,
    label: doc.label,
    prefix: doc.prefix,
    scopes: doc.scopes,
    status: doc.status,
    lastUsedAt: doc.lastUsedAt,
    createdAt: doc.createdAt,
    revokedAt: doc.revokedAt,
  };
}

function publicWebhookProjection(doc: OrgWebhookRecord) {
  return {
    id: doc.id,
    orgId: doc.orgId,
    label: doc.label,
    url: doc.url,
    events: doc.events,
    active: doc.active,
    lastDeliveryAt: doc.lastDeliveryAt,
    lastDeliveryStatus: doc.lastDeliveryStatus,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function requirePartnerApiKey(requiredScope: ApiKeyScope): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawHeader = req.headers['x-evolys-api-key'];
      const rawKey = typeof rawHeader === 'string' ? rawHeader.trim() : '';
      if (!rawKey || !rawKey.startsWith('ev_live_') || rawKey.length > 120) {
        res.status(401).json({ error: 'Clé API EVOLYS invalide ou manquante.' });
        return;
      }

      const db = await getDirectMongoDb();
      if (!db) {
        res.status(503).json({ error: 'Service temporairement indisponible.' });
        return;
      }

      const keyHash = sha256Hex(rawKey);
      const record = await db
        .collection<OrgApiKeyRecord>(B2B_COLLECTIONS.apiKeys)
        .findOne({ keyHash, status: 'active' });

      if (!record) {
        res.status(401).json({ error: 'Clé API invalide ou révoquée.' });
        return;
      }

      if (!record.scopes.includes(requiredScope)) {
        res.status(403).json({
          error: 'Cette clé API ne dispose pas de la permission requise.',
          requiredScope,
        });
        return;
      }

      await db
        .collection<OrgApiKeyRecord>(B2B_COLLECTIONS.apiKeys)
        .updateOne({ id: record.id }, { $set: { lastUsedAt: new Date().toISOString() } })
        .catch(() => null);

      (req as PartnerAuthRequest).partnerContext = {
        orgId: record.orgId,
        keyId: record.id,
        scopes: record.scopes,
      };
      next();
    } catch {
      res.status(500).json({ error: 'Erreur de vérification de la clé API.' });
    }
  };
}

/**
 * Module M7 — External HR Integrations (scoped hashed API keys, SSRF-safe outbound webhooks, partner v1 API).
 */
export function createIntegrationsRouter(deps: IntegrationsRouterDeps) {
  const router = express.Router();
  const requireOrgContext = createRequireOrgContext(deps.requireBearerAuth);

  // ---- API KEYS MANAGEMENT ----
  router.get(
    '/org/:orgId/integrations/api-keys',
    requireOrgContext,
    requireOrgPermission('integrations:manage'),
    requireOrgEntitlement('integrations:api'),
    async (req: Request, res: Response) => {
      try {
        const ctx = (req as EvolysRequestWithAuth).orgContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base MongoDB indisponible.' });
          return;
        }
        const docs = await db
          .collection<OrgApiKeyRecord>(B2B_COLLECTIONS.apiKeys)
          .find({ orgId: ctx.orgId })
          .sort({ createdAt: -1 })
          .limit(50)
          .toArray();
        res.json({ apiKeys: docs.map(publicKeyProjection) });
      } catch {
        res.status(500).json({ error: 'Impossible de charger les clés API.' });
      }
    }
  );

  router.post(
    '/org/:orgId/integrations/api-keys',
    requireOrgContext,
    requireOrgPermission('integrations:manage'),
    requireOrgEntitlement('integrations:api'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const label =
          typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 80) : '';
        if (!label) {
          res.status(400).json({ error: 'Veuillez nommer cette clé API.' });
          return;
        }
        const scopes = sanitizeApiKeyScopes(req.body?.scopes);

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base MongoDB indisponible.' });
          return;
        }

        const activeCount = await db
          .collection<OrgApiKeyRecord>(B2B_COLLECTIONS.apiKeys)
          .countDocuments({ orgId: ctx.orgId, status: 'active' });
        if (activeCount >= 20) {
          res.status(400).json({
            error: 'Limite atteinte (20 clés API actives maximum par entreprise).',
          });
          return;
        }

        const generated = generatePartnerApiKey();
        const id = `key_${crypto.randomBytes(10).toString('hex')}`;
        const doc: OrgApiKeyRecord = {
          _id: id,
          id,
          orgId: ctx.orgId,
          label,
          prefix: generated.prefix,
          keyHash: generated.keyHash,
          scopes,
          status: 'active',
          createdByUid: authReq.authUid || 'unknown',
          createdAt: new Date().toISOString(),
        };
        await db.collection<OrgApiKeyRecord>(B2B_COLLECTIONS.apiKeys).insertOne(doc);

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid || 'unknown',
          action: 'integration.api_key_created',
          resourceType: 'integration',
          resourceId: id,
          meta: { label, scopes, prefix: generated.prefix },
        });

        // Plaintext key returned ONCE upon creation only
        res.status(201).json({
          apiKey: publicKeyProjection(doc),
          plaintextKey: generated.plaintext,
        });
      } catch {
        res.status(500).json({ error: 'Impossible de créer la clé API.' });
      }
    }
  );

  router.delete(
    '/org/:orgId/integrations/api-keys/:keyId',
    requireOrgContext,
    requireOrgPermission('integrations:manage'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const keyId = sanitizeSafeId(req.params.keyId);
        if (!keyId) {
          res.status(400).json({ error: 'Identifiant de clé invalide.' });
          return;
        }
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base MongoDB indisponible.' });
          return;
        }
        const result = await db
          .collection<OrgApiKeyRecord>(B2B_COLLECTIONS.apiKeys)
          .updateOne(
            { id: keyId, orgId: ctx.orgId, status: 'active' },
            { $set: { status: 'revoked', revokedAt: new Date().toISOString() } }
          );
        if (result.matchedCount === 0) {
          res.status(404).json({ error: 'Clé API introuvable.' });
          return;
        }
        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid || 'unknown',
          action: 'integration.api_key_revoked',
          resourceType: 'integration',
          resourceId: keyId,
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ error: 'Impossible de révoquer la clé API.' });
      }
    }
  );

  // ---- OUTBOUND WEBHOOKS MANAGEMENT ----
  router.get(
    '/org/:orgId/integrations/webhooks',
    requireOrgContext,
    requireOrgPermission('integrations:manage'),
    requireOrgEntitlement('integrations:webhooks'),
    async (req: Request, res: Response) => {
      try {
        const ctx = (req as EvolysRequestWithAuth).orgContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base MongoDB indisponible.' });
          return;
        }
        const docs = await db
          .collection<OrgWebhookRecord>(B2B_COLLECTIONS.webhookEndpoints)
          .find({ orgId: ctx.orgId })
          .sort({ createdAt: -1 })
          .limit(30)
          .toArray();
        res.json({ webhooks: docs.map(publicWebhookProjection) });
      } catch {
        res.status(500).json({ error: 'Impossible de charger les webhooks.' });
      }
    }
  );

  router.post(
    '/org/:orgId/integrations/webhooks',
    requireOrgContext,
    requireOrgPermission('integrations:manage'),
    requireOrgEntitlement('integrations:webhooks'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const label =
          typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 80) : '';
        if (!label) {
          res.status(400).json({ error: 'Veuillez nommer ce webhook.' });
          return;
        }

        const validated = validateWebhookUrl(req.body?.url);
        if (!validated.ok) {
          res.status(400).json({ error: validated.error });
          return;
        }

        const events = sanitizeWebhookEvents(req.body?.events);
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base MongoDB indisponible.' });
          return;
        }

        const count = await db
          .collection<OrgWebhookRecord>(B2B_COLLECTIONS.webhookEndpoints)
          .countDocuments({ orgId: ctx.orgId });
        if (count >= 10) {
          res.status(400).json({
            error: 'Limite atteinte (10 webhooks maximum par entreprise).',
          });
          return;
        }

        const id = `wh_${crypto.randomBytes(10).toString('hex')}`;
        const secret = generateWebhookSecret();
        const nowIso = new Date().toISOString();
        const doc: OrgWebhookRecord = {
          _id: id,
          id,
          orgId: ctx.orgId,
          label,
          url: validated.url,
          events,
          signingSecret: secret,
          active: true,
          createdByUid: authReq.authUid || 'unknown',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await db.collection<OrgWebhookRecord>(B2B_COLLECTIONS.webhookEndpoints).insertOne(doc);

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid || 'unknown',
          action: 'integration.webhook_created',
          resourceType: 'integration',
          resourceId: id,
          meta: { label, events, host: validated.hostname },
        });

        // Signing secret returned ONCE upon creation only
        res.status(201).json({
          webhook: publicWebhookProjection(doc),
          signingSecret: secret,
        });
      } catch {
        res.status(500).json({ error: 'Impossible de créer le webhook.' });
      }
    }
  );

  router.patch(
    '/org/:orgId/integrations/webhooks/:webhookId',
    requireOrgContext,
    requireOrgPermission('integrations:manage'),
    requireOrgEntitlement('integrations:webhooks'),
    async (req: Request, res: Response) => {
      try {
        const ctx = (req as EvolysRequestWithAuth).orgContext!;
        const webhookId = sanitizeSafeId(req.params.webhookId);
        if (!webhookId) {
          res.status(400).json({ error: 'Identifiant webhook invalide.' });
          return;
        }
        const update: Partial<OrgWebhookRecord> = { updatedAt: new Date().toISOString() };
        if (typeof req.body?.active === 'boolean') update.active = req.body.active;
        if (Array.isArray(req.body?.events)) update.events = sanitizeWebhookEvents(req.body.events);

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base MongoDB indisponible.' });
          return;
        }
        const result = await db
          .collection<OrgWebhookRecord>(B2B_COLLECTIONS.webhookEndpoints)
          .findOneAndUpdate(
            { id: webhookId, orgId: ctx.orgId },
            { $set: update },
            { returnDocument: 'after' }
          );
        if (!result) {
          res.status(404).json({ error: 'Webhook introuvable.' });
          return;
        }
        res.json({ webhook: publicWebhookProjection(result) });
      } catch {
        res.status(500).json({ error: 'Impossible de mettre à jour le webhook.' });
      }
    }
  );

  router.delete(
    '/org/:orgId/integrations/webhooks/:webhookId',
    requireOrgContext,
    requireOrgPermission('integrations:manage'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const webhookId = sanitizeSafeId(req.params.webhookId);
        if (!webhookId) {
          res.status(400).json({ error: 'Identifiant webhook invalide.' });
          return;
        }
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base MongoDB indisponible.' });
          return;
        }
        const result = await db
          .collection<OrgWebhookRecord>(B2B_COLLECTIONS.webhookEndpoints)
          .deleteOne({ id: webhookId, orgId: ctx.orgId });
        if (result.deletedCount === 0) {
          res.status(404).json({ error: 'Webhook introuvable.' });
          return;
        }
        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid || 'unknown',
          action: 'integration.webhook_deleted',
          resourceType: 'integration',
          resourceId: webhookId,
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ error: 'Impossible de supprimer le webhook.' });
      }
    }
  );

  router.post(
    '/org/:orgId/integrations/webhooks/:webhookId/test',
    requireOrgContext,
    requireOrgPermission('integrations:manage'),
    requireOrgEntitlement('integrations:webhooks'),
    async (req: Request, res: Response) => {
      try {
        const ctx = (req as EvolysRequestWithAuth).orgContext!;
        const webhookId = sanitizeSafeId(req.params.webhookId);
        if (!webhookId) {
          res.status(400).json({ error: 'Identifiant webhook invalide.' });
          return;
        }
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base MongoDB indisponible.' });
          return;
        }
        const hook = await db
          .collection<OrgWebhookRecord>(B2B_COLLECTIONS.webhookEndpoints)
          .findOne({ id: webhookId, orgId: ctx.orgId });
        if (!hook) {
          res.status(404).json({ error: 'Webhook introuvable.' });
          return;
        }

        const validated = validateWebhookUrl(hook.url);
        if (!validated.ok) {
          res.status(400).json({ error: validated.error });
          return;
        }
        const dnsSafe = await verifyPublicHostResolvesSafely(validated.hostname);
        if (!dnsSafe) {
          res.status(400).json({
            error: 'La résolution DNS du webhook pointe vers une adresse non autorisée.',
          });
          return;
        }

        const ts = Math.floor(Date.now() / 1000);
        const payloadJson = JSON.stringify({
          id: `evt_ping_${crypto.randomBytes(6).toString('hex')}`,
          event: 'webhook.ping',
          orgId: ctx.orgId,
          createdAt: new Date().toISOString(),
        });
        const sigHeader = signWebhookPayload(payloadJson, hook.signingSecret, ts);

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const startedAt = Date.now();
        let statusCode = 0;
        let ok = false;
        try {
          const deliveryRes = await fetch(validated.url, {
            method: 'POST',
            redirect: 'manual', // Prevent SSRF redirect bypass
            headers: {
              'Content-Type': 'application/json',
              'X-Evolys-Event': 'webhook.ping',
              'X-Evolys-Signature-256': sigHeader,
              'User-Agent': 'EVOLYS-Webhooks/1.0',
            },
            body: payloadJson,
            signal: controller.signal,
          });
          statusCode = deliveryRes.status;
          ok = deliveryRes.ok;
        } catch {
          statusCode = 0;
          ok = false;
        } finally {
          clearTimeout(timeout);
        }

        const latencyMs = Date.now() - startedAt;
        await db
          .collection<OrgWebhookRecord>(B2B_COLLECTIONS.webhookEndpoints)
          .updateOne(
            { id: hook.id, orgId: ctx.orgId },
            {
              $set: {
                lastDeliveryAt: new Date().toISOString(),
                lastDeliveryStatus: statusCode,
                updatedAt: new Date().toISOString(),
              },
            }
          );

        res.json({ ok, statusCode, latencyMs });
      } catch {
        res.status(500).json({ error: 'Impossible d’envoyer le test webhook.' });
      }
    }
  );

  // ---- EXTERNAL HR PARTNER API (v1, API key scoped & tenant-isolated) ----
  router.get('/partner/v1/jobs', requirePartnerApiKey('jobs:read'), async (req: Request, res: Response) => {
    try {
      const pCtx = (req as PartnerAuthRequest).partnerContext!;
      const db = await getDirectMongoDb();
      if (!db) {
        res.status(503).json({ error: 'Base MongoDB indisponible.' });
        return;
      }
      const jobs = await db
        .collection<JobPostingRecord>(B2B_COLLECTIONS.jobPostings)
        .find(
          { orgId: pCtx.orgId },
          {
            projection: {
              _id: 0,
              id: 1,
              title: 1,
              status: 1,
              country: 1,
              location: 1,
              contractType: 1,
              publishedAt: 1,
              updatedAt: 1,
            },
          }
        )
        .sort({ updatedAt: -1 })
        .limit(100)
        .toArray();
      res.json({ orgId: pCtx.orgId, jobs });
    } catch {
      res.status(500).json({ error: 'Erreur interne.' });
    }
  });

  router.get(
    '/partner/v1/applications',
    requirePartnerApiKey('applications:read'),
    async (req: Request, res: Response) => {
      try {
        const pCtx = (req as PartnerAuthRequest).partnerContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base MongoDB indisponible.' });
          return;
        }
        const applications = await db
          .collection<AtsApplicationRecord>(B2B_COLLECTIONS.atsApplications)
          .find(
            { orgId: pCtx.orgId },
            {
              projection: {
                _id: 0,
                id: 1,
                jobId: 1,
                candidateName: 1,
                candidateEmail: 1,
                stage: 1,
                source: 1,
                'scoreBreakdown.overallScore': 1,
                createdAt: 1,
                updatedAt: 1,
              },
            }
          )
          .sort({ createdAt: -1 })
          .limit(200)
          .toArray();
        res.json({ orgId: pCtx.orgId, applications });
      } catch {
        res.status(500).json({ error: 'Erreur interne.' });
      }
    }
  );

  router.get(
    '/partner/v1/analytics',
    requirePartnerApiKey('ats:analytics_read'),
    async (req: Request, res: Response) => {
      try {
        const pCtx = (req as PartnerAuthRequest).partnerContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base MongoDB indisponible.' });
          return;
        }
        const [totalJobs, totalApplications] = await Promise.all([
          db.collection(B2B_COLLECTIONS.jobPostings).countDocuments({ orgId: pCtx.orgId }),
          db.collection(B2B_COLLECTIONS.atsApplications).countDocuments({ orgId: pCtx.orgId }),
        ]);
        res.json({
          orgId: pCtx.orgId,
          totalJobs,
          totalApplications,
          generatedAt: new Date().toISOString(),
        });
      } catch {
        res.status(500).json({ error: 'Erreur interne.' });
      }
    }
  );

  return router;
}
