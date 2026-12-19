import crypto from 'node:crypto';
import express, { type Request, type RequestHandler, type Response } from 'express';
import type {
  OrgAtsFeature,
  OrgSubscriptionRecord,
  OrganizationRecord,
} from '../../../src/types.js';
import { B2B_COLLECTIONS, sanitizeSafeId } from '../../db/collections.js';
import { getDirectMongoDb } from '../../db/mongo.js';
import { recordOrgAuditLog } from '../core/auditLog.js';
import {
  FREE_COMPANY_FEATURES,
  PAID_ATS_FEATURES,
  evaluateOrgEntitlement,
  isPaystackAtsEnforced,
} from '../core/entitlements.js';
import {
  createRequireOrgContext,
  requireOrgPermission,
  type EvolysRequestWithAuth,
} from '../core/middleware.js';
import {
  buildSafeCallbackUrl,
  computeMonthlyPeriod,
  extractOrgMetadataFromPaystack,
  getPaystackServerConfig,
  parsePaystackAtsPlans,
  sanitizePaystackCheckoutUrl,
  sanitizePaystackReference,
  verifyPaystackSignature,
} from './paystackPlans.js';

export interface OrgBillingRouterDeps {
  requireBearerAuth: RequestHandler;
}

interface PaystackApiResult {
  ok: boolean;
  status: number;
  data?: Record<string, unknown>;
  message?: string;
}

