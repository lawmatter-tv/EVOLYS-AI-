import type {
  JobPostingRecord,
  JobPostingStatus,
} from '../../../src/types.js';

export type ValidatedJobFields = Omit<
  JobPostingRecord,
  'id' | 'orgId' | 'createdByUid' | 'publishedAt' | 'createdAt' | 'updatedAt'
>;

const ALLOWED_TYPES = new Set<JobPostingRecord['opportunityType']>([
  'job',
  'internship',
  'scholarship',
  'training',
  'program',
  'contest',
]);

const ALLOWED_REMOTE = new Set<JobPostingRecord['remoteMode']>([
  'onsite',
  'hybrid',
  'remote',
]);

const ALLOWED_STATUSES = new Set<JobPostingStatus>([
  'draft',
  'published',
  'suspended',
  'closed',
]);

function cleanStr(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\0\r]/g, '').trim().slice(0, maxLen);
}

function cleanStringList(raw: unknown, maxItems: number, maxLen = 60): string[] {
  const source = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;\n]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of source) {
    const s = cleanStr(item, maxLen);
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function parseOptionalIsoDeadline(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const val = String(raw).trim();
  if (!val) return undefined;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) {
    throw new Error('Date limite invalide.');
  }
  // If YYYY-MM-DD was provided, pin end-of-day UTC so the offer stays open that day
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    return `${val}T23:59:59.000Z`;
  }
  return d.toISOString();
}

export function isValidJobStatus(raw: unknown): raw is JobPostingStatus {
  return typeof raw === 'string' && ALLOWED_STATUSES.has(raw as JobPostingStatus);
}

export function isJobExpired(deadlineAt: string | undefined | null, nowMs = Date.now()): boolean {
  if (!deadlineAt) return false;
  const ms = Date.parse(deadlineAt);
  if (!Number.isFinite(ms)) return false;
  return ms < nowMs;
}

export function validateJobPostingInput(raw: unknown): ValidatedJobFields {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const title = cleanStr(body.title, 160);
  const sector = cleanStr(body.sector, 100);
  const description = cleanStr(body.description, 8000);
  const location = cleanStr(body.location, 120);
  const country = cleanStr(body.country, 80);

  if (title.length < 3) throw new Error('Le titre de l’offre est requis (minimum 3 caractères).');
  if (sector.length < 2) throw new Error('Le secteur d’activité est requis.');
  if (description.length < 20) {
    throw new Error('La description doit contenir au moins 20 caractères.');
  }
  if (location.length < 2) throw new Error('La ville ou zone de travail est requise.');
  if (country.length < 2) throw new Error('Le pays est requis.');

  const opportunityType = ALLOWED_TYPES.has(body.opportunityType as JobPostingRecord['opportunityType'])
    ? (body.opportunityType as JobPostingRecord['opportunityType'])
    : 'job';
  const remoteMode = ALLOWED_REMOTE.has(body.remoteMode as JobPostingRecord['remoteMode'])
    ? (body.remoteMode as JobPostingRecord['remoteMode'])
    : 'onsite';
  const status: JobPostingStatus =
    body.status === 'published' ? 'published' : 'draft';

  return {
    title,
    opportunityType,
    sector,
    description,
    location,
    country,
    remoteMode,
    contractType: cleanStr(body.contractType, 60) || undefined,
    experienceLevel: cleanStr(body.experienceLevel, 60) || undefined,
    requiredSkills: cleanStringList(body.requiredSkills, 30),
    preferredSkills: cleanStringList(body.preferredSkills, 30),
    languages: cleanStringList(body.languages, 10, 40),
    deadlineAt: parseOptionalIsoDeadline(body.deadlineAt),
    status,
  };
}

