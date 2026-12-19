import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Download,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Search,
  UserCheck,
} from 'lucide-react';
import type {
  AppLanguage,
  AtsInterviewRecord,
  AtsPipelineStage,
  OrgPermission,
} from '../../types';
import {
  addAtsNoteRequest,
  computeAtsScoreRequest,
  downloadAtsCsvExport,
  fetchAtsAnalyticsRequest,
  fetchAtsApplicationDetailRequest,
  fetchAtsApplicationsRequest,
  fetchAtsInterviewsRequest,
  scheduleAtsInterviewRequest,
  updateAtsInterviewStatusRequest,
  updateAtsStageRequest,
  type AtsAnalyticsPayload,
  type AtsApplicationDetailPayload,
  type AtsApplicationRow,
  type AtsInterviewRow,
} from '../../utils/atsApi';

interface AtsPipelineViewProps {
  orgId: string;
  permissions: Set<OrgPermission>;
  language: AppLanguage;
  bearerToken?: string | null;
}

type AtsSubTab = 'pipeline' | 'interviews' | 'analytics';

const STAGE_LABELS: Record<AtsPipelineStage, { fr: string; en: string }> = {
  new: { fr: 'Nouvelle', en: 'New' },
  screening: { fr: 'Pré-sélection', en: 'Screening' },
  shortlisted: { fr: 'Shortlistée', en: 'Shortlisted' },
  interview: { fr: 'Entretien', en: 'Interview' },
  offer: { fr: 'Proposition', en: 'Offer' },
  hired: { fr: 'Recrutée', en: 'Hired' },
  rejected: { fr: 'Non retenue', en: 'Not selected' },
};

const ALL_STAGES: AtsPipelineStage[] = [
  'new',
  'screening',
  'shortlisted',
  'interview',
  'offer',
  'hired',
  'rejected',
];

function scoreTone(score: number): string {
  if (score >= 70) return 'text-emerald-700 dark:text-emerald-300';
  if (score >= 45) return 'text-amber-700 dark:text-amber-300';
  return 'text-rose-700 dark:text-rose-300';
}

