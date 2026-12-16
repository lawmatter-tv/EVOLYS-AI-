import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApplicationDraftRecord,
  AppLanguage,
  AutoApplyContractType,
  AutoApplyPreferences,
  CandidateApplication,
  SavedCvHistoryItem,
} from '../types';
import {
  approveAutoDraftRequest,
  fetchAutoDraftsRequest,
  fetchUserGmailConfigRequest,
  generateAutoDraftsNowRequest,
  pushDraftToUserGmailRequest,
  rejectAutoDraftRequest,
  updateAutoApplyPreferencesRequest,
  updateAutoDraftContentRequest,
} from '../utils/api';
import { GmailAppConnectCard } from './GmailAppConnectCard';
import { EvolysSquircleIcon } from './EvolysSquircleIcon';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Loader2,
  Mail,
  MapPin,
  PencilLine,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  X,
  XCircle,
} from 'lucide-react';

interface AutoDraftsViewProps {
  bearerToken: string | null | undefined;
  language: AppLanguage;
  defaultCity: string;
  defaultTargetRole: string;
  hasOriginalCv: boolean;
  onDraftApproved: (payload: {
    createdCvCopy?: SavedCvHistoryItem;
    createdApplication?: CandidateApplication;
  }) => void;
  onOpenImportCv: () => void;
}

const CONTRACT_CHOICES: AutoApplyContractType[] = ['CDI', 'CDD', 'Stage', 'Alternance'];

function sanitizeHttpUrl(raw?: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  try {
    const u = new URL(val);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : '';
  } catch {
    return '';
  }
}

