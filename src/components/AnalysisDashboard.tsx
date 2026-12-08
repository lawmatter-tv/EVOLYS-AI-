import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileCheck2,
  FileEdit,
  FileText,
  Globe,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Share2,
  Tag,
  Target,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { AppLanguage, CandidateApplication, CvAnalysisResult } from '../types';
import { createAtsShareLinkRequest } from '../utils/api';
import { CollapsibleSection } from './CollapsibleSection';
import { ScoreGauge } from './ScoreGauge';

export type WorkspaceToolTarget =
  | 'line-feedback'
  | 'recreate'
  | 'job-feed'
  | 'compare-offer'
  | 'companies'
  | 'cover-letter'
  | 'interview';

interface AnalysisDashboardProps {
  analysis: CvAnalysisResult;
  targetRole: string;
  onUpdateTargetRole: (role: string) => void;
  onReanalyzeWithRole: () => void;
  onInsertKeywordToCv: (keyword: string) => void;
  onReplaceCv: () => void;
  onOpenTool: (tool: WorkspaceToolTarget) => void;
  language: AppLanguage;
  isReanalyzing: boolean;
  applications?: CandidateApplication[];
  onOpenApplications?: () => void;
}

function normalizeForMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function getSuggestedKeywordsForRole(
  targetRole: string,
  headline: string,
  language: AppLanguage
): string[] {
  const roleContext = normalizeForMatch(`${targetRole} ${headline}`);
  const isEn = language === 'en';

  if (/(develop|dev|software|web|frontend|backend|fullstack|ingenieur logiciel|programmer)/.test(roleContext)) {
    return isEn
      ? [
          'TypeScript',
          'React',
          'Node.js',
          'REST APIs',
          'SQL & Databases',
          'Docker',
          'CI/CD',
          'Git & Code Review',
          'Automated Testing',
          'System Architecture',
          'Agile / Scrum',
          'Web Performance',
        ]
      : [
          'TypeScript',
          'React',
          'Node.js',
          'API REST',
          'SQL & Bases de données',
          'Docker',
          'CI/CD',
          'Git',
          'Tests automatisés',
          'Architecture logicielle',
          'Agile / Scrum',
          'Sécurité applicative',
        ];
  }

  if (/(data|analyste|bi|intelligence|machine learning|scientist|statist)/.test(roleContext)) {
    return isEn
      ? [
          'Python',
          'SQL',
          'Power BI',
          'Tableau',
          'ETL Pipelines',
          'Statistical Modeling',
          'KPI Reporting',
          'Data Governance',
          'Excel (VBA / Power Query)',
          'A/B Testing',
        ]
      : [
          'Python',
          'SQL',
          'Power BI',
          'Tableau',
          'Pipelines ETL',
          'Modélisation statistique',
          'Reporting KPI',
          'Gouvernance des données',
          'Excel avancé',
          'Analyse prédictive',
        ];
  }

  if (/(financ|comptab|audit|tresor|controle de gestion|fiscal|syscohada)/.test(roleContext)) {
    return isEn
      ? [
          'IFRS',
          'Financial Modeling',
          'Budget Control',
          'Bank Reconciliation',
          'Monthly Closing',
          'Internal Audit',
          'Cash Flow Management',
          'Tax Compliance',
          'ERP (SAP / Sage)',
          'Variance Analysis',
        ]
      : [
          'SYSCOHADA',
          'Normes IFRS',
          'Contrôle de gestion',
          'Rapprochement bancaire',
          'Clôture mensuelle',
          'Audit interne',
          'Gestion de trésorerie',
          'Fiscalité',
          'Sage Saari / SAP',
          'Analyse des écarts',
        ];
  }

  if (/(rh|ressources humaines|recrut|paie|talent|human resources|hr)/.test(roleContext)) {
    return isEn
      ? [
          'Talent Acquisition',
          'Payroll Management',
          'Labor Law Compliance',
          'HRIS Administration',
          'Onboarding',
          'Performance Reviews',
          'Training & Development',
          'Employer Branding',
          'Employee Relations',
          'KPI HR Analytics',
        ]
      : [
          'Recrutement & Sourcing',
          'Gestion de la paie',
          'Droit du travail',
          'SIRH',
          'Intégration (Onboarding)',
          'Entretiens annuels',
          'Plan de formation',
          'Marque employeur',
          'GPEC',
          'Tableaux de bord RH',
        ];
  }

  if (/(commerc|vente|sales|marketing|business develop|account|client|growth)/.test(roleContext)) {
    return isEn
      ? [
          'B2B Prospecting',
          'Sales Pipeline Management',
          'CRM (HubSpot / Salesforce)',
          'Contract Negotiation',
          'Account Retention',
          'Revenue Growth',
          'Lead Generation',
          'SEO / SEA Campaigns',
          'ROI Analysis',
          'Key Account Management',
        ]
      : [
          'Prospection B2B',
          'Gestion du pipeline',
          'CRM (HubSpot / Salesforce)',
          'Négociation commerciale',
          'Fidélisation client',
          'Développement chiffre d’affaires',
          'Acquisition de leads',
          'Stratégie SEO / SEA',
          'Analyse ROI',
          'Grands Comptes',
        ];
  }

  if (/(logist|supply|achat|transit|douane|stock|procurement|transport)/.test(roleContext)) {
    return isEn
      ? [
          'Supply Chain Optimization',
          'Inventory Management',
          'Procurement',
          'Incoterms',
          'Customs & Transit',
          'Supplier Negotiation',
          'ERP / WMS',
          'Demand Planning',
          'Cost Reduction',
          'Logistics KPIs',
        ]
      : [
          'Optimisation Supply Chain',
          'Gestion des stocks',
          'Approvisionnement',
          'Incoterms',
          'Transit & Douanes',
          'Négociation fournisseurs',
          'ERP / WMS',
          'Planification de la demande',
          'Réduction des coûts',
          'KPI Logistiques',
        ];
  }

  if (/(projet|project|manager|direct|responsable|chef|product|scrum|ops|coordin)/.test(roleContext)) {
    return isEn
      ? [
          'Project Management',
          'Agile / Scrum',
          'Budget Tracking',
          'Risk Management',
          'Stakeholder Alignment',
          'KPI & Executive Reporting',
          'Change Management',
          'Cross-Functional Leadership',
          'Process Optimization',
          'Strategic Planning',
        ]
      : [
          'Gestion de projet',
          'Méthodologie Agile / Scrum',
          'Suivi budgétaire',
          'Gestion des risques',
          'Coordination parties prenantes',
          'Reporting KPI',
          'Conduite du changement',
          'Management transversal',
          'Optimisation des processus',
          'Planification stratégique',
        ];
  }

  if (/(sante|medic|infirm|pharmac|cliniqu|health|nurse|doctor)/.test(roleContext)) {
    return isEn
      ? [
          'Patient Care',
          'Clinical Protocols',
          'Electronic Health Records',
          'Pharmacovigilance',
          'Hygiene & Safety Standards',
          'Multidisciplinary Coordination',
          'Diagnostic Support',
          'Quality Assurance',
        ]
      : [
          'Prise en charge patient',
          'Protocoles cliniques',
          'Dossier patient informatisé',
          'Pharmacovigilance',
          'Normes Hygiène & Sécurité',
          'Coordination pluridisciplinaire',
          'Assurance qualité',
          'Éducation thérapeutique',
        ];
  }

  return isEn
    ? [
        'Project Management',
        'KPI & Data Reporting',
        'Process Optimization',
        'Cross-Team Collaboration',
        'Client Relationship',
        'Microsoft Excel / Office',
        'Strategic Communication',
        'Problem Solving',
        'Quality Assurance',
        'Time Management',
      ]
    : [
        'Gestion de projet',
        'Reporting KPI',
        'Optimisation des processus',
        'Travail en équipe pluridisciplinaire',
        'Relation client',
        'Maîtrise Excel & Suite Office',
        'Communication stratégique',
        'Résolution de problèmes',
        'Assurance qualité',
        'Gestion des priorités',
      ];
}

