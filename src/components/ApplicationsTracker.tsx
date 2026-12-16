import React, { useState } from 'react';
import { Briefcase, CalendarPlus, CheckCircle2, Clock, ExternalLink, Plus, Search, Trash2 } from 'lucide-react';
import { ApplicationStatus, AppLanguage, CandidateApplication } from '../types';
import { sanitizeHttpUrl } from '../utils/api';
import { downloadInterviewIcs } from '../utils/notifications';
import { EvolysSquircleIcon } from './EvolysSquircleIcon';

interface ApplicationsTrackerProps {
  applications: CandidateApplication[];
  onAddApplication: (app: Omit<CandidateApplication, 'id'>) => void;
  onUpdateStatus: (id: string, status: ApplicationStatus) => void;
  onDeleteApplication: (id: string) => void;
  defaultCandidateName?: string;
  defaultJobTitle?: string;
  defaultAtsScore?: number;
  language: AppLanguage;
}

export const ApplicationsTracker: React.FC<ApplicationsTrackerProps> = ({
  applications,
  onAddApplication,
  onUpdateStatus,
  onDeleteApplication,
  defaultCandidateName = '',
  defaultJobTitle = '',
  defaultAtsScore = 0,
  language,
}) => {
  const isEn = language === 'en';
  const [filterStatus, setFilterStatus] = useState<'all' | 'postulees' | 'retenues' | ApplicationStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  const [candidateName, setCandidateName] = useState(defaultCandidateName);
  const [company, setCompany] = useState('');
  const [jobTitle, setJobTitle] = useState(defaultJobTitle);
  const [notes, setNotes] = useState('');

  const statusLabels: Record<ApplicationStatus, string> = isEn
    ? {
        a_envoyer: 'To Send',
        envoye: 'Applied / Sent',
        retenu: 'Shortlisted',
        entretien: 'Interview',
        offre: 'Offer',
        refus: 'Declined',
      }
    : {
        a_envoyer: 'À envoyer',
        envoye: 'Postulé / Envoyé',
        retenu: 'Retenu(e)',
        entretien: 'Entretien',
        offre: 'Offre reçue',
        refus: 'Refus',
      };

  const isAppliedOffer = (app: CandidateApplication) => app.status !== 'a_envoyer';
  const isRetainedOffer = (app: CandidateApplication) =>
    app.status === 'retenu' ||
    app.status === 'entretien' ||
    app.status === 'offre' ||
    app.recruiterFeedback?.decision === 'yes' ||
    app.relayStatus === 'interview_invited';

  const appliedCount = applications.filter(isAppliedOffer).length;
  const retainedCount = applications.filter(isRetainedOffer).length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!company.trim() || !jobTitle.trim()) return;
    onAddApplication({
      candidateName: candidateName.trim() || (isEn ? 'Candidate' : 'Candidat'),
      company: company.trim(),
      jobTitle: jobTitle.trim(),
      status: 'a_envoyer',
      appliedDate: new Date().toISOString().slice(0, 10),
      atsScoreSnapshot: defaultAtsScore,
      notes: notes.trim(),
    });
    setCompany('');
    setNotes('');
    setShowAddForm(false);
  };

  const filtered = applications.filter((item) => {
    const matchesStatus =
      filterStatus === 'all'
        ? true
        : filterStatus === 'postulees'
          ? isAppliedOffer(item)
          : filterStatus === 'retenues'
            ? isRetainedOffer(item)
            : item.status === filterStatus;
    const q = searchQuery.toLowerCase().trim();
    const matchesQuery =
      !q ||
      item.company.toLowerCase().includes(q) ||
      item.jobTitle.toLowerCase().includes(q) ||
      item.candidateName.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-5">
      {/* Header */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] shadow-[var(--shadow-soft)] p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <EvolysSquircleIcon variant="briefcase" tone="blue" size="md" className="mt-0.5" />
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
              {isEn ? 'Applications Tracker' : 'Suivi des candidatures'}
            </h1>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              {isEn
                ? 'Follow every sent CV, cover letter, and interview outcome in one place.'
                : 'Suivez chaque candidature avec le CV et la lettre envoyés.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowAddForm(!showAddForm)}
          className="min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {isEn ? 'Add Application' : 'Ajouter une candidature'}
        </button>
      </div>

      {/* Summary KPI Cards: Applied vs Retained Offers */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => setFilterStatus('postulees')}
          className={`text-left p-4 rounded-[18px] border transition-all cursor-pointer active:scale-[0.99] ${
            filterStatus === 'postulees'
              ? 'bg-[var(--accent-soft)] border-[var(--accent)] ring-1 ring-[var(--accent)]'
              : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] shadow-[var(--shadow-soft)] hover:border-[var(--border-strong)]'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {isEn ? 'Applied Offers' : 'Offres postulées'}
          </p>
          <p className="text-2xl font-bold font-mono-tabular text-[var(--accent-text)] mt-1">
            {appliedCount}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            {isEn ? 'Applications submitted via link or pack' : 'Candidatures envoyées via annonce ou dossier'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilterStatus('retenues')}
          className={`text-left p-4 rounded-[18px] border transition-all cursor-pointer active:scale-[0.99] ${
            filterStatus === 'retenues'
              ? 'bg-[#34C759]/12 border-[#34C759] ring-1 ring-[#34C759]'
              : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] shadow-[var(--shadow-soft)] hover:border-[var(--border-strong)]'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {isEn ? 'Shortlisted / Retained' : 'Offres retenues'}
          </p>
          <p className="text-2xl font-bold font-mono-tabular text-[#28A745] dark:text-[#30D158] mt-1">
            {retainedCount}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            {isEn ? 'Shortlisted, interviews & job offers' : 'Candidatures retenues, entretiens ou offres'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilterStatus('all')}
          className={`text-left p-4 rounded-[18px] border transition-all cursor-pointer active:scale-[0.99] ${
            filterStatus === 'all'
              ? 'bg-[var(--bg-elevated)] border-[var(--accent)] ring-1 ring-[var(--accent)]'
              : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] shadow-[var(--shadow-soft)] hover:border-[var(--border-strong)]'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {isEn ? 'All Tracked' : 'Toutes les offres'}
          </p>
          <p className="text-2xl font-bold font-mono-tabular text-[var(--text-primary)] mt-1">
            {applications.length}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            {isEn ? 'Total records in your workspace' : 'Total des candidatures suivies'}
          </p>
        </button>
      </div>

      {showAddForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[20px] shadow-[var(--shadow-soft)] p-5 sm:p-6 space-y-4"
        >
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            {isEn ? 'Log Application' : 'Nouvelle candidature'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={candidateName}
              onChange={(e) => setCandidateName(e.target.value)}
              placeholder={isEn ? 'Candidate name' : 'Nom du candidat'}
              className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
            />
            <input
              type="text"
              required
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder={isEn ? 'Company *' : 'Entreprise *'}
              className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
            />
            <input
              type="text"
              required
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder={isEn ? 'Job title *' : 'Poste visé *'}
              className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
            />
          </div>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              isEn
                ? 'Notes (contact, link, CV version...)'
                : 'Notes (contact, lien, version du CV...)'
            }
            className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
          />
          <div className="flex items-center gap-2.5">
            <button
              type="submit"
              className="min-h-[40px] px-5 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-full transition-all cursor-pointer"
            >
              {isEn ? 'Save Application' : 'Enregistrer'}
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] active:scale-[0.985] rounded-full transition-all cursor-pointer"
            >
              {isEn ? 'Cancel' : 'Annuler'}
            </button>
          </div>
        </form>
      )}

      {/* Filters & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[16px] w-fit">
          {(
            [
              'all',
              'postulees',
              'retenues',
              'a_envoyer',
              'envoye',
              'retenu',
              'entretien',
              'offre',
              'refus',
            ] as const
          ).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`min-h-[34px] px-3 py-1 text-xs rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                filterStatus === st
                  ? 'bg-[var(--accent)] text-white font-semibold'
                  : 'font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {st === 'all'
                ? isEn
                  ? 'All'
                  : 'Toutes'
                : st === 'postulees'
                  ? isEn
                    ? `Applied (${appliedCount})`
                    : `Postulées (${appliedCount})`
                  : st === 'retenues'
                    ? isEn
                      ? `Shortlisted (${retainedCount})`
                      : `Retenues (${retainedCount})`
                    : statusLabels[st]}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isEn ? 'Search company or candidate...' : 'Rechercher entreprise, poste...'}
            className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] focus:border-[var(--accent)] outline-none rounded-full"
          />
        </div>
      </div>

      {/* Table / Empty State */}
      <div className="tg-group shadow-[var(--shadow-soft)]">
        {filtered.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] mx-auto flex items-center justify-center">
              <Briefcase className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {isEn ? 'No applications tracked yet' : 'Aucune candidature enregistrée'}
            </p>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
              {isEn
                ? 'Log your first application or save directly from the Cover Letter generator.'
                : 'Ajoutez votre première candidature ici ou enregistrez directement depuis la lettre de motivation.'}
            </p>
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-full transition-all cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {isEn ? 'Add Application' : 'Ajouter une candidature'}
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Cards View */}
            <div className="md:hidden divide-y divide-[var(--border-hairline)]">
              {filtered.map((app) => (
                <div key={app.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                        {app.jobTitle}
                      </p>
                      <p className="text-xs font-semibold text-[var(--accent-text)] truncate">
                        {app.company}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                        {app.candidateName} · <span className="font-mono-tabular">{app.appliedDate}</span>
                        {app.atsScoreSnapshot > 0 ? ` · ATS ${app.atsScoreSnapshot}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteApplication(app.id)}
                      aria-label="Supprimer"
                      className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--status-err)] hover:bg-[var(--bg-grouped)] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {(app.relayStatus || app.status === 'envoye' || isRetainedOffer(app)) && (() => {
                    const retained = isRetainedOffer(app);
                    const isSent =
                      app.relayStatus === 'sent_to_company' ||
                      (app.relayStatus === 'queued_10m' && app.status === 'envoye') ||
                      app.status === 'envoye';
                    return (
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {retained ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg font-semibold bg-[#34C759]/15 text-[#28A745] dark:text-[#30D158]">
                            <CheckCircle2 className="w-3 h-3" />
                            {isEn ? 'Retained / Shortlisted' : 'Candidature retenue'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg font-semibold bg-[var(--accent-soft)] text-[var(--accent-text)]">
                            <Clock className="w-3 h-3" />
                            {app.relayStatus === 'declined'
                              ? isEn
                                ? 'Company Response'
                                : 'Réponse reçue'
                              : isSent
                                ? isEn
                                  ? 'Applied'
                                  : 'Offre postulée'
                                : isEn
                                  ? 'Draft Saved'
                                  : 'Brouillon'}
                          </span>
                        )}
                        {sanitizeHttpUrl(app.jobUrl) && (
                          <a
                            href={sanitizeHttpUrl(app.jobUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg font-semibold bg-[var(--bg-grouped)] text-[var(--accent-text)] border border-[var(--border-hairline)] hover:underline"
                          >
                            {isEn ? 'Offer link' : 'Lien de l’offre'}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {app.recruiterFeedback?.decision === 'yes' && (
                          <button
                            type="button"
                            onClick={() =>
                              downloadInterviewIcs({
                                company: app.company,
                                jobTitle: app.jobTitle,
                                interviewDate: app.recruiterFeedback?.interviewDate,
                                interviewTime: app.recruiterFeedback?.interviewTime,
                                interviewMode: app.recruiterFeedback?.interviewMode,
                                interviewLocation: app.recruiterFeedback?.interviewLocation,
                                interviewLink: app.recruiterFeedback?.interviewLink,
                                notes: app.aiCandidateMessage || app.notes,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg font-semibold text-white bg-[var(--accent)] cursor-pointer"
                          >
                            <CalendarPlus className="w-3 h-3" />
                            .ics
                          </button>
                        )}
                      </div>
                    );
                  })()}
                  {(app.dispatchNote || app.notes) && !app.aiCandidateMessage && (
                    <p className="text-xs text-[var(--text-secondary)]">
                      {app.dispatchNote || app.notes}
                    </p>
                  )}
                  {app.aiCandidateMessage && (
                    <div className="p-3 rounded-[14px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] whitespace-pre-line">
                      {app.aiCandidateMessage}
                    </div>
                  )}
                  {sanitizeHttpUrl(app.recruiterFeedback?.interviewLink) && (
                    <a
                      href={sanitizeHttpUrl(app.recruiterFeedback?.interviewLink)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-text)] hover:underline"
                    >
                      {isEn ? 'Open interview link' : 'Lien entretien / localisation'}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {app.status === 'envoye' && (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(app.id, 'retenu')}
                        className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold rounded-full bg-[#34C759]/15 text-[#28A745] dark:text-[#30D158] cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {isEn ? 'Mark Shortlisted' : 'Marquer retenu'}
                      </button>
                    )}
                    <div className="flex items-center gap-2 ml-auto">
                      <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                        {isEn ? 'Status' : 'Statut'}
                      </span>
                      <select
                        value={app.status}
                        onChange={(e) =>
                          onUpdateStatus(app.id, e.target.value as ApplicationStatus)
                        }
                        className="min-h-[36px] px-3 py-1 text-xs font-semibold bg-[var(--bg-grouped)] border border-[var(--border-hairline)] focus:border-[var(--accent)] outline-none rounded-[10px]"
                      >
                        {Object.entries(statusLabels).map(([val, label]) => (
                          <option key={val} value={val}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-xs font-semibold text-[var(--text-secondary)]">
                    <th className="py-3 px-4">{isEn ? 'Candidate' : 'Candidat'}</th>
                    <th className="py-3 px-4">{isEn ? 'Company' : 'Entreprise'}</th>
                    <th className="py-3 px-4">{isEn ? 'Position' : 'Poste'}</th>
                    <th className="py-3 px-4">{isEn ? 'Date' : 'Date'}</th>
                    <th className="py-3 px-4 text-right">ATS</th>
                    <th className="py-3 px-4">{isEn ? 'Status' : 'Statut'}</th>
                    <th className="py-3 px-4 text-right">{isEn ? 'Action' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)] text-xs">
                  {filtered.map((app) => (
                    <tr key={app.id} className="hover:bg-[var(--bg-grouped)] transition-colors">
                      <td className="py-3.5 px-4 font-medium text-[var(--text-primary)]">
                        {app.candidateName}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-[var(--text-primary)]">
                        {app.company}
                      </td>
                      <td className="py-3.5 px-4 text-[var(--text-secondary)] max-w-sm">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {sanitizeHttpUrl(app.jobUrl) ? (
                            <a
                              href={sanitizeHttpUrl(app.jobUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[var(--text-primary)] font-semibold hover:text-[var(--accent-text)] hover:underline"
                            >
                              <span>{app.jobTitle}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          ) : (
                            <p className="text-[var(--text-primary)] font-semibold">{app.jobTitle}</p>
                          )}
                          {isRetainedOffer(app) ? (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#34C759]/15 text-[#28A745] dark:text-[#30D158]">
                              {isEn ? 'Shortlisted' : 'Retenu(e)'}
                            </span>
                          ) : (app.relayStatus || app.status === 'envoye') && (() => {
                            const isSent =
                              app.relayStatus === 'sent_to_company' ||
                              (app.relayStatus === 'queued_10m' && app.status === 'envoye') ||
                              app.status === 'envoye';
                            return (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent-text)]">
                                {app.relayStatus === 'declined'
                                  ? 'Réponse'
                                  : isSent
                                    ? isEn
                                      ? 'Applied'
                                      : 'Postulée'
                                    : isEn
                                      ? 'Draft'
                                      : 'Brouillon'}
                              </span>
                            );
                          })()}
                        </div>
                        {app.aiCandidateMessage ? (
                          <p className="text-xs text-[var(--text-primary)] mt-1 whitespace-pre-line line-clamp-3">
                            {app.aiCandidateMessage}
                          </p>
                        ) : app.dispatchNote || app.notes ? (
                          <p className="text-xs text-[var(--text-secondary)] truncate max-w-xs">
                            {app.dispatchNote || app.notes}
                          </p>
                        ) : null}
                        {app.recruiterFeedback?.decision === 'yes' && (
                          <div className="flex flex-wrap items-center gap-2 mt-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                downloadInterviewIcs({
                                  company: app.company,
                                  jobTitle: app.jobTitle,
                                  interviewDate: app.recruiterFeedback?.interviewDate,
                                  interviewTime: app.recruiterFeedback?.interviewTime,
                                  interviewMode: app.recruiterFeedback?.interviewMode,
                                  interviewLocation: app.recruiterFeedback?.interviewLocation,
                                  interviewLink: app.recruiterFeedback?.interviewLink,
                                  notes: app.aiCandidateMessage || app.notes,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-white bg-[var(--accent)] rounded-md cursor-pointer"
                            >
                              <CalendarPlus className="w-3 h-3" />
                              Calendrier (.ics)
                            </button>
                            {sanitizeHttpUrl(app.recruiterFeedback.interviewLink) && (
                              <a
                                href={sanitizeHttpUrl(app.recruiterFeedback.interviewLink)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-text)] hover:underline"
                              >
                                Visio / Carte
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono-tabular text-[var(--text-secondary)]">
                        {app.appliedDate}
                      </td>
                      <td className="py-3.5 px-4 font-mono-tabular text-right font-semibold text-[var(--accent-text)]">
                        {app.atsScoreSnapshot > 0 ? `${app.atsScoreSnapshot}` : '—'}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5">
                          <select
                            value={app.status}
                            onChange={(e) =>
                              onUpdateStatus(app.id, e.target.value as ApplicationStatus)
                            }
                            className="min-h-[34px] px-2.5 py-1 text-xs font-semibold bg-[var(--bg-grouped)] border border-[var(--border-hairline)] focus:border-[var(--accent)] outline-none rounded-[10px]"
                          >
                            {Object.entries(statusLabels).map(([val, label]) => (
                              <option key={val} value={val}>
                                {label}
                              </option>
                            ))}
                          </select>
                          {app.status === 'envoye' && (
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(app.id, 'retenu')}
                              className="min-h-[34px] px-3 py-1 text-[11px] font-semibold rounded-full bg-[#34C759]/15 text-[#28A745] dark:text-[#30D158] hover:opacity-85 whitespace-nowrap cursor-pointer"
                            >
                              {isEn ? 'Retain' : 'Retenu'}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteApplication(app.id)}
                          aria-label="Supprimer"
                          className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--status-err)] hover:bg-[var(--bg-grouped)] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