export const AutoDraftsView: React.FC<AutoDraftsViewProps> = ({
  bearerToken,
  language,
  defaultCity,
  defaultTargetRole,
  hasOriginalCv,
  onDraftApproved,
  onOpenImportCv,
}) => {
  const isEn = language === 'en';
  const [loading, setLoading] = useState(true);
  const [runningAgent, setRunningAgent] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [actionDraftId, setActionDraftId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const browserTz = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  }, []);

  const [drafts, setDrafts] = useState<ApplicationDraftRecord[]>([]);
  const [lastRunDate, setLastRunDate] = useState<string | undefined>(undefined);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0, total: 0 });
  const [prefs, setPrefs] = useState<AutoApplyPreferences>({
    enabled: true,
    city: defaultCity || "Côte d'Ivoire",
    contractTypes: ['CDI', 'Stage'],
    sector: '',
    targetRole: defaultTargetRole || '',
    scheduleTime: '06:00',
    timezone: browserTz,
    frequency: 'daily',
  });
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [gmailOpen, setGmailOpen] = useState(false);
  const [gmailConnected, setGmailConnected] = useState(false);
  const [pushingGmailId, setPushingGmailId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');

  // Preview / Edit Drawer State
  const [inspectDraft, setInspectDraft] = useState<ApplicationDraftRecord | null>(null);
  const [inspectTab, setInspectTab] = useState<'cv' | 'letter'>('cv');
  const [editMode, setEditMode] = useState(false);
  const [editHeadline, setEditHeadline] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editSkillsCsv, setEditSkillsCsv] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editLetter, setEditLetter] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const applyPayload = useCallback((res: Awaited<ReturnType<typeof fetchAutoDraftsRequest>>) => {
    setDrafts(res.drafts || []);
    setCounts(res.counts || { pending: 0, approved: 0, rejected: 0, total: 0 });
    setLastRunDate(res.lastRunDate);
    if (res.preferences) {
      setPrefs(res.preferences);
    }
  }, []);

  const loadDrafts = useCallback(async () => {
    if (!bearerToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchAutoDraftsRequest(bearerToken);
      applyPayload(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible de charger vos brouillons de candidature.'
      );
    } finally {
      setLoading(false);
    }
  }, [bearerToken, applyPayload]);

  useEffect(() => {
    void loadDrafts();
    if (bearerToken) {
      fetchUserGmailConfigRequest(bearerToken)
        .then((g) => {
          setGmailConnected(Boolean(g.connected));
        })
        .catch(() => {});
    }
  }, [loadDrafts, bearerToken]);

  const scheduleDisplay = useMemo(() => {
    const raw = prefs.scheduleTime || '06:00';
    const [hh, mm] = raw.split(':');
    return `${Number(hh || 6)}h${mm || '00'}`;
  }, [prefs.scheduleTime]);

  const filteredDrafts = useMemo(() => {
    if (statusFilter === 'all') return drafts;
    return drafts.filter((d) => d.status === statusFilter);
  }, [drafts, statusFilter]);

  const toggleContract = (ct: AutoApplyContractType) => {
    setPrefs((prev) => {
      const exists = prev.contractTypes.includes(ct);
      const next = exists
        ? prev.contractTypes.filter((x) => x !== ct)
        : [...prev.contractTypes, ct];
      return {
        ...prev,
        contractTypes: next.length > 0 ? next : [ct],
      };
    });
  };

  const handleSavePrefs = async () => {
    setSavingPrefs(true);
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const res = await updateAutoApplyPreferencesRequest(bearerToken, {
        ...prefs,
        timezone: prefs.timezone && prefs.timezone !== 'UTC' ? prefs.timezone : browserTz,
      });
      applyPayload(res);
      setStatusBanner(
        isEn
          ? `Daily matching schedule (${scheduleDisplay}) and preferences saved.`
          : `Horaires (${scheduleDisplay}) et critères d’automatisation enregistrés.`
      );
      setPrefsOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Échec de sauvegarde.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleRunNow = async () => {
    setRunningAgent(true);
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const res = await generateAutoDraftsNowRequest(bearerToken, prefs);
      applyPayload(res);
      setStatusFilter('pending');
      if (res.draftsCreated > 0) {
        setStatusBanner(
          `${res.draftsCreated} nouveau(x) brouillon(s) préparé(s) (score >= 70%, max 5) — à valider avant tout envoi.`
        );
      } else {
        setStatusBanner(
          res.evaluatedCount > 0
            ? `${res.evaluatedCount} offre(s) analysée(s), aucune nouvelle correspondance >= 70% pour le moment.`
            : 'Aucune nouvelle offre >= 70% détectée. Précisez votre poste recherché ou ville dans les critères.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la recherche IA.');
    } finally {
      setRunningAgent(false);
    }
  };

  const openInspect = (draft: ApplicationDraftRecord, startEdit = false) => {
    setInspectDraft(draft);
    setInspectTab('cv');
    setEditMode(startEdit);
    setEditHeadline(draft.adaptedCv.headline || '');
    setEditSummary(draft.adaptedCv.summary || '');
    setEditSkillsCsv((draft.adaptedCv.skills || []).join(', '));
    setEditSubject(draft.coverLetterSubject || '');
    setEditLetter(draft.coverLetter || '');
  };

  const handleSaveDraftEdits = async () => {
    if (!inspectDraft) return;
    setSavingEdit(true);
    setErrorMsg(null);
    try {
      const skillsArr = editSkillsCsv
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await updateAutoDraftContentRequest(bearerToken, inspectDraft.id, {
        coverLetterSubject: editSubject,
        coverLetter: editLetter,
        adaptedCv: {
          headline: editHeadline,
          summary: editSummary,
          skills: skillsArr,
        },
      });
      applyPayload(res);
      setInspectDraft(res.draft);
      setEditMode(false);
      setStatusBanner('Modifications du brouillon enregistrées (CV original intact).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur de mise à jour du brouillon.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleApprove = async (draft: ApplicationDraftRecord) => {
    setActionDraftId(draft.id);
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const res = await approveAutoDraftRequest(bearerToken, draft.id);
      applyPayload(res);
      if (inspectDraft?.id === draft.id) {
        setInspectDraft(res.draft);
      }
      onDraftApproved({
        createdCvCopy: res.createdCvCopy,
        createdApplication: res.createdApplication,
      });
      setStatusBanner(
        `Validé : la copie « ${draft.cvVersionTitle} » et la lettre sont prêtes dans vos dossiers (CV original intact).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la validation.');
    } finally {
      setActionDraftId(null);
    }
  };

  const handleReject = async (draft: ApplicationDraftRecord) => {
    setActionDraftId(draft.id);
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const res = await rejectAutoDraftRequest(bearerToken, draft.id);
      applyPayload(res);
      if (inspectDraft?.id === draft.id) {
        setInspectDraft(null);
      }
      setStatusBanner(`Brouillon « ${draft.offerTitle} » écarté.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors du rejet.');
    } finally {
      setActionDraftId(null);
    }
  };

  const handlePushToGmail = async (draft: ApplicationDraftRecord) => {
    if (!gmailConnected) {
      setGmailOpen(true);
      setStatusBanner(
        'Connectez d’abord votre Gmail avec votre clé d’application Google ci-dessus.'
      );
      return;
    }
    setPushingGmailId(draft.id);
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const res = await pushDraftToUserGmailRequest(bearerToken, draft.id);
      applyPayload(res);
      if (inspectDraft?.id === draft.id) {
        setInspectDraft(res.draft);
      }
      setStatusBanner(
        `Brouillon créé directement dans votre Gmail (${res.gmailEmail} · dossier ${res.folderUsed}) avec votre CV adapté en pièce jointe !`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de déposer le brouillon dans Gmail.'
      );
    } finally {
      setPushingGmailId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
      {/* Header + Human-in-the-loop Guarantee */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[22px] shadow-[var(--shadow-soft)] p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
              <EvolysSquircleIcon variant="bookmark" tone="indigo" size="sm" />
              <span>Préparation Carrière EVOLYS</span>
              <span className="text-[var(--text-tertiary)]">·</span>
              <span>Passage programmé à {scheduleDisplay}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
              {isEn ? 'My Application Drafts' : 'Mes Brouillons de Candidatures'}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-2xl leading-relaxed">
              À votre horaire configuré ({scheduleDisplay}), l’IA sélectionne les 3 à 5 meilleures offres (score &ge; 70%) et prépare une copie dédiée de votre CV + lettre de motivation.{' '}
              <strong className="text-[var(--text-primary)]">
                Aucun envoi automatique sans votre validation.
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setGmailOpen((v) => !v)}
              className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer ${
                gmailConnected
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent-text)]'
                  : 'bg-[var(--bg-grouped)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
              }`}
            >
              <Mail className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              <span>{gmailConnected ? 'Gmail connecté' : 'Connecter Gmail'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPrefsOpen((v) => !v)}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-[0.98] transition-all cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              <span>Horaires ({scheduleDisplay})</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRunNow()}
              disabled={runningAgent}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer"
            >
              {runningAgent ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{runningAgent ? 'Analyse en cours...' : 'Générer mes brouillons'}</span>
            </button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 border-t border-[var(--border-hairline)]">
          <div className="rounded-[14px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-[var(--text-secondary)]">À valider</p>
            <p className="text-lg font-bold font-mono-tabular text-[var(--accent-text)]">
              {counts.pending}
            </p>
          </div>
          <div className="rounded-[14px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-[var(--text-secondary)]">Validés (prêts)</p>
            <p className="text-lg font-bold font-mono-tabular text-[var(--text-primary)]">
              {counts.approved}
            </p>
          </div>
          <div className="rounded-[14px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-[var(--text-secondary)]">Ville ciblée</p>
            <p className="text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate mt-0.5">
              {prefs.city || defaultCity || "Côte d'Ivoire"}
            </p>
          </div>
          <div className="rounded-[14px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-[var(--text-secondary)]">Horaire choisi</p>
            <p className="text-xs sm:text-sm font-bold font-mono-tabular text-[var(--text-primary)] mt-0.5">
              {prefs.enabled ? `${scheduleDisplay}` : 'Pause'}
              {lastRunDate ? ` · ${lastRunDate}` : ''}
            </p>
          </div>
        </div>

        {!hasOriginalCv && (
          <div className="rounded-[16px] bg-[var(--accent-soft)] border border-[var(--accent)]/25 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Importez ou créez d’abord votre CV original pour obtenir des scores &ge; 70% et des copies adaptées très précises.
            </p>
            <button
              type="button"
              onClick={onOpenImportCv}
              className="min-h-[36px] px-4 py-1.5 rounded-full bg-[var(--accent)] text-white text-xs font-semibold shrink-0 cursor-pointer active:scale-[0.98]"
            >
              Importer / Créer mon CV
            </button>
          </div>
        )}

        {/* Collapsible Preferences & Custom Schedule Form */}
        {prefsOpen && (
          <div className="rounded-[18px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                Horaires & critères de préparation automatique
              </p>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.enabled}
                onClick={() => setPrefs((p) => ({ ...p, enabled: !p.enabled }))}
                className="inline-flex items-center gap-2.5 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                <span>Automatisation active ({scheduleDisplay})</span>
                <span
                  className={`relative inline-flex h-[26px] w-[44px] shrink-0 rounded-full transition-colors ${
                    prefs.enabled ? 'bg-[#34C759]' : 'bg-[var(--border-strong)]'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-[22px] w-[22px] rounded-full bg-white shadow-sm transition-transform mt-[2px] ${
                      prefs.enabled ? 'translate-x-[20px]' : 'translate-x-[2px]'
                    }`}
                  />
                </span>
              </button>
            </div>

            {/* Custom Schedule Time & Frequency */}
            <div className="rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5">
                    Heure souhaitée de préparation
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="time"
                      value={prefs.scheduleTime || '06:00'}
                      onChange={(e) =>
                        setPrefs((p) => ({
                          ...p,
                          scheduleTime: e.target.value || '06:00',
                          timezone: browserTz,
                        }))
                      }
                      className="min-h-[38px] px-3 rounded-[10px] bg-[var(--bg-grouped)] border border-[var(--border-strong)] text-xs font-mono-tabular font-bold text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {['06:00', '08:00', '12:00', '18:00', '20:00'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() =>
                            setPrefs((p) => ({ ...p, scheduleTime: preset, timezone: browserTz }))
                          }
                          className={`min-h-[32px] px-2.5 py-1 rounded-full border text-[11px] font-semibold font-mono-tabular cursor-pointer transition-colors ${
                            (prefs.scheduleTime || '06:00') === preset
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                              : 'bg-[var(--bg-grouped)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {preset.replace(':', 'h')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5">
                    Fréquence & fuseau horaire ({prefs.timezone || browserTz})
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: 'daily' as const, label: 'Tous les jours (7j/7)' },
                      { id: 'weekdays' as const, label: 'Jours ouvrés (Lun–Ven)' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setPrefs((p) => ({ ...p, frequency: opt.id, timezone: browserTz }))
                        }
                        className={`min-h-[38px] px-3.5 py-1.5 rounded-full border text-xs font-semibold cursor-pointer transition-colors ${
                          (prefs.frequency || 'daily') === opt.id
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                            : 'bg-[var(--bg-grouped)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                  Poste recherché
                </label>
                <input
                  type="text"
                  value={prefs.targetRole}
                  onChange={(e) => setPrefs((p) => ({ ...p, targetRole: e.target.value }))}
                  placeholder="Ex: Développeur Web, Comptable..."
                  className="w-full min-h-[40px] px-3 rounded-[10px] bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none text-xs text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                  Ville / Pays
                </label>
                <input
                  type="text"
                  value={prefs.city}
                  onChange={(e) => setPrefs((p) => ({ ...p, city: e.target.value }))}
                  placeholder="Ex: Abidjan, Dakar, Bamako..."
                  className="w-full min-h-[40px] px-3 rounded-[10px] bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none text-xs text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                  Secteur d’activité
                </label>
                <input
                  type="text"
                  value={prefs.sector}
                  onChange={(e) => setPrefs((p) => ({ ...p, sector: e.target.value }))}
                  placeholder="Ex: Tech, Finance, ONG, Logistique"
                  className="w-full min-h-[40px] px-3 rounded-[10px] bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                Types de contrat recherchés
              </p>
              <div className="flex flex-wrap gap-2">
                {CONTRACT_CHOICES.map((ct) => {
                  const selected = prefs.contractTypes.includes(ct);
                  return (
                    <button
                      key={ct}
                      type="button"
                      onClick={() => toggleContract(ct)}
                      className={`min-h-[36px] px-3.5 py-1 rounded-full border text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                          : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {ct}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPrefsOpen(false)}
                className="min-h-[38px] px-4 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] cursor-pointer"
              >
                Fermer
              </button>
              <button
                type="button"
                onClick={() => void handleSavePrefs()}
                disabled={savingPrefs}
                className="min-h-[38px] px-4 py-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {savingPrefs ? 'Enregistrement...' : 'Enregistrer les critères'}
              </button>
            </div>
          </div>
        )}
      </div>

      {gmailOpen && (
        <GmailAppConnectCard
          bearerToken={bearerToken}
          onStatusChange={(conn) => {
            setGmailConnected(conn);
          }}
        />
      )}

      {errorMsg && (
        <div className="rounded-[16px] bg-[var(--status-err)]/10 border border-[var(--status-err)]/30 px-4 py-3 text-xs font-semibold text-[var(--status-err)]">
          {errorMsg}
        </div>
      )}

      {statusBanner && (
        <div className="rounded-[16px] bg-[var(--accent-soft)] border border-[var(--accent)]/30 px-4 py-3 text-xs font-semibold text-[var(--accent-text)]">
          {statusBanner}
        </div>
      )}

      {/* Segmented Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { id: 'pending', label: `À valider (${counts.pending})` },
            { id: 'approved', label: `Validés (${counts.approved})` },
            { id: 'rejected', label: `Rejetés (${counts.rejected})` },
            { id: 'all', label: `Tous (${counts.total})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id)}
            className={`min-h-[36px] px-4 py-1.5 rounded-full border text-xs font-semibold whitespace-nowrap cursor-pointer transition-all ${
              statusFilter === tab.id
                ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Draft Cards List */}
      {loading ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] p-8 flex items-center justify-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-text)]" />
          <span>Chargement de vos brouillons préparés...</span>
        </div>
      ) : filteredDrafts.length === 0 ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[22px] shadow-[var(--shadow-soft)] p-6 sm:p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] mx-auto flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            {statusFilter === 'pending'
              ? 'Aucun brouillon en attente de validation'
              : 'Aucun brouillon dans cette catégorie'}
          </h2>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            La préparation automatique s’exécute selon votre horaire ({scheduleDisplay}) sur les offres &ge; 70% de correspondance (3 à 5 max). Vous pouvez aussi lancer une préparation immédiate.
          </p>
          <button
            type="button"
            onClick={() => void handleRunNow()}
            disabled={runningAgent}
            className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-60 active:scale-[0.985]"
          >
            {runningAgent ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileCheck2 className="w-4 h-4" />}
            <span>Préparer mes brouillons maintenant</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredDrafts.map((draft) => {
            const safeUrl = sanitizeHttpUrl(draft.offerUrl);
            const busy = actionDraftId === draft.id;
            const statusText =
              draft.status === 'approved'
                ? 'Validé par vous'
                : draft.status === 'rejected'
                  ? 'Rejeté'
                  : 'En attente de validation';
            const statusTone =
              draft.status === 'approved'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : draft.status === 'rejected'
                  ? 'bg-[var(--status-err)]/10 text-[var(--status-err)]'
                  : 'bg-[#FF9500]/12 text-[#C87000] dark:text-[#FF9F0A]';

            return (
              <article
                key={draft.id}
                className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] shadow-[var(--shadow-soft)] p-4 sm:p-5 space-y-3.5"
              >
                {/* Top Row: Score + Transparency + Status */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[var(--accent-soft)] text-xs font-bold font-mono-tabular text-[var(--accent-text)]">
                      {draft.score}% compatible
                    </span>
                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold ${statusTone}`}>
                      {statusText}
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    {draft.aiTransparencyLabel || 'Brouillon généré par IA à 6h00 - à valider par vous'}
                  </span>
                </div>

                {/* Offer Title & Metadata */}
                <div className="space-y-1">
                  <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)] leading-snug">
                    {draft.offerTitle}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1 text-[var(--text-primary)] font-semibold">
                      <Briefcase className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      {draft.companyName}
                    </span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" />
                      {draft.offerLocation}
                    </span>
                    <span>·</span>
                    <span>{draft.contractType}</span>
                  </div>
                </div>

                {/* Protected Copy Identification */}
                <div className="rounded-[14px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start sm:items-center gap-2 text-xs">
                    <FileText className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5 sm:mt-0" />
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">
                        {draft.cvVersionTitle}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Copie ATS dédiée (votre CV original reste intact)
                        {draft.atsKeywordsAdded.length > 0
                          ? ` · Mots-clés : ${draft.atsKeywordsAdded.slice(0, 4).join(', ')}`
                          : ''}
                      </p>
                    </div>
                  </div>
                  {safeUrl && (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-text)] hover:underline shrink-0"
                    >
                      <span>Voir l’annonce</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>

                {/* Letter Preview Snippet */}
                <div className="rounded-[14px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] p-3 text-xs text-[var(--text-secondary)] leading-relaxed">
                  <p className="font-semibold text-[var(--text-primary)] mb-1">
                    Objet : {draft.coverLetterSubject}
                  </p>
                  <p className="line-clamp-3 whitespace-pre-line">{draft.coverLetter}</p>
                </div>

                {/* Primary Mobile-First Action Buttons */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openInspect(draft, false)}
                      className="min-h-[40px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-[0.985] transition-all cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      <span>Prévisualiser CV + Lettre</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openInspect(draft, true)}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-[0.985] transition-all cursor-pointer"
                    >
                      <PencilLine className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      <span>Modifier</span>
                    </button>
                    <button
                      type="button"
                      disabled={pushingGmailId === draft.id}
                      onClick={() => void handlePushToGmail(draft)}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-60 active:scale-[0.985] transition-all cursor-pointer"
                    >
                      {pushingGmailId === draft.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-text)]" />
                      ) : (
                        <Mail className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      )}
                      <span>
                        {draft.gmailDraftCreatedAt
                          ? 'Brouillon Gmail prêt'
                          : 'Mettre dans Gmail'}
                      </span>
                    </button>
                  </div>

                  {draft.status === 'pending' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReject(draft)}
                        className="min-h-[40px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--status-err)]/30 text-xs font-semibold text-[var(--status-err)] hover:bg-[var(--status-err)]/10 disabled:opacity-60 active:scale-[0.985] cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Rejeter</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleApprove(draft)}
                        className="min-h-[40px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-xs font-semibold text-white disabled:opacity-60 active:scale-[0.985] cursor-pointer"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>Valider en 1 clic</span>
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Full Preview / Edit Modal */}
      {inspectDraft && (
        <div
          onClick={() => setInspectDraft(null)}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl tg-glass-sheet border border-[var(--border-hairline)] rounded-t-[24px] sm:rounded-[24px] max-h-[92dvh] flex flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-[var(--border-hairline)] flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                  <span className="text-[var(--accent-text)] font-mono-tabular">
                    {inspectDraft.score}% compatible
                  </span>
                  <span className="text-[var(--text-tertiary)]">·</span>
                  <span className="text-[var(--text-secondary)]">
                    {inspectDraft.aiTransparencyLabel}
                  </span>
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
                  {inspectDraft.offerTitle} — {inspectDraft.companyName}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {inspectDraft.cvVersionTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectDraft(null)}
                className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-full bg-[var(--bg-grouped)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tabs + Edit Toggle */}
            <div className="px-4 sm:px-5 pt-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
              <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => setInspectTab('cv')}
                  className={`min-h-[34px] px-4 py-1 rounded-full text-xs font-semibold cursor-pointer transition-all ${
                    inspectTab === 'cv'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  CV adapté (copie)
                </button>
                <button
                  type="button"
                  onClick={() => setInspectTab('letter')}
                  className={`min-h-[34px] px-4 py-1 rounded-full text-xs font-semibold cursor-pointer transition-all ${
                    inspectTab === 'letter'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Lettre de motivation
                </button>
              </div>
              <button
                type="button"
                onClick={() => setEditMode((e) => !e)}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                <PencilLine className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>{editMode ? 'Mode lecture' : 'Modifier ce brouillon'}</span>
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs sm:text-sm">
              {inspectTab === 'cv' ? (
                editMode ? (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Titre professionnel adapté
                      </label>
                      <input
                        type="text"
                        value={editHeadline}
                        onChange={(e) => setEditHeadline(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-[12px] bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none text-xs text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Résumé professionnel ciblé
                      </label>
                      <textarea
                        rows={4}
                        value={editSummary}
                        onChange={(e) => setEditSummary(e.target.value)}
                        className="w-full p-3 rounded-[12px] bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none text-xs text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Compétences priorisées (séparées par des virgules)
                      </label>
                      <input
                        type="text"
                        value={editSkillsCsv}
                        onChange={(e) => setEditSkillsCsv(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-[12px] bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none text-xs text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="rounded-[16px] bg-[var(--bg-grouped)] p-4 space-y-1">
                      <p className="text-base font-bold text-[var(--text-primary)]">
                        {inspectDraft.adaptedCv.fullName}
                      </p>
                      <p className="text-xs font-semibold text-[var(--accent-text)]">
                        {inspectDraft.adaptedCv.headline}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {[
                          inspectDraft.adaptedCv.email,
                          inspectDraft.adaptedCv.phone,
                          inspectDraft.adaptedCv.location,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>

                    {inspectDraft.adaptedCv.summary && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Profil ciblé
                        </p>
                        <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed">
                          {inspectDraft.adaptedCv.summary}
                        </p>
                      </div>
                    )}

                    {(inspectDraft.adaptedCv.skills || []).length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Compétences priorisées ATS
                        </p>
                        <p className="text-xs font-medium text-[var(--text-primary)] leading-relaxed">
                          {inspectDraft.adaptedCv.skills.join(' · ')}
                        </p>
                      </div>
                    )}

                    {(inspectDraft.adaptedCv.experiences || []).length > 0 && (
                      <div className="space-y-2.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Expériences professionnelles
                        </p>
                        {inspectDraft.adaptedCv.experiences.map((exp, idx) => (
                          <div
                            key={`${exp.role}-${idx}`}
                            className="rounded-[14px] border border-[var(--border-hairline)] p-3 space-y-1"
                          >
                            <p className="text-xs font-bold text-[var(--text-primary)]">
                              {exp.role} {exp.company ? `— ${exp.company}` : ''}
                            </p>
                            {exp.period && (
                              <p className="text-[11px] text-[var(--text-secondary)]">{exp.period}</p>
                            )}
                            {Array.isArray(exp.bullets) && exp.bullets.length > 0 && (
                              <ul className="list-disc pl-4 space-y-0.5 text-xs text-[var(--text-secondary)]">
                                {exp.bullets.map((b, bIdx) => (
                                  <li key={bIdx}>{b}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              ) : editMode ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      Objet du message / lettre
                    </label>
                    <input
                      type="text"
                      value={editSubject}
                      onChange={(e) => setEditSubject(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-[12px] bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      Corps de la lettre de motivation
                    </label>
                    <textarea
                      rows={10}
                      value={editLetter}
                      onChange={(e) => setEditLetter(e.target.value)}
                      className="w-full p-3 rounded-[12px] bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none text-xs text-[var(--text-primary)] leading-relaxed"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-[14px] bg-[var(--bg-grouped)] p-3 text-xs font-semibold text-[var(--text-primary)]">
                    Objet : {inspectDraft.coverLetterSubject}
                  </div>
                  <div className="rounded-[14px] border border-[var(--border-hairline)] p-4 text-xs sm:text-sm text-[var(--text-primary)] whitespace-pre-line leading-relaxed">
                    {inspectDraft.coverLetter}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 sm:p-5 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-[var(--bg-grouped)]">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                <span>Votre CV original ne sera jamais modifié.</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {editMode && (
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={() => void handleSaveDraftEdits()}
                    className="min-h-[40px] px-4 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--accent)] text-xs font-semibold text-[var(--accent-text)] cursor-pointer disabled:opacity-60"
                  >
                    {savingEdit ? 'Enregistrement...' : 'Enregistrer modifications'}
                  </button>
                )}
                {inspectDraft.status === 'pending' && (
                  <>
                    <button
                      type="button"
                      disabled={actionDraftId === inspectDraft.id}
                      onClick={() => void handleReject(inspectDraft)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-full border border-[var(--status-err)]/30 bg-[var(--bg-surface)] text-xs font-semibold text-[var(--status-err)] cursor-pointer"
                    >
                      Rejeter
                    </button>
                    <button
                      type="button"
                      disabled={actionDraftId === inspectDraft.id}
                      onClick={() => void handleApprove(inspectDraft)}
                      className="min-h-[40px] px-4 py-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
                    >
                      Valider en 1 clic
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
