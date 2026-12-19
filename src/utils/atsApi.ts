import type {
  AtsApplicationRecord,
  AtsInternalNoteRecord,
  AtsInterviewRecord,
  AtsPipelineStage,
  AtsScoreBreakdown,
  JobPostingRecord,
} from '../types';
import { resolveApiUrl } from './api';

export interface AtsApplicationRow extends AtsApplicationRecord {
  jobTitle: string;
  notesCount: number;
}

export interface AtsApplicationDetailPayload {
  application: AtsApplicationRecord;
  job: JobPostingRecord | null;
  notes: AtsInternalNoteRecord[];
  interviews: AtsInterviewRecord[];
}

export interface AtsInterviewRow extends AtsInterviewRecord {
  candidateName: string;
  jobTitle: string;
}

export interface AtsAnalyticsPayload {
  totalJobs: number;
  publishedJobs: number;
  totalApplications: number;
  scoredApplications: number;
  averageScore: number | null;
  upcomingInterviews: number;
  stages: Array<{ stage: AtsPipelineStage; count: number }>;
  topJobs: Array<{ jobId: string; title: string; applicationsCount: number }>;
}

async function atsFetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    bearerToken?: string | null;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (options.bearerToken) {
    headers.Authorization = `Bearer ${options.bearerToken}`;
  }
  const res = await fetch(resolveApiUrl(path), {
    method: options.method || 'GET',
    credentials: 'include',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.error === 'string' && data.error
        ? data.error
        : `Erreur serveur (${res.status}).`
    );
  }
  return data as T;
}

export function fetchAtsApplicationsRequest(
  orgId: string,
  params: { jobId?: string; stage?: string; q?: string; sort?: string } = {},
  bearerToken?: string | null
) {
  const qs = new URLSearchParams();
  if (params.jobId) qs.set('jobId', params.jobId);
  if (params.stage && params.stage !== 'all') qs.set('stage', params.stage);
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.sort) qs.set('sort', params.sort);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return atsFetch<{ applications: AtsApplicationRow[] }>(
    `/api/org/${encodeURIComponent(orgId)}/ats/applications${suffix}`,
    { method: 'GET', bearerToken }
  );
}

export function fetchAtsApplicationDetailRequest(
  orgId: string,
  appId: string,
  bearerToken?: string | null
) {
  return atsFetch<AtsApplicationDetailPayload>(
    `/api/org/${encodeURIComponent(orgId)}/ats/applications/${encodeURIComponent(appId)}`,
    { method: 'GET', bearerToken }
  );
}

export function computeAtsScoreRequest(
  orgId: string,
  appId: string,
  bearerToken?: string | null
) {
  return atsFetch<{ scoreBreakdown: AtsScoreBreakdown }>(
    `/api/org/${encodeURIComponent(orgId)}/ats/applications/${encodeURIComponent(appId)}/score`,
    { method: 'POST', bearerToken }
  );
}

export function updateAtsStageRequest(
  orgId: string,
  appId: string,
  stage: AtsPipelineStage,
  bearerToken?: string | null
) {
  return atsFetch<{ appId: string; stage: AtsPipelineStage; updatedAt: string }>(
    `/api/org/${encodeURIComponent(orgId)}/ats/applications/${encodeURIComponent(appId)}/stage`,
    { method: 'PATCH', body: { stage }, bearerToken }
  );
}

export function addAtsNoteRequest(
  orgId: string,
  appId: string,
  body: string,
  bearerToken?: string | null
) {
  return atsFetch<{ note: AtsInternalNoteRecord }>(
    `/api/org/${encodeURIComponent(orgId)}/ats/applications/${encodeURIComponent(appId)}/notes`,
    { method: 'POST', body: { body }, bearerToken }
  );
}

export function fetchAtsInterviewsRequest(orgId: string, bearerToken?: string | null) {
  return atsFetch<{ interviews: AtsInterviewRow[] }>(
    `/api/org/${encodeURIComponent(orgId)}/ats/interviews`,
    { method: 'GET', bearerToken }
  );
}

export function scheduleAtsInterviewRequest(
  orgId: string,
  payload: {
    applicationId: string;
    scheduledAt: string;
    durationMinutes: number;
    mode: AtsInterviewRecord['mode'];
    locationOrLink?: string;
  },
  bearerToken?: string | null
) {
  return atsFetch<{ interview: AtsInterviewRecord }>(
    `/api/org/${encodeURIComponent(orgId)}/ats/interviews`,
    { method: 'POST', body: payload, bearerToken }
  );
}

export function updateAtsInterviewStatusRequest(
  orgId: string,
  interviewId: string,
  status: AtsInterviewRecord['status'],
  feedbackSummary?: string,
  bearerToken?: string | null
) {
  return atsFetch<{ ok: boolean }>(
    `/api/org/${encodeURIComponent(orgId)}/ats/interviews/${encodeURIComponent(interviewId)}`,
    { method: 'PATCH', body: { status, feedbackSummary }, bearerToken }
  );
}

export function fetchAtsAnalyticsRequest(orgId: string, bearerToken?: string | null) {
  return atsFetch<AtsAnalyticsPayload>(
    `/api/org/${encodeURIComponent(orgId)}/ats/analytics`,
    { method: 'GET', bearerToken }
  );
}

export async function downloadAtsCsvExport(
  orgId: string,
  bearerToken?: string | null
): Promise<void> {
  const headers: Record<string, string> = {};
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
  const res = await fetch(
    resolveApiUrl(`/api/org/${encodeURIComponent(orgId)}/ats/export.csv`),
    { method: 'GET', credentials: 'include', headers }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error || `Export impossible (${res.status}).`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `evolys-ats-${orgId}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
