import type {
  AtsApplicationRecord,
  JobPostingRecord,
  JobPostingStatus,
} from '../types';
import { resolveApiUrl } from './api';

export interface OrgJobPostingView extends JobPostingRecord {
  applicationsCount?: number;
  expired?: boolean;
}

export interface UpsertJobInput {
  title: string;
  opportunityType: JobPostingRecord['opportunityType'];
  sector: string;
  description: string;
  location: string;
  country: string;
  remoteMode: JobPostingRecord['remoteMode'];
  contractType?: string;
  experienceLevel?: string;
  requiredSkills?: string[];
  preferredSkills?: string[];
  languages?: string[];
  deadlineAt?: string;
  status?: 'draft' | 'published';
}

export interface NativePublicJobItem {
  id: string;
  orgId: string;
  companyName: string;
  companyVerified: boolean;
  companyLogoUrl?: string;
  title: string;
  opportunityType: JobPostingRecord['opportunityType'];
  sector: string;
  description: string;
  location: string;
  country: string;
  remoteMode: JobPostingRecord['remoteMode'];
  contractType?: string;
  experienceLevel?: string;
  requiredSkills: string[];
  preferredSkills: string[];
  languages: string[];
  deadlineAt?: string;
  publishedAt?: string;
}

export interface BasicReceivedApplication {
  id: string;
  jobId: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone?: string;
  coverLetterText?: string;
  stage: AtsApplicationRecord['stage'];
  source: AtsApplicationRecord['source'];
  createdAt: string;
}

async function jobsFetch<T>(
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

export function fetchOrgJobsRequest(
  orgId: string,
  status?: JobPostingStatus | 'all',
  bearerToken?: string | null
) {
  const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
  return jobsFetch<{ jobs: OrgJobPostingView[] }>(
    `/api/org/${encodeURIComponent(orgId)}/jobs${qs}`,
    { method: 'GET', bearerToken }
  );
}

export function createOrgJobRequest(
  orgId: string,
  input: UpsertJobInput,
  bearerToken?: string | null
) {
  return jobsFetch<{ job: OrgJobPostingView }>(
    `/api/org/${encodeURIComponent(orgId)}/jobs`,
    { method: 'POST', body: input, bearerToken }
  );
}

export function updateOrgJobRequest(
  orgId: string,
  jobId: string,
  patch: Partial<UpsertJobInput>,
  bearerToken?: string | null
) {
  return jobsFetch<{ job: OrgJobPostingView }>(
    `/api/org/${encodeURIComponent(orgId)}/jobs/${encodeURIComponent(jobId)}`,
    { method: 'PATCH', body: patch, bearerToken }
  );
}

export function setOrgJobStatusRequest(
  orgId: string,
  jobId: string,
  status: JobPostingStatus,
  bearerToken?: string | null
) {
  return jobsFetch<{ job: OrgJobPostingView }>(
    `/api/org/${encodeURIComponent(orgId)}/jobs/${encodeURIComponent(jobId)}/status`,
    { method: 'PATCH', body: { status }, bearerToken }
  );
}

export function duplicateOrgJobRequest(
  orgId: string,
  jobId: string,
  bearerToken?: string | null
) {
  return jobsFetch<{ job: OrgJobPostingView }>(
    `/api/org/${encodeURIComponent(orgId)}/jobs/${encodeURIComponent(jobId)}/duplicate`,
    { method: 'POST', bearerToken }
  );
}

export function fetchBasicJobApplicationsRequest(
  orgId: string,
  jobId: string,
  bearerToken?: string | null
) {
  return jobsFetch<{ applications: BasicReceivedApplication[] }>(
    `/api/org/${encodeURIComponent(orgId)}/jobs/${encodeURIComponent(jobId)}/applications`,
    { method: 'GET', bearerToken }
  );
}

export function fetchNativePublicJobsRequest(params: {
  q?: string;
  country?: string;
  type?: string;
}) {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.country?.trim()) qs.set('country', params.country.trim());
  if (params.type?.trim()) qs.set('type', params.type.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return jobsFetch<{ storageConfigured: boolean; jobs: NativePublicJobItem[] }>(
    `/api/jobs/native${suffix}`,
    { method: 'GET' }
  );
}

export function applyNativeJobRequest(
  jobId: string,
  payload: {
    candidateName: string;
    candidateEmail: string;
    candidatePhone?: string;
    coverLetterText?: string;
    parsedCvSummary?: string;
  },
  bearerToken?: string | null
) {
  return jobsFetch<{
    application: {
      id: string;
      orgId: string;
      jobId: string;
      jobTitle: string;
      companyName: string;
      stage: AtsApplicationRecord['stage'];
      createdAt: string;
    };
  }>(`/api/jobs/native/${encodeURIComponent(jobId)}/apply`, {
    method: 'POST',
    body: payload,
    bearerToken,
  });
}
