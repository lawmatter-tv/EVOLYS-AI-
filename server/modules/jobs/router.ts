import crypto from 'node:crypto';
import express, { type Request, type RequestHandler, type Response } from 'express';
import type {
  AtsApplicationRecord,
  JobPostingRecord,
  OrganizationRecord,
} from '../../../src/types.js';
import { B2B_COLLECTIONS, escapeRegexLiteral, sanitizeSafeId } from '../../db/collections.js';
import { getDirectMongoDb } from '../../db/mongo.js';
import { recordOrgAuditLog } from '../core/auditLog.js';
import {
  createRequireOrgContext,
  requireOrgEntitlement,
  requireOrgPermission,
  type EvolysRequestWithAuth,
} from '../core/middleware.js';
import { isValidBusinessEmail } from '../orgs/service.js';
import {
  isJobExpired,
  isValidJobStatus,
  sanitizeJobPostingView,
  validateJobPostingInput,
  validateJobUpdateInput,
} from './service.js';

export interface JobsRouterDeps {
  requireBearerAuth: RequestHandler;
}

export function createJobsRouter(deps: JobsRouterDeps) {
  const router = express.Router();
  const requireOrgContext = createRequireOrgContext(deps.requireBearerAuth);

  // -------------------------------------------------------------------------
  // Company FREE Job Postings Management (NEVER gated by ATS subscription)
  // -------------------------------------------------------------------------

  router.get(
    '/org/:orgId/jobs',
    requireOrgContext,
    requireOrgPermission('jobs:read'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
        const query: Record<string, unknown> = { orgId: ctx.orgId };
        if (statusFilter && isValidJobStatus(statusFilter)) {
          query.status = statusFilter;
        }

        const jobs = await db
          .collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings)
          .find(query)
          .sort({ updatedAt: -1 })
          .limit(200)
          .toArray();

        const jobIds = jobs.map((j) => j.id);
        const counts = new Map<string, number>();
        if (jobIds.length > 0) {
          const agg = await db
            .collection(B2B_COLLECTIONS.atsApplications)
            .aggregate<{ _id: string; count: number }>([
              { $match: { orgId: ctx.orgId, jobId: { $in: jobIds } } },
              { $group: { _id: '$jobId', count: { $sum: 1 } } },
            ])
            .toArray();
          for (const row of agg) {
            counts.set(row._id, row.count);
          }
        }

        res.json({
          jobs: jobs.map((j) => ({
            ...sanitizeJobPostingView(j),
            applicationsCount: counts.get(j.id) || 0,
            expired: isJobExpired(j.deadlineAt),
          })),
        });
      } catch {
        res.status(500).json({ error: 'Impossible de charger les offres de l’entreprise.' });
      }
    }
  );

  router.post(
    '/org/:orgId/jobs',
    requireOrgContext,
    requireOrgPermission('jobs:create'),
    requireOrgEntitlement('job:create'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        let fields;
        try {
          fields = validateJobPostingInput(req.body);
        } catch (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'Offre invalide.' });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const nowIso = new Date().toISOString();
        const jobId = `job_${crypto.randomBytes(8).toString('hex')}`;
        const doc: JobPostingRecord & { _id: string } = {
          _id: jobId,
          id: jobId,
          orgId: ctx.orgId,
          createdByUid: authReq.authUid!,
          ...fields,
          publishedAt: fields.status === 'published' ? nowIso : undefined,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        await db
          .collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings)
          .insertOne(doc);

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'job.created',
          resourceType: 'job',
          resourceId: jobId,
          meta: { title: fields.title, status: fields.status, country: fields.country },
        });

        res.status(201).json({
          job: {
            ...sanitizeJobPostingView(doc),
            applicationsCount: 0,
            expired: isJobExpired(doc.deadlineAt),
          },
        });
      } catch {
        res.status(500).json({ error: 'Impossible de créer cette offre.' });
      }
    }
  );

  router.patch(
    '/org/:orgId/jobs/:jobId',
    requireOrgContext,
    requireOrgPermission('jobs:update'),
    requireOrgEntitlement('job:edit'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const jobId = sanitizeSafeId(req.params.jobId);
        if (!jobId) {
          res.status(400).json({ error: 'Identifiant offre invalide.' });
          return;
        }

        let patch;
        try {
          patch = validateJobUpdateInput(req.body);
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

        const col = db.collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings);
        const existing = await col.findOne({ id: jobId, orgId: ctx.orgId });
        if (!existing) {
          res.status(404).json({ error: 'Offre introuvable.' });
          return;
        }

        const nowIso = new Date().toISOString();
        await col.updateOne(
          { id: jobId, orgId: ctx.orgId },
          { $set: { ...patch, updatedAt: nowIso } }
        );
        const updated = await col.findOne({ id: jobId, orgId: ctx.orgId });

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'job.updated',
          resourceType: 'job',
          resourceId: jobId,
          meta: { fields: Object.keys(patch) },
        });

        res.json({
          job: updated
            ? { ...sanitizeJobPostingView(updated), expired: isJobExpired(updated.deadlineAt) }
            : null,
        });
      } catch {
        res.status(500).json({ error: 'Impossible de modifier cette offre.' });
      }
    }
  );

  router.patch(
    '/org/:orgId/jobs/:jobId/status',
    requireOrgContext,
    requireOrgPermission('jobs:manage_status'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const jobId = sanitizeSafeId(req.params.jobId);
        const nextStatus = req.body?.status;
        if (!jobId || !isValidJobStatus(nextStatus)) {
          res.status(400).json({ error: 'Statut d’offre invalide.' });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const col = db.collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings);
        const existing = await col.findOne({ id: jobId, orgId: ctx.orgId });
        if (!existing) {
          res.status(404).json({ error: 'Offre introuvable.' });
          return;
        }

        const nowIso = new Date().toISOString();
        const publishedAt =
          nextStatus === 'published' && !existing.publishedAt ? nowIso : existing.publishedAt;
        await col.updateOne(
          { id: jobId, orgId: ctx.orgId },
          { $set: { status: nextStatus, publishedAt, updatedAt: nowIso } }
        );
        const updated = await col.findOne({ id: jobId, orgId: ctx.orgId });

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'job.status_changed',
          resourceType: 'job',
          resourceId: jobId,
          meta: { previousStatus: existing.status, nextStatus },
        });

        res.json({
          job: updated
            ? { ...sanitizeJobPostingView(updated), expired: isJobExpired(updated.deadlineAt) }
            : null,
        });
      } catch {
        res.status(500).json({ error: 'Impossible de changer le statut de cette offre.' });
      }
    }
  );

  router.post(
    '/org/:orgId/jobs/:jobId/duplicate',
    requireOrgContext,
    requireOrgPermission('jobs:duplicate'),
    requireOrgEntitlement('job:duplicate'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const jobId = sanitizeSafeId(req.params.jobId);
        if (!jobId) {
          res.status(400).json({ error: 'Identifiant offre invalide.' });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const col = db.collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings);
        const source = await col.findOne({ id: jobId, orgId: ctx.orgId });
        if (!source) {
          res.status(404).json({ error: 'Offre source introuvable.' });
          return;
        }

        const nowIso = new Date().toISOString();
        const newId = `job_${crypto.randomBytes(8).toString('hex')}`;
        const copyDoc: JobPostingRecord & { _id: string } = {
          _id: newId,
          id: newId,
          orgId: ctx.orgId,
          createdByUid: authReq.authUid!,
          title: `${source.title.slice(0, 148)} (copie)`,
          opportunityType: source.opportunityType,
          sector: source.sector,
          description: source.description,
          location: source.location,
          country: source.country,
          remoteMode: source.remoteMode,
          contractType: source.contractType,
          experienceLevel: source.experienceLevel,
          requiredSkills: [...(source.requiredSkills || [])],
          preferredSkills: [...(source.preferredSkills || [])],
          languages: [...(source.languages || [])],
          deadlineAt: undefined,
          status: 'draft',
          publishedAt: undefined,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        await col.insertOne(copyDoc);

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'job.duplicated',
          resourceType: 'job',
          resourceId: newId,
          meta: { sourceJobId: jobId },
        });

        res.status(201).json({
          job: { ...sanitizeJobPostingView(copyDoc), applicationsCount: 0, expired: false },
        });
      } catch {
        res.status(500).json({ error: 'Impossible de dupliquer cette offre.' });
      }
    }
  );

  // Free basic readout of received applications (never locked even if ATS plan expires)
  router.get(
    '/org/:orgId/jobs/:jobId/applications',
    requireOrgContext,
    requireOrgPermission('applications:read_basic'),
    requireOrgEntitlement('application:list_basic'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const jobId = sanitizeSafeId(req.params.jobId);
        if (!jobId) {
          res.status(400).json({ error: 'Identifiant offre invalide.' });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const apps = await db
          .collection<AtsApplicationRecord & { _id: string }>(B2B_COLLECTIONS.atsApplications)
          .find(
            { orgId: ctx.orgId, jobId },
            {
              projection: {
                _id: 0,
                id: 1,
                jobId: 1,
                candidateName: 1,
                candidateEmail: 1,
                candidatePhone: 1,
                coverLetterText: 1,
                stage: 1,
                source: 1,
                createdAt: 1,
              },
            }
          )
          .sort({ createdAt: -1 })
          .limit(200)
          .toArray();

        res.json({ applications: apps });
      } catch {
        res.status(500).json({ error: 'Impossible de charger les candidatures reçues.' });
      }
    }
  );

  // -------------------------------------------------------------------------
  // Public Candidate Discovery of Published Native EVOLYS Offers
  // -------------------------------------------------------------------------

  router.get('/jobs/native', async (req: Request, res: Response) => {
    try {
      const db = await getDirectMongoDb();
      if (!db) {
        res.json({ jobs: [], storageConfigured: false });
        return;
      }

      const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
      const rawCountry = typeof req.query.country === 'string' ? req.query.country.trim().slice(0, 60) : '';
      const rawType = typeof req.query.type === 'string' ? req.query.type.trim() : '';

      const filter: Record<string, unknown> = { status: 'published' };
      if (rawCountry && rawCountry.toLowerCase() !== 'all') {
        const esc = escapeRegexLiteral(rawCountry);
        filter.$or = [
          { country: { $regex: esc, $options: 'i' } },
          { location: { $regex: esc, $options: 'i' } },
          { remoteMode: 'remote' },
        ];
      }
      if (
        rawType &&
        ['job', 'internship', 'scholarship', 'training', 'program', 'contest'].includes(rawType)
      ) {
        filter.opportunityType = rawType;
      }
      if (rawQ) {
        const escQ = escapeRegexLiteral(rawQ);
        const searchClause = [
          { title: { $regex: escQ, $options: 'i' } },
          { sector: { $regex: escQ, $options: 'i' } },
          { description: { $regex: escQ, $options: 'i' } },
          { requiredSkills: { $elemMatch: { $regex: escQ, $options: 'i' } } },
        ];
        if (filter.$or) {
          filter.$and = [{ $or: filter.$or }, { $or: searchClause }];
          delete filter.$or;
        } else {
          filter.$or = searchClause;
        }
      }

      const docs = await db
        .collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings)
        .find(filter)
        .sort({ publishedAt: -1, updatedAt: -1 })
        .limit(60)
        .toArray();

      const activeDocs = docs.filter((j) => !isJobExpired(j.deadlineAt));
      const orgIds = Array.from(new Set(activeDocs.map((j) => j.orgId)));
      const orgs =
        orgIds.length > 0
          ? await db
              .collection<OrganizationRecord & { _id: string }>(B2B_COLLECTIONS.organizations)
              .find(
                { id: { $in: orgIds }, status: 'active' },
                {
                  projection: {
                    _id: 0,
                    id: 1,
                    legalName: 1,
                    tradeName: 1,
                    verificationStatus: 1,
                    logoUrl: 1,
                  },
                }
              )
              .toArray()
          : [];
      const orgMap = new Map(orgs.map((o) => [o.id, o]));

      // Exclude offers belonging to suspended/archived orgs
      const payload = activeDocs
        .filter((j) => orgMap.has(j.orgId))
        .map((j) => {
          const org = orgMap.get(j.orgId)!;
          return {
            id: j.id,
            orgId: j.orgId,
            companyName: org.tradeName || org.legalName,
            companyVerified: org.verificationStatus === 'verified',
            companyLogoUrl: org.logoUrl,
            title: j.title,
            opportunityType: j.opportunityType,
            sector: j.sector,
            description: j.description,
            location: j.location,
            country: j.country,
            remoteMode: j.remoteMode,
            contractType: j.contractType,
            experienceLevel: j.experienceLevel,
            requiredSkills: j.requiredSkills || [],
            preferredSkills: j.preferredSkills || [],
            languages: j.languages || [],
            deadlineAt: j.deadlineAt,
            publishedAt: j.publishedAt,
          };
        });

      res.json({ storageConfigured: true, jobs: payload });
    } catch {
      res.status(500).json({ error: 'Impossible de charger les offres EVOLYS.' });
    }
  });

  // 1-Click Native Application into evolys_ats_applications
  router.post(
    '/jobs/native/:jobId/apply',
    deps.requireBearerAuth,
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const uid = sanitizeSafeId(authReq.authUid);
        const jobId = sanitizeSafeId(req.params.jobId);
        if (!uid) {
          res.status(401).json({ error: 'Authentification requise.' });
          return;
        }
        if (!jobId) {
          res.status(400).json({ error: 'Identifiant offre invalide.' });
          return;
        }

        const candidateName =
          typeof req.body?.candidateName === 'string'
            ? req.body.candidateName.replace(/[\0\r]/g, '').trim().slice(0, 140)
            : '';
        const candidateEmail =
          typeof req.body?.candidateEmail === 'string'
            ? req.body.candidateEmail.trim().toLowerCase()
            : '';
        const candidatePhone =
          typeof req.body?.candidatePhone === 'string'
            ? req.body.candidatePhone.replace(/[\0\r]/g, '').trim().slice(0, 40)
            : undefined;
        const coverLetterText =
          typeof req.body?.coverLetterText === 'string'
            ? req.body.coverLetterText.replace(/[\0\r]/g, '').trim().slice(0, 6000)
            : undefined;
        const parsedCvSummary =
          typeof req.body?.parsedCvSummary === 'string'
            ? req.body.parsedCvSummary.replace(/[\0\r]/g, '').trim().slice(0, 6000)
            : undefined;

        if (candidateName.length < 2) {
          res.status(400).json({ error: 'Veuillez renseigner votre nom complet.' });
          return;
        }
        if (!isValidBusinessEmail(candidateEmail)) {
          res.status(400).json({ error: 'Veuillez renseigner une adresse e-mail valide.' });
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

        const job = await db
          .collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings)
          .findOne({ id: jobId });
        if (!job || job.status !== 'published') {
          res.status(404).json({ error: 'Cette offre n’est plus ouverte aux candidatures.' });
          return;
        }
        if (isJobExpired(job.deadlineAt)) {
          res.status(410).json({ error: 'La date limite de cette offre est dépassée.' });
          return;
        }

        const org = await db
          .collection<OrganizationRecord & { _id: string }>(B2B_COLLECTIONS.organizations)
          .findOne({ id: job.orgId, status: 'active' });
        if (!org) {
          res.status(404).json({ error: 'L’entreprise associée n’est plus active.' });
          return;
        }

        const appsCol = db.collection<AtsApplicationRecord & { _id: string }>(
          B2B_COLLECTIONS.atsApplications
        );
        const dup = await appsCol.findOne({ jobId, candidateUid: uid });
        if (dup) {
          res.status(409).json({
            error: 'Vous avez déjà postulé à cette offre.',
            applicationId: dup.id,
          });
          return;
        }

        const nowIso = new Date().toISOString();
        const appId = `app_${crypto.randomBytes(8).toString('hex')}`;
        const doc: AtsApplicationRecord & { _id: string } = {
          _id: appId,
          id: appId,
          orgId: job.orgId,
          jobId: job.id,
          candidateUid: uid,
          candidateName,
          candidateEmail,
          candidatePhone,
          coverLetterText,
          parsedCvSummary,
          stage: 'new',
          source: 'native_evolys',
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        await appsCol.insertOne(doc);

        await recordOrgAuditLog(db, {
          orgId: job.orgId,
          actorUid: uid,
          action: 'application.received_native',
          resourceType: 'application',
          resourceId: appId,
          meta: { jobId: job.id, source: 'native_evolys' },
        });

        res.status(201).json({
          application: {
            id: doc.id,
            orgId: doc.orgId,
            jobId: doc.jobId,
            jobTitle: job.title,
            companyName: org.tradeName || org.legalName,
            stage: doc.stage,
            createdAt: doc.createdAt,
          },
        });
      } catch {
        res.status(500).json({ error: 'Impossible d’envoyer votre candidature pour le moment.' });
      }
    }
  );

  return router;
}
