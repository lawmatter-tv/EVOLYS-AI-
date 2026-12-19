import crypto from 'node:crypto';
import express, { type Request, type RequestHandler, type Response } from 'express';
import type {
  OrgAuditLogRecord,
  OrgMemberRecord,
  OrganizationRecord,
} from '../../../src/types.js';
import { B2B_COLLECTIONS, sanitizeSafeId } from '../../db/collections.js';
import { getDirectMongoDb } from '../../db/mongo.js';
import { recordOrgAuditLog } from '../core/auditLog.js';
import {
  createRequireOrgContext,
  requireOrgPermission,
  type EvolysRequestWithAuth,
} from '../core/middleware.js';
import {
  canAssignOrgRole,
  isValidOrgRole,
  ORG_ROLE_PERMISSIONS,
} from '../core/rbac.js';
import {
  generateInviteToken,
  hashInviteToken,
  isValidBusinessEmail,
  isValidVerificationDecision,
  sanitizeMemberView,
  sanitizeOrgView,
  slugifyOrgName,
  validateCreateOrgInput,
  validateUpdateOrgInput,
} from './service.js';

export interface OrganizationsRouterDeps {
  requireBearerAuth: RequestHandler;
  requireAdminAuth: RequestHandler;
}

export function createOrganizationsRouter(deps: OrganizationsRouterDeps) {
  const router = express.Router();
  const requireOrgContext = createRequireOrgContext(deps.requireBearerAuth);

  // Create a new company organization (caller keeps their Candidate account intact)
  router.post('/org', deps.requireBearerAuth, async (req: Request, res: Response) => {
    try {
      const authReq = req as EvolysRequestWithAuth;
      const uid = sanitizeSafeId(authReq.authUid);
      if (!uid) {
        res.status(401).json({ error: 'Authentification requise.' });
        return;
      }

      let fields;
      try {
        fields = validateCreateOrgInput(req.body);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Données invalides.' });
        return;
      }

      const db = await getDirectMongoDb();
      if (!db) {
        res.status(503).json({
          error: 'Base de données MongoDB non configurée pour créer un espace entreprise.',
          code: 'MONGODB_UNAVAILABLE',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const orgId = `org_${crypto.randomBytes(8).toString('hex')}`;
      const baseSlug = slugifyOrgName(fields.tradeName || fields.legalName);
      const existingSlug = await db
        .collection(B2B_COLLECTIONS.organizations)
        .findOne({ slug: baseSlug }, { projection: { _id: 1 } });
      const slug = existingSlug ? `${baseSlug}-${crypto.randomBytes(2).toString('hex')}` : baseSlug;

      const orgDoc: OrganizationRecord & { _id: string } = {
        _id: orgId,
        id: orgId,
        slug,
        ownerUid: uid,
        ...fields,
        verificationStatus: 'pending',
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const memberId = `mem_${crypto.randomBytes(8).toString('hex')}`;
      const ownerMember: OrgMemberRecord & { _id: string } = {
        _id: memberId,
        id: memberId,
        orgId,
        uid,
        email: fields.businessEmail,
        role: 'owner',
        status: 'active',
        joinedAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await db
        .collection<OrganizationRecord & { _id: string }>(B2B_COLLECTIONS.organizations)
        .insertOne(orgDoc);
      await db
        .collection<OrgMemberRecord & { _id: string }>(B2B_COLLECTIONS.orgMembers)
        .insertOne(ownerMember);

      await recordOrgAuditLog(db, {
        orgId,
        actorUid: uid,
        action: 'organization.created',
        resourceType: 'organization',
        resourceId: orgId,
        meta: { legalName: fields.legalName, sector: fields.sector, country: fields.country },
      });

      res.status(201).json({
        organization: sanitizeOrgView(orgDoc),
        membership: sanitizeMemberView(ownerMember),
      });
    } catch {
      res.status(500).json({ error: 'Impossible de créer l’espace entreprise pour le moment.' });
    }
  });

  // Accept an organization team invitation using its one-time token
  router.post(
    '/org/invitations/accept',
    deps.requireBearerAuth,
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const uid = sanitizeSafeId(authReq.authUid);
        if (!uid) {
          res.status(401).json({ error: 'Authentification requise.' });
          return;
        }

        const rawToken =
          typeof req.body?.token === 'string' ? req.body.token.trim() : '';
        if (!rawToken || rawToken.length < 16 || rawToken.length > 128) {
          res.status(400).json({ error: 'Code d’invitation invalide.' });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({
            error: 'Base de données MongoDB non configurée.',
            code: 'MONGODB_UNAVAILABLE',
          });
          return;
        }

        const tokenHash = hashInviteToken(rawToken);
        const membersCol = db.collection<OrgMemberRecord & { _id: string }>(
          B2B_COLLECTIONS.orgMembers
        );
        const invite = await membersCol.findOne({ inviteTokenHash: tokenHash, status: 'invited' });
        if (!invite) {
          res.status(404).json({ error: 'Invitation introuvable, expirée ou déjà utilisée.' });
          return;
        }

        // Prevent duplicate membership in same organization
        const existingActive = await membersCol.findOne({
          orgId: invite.orgId,
          uid,
          status: 'active',
        });
        if (existingActive) {
          res.status(409).json({
            error: 'Vous faites déjà partie de cet espace entreprise.',
            orgId: invite.orgId,
          });
          return;
        }

        const nowIso = new Date().toISOString();
        await membersCol.updateOne(
          { _id: invite._id, status: 'invited' },
          {
            $set: {
              uid,
              status: 'active',
              joinedAt: nowIso,
              updatedAt: nowIso,
            },
            $unset: { inviteTokenHash: '' },
          }
        );

        const updated = await membersCol.findOne({ _id: invite._id });
        const org = await db
          .collection<OrganizationRecord & { _id: string }>(B2B_COLLECTIONS.organizations)
          .findOne({ id: invite.orgId });

        await recordOrgAuditLog(db, {
          orgId: invite.orgId,
          actorUid: uid,
          action: 'member.joined',
          resourceType: 'member',
          resourceId: invite.id,
          meta: { role: invite.role },
        });

        res.json({
          membership: updated ? sanitizeMemberView(updated) : null,
          organization: org ? sanitizeOrgView(org) : null,
        });
      } catch {
        res.status(500).json({ error: 'Impossible d’accepter cette invitation pour le moment.' });
      }
    }
  );

  // Get organization workspace details & caller's effective RBAC permissions
  router.get(
    '/org/:orgId',
    requireOrgContext,
    requireOrgPermission('org:read'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }
        const org = await db
          .collection<OrganizationRecord & { _id: string }>(B2B_COLLECTIONS.organizations)
          .findOne({ id: ctx.orgId });
        if (!org) {
          res.status(404).json({ error: 'Entreprise introuvable.' });
          return;
        }
        const effectivePermissions = ORG_ROLE_PERMISSIONS[ctx.membership.role] || [];
        res.json({
          organization: sanitizeOrgView(org),
          membership: sanitizeMemberView(ctx.membership),
          permissions: effectivePermissions,
          entitlements: {
            freeJobPostingEnabled: true,
            atsSubscriptionStatus: ctx.subscription?.status || 'none',
            currentPeriodEnd: ctx.subscription?.currentPeriodEnd || null,
          },
        });
      } catch {
        res.status(500).json({ error: 'Erreur lors du chargement de l’espace entreprise.' });
      }
    }
  );

  // Update organization profile details
  router.patch(
    '/org/:orgId',
    requireOrgContext,
    requireOrgPermission('org:update'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        let patch;
        try {
          patch = validateUpdateOrgInput(req.body);
        } catch (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'Données invalides.' });
          return;
        }
        if (Object.keys(patch).length === 0) {
          res.status(400).json({ error: 'Aucune modification fournie.' });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const nowIso = new Date().toISOString();
        const orgsCol = db.collection<OrganizationRecord & { _id: string }>(
          B2B_COLLECTIONS.organizations
        );
        await orgsCol.updateOne(
          { id: ctx.orgId },
          { $set: { ...patch, updatedAt: nowIso } }
        );
        const updated = await orgsCol.findOne({ id: ctx.orgId });

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'organization.updated',
          resourceType: 'organization',
          resourceId: ctx.orgId,
          meta: { fields: Object.keys(patch) },
        });

        res.json({
          organization: updated ? sanitizeOrgView(updated) : null,
        });
      } catch {
        res.status(500).json({ error: 'Erreur lors de la mise à jour de l’entreprise.' });
      }
    }
  );

  // Submit company verification details (moves status to under_review)
  router.post(
    '/org/:orgId/verification/submit',
    requireOrgContext,
    requireOrgPermission('org:verify_submit'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const note =
          typeof req.body?.note === 'string'
            ? req.body.note.replace(/[\0\r]/g, '').trim().slice(0, 600)
            : '';

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const orgsCol = db.collection<OrganizationRecord & { _id: string }>(
          B2B_COLLECTIONS.organizations
        );
        const current = await orgsCol.findOne({ id: ctx.orgId });
        if (!current) {
          res.status(404).json({ error: 'Entreprise introuvable.' });
          return;
        }
        if (current.verificationStatus === 'verified') {
          res.json({ organization: sanitizeOrgView(current) });
          return;
        }

        const nowIso = new Date().toISOString();
        await orgsCol.updateOne(
          { id: ctx.orgId },
          {
            $set: {
              verificationStatus: 'under_review',
              verificationNote: note || current.verificationNote || undefined,
              updatedAt: nowIso,
            },
          }
        );
        const updated = await orgsCol.findOne({ id: ctx.orgId });

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'organization.verification_submitted',
          resourceType: 'organization',
          resourceId: ctx.orgId,
          meta: { hasNote: Boolean(note) },
        });

        res.json({ organization: updated ? sanitizeOrgView(updated) : null });
      } catch {
        res.status(500).json({ error: 'Impossible de soumettre la demande de vérification.' });
      }
    }
  );

  // List organization members & pending invitations
  router.get(
    '/org/:orgId/members',
    requireOrgContext,
    requireOrgPermission('members:read'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const members = await db
          .collection<OrgMemberRecord & { _id: string }>(B2B_COLLECTIONS.orgMembers)
          .find({ orgId: ctx.orgId, status: { $in: ['active', 'invited', 'suspended'] } })
          .sort({ createdAt: 1 })
          .limit(200)
          .toArray();

        res.json({ members: members.map(sanitizeMemberView) });
      } catch {
        res.status(500).json({ error: 'Impossible de charger les membres de l’équipe.' });
      }
    }
  );

  // Invite a collaborator with a specific RBAC role (returns one-time token)
  router.post(
    '/org/:orgId/members/invite',
    requireOrgContext,
    requireOrgPermission('members:invite'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const email =
          typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const roleRaw = req.body?.role;

        if (!isValidBusinessEmail(email)) {
          res.status(400).json({ error: 'Adresse e-mail du collaborateur invalide.' });
          return;
        }
        if (!isValidOrgRole(roleRaw)) {
          res.status(400).json({ error: 'Rôle invalide.' });
          return;
        }
        if (!canAssignOrgRole(ctx.membership.role, roleRaw)) {
          res.status(403).json({
            error: 'Votre rôle ne vous permet pas d’inviter un membre avec ce niveau de droits.',
          });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const membersCol = db.collection<OrgMemberRecord & { _id: string }>(
          B2B_COLLECTIONS.orgMembers
        );
        const dup = await membersCol.findOne({
          orgId: ctx.orgId,
          email,
          status: { $in: ['active', 'invited'] },
        });
        if (dup) {
          res.status(409).json({
            error: 'Cette adresse e-mail est déjà membre ou invitée dans cet espace.',
          });
          return;
        }

        const rawInviteToken = generateInviteToken();
        const inviteTokenHash = hashInviteToken(rawInviteToken);
        const nowIso = new Date().toISOString();
        const memberId = `mem_${crypto.randomBytes(8).toString('hex')}`;

        const doc: OrgMemberRecord & { _id: string } = {
          _id: memberId,
          id: memberId,
          orgId: ctx.orgId,
          email,
          role: roleRaw,
          status: 'invited',
          invitedByUid: authReq.authUid!,
          inviteTokenHash,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        await membersCol.insertOne(doc);

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'member.invited',
          resourceType: 'member',
          resourceId: memberId,
          meta: { email, role: roleRaw },
        });

        res.status(201).json({
          member: sanitizeMemberView(doc),
          inviteToken: rawInviteToken,
        });
      } catch {
        res.status(500).json({ error: 'Impossible de créer l’invitation pour le moment.' });
      }
    }
  );

  // Update a member's RBAC role
  router.patch(
    '/org/:orgId/members/:memberId/role',
    requireOrgContext,
    requireOrgPermission('members:manage_roles'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const memberId = sanitizeSafeId(req.params.memberId);
        const newRole = req.body?.role;

        if (!memberId || !isValidOrgRole(newRole)) {
          res.status(400).json({ error: 'Paramètres de rôle invalides.' });
          return;
        }
        if (!canAssignOrgRole(ctx.membership.role, newRole)) {
          res.status(403).json({
            error: 'Votre rôle ne permet pas d’attribuer ce niveau d’accès.',
          });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const membersCol = db.collection<OrgMemberRecord & { _id: string }>(
          B2B_COLLECTIONS.orgMembers
        );
        const target = await membersCol.findOne({ id: memberId, orgId: ctx.orgId });
        if (!target || target.status === 'removed') {
          res.status(404).json({ error: 'Membre introuvable.' });
          return;
        }
        if (!canAssignOrgRole(ctx.membership.role, target.role)) {
          res.status(403).json({
            error: 'Vous ne pouvez pas modifier le rôle de ce membre.',
          });
          return;
        }

        // Prevent removing the last active owner
        if (target.role === 'owner' && newRole !== 'owner') {
          const ownerCount = await membersCol.countDocuments({
            orgId: ctx.orgId,
            role: 'owner',
            status: 'active',
          });
          if (ownerCount <= 1) {
            res.status(409).json({
              error: 'Impossible de rétrograder le dernier propriétaire de l’entreprise.',
            });
            return;
          }
        }

        const nowIso = new Date().toISOString();
        await membersCol.updateOne(
          { id: memberId, orgId: ctx.orgId },
          { $set: { role: newRole, updatedAt: nowIso } }
        );
        const updated = await membersCol.findOne({ id: memberId, orgId: ctx.orgId });

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'member.role_updated',
          resourceType: 'member',
          resourceId: memberId,
          meta: { previousRole: target.role, newRole },
        });

        res.json({ member: updated ? sanitizeMemberView(updated) : null });
      } catch {
        res.status(500).json({ error: 'Impossible de modifier le rôle du membre.' });
      }
    }
  );

  // Remove a member or revoke a pending invitation
  router.delete(
    '/org/:orgId/members/:memberId',
    requireOrgContext,
    requireOrgPermission('members:remove'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const memberId = sanitizeSafeId(req.params.memberId);
        if (!memberId) {
          res.status(400).json({ error: 'Identifiant membre invalide.' });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const membersCol = db.collection<OrgMemberRecord & { _id: string }>(
          B2B_COLLECTIONS.orgMembers
        );
        const target = await membersCol.findOne({ id: memberId, orgId: ctx.orgId });
        if (!target || target.status === 'removed') {
          res.status(404).json({ error: 'Membre introuvable.' });
          return;
        }
        if (!canAssignOrgRole(ctx.membership.role, target.role)) {
          res.status(403).json({
            error: 'Vous ne pouvez pas retirer ce membre.',
          });
          return;
        }
        if (target.role === 'owner' && target.status === 'active') {
          const ownerCount = await membersCol.countDocuments({
            orgId: ctx.orgId,
            role: 'owner',
            status: 'active',
          });
          if (ownerCount <= 1) {
            res.status(409).json({
              error: 'Impossible de retirer le dernier propriétaire de l’entreprise.',
            });
            return;
          }
        }

        const nowIso = new Date().toISOString();
        await membersCol.updateOne(
          { id: memberId, orgId: ctx.orgId },
          {
            $set: { status: 'removed', updatedAt: nowIso },
            $unset: { inviteTokenHash: '' },
          }
        );

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'member.removed',
          resourceType: 'member',
          resourceId: memberId,
          meta: { previousRole: target.role, previousStatus: target.status },
        });

        res.json({ ok: true, memberId });
      } catch {
        res.status(500).json({ error: 'Impossible de retirer ce membre.' });
      }
    }
  );

  // Tenant-scoped audit log readout
  router.get(
    '/org/:orgId/audit-logs',
    requireOrgContext,
    requireOrgPermission('org:audit_read'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }
        const logs = await db
          .collection<OrgAuditLogRecord & { _id: string }>(B2B_COLLECTIONS.orgAuditLogs)
          .find({ orgId: ctx.orgId }, { projection: { _id: 0 } })
          .sort({ createdAt: -1 })
          .limit(100)
          .toArray();

        res.json({ logs });
      } catch {
        res.status(500).json({ error: 'Impossible de charger le journal d’activité.' });
      }
    }
  );

  // EVOLYS Admin verification queue for organizations
  router.get(
    '/admin/organizations',
    deps.requireBearerAuth,
    deps.requireAdminAuth,
    async (_req: Request, res: Response) => {
      try {
        const db = await getDirectMongoDb();
        if (!db) {
          res.json({ organizations: [], storageConfigured: false });
          return;
        }
        const orgs = await db
          .collection<OrganizationRecord & { _id: string }>(B2B_COLLECTIONS.organizations)
          .find({})
          .sort({ updatedAt: -1 })
          .limit(200)
          .toArray();
        res.json({
          storageConfigured: true,
          organizations: orgs.map(sanitizeOrgView),
        });
      } catch {
        res.status(500).json({ error: 'Impossible de charger les entreprises.' });
      }
    }
  );

  router.post(
    '/admin/organizations/:orgId/verify',
    deps.requireBearerAuth,
    deps.requireAdminAuth,
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const orgId = sanitizeSafeId(req.params.orgId);
        const decision = req.body?.status;
        const note =
          typeof req.body?.note === 'string'
            ? req.body.note.replace(/[\0\r]/g, '').trim().slice(0, 600)
            : undefined;

        if (!orgId || !isValidVerificationDecision(decision)) {
          res.status(400).json({ error: 'Décision de vérification invalide.' });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const orgsCol = db.collection<OrganizationRecord & { _id: string }>(
          B2B_COLLECTIONS.organizations
        );
        const existing = await orgsCol.findOne({ id: orgId });
        if (!existing) {
          res.status(404).json({ error: 'Entreprise introuvable.' });
          return;
        }

        const nowIso = new Date().toISOString();
        await orgsCol.updateOne(
          { id: orgId },
          {
            $set: {
              verificationStatus: decision,
              verificationNote: note ?? existing.verificationNote,
              status: decision === 'suspended' ? 'suspended' : 'active',
              updatedAt: nowIso,
            },
          }
        );
        const updated = await orgsCol.findOne({ id: orgId });

        await recordOrgAuditLog(db, {
          orgId,
          actorUid: authReq.authUid || 'admin',
          action: `organization.verification_${decision}`,
          resourceType: 'organization',
          resourceId: orgId,
          meta: { hasNote: Boolean(note) },
        });

        res.json({ organization: updated ? sanitizeOrgView(updated) : null });
      } catch {
        res.status(500).json({ error: 'Impossible de mettre à jour la vérification.' });
      }
    }
  );

  return router;
}
