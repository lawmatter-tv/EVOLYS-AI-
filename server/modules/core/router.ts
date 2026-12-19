import express, { type Request, type RequestHandler, type Response } from 'express';
import type { OrgMemberRecord, OrganizationRecord } from '../../../src/types.js';
import { B2B_COLLECTIONS, sanitizeSafeId } from '../../db/collections.js';
import { getDirectMongoDb, getMongoEnvConfig, isB2BIndexesReady } from '../../db/mongo.js';
import { isPaystackAtsPricingConfigured } from './entitlements.js';
import type { EvolysRequestWithAuth } from './middleware.js';

export interface PlatformCoreRouterDeps {
  requireBearerAuth: RequestHandler;
  appVersion: string;
}

/**
 * Modular Express router introduced in Module M1.
 * Exposes read-only platform readiness & authenticated org membership lookup.
 */
export function createPlatformCoreRouter(deps: PlatformCoreRouterDeps) {
  const router = express.Router();

  // Public capabilities check — zero secrets or URIs exposed
  router.get('/platform/health', async (_req: Request, res: Response) => {
    const mongoCfg = getMongoEnvConfig();
    if (mongoCfg.configured && !isB2BIndexesReady()) {
      await getDirectMongoDb().catch(() => null);
    }
    res.json({
      status: 'ok',
      version: deps.appVersion,
      stack: 'react-vite-express',
      mongodbConfigured: mongoCfg.configured,
      b2bIndexesReady: isB2BIndexesReady(),
      billingProvider: 'paystack',
      atsPricingConfigured: isPaystackAtsPricingConfigured(),
      freeJobPostingEnabled: true,
      modules: {
        m1Core: 'ready',
        m2OrganizationsRbac: 'ready',
        m3FreeJobPostings: 'ready',
        m4NativeAts: 'ready',
        m5PaystackAtsBilling: 'ready',
        m6EmailOAuth: 'ready',
        m7HrIntegrations: 'ready',
        m8SeasonalAnimations: 'ready',
      },
    });
  });

  // Returns the authenticated user's company memberships (empty array for candidate-only accounts)
  router.get('/org/me/memberships', deps.requireBearerAuth, async (req: Request, res: Response) => {
    try {
      const authReq = req as EvolysRequestWithAuth;
      const uid = sanitizeSafeId(authReq.authUid);
      if (!uid) {
        res.status(401).json({ error: 'Authentification requise.' });
        return;
      }

      const db = await getDirectMongoDb();
      if (!db) {
        res.json({
          memberships: [],
          storageConfigured: false,
        });
        return;
      }

      const memberships = await db
        .collection<OrgMemberRecord>(B2B_COLLECTIONS.orgMembers)
        .find({ uid, status: 'active' })
        .sort({ joinedAt: -1 })
        .limit(50)
        .toArray();

      if (memberships.length === 0) {
        res.json({
          memberships: [],
          storageConfigured: true,
        });
        return;
      }

      const orgIds = memberships.map((m) => m.orgId);
      const orgs = await db
        .collection<OrganizationRecord>(B2B_COLLECTIONS.organizations)
        .find(
          { id: { $in: orgIds } },
          {
            projection: {
              _id: 0,
              id: 1,
              legalName: 1,
              tradeName: 1,
              slug: 1,
              sector: 1,
              country: 1,
              logoUrl: 1,
              verificationStatus: 1,
              status: 1,
            },
          }
        )
        .toArray();

      const orgMap = new Map(orgs.map((o) => [o.id, o]));
      res.json({
        storageConfigured: true,
        memberships: memberships.map((m) => ({
          orgId: m.orgId,
          role: m.role,
          status: m.status,
          joinedAt: m.joinedAt,
          organization: orgMap.get(m.orgId) || null,
        })),
      });
    } catch {
      res.status(500).json({
        error: 'Impossible de charger vos espaces entreprise pour le moment.',
      });
    }
  });

  return router;
}