export const AnalysisDashboard: React.FC<AnalysisDashboardProps> = ({
  analysis,
  targetRole,
  onUpdateTargetRole,
  onReanalyzeWithRole,
  onInsertKeywordToCv,
  onReplaceCv,
  onOpenTool,
  language,
  isReanalyzing,
  applications = [],
  onOpenApplications,
}) => {
  const [showAllFormatChecks, setShowAllFormatChecks] = useState(false);
  const [showPassedContent, setShowPassedContent] = useState(false);
  const [editingRole, setEditingRole] = useState(false);
  const [customKeyword, setCustomKeyword] = useState('');
  const [lastAddedKeyword, setLastAddedKeyword] = useState<string | null>(null);
  const [showRawCvPreview, setShowRawCvPreview] = useState(false);

  const [shareLoading, setShareLoading] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareExpiresAt, setShareExpiresAt] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  const isEn = language === 'en';
  const visibleChecks = showAllFormatChecks
    ? analysis.atsChecks
    : analysis.atsChecks.slice(0, 5);

  const radarData = useMemo(() => {
    const metrics = analysis.radarMetrics;
    const skillsCount = analysis.structuredCv.skills?.length || 0;
    const fallbackSkills = Math.min(96, Math.max(40, skillsCount * 7 + 30));
    const checkScore = (id: string, fallback: number) => {
      const found = analysis.atsChecks.find((c) => c.id === id);
      if (!found || found.maxPoints <= 0) return fallback;
      return Math.round((found.pointsEarned / found.maxPoints) * 100);
    };

    const resolved = {
      atsCompatibility: metrics?.atsCompatibility ?? analysis.formatScore,
      skillRelevance: metrics?.skillRelevance ?? fallbackSkills,
      experienceImpact: metrics?.experienceImpact ?? analysis.contentScore,
      quantifiedResults:
        metrics?.quantifiedResults ?? Math.max(25, analysis.contentScore - 12),
      sectionStructure:
        metrics?.sectionStructure ?? checkScore('clear_headings', analysis.formatScore),
      readability:
        metrics?.readability ?? checkScore('readable_text', analysis.formatScore),
    };

    const roleLower = (targetRole || '').toLowerCase();
    const isTech = /d[ée]velop|dev|ingénieur|engineer|data|it|cloud|cyber|software|web|tech/.test(
      roleLower
    );
    const isMgmtOrSales =
      /chef|manager|direct|responsable|commercial|vente|finance|comptab|marketing|projet/.test(
        roleLower
      );

    const targets = {
      atsCompatibility: roleLower ? 88 : 84,
      skillRelevance: isTech ? 92 : roleLower ? 86 : 80,
      experienceImpact: isMgmtOrSales ? 90 : roleLower ? 85 : 80,
      quantifiedResults: isMgmtOrSales ? 86 : isTech ? 80 : 76,
      sectionStructure: 88,
      readability: 86,
    };

    return [
      {
        axis: isEn ? 'ATS Fit' : 'Compatibilité ATS',
        score: resolved.atsCompatibility,
        target: targets.atsCompatibility,
        fullMark: 100,
      },
      {
        axis: isEn ? 'Skills' : 'Compétences',
        score: resolved.skillRelevance,
        target: targets.skillRelevance,
        fullMark: 100,
      },
      {
        axis: isEn ? 'Impact' : 'Impact exp.',
        score: resolved.experienceImpact,
        target: targets.experienceImpact,
        fullMark: 100,
      },
      {
        axis: isEn ? 'Metrics' : 'Résultats chiffrés',
        score: resolved.quantifiedResults,
        target: targets.quantifiedResults,
        fullMark: 100,
      },
      {
        axis: isEn ? 'Structure' : 'Structure',
        score: resolved.sectionStructure,
        target: targets.sectionStructure,
        fullMark: 100,
      },
      {
        axis: isEn ? 'Clarity' : 'Lisibilité',
        score: resolved.readability,
        target: targets.readability,
        fullMark: 100,
      },
    ];
  }, [analysis, targetRole, isEn]);

  const targetSeriesLabel = targetRole.trim()
    ? `${isEn ? 'Target:' : 'Exigences :'} ${targetRole.trim().slice(0, 22)}`
    : isEn
      ? 'Role Standard'
      : 'Standard du poste';

  const keywordAnalysis = useMemo(() => {
    const suggested = getSuggestedKeywordsForRole(
      targetRole,
      analysis.structuredCv.headline || '',
      language
    );
    const haystack = normalizeForMatch(
      `${analysis.extractedText || ''} ${(analysis.structuredCv.skills || []).join(' ')}`
    );

    const present: string[] = [];
    const missing: string[] = [];

    for (const kw of suggested) {
      const normalizedKw = normalizeForMatch(kw);
      // Match either full phrase or primary token (e.g., "CRM (HubSpot / Salesforce)" -> "crm" or "hubspot")
      const corePart = normalizedKw.split('(')[0].trim();
      const tokens = corePart
        .split(/[\/,&]/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2);
      const isFound =
        haystack.includes(normalizedKw) ||
        (corePart.length >= 2 && haystack.includes(corePart)) ||
        tokens.some((tok) => tok.length >= 3 && haystack.includes(tok));

      if (isFound) {
        present.push(kw);
      } else {
        missing.push(kw);
      }
    }

    return {
      total: suggested.length,
      present,
      missing,
      coveragePct: suggested.length > 0 ? Math.round((present.length / suggested.length) * 100) : 100,
    };
  }, [analysis.extractedText, analysis.structuredCv.skills, analysis.structuredCv.headline, targetRole, language]);

  const handleQuickInsertKeyword = (keyword: string) => {
    const clean = keyword.trim();
    if (!clean) return;
    onInsertKeywordToCv(clean);
    setLastAddedKeyword(clean);
  };

  const handleAddCustomKeyword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customKeyword.trim()) return;
    handleQuickInsertKeyword(customKeyword.trim());
    setCustomKeyword('');
  };

  const handleShareAnalysis = async () => {
    setShareLoading(true);
    setShareError(null);
    setShareCopied(false);
    try {
      const candidateLabel =
        (analysis.structuredCv.fullName || '').trim() ||
        (isEn ? 'EVOLYS Candidate' : 'Candidat EVOLYS');
      const res = await createAtsShareLinkRequest({
        fileName: analysis.fileName,
        candidateLabel,
        targetRole: targetRole.trim(),
        analyzedAt: analysis.analyzedAt,
        language,
        formatScore: analysis.formatScore,
        contentScore: analysis.contentScore,
        formatVerdict: analysis.formatVerdict,
        contentVerdict: analysis.contentVerdict,
        summaryBanner: analysis.summaryBanner,
        potentialGainPoints: analysis.potentialGainPoints,
        radarData: radarData.map((r) => ({
          axis: r.axis,
          score: r.score,
          target: r.target,
        })),
        atsChecks: analysis.atsChecks.map((c) => ({
          id: c.id,
          label: c.label,
          status: c.status,
          pointsEarned: c.pointsEarned,
          maxPoints: c.maxPoints,
        })),
        missingKeywords: keywordAnalysis.missing.slice(0, 12),
        quickWins: analysis.quickWins.slice(0, 5).map((q) => ({
          title: q.title,
          pointsGain: q.pointsGain,
        })),
        ttlDays: 7,
      });

      const fullUrl = `${window.location.origin}/?share=${encodeURIComponent(res.shareToken)}`;
      setShareUrl(fullUrl);
      setShareExpiresAt(res.expiresAt);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl).then(
          () => setShareCopied(true),
          () => {}
        );
      }
    } catch (err) {
      setShareError(
        err instanceof Error ? err.message : 'Impossible de créer le lien de partage.'
      );
    } finally {
      setShareLoading(false);
    }
  };

  const handleCopyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2200);
    } catch {
      setShareCopied(false);
    }
  };

  const renderStatusIcon = (status: string) => {
    if (status === 'passed') {
      return <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--status-ok)' }} />;
    }
    if (status === 'warning') {
      return <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--status-warn)' }} />;
    }
    return <XCircle className="w-4 h-4 shrink-0" style={{ color: 'var(--status-err)' }} />;
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Contextual File & Role Bar */}
      <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-2xl p-4 sm:px-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {analysis.fileName}
            </p>
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {analysis.structuredCv.fullName || (isEn ? 'Parsed CV' : 'CV analysé')}
              {targetRole ? ` · ${targetRole}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setEditingRole(!editingRole)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Target className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            {isEn ? 'Target role' : 'Poste visé'}
          </button>
          <button
            type="button"
            disabled={shareLoading}
            onClick={handleShareAnalysis}
            aria-label={isEn ? 'Share ATS analysis' : 'Partager l’analyse ATS'}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {shareLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-text)]" />
            ) : (
              <Share2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            )}
            {isEn ? 'Share' : 'Partager'}
          </button>
          <button
            type="button"
            onClick={onReplaceCv}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[var(--accent-text)] bg-[var(--accent-soft)] border-2 border-b-4 border-[var(--accent)]/40 hover:border-[var(--accent)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {isEn ? 'Replace' : 'Remplacer'}
          </button>
          <button
            type="button"
            onClick={() => onOpenTool('recreate')}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileEdit className="w-3.5 h-3.5" />
            {isEn ? 'Recreate CV & PDF' : 'Recréer en PDF'}
          </button>
        </div>
      </div>

      {(() => {
        const appliedCount = applications.filter((a) => a.status !== 'a_envoyer').length;
        const retainedCount = applications.filter(
          (a) =>
            a.status === 'retenu' ||
            a.status === 'entretien' ||
            a.status === 'offre' ||
            a.recruiterFeedback?.decision === 'yes' ||
            a.relayStatus === 'interview_invited'
        ).length;
        return (
          <div className="bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <Briefcase className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
              <span className="font-bold text-[var(--text-primary)]">
                {isEn ? 'Applications Dashboard:' : 'Tableau de bord candidatures :'}
              </span>
              <span className="px-2.5 py-0.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] font-bold">
                {appliedCount} {isEn ? 'Applied' : appliedCount > 1 ? 'offres postulées' : 'offre postulée'}
              </span>
              <span className="px-2.5 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold">
                {retainedCount} {isEn ? 'Shortlisted' : retainedCount > 1 ? 'offres retenues' : 'offre retenue'}
              </span>
            </div>
            {onOpenApplications && (
              <button
                type="button"
                onClick={onOpenApplications}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-xs font-bold text-[var(--text-primary)] cursor-pointer"
              >
                {isEn ? 'Open Tracker' : 'Ouvrir le suivi'}
                <ArrowRight className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              </button>
            )}
          </div>
        );
      })()}

      {shareError && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl text-xs border-2 border-b-4"
          style={{
            backgroundColor: 'var(--status-err-bg)',
            color: 'var(--status-err)',
            borderColor: 'var(--status-err)',
          }}
        >
          {shareError}
        </div>
      )}

      {shareUrl && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--accent)] rounded-2xl p-4 sm:px-5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--status-ok)' }} />
              <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate">
                {isEn
                  ? 'Temporary public ATS link ready (valid 7 days)'
                  : 'Lien public temporaire généré (valable 7 jours)'}
              </p>
              {shareExpiresAt && (
                <span className="hidden sm:inline text-[11px] text-[var(--text-secondary)]">
                  · {new Date(shareExpiresAt).toLocaleDateString(isEn ? 'en-US' : 'fr-FR')}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShareUrl(null)}
              aria-label="Fermer"
              className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl}
              onClick={(e) => (e.target as HTMLInputElement).select()}
              className="flex-1 min-h-[38px] px-3 py-1.5 text-xs font-mono-tabular bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-xl text-[var(--text-primary)]"
            />
            <button
              type="button"
              onClick={handleCopyShareUrl}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer shrink-0"
            >
              {shareCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {shareCopied
                ? isEn
                  ? 'Copied!'
                  : 'Lien copié !'
                : isEn
                  ? 'Copy Link'
                  : 'Copier le lien'}
            </button>
          </div>
        </motion.div>
      )}

      {editingRole && (
        <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-2xl p-4 sm:px-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <input
            type="text"
            value={targetRole}
            onChange={(e) => onUpdateTargetRole(e.target.value)}
            placeholder={
              isEn
                ? 'Enter target job title...'
                : 'Indiquez le poste visé (ex : Responsable RH, Développeur Web)...'
            }
            className="flex-1 min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
          />
          <button
            type="button"
            disabled={isReanalyzing}
            onClick={() => {
              setEditingRole(false);
              onReanalyzeWithRole();
            }}
            className="min-h-[44px] px-5 py-2 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {isReanalyzing
              ? isEn
                ? 'Updating...'
                : 'Actualisation...'
              : isEn
                ? 'Recalculate for role'
                : 'Actualiser l’audit'}
          </button>
        </div>
      )}

      {/* Signature Dual Score Summary + Recharts 6-Criteria CV vs Target Role Radar */}
      <motion.section
        key={analysis.analyzedAt}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-5 sm:p-8"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
          <div className="lg:col-span-5 flex flex-col items-center gap-5">
            <div className="flex items-center justify-center gap-4 sm:gap-12">
              <ScoreGauge
                score={analysis.formatScore}
                label="FORMAT ATS"
                verdict={analysis.formatVerdict}
              />
              <ScoreGauge
                score={analysis.contentScore}
                label={isEn ? 'CONTENT' : 'CONTENU'}
                verdict={analysis.contentVerdict}
              />
            </div>

            {/* Dual-Series 6-Criteria Radar Chart (Current CV vs Target Role Requirements) */}
            <div className="w-full bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-2xl p-3 sm:p-4">
              <div className="flex items-center justify-between gap-2 mb-1">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  {isEn
                    ? 'CV vs Target Role Radar'
                    : 'Radar CV vs Exigences Poste visé'}
                </h2>
                <span className="text-[11px] font-mono-tabular text-[var(--accent-text)] font-semibold shrink-0">
                  0 — 100
                </span>
              </div>
              <div className="h-[235px] sm:h-[270px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart cx="50%" cy="48%" outerRadius="60%" data={radarData}>
                    <PolarGrid stroke="var(--border-strong)" />
                    <PolarAngleAxis
                      dataKey="axis"
                      tick={{ fill: 'var(--text-secondary)', fontSize: 10, fontWeight: 600 }}
                    />
                    <PolarRadiusAxis
                      angle={30}
                      domain={[0, 100]}
                      tick={{ fill: 'var(--text-tertiary)', fontSize: 9 }}
                    />
                    <Radar
                      name={isEn ? 'Current CV' : 'CV actuel'}
                      dataKey="score"
                      stroke="var(--accent-text)"
                      strokeWidth={2}
                      fill="var(--accent-text)"
                      fillOpacity={0.28}
                      isAnimationActive
                      animationDuration={900}
                    />
                    <Radar
                      name={targetSeriesLabel}
                      dataKey="target"
                      stroke="#D97706"
                      strokeWidth={1.75}
                      strokeDasharray="4 3"
                      fill="#D97706"
                      fillOpacity={0.08}
                      isAnimationActive
                      animationDuration={1000}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-hairline)',
                        borderRadius: '12px',
                        fontSize: '12px',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <div className="p-5 bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-2xl">
              <p className="text-base font-semibold text-[var(--text-primary)] leading-snug">
                {analysis.summaryBanner}
              </p>
              <p className="mt-2 text-xs text-[var(--text-secondary)] font-mono-tabular">
                {isEn
                  ? `Format ${analysis.formatScore}/100 · Content ${analysis.contentScore}/100 · Recoverable potential: +${analysis.potentialGainPoints} pts`
                  : `Format ${analysis.formatScore}/100 · Contenu ${analysis.contentScore}/100 · Potentiel d’amélioration : +${analysis.potentialGainPoints} pts`}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {radarData.map((item, idx) => {
                const gap = item.score - item.target;
                return (
                  <motion.div
                    key={item.axis}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, delay: idx * 0.06 }}
                    className="p-3 bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-xl space-y-1.5"
                  >
                    <p className="text-[11px] text-[var(--text-secondary)] truncate">{item.axis}</p>
                    <div className="flex items-baseline justify-between gap-1">
                      <p className="font-mono-tabular text-sm font-bold text-[var(--text-primary)]">
                        {item.score}
                        <span className="text-[11px] font-normal text-[var(--text-secondary)]">
                          /{item.target}
                        </span>
                      </p>
                      <span
                        className="font-mono-tabular text-[10px] font-semibold"
                        style={{
                          color: gap >= 0 ? 'var(--status-ok)' : 'var(--status-warn)',
                        }}
                      >
                        {gap >= 0 ? `+${gap}` : gap}
                      </span>
                    </div>
                    <div className="relative h-1.5 w-full rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.min(100, Math.max(4, item.score))}%` }}
                        transition={{
                          duration: 0.75,
                          delay: 0.12 + idx * 0.07,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="h-full rounded-full"
                        style={{
                          backgroundColor: gap >= 0 ? 'var(--status-ok)' : 'var(--accent)',
                        }}
                      />
                    </div>
                  </motion.div>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={() => onOpenTool('recreate')}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Zap className="w-4 h-4" />
                {isEn ? 'Recreate optimized CV' : 'Améliorer et recréer le CV'}
              </button>
              <button
                type="button"
                onClick={() => onOpenTool('job-feed')}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-[var(--accent-text)] bg-[var(--accent-soft)] border-2 border-b-4 border-[var(--accent)]/40 hover:border-[var(--accent)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" />
                {isEn ? 'Browse local jobs & adapt' : 'Offres locales & Adapter CV'}
              </button>
              <button
                type="button"
                onClick={() => onOpenTool('line-feedback')}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isEn ? 'Line-by-line AI rewrites' : 'Retours IA ligne par ligne'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </motion.section>

      {/* Missing Keywords Visual Section (Role-Based + 1-Click Auto-Insert into Raw CV Text) */}
      <CollapsibleSection
        title={isEn ? 'Missing Industry Keywords' : 'Mots-clés manquants (Poste visé)'}
        metaText={`${keywordAnalysis.coveragePct}% ${isEn ? 'covered' : 'couverts'}`}
        subtitle={
          targetRole.trim()
            ? isEn
              ? `Recommended ATS keywords for "${targetRole.trim()}". Click any keyword to insert it.`
              : `Mots-clés recommandés pour « ${targetRole.trim()} ». Cliquez pour insérer.`
            : isEn
              ? 'Industry-standard ATS keywords to boost match score.'
              : 'Mots-clés ATS recommandés pour augmenter votre score.'
        }
        icon={<Tag className="w-4 h-4" />}
        defaultOpen={false}
        hideLabel={isEn ? 'Hide' : 'Masquer'}
        showLabel={isEn ? 'Show' : 'Afficher'}
        headerAction={
          <button
            type="button"
            disabled={isReanalyzing}
            onClick={onReanalyzeWithRole}
            className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isReanalyzing ? 'animate-spin' : ''}`} />
            {isEn ? 'Refresh' : 'Actualiser'}
          </button>
        }
      >
        <div className="space-y-4 pt-3">
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => setShowRawCvPreview((v) => !v)}
              className="min-h-[34px] px-3 py-1 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              {showRawCvPreview
                ? isEn
                  ? 'Hide raw CV text'
                  : 'Masquer texte brut'
                : isEn
                  ? 'View raw CV text'
                  : 'Voir texte brut'}
            </button>
          </div>

          <div className="w-full h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-300"
              style={{ width: `${keywordAnalysis.coveragePct}%` }}
            />
          </div>

          {lastAddedKeyword && (
            <div
              className="p-3 rounded-xl text-xs font-medium flex items-center justify-between gap-2"
              style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }}
            >
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {isEn
                  ? `"${lastAddedKeyword}" inserted into your raw CV text and skills list.`
                  : `« ${lastAddedKeyword} » inséré dans votre texte brut du CV et vos compétences.`}
              </span>
              <button
                type="button"
                onClick={onReanalyzeWithRole}
                disabled={isReanalyzing}
                className="underline font-bold cursor-pointer shrink-0"
              >
                {isEn ? 'Recalculate score' : 'Recalculer le score'}
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Missing clickable chips */}
            <div className="lg:col-span-7 p-4 bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--status-warn)]">
                  {isEn
                    ? `Missing Keywords (${keywordAnalysis.missing.length}) — Click to Insert`
                    : `À insérer (${keywordAnalysis.missing.length}) — Cliquer pour ajouter`}
                </p>
              </div>

              {keywordAnalysis.missing.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {keywordAnalysis.missing.map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => handleQuickInsertKeyword(kw)}
                      className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-surface)] hover:bg-[var(--accent)] hover:text-white border-2 border-b-4 border-[var(--border-strong)] hover:border-[var(--accent)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>{kw}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs font-medium text-[var(--status-ok)] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {isEn
                    ? 'All suggested industry keywords are already present in your CV!'
                    : 'Tous les mots-clés recommandés pour ce poste sont déjà présents sur votre CV !'}
                </p>
              )}

              <form onSubmit={handleAddCustomKeyword} className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={customKeyword}
                  onChange={(e) => setCustomKeyword(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Add another keyword (e.g. ISO 9001, SAP)...'
                      : 'Ajouter un autre mot-clé (ex : ISO 9001, SAP)...'
                  }
                  className="flex-1 min-h-[38px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
                />
                <button
                  type="submit"
                  disabled={!customKeyword.trim()}
                  className="min-h-[38px] px-3.5 py-1.5 text-xs font-bold text-[var(--accent-text)] bg-[var(--accent-soft)] border-2 border-b-4 border-[var(--accent)]/40 hover:border-[var(--accent)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer disabled:opacity-40"
                >
                  {isEn ? 'Insert' : 'Insérer'}
                </button>
              </form>
            </div>

            {/* Present keywords */}
            <div className="lg:col-span-5 p-4 bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-2xl space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--status-ok)]">
                {isEn
                  ? `Detected on CV (${keywordAnalysis.present.length})`
                  : `Déjà détectés (${keywordAnalysis.present.length})`}
              </p>
              {keywordAnalysis.present.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {keywordAnalysis.present.map((kw) => (
                    <span
                      key={kw}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border-2 border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--status-ok)' }} />
                      <span>{kw}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[var(--text-secondary)]">
                  {isEn
                    ? 'Click any missing keyword on the left to add it to your raw CV.'
                    : 'Cliquez sur un mot-clé à gauche pour l’ajouter à votre CV brut.'}
                </p>
              )}
            </div>
          </div>

          {showRawCvPreview && (
            <div className="p-4 bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-2xl space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  {isEn ? 'Updated Raw CV Text' : 'Texte brut du CV mis à jour'}
                </p>
                <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                  {analysis.extractedText.length} {isEn ? 'chars' : 'caractères'}
                </span>
              </div>
              <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)] font-mono-tabular">
                {analysis.extractedText}
              </pre>
            </div>
          )}
        </div>
      </CollapsibleSection>

      {/* Main Diagnostic Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Score ATS + Quick Wins */}
        <div className="lg:col-span-5 space-y-6">
          <CollapsibleSection
            title="Score ATS"
            metaText={`Format ${analysis.formatScore}/100 · +${analysis.potentialGainPoints} pts`}
            defaultOpen={false}
            hideLabel={isEn ? 'Hide' : 'Masquer'}
            showLabel={isEn ? 'Show' : 'Afficher'}
          >
            <div className="mt-3 p-3.5 bg-[var(--accent-soft)] rounded-xl">
              <p className="text-xs font-semibold text-[var(--accent-text)]">
                {isEn
                  ? `Improvement potential: up to +${analysis.potentialGainPoints} pts`
                  : `Potentiel d’amélioration : jusqu’à +${analysis.potentialGainPoints} pts`}
              </p>
            </div>

            <ul className="mt-4 divide-y divide-[var(--border-hairline)]">
              {visibleChecks.map((check) => (
                <li key={check.id} className="py-3 first:pt-0">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {renderStatusIcon(check.status)}
                      <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {check.label}
                      </span>
                    </div>
                    <span className="font-mono-tabular text-xs font-semibold text-[var(--text-secondary)] shrink-0">
                      {check.pointsEarned}/{check.maxPoints}
                    </span>
                  </div>
                  {check.status !== 'passed' && (
                    <p className="mt-1 pl-6 text-xs" style={{ color: 'var(--status-err)' }}>
                      {check.finding}
                    </p>
                  )}
                  {showAllFormatChecks && (
                    <div className="mt-1.5 pl-6 text-xs text-[var(--text-secondary)] space-y-1">
                      <p>{check.explanation}</p>
                      {check.status !== 'passed' && (
                        <p className="text-[var(--accent-text)] font-medium">→ {check.howToFix}</p>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>

            <button
              type="button"
              onClick={() => setShowAllFormatChecks(!showAllFormatChecks)}
              className="mt-4 w-full min-h-[44px] py-2.5 px-4 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              {showAllFormatChecks ? (
                <>
                  {isEn ? 'Collapse detailed checks' : 'Réduire le détail complet'}
                  <ChevronUp className="w-4 h-4" />
                </>
              ) : (
                <>
                  {isEn
                    ? `Show all ${analysis.atsChecks.length} checks explained`
                    : `Voir les ${analysis.atsChecks.length} vérifications expliquées`}
                  <ChevronDown className="w-4 h-4" />
                </>
              )}
            </button>
          </CollapsibleSection>

          <CollapsibleSection
            title={isEn ? 'Quick Wins' : 'Gains rapides'}
            metaText={`${analysis.quickWins.length}`}
            defaultOpen
            hideLabel={isEn ? 'Hide' : 'Masquer'}
            showLabel={isEn ? 'Show' : 'Afficher'}
          >
            <div className="mt-3 divide-y divide-[var(--border-hairline)]">
              {analysis.quickWins.map((qw) => (
                <div key={qw.id} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                  <span className="font-mono-tabular text-xs font-bold text-[var(--accent-text)] bg-[var(--accent-soft)] px-2 py-1 rounded-md shrink-0">
                    +{qw.pointsGain}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">{qw.title}</p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                      {qw.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onOpenTool('recreate')}
              className="mt-4 w-full min-h-[44px] py-2.5 px-4 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              {isEn ? 'Apply & recreate CV' : 'Appliquer et recréer le CV'}
            </button>
          </CollapsibleSection>
        </div>

        {/* Right: Content Score + Action Dock */}
        <div className="lg:col-span-7 space-y-6">
          <CollapsibleSection
            title={isEn ? 'Content Score' : 'Score de contenu'}
            metaText={`${analysis.contentScore}/100`}
            defaultOpen={false}
            hideLabel={isEn ? 'Hide' : 'Masquer'}
            showLabel={isEn ? 'Show' : 'Afficher'}
          >

            <div className="mt-4 border-2 border-[var(--border-strong)] rounded-2xl">
              <button
                type="button"
                onClick={() => setShowPassedContent(!showPassedContent)}
                className="w-full min-h-[44px] px-4 py-3 flex items-center justify-between text-left cursor-pointer"
              >
                <span
                  className="inline-flex items-center gap-2 text-sm font-semibold"
                  style={{ color: 'var(--status-ok)' }}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {analysis.contentPassedChecks.length}{' '}
                  {isEn ? 'passed checks' : 'vérifications réussies'}
                </span>
                {showPassedContent ? (
                  <ChevronUp className="w-4 h-4 text-[var(--text-secondary)]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[var(--text-secondary)]" />
                )}
              </button>
              {showPassedContent && (
                <div className="px-4 pb-3 pt-2 border-t border-[var(--border-hairline)] space-y-2">
                  {analysis.contentPassedChecks.map((item, idx) => (
                    <div key={idx} className="text-xs leading-relaxed">
                      <span className="font-semibold text-[var(--text-primary)]">{item.title} : </span>
                      <span className="text-[var(--text-secondary)]">{item.detail}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-5 space-y-4">
              <p className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                {isEn ? 'To Fix' : 'À corriger'}
              </p>
              <div className="divide-y divide-[var(--border-hairline)] border-2 border-[var(--border-strong)] rounded-2xl">
                {analysis.contentIssues.map((issue) => (
                  <div key={issue.id} className="p-5 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle
                        className="w-4 h-4 shrink-0 mt-0.5"
                        style={{
                          color:
                            issue.severity === 'high' ? 'var(--status-err)' : 'var(--status-warn)',
                        }}
                      />
                      <div>
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                          {issue.title}
                        </h3>
                        <p className="text-xs font-medium mt-0.5" style={{ color: 'var(--status-err)' }}>
                          {issue.summary}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2.5 text-xs leading-relaxed pl-6">
                      <div>
                        <p className="font-semibold text-[var(--text-secondary)] uppercase tracking-wide">
                          {isEn ? 'Why it matters' : 'Pourquoi c’est important'}
                        </p>
                        <p className="text-[var(--text-primary)] mt-0.5">{issue.whyItMatters}</p>
                      </div>
                      {issue.fromYourCv && (
                        <div className="p-3 bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-xl">
                          <p className="font-semibold text-[var(--text-secondary)] uppercase tracking-wide">
                            {isEn ? 'From your CV' : 'De votre CV'}
                          </p>
                          <p className="text-[var(--text-primary)] italic mt-0.5">
                            « {issue.fromYourCv} »
                          </p>
                        </div>
                      )}
                      <div>
                        <p className="font-semibold text-[var(--accent-text)] uppercase tracking-wide">
                          {isEn ? 'How to improve' : 'Comment l’améliorer'}
                        </p>
                        <p className="text-[var(--text-primary)] mt-0.5">{issue.howToImprove}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </CollapsibleSection>

          {/* 7-Tool Action Dock */}
          <CollapsibleSection
            title={isEn ? 'Improve, Tailor & Apply' : 'Améliorer, adapter et postuler'}
            metaText="7 outils"
            defaultOpen
            hideLabel={isEn ? 'Hide' : 'Masquer'}
            showLabel={isEn ? 'Show' : 'Afficher'}
          >
            <div className="mt-4 divide-y divide-[var(--border-hairline)] border-2 border-[var(--border-strong)] rounded-2xl overflow-hidden">
              {[
                {
                  id: 'recreate' as WorkspaceToolTarget,
                  icon: FileCheck2,
                  title: isEn ? 'Improve & Recreate CV + PDF' : 'Améliorer mon CV + Export PDF',
                  desc: isEn
                    ? 'ATS-clean rebuild & selectable PDF download'
                    : 'Un geste → CV recréé, éditable et prêt en PDF',
                },
                {
                  id: 'job-feed' as WorkspaceToolTarget,
                  icon: Globe,
                  title: isEn
                    ? 'Local & Global Job Feed (LinkedIn, Indeed, CI...)'
                    : 'Offres locales & internationales (Emploi Jeunes CI, Jobivoire, LinkedIn...)',
                  desc: isEn
                    ? 'Pick a live job or paste an external URL and tailor your CV to it'
                    : 'Choisissez une offre ou importez un lien pour réadapter votre CV sur mesure',
                },
                {
                  id: 'line-feedback' as WorkspaceToolTarget,
                  icon: FileEdit,
                  title: isEn ? 'Line-by-Line AI Feedback' : 'Retour IA ligne par ligne',
                  desc: isEn
                    ? 'Concrete rewrites grounded in your real CV'
                    : 'Reformulations concrètes, sans rien inventer',
                },
                {
                  id: 'compare-offer' as WorkspaceToolTarget,
                  icon: Target,
                  title: isEn ? 'Compare & Tailor to External Offer' : 'Comparer & Adapter à une offre externe',
                  desc: isEn
                    ? 'Keyword match + one-click tailored CV rebuild'
                    : 'Mots-clés manquants + réécriture immédiate du CV pour l’offre',
                },
                {
                  id: 'companies' as WorkspaceToolTarget,
                  icon: Building2,
                  title: isEn ? 'Company Match · 5 Giants' : 'Compatibilité entreprise · 5 géants',
                  desc: isEn
                    ? 'Evaluate readiness against 5 major employers'
                    : 'Note et écarts face à 5 grands recruteurs',
                },
                {
                  id: 'cover-letter' as WorkspaceToolTarget,
                  icon: Briefcase,
                  title: isEn ? 'Tailored Cover Letter & Gmail Send' : 'Lettre de motivation & Envoi Gmail',
                  desc: isEn
                    ? 'Draft grounded in your CV and send directly via Gmail'
                    : 'Rédigée avec vos faits réels et envoyée directement via Gmail',
                },
                {
                  id: 'interview' as WorkspaceToolTarget,
                  icon: MessageSquare,
                  title: isEn ? 'Interview Prep (STAR Method)' : 'Préparation à l’entretien (Méthode STAR)',
                  desc: isEn
                    ? 'Personalized questions & STAR answers based on CV + job offer'
                    : 'Questions personnalisées et réponses STAR basées sur le CV et l’offre',
                },
              ].map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => onOpenTool(tool.id)}
                    className="w-full min-h-[56px] p-4 flex items-center gap-3.5 text-left bg-[var(--bg-surface)] hover:bg-[var(--bg-grouped)] transition-colors cursor-pointer group"
                  >
                    <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-text)]">
                        {tool.title}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">{tool.desc}</p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--text-secondary)] group-hover:text-[var(--accent-text)] shrink-0" />
                  </button>
                );
              })}
            </div>
          </CollapsibleSection>
        </div>
      </div>
    </div>
  );
};