export const AtsPipelineView: React.FC<AtsPipelineViewProps> = ({
  orgId,
  permissions,
  language,
  bearerToken,
}) => {
  const isEn = language === 'en';
  const [subTab, setSubTab] = useState<AtsSubTab>('pipeline');
  const [apps, setApps] = useState<AtsApplicationRow[]>([]);
  const [interviews, setInterviews] = useState<AtsInterviewRow[]>([]);
  const [analytics, setAnalytics] = useState<AtsAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [sortMode, setSortMode] = useState<string>('newest');
  const [searchQuery, setSearchQuery] = useState('');

  // Dossier detail panel
  const [selectedDetail, setSelectedDetail] = useState<AtsApplicationDetailPayload | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [scoringBusy, setScoringBusy] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);

  // Interview scheduler inside detail
  const [showSchedule, setShowSchedule] = useState(false);
  const [intDate, setIntDate] = useState('');
  const [intDuration, setIntDuration] = useState(45);
  const [intMode, setIntMode] = useState<AtsInterviewRecord['mode']>('video');
  const [intLocation, setIntLocation] = useState('');
  const [schedulingBusy, setSchedulingBusy] = useState(false);

  const loadPipeline = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAtsApplicationsRequest(
        orgId,
        { stage: stageFilter, sort: sortMode, q: searchQuery },
        bearerToken
      );
      setApps(res.applications);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement ATS.');
    } finally {
      setLoading(false);
    }
  }, [orgId, stageFilter, sortMode, searchQuery, bearerToken]);

  const loadInterviews = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAtsInterviewsRequest(orgId, bearerToken);
      setInterviews(res.interviews);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement des entretiens.');
    } finally {
      setLoading(false);
    }
  }, [orgId, bearerToken]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAtsAnalyticsRequest(orgId, bearerToken);
      setAnalytics(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement des statistiques.');
    } finally {
      setLoading(false);
    }
  }, [orgId, bearerToken]);

  useEffect(() => {
    if (subTab === 'pipeline') void loadPipeline();
    else if (subTab === 'interviews') void loadInterviews();
    else void loadAnalytics();
  }, [subTab, loadPipeline, loadInterviews, loadAnalytics]);

  const openDossier = async (appId: string) => {
    setLoadingDetail(true);
    setShowSchedule(false);
    setError(null);
    try {
      const res = await fetchAtsApplicationDetailRequest(orgId, appId, bearerToken);
      setSelectedDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’ouvrir ce dossier.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleComputeScore = async () => {
    if (!selectedDetail) return;
    setScoringBusy(true);
    setError(null);
    try {
      const { scoreBreakdown } = await computeAtsScoreRequest(
        orgId,
        selectedDetail.application.id,
        bearerToken
      );
      setSelectedDetail((prev) =>
        prev
          ? { ...prev, application: { ...prev.application, scoreBreakdown } }
          : prev
      );
      setNotice(
        isEn
          ? 'Explainable score updated (no automatic decision made).'
          : 'Score explicable mis à jour (aucune décision automatique appliquée).'
      );
      void loadPipeline();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Calcul impossible.');
    } finally {
      setScoringBusy(false);
    }
  };

  const handleStageChange = async (appId: string, nextStage: AtsPipelineStage) => {
    setError(null);
    try {
      await updateAtsStageRequest(orgId, appId, nextStage, bearerToken);
      setApps((prev) => prev.map((a) => (a.id === appId ? { ...a, stage: nextStage } : a)));
      setSelectedDetail((prev) =>
        prev && prev.application.id === appId
          ? { ...prev, application: { ...prev.application, stage: nextStage } }
          : prev
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Changement d’étape impossible.');
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDetail || !noteInput.trim()) return;
    setNoteBusy(true);
    setError(null);
    try {
      const { note } = await addAtsNoteRequest(
        orgId,
        selectedDetail.application.id,
        noteInput.trim(),
        bearerToken
      );
      setSelectedDetail((prev) => (prev ? { ...prev, notes: [note, ...prev.notes] } : prev));
      setNoteInput('');
      void loadPipeline();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ajout de note impossible.');
    } finally {
      setNoteBusy(false);
    }
  };

  const handleScheduleInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDetail || !intDate) return;
    setSchedulingBusy(true);
    setError(null);
    try {
      const { interview } = await scheduleAtsInterviewRequest(
        orgId,
        {
          applicationId: selectedDetail.application.id,
          scheduledAt: new Date(intDate).toISOString(),
          durationMinutes: intDuration,
          mode: intMode,
          locationOrLink: intLocation.trim() || undefined,
        },
        bearerToken
      );
      setSelectedDetail((prev) =>
        prev ? { ...prev, interviews: [...prev.interviews, interview] } : prev
      );
      setShowSchedule(false);
      setIntDate('');
      setIntLocation('');
      setNotice(isEn ? 'Interview scheduled.' : 'Entretien planifié.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Planification impossible.');
    } finally {
      setSchedulingBusy(false);
    }
  };

  const handleInterviewStatus = async (
    interviewId: string,
    status: AtsInterviewRecord['status']
  ) => {
    setError(null);
    try {
      await updateAtsInterviewStatusRequest(orgId, interviewId, status, undefined, bearerToken);
      void loadInterviews();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mise à jour impossible.');
    }
  };

  const handleExportCsv = async () => {
    setError(null);
    try {
      await downloadAtsCsvExport(orgId, bearerToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export CSV impossible.');
    }
  };

  const inputClass =
    'min-h-[38px] px-3 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)]';

  return (
    <div className="space-y-5">
      {/* Sub-navigation + Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-elevated)] rounded-lg">
          {(
            [
              { id: 'pipeline', label: isEn ? 'Pipeline' : 'Pipeline & Candidats', icon: UserCheck, show: true },
              { id: 'interviews', label: isEn ? 'Interviews' : 'Entretiens', icon: Calendar, show: true },
              { id: 'analytics', label: isEn ? 'Analytics' : 'Statistiques', icon: BarChart3, show: permissions.has('ats:analytics_read') },
            ] as const
          )
            .filter((t) => t.show)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === t.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <t.icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            ))}
        </div>

        {permissions.has('ats:export') && (
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {isEn ? 'Export CSV' : 'Exporter CSV'}
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {/* SUB-TAB 1: PIPELINE */}
      {subTab === 'pipeline' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isEn ? 'Search candidate or skill...' : 'Rechercher un candidat ou compétence...'}
                className={`${inputClass} w-full pl-8`}
              />
            </div>
            <select
              aria-label={isEn ? 'Filter by stage' : 'Filtrer par étape'}
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
              className={inputClass}
            >
              <option value="all">{isEn ? 'All stages' : 'Toutes les étapes'}</option>
              {ALL_STAGES.map((st) => (
                <option key={st} value={st}>
                  {isEn ? STAGE_LABELS[st].en : STAGE_LABELS[st].fr}
                </option>
              ))}
            </select>
            <select
              aria-label={isEn ? 'Sort applications' : 'Trier les candidatures'}
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value)}
              className={inputClass}
            >
              <option value="newest">{isEn ? 'Most recent' : 'Plus récentes'}</option>
              <option value="score_desc">{isEn ? 'Highest match score' : 'Score explicable décroissant'}</option>
              <option value="oldest">{isEn ? 'Oldest first' : 'Plus anciennes'}</option>
            </select>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
            {loading ? (
              <div className="p-6 space-y-3">
                <div className="h-10 rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
                <div className="h-10 rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
              </div>
            ) : apps.length === 0 ? (
              <p className="p-8 text-center text-sm text-[var(--text-secondary)]">
                {isEn
                  ? 'No applications match the current filters.'
                  : 'Aucune candidature reçue ne correspond à ces filtres.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
                      <th className="px-5 py-3 font-medium">{isEn ? 'Candidate' : 'Candidat'}</th>
                      <th className="px-4 py-3 font-medium">{isEn ? 'Offer' : 'Offre'}</th>
                      <th className="px-4 py-3 font-medium">{isEn ? 'Match score' : 'Score explicable'}</th>
                      <th className="px-4 py-3 font-medium">{isEn ? 'Stage' : 'Étape'}</th>
                      <th className="px-4 py-3 font-medium text-right">{isEn ? 'Notes' : 'Notes'}</th>
                      <th className="px-5 py-3 font-medium text-right">{isEn ? 'Dossier' : 'Dossier'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {apps.map((app) => {
                      const score = app.scoreBreakdown?.overallScore;
                      return (
                        <tr key={app.id} className="hover:bg-[var(--bg-elevated)]/40 transition-colors">
                          <td className="px-5 py-3">
                            <p className="font-medium text-[var(--text-primary)]">{app.candidateName}</p>
                            <p className="text-xs text-[var(--text-secondary)]">{app.candidateEmail}</p>
                          </td>
                          <td className="px-4 py-3 text-xs text-[var(--text-primary)] max-w-[200px] truncate">
                            {app.jobTitle}
                          </td>
                          <td className="px-4 py-3 text-xs tabular-nums font-semibold">
                            {typeof score === 'number' ? (
                              <span className={scoreTone(score)}>{score}/100</span>
                            ) : (
                              <span className="text-[var(--text-tertiary)] font-normal">
                                {isEn ? 'Not scored' : 'À évaluer'}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {permissions.has('applications:manage_stage') ? (
                              <select
                                aria-label={isEn ? 'Change stage' : 'Changer l’étape'}
                                value={app.stage}
                                onChange={(e) =>
                                  void handleStageChange(app.id, e.target.value as AtsPipelineStage)
                                }
                                className="px-2 py-1 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                              >
                                {ALL_STAGES.map((st) => (
                                  <option key={st} value={st}>
                                    {isEn ? STAGE_LABELS[st].en : STAGE_LABELS[st].fr}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-xs text-[var(--text-secondary)]">
                                {isEn ? STAGE_LABELS[app.stage].en : STAGE_LABELS[app.stage].fr}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-right tabular-nums text-[var(--text-secondary)]">
                            {app.notesCount}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => void openDossier(app.id)}
                              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {isEn ? 'Open' : 'Ouvrir'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Candidate Dossier + Explainable Score + Private Notes + Interview Scheduler */}
          {(loadingDetail || selectedDetail) && (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
              {loadingDetail ? (
                <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {isEn ? 'Loading candidate dossier...' : 'Chargement du dossier candidat...'}
                </div>
              ) : selectedDetail ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
                    <div className="space-y-1">
                      <p className="text-xs text-[var(--text-secondary)]">
                        {selectedDetail.job?.title || 'Offre'} ·{' '}
                        {isEn
                          ? STAGE_LABELS[selectedDetail.application.stage].en
                          : STAGE_LABELS[selectedDetail.application.stage].fr}
                      </p>
                      <h3 className="text-lg font-semibold text-[var(--text-primary)]">
                        {selectedDetail.application.candidateName}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {selectedDetail.application.candidateEmail}
                        {selectedDetail.application.candidatePhone
                          ? ` · ${selectedDetail.application.candidatePhone}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={scoringBusy}
                        onClick={() => void handleComputeScore()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white cursor-pointer"
                      >
                        {scoringBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        {isEn ? 'Compute explainable score' : 'Calculer le score explicable'}
                      </button>
                      {permissions.has('applications:interviews_manage') && (
                        <button
                          type="button"
                          onClick={() => setShowSchedule((v) => !v)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          {isEn ? 'Schedule interview' : 'Planifier un entretien'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedDetail(null)}
                        className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 py-1 cursor-pointer"
                      >
                        {isEn ? 'Close' : 'Fermer'}
                      </button>
                    </div>
                  </div>

                  {/* Explainable score breakdown */}
                  {selectedDetail.application.scoreBreakdown && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                          {isEn ? 'Explainable criteria breakdown' : 'Détail transparent des critères'}
                        </h4>
                        <span
                          className={`text-lg font-semibold tabular-nums ${scoreTone(
                            selectedDetail.application.scoreBreakdown.overallScore
                          )}`}
                        >
                          {selectedDetail.application.scoreBreakdown.overallScore}/100
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {isEn
                          ? 'Decision remains strictly human. Scoring only evaluates job-relevant skills, languages, and professional content.'
                          : 'La décision finale reste strictement humaine. Le score évalue uniquement les compétences, langues et éléments liés au poste (aucun critère personnel sensible).'}
                      </p>
                      <div className="grid sm:grid-cols-2 gap-3">
                        {selectedDetail.application.scoreBreakdown.criteria.map((c) => (
                          <div
                            key={c.criterion}
                            className="rounded-lg border border-[var(--border-hairline)] p-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-[var(--text-primary)]">
                                {c.criterion}
                              </span>
                              <span className="tabular-nums text-[var(--text-secondary)]">
                                {c.weight > 0 ? `${c.score}/100 · pds ${c.weight}%` : '—'}
                              </span>
                            </div>
                            <p className="text-xs text-[var(--text-secondary)]">{c.explanation}</p>
                          </div>
                        ))}
                      </div>
                      {(selectedDetail.application.scoreBreakdown.matchedSkills.length > 0 ||
                        selectedDetail.application.scoreBreakdown.missingSkills.length > 0) && (
                        <div className="grid sm:grid-cols-2 gap-3 text-xs pt-1">
                          <div>
                            <span className="font-medium text-emerald-700 dark:text-emerald-300">
                              {isEn ? 'Detected:' : 'Détectées :'}
                            </span>{' '}
                            <span className="text-[var(--text-primary)]">
                              {selectedDetail.application.scoreBreakdown.matchedSkills.join(', ') || '—'}
                            </span>
                          </div>
                          <div>
                            <span className="font-medium text-amber-700 dark:text-amber-300">
                              {isEn ? 'Not detected:' : 'Absentes / à vérifier :'}
                            </span>{' '}
                            <span className="text-[var(--text-primary)]">
                              {selectedDetail.application.scoreBreakdown.missingSkills.join(', ') || '—'}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Cover letter & CV summary */}
                  {(selectedDetail.application.coverLetterText ||
                    selectedDetail.application.parsedCvSummary) && (
                    <div className="grid md:grid-cols-2 gap-4 text-xs">
                      {selectedDetail.application.coverLetterText && (
                        <div className="space-y-1">
                          <h4 className="font-semibold text-[var(--text-primary)]">
                            {isEn ? 'Cover message' : 'Message de motivation'}
                          </h4>
                          <p className="text-[var(--text-secondary)] leading-relaxed whitespace-pre-line max-h-48 overflow-y-auto">
                            {selectedDetail.application.coverLetterText}
                          </p>
                        </div>
                      )}
                      {selectedDetail.application.parsedCvSummary && (
                        <div className="space-y-1">
                          <h4 className="font-semibold text-[var(--text-primary)]">
                            {isEn ? 'CV excerpt' : 'Extrait du CV'}
                          </h4>
                          <p className="text-[var(--text-secondary)] leading-relaxed whitespace-pre-line max-h-48 overflow-y-auto">
                            {selectedDetail.application.parsedCvSummary}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Interview scheduler inline form */}
                  {showSchedule && (
                    <form
                      onSubmit={handleScheduleInterview}
                      className="rounded-lg border border-[var(--border-hairline)] p-4 space-y-3"
                    >
                      <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                        {isEn ? 'New interview' : 'Nouvel entretien'}
                      </h4>
                      <div className="grid sm:grid-cols-4 gap-3">
                        <input
                          type="datetime-local"
                          required
                          value={intDate}
                          onChange={(e) => setIntDate(e.target.value)}
                          className={inputClass}
                        />
                        <select
                          value={intMode}
                          onChange={(e) =>
                            setIntMode(e.target.value as AtsInterviewRecord['mode'])
                          }
                          className={inputClass}
                        >
                          <option value="video">{isEn ? 'Video call' : 'Visioconférence'}</option>
                          <option value="onsite">{isEn ? 'On-site' : 'Présentiel'}</option>
                          <option value="phone">{isEn ? 'Phone' : 'Téléphone'}</option>
                        </select>
                        <input
                          type="number"
                          min={15}
                          max={240}
                          value={intDuration}
                          onChange={(e) => setIntDuration(Number(e.target.value) || 45)}
                          className={`${inputClass} tabular-nums`}
                          placeholder="45 min"
                        />
                        <input
                          value={intLocation}
                          onChange={(e) => setIntLocation(e.target.value)}
                          className={inputClass}
                          placeholder={isEn ? 'Link or address' : 'Lien visio ou adresse'}
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowSchedule(false)}
                          className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] text-[var(--text-primary)] cursor-pointer"
                        >
                          {isEn ? 'Cancel' : 'Annuler'}
                        </button>
                        <button
                          type="submit"
                          disabled={schedulingBusy}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white cursor-pointer"
                        >
                          {schedulingBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          {isEn ? 'Confirm' : 'Planifier'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Strictly private internal HR notes */}
                  <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
                    <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                      {isEn
                        ? 'Private team notes (never visible to candidates)'
                        : 'Notes internes d’équipe (jamais visibles par le candidat)'}
                    </h4>
                    {permissions.has('applications:notes_write') && (
                      <form onSubmit={handleAddNote} className="flex gap-2">
                        <input
                          value={noteInput}
                          onChange={(e) => setNoteInput(e.target.value)}
                          placeholder={
                            isEn
                              ? 'Add an objective evaluation note...'
                              : 'Ajouter une note objective pour l’équipe RH...'
                          }
                          className={`${inputClass} flex-1`}
                        />
                        <button
                          type="submit"
                          disabled={noteBusy || !noteInput.trim()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <MessageSquarePlus className="w-3.5 h-3.5" />
                          {isEn ? 'Add' : 'Ajouter'}
                        </button>
                      </form>
                    )}
                    {selectedDetail.notes.length === 0 ? (
                      <p className="text-xs text-[var(--text-secondary)]">
                        {isEn ? 'No internal notes yet.' : 'Aucune note interne enregistrée.'}
                      </p>
                    ) : (
                      <div className="divide-y divide-[var(--border-hairline)]">
                        {selectedDetail.notes.map((n) => (
                          <div key={n.id} className="py-2 text-xs space-y-0.5">
                            <p className="text-[var(--text-primary)] leading-relaxed">{n.body}</p>
                            <p className="text-[var(--text-tertiary)] tabular-nums">
                              {new Date(n.createdAt).toLocaleString(isEn ? 'en-US' : 'fr-FR')}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: INTERVIEWS */}
      {subTab === 'interviews' && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          {loading ? (
            <div className="p-6 text-sm text-[var(--text-secondary)]">
              {isEn ? 'Loading interviews...' : 'Chargement des entretiens...'}
            </div>
          ) : interviews.length === 0 ? (
            <p className="p-8 text-center text-sm text-[var(--text-secondary)]">
              {isEn
                ? 'No interviews scheduled yet. Open a candidate dossier in the Pipeline tab to schedule one.'
                : 'Aucun entretien planifié. Ouvrez un dossier dans le Pipeline pour en planifier un.'}
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {interviews.map((i) => (
                <div
                  key={i.id}
                  className="px-6 py-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {i.candidateName} · {i.jobTitle}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                      {new Date(i.scheduledAt).toLocaleString(isEn ? 'en-US' : 'fr-FR')} ·{' '}
                      {i.durationMinutes} min · {i.mode}
                      {i.locationOrLink ? ` · ${i.locationOrLink}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[var(--text-secondary)]">
                      {i.status === 'scheduled'
                        ? isEn ? 'Scheduled' : 'Planifié'
                        : i.status === 'completed'
                          ? isEn ? 'Completed' : 'Terminé'
                          : isEn ? 'Canceled' : 'Annulé'}
                    </span>
                    {permissions.has('applications:interviews_manage') && i.status === 'scheduled' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleInterviewStatus(i.id, 'completed')}
                          className="px-2.5 py-1 text-xs rounded border border-[var(--border-hairline)] text-emerald-700 dark:text-emerald-300 cursor-pointer"
                        >
                          {isEn ? 'Complete' : 'Terminer'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleInterviewStatus(i.id, 'canceled')}
                          className="px-2.5 py-1 text-xs rounded border border-[var(--border-hairline)] text-rose-700 dark:text-rose-300 cursor-pointer"
                        >
                          {isEn ? 'Cancel' : 'Annuler'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: REAL ANALYTICS */}
      {subTab === 'analytics' && (
        <div className="space-y-5">
          {loading || !analytics ? (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
              {isEn ? 'Loading real-time metrics...' : 'Chargement des statistiques...'}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: isEn ? 'Published offers' : 'Offres publiées', val: `${analytics.publishedJobs}/${analytics.totalJobs}` },
                  { label: isEn ? 'Applications received' : 'Candidatures reçues', val: String(analytics.totalApplications) },
                  {
                    label: isEn ? 'Average match score' : 'Score moyen explicable',
                    val: analytics.averageScore !== null ? `${analytics.averageScore}/100` : '—',
                  },
                  { label: isEn ? 'Upcoming interviews' : 'Entretiens à venir', val: String(analytics.upcomingInterviews) },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-1"
                  >
                    <p className="text-xs text-[var(--text-secondary)]">{k.label}</p>
                    <p className="text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                      {k.val}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {isEn ? 'Pipeline breakdown' : 'Répartition par étape'}
                  </h3>
                  <div className="space-y-2.5">
                    {analytics.stages.map((s) => {
                      const pct =
                        analytics.totalApplications > 0
                          ? Math.round((s.count / analytics.totalApplications) * 100)
                          : 0;
                      return (
                        <div key={s.stage} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-[var(--text-primary)]">
                              {isEn ? STAGE_LABELS[s.stage].en : STAGE_LABELS[s.stage].fr}
                            </span>
                            <span className="tabular-nums text-[var(--text-secondary)]">
                              {s.count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-blue-600 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {isEn ? 'Top offers by volume' : 'Offres les plus actives'}
                  </h3>
                  {analytics.topJobs.length === 0 ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                      {isEn ? 'No data yet.' : 'Aucune donnée disponible pour le moment.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--border-hairline)]">
                      {analytics.topJobs.map((j) => (
                        <div
                          key={j.jobId}
                          className="py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-[var(--text-primary)] truncate">{j.title}</span>
                          <span className="tabular-nums font-medium text-[var(--text-secondary)] shrink-0">
                            {j.applicationsCount}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
