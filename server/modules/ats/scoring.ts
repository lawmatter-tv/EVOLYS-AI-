import type {
  AtsApplicationRecord,
  AtsPipelineStage,
  AtsScoreBreakdown,
  AtsScoreCriterion,
  JobPostingRecord,
} from '../../../src/types.js';

export const ATS_PIPELINE_STAGES: readonly AtsPipelineStage[] = [
  'new',
  'screening',
  'shortlisted',
  'interview',
  'offer',
  'hired',
  'rejected',
];

export function isValidPipelineStage(raw: unknown): raw is AtsPipelineStage {
  return typeof raw === 'string' && ATS_PIPELINE_STAGES.includes(raw as AtsPipelineStage);
}

const STOP_WORDS = new Set([
  'pour', 'avec', 'dans', 'plus', 'nous', 'vous', 'leur', 'leurs', 'cette', 'sont',
  'etre', 'être', 'avoir', 'faire', 'comme', 'tout', 'tous', 'toute', 'toutes',
  'sans', 'sous', 'entre', 'chez', 'vers', 'autre', 'autres', 'aussi', 'mais',
  'donc', 'alors', 'ainsi', 'très', 'tres', 'bien', 'poste', 'offre', 'mission',
  'missions', 'profil', 'equipe', 'équipe', 'travail', 'entreprise', 'recherche',
  'recherchons', 'experience', 'expérience', 'annees', 'années', 'niveau', 'sera',
  'with', 'from', 'that', 'this', 'have', 'will', 'your', 'about', 'team', 'work',
  'role', 'join', 'must', 'good', 'strong', 'years', 'experience', 'skills',
]);

