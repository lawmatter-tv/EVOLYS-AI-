import React, { useCallback, useEffect, useState } from 'react';
import {
  Briefcase,
  Copy,
  Edit3,
  Inbox,
  Loader2,
  PauseCircle,
  PlayCircle,
  Plus,
  XCircle,
} from 'lucide-react';
import type {
  AppLanguage,
  JobPostingRecord,
  JobPostingStatus,
  OrgPermission,
} from '../../types';
import {
  createOrgJobRequest,
  duplicateOrgJobRequest,
  fetchBasicJobApplicationsRequest,
  fetchOrgJobsRequest,
  setOrgJobStatusRequest,
  updateOrgJobRequest,
  type BasicReceivedApplication,
  type OrgJobPostingView,
  type UpsertJobInput,
} from '../../utils/jobsApi';

interface JobPostingsManagerProps {
  orgId: string;
  defaultCountry: string;
  defaultSector: string;
  permissions: Set<OrgPermission>;
  language: AppLanguage;
  bearerToken?: string | null;
}

const STATUS_LABELS: Record<JobPostingStatus, { fr: string; en: string; cls: string }> = {
  draft: { fr: 'Brouillon', en: 'Draft', cls: 'text-[var(--text-secondary)]' },
  published: { fr: 'Publiée', en: 'Published', cls: 'text-emerald-700 dark:text-emerald-300' },
  suspended: { fr: 'Suspendue', en: 'Suspended', cls: 'text-amber-700 dark:text-amber-300' },
  closed: { fr: 'Fermée', en: 'Closed', cls: 'text-rose-700 dark:text-rose-300' },
};

const TYPE_LABELS: Record<JobPostingRecord['opportunityType'], { fr: string; en: string }> = {
  job: { fr: 'Emploi', en: 'Job' },
  internship: { fr: 'Stage', en: 'Internship' },
  scholarship: { fr: 'Bourse', en: 'Scholarship' },
  training: { fr: 'Formation', en: 'Training' },
  program: { fr: 'Programme', en: 'Program' },
  contest: { fr: 'Concours', en: 'Contest' },
};

