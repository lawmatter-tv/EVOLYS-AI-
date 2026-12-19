import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Send } from 'lucide-react';
import type { AppLanguage, CandidateApplication, StructuredCvData } from '../types';
import {
  applyNativeJobRequest,
  fetchNativePublicJobsRequest,
  type NativePublicJobItem,
} from '../utils/jobsApi';

interface NativeJobsSectionProps {
  query: string;
  country: string;
  language: AppLanguage;
  structuredCv: StructuredCvData;
  cvTextForTools: string;
  bearerToken?: string | null;
  onSaveApplication: (app: Omit<CandidateApplication, 'id'>) => void;
}

export const NativeJobsSection: React.FC<NativeJobsSectionProps> = ({
  query,
  country,
  language,
  structuredCv,
  cvTextForTools,
  bearerToken,
  onSaveApplication,
}) => {
  const isEn = language === 'en';
  const [jobs, setJobs] = useState<NativePublicJobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [applyingJob, setApplyingJob] = useState<NativePublicJobItem | null>(null);
  const [candidateName, setCandidateName] = useState(structuredCv.fullName || '');
  const [candidateEmail, setCandidateEmail] = useState(structuredCv.email || '');
  const [candidatePhone, setCandidatePhone] = useState(structuredCv.phone || '');
  const [coverLetterText, setCoverLetterText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appliedIds, setAppliedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchNativePublicJobsRequest({ q: '', country })
      .then((res) => {
        if (!active) return;
        setJobs(res.jobs || []);
      })
      .catch(() => {
        if (!active) return;
        setJobs([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [country, query]);

  const handleOpenApply = (job: NativePublicJobItem) => {
    setApplyingJob(job);
    setCandidateName((prev) => prev || structuredCv.fullName || '');
    setCandidateEmail((prev) => prev || structuredCv.email || '');
    setCandidatePhone((prev) => prev || structuredCv.phone || '');
    setCoverLetterText('');
    setError(null);
  };

  const handleSubmitApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyingJob) return;
    setSubmitting(true);
    setError(null);
    try {
      await applyNativeJobRequest(
        applyingJob.id,
        {
          candidateName: candidateName.trim(),
          candidateEmail: candidateEmail.trim(),
          candidatePhone: candidatePhone.trim() || undefined,
          coverLetterText: coverLetterText.trim() || undefined,
          parsedCvSummary: (cvTextForTools || '').slice(0, 5000) || undefined,
        },
        bearerToken
      );
      setAppliedIds((prev) => new Set(prev).add(applyingJob.id));
      onSaveApplication({
        candidateName: candidateName.trim(),
        company: applyingJob.companyName,
        jobTitle: applyingJob.title,
        jobUrl: '',
        status: 'envoye',
        appliedDate: new Date().toISOString().slice(0, 10),
        atsScoreSnapshot: 0,
        coverLetterSnapshot: coverLetterText.trim() || undefined,
        notes: isEn ? 'Direct application sent on EVOLYS.' : 'Candidature directe envoyée sur EVOLYS.',
      });
      setApplyingJob(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi impossible.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading || jobs.length === 0) return null;

  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[22px] p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {isEn
              ? 'Direct offers published on EVOLYS'
              : 'Offres publiées directement sur EVOLYS'}
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {isEn
              ? 'Apply directly to hiring organizations in one step.'
              : 'Postulez directement auprès des entreprises partenaires en une étape.'}
          </p>
        </div>
        <span className="text-xs text-[var(--text-secondary)] tabular-nums">
          {jobs.length} {isEn ? (jobs.length === 1 ? 'offer' : 'offers') : jobs.length > 1 ? 'offres' : 'offre'}
        </span>
      </div>

      <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
        {jobs.slice(0, 12).map((job) => {
          const alreadyApplied = appliedIds.has(job.id);
          return (
            <div key={job.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span className="font-medium text-[var(--text-primary)]">{job.companyName}</span>
                  {job.companyVerified && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                        {isEn ? 'Verified' : 'Vérifiée'}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{job.location}, {job.country}</span>
                  {job.deadlineAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {isEn ? 'Until' : 'Limite'} {job.deadlineAt.slice(0, 10)}
                      </span>
                    </>
                  )}
                </div>
                <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{job.title}</p>
              </div>
              {alreadyApplied ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 shrink-0">
                  <CheckCircle2 className="w-4 h-4" />
                  {isEn ? 'Applied' : 'Candidature envoyée'}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => handleOpenApply(job)}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-4 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {isEn ? 'Apply on EVOLYS' : 'Postuler sur EVOLYS'}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {applyingJob && (
        <form
          onSubmit={handleSubmitApply}
          className="border-t border-[var(--border-hairline)] pt-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {isEn ? `Apply: ${applyingJob.title}` : `Postuler : ${applyingJob.title}`}
            </h3>
            <button
              type="button"
              onClick={() => setApplyingJob(null)}
              className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {isEn ? 'Cancel' : 'Annuler'}
            </button>
          </div>
          {error && (
            <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
              {error}
            </p>
          )}
          <div className="grid sm:grid-cols-3 gap-3">
            <input
              required
              value={candidateName}
              onChange={(e) => setCandidateName(e.target.value)}
              placeholder={isEn ? 'Full name' : 'Nom complet'}
              className="min-h-[40px] px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
            <input
              type="email"
              required
              value={candidateEmail}
              onChange={(e) => setCandidateEmail(e.target.value)}
              placeholder="email@exemple.com"
              className="min-h-[40px] px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
            <input
              value={candidatePhone}
              onChange={(e) => setCandidatePhone(e.target.value)}
              placeholder={isEn ? 'Phone (optional)' : 'Téléphone (optionnel)'}
              className="min-h-[40px] px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>
          <textarea
            rows={3}
            value={coverLetterText}
            onChange={(e) => setCoverLetterText(e.target.value)}
            placeholder={
              isEn
                ? 'Short message or cover letter (optional)'
                : 'Message de motivation court (optionnel)'
            }
            className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 min-h-[38px] px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isEn ? 'Send application' : 'Envoyer ma candidature'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