function normalizeText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function tokenizeMeaningful(raw: string): string[] {
  const norm = normalizeText(raw);
  const parts = norm.split(/[^a-z0-9+#.]+/);
  const out = new Set<string>();
  for (const p of parts) {
    if (p.length < 3 || STOP_WORDS.has(p)) continue;
    out.add(p);
  }
  return Array.from(out);
}

function skillAppearsInCorpus(skill: string, corpusNorm: string): boolean {
  const target = normalizeText(skill).trim();
  if (!target) return false;
  if (corpusNorm.includes(target)) return true;
  // Multi-word skill partial token agreement (e.g. "gestion de projet")
  const tokens = tokenizeMeaningful(target);
  if (tokens.length >= 2) {
    const hits = tokens.filter((t) => corpusNorm.includes(t));
    return hits.length === tokens.length;
  }
  return false;
}

/**
 * Deterministic, explainable, unbiased ATS matching scorer.
 * - Evaluates ONLY job-relevant text (CV summary + cover letter).
 * - Explicitly ignores name, email domain, phone, photo, age, gender, nationality.
 * - ZERO artificial 80% floor: honest scores from 0 to 100.
 * - Always marks humanDecisionRequired: true.
 */
export function computeExplainableAtsScore(
  job: Pick<
    JobPostingRecord,
    'title' | 'description' | 'requiredSkills' | 'preferredSkills' | 'languages'
  >,
  application: Pick<AtsApplicationRecord, 'parsedCvSummary' | 'coverLetterText'>
): AtsScoreBreakdown {
  // Intentionally build corpus ONLY from job-relevant professional content
  const corpusNorm = normalizeText(
    [application.parsedCvSummary || '', application.coverLetterText || ''].join('\n')
  );

  const criteria: AtsScoreCriterion[] = [];
  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];

  const reqSkills = (job.requiredSkills || []).map((s) => s.trim()).filter(Boolean);
  const prefSkills = (job.preferredSkills || []).map((s) => s.trim()).filter(Boolean);
  const langs = (job.languages || []).map((s) => s.trim()).filter(Boolean);

  // 1. Required skills (weight 45)
  if (reqSkills.length > 0) {
    for (const s of reqSkills) {
      if (skillAppearsInCorpus(s, corpusNorm)) matchedSkills.push(s);
      else missingSkills.push(s);
    }
    const reqScore = Math.round(
      (matchedSkills.length / reqSkills.length) * 100
    );
    criteria.push({
      criterion: 'Compétences requises',
      score: reqScore,
      weight: 45,
      explanation: `${matchedSkills.length}/${reqSkills.length} compétences clés détectées dans le dossier.`,
    });
  } else {
    criteria.push({
      criterion: 'Compétences requises',
      score: 0,
      weight: 0,
      explanation: 'Aucune compétence obligatoire renseignée sur cette offre.',
    });
  }

  // 2. Preferred skills (weight 15)
  if (prefSkills.length > 0) {
    const hitPref = prefSkills.filter((s) => skillAppearsInCorpus(s, corpusNorm));
    const prefScore = Math.round((hitPref.length / prefSkills.length) * 100);
    criteria.push({
      criterion: 'Compétences appréciées',
      score: prefScore,
      weight: 15,
      explanation: `${hitPref.length}/${prefSkills.length} compétences complémentaires identifiées.`,
    });
  }

  // 3. Languages (weight 15)
  if (langs.length > 0) {
    const hitLangs = langs.filter((l) => skillAppearsInCorpus(l, corpusNorm));
    const langScore = Math.round((hitLangs.length / langs.length) * 100);
    criteria.push({
      criterion: 'Langues demandées',
      score: langScore,
      weight: 15,
      explanation: `${hitLangs.length}/${langs.length} langues mentionnées dans le profil.`,
    });
  }

  // 4. Job context / keyword relevance (weight 25)
  const jobTerms = Array.from(
    new Set([
      ...tokenizeMeaningful(job.title),
      ...tokenizeMeaningful(job.description).slice(0, 35),
    ])
  );
  if (jobTerms.length > 0 && corpusNorm.trim().length > 0) {
    const hits = jobTerms.filter((t) => corpusNorm.includes(t));
    const relScore = Math.min(100, Math.round((hits.length / jobTerms.length) * 100));
    criteria.push({
      criterion: 'Pertinence par rapport au poste',
      score: relScore,
      weight: 25,
      explanation: `${hits.length}/${jobTerms.length} termes métier clés retrouvés dans le CV et le message.`,
    });
  } else {
    criteria.push({
      criterion: 'Pertinence par rapport au poste',
      score: 0,
      weight: 25,
      explanation: corpusNorm.trim().length === 0
        ? 'Aucun texte CV ou message disponible pour l’analyse.'
        : 'Description de poste insuffisante pour évaluer la pertinence.',
    });
  }

  // Weighted average across active criteria (weight > 0)
  const active = criteria.filter((c) => c.weight > 0);
  const totalWeight = active.reduce((acc, c) => acc + c.weight, 0);
  const overallScore =
    totalWeight > 0
      ? Math.round(active.reduce((acc, c) => acc + c.score * c.weight, 0) / totalWeight)
      : 0;

  return {
    overallScore,
    criteria,
    matchedSkills,
    missingSkills,
    generatedAt: new Date().toISOString(),
    humanDecisionRequired: true,
  };
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and escapes RFC-4180 CSV cells.
 */
export function escapeCsvCell(raw: unknown): string {
  const str = String(raw ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"') || safe.includes(';')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function sanitizeMeetingLink(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const val = String(raw).trim();
  if (!val) return undefined;
  if (val.length > 300) throw new Error('Lien d’entretien trop long.');
  try {
    const parsed = new URL(/^https?:\/\//i.test(val) ? val : `https://${val}`);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Seuls les liens http:// ou https:// sont acceptés.');
    }
    return parsed.toString();
  } catch {
    // Allow physical address strings only if no suspicious URI scheme
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(val)) {
      throw new Error('Lien ou schéma non autorisé.');
    }
    return val.replace(/[\0\r]/g, '');
  }
}
