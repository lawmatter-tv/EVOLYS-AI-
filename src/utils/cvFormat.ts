import {
  AtsCheckItem,
  CvAnalysisResult,
  InterviewPrepResult,
  InterviewQuestionItem,
  JobMatchResult,
  RecreatedCvResult,
  StructuredCvData,
} from '../types';

export function normalizeStructuredCv(raw: unknown): StructuredCvData {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const toStringArray = (val: unknown): string[] => {
    if (Array.isArray(val)) {
      return val.map((v) => String(v || '').trim()).filter(Boolean);
    }
    if (typeof val === 'string') {
      return val
        .split(/[,;|•\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return [];
  };

  const experiences = Array.isArray(src.experiences)
    ? src.experiences
        .filter((e) => e && typeof e === 'object')
        .map((e) => {
          const item = e as Record<string, unknown>;
          return {
            role: String(item.role || '').trim(),
            company: String(item.company || '').trim(),
            period: String(item.period || '').trim(),
            location: String(item.location || '').trim(),
            bullets: toStringArray(item.bullets),
          };
        })
        .filter((e) => e.role || e.company || e.bullets.length > 0)
    : [];

  const education = Array.isArray(src.education)
    ? src.education
        .filter((e) => e && typeof e === 'object')
        .map((e) => {
          const item = e as Record<string, unknown>;
          return {
            degree: String(item.degree || '').trim(),
            school: String(item.school || '').trim(),
            period: String(item.period || '').trim(),
            details: String(item.details || '').trim(),
          };
        })
        .filter((e) => e.degree || e.school)
    : [];

  return {
    fullName: String(src.fullName || '').trim(),
    headline: String(src.headline || '').trim(),
    email: String(src.email || '').trim(),
    phone: String(src.phone || '').trim(),
    location: String(src.location || '').trim(),
    links: toStringArray(src.links),
    summary: String(src.summary || '').trim(),
    experiences,
    education,
    skills: toStringArray(src.skills),
    languages: toStringArray(src.languages),
    certifications: toStringArray(src.certifications),
    interests: toStringArray(src.interests),
    additionalInfo: String(src.additionalInfo || '').trim(),
  };
}

export function formatStructuredCvAsText(cvInput: StructuredCvData | unknown): string {
  const cv = normalizeStructuredCv(cvInput);
  const lines: string[] = [];

  if (cv.fullName) lines.push(cv.fullName);
  if (cv.headline) lines.push(cv.headline);
  const contacts = [cv.email, cv.phone, cv.location, ...cv.links].filter(Boolean);
  if (contacts.length > 0) lines.push(contacts.join(' | '));

  if (cv.summary) {
    lines.push('', 'PROFIL', cv.summary);
  }

  if (cv.experiences.length > 0) {
    lines.push('', 'EXPÉRIENCES PROFESSIONNELLES');
    for (const exp of cv.experiences) {
      const header = [exp.role, exp.company, exp.period, exp.location]
        .filter(Boolean)
        .join(' — ');
      if (header) lines.push(header);
      for (const bullet of exp.bullets) {
        lines.push(`- ${bullet}`);
      }
    }
  }

  if (cv.education.length > 0) {
    lines.push('', 'FORMATION');
    for (const edu of cv.education) {
      const row = [edu.degree, edu.school, edu.period, edu.details]
        .filter(Boolean)
        .join(' — ');
      if (row) lines.push(`- ${row}`);
    }
  }

  if (cv.skills.length > 0) {
    lines.push('', 'COMPÉTENCES', cv.skills.join(', '));
  }

  if (cv.languages.length > 0) {
    lines.push('', 'LANGUES', cv.languages.join(', '));
  }

  if (cv.certifications.length > 0) {
    lines.push('', 'CERTIFICATIONS', cv.certifications.join(', '));
  }

  if (cv.interests && cv.interests.length > 0) {
    lines.push('', "CENTRES D'INTÉRÊT", cv.interests.join(', '));
  }

  if (cv.additionalInfo && cv.additionalInfo.trim()) {
    lines.push('', 'INFORMATIONS SUPPLÉMENTAIRES', cv.additionalInfo.trim());
  }

  return lines.join('\n').trim();
}

export function buildCvTextForTools(
  analysis?: CvAnalysisResult | null,
  recreated?: RecreatedCvResult | null
): string {
  if (recreated?.cv) {
    const formatted = formatStructuredCvAsText(recreated.cv);
    if (formatted) return formatted;
  }

  if (!analysis) return '';

  const structuredText = formatStructuredCvAsText(analysis.structuredCv);
  const rawExtracted = (analysis.extractedText || '').trim();

  if (structuredText && rawExtracted) {
    // Combine structured summary + full extracted text if the raw text carries extra details
    if (rawExtracted.length > structuredText.length + 120) {
      return `${structuredText}\n\n---\n${rawExtracted}`;
    }
    return structuredText.length >= rawExtracted.length ? structuredText : rawExtracted;
  }

  return structuredText || rawExtracted;
}

export function buildLinkedInProfileJson(cvInput: StructuredCvData | unknown): string {
  const cv = normalizeStructuredCv(cvInput);
  const nameParts = cv.fullName.trim().split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || '';
  const lastName = nameParts.slice(1).join(' ');

  const payload = {
    schema: 'evolys-linkedin-autofill-v1',
    profile: {
      firstName,
      lastName,
      fullName: cv.fullName,
      headline: cv.headline,
      location: cv.location,
      email: cv.email,
      phone: cv.phone,
      links: cv.links,
      about: cv.summary,
    },
    experience: cv.experiences.map((exp) => ({
      title: exp.role,
      companyName: exp.company,
      dateRange: exp.period,
      location: exp.location,
      description: exp.bullets
        .map((b) => b.trim())
        .filter(Boolean)
        .map((b) => `• ${b}`)
        .join('\n'),
      highlights: exp.bullets.filter((b) => b.trim().length > 0),
    })),
    education: cv.education.map((edu) => ({
      degree: edu.degree,
      school: edu.school,
      dateRange: edu.period,
      notes: edu.details,
    })),
    skills: cv.skills,
    languages: cv.languages,
    certifications: cv.certifications,
    interests: cv.interests || [],
    additionalInfo: cv.additionalInfo || '',
  };

  return JSON.stringify(payload, null, 2);
}

export function buildLinkedInProfileText(
  cvInput: StructuredCvData | unknown,
  lang: 'fr' | 'en' = 'fr'
): string {
  const cv = normalizeStructuredCv(cvInput);
  const isEn = lang === 'en';
  const sections: string[] = [];

  sections.push(
    isEn ? '=== LINKEDIN HEADLINE ===' : '=== TITRE DU PROFIL LINKEDIN ===',
    cv.headline || cv.experiences[0]?.role || cv.fullName
  );

  if (cv.location || cv.links.length > 0) {
    sections.push(
      '',
      isEn ? '=== LOCATION & LINKS ===' : '=== LOCALISATION & LIENS ===',
      [cv.location, ...cv.links].filter(Boolean).join(' | ')
    );
  }

  if (cv.summary) {
    sections.push('', isEn ? '=== ABOUT ===' : '=== INFOS / À PROPOS ===', cv.summary);
  }

  if (cv.experiences.length > 0) {
    sections.push('', isEn ? '=== EXPERIENCE ===' : '=== EXPÉRIENCE PROFESSIONNELLE ===');
    for (const exp of cv.experiences) {
      sections.push(
        `${exp.role}${exp.company ? ` @ ${exp.company}` : ''}${exp.period ? ` (${exp.period})` : ''}${exp.location ? ` · ${exp.location}` : ''}`
      );
      for (const b of exp.bullets.filter((item) => item.trim())) {
        sections.push(`• ${b.trim()}`);
      }
      sections.push('');
    }
  }

  if (cv.education.length > 0) {
    sections.push(isEn ? '=== EDUCATION ===' : '=== FORMATION ===');
    for (const edu of cv.education) {
      sections.push(
        [edu.degree, edu.school, edu.period, edu.details].filter(Boolean).join(' — ')
      );
    }
    sections.push('');
  }

  if (cv.skills.length > 0) {
    sections.push(
      isEn ? '=== SKILLS (TOP KEYWORDS) ===' : '=== COMPÉTENCES (MOTS-CLÉS LINKEDIN) ===',
      cv.skills.join(' · ')
    );
  }

  if (cv.languages.length > 0) {
    sections.push('', isEn ? '=== LANGUAGES ===' : '=== LANGUES ===', cv.languages.join(', '));
  }

  if (cv.certifications.length > 0) {
    sections.push(
      '',
      isEn ? '=== LICENSES & CERTIFICATIONS ===' : '=== LICENCES & CERTIFICATIONS ===',
      cv.certifications.join(', ')
    );
  }

  if (cv.interests && cv.interests.length > 0) {
    sections.push(
      '',
      isEn ? '=== INTERESTS ===' : "=== CENTRES D'INTÉRÊT ===",
      cv.interests.join(', ')
    );
  }

  if (cv.additionalInfo && cv.additionalInfo.trim()) {
    sections.push(
      '',
      isEn ? '=== ADDITIONAL INFORMATION ===' : '=== INFORMATIONS SUPPLÉMENTAIRES ===',
      cv.additionalInfo.trim()
    );
  }

  return sections.join('\n').trim();
}

export function normalizeAnalysisResult(
  rawInput: unknown,
  fallbackFileName = 'CV_importe.pdf'
): CvAnalysisResult {
  const raw = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Record<string, unknown>;
  const structuredCv = normalizeStructuredCv(raw.structuredCv);
  const formattedFallback = formatStructuredCvAsText(structuredCv);
  const extractedText = String(raw.extractedText || '').trim() || formattedFallback;

  const atsChecks: AtsCheckItem[] = Array.isArray(raw.atsChecks)
    ? raw.atsChecks
        .filter((c) => c && typeof c === 'object')
        .map((c, idx) => {
          const item = c as Record<string, unknown>;
          const statusRaw = String(item.status || 'warning');
          const status: AtsCheckItem['status'] =
            statusRaw === 'passed' || statusRaw === 'failed' ? statusRaw : 'warning';
          return {
            id: String(item.id || `check_${idx}`),
            label: String(item.label || `Critère ${idx + 1}`),
            pointsEarned: Number(item.pointsEarned ?? 0) || 0,
            maxPoints: Number(item.maxPoints ?? 10) || 10,
            status,
            finding: String(item.finding || ''),
            explanation: String(item.explanation || ''),
            howToFix: String(item.howToFix || ''),
          };
        })
    : [];

  const formatScore = Math.max(
    0,
    Math.min(100, Math.round(Number(raw.formatScore ?? 0) || 0))
  );
  const contentScore = Math.max(
    0,
    Math.min(100, Math.round(Number(raw.contentScore ?? 0) || 0))
  );

  const radarRaw =
    raw.radarMetrics && typeof raw.radarMetrics === 'object'
      ? (raw.radarMetrics as Record<string, unknown>)
      : undefined;

  return {
    fileName: String(raw.fileName || fallbackFileName),
    analyzedAt: String(raw.analyzedAt || new Date().toISOString()),
    extractedText,
    formatScore,
    contentScore,
    formatVerdict: String(raw.formatVerdict || ''),
    contentVerdict: String(raw.contentVerdict || ''),
    summaryBanner: String(raw.summaryBanner || ''),
    potentialGainPoints: Math.max(
      0,
      Math.round(Number(raw.potentialGainPoints ?? Math.max(0, 100 - formatScore)) || 0)
    ),
    radarMetrics: radarRaw
      ? {
          atsCompatibility: Number(radarRaw.atsCompatibility ?? formatScore) || formatScore,
          skillRelevance: Number(radarRaw.skillRelevance ?? 65) || 65,
          experienceImpact: Number(radarRaw.experienceImpact ?? contentScore) || contentScore,
          quantifiedResults: Number(radarRaw.quantifiedResults ?? 45) || 45,
          sectionStructure: Number(radarRaw.sectionStructure ?? formatScore) || formatScore,
          readability: Number(radarRaw.readability ?? formatScore) || formatScore,
        }
      : undefined,
    atsChecks,
    contentPassedChecks: Array.isArray(raw.contentPassedChecks)
      ? raw.contentPassedChecks.map((x) => {
          const item = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
          return {
            title: String(item.title || ''),
            detail: String(item.detail || ''),
          };
        })
      : [],
    contentIssues: Array.isArray(raw.contentIssues)
      ? raw.contentIssues.map((x, idx) => {
          const item = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
          return {
            id: String(item.id || `ci_${idx}`),
            title: String(item.title || ''),
            summary: String(item.summary || ''),
            whyItMatters: String(item.whyItMatters || ''),
            fromYourCv: String(item.fromYourCv || ''),
            howToImprove: String(item.howToImprove || ''),
            severity: item.severity === 'high' ? 'high' : 'medium',
          };
        })
      : [],
    quickWins: Array.isArray(raw.quickWins)
      ? raw.quickWins.map((x, idx) => {
          const item = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
          return {
            id: String(item.id || `qw_${idx}`),
            title: String(item.title || ''),
            pointsGain: Number(item.pointsGain ?? 0) || 0,
            description: String(item.description || ''),
            targetSection: String(item.targetSection || 'general'),
          };
        })
      : [],
    lineByLineFeedback: Array.isArray(raw.lineByLineFeedback)
      ? raw.lineByLineFeedback.map((x, idx) => {
          const item = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
          return {
            id: String(item.id || `lb_${idx}`),
            section: String(item.section || 'Expérience'),
            originalLine: String(item.originalLine || ''),
            issue: String(item.issue || ''),
            improvedLine: String(item.improvedLine || ''),
            rationale: String(item.rationale || ''),
          };
        })
      : [],
    structuredCv,
  };
}

export function normalizeJobMatchResult(rawInput: unknown): JobMatchResult {
  const raw = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Record<string, unknown>;
  const toArr = (v: unknown): string[] =>
    Array.isArray(v) ? v.map((s) => String(s || '').trim()).filter(Boolean) : [];

  return {
    matchScore: Math.max(0, Math.min(100, Math.round(Number(raw.matchScore ?? 0) || 0))),
    roleFitSummary: String(raw.roleFitSummary || ''),
    matchedKeywords: toArr(raw.matchedKeywords),
    missingKeywords: toArr(raw.missingKeywords),
    exactAdditions: Array.isArray(raw.exactAdditions)
      ? raw.exactAdditions
          .filter((a) => a && typeof a === 'object')
          .map((a) => {
            const item = a as Record<string, unknown>;
            return {
              targetSection: String(item.targetSection || ''),
              suggestion: String(item.suggestion || ''),
              reason: String(item.reason || ''),
            };
          })
      : [],
  };
}

export function normalizeInterviewPrepResult(rawInput: unknown): InterviewPrepResult {
  const raw = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Record<string, unknown>;
  const questions: InterviewQuestionItem[] = Array.isArray(raw.questions)
    ? raw.questions
        .filter((q) => q && typeof q === 'object')
        .map((q, idx) => {
          const item = q as Record<string, unknown>;
          const starRaw =
            item.starBreakdown && typeof item.starBreakdown === 'object'
              ? (item.starBreakdown as Record<string, unknown>)
              : undefined;
          return {
            id: String(item.id || `iq_${idx + 1}`),
            category: String(item.category || 'Entretien'),
            question: String(item.question || ''),
            whyRecruiterAsks: String(item.whyRecruiterAsks || ''),
            starAnswerGuide: String(item.starAnswerGuide || ''),
            starBreakdown: starRaw
              ? {
                  situation: String(starRaw.situation || ''),
                  task: String(starRaw.task || ''),
                  action: String(starRaw.action || ''),
                  result: String(starRaw.result || ''),
                }
              : undefined,
          };
        })
        .filter((q) => q.question.length > 0)
    : [];

  return {
    focusSummary: String(raw.focusSummary || ''),
    questions,
  };
}
