import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  FileCheck2,
  Globe,
  GraduationCap,
  History,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { EvolysSquircleIcon } from './EvolysSquircleIcon';
import {
  AppLanguage,
  ScholarshipItem,
  ScholarshipSimulationEvaluation,
  ScholarshipSimulationHistoryItem,
  ScholarshipSimulationPack,
} from '../types';
import {
  evaluateScholarshipSimulationRequest,
  fetchScholarshipSimulationsHistoryRequest,
  openExternalUrl,
  sanitizeHttpUrl,
  searchScholarshipsRequest,
  startScholarshipSimulationRequest,
} from '../utils/api';

interface ScholarshipsViewProps {
  language: AppLanguage;
  bearerToken?: string | null;
  cvText: string;
  targetRole: string;
  userLocality: string;
  onOpenBilling?: () => void;
}

type ScholarshipTab = 'explore' | 'history';
type SimulatorStage = 1 | 2 | 3;

export const ScholarshipsView: React.FC<ScholarshipsViewProps> = ({
  language,
  bearerToken,
  cvText,
  targetRole,
  userLocality,
  onOpenBilling,
}) => {
  const isEn = language === 'en';

  const [tab, setTab] = useState<ScholarshipTab>('explore');
  const [query, setQuery] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'national' | 'international'>('all');
  const [levelFilter, setLevelFilter] = useState<string>('');
  const [fieldFilter, setFieldFilter] = useState<string>('');

  const [scholarships, setScholarships] = useState<ScholarshipItem[]>([]);
  const [groundingLinks, setGroundingLinks] = useState<Array<{ title: string; url: string }>>([]);
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);
  const [liveMeta, setLiveMeta] = useState<{
    usedGoogleSearch: boolean;
    totalLiveFound: number;
    engine: string;
    error?: string;
  } | null>(null);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [history, setHistory] = useState<ScholarshipSimulationHistoryItem[]>([]);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  // Simulator State
  const [simPack, setSimPack] = useState<ScholarshipSimulationPack | null>(null);
  const [simStage, setSimStage] = useState<SimulatorStage>(1);
  const [isStartingSim, setIsStartingSim] = useState<string | null>(null);
  const [isEvaluatingSim, setIsEvaluatingSim] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simNeedsBilling, setSimNeedsBilling] = useState(false);

  const [eligibilityAnswers, setEligibilityAnswers] = useState<
    Record<string, 'yes' | 'unsure' | 'no'>
  >({});
  const [checkedDocs, setCheckedDocs] = useState<string[]>([]);
  const [formResponses, setFormResponses] = useState<Record<string, string>>({});
  const [evaluation, setEvaluation] = useState<ScholarshipSimulationEvaluation | null>(null);
  const [copiedLetterKey, setCopiedLetterKey] = useState<string | null>(null);

  const loadCatalog = async (refreshLive = true, forProfile = false) => {
    setIsLoadingList(true);
    setListError(null);
    try {
      const res = await searchScholarshipsRequest(bearerToken, {
        query: query.trim() || undefined,
        country: countryFilter.trim() || undefined,
        studyLevel: levelFilter || undefined,
        scope: scopeFilter,
        field: fieldFilter.trim() || (forProfile ? targetRole.trim() : '') || undefined,
        cvText: cvText.trim().slice(0, 1800) || undefined,
        forProfile,
        language,
        refreshLive,
      });
      setScholarships(res.scholarships || []);
      setGroundingLinks(res.groundingLinks || []);
      setRefreshedAt(res.refreshedAt || new Date().toISOString());
      setLiveMeta(res.liveMeta || null);
    } catch (err) {
      setListError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Unable to load scholarships catalog.'
            : 'Impossible de charger le catalogue des bourses.'
      );
    } finally {
      setIsLoadingList(false);
    }
  };

  const loadHistory = async () => {
    try {
      const res = await fetchScholarshipSimulationsHistoryRequest(bearerToken);
      setHistory(res.simulations || []);
    } catch {
      // Ignore silent history fetch error
    }
  };

  useEffect(() => {
    const hasProfileContext = Boolean(cvText.trim() || targetRole.trim());
    void loadCatalog(true, hasProfileContext);
    void loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bearerToken]);

  const handleStartSimulation = async (item: ScholarshipItem) => {
    setSimError(null);
    setSimNeedsBilling(false);
    setIsStartingSim(item.id);
    try {
      const res = await startScholarshipSimulationRequest(bearerToken, {
        scholarship: item,
        cvText: cvText.trim(),
        targetRole: targetRole.trim() || undefined,
        language,
      });
      const pack = res.pack;
      setSimPack(pack);
      setSimStage(1);
      setEvaluation(null);

      const defaultElig: Record<string, 'yes' | 'unsure' | 'no'> = {};
      for (const q of pack.eligibilityQuestions) {
        defaultElig[q.id] = 'unsure';
      }
      setEligibilityAnswers(defaultElig);
      setCheckedDocs([]);

      const defaultForm: Record<string, string> = {};
      for (const f of pack.simulatedFormFields) {
        defaultForm[f.id] = '';
      }
      setFormResponses(defaultForm);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const code = (err as { code?: string })?.code;
      setSimNeedsBilling(status === 402 || code === 'SUBSCRIPTION_REQUIRED');
      setSimError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Could not start simulation.'
            : 'Impossible de démarrer la simulation.'
      );
    } finally {
      setIsStartingSim(null);
    }
  };

  const handleEvaluateSimulation = async () => {
    if (!simPack) return;
    setIsEvaluatingSim(true);
    setSimError(null);
    setSimNeedsBilling(false);
    try {
      const res = await evaluateScholarshipSimulationRequest(bearerToken, {
        scholarshipId: simPack.scholarshipId,
        scholarshipTitle: simPack.scholarshipTitle,
        scholarshipProvider: simPack.provider,
        officialUrl: simPack.officialUrl,
        eligibilityAnswers,
        checkedDocs,
        totalDocsCount: simPack.dossierChecklist.length,
        formResponses,
        cvText: cvText.trim(),
        language,
      });
      const evalData = res.evaluation || res.simulation?.evaluation || null;
      if (evalData) {
        setEvaluation(evalData);
        setSimStage(3);
      }
      if (Array.isArray(res.simulations)) {
        setHistory(res.simulations);
      } else {
        void loadHistory();
      }
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const code = (err as { code?: string })?.code;
      setSimNeedsBilling(status === 402 || code === 'SUBSCRIPTION_REQUIRED');
      setSimError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to evaluate your simulated dossier.'
            : 'Impossible d’évaluer votre dossier simulé.'
      );
    } finally {
      setIsEvaluatingSim(false);
    }
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLetterKey(key);
      window.setTimeout(() => setCopiedLetterKey(null), 2200);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const countWords = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  };

  const verdictBadge = (verdict: ScholarshipSimulationEvaluation['eligibilityVerdict']) => {
    if (verdict === 'admissible') {
      return {
        label: isEn ? 'Eligible / Ready' : 'Admissible / Dossier solide',
        color: 'var(--status-ok)',
        bg: 'var(--status-ok-bg)',
        Icon: CheckCircle2,
      };
    }
    if (verdict === 'a_renforcer') {
      return {
        label: isEn ? 'Needs Strengthening' : 'À renforcer avant envoi',
        color: 'var(--status-warn)',
        bg: 'var(--status-warn-bg)',
        Icon: AlertTriangle,
      };
    }
    return {
      label: isEn ? 'Incomplete' : 'Dossier incomplet',
      color: 'var(--status-err)',
      bg: 'var(--status-err-bg)',
      Icon: AlertTriangle,
    };
  };

  if (simPack) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setSimPack(null);
                setEvaluation(null);
                setSimError(null);
              }}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] hover:border-[var(--accent)] rounded-xl cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {isEn ? 'Back to Scholarships' : 'Retour aux bourses'}
            </button>

            <a
              href={sanitizeHttpUrl(simPack.officialUrl)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                void openExternalUrl(simPack.officialUrl);
              }}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-xl cursor-pointer whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {isEn ? 'Official Portal' : 'Portail officiel'}
            </a>
          </div>

          <div>
            <p className="text-xs font-semibold text-[var(--accent-text)]">{simPack.provider}</p>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] mt-0.5">
              {isEn ? 'Application Simulator:' : 'Simulateur de candidature :'} {simPack.scholarshipTitle}
            </h1>
          </div>

          {/* 3-Step Simulator Progress */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            {[
              { step: 1 as const, label: isEn ? '1. Eligibility & Docs' : '1. Éligibilité & Pièces' },
              { step: 2 as const, label: isEn ? '2. Form & Essay' : '2. Formulaire & Projet' },
              { step: 3 as const, label: isEn ? '3. Verdict & Draft' : '3. Verdict & Lettre' },
            ].map((item) => {
              const active = simStage === item.step;
              const completed = simStage > item.step;
              const disabled = item.step === 3 && !evaluation;
              return (
                <button
                  key={item.step}
                  type="button"
                  disabled={disabled}
                  onClick={() => !disabled && setSimStage(item.step)}
                  className={`min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl border text-left transition-colors whitespace-nowrap truncate cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : completed
                        ? 'border-[var(--border-strong)] bg-[var(--bg-grouped)] text-[var(--text-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-secondary)]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {simError && (
          <div
            role="alert"
            className="p-4 rounded-[16px] text-sm space-y-2.5 border border-[var(--border-hairline)]"
            style={{ backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }}
          >
            <p>{simError}</p>
            {simNeedsBilling && onOpenBilling && (
              <button
                type="button"
                onClick={onOpenBilling}
                className="min-h-[38px] inline-flex items-center gap-2 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer"
              >
                {isEn ? 'Activate EVOLYS Plan' : 'Activer mon abonnement EVOLYS'}
              </button>
            )}
          </div>
        )}

        {simStage === 1 && (
          <div className="space-y-5">
            <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  {isEn ? 'Step 1A — Eligibility Check' : 'Étape 1A — Vérification d’éligibilité'}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {isEn
                    ? 'Answer honestly so the simulator spots gaps before you apply on the real website.'
                    : 'Répondez honnêtement afin d’identifier les critères à sécuriser avant la vraie candidature.'}
                </p>
              </div>

              <div className="divide-y divide-[var(--border-hairline)]">
                {simPack.eligibilityQuestions.map((q) => {
                  const current = eligibilityAnswers[q.id] || 'unsure';
                  return (
                    <div key={q.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">{q.question}</p>
                      <p className="text-xs text-[var(--text-secondary)]">{q.criterionHint}</p>
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        {(
                          [
                            { val: 'yes' as const, label: isEn ? 'Yes' : 'Oui, conforme' },
                            { val: 'unsure' as const, label: isEn ? 'To verify' : 'À vérifier' },
                            { val: 'no' as const, label: isEn ? 'No' : 'Non' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.val}
                            type="button"
                            onClick={() =>
                              setEligibilityAnswers((prev) => ({ ...prev, [q.id]: opt.val }))
                            }
                            className={`min-h-[34px] px-3.5 py-1 text-xs font-semibold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                              current === opt.val
                                ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    {isEn ? 'Step 1B — Required Documents Checklist' : 'Étape 1B — Pièces justificatives du dossier'}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    {isEn
                      ? 'Tick the documents you already have ready today.'
                      : 'Cochez les documents que vous avez déjà préparés ou numérisés.'}
                  </p>
                </div>
                <span className="text-xs font-semibold font-mono-tabular text-[var(--accent-text)]">
                  {checkedDocs.length}/{simPack.dossierChecklist.length}
                </span>
              </div>

              <div className="divide-y divide-[var(--border-hairline)]">
                {simPack.dossierChecklist.map((doc) => {
                  const checked = checkedDocs.includes(doc.id);
                  return (
                    <label
                      key={doc.id}
                      className="py-3 first:pt-0 last:pb-0 flex items-start gap-3 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setCheckedDocs((prev) =>
                            prev.includes(doc.id)
                              ? prev.filter((id) => id !== doc.id)
                              : [...prev, doc.id]
                          )
                        }
                        className="mt-1 w-4 h-4 accent-[var(--accent)] rounded shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                          {doc.label}
                          <span className="ml-2 text-[11px] font-normal text-[var(--text-secondary)]">
                            {doc.required
                              ? isEn
                                ? '· Required'
                                : '· Obligatoire'
                              : isEn
                                ? '· Optional'
                                : '· Recommandé'}
                          </span>
                        </p>
                        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                          {doc.preparationTip}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setSimStage(2)}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl transition-all cursor-pointer whitespace-nowrap"
                >
                  {isEn ? 'Continue to Simulated Form' : 'Passer au formulaire simulé'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </section>
          </div>
        )}

        {simStage === 2 && (
          <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                {isEn
                  ? 'Step 2 — Practice Form & Study Project'
                  : 'Étape 2 — Formulaire de candidature & Projet d’études'}
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {isEn
                  ? 'Write your draft answers as you would on the official scholarship portal. AI audits and rewrites them.'
                  : 'Rédigez vos réponses comme sur le vrai portail. L’IA vérifie la cohérence avec votre CV et améliore votre texte.'}
              </p>
            </div>

            <div className="space-y-4">
              {simPack.simulatedFormFields.map((field) => {
                const value = formResponses[field.id] || '';
                const words = countWords(value);
                const metTarget = words >= field.recommendedMinWords;
                return (
                  <div
                    key={field.id}
                    className="p-4 rounded-[16px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor={`sim-field-${field.id}`}
                        className="text-sm font-semibold text-[var(--text-primary)]"
                      >
                        {field.label}
                      </label>
                      <span
                        className="text-xs font-semibold font-mono-tabular"
                        style={{ color: metTarget ? 'var(--status-ok)' : 'var(--text-secondary)' }}
                      >
                        {words} / {field.recommendedMinWords} {isEn ? 'words' : 'mots'}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">{field.promptGuide}</p>
                    <textarea
                      id={`sim-field-${field.id}`}
                      rows={4}
                      value={value}
                      onChange={(e) =>
                        setFormResponses((prev) => ({ ...prev, [field.id]: e.target.value }))
                      }
                      placeholder={field.placeholder}
                      className="w-full p-3 text-sm bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] resize-y"
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSimStage(1)}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {isEn ? 'Back to Eligibility' : 'Retour à l’étape 1'}
              </button>

              <button
                type="button"
                disabled={isEvaluatingSim}
                onClick={() => void handleEvaluateSimulation()}
                className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl transition-all cursor-pointer whitespace-nowrap"
              >
                {isEvaluatingSim ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {isEvaluatingSim
                  ? isEn
                    ? 'Evaluating Dossier...'
                    : 'Évaluation en cours...'
                  : isEn
                    ? 'Evaluate Simulated Application'
                    : 'Évaluer mon dossier simulé'}
              </button>
            </div>
          </section>
        )}

        {simStage === 3 && evaluation && (() => {
          const badge = verdictBadge(evaluation.eligibilityVerdict);
          const VerdictIcon = badge.Icon;
          return (
            <div className="space-y-5">
              <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div
                      className="inline-flex items-center gap-1.5 text-xs font-semibold"
                      style={{ color: badge.color }}
                    >
                      <VerdictIcon className="w-4 h-4 shrink-0" />
                      <span>{badge.label}</span>
                    </div>
                    <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">
                      {isEn ? 'Simulation Readiness Score' : 'Verdict & Score de préparation'}
                    </h2>
                  </div>
                  <div className="text-right">
                    <p className="text-3xl font-bold font-mono-tabular text-[var(--accent-text)]">
                      {evaluation.readinessScore}/100
                    </p>
                  </div>
                </div>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                  {evaluation.verdictSummary}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <div className="p-4 rounded-[16px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-2">
                    <p className="text-xs font-bold text-[var(--text-primary)]">
                      {isEn ? 'Strengths' : 'Points forts détectés'}
                    </p>
                    <ul className="text-xs text-[var(--text-secondary)] space-y-1.5 list-disc pl-4">
                      {evaluation.strengths.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-4 rounded-[16px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-2">
                    <p className="text-xs font-bold text-[var(--text-primary)]">
                      {isEn ? 'Points to Improve' : 'Points à renforcer'}
                    </p>
                    <ul className="text-xs text-[var(--text-secondary)] space-y-1.5 list-disc pl-4">
                      {evaluation.missingOrWeakPoints.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {evaluation.documentAlerts.length > 0 && (
                  <div
                    className="p-4 rounded-[16px] border border-[var(--border-hairline)] space-y-1.5"
                    style={{ backgroundColor: 'var(--status-warn-bg)', color: 'var(--status-warn)' }}
                  >
                    <p className="text-xs font-bold">
                      {isEn ? 'Missing Document Alerts' : 'Alertes pièces à préparer'}
                    </p>
                    <ul className="text-xs space-y-1 list-disc pl-4">
                      {evaluation.documentAlerts.map((alertItem, idx) => (
                        <li key={idx}>{alertItem}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 sm:p-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    {isEn
                      ? 'Polished Motivation & Study Project Draft'
                      : 'Lettre & projet d’études réécrit par l’IA (prêt à copier)'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => void handleCopyText('sim-draft', evaluation.rewrittenMotivationDraft)}
                    className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-xl cursor-pointer"
                  >
                    {copiedLetterKey === 'sim-draft' ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        {isEn ? 'Copied' : 'Copié'}
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        {isEn ? 'Copy Draft' : 'Copier le texte'}
                      </>
                    )}
                  </button>
                </div>
                <div className="p-4 rounded-[16px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] whitespace-pre-line leading-relaxed">
                  {evaluation.rewrittenMotivationDraft}
                </div>
              </section>

              <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 sm:p-6 space-y-4">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  {isEn
                    ? 'Where & How to Apply on the Official Portal'
                    : 'Où et comment déposer la vraie candidature'}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {isEn ? 'Portal Walkthrough' : 'Étapes sur le site officiel'}
                    </p>
                    <ol className="text-xs text-[var(--text-secondary)] space-y-1.5 list-decimal pl-4">
                      {simPack.portalWalkthroughSteps.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {isEn ? 'Concrete Next Actions' : 'Actions immédiates recommandées'}
                    </p>
                    <ol className="text-xs text-[var(--text-secondary)] space-y-1.5 list-decimal pl-4">
                      {evaluation.nextRealSteps.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setSimStage(2)}
                    className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl cursor-pointer"
                  >
                    {isEn ? 'Edit & Re-simulate' : 'Modifier mes réponses'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(simPack.officialUrl)}
                    className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer whitespace-nowrap"
                  >
                    <ExternalLink className="w-4 h-4" />
                    {isEn ? 'Open Official Scholarship Portal' : 'Postuler sur le site officiel'}
                  </button>
                </div>
              </section>
            </div>
          );
        })()}
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[22px] p-5 sm:p-7 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
              <EvolysSquircleIcon variant="award" tone="azure" size="sm" />
              <span>{isEn ? 'EVOLYS Scholarships & Simulator' : 'EVOLYS · Bourses d’études & Simulateur'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
              {isEn
                ? 'Scholarships Directory & Application Simulator'
                : 'Bourses d’études & Simulateur de candidature'}
            </h1>
            <p className="text-sm text-[var(--text-secondary)] max-w-2xl">
              {isEn
                ? 'Find national and international scholarships, check eligibility and required documents, and rehearse your complete dossier before applying.'
                : 'Consultez les bourses nationales et internationales actualisées, vérifiez les pièces exigées et simulez votre dossier étape par étape avant de postuler.'}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl shrink-0 w-fit">
            <button
              type="button"
              onClick={() => setTab('explore')}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
                tab === 'explore'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              {isEn ? 'Explore Scholarships' : 'Explorer les bourses'}
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
                tab === 'history'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              {isEn ? 'My Simulations' : 'Mes simulations'}
              <span className="font-mono-tabular">({history.length})</span>
            </button>
          </div>
        </div>

        {tab === 'explore' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadCatalog(true, false);
            }}
            className="space-y-2.5 pt-2"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
              <div className="lg:col-span-4 relative">
                <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Search online: country, degree, Mastercard...'
                      : 'Rechercher en ligne : filière, pays, bourse...'
                  }
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
                />
              </div>

              <div className="lg:col-span-2">
                <select
                  value={scopeFilter}
                  onChange={(e) =>
                    setScopeFilter(e.target.value as 'all' | 'national' | 'international')
                  }
                  aria-label={isEn ? 'Scope' : 'Portée'}
                  className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
                >
                  <option value="all">{isEn ? 'All scopes' : 'Toutes portées'}</option>
                  <option value="national">{isEn ? 'National' : 'Nationales'}</option>
                  <option value="international">{isEn ? 'International' : 'Internationales'}</option>
                </select>
              </div>

              <div className="lg:col-span-2">
                <select
                  value={levelFilter}
                  onChange={(e) => setLevelFilter(e.target.value)}
                  aria-label={isEn ? 'Study Level' : 'Niveau d’études'}
                  className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
                >
                  <option value="">{isEn ? 'All levels' : 'Tous niveaux'}</option>
                  <option value="Licence">Licence / Bachelor</option>
                  <option value="Master">Master</option>
                  <option value="Doctorat">Doctorat / PhD</option>
                </select>
              </div>

              <div className="lg:col-span-2">
                <input
                  type="text"
                  value={countryFilter}
                  onChange={(e) => setCountryFilter(e.target.value)}
                  placeholder={userLocality || (isEn ? 'Country / Field' : 'Pays / Filière')}
                  className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
                />
              </div>

              <div className="lg:col-span-2">
                <button
                  type="submit"
                  disabled={isLoadingList}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl transition-all cursor-pointer whitespace-nowrap"
                >
                  {isLoadingList ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Globe className="w-3.5 h-3.5" />
                  )}
                  {isEn ? 'Live Web Search' : 'Chercher en direct'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                disabled={isLoadingList}
                onClick={() => void loadCatalog(true, true)}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] border border-[var(--accent)]/30 hover:border-[var(--accent)] disabled:opacity-60 rounded-xl transition-all cursor-pointer whitespace-nowrap"
              >
                <GraduationCap className="w-3.5 h-3.5" />
                {isEn
                  ? 'Recommend Scholarships for My Profile (Live Web)'
                  : 'Recommander selon mon profil / CV (Web en direct)'}
              </button>

              <button
                type="button"
                disabled={isLoadingList}
                onClick={() => void loadCatalog(true, Boolean(cvText.trim() || targetRole.trim()))}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingList ? 'animate-spin' : ''}`} />
                {isEn ? 'Refresh live results' : 'Actualiser sur Internet'}
              </button>
            </div>
          </form>
        )}
      </div>

      {simError && (
        <div
          role="alert"
          className="p-4 rounded-[16px] text-sm space-y-2.5 border border-[var(--border-hairline)]"
          style={{ backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }}
        >
          <p>{simError}</p>
          {simNeedsBilling && onOpenBilling && (
            <button
              type="button"
              onClick={onOpenBilling}
              className="min-h-[38px] inline-flex items-center gap-2 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer"
            >
              {isEn ? 'Activate EVOLYS Plan' : 'Activer mon abonnement EVOLYS'}
            </button>
          )}
        </div>
      )}

      {tab === 'explore' ? (
        <div className="space-y-4">
          {listError && (
            <div
              role="alert"
              className="p-4 rounded-[16px] text-sm border border-[var(--border-hairline)]"
              style={{ backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }}
            >
              {listError}
            </div>
          )}

          {refreshedAt && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)] px-1">
              <span className="font-mono-tabular inline-flex flex-wrap items-center gap-2">
                <span>
                  {scholarships.length} {isEn ? 'scholarships listed' : 'bourses recensées'}
                  {' · '}
                  {isEn ? 'Updated' : 'Actualisé le'}{' '}
                  {new Date(refreshedAt).toLocaleTimeString(isEn ? 'en-US' : 'fr-FR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                {liveMeta?.usedGoogleSearch && (
                  <span className="inline-flex items-center gap-1 text-[var(--accent-text)] font-semibold">
                    <Globe className="w-3 h-3" />
                    {isEn
                      ? `Live Web + Open-Source (${liveMeta.totalLiveFound} online)`
                      : `Web & IA Open Source en direct (${liveMeta.totalLiveFound} en ligne)`}
                  </span>
                )}
                {liveMeta?.error && (
                  <span className="text-[var(--status-warn)]">· {liveMeta.error}</span>
                )}
              </span>
              {fieldFilter && (
                <button
                  type="button"
                  onClick={() => setFieldFilter('')}
                  className="text-[var(--accent-text)] font-semibold hover:underline cursor-pointer"
                >
                  {isEn ? 'Clear field filter' : 'Réinitialiser filière'}
                </button>
              )}
            </div>
          )}

          {isLoadingList && scholarships.length === 0 ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-10 text-center space-y-2">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-text)] mx-auto" />
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {isEn
                  ? 'Searching Google & the web for scholarships matching your profile...'
                  : 'Recherche Google en direct des bourses adaptées à votre profil...'}
              </p>
            </div>
          ) : scholarships.length === 0 ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {isEn
                  ? 'No scholarships matched these filters.'
                  : 'Aucune bourse ne correspond à ces filtres pour l’instant.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCountryFilter('');
                  setLevelFilter('');
                  setScopeFilter('all');
                  void loadCatalog(true, Boolean(cvText.trim() || targetRole.trim()));
                }}
                className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-xl cursor-pointer"
              >
                {isEn ? 'Show All Scholarships' : 'Afficher toutes les bourses'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {scholarships.map((item) => {
                const isExpanded = expandedId === item.id;
                const scopeLabel =
                  item.scope === 'national'
                    ? isEn
                      ? 'National'
                      : 'Nationale'
                    : isEn
                      ? 'International'
                      : 'Internationale';
                return (
                  <article
                    key={item.id}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 sm:p-6 space-y-4"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                          <span className="text-[var(--accent-text)]">
                            {item.provider}
                            {item.isLiveGrounded ? (isEn ? ' · Live Web' : ' · Web en direct') : ''}
                          </span>
                          {item.updatedAt && (
                            <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                              · {isEn ? 'Published' : 'Publié le'} {item.updatedAt}
                            </span>
                          )}
                          {typeof item.matchScore === 'number' && (
                            <span className="font-mono-tabular text-[var(--status-ok)]">
                              · {isEn ? 'Profile Match:' : 'Pertinence profil :'} {item.matchScore}%
                            </span>
                          )}
                        </div>
                        <h2 className="text-lg font-bold text-[var(--text-primary)]">
                          {item.title}
                        </h2>
                        <p className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                          {item.country} · {scopeLabel} · {item.studyLevels.join(', ')} ·{' '}
                          {isEn ? 'Deadline:' : 'Délai :'} {item.deadlineLabel}
                        </p>
                        {item.matchReason && (
                          <p className="text-xs text-[var(--accent-text)] font-medium pt-0.5">
                            {item.matchReason}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void openExternalUrl(item.officialUrl)}
                          disabled={!item.officialUrl}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] hover:border-[var(--accent)] disabled:opacity-50 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          {isEn ? 'Official Portal' : 'Portail officiel'}
                        </button>
                        <button
                          type="button"
                          disabled={isStartingSim === item.id}
                          onClick={() => void handleStartSimulation(item)}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl transition-all cursor-pointer whitespace-nowrap"
                        >
                          {isStartingSim === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ClipboardCheck className="w-3.5 h-3.5" />
                          )}
                          {isEn ? 'Simulate Application' : 'Simuler ma candidature'}
                        </button>
                      </div>
                    </div>

                    <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                      <span className="font-semibold">{isEn ? 'Funding:' : 'Prise en charge :'} </span>
                      {item.fundingSummary}
                    </p>

                    {(item.ageLimit || item.languageRequirements) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl p-3">
                        {item.ageLimit && (
                          <p className="text-[var(--text-secondary)]">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {isEn ? 'Age limit:' : 'Âge limite :'}
                            </span>{' '}
                            {item.ageLimit}
                          </p>
                        )}
                        {item.languageRequirements && (
                          <p className="text-[var(--text-secondary)]">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {isEn ? 'Language:' : 'Langue requise :'}
                            </span>{' '}
                            {item.languageRequirements}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                      <div className="space-y-1.5">
                        <p className="text-xs font-bold text-[var(--text-primary)]">
                          {isEn ? 'Eligibility Conditions' : 'Conditions d’admission'}
                        </p>
                        <ul className="text-xs text-[var(--text-secondary)] space-y-1 list-disc pl-4">
                          {item.eligibilityConditions.map((cond, idx) => (
                            <li key={idx}>{cond}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="space-y-1.5">
                        <p className="text-xs font-bold text-[var(--text-primary)]">
                          {isEn ? 'Required Documents' : 'Pièces à réunir'}
                        </p>
                        <ul className="text-xs text-[var(--text-secondary)] space-y-1 list-disc pl-4">
                          {item.requiredDocuments.map((doc, idx) => (
                            <li key={idx}>{doc}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="pt-1 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--text-secondary)]">
                        {isEn ? 'Fields:' : 'Filières :'} {item.fields.join(' · ')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : item.id)}
                        className="font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                      >
                        {isExpanded
                          ? isEn
                            ? 'Hide application guide'
                            : 'Masquer le guide de candidature'
                          : isEn
                            ? 'How & where to apply'
                            : 'Comment & où postuler'}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="p-4 rounded-[14px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-2">
                        <p className="text-xs font-bold text-[var(--text-primary)]">
                          {isEn ? 'Step-by-step Application Path' : 'Parcours officiel de candidature'}
                        </p>
                        <ol className="text-xs text-[var(--text-secondary)] space-y-1 list-decimal pl-4">
                          {item.applicationStepsSummary.map((st, idx) => (
                            <li key={idx}>{st}</li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {groundingLinks.length > 0 && (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[18px] p-4 space-y-2">
              <p className="text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                {isEn ? 'Verified Live Sources' : 'Sources officielles consultées en ligne'}
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                {groundingLinks.map((link, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void openExternalUrl(link.url)}
                    className="inline-flex items-center gap-1 text-[var(--accent-text)] hover:underline cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>{link.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {history.length === 0 ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-8 text-center space-y-3">
              <FileCheck2 className="w-7 h-7 text-[var(--accent-text)] mx-auto" />
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {isEn
                  ? 'No scholarship simulations saved yet'
                  : 'Aucune simulation de bourse enregistrée pour l’instant'}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {isEn
                  ? 'Pick any scholarship in the Explore tab and run a full dossier simulation.'
                  : 'Choisissez une bourse dans l’onglet Explorer et testez votre dossier complet avant de postuler.'}
              </p>
            </div>
          ) : (
            history.map((item) => {
              const badge = verdictBadge(item.evaluation.eligibilityVerdict);
              const VerdictIcon = badge.Icon;
              const isOpen = expandedHistoryId === item.id;
              return (
                <article
                  key={item.id}
                  className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-[var(--accent-text)]">{item.provider}</p>
                      <h2 className="text-base font-bold text-[var(--text-primary)]">
                        {item.scholarshipTitle}
                      </h2>
                      <p className="text-xs text-[var(--text-secondary)] font-mono-tabular mt-0.5">
                        {new Date(item.createdAt).toLocaleString(isEn ? 'en-US' : 'fr-FR')}
                      </p>
                    </div>
                    <div className="text-right space-y-0.5">
                      <p className="text-xl font-bold font-mono-tabular text-[var(--accent-text)]">
                        {item.evaluation.readinessScore}/100
                      </p>
                      <p
                        className="inline-flex items-center gap-1 text-xs font-semibold"
                        style={{ color: badge.color }}
                      >
                        <VerdictIcon className="w-3.5 h-3.5" />
                        <span>{badge.label}</span>
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {item.evaluation.verdictSummary}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setExpandedHistoryId(isOpen ? null : item.id)}
                      className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      {isOpen
                        ? isEn
                          ? 'Hide motivation draft'
                          : 'Masquer la lettre générée'
                        : isEn
                          ? 'View motivation draft & advice'
                          : 'Voir la lettre générée & conseils'}
                    </button>
                    {item.officialUrl && (
                      <button
                        type="button"
                        onClick={() => void openExternalUrl(item.officialUrl!)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--accent-text)] cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        {isEn ? 'Official Portal' : 'Portail officiel'}
                      </button>
                    )}
                  </div>

                  {isOpen && (
                    <div className="p-4 rounded-[14px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--text-primary)]">
                          {isEn ? 'Prepared Motivation Draft' : 'Lettre de motivation préparée'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyText(item.id, item.evaluation.rewrittenMotivationDraft)
                          }
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-text)] cursor-pointer"
                        >
                          {copiedLetterKey === item.id ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              {isEn ? 'Copied' : 'Copié'}
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              {isEn ? 'Copy' : 'Copier'}
                            </>
                          )}
                        </button>
                      </div>
                      <p className="text-xs text-[var(--text-primary)] whitespace-pre-line leading-relaxed">
                        {item.evaluation.rewrittenMotivationDraft}
                      </p>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
