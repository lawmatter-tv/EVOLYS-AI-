import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type {
  OrgAtsFeature,
  OrgMemberRecord,
  OrgPermission,
  OrgSubscriptionRecord,
} from '../../../src/types.js';
import { B2B_COLLECTIONS, sanitizeSafeId } from '../../db/collections.js';
import { getDirectMongoDb } from '../../db/mongo.js';
import { evaluateOrgEntitlement } from './entitlements.js';
import { hasOrgPermission } from './rbac.js';

export interface OrgRequestContext {
  orgId: string;
  membership: OrgMemberRecord;
  subscription: OrgSubscriptionRecord | null;
}

export interface EvolysRequestWithAuth extends Request {
  authUid?: string;
  orgContext?: OrgRequestContext;
}

/**
 * Loads and strictly verifies the authenticated user's active membership
 * in the requested organization (tenant isolation by orgId + authUid).
 */
export function createRequireOrgContext(
  requireBearerAuth: RequestHandler,
  orgIdSource: (req: Request) => unknown = (req) =>
    req.params?.orgId || req.headers['x-evolys-org-id']
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    requireBearerAuth(req, res, async () => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const uid = sanitizeSafeId(authReq.authUid);
        if (!uid) {
          res.status(401).json({ error: 'Authentification requise.' });
          return;
        }

        const orgId = sanitizeSafeId(orgIdSource(req));
        if (!orgId) {
          res.status(400).json({ error: 'Identifiant entreprise invalide.' });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({
            error: 'Base de données MongoDB non configurée pour l’espace entreprise.',
            code: 'MONGODB_UNAVAILABLE',
          });
          return;
        }

        const membership = await db
          .collection<OrgMemberRecord>(B2B_COLLECTIONS.orgMembers)
          .findOne({ orgId, uid, status: 'active' });

        if (!membership) {
          res.status(403).json({
            error: 'Accès refusé à cet espace entreprise.',
            code: 'ORG_ACCESS_DENIED',
          });
          return;
        }

        const subscription = await db
          .collection<OrgSubscriptionRecord>(B2B_COLLECTIONS.orgSubscriptions)
          .findOne({ orgId });

        authReq.orgContext = {
          orgId,
          membership,
          subscription: subscription || null,
        };
        next();
      } catch {
        res.status(500).json({
          error: 'Erreur interne lors de la vérification des droits entreprise.',
        });
      }
    });
  };
}

/**
 * Enforces an RBAC permission inside an already-verified orgContext.
 */
export function requireOrgPermission(permission: OrgPermission): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const authReq = req as EvolysRequestWithAuth;
    const ctx = authReq.orgContext;
    if (!ctx) {
      res.status(403).json({
        error: 'Contexte entreprise requis.',
        code: 'ORG_CONTEXT_MISSING',
      });
      return;
    }
    if (!hasOrgPermission(ctx.membership.role, permission, ctx.membership.permissions)) {
      res.status(403).json({
        error: 'Votre rôle ne permet pas d’effectuer cette action.',
        code: 'ORG_PERMISSION_DENIED',
        requiredPermission: permission,
      });
      return;
    }
    next();
  };
}

/**
 * Enforces free-vs-paid ATS entitlement checks.
 * Free job posting and basic viewing of received applications ALWAYS pass.
 */
export function requireOrgEntitlement(feature: OrgAtsFeature): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const authReq = req as EvolysRequestWithAuth;
    const ctx = authReq.orgContext;
    if (!ctx) {
      res.status(403).json({
        error: 'Contexte entreprise requis.',
        code: 'ORG_CONTEXT_MISSING',
      });
      return;
    }
    const decision = evaluateOrgEntitlement(ctx.subscription, feature);
    if (!decision.allowed) {
      res.status(402).json({
        error: decision.reason || 'Abonnement EVOLYS ATS requis pour cette fonctionnalité.',
        code: 'ATS_SUBSCRIPTION_REQUIRED',
        feature,
        subscriptionStatus: decision.effectiveStatus,
      });
      return;
    }
    next();
  };
}
