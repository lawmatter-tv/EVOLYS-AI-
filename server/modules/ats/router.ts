import crypto from 'node:crypto';
import express, { type Request, type RequestHandler, type Response } from 'express';
import type {
  AtsApplicationRecord,
  AtsInternalNoteRecord,
  AtsInterviewRecord,
  AtsPipelineStage,
  JobPostingRecord,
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
import {
  ATS_PIPELINE_STAGES,
  computeExplainableAtsScore,
  escapeCsvCell,
  isValidPipelineStage,
  sanitizeMeetingLink,
} from './scoring.js';

export interface AtsRouterDeps {
  requireBearerAuth: RequestHandler;
}

export function createAtsRouter(deps: AtsRouterDeps) {
  const router = express.Router();
  const requireOrgContext = createRequireOrgContext(deps.requireBearerAuth);

  // List & rank applications across organization (strict orgId tenant isolation)
  router.get(
    '/org/:orgId/ats/applications',
    requireOrgContext,
    requireOrgPermission('applications:read_full'),
    requireOrgEntitlement('ats:ranking'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const filter: Record<string, unknown> = { orgId: ctx.orgId };
        const jobId = sanitizeSafeId(req.query.jobId);
        if (jobId) filter.jobId = jobId;
        if (typeof req.query.stage === 'string' && isValidPipelineStage(req.query.stage)) {
          filter.stage = req.query.stage;
        }
        const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
        if (rawQ) {
          const esc = escapeRegexLiteral(rawQ);
          filter.$or = [
            { candidateName: { $regex: esc, $options: 'i' } },
            { candidateEmail: { $regex: esc, $options: 'i' } },
            { parsedCvSummary: { $regex: esc, $options: 'i' } },
          ];
        }

        const sortMode = typeof req.query.sort === 'string' ? req.query.sort : 'newest';
        const sortSpec: Record<string, 1 | -1> =
          sortMode === 'score_desc'
            ? { 'scoreBreakdown.overallScore': -1, createdAt: -1 }
            : sortMode === 'oldest'
              ? { createdAt: 1 }
              : { createdAt: -1 };

        const apps = await db
          .collection<AtsApplicationRecord & { _id: string }>(B2B_COLLECTIONS.atsApplications)
          .find(filter, { projection: { _id: 0 } })
          .sort(sortSpec)
          .limit(300)
          .toArray();

        const jobIds = Array.from(new Set(apps.map((a) => a.jobId)));
        const jobs =
          jobIds.length > 0
            ? await db
                .collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings)
                .find({ orgId: ctx.orgId, id: { $in: jobIds } }, { projection: { _id: 0, id: 1, title: 1 } })
                .toArray()
            : [];
        const jobMap = new Map(jobs.map((j) => [j.id, j.title]));

        const appIds = apps.map((a) => a.id);
        const notesCounts = new Map<string, number>();
        if (appIds.length > 0) {
          const nAgg = await db
            .collection(B2B_COLLECTIONS.atsNotes)
            .aggregate<{ _id: string; count: number }>([
              { $match: { orgId: ctx.orgId, applicationId: { $in: appIds } } },
              { $group: { _id: '$applicationId', count: { $sum: 1 } } },
            ])
            .toArray();
          for (const row of nAgg) notesCounts.set(row._id, row.count);
        }

        res.json({
          applications: apps.map((a) => ({
            ...a,
            jobTitle: jobMap.get(a.jobId) || 'Offre',
            notesCount: notesCounts.get(a.id) || 0,
          })),
        });
      } catch {
        res.status(500).json({ error: 'Impossible de charger les candidatures ATS.' });
      }
    }
  );

  // Detailed application dossier (private notes included ONLY for authorized org members)
  router.get(
    '/org/:orgId/ats/applications/:appId',
    requireOrgContext,
    requireOrgPermission('applications:read_full'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const appId = sanitizeSafeId(req.params.appId);
        if (!appId) {
          res.status(400).json({ error: 'Identifiant candidature invalide.' });
          return;
        }
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const application = await db
          .collection<AtsApplicationRecord & { _id: string }>(B2B_COLLECTIONS.atsApplications)
          .findOne({ id: appId, orgId: ctx.orgId }, { projection: { _id: 0 } });
        if (!application) {
          res.status(404).json({ error: 'Candidature introuvable.' });
          return;
        }

        const [job, notes, interviews] = await Promise.all([
          db
            .collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings)
            .findOne({ id: application.jobId, orgId: ctx.orgId }, { projection: { _id: 0 } }),
          db
            .collection<AtsInternalNoteRecord & { _id: string }>(B2B_COLLECTIONS.atsNotes)
            .find({ orgId: ctx.orgId, applicationId: appId }, { projection: { _id: 0 } })
            .sort({ createdAt: -1 })
            .limit(100)
            .toArray(),
          db
            .collection<AtsInterviewRecord & { _id: string }>(B2B_COLLECTIONS.atsInterviews)
            .find({ orgId: ctx.orgId, applicationId: appId }, { projection: { _id: 0 } })
            .sort({ scheduledAt: 1 })
            .limit(50)
            .toArray(),
        ]);

        res.json({ application, job: job || null, notes, interviews });
      } catch {
        res.status(500).json({ error: 'Impossible de charger ce dossier candidat.' });
      }
    }
  );

  // Compute or refresh deterministic explainable score (never auto-rejects)
  router.post(
    '/org/:orgId/ats/applications/:appId/score',
    requireOrgContext,
    requireOrgPermission('applications:read_full'),
    requireOrgEntitlement('ats:explainable_matching'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const appId = sanitizeSafeId(req.params.appId);
        if (!appId) {
          res.status(400).json({ error: 'Identifiant candidature invalide.' });
          return;
        }
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const appsCol = db.collection<AtsApplicationRecord & { _id: string }>(
          B2B_COLLECTIONS.atsApplications
        );
        const app = await appsCol.findOne({ id: appId, orgId: ctx.orgId });
        if (!app) {
          res.status(404).json({ error: 'Candidature introuvable.' });
          return;
        }

        const job = await db
          .collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings)
          .findOne({ id: app.jobId, orgId: ctx.orgId });
        if (!job) {
          res.status(404).json({ error: 'Offre associée introuvable.' });
          return;
        }

        const scoreBreakdown = computeExplainableAtsScore(job, app);
        const nowIso = new Date().toISOString();
        await appsCol.updateOne(
          { id: appId, orgId: ctx.orgId },
          { $set: { scoreBreakdown, updatedAt: nowIso } }
        );

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'ats.score_computed',
          resourceType: 'application',
          resourceId: appId,
          meta: { overallScore: scoreBreakdown.overallScore },
        });

        res.json({ scoreBreakdown });
      } catch {
        res.status(500).json({ error: 'Impossible de calculer le score explicable.' });
      }
    }
  );

  // Human-controlled pipeline stage update (logged for auditability)
  router.patch(
    '/org/:orgId/ats/applications/:appId/stage',
    requireOrgContext,
    requireOrgPermission('applications:manage_stage'),
    requireOrgEntitlement('ats:custom_pipeline'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const appId = sanitizeSafeId(req.params.appId);
        const stage = req.body?.stage;
        if (!appId || !isValidPipelineStage(stage)) {
          res.status(400).json({ error: 'Étape de pipeline invalide.' });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const appsCol = db.collection<AtsApplicationRecord & { _id: string }>(
          B2B_COLLECTIONS.atsApplications
        );
        const existing = await appsCol.findOne({ id: appId, orgId: ctx.orgId });
        if (!existing) {
          res.status(404).json({ error: 'Candidature introuvable.' });
          return;
        }

        const nowIso = new Date().toISOString();
        await appsCol.updateOne(
          { id: appId, orgId: ctx.orgId },
          { $set: { stage, updatedAt: nowIso } }
        );

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'ats.stage_changed',
          resourceType: 'application',
          resourceId: appId,
          meta: { previousStage: existing.stage, newStage: stage },
        });

        res.json({ appId, stage, updatedAt: nowIso });
      } catch {
        res.status(500).json({ error: 'Impossible de mettre à jour l’étape.' });
      }
    }
  );

  // Private internal HR notes (never exposed to candidates)
  router.post(
    '/org/:orgId/ats/applications/:appId/notes',
    requireOrgContext,
    requireOrgPermission('applications:notes_write'),
    requireOrgEntitlement('ats:internal_notes'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const appId = sanitizeSafeId(req.params.appId);
        const body =
          typeof req.body?.body === 'string'
            ? req.body.body.replace(/[\0\r]/g, '').trim().slice(0, 2000)
            : '';

        if (!appId || body.length < 2) {
          res.status(400).json({ error: 'La note interne ne peut pas être vide.' });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const app = await db
          .collection(B2B_COLLECTIONS.atsApplications)
          .findOne({ id: appId, orgId: ctx.orgId }, { projection: { _id: 1 } });
        if (!app) {
          res.status(404).json({ error: 'Candidature introuvable.' });
          return;
        }

        const noteId = `note_${crypto.randomBytes(8).toString('hex')}`;
        const doc: AtsInternalNoteRecord & { _id: string } = {
          _id: noteId,
          id: noteId,
          orgId: ctx.orgId,
          applicationId: appId,
          authorUid: authReq.authUid!,
          body,
          createdAt: new Date().toISOString(),
        };

        await db
          .collection<AtsInternalNoteRecord & { _id: string }>(B2B_COLLECTIONS.atsNotes)
          .insertOne(doc);

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'ats.note_added',
          resourceType: 'note',
          resourceId: noteId,
          meta: { applicationId: appId },
        });

        const { _id: _ignore, ...clean } = doc;
        res.status(201).json({ note: clean });
      } catch {
        res.status(500).json({ error: 'Impossible d’enregistrer la note interne.' });
      }
    }
  );

  // Interviews scheduling & management
  router.get(
    '/org/:orgId/ats/interviews',
    requireOrgContext,
    requireOrgPermission('applications:read_basic'),
    requireOrgEntitlement('ats:interviews'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const interviews = await db
          .collection<AtsInterviewRecord & { _id: string }>(B2B_COLLECTIONS.atsInterviews)
          .find({ orgId: ctx.orgId }, { projection: { _id: 0 } })
          .sort({ scheduledAt: 1 })
          .limit(200)
          .toArray();

        const appIds = Array.from(new Set(interviews.map((i) => i.applicationId)));
        const apps =
          appIds.length > 0
            ? await db
                .collection<AtsApplicationRecord & { _id: string }>(B2B_COLLECTIONS.atsApplications)
                .find(
                  { orgId: ctx.orgId, id: { $in: appIds } },
                  { projection: { _id: 0, id: 1, candidateName: 1, jobId: 1 } }
                )
                .toArray()
            : [];
        const appMap = new Map(apps.map((a) => [a.id, a]));

        const jobIds = Array.from(new Set(interviews.map((i) => i.jobId)));
        const jobs =
          jobIds.length > 0
            ? await db
                .collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings)
                .find({ orgId: ctx.orgId, id: { $in: jobIds } }, { projection: { _id: 0, id: 1, title: 1 } })
                .toArray()
            : [];
        const jobMap = new Map(jobs.map((j) => [j.id, j.title]));

        res.json({
          interviews: interviews.map((i) => ({
            ...i,
            candidateName: appMap.get(i.applicationId)?.candidateName || 'Candidat',
            jobTitle: jobMap.get(i.jobId) || 'Offre',
          })),
        });
      } catch {
        res.status(500).json({ error: 'Impossible de charger les entretiens.' });
      }
    }
  );

  router.post(
    '/org/:orgId/ats/interviews',
    requireOrgContext,
    requireOrgPermission('applications:interviews_manage'),
    requireOrgEntitlement('ats:interviews'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const applicationId = sanitizeSafeId(req.body?.applicationId);
        const scheduledAtRaw = typeof req.body?.scheduledAt === 'string' ? req.body.scheduledAt.trim() : '';
        const modeRaw = req.body?.mode;
        const mode: AtsInterviewRecord['mode'] =
          modeRaw === 'onsite' || modeRaw === 'phone' ? modeRaw : 'video';
        const durationMinutes = Math.min(240, Math.max(15, Number(req.body?.durationMinutes) || 45));

        if (!applicationId || !scheduledAtRaw) {
          res.status(400).json({ error: 'Candidature et date d’entretien requises.' });
          return;
        }
        const parsedDate = new Date(scheduledAtRaw);
        if (Number.isNaN(parsedDate.getTime())) {
          res.status(400).json({ error: 'Date d’entretien invalide.' });
          return;
        }

        let locationOrLink: string | undefined;
        try {
          locationOrLink = sanitizeMeetingLink(req.body?.locationOrLink);
        } catch (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'Lien invalide.' });
          return;
        }

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const app = await db
          .collection<AtsApplicationRecord & { _id: string }>(B2B_COLLECTIONS.atsApplications)
          .findOne({ id: applicationId, orgId: ctx.orgId });
        if (!app) {
          res.status(404).json({ error: 'Candidature introuvable.' });
          return;
        }

        const nowIso = new Date().toISOString();
        const interviewId = `int_${crypto.randomBytes(8).toString('hex')}`;
        const doc: AtsInterviewRecord & { _id: string } = {
          _id: interviewId,
          id: interviewId,
          orgId: ctx.orgId,
          applicationId,
          jobId: app.jobId,
          scheduledAt: parsedDate.toISOString(),
          durationMinutes,
          mode,
          locationOrLink,
          interviewerUids: [authReq.authUid!],
          status: 'scheduled',
          createdByUid: authReq.authUid!,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        await db
          .collection<AtsInterviewRecord & { _id: string }>(B2B_COLLECTIONS.atsInterviews)
          .insertOne(doc);

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'ats.interview_scheduled',
          resourceType: 'interview',
          resourceId: interviewId,
          meta: { applicationId, mode, scheduledAt: doc.scheduledAt },
        });

        const { _id: _ignore, ...clean } = doc;
        res.status(201).json({ interview: clean });
      } catch {
        res.status(500).json({ error: 'Impossible de planifier cet entretien.' });
      }
    }
  );

  router.patch(
    '/org/:orgId/ats/interviews/:interviewId',
    requireOrgContext,
    requireOrgPermission('applications:interviews_manage'),
    requireOrgEntitlement('ats:interviews'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const interviewId = sanitizeSafeId(req.params.interviewId);
        const status = req.body?.status;
        if (!interviewId || !['scheduled', 'completed', 'canceled'].includes(status)) {
          res.status(400).json({ error: 'Paramètres d’entretien invalides.' });
          return;
        }
        const feedbackSummary =
          typeof req.body?.feedbackSummary === 'string'
            ? req.body.feedbackSummary.replace(/[\0\r]/g, '').trim().slice(0, 1500)
            : undefined;

        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const col = db.collection<AtsInterviewRecord & { _id: string }>(B2B_COLLECTIONS.atsInterviews);
        const existing = await col.findOne({ id: interviewId, orgId: ctx.orgId });
        if (!existing) {
          res.status(404).json({ error: 'Entretien introuvable.' });
          return;
        }

        const nowIso = new Date().toISOString();
        await col.updateOne(
          { id: interviewId, orgId: ctx.orgId },
          {
            $set: {
              status,
              ...(feedbackSummary !== undefined ? { feedbackSummary } : {}),
              updatedAt: nowIso,
            },
          }
        );

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'ats.interview_updated',
          resourceType: 'interview',
          resourceId: interviewId,
          meta: { status },
        });

        res.json({ ok: true, interviewId, status });
      } catch {
        res.status(500).json({ error: 'Impossible de mettre à jour cet entretien.' });
      }
    }
  );

  // Real recruiting analytics aggregated directly from MongoDB
  router.get(
    '/org/:orgId/ats/analytics',
    requireOrgContext,
    requireOrgPermission('ats:analytics_read'),
    requireOrgEntitlement('ats:analytics'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const [jobs, apps, upcomingInterviews] = await Promise.all([
          db
            .collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings)
            .find({ orgId: ctx.orgId }, { projection: { _id: 0, id: 1, title: 1, status: 1 } })
            .toArray(),
          db
            .collection<AtsApplicationRecord & { _id: string }>(B2B_COLLECTIONS.atsApplications)
            .find(
              { orgId: ctx.orgId },
              { projection: { _id: 0, jobId: 1, stage: 1, 'scoreBreakdown.overallScore': 1 } }
            )
            .toArray(),
          db.collection(B2B_COLLECTIONS.atsInterviews).countDocuments({
            orgId: ctx.orgId,
            status: 'scheduled',
            scheduledAt: { $gte: new Date().toISOString() },
          }),
        ]);

        const byStage: Record<AtsPipelineStage, number> = {
          new: 0,
          screening: 0,
          shortlisted: 0,
          interview: 0,
          offer: 0,
          hired: 0,
          rejected: 0,
        };
        const byJob = new Map<string, number>();
        let scoredCount = 0;
        let scoreSum = 0;

        for (const a of apps) {
          if (byStage[a.stage] !== undefined) byStage[a.stage] += 1;
          byJob.set(a.jobId, (byJob.get(a.jobId) || 0) + 1);
          const s = a.scoreBreakdown?.overallScore;
          if (typeof s === 'number' && Number.isFinite(s)) {
            scoredCount += 1;
            scoreSum += s;
          }
        }

        const jobTitleMap = new Map(jobs.map((j) => [j.id, j.title]));
        const topJobs = Array.from(byJob.entries())
          .map(([jobId, count]) => ({
            jobId,
            title: jobTitleMap.get(jobId) || 'Offre',
            applicationsCount: count,
          }))
          .sort((a, b) => b.applicationsCount - a.applicationsCount)
          .slice(0, 6);

        res.json({
          totalJobs: jobs.length,
          publishedJobs: jobs.filter((j) => j.status === 'published').length,
          totalApplications: apps.length,
          scoredApplications: scoredCount,
          averageScore: scoredCount > 0 ? Math.round(scoreSum / scoredCount) : null,
          upcomingInterviews,
          stages: ATS_PIPELINE_STAGES.map((stage) => ({ stage, count: byStage[stage] })),
          topJobs,
        });
      } catch {
        res.status(500).json({ error: 'Impossible de calculer les statistiques.' });
      }
    }
  );

  // Safe RFC-4180 CSV export with formula-injection neutralization
  router.get(
    '/org/:orgId/ats/export.csv',
    requireOrgContext,
    requireOrgPermission('ats:export'),
    requireOrgEntitlement('ats:exports'),
    async (req: Request, res: Response) => {
      try {
        const authReq = req as EvolysRequestWithAuth;
        const ctx = authReq.orgContext!;
        const db = await getDirectMongoDb();
        if (!db) {
          res.status(503).json({ error: 'MongoDB non configuré.' });
          return;
        }

        const apps = await db
          .collection<AtsApplicationRecord & { _id: string }>(B2B_COLLECTIONS.atsApplications)
          .find({ orgId: ctx.orgId }, { projection: { _id: 0 } })
          .sort({ createdAt: -1 })
          .limit(1000)
          .toArray();

        const jobs = await db
          .collection<JobPostingRecord & { _id: string }>(B2B_COLLECTIONS.jobPostings)
          .find({ orgId: ctx.orgId }, { projection: { _id: 0, id: 1, title: 1 } })
          .toArray();
        const jobMap = new Map(jobs.map((j) => [j.id, j.title]));

        const header = [
          'ID',
          'Candidat',
          'Email',
          'Téléphone',
          'Offre',
          'Étape',
          'Score explicable',
          'Date candidature',
        ];
        const rows = apps.map((a) => [
          escapeCsvCell(a.id),
          escapeCsvCell(a.candidateName),
          escapeCsvCell(a.candidateEmail),
          escapeCsvCell(a.candidatePhone || ''),
          escapeCsvCell(jobMap.get(a.jobId) || a.jobId),
          escapeCsvCell(a.stage),
          escapeCsvCell(
            a.scoreBreakdown ? `${a.scoreBreakdown.overallScore}/100` : 'Non évalué'
          ),
          escapeCsvCell(a.createdAt),
        ]);

        const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');

        await recordOrgAuditLog(db, {
          orgId: ctx.orgId,
          actorUid: authReq.authUid!,
          action: 'ats.exported_csv',
          resourceType: 'application',
          meta: { exportedCount: apps.length },
        });

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="evolys-ats-${ctx.orgId}.csv"`);
        res.send(`\uFEFF${csv}`);
      } catch {
        res.status(500).json({ error: 'Impossible d’exporter les candidatures.' });
      }
    }
  );

  return router;
}