export const JobPostingsManager: React.FC<JobPostingsManagerProps> = ({
  orgId,
  defaultCountry,
  defaultSector,
  permissions,
  language,
  bearerToken,
}) => {
  const isEn = language === 'en';
  const [jobs, setJobs] = useState<OrgJobPostingView[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<JobPostingStatus | 'all'>('all');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [title, setTitle] = useState('');
  const [opportunityType, setOpportunityType] = useState<JobPostingRecord['opportunityType']>('job');
  const [sector, setSector] = useState(defaultSector || '');
  const [location, setLocation] = useState('');
  const [country, setCountry] = useState(defaultCountry || '');
  const [remoteMode, setRemoteMode] = useState<JobPostingRecord['remoteMode']>('onsite');
  const [contractType, setContractType] = useState('');
  const [experienceLevel, setExperienceLevel] = useState('');
  const [requiredSkillsRaw, setRequiredSkillsRaw] = useState('');
  const [languagesRaw, setLanguagesRaw] = useState('');
  const [deadlineAt, setDeadlineAt] = useState('');
  const [description, setDescription] = useState('');
  const [publishNow, setPublishNow] = useState(true);

  // Free basic received applications viewer
  const [selectedJobForApps, setSelectedJobForApps] = useState<OrgJobPostingView | null>(null);
  const [receivedApps, setReceivedApps] = useState<BasicReceivedApplication[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchOrgJobsRequest(orgId, statusFilter, bearerToken);
      setJobs(res.jobs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des offres.');
    } finally {
      setLoading(false);
    }
  }, [orgId, statusFilter, bearerToken]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const resetForm = () => {
    setEditingJobId(null);
    setTitle('');
    setOpportunityType('job');
    setSector(defaultSector || '');
    setLocation('');
    setCountry(defaultCountry || '');
    setRemoteMode('onsite');
    setContractType('');
    setExperienceLevel('');
    setRequiredSkillsRaw('');
    setLanguagesRaw('');
    setDeadlineAt('');
    setDescription('');
    setPublishNow(true);
  };

  const openCreateForm = () => {
    resetForm();
    setFormOpen(true);
    setError(null);
    setNotice(null);
  };

  const openEditForm = (job: OrgJobPostingView) => {
    setEditingJobId(job.id);
    setTitle(job.title);
    setOpportunityType(job.opportunityType);
    setSector(job.sector);
    setLocation(job.location);
    setCountry(job.country);
    setRemoteMode(job.remoteMode);
    setContractType(job.contractType || '');
    setExperienceLevel(job.experienceLevel || '');
    setRequiredSkillsRaw((job.requiredSkills || []).join(', '));
    setLanguagesRaw((job.languages || []).join(', '));
    setDeadlineAt(job.deadlineAt ? job.deadlineAt.slice(0, 10) : '');
    setDescription(job.description);
    setPublishNow(job.status === 'published');
    setFormOpen(true);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    const payload: UpsertJobInput = {
      title: title.trim(),
      opportunityType,
      sector: sector.trim(),
      description: description.trim(),
      location: location.trim(),
      country: country.trim(),
      remoteMode,
      contractType: contractType.trim() || undefined,
      experienceLevel: experienceLevel.trim() || undefined,
      requiredSkills: requiredSkillsRaw
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      languages: languagesRaw
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      deadlineAt: deadlineAt || undefined,
      status: publishNow ? 'published' : 'draft',
    };

    try {
      if (editingJobId) {
        await updateOrgJobRequest(orgId, editingJobId, payload, bearerToken);
        setNotice(isEn ? 'Posting updated.' : 'Offre mise à jour.');
      } else {
        await createOrgJobRequest(orgId, payload, bearerToken);
        setNotice(
          publishNow
            ? isEn
              ? 'Offer published for free and visible to candidates.'
              : 'Offre publiée gratuitement et visible par les candidats.'
            : isEn
              ? 'Draft saved.'
              : 'Brouillon enregistré.'
        );
      }
      setFormOpen(false);
      resetForm();
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (jobId: string, nextStatus: JobPostingStatus) => {
    setBusyJobId(jobId);
    setError(null);
    try {
      await setOrgJobStatusRequest(orgId, jobId, nextStatus, bearerToken);
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action impossible.');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleDuplicate = async (jobId: string) => {
    setBusyJobId(jobId);
    setError(null);
    try {
      await duplicateOrgJobRequest(orgId, jobId, bearerToken);
      setNotice(isEn ? 'Offer duplicated as a draft.' : 'Offre dupliquée en brouillon.');
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Duplication impossible.');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleOpenApplications = async (job: OrgJobPostingView) => {
    setSelectedJobForApps(job);
    setLoadingApps(true);
    setError(null);
    try {
      const res = await fetchBasicJobApplicationsRequest(orgId, job.id, bearerToken);
      setReceivedApps(res.applications);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les candidatures.');
    } finally {
      setLoadingApps(false);
    }
  };

  const inputClass =
    'w-full min-h-[40px] px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-blue-500/40';
  const labelClass = 'block text-xs font-medium text-[var(--text-secondary)] mb-1';

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-elevated)] rounded-lg">
          {(
            [
              { id: 'all', label: isEn ? 'All' : 'Toutes' },
              { id: 'published', label: isEn ? 'Published' : 'Publiées' },
              { id: 'draft', label: isEn ? 'Drafts' : 'Brouillons' },
              { id: 'suspended', label: isEn ? 'Suspended' : 'Suspendues' },
              { id: 'closed', label: isEn ? 'Closed' : 'Fermées' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === f.id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {permissions.has('jobs:create') && (
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {isEn ? 'Publish a free offer' : 'Publier une offre gratuite'}
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {/* Create / Edit form */}
      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              {editingJobId
                ? isEn ? 'Edit job posting' : 'Modifier l’offre'
                : isEn ? 'New free opportunity' : 'Nouvelle offre gratuite'}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {isEn ? 'Close' : 'Fermer'}
            </button>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>{isEn ? 'Title *' : 'Intitulé du poste *'}</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={inputClass}
                placeholder={isEn ? 'e.g. Senior Accountant' : 'ex. Comptable confirmé'}
              />
            </div>
            <div>
              <label className={labelClass}>{isEn ? 'Opportunity type' : 'Type d’opportunité'}</label>
              <select
                value={opportunityType}
                onChange={(e) =>
                  setOpportunityType(e.target.value as JobPostingRecord['opportunityType'])
                }
                className={inputClass}
              >
                {Object.entries(TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {isEn ? v.en : v.fr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>{isEn ? 'Sector *' : 'Secteur *'}</label>
              <input
                required
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>{isEn ? 'Work mode' : 'Mode de travail'}</label>
              <select
                value={remoteMode}
                onChange={(e) => setRemoteMode(e.target.value as JobPostingRecord['remoteMode'])}
                className={inputClass}
              >
                <option value="onsite">{isEn ? 'On-site' : 'Présentiel'}</option>
                <option value="hybrid">{isEn ? 'Hybrid' : 'Hybride'}</option>
                <option value="remote">{isEn ? 'Remote' : 'Télétravail'}</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>{isEn ? 'City / Location *' : 'Ville / Localisation *'}</label>
              <input
                required
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>{isEn ? 'Country *' : 'Pays *'}</label>
              <input
                required
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>{isEn ? 'Contract type' : 'Type de contrat'}</label>
              <input
                value={contractType}
                onChange={(e) => setContractType(e.target.value)}
                className={inputClass}
                placeholder="CDI, CDD, Stage..."
              />
            </div>
            <div>
              <label className={labelClass}>{isEn ? 'Application deadline' : 'Date limite'}</label>
              <input
                type="date"
                value={deadlineAt}
                onChange={(e) => setDeadlineAt(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>
                {isEn ? 'Required skills (comma-separated)' : 'Compétences clés (séparées par des virgules)'}
              </label>
              <input
                value={requiredSkillsRaw}
                onChange={(e) => setRequiredSkillsRaw(e.target.value)}
                className={inputClass}
                placeholder="Excel, SQL, Gestion de projet"
              />
            </div>
            <div>
              <label className={labelClass}>{isEn ? 'Languages' : 'Langues demandées'}</label>
              <input
                value={languagesRaw}
                onChange={(e) => setLanguagesRaw(e.target.value)}
                className={inputClass}
                placeholder="Français, Anglais"
              />
            </div>
          </div>
          <div>
            <label className={labelClass}>{isEn ? 'Description *' : 'Description complète *'}</label>
            <textarea
              required
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={inputClass}
              placeholder={
                isEn
                  ? 'Responsibilities, required profile, and how candidates will work.'
                  : 'Missions principales, profil recherché, contexte d’équipe...'
              }
            />
          </div>
          {!editingJobId && (
            <label className="inline-flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={publishNow}
                onChange={(e) => setPublishNow(e.target.checked)}
              />
              {isEn
                ? 'Publish immediately (visible in candidate search)'
                : 'Publier immédiatement (visible dans la recherche candidat)'}
            </label>
          )}
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
            >
              {isEn ? 'Cancel' : 'Annuler'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {editingJobId
                ? isEn ? 'Save changes' : 'Enregistrer'
                : publishNow
                  ? isEn ? 'Publish for free' : 'Publier gratuitement'
                  : isEn ? 'Save draft' : 'Enregistrer le brouillon'}
            </button>
          </div>
        </form>
      )}

      {/* Jobs list */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-10 rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
            <div className="h-10 rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
          </div>
        ) : jobs.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <Briefcase className="w-6 h-6 text-[var(--text-tertiary)] mx-auto" />
            <p className="text-sm text-[var(--text-secondary)]">
              {isEn
                ? 'No job postings yet. Publishing offers on EVOLYS is permanently free.'
                : 'Aucune offre publiée pour le moment. La publication d’offres sur EVOLYS est gratuite.'}
            </p>
            {permissions.has('jobs:create') && (
              <button
                type="button"
                onClick={openCreateForm}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              >
                {isEn ? 'Create your first offer' : 'Créer ma première offre'}
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {jobs.map((job) => {
              const st = STATUS_LABELS[job.status];
              const isBusy = busyJobId === job.id;
              return (
                <div
                  key={job.id}
                  className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-[var(--bg-elevated)]/40 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <span>{isEn ? TYPE_LABELS[job.opportunityType].en : TYPE_LABELS[job.opportunityType].fr}</span>
                      <span aria-hidden="true">·</span>
                      <span>{job.location}, {job.country}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-medium ${st.cls}`}>{isEn ? st.en : st.fr}</span>
                      {job.expired && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-rose-600 dark:text-rose-400 font-medium">
                            {isEn ? 'Expired' : 'Expirée'}
                          </span>
                        </>
                      )}
                    </div>
                    <h4 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {job.title}
                    </h4>
                    <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                      {job.applicationsCount || 0}{' '}
                      {isEn
                        ? (job.applicationsCount || 0) === 1 ? 'application' : 'applications'
                        : (job.applicationsCount || 0) > 1 ? 'candidatures reçues' : 'candidature reçue'}
                      {job.deadlineAt
                        ? ` · ${isEn ? 'Deadline' : 'Limite'} ${job.deadlineAt.slice(0, 10)}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {permissions.has('applications:read_basic') && (
                      <button
                        type="button"
                        onClick={() => void handleOpenApplications(job)}
                        className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                      >
                        <Inbox className="w-3.5 h-3.5" />
                        {isEn ? 'Applications' : 'Candidatures'}
                      </button>
                    )}
                    {permissions.has('jobs:update') && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEditForm(job)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        aria-label={isEn ? 'Edit' : 'Modifier'}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {permissions.has('jobs:duplicate') && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDuplicate(job.id)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        aria-label={isEn ? 'Duplicate' : 'Dupliquer'}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {permissions.has('jobs:manage_status') && job.status !== 'published' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStatusChange(job.id, 'published')}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                        aria-label={isEn ? 'Publish' : 'Publier'}
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {permissions.has('jobs:manage_status') && job.status === 'published' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStatusChange(job.id, 'suspended')}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                        aria-label={isEn ? 'Suspend' : 'Suspendre'}
                      >
                        <PauseCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {permissions.has('jobs:manage_status') && job.status !== 'closed' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStatusChange(job.id, 'closed')}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                        aria-label={isEn ? 'Close offer' : 'Fermer l’offre'}
                      >
                        <XCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Free basic applications viewer */}
      {selectedJobForApps && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-[var(--text-secondary)]">
                {isEn ? 'Received applications (free basic view)' : 'Candidatures reçues (accès standard gratuit)'}
              </p>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                {selectedJobForApps.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setSelectedJobForApps(null)}
              className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isEn ? 'Close' : 'Fermer'}
            </button>
          </div>
          {loadingApps ? (
            <div className="p-6 text-sm text-[var(--text-secondary)] flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              {isEn ? 'Loading applications...' : 'Chargement des candidatures...'}
            </div>
          ) : receivedApps.length === 0 ? (
            <p className="p-6 text-sm text-[var(--text-secondary)]">
              {isEn
                ? 'No applications received for this posting yet.'
                : 'Aucune candidature reçue pour cette offre pour le moment.'}
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {receivedApps.map((app) => (
                <div key={app.id} className="px-6 py-4 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {app.candidateName}
                    </p>
                    <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                      {new Date(app.createdAt).toLocaleDateString(isEn ? 'en-US' : 'fr-FR')}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {app.candidateEmail}
                    {app.candidatePhone ? ` · ${app.candidatePhone}` : ''}
                  </p>
                  {app.coverLetterText && (
                    <p className="text-xs text-[var(--text-primary)] leading-relaxed whitespace-pre-line pt-1">
                      {app.coverLetterText}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