export function validateJobUpdateInput(raw: unknown): Partial<Omit<ValidatedJobFields, 'status'>> {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const patch: Partial<Omit<ValidatedJobFields, 'status'>> = {};

  if ('title' in body) {
    const v = cleanStr(body.title, 160);
    if (v.length < 3) throw new Error('Le titre doit contenir au moins 3 caractères.');
    patch.title = v;
  }
  if ('opportunityType' in body && ALLOWED_TYPES.has(body.opportunityType as JobPostingRecord['opportunityType'])) {
    patch.opportunityType = body.opportunityType as JobPostingRecord['opportunityType'];
  }
  if ('sector' in body) {
    const v = cleanStr(body.sector, 100);
    if (v.length < 2) throw new Error('Le secteur d’activité est requis.');
    patch.sector = v;
  }
  if ('description' in body) {
    const v = cleanStr(body.description, 8000);
    if (v.length < 20) throw new Error('La description doit contenir au moins 20 caractères.');
    patch.description = v;
  }
  if ('location' in body) {
    const v = cleanStr(body.location, 120);
    if (v.length < 2) throw new Error('La localisation est requise.');
    patch.location = v;
  }
  if ('country' in body) {
    const v = cleanStr(body.country, 80);
    if (v.length < 2) throw new Error('Le pays est requis.');
    patch.country = v;
  }
  if ('remoteMode' in body && ALLOWED_REMOTE.has(body.remoteMode as JobPostingRecord['remoteMode'])) {
    patch.remoteMode = body.remoteMode as JobPostingRecord['remoteMode'];
  }
  if ('contractType' in body) patch.contractType = cleanStr(body.contractType, 60) || undefined;
  if ('experienceLevel' in body) patch.experienceLevel = cleanStr(body.experienceLevel, 60) || undefined;
  if ('requiredSkills' in body) patch.requiredSkills = cleanStringList(body.requiredSkills, 30);
  if ('preferredSkills' in body) patch.preferredSkills = cleanStringList(body.preferredSkills, 30);
  if ('languages' in body) patch.languages = cleanStringList(body.languages, 10, 40);
  if ('deadlineAt' in body) patch.deadlineAt = parseOptionalIsoDeadline(body.deadlineAt);

  return patch;
}

export function buildJobFingerprint(job: Pick<JobPostingRecord, 'orgId' | 'title' | 'location' | 'country'>): string {
  const norm = (s: string) =>
    String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  return `${job.orgId}::${norm(job.title)}::${norm(job.location)}::${norm(job.country)}`;
}

/**
 * Pure transparent skill overlap ratio (no artificial 80% floor).
 */
export function computeTransparentSkillOverlap(
  requiredSkills: string[],
  candidateSkills: string[]
): { matchedCount: number; requiredCount: number; percent: number | null; matched: string[]; missing: string[] } {
  const req = (requiredSkills || []).map((s) => s.trim()).filter(Boolean);
  if (req.length === 0) {
    return { matchedCount: 0, requiredCount: 0, percent: null, matched: [], missing: [] };
  }
  const candNorm = new Set((candidateSkills || []).map((s) => s.trim().toLowerCase()).filter(Boolean));
  const matched: string[] = [];
  const missing: string[] = [];
  for (const skill of req) {
    const lower = skill.toLowerCase();
    const isHit =
      candNorm.has(lower) ||
      Array.from(candNorm).some((c) => c.length >= 3 && (c.includes(lower) || lower.includes(c)));
    if (isHit) matched.push(skill);
    else missing.push(skill);
  }
  return {
    matchedCount: matched.length,
    requiredCount: req.length,
    percent: Math.round((matched.length / req.length) * 100),
    matched,
    missing,
  };
}

export function sanitizeJobPostingView(doc: JobPostingRecord & { _id?: unknown }): JobPostingRecord {
  return {
    id: doc.id,
    orgId: doc.orgId,
    createdByUid: doc.createdByUid,
    title: doc.title,
    opportunityType: doc.opportunityType,
    sector: doc.sector,
    description: doc.description,
    location: doc.location,
    country: doc.country,
    remoteMode: doc.remoteMode,
    contractType: doc.contractType,
    experienceLevel: doc.experienceLevel,
    requiredSkills: doc.requiredSkills || [],
    preferredSkills: doc.preferredSkills || [],
    languages: doc.languages || [],
    deadlineAt: doc.deadlineAt,
    status: doc.status,
    publishedAt: doc.publishedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}