async function callPaystackApi(
  config: ReturnType<typeof getPaystackServerConfig>,
  method: 'GET' | 'POST',
  path: string,
  body?: Record<string, unknown>
): Promise<PaystackApiResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`${config.apiBaseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${config.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || json.status === false) {
      const message =
        typeof json.message === 'string' && json.message
          ? json.message.slice(0, 200)
          : `Paystack error (${res.status})`;
      return { ok: false, status: res.status, message };
    }
    const payload =
      json.data && typeof json.data === 'object'
        ? (json.data as Record<string, unknown>)
        : {};
    return { ok: true, status: res.status, data: payload };
  } catch {
    return { ok: false, status: 502, message: 'Connexion au prestataire Paystack impossible.' };
  } finally {
    clearTimeout(timeout);
  }
}

function buildPublicSubscriptionProjection(sub: OrgSubscriptionRecord | null) {
  if (!sub) return null;
  return {
    id: sub.id,
    orgId: sub.orgId,
    provider: sub.provider,
    planCode: sub.planCode,
    planLabel: sub.planLabel,
    status: sub.status,
    enabledFeatures: sub.enabledFeatures,
    currentPeriodStart: sub.currentPeriodStart,
    currentPeriodEnd: sub.currentPeriodEnd,
    gracePeriodEnd: sub.gracePeriodEnd,
    updatedAt: sub.updatedAt,
  };
}

function isValidEmail(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw.trim());
}

function getSafeRequestOrigin(req: Request): string | undefined {
  const envOrigin = (process.env.APP_URL || '').trim();
  if (envOrigin && !envOrigin.startsWith('MY_')) {
    return envOrigin;
  }
  const headerOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  return headerOrigin;
}

/**
 * Module M5 — Flexible monthly ATS billing via Paystack.
 * - Zero hardcoded prices or plans (strictly read from server env)
 * - Free job posting & basic viewing of received applications ALWAYS remain open
 * - Strict tenant isolation (metadata.orgId === ctx.orgId)
 * - Timing-safe HMAC-SHA512 webhook verification + server-side transaction verify
 */
export function createOrgBillingRouter(deps: OrgBillingRouterDeps) {
  const router = express.Router();
  const requireOrgContext = createRequireOrgContext(deps.requireBearerAuth);

  // GET /api/org/:orgId/billing/status
  router.get(
    '/org/:orgId/billing/status',
    requireOrgContext,
    requireOrgPermission('org:billing_read'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const ps = getPaystackServerConfig();
        const availablePlans = parsePaystackAtsPlans();
        const billingEnforced = isPaystackAtsEnforced();

        const featuresPreview: Array<{ feature: OrgAtsFeature; allowed: boolean; isFree: boolean }> = [];
        for (const f of FREE_COMPANY_FEATURES) {
          const decision = evaluateOrgEntitlement(ctx.subscription, f);
          featuresPreview.push({ feature: f, allowed: decision.allowed, isFree: true });
        }
        for (const f of PAID_ATS_FEATURES) {
          const decision = evaluateOrgEntitlement(ctx.subscription, f);
          featuresPreview.push({ feature: f, allowed: decision.allowed, isFree: false });
        }

        const effectiveDecision = evaluateOrgEntitlement(
          ctx.subscription,
          'ats:explainable_matching'
        );

        res.json({
          provider: 'paystack',
          environment: ps.environment,
          paystackConfigured: ps.configured,
          plansConfigured: availablePlans.length > 0,
          billingEnforced,
          freeFeaturesPreserved: true,
          availablePlans,
          subscription: buildPublicSubscriptionProjection(ctx.subscription),
          effectiveStatus: effectiveDecision.effectiveStatus,
          atsAccessAllowed: effectiveDecision.allowed,
          entitlementsPreview: featuresPreview,
        });
      } catch {
        res.status(500).json({
          error: 'Impossible de charger l’état de l’abonnement ATS.',
        });
      }
    }
  );

  // POST /api/org/:orgId/billing/checkout
  router.post(
    '/org/:orgId/billing/checkout',
    requireOrgContext,
    requireOrgPermission('org:billing_manage'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const ps = getPaystackServerConfig();
        if (!ps.configured) {
          res.status(503).json({
            error: 'Paystack n’est pas encore configuré sur ce serveur.',
            code: 'PAYSTACK_NOT_CONFIGURED',
          });
          return;
        }

        const availablePlans = parsePaystackAtsPlans();
        if (availablePlans.length === 0) {
          res.status(503).json({
            error: 'Aucun plan mensuel EVOLYS ATS n’est encore configuré.',
            code: 'ATS_PLANS_NOT_CONFIGURED',
          });
          return;
        }

        const requestedPlanCode =
          typeof req.body?.planCode === 'string' ? req.body.planCode.trim() : '';
        const selectedPlan = availablePlans.find((p) => p.planCode === requestedPlanCode);
        if (!selectedPlan) {
          res.status(400).json({
            error: 'Formule ATS invalide ou non disponible.',
            code: 'INVALID_PLAN_CODE',
          });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base de données MongoDB indisponible.' });
          return;
        }

        const org = await db
          .collection<OrganizationRecord>(B2B_COLLECTIONS.organizations)
          .findOne({ id: ctx.orgId }, { projection: { _id: 0, businessEmail: 1, legalName: 1 } });

        const payerEmail = isValidEmail(req.body?.email)
          ? req.body.email.trim().toLowerCase()
          : isValidEmail(org?.businessEmail)
            ? org!.businessEmail.trim().toLowerCase()
            : '';

        if (!payerEmail) {
          res.status(400).json({
            error: 'Une adresse e-mail professionnelle valide est requise pour initialiser le paiement.',
          });
          return;
        }

        const reference = `ev_ats_${ctx.orgId.slice(-8)}_${Date.now()}_${crypto
          .randomBytes(4)
          .toString('hex')}`;

        // Server-authoritative payload: NEVER trusts client-supplied price or amount
        const initBody: Record<string, unknown> = {
          email: payerEmail,
          reference,
          plan: selectedPlan.planCode,
          metadata: {
            scope: 'org_ats',
            orgId: ctx.orgId,
            planCode: selectedPlan.planCode,
            actorUid: authReq.authUid,
          },
        };
        if (selectedPlan.amountMinor) {
          initBody.amount = selectedPlan.amountMinor;
        }
        if (selectedPlan.currency) {
          initBody.currency = selectedPlan.currency;
        }
        const callbackUrl = buildSafeCallbackUrl(getSafeRequestOrigin(req), ctx.orgId);
        if (callbackUrl) {
          initBody.callback_url = callbackUrl;
        }

        const psRes = await callPaystackApi(ps, 'POST', '/transaction/initialize', initBody);
        if (!psRes.ok || !psRes.data) {
          res.status(502).json({
            error: psRes.message || 'Impossible d’initialiser le paiement Paystack.',
          });
          return;
        }

        const safeUrl = sanitizePaystackCheckoutUrl(psRes.data.authorization_url);
        const returnedRef = sanitizePaystackReference(psRes.data.reference) || reference;
        if (!safeUrl) {
          res.status(502).json({
            error: 'URL de paiement Paystack invalide.',
          });
          return;
        }

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid || 'unknown',
          action: 'subscription.checkout_initiated',
          resourceType: 'subscription',
          resourceId: returnedRef,
          meta: {
            planCode: selectedPlan.planCode,
            environment: ps.environment,
          },
        });

        res.status(201).json({
          authorizationUrl: safeUrl,
          reference: returnedRef,
          planCode: selectedPlan.planCode,
          planLabel: selectedPlan.label,
        });
      } catch {
        res.status(500).json({
          error: 'Erreur interne lors de l’initialisation du paiement ATS.',
        });
      }
    }
  );

  // POST /api/org/:orgId/billing/verify
  router.post(
    '/org/:orgId/billing/verify',
    requireOrgContext,
    requireOrgPermission('org:billing_manage'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const ps = getPaystackServerConfig();
        if (!ps.configured) {
          res.status(503).json({
            error: 'Paystack n’est pas encore configuré sur ce serveur.',
            code: 'PAYSTACK_NOT_CONFIGURED',
          });
          return;
        }

        const reference = sanitizePaystackReference(req.body?.reference);
        if (!reference) {
          res.status(400).json({
            error: 'Référence de paiement Paystack invalide.',
          });
          return;
        }

        const verifyRes = await callPaystackApi(
          ps,
          'GET',
          `/transaction/verify/${encodeURIComponent(reference)}`
        );
        if (!verifyRes.ok || !verifyRes.data) {
          res.status(502).json({
            error: verifyRes.message || 'Vérification Paystack impossible.',
          });
          return;
        }

        const txData = verifyRes.data;
        if (txData.status !== 'success') {
          res.status(402).json({
            error: 'Cette transaction Paystack n’est pas confirmée comme réussie.',
            code: 'PAYMENT_NOT_CONFIRMED',
            status: typeof txData.status === 'string' ? txData.status : 'unknown',
          });
          return;
        }

        const meta = extractOrgMetadataFromPaystack(txData);
        if (!meta || meta.orgId !== ctx.orgId) {
          res.status(403).json({
            error: 'Cette référence de paiement ne correspond pas à votre entreprise.',
            code: 'TENANT_PAYMENT_MISMATCH',
          });
          return;
        }

        const availablePlans = parsePaystackAtsPlans();
        const plan = availablePlans.find((p) => p.planCode === meta.planCode);
        const paidAt = typeof txData.paid_at === 'string' ? txData.paid_at : undefined;
        const period = computeMonthlyPeriod(paidAt, 5);
        const nowIso = new Date().toISOString();

        const customerObj =
          txData.customer && typeof txData.customer === 'object'
            ? (txData.customer as Record<string, unknown>)
            : null;
        const customerCode =
          customerObj && typeof customerObj.customer_code === 'string'
            ? customerObj.customer_code
            : undefined;
        const subObj =
          txData.plan_object && typeof txData.plan_object === 'object'
            ? (txData.plan_object as Record<string, unknown>)
            : null;
        const planLabel =
          plan?.label ||
          (subObj && typeof subObj.name === 'string' ? subObj.name.slice(0, 80) : undefined);

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base de données MongoDB indisponible.' });
          return;
        }

        const subId = `sub_${ctx.orgId}`;
        const setFields: Partial<OrgSubscriptionRecord> = {
          id: subId,
          orgId: ctx.orgId,
          provider: 'paystack',
          planCode: meta.planCode,
          planLabel,
          status: 'active',
          enabledFeatures: plan?.enabledFeatures,
          currentPeriodStart: period.currentPeriodStart,
          currentPeriodEnd: period.currentPeriodEnd,
          gracePeriodEnd: period.gracePeriodEnd,
          paystackCustomerCode: customerCode,
          paystackReference: reference,
          updatedAt: nowIso,
        };

        await db
          .collection<OrgSubscriptionRecord & { _id: string }>(B2B_COLLECTIONS.orgSubscriptions)
          .updateOne(
            { orgId: ctx.orgId },
            {
              $set: setFields,
              $setOnInsert: { _id: subId },
            },
            { upsert: true }
          );

        const updated = await db
          .collection<OrgSubscriptionRecord>(B2B_COLLECTIONS.orgSubscriptions)
          .findOne({ orgId: ctx.orgId });

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid || 'unknown',
          action: 'subscription.activated',
          resourceType: 'subscription',
          resourceId: reference,
          meta: {
            planCode: meta.planCode,
            currentPeriodEnd: period.currentPeriodEnd,
          },
        });

        res.json({
          subscription: buildPublicSubscriptionProjection(updated),
          verified: true,
        });
      } catch {
        res.status(500).json({
          error: 'Erreur interne lors de la vérification du paiement.',
        });
      }
    }
  );

  // POST /api/org/:orgId/billing/cancel
  router.post(
    '/org/:orgId/billing/cancel',
    requireOrgContext,
    requireOrgPermission('org:billing_manage'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'Base de données MongoDB indisponible.' });
          return;
        }

        const existing = await db
          .collection<OrgSubscriptionRecord>(B2B_COLLECTIONS.orgSubscriptions)
          .findOne({ orgId: ctx.orgId });

        if (!existing || existing.status === 'none') {
          res.status(404).json({
            error: 'Aucun abonnement ATS actif à annuler.',
          });
          return;
        }

        const nowIso = new Date().toISOString();
        await db
          .collection<OrgSubscriptionRecord>(B2B_COLLECTIONS.orgSubscriptions)
          .updateOne(
            { orgId: ctx.orgId },
            {
              $set: {
                status: 'canceled',
                updatedAt: nowIso,
              },
            }
          );

        const updated = await db
          .collection<OrgSubscriptionRecord>(B2B_COLLECTIONS.orgSubscriptions)
          .findOne({ orgId: ctx.orgId });

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid || 'unknown',
          action: 'subscription.canceled',
          resourceType: 'subscription',
          resourceId: existing.id,
          meta: {
            previousStatus: existing.status,
            freeFeaturesPreserved: true,
          },
        });

        res.json({
          subscription: buildPublicSubscriptionProjection(updated),
          freeFeaturesPreserved: true,
        });
      } catch {
        res.status(500).json({
          error: 'Impossible d’annuler l’abonnement ATS pour le moment.',
        });
      }
    }
  );

  // POST /api/billing/paystack-org-webhook (public, HMAC-SHA512 verified, exempt from rate limiter)
  router.post('/billing/paystack-org-webhook', async (req: Request, res: Response) => {
    try {
      const ps = getPaystackServerConfig();
      if (!ps.configured) {
        res.status(503).json({ error: 'Webhook non configuré.' });
        return;
      }

      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
      const sigHeader =
        typeof req.headers['x-paystack-signature'] === 'string'
          ? req.headers['x-paystack-signature']
          : '';

      if (!verifyPaystackSignature(rawBody, sigHeader, ps.secretKey)) {
        res.status(401).json({ error: 'Signature webhook invalide.' });
        return;
      }

      const eventType = typeof req.body?.event === 'string' ? req.body.event.trim() : '';
      const eventData =
        req.body?.data && typeof req.body.data === 'object'
          ? (req.body.data as Record<string, unknown>)
          : null;

      if (!eventData) {
        res.status(200).json({ received: true, ignored: true });
        return;
      }

      const meta = extractOrgMetadataFromPaystack(eventData);
      if (!meta) {
        // Ignore events unrelated to org ATS subscriptions cleanly
        res.status(200).json({ received: true, ignored: true });
        return;
      }

      const db = await getDirectMongoDb();
      if (!db) {
        res.status(503).json({ error: 'Base de données temporairement indisponible.' });
        return;
      }

      const orgExists = await db
        .collection<OrganizationRecord>(B2B_COLLECTIONS.organizations)
        .findOne({ id: meta.orgId }, { projection: { _id: 0, id: 1 } });
      if (!orgExists) {
        res.status(200).json({ received: true, ignored: true });
        return;
      }

      const availablePlans = parsePaystackAtsPlans();
      const matchedPlan = availablePlans.find((p) => p.planCode === meta.planCode);
      const nowIso = new Date().toISOString();
      const subId = `sub_${meta.orgId}`;

      if (eventType === 'charge.success') {
        const ref = sanitizePaystackReference(eventData.reference);
        if (ref) {
          // Defense in depth: double-verify transaction directly with Paystack API
          const verified = await callPaystackApi(
            ps,
            'GET',
            `/transaction/verify/${encodeURIComponent(ref)}`
          );
          if (!verified.ok || verified.data?.status !== 'success') {
            res.status(200).json({ received: true, verified: false });
            return;
          }
          const verifiedMeta = extractOrgMetadataFromPaystack(verified.data);
          if (!verifiedMeta || verifiedMeta.orgId !== meta.orgId) {
            res.status(200).json({ received: true, ignored: true });
            return;
          }
        }

        const paidAt = typeof eventData.paid_at === 'string' ? eventData.paid_at : undefined;
        const period = computeMonthlyPeriod(paidAt, 5);
        const customerObj =
          eventData.customer && typeof eventData.customer === 'object'
            ? (eventData.customer as Record<string, unknown>)
            : null;
        const customerCode =
          customerObj && typeof customerObj.customer_code === 'string'
            ? customerObj.customer_code
            : undefined;

        await db
          .collection<OrgSubscriptionRecord & { _id: string }>(B2B_COLLECTIONS.orgSubscriptions)
          .updateOne(
            { orgId: meta.orgId },
            {
              $set: {
                id: subId,
                orgId: meta.orgId,
                provider: 'paystack',
                planCode: meta.planCode,
                planLabel: matchedPlan?.label,
                status: 'active',
                enabledFeatures: matchedPlan?.enabledFeatures,
                currentPeriodStart: period.currentPeriodStart,
                currentPeriodEnd: period.currentPeriodEnd,
                gracePeriodEnd: period.gracePeriodEnd,
                paystackCustomerCode: customerCode,
                paystackReference: ref || undefined,
                updatedAt: nowIso,
              },
              $setOnInsert: { _id: subId },
            },
            { upsert: true }
          );

        await recordOrgAuditLog(db, {
          orgId: meta.orgId,
          actorUid: 'paystack_webhook',
          action: 'subscription.webhook_charge_success',
          resourceType: 'subscription',
          resourceId: ref || subId,
          meta: { planCode: meta.planCode, currentPeriodEnd: period.currentPeriodEnd },
        });
      } else if (eventType === 'invoice.payment_failed') {
        const graceEnd = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
        await db
          .collection<OrgSubscriptionRecord>(B2B_COLLECTIONS.orgSubscriptions)
          .updateOne(
            { orgId: meta.orgId },
            {
              $set: {
                status: 'past_due',
                gracePeriodEnd: graceEnd,
                updatedAt: nowIso,
              },
            }
          );

        await recordOrgAuditLog(db, {
          orgId: meta.orgId,
          actorUid: 'paystack_webhook',
          action: 'subscription.webhook_payment_failed',
          resourceType: 'subscription',
          resourceId: subId,
          meta: { gracePeriodEnd: graceEnd },
        });
      } else if (eventType === 'subscription.disable') {
        const subCode =
          typeof eventData.subscription_code === 'string'
            ? sanitizeSafeId(eventData.subscription_code) || undefined
            : undefined;
        await db
          .collection<OrgSubscriptionRecord>(B2B_COLLECTIONS.orgSubscriptions)
          .updateOne(
            { orgId: meta.orgId },
            {
              $set: {
                status: 'canceled',
                paystackSubscriptionCode: subCode,
                updatedAt: nowIso,
              },
            }
          );

        await recordOrgAuditLog(db, {
          orgId: meta.orgId,
          actorUid: 'paystack_webhook',
          action: 'subscription.webhook_disabled',
          resourceType: 'subscription',
          resourceId: subCode || subId,
        });
      }

      res.status(200).json({ received: true });
    } catch {
      res.status(500).json({ error: 'Erreur lors du traitement du webhook.' });
    }
  });

  return router;
}
