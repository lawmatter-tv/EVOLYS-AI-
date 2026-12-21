import {
  AcademyCourse,
  AcademyCvRecommendationPayload,
  AcademySourceDocument,
  AcademyState,
  AcademyWebMediaItem,
  AccountModerationStatus,
  AdminMailConfigStatus,
  AdminMailProvider,
  AdminOverviewPayload,
  AppLanguage,
  ApplicationDraftRecord,
  AutoApplyPreferences,
  AutoDraftsPayload,
  BoutiqueOrder,
  BoutiqueProduct,
  BusinessClientRecord,
  CandidateApplication,
  CloudPersistenceDriver,
  CommunityAcademyCourse,
  CompanyCompatibilityResult,
  CompanyContact,
  CoverLetterResult,
  CvAnalysisResult,
  CvTemplateStyle,
  FreelancePostKind,
  FreelancePostRecord,
  FreelanceProposalRecord,
  InterviewPrepResult,
  JobMatchResult,
  JobSearchResult,
  LineFeedbackItem,
  NewsletterCampaign,
  OnlineFreelanceJobItem,
  ParsedExternalOfferResult,
  PromoTaskSubmission,
  PromoTaskType,
  RecreatedCvResult,
  RecruiterFeedbackPayload,
  RelayApplicationRecord,
  SavedCvHistoryItem,
  ScholarshipItem,
  ScholarshipSimulationEvaluation,
  ScholarshipSimulationHistoryItem,
  ScholarshipSimulationPack,
  SmartNotification,
  StructuredCvData,
  SubscriptionPlan,
  SubscriptionStatus,
  UserAccountProfile,
} from '../types';

import {
  formatStructuredCvAsText,
  normalizeAnalysisResult,
  normalizeInterviewPrepResult,
  normalizeJobMatchResult,
  normalizeStructuredCv,
} from './cvFormat';

import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';

const DEFAULT_TIMEOUT_MS = 30000;
const AI_HEAVY_TIMEOUT_MS = 45000;
const JOB_SEARCH_TIMEOUT_MS = 65000;

let activeApiBearerToken: string | null = null;

export function setActiveApiBearerToken(token: string | null): void {
  activeApiBearerToken = token;
}

export function getApiBaseUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_API_BASE_URL || '').trim()
      : '';
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
    return '';
  } catch {
    return '';
  }
}

export function resolveApiUrl(url: string): string {
  const clean = String(url || '').trim();
  if (!clean) return clean;
  if (/^https?:\/\//i.test(clean)) return clean;
  const base = getApiBaseUrl();
  if (!base) return clean;
  return `${base}${clean.startsWith('/') ? '' : '/'}${clean}`;
}

export async function openExternalUrl(url: string): Promise<void> {
  const safeUrl = sanitizeHttpUrl(url);
  if (!safeUrl) return;
  if (Capacitor.isNativePlatform()) {
    try {
      await Browser.open({ url: safeUrl });
      return;
    } catch {
      // Fall back to standard navigation if Capacitor Browser fails
    }
  }
  window.location.assign(safeUrl);
}

export function isUserSubscriptionExpired(_user?: UserAccountProfile | null): boolean {
  // EVOLYS est désormais 100% gratuit : aucun verrou d'expiration n'est appliqué
  return false;
}

export function sanitizeHttpUrl(raw?: string | null): string | undefined {
  const val = String(raw || '').trim();
  if (!val) return undefined;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

async function requestJson<T>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    bearerToken?: string | null;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resolvedToken =
      options.bearerToken !== undefined ? options.bearerToken : activeApiBearerToken;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (resolvedToken) {
      headers.Authorization = `Bearer ${resolvedToken}`;
    }

    let serializedBody: string | undefined;
    if (options.body !== undefined) {
      try {
        serializedBody = JSON.stringify(options.body);
      } catch {
        throw new Error('Impossible de sérialiser les données envoyées au serveur.');
      }
    }

    let res: Response;
    try {
      res = await fetch(resolveApiUrl(url), {
        method: options.method || 'POST',
        credentials: 'include',
        headers,
        body: serializedBody,
        signal: controller.signal,
      });
    } catch (fetchErr) {
      if (fetchErr instanceof DOMException && fetchErr.name === 'AbortError') {
        throw new Error(
          'La requête a expiré (délai dépassé). Veuillez réessayer dans un instant.'
        );
      }
      throw new Error(
        fetchErr instanceof Error && fetchErr.message
          ? `Connexion au serveur impossible : ${fetchErr.message}`
          : 'Erreur réseau lors de la communication avec le serveur.'
      );
    }

    const rawBody = await res.text().catch(() => '');
    let data: Record<string, unknown> = {};
    if (rawBody.trim()) {
      try {
        const parsed = JSON.parse(rawBody) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>;
        }
      } catch {
        if (res.ok) {
          throw new Error('Réponse serveur invalide (format JSON attendu).');
        }
        data = {};
      }
    }

    if (!res.ok) {
      let serverMsg =
        typeof data.error === 'string' && data.error.trim()
          ? data.error
          : `Erreur serveur (${res.status})`;
      if (res.status === 413) {
        serverMsg =
          'Le fichier dépasse la taille maximale du serveur cloud (~3 Mo). Compressez votre PDF ou utilisez « Coller le texte ».';
      } else if (res.status === 404 && !data.error) {
        serverMsg =
          'Route API introuvable (404). Vérifiez que le backend Vercel (/api/index.ts) est bien déployé.';
      } else if ((res.status === 502 || res.status === 503 || res.status === 504) && !data.error) {
        serverMsg =
          'Le serveur cloud met trop de temps à répondre (502). Réessayez dans un instant.';
      }
      const err = new Error(serverMsg) as Error & {
        data?: Record<string, unknown>;
        status?: number;
        code?: string;
      };
      err.data = data;
      err.status = res.status;
      err.code = typeof data.code === 'string' ? data.code : undefined;
      if (
        (res.status === 402 || err.code === 'SUBSCRIPTION_REQUIRED') &&
        typeof window !== 'undefined'
      ) {
        window.dispatchEvent(new CustomEvent('evolys:subscription-required', { detail: data }));
      }
      throw err;
    }

    return data as T;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function analyzeCvRequest(payload: {
  fileName?: string;
  mimeType?: string;
  fileBase64?: string;
  rawText?: string;
  targetRole?: string;
  language: AppLanguage;
}): Promise<CvAnalysisResult> {
  try {
    const fileName = (payload.fileName || 'CV_importe.pdf').trim() || 'CV_importe.pdf';
    const rawText = typeof payload.rawText === 'string' ? payload.rawText.trim() : '';
    const fileBase64 = typeof payload.fileBase64 === 'string' ? payload.fileBase64.trim() : '';

    if (!rawText && !fileBase64) {
      throw new Error('Aucun fichier ou texte de CV valide n’a été fourni.');
    }

    if (rawText && !fileBase64 && rawText.length < 20) {
      throw new Error(
        'Le texte saisi est trop court pour être analysé. Veuillez coller le contenu complet du CV.'
      );
    }

    if (fileBase64 && fileBase64.length > 18 * 1024 * 1024) {
      throw new Error(
        'Le fichier est trop volumineux (limite maximale : 12 Mo). Compressez votre PDF ou collez le texte.'
      );
    }

    const rawResponse = await requestJson<Record<string, unknown>>('/api/cv/analyze', {
      body: {
        fileName,
        mimeType: payload.mimeType || '',
        fileBase64: fileBase64 || undefined,
        rawText: rawText || undefined,
        targetRole: (payload.targetRole || '').trim(),
        language: payload.language,
      },
      timeoutMs: AI_HEAVY_TIMEOUT_MS,
    });

    return normalizeAnalysisResult(rawResponse, fileName);
  } catch (err) {
    if (err instanceof Error) throw err;
    throw new Error('Une erreur inattendue est survenue lors de l’analyse du CV.');
  }
}

export async function recreateCvRequest(payload: {
  extractedText: string;
  structuredCv: StructuredCvData;
  acceptedLineRewrites?: LineFeedbackItem[];
  targetRole?: string;
  tone?: CvTemplateStyle;
  customInstructions?: string;
  language: AppLanguage;
}): Promise<RecreatedCvResult> {
  const cleanCv = normalizeStructuredCv(payload.structuredCv);
  const effectiveText =
    (payload.extractedText || '').trim() || formatStructuredCvAsText(cleanCv);

  const raw = await requestJson<RecreatedCvResult>('/api/cv/recreate', {
    body: {
      ...payload,
      extractedText: effectiveText,
      structuredCv: cleanCv,
    },
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });

  return {
    ...raw,
    cv: normalizeStructuredCv(raw.cv),
    improvementsSummary: Array.isArray(raw.improvementsSummary) ? raw.improvementsSummary : [],
  };
}

export async function tailorCvToOfferRequest(payload: {
  extractedText: string;
  structuredCv: StructuredCvData;
  jobOfferText: string;
  jobTitle?: string;
  company?: string;
  tone?: CvTemplateStyle;
  language: AppLanguage;
}): Promise<RecreatedCvResult> {
  const cleanCv = normalizeStructuredCv(payload.structuredCv);
  const effectiveText =
    (payload.extractedText || '').trim() || formatStructuredCvAsText(cleanCv);

  const raw = await requestJson<RecreatedCvResult>('/api/cv/tailor-to-offer', {
    body: {
      ...payload,
      extractedText: effectiveText,
      structuredCv: cleanCv,
    },
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });

  return {
    ...raw,
    cv: normalizeStructuredCv(raw.cv),
    improvementsSummary: Array.isArray(raw.improvementsSummary) ? raw.improvementsSummary : [],
  };
}

export async function compareOfferRequest(payload: {
  cvText: string;
  structuredCv?: StructuredCvData;
  jobOfferText: string;
  jobTitle?: string;
  company?: string;
  language: AppLanguage;
}): Promise<JobMatchResult> {
  const cleanCv = payload.structuredCv ? normalizeStructuredCv(payload.structuredCv) : undefined;
  const effectiveCvText =
    (payload.cvText || '').trim() || (cleanCv ? formatStructuredCvAsText(cleanCv) : '');

  if (!effectiveCvText) {
    throw new Error('Les informations du CV analysé sont manquantes pour la comparaison.');
  }

  const raw = await requestJson<Record<string, unknown>>('/api/cv/compare-offer', {
    body: {
      ...payload,
      cvText: effectiveCvText,
      structuredCv: cleanCv,
    },
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
  return normalizeJobMatchResult(raw);
}

export function companyCompatibilityRequest(payload: {
  cvText: string;
  structuredCv?: StructuredCvData;
  targetRole?: string;
  companies?: string[];
  language: AppLanguage;
}): Promise<CompanyCompatibilityResult> {
  const cleanCv = payload.structuredCv ? normalizeStructuredCv(payload.structuredCv) : undefined;
  const effectiveCvText =
    (payload.cvText || '').trim() || (cleanCv ? formatStructuredCvAsText(cleanCv) : '');

  return requestJson<CompanyCompatibilityResult>('/api/cv/company-compatibility', {
    body: {
      ...payload,
      cvText: effectiveCvText,
      structuredCv: cleanCv,
    },
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function generateCoverLetterRequest(payload: {
  cvText: string;
  structuredCv?: StructuredCvData;
  jobOfferText?: string;
  companyName: string;
  jobTitle: string;
  tone?: 'professionnel' | 'dynamique' | 'sobre';
  language: AppLanguage;
}): Promise<CoverLetterResult> {
  const cleanCv = payload.structuredCv ? normalizeStructuredCv(payload.structuredCv) : undefined;
  const effectiveCvText =
    (payload.cvText || '').trim() || (cleanCv ? formatStructuredCvAsText(cleanCv) : '');

  return requestJson<CoverLetterResult>('/api/cv/cover-letter', {
    body: {
      ...payload,
      cvText: effectiveCvText,
      structuredCv: cleanCv,
    },
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export async function generateInterviewPrepRequest(payload: {
  cvText: string;
  structuredCv?: StructuredCvData;
  targetRole?: string;
  jobOfferText?: string;
  language: AppLanguage;
}): Promise<InterviewPrepResult> {
  const cleanCv = payload.structuredCv ? normalizeStructuredCv(payload.structuredCv) : undefined;
  const effectiveCvText =
    (payload.cvText || '').trim() || (cleanCv ? formatStructuredCvAsText(cleanCv) : '');

  if (!effectiveCvText) {
    throw new Error('Les informations du CV analysé sont manquantes pour préparer l’entretien.');
  }

  const raw = await requestJson<Record<string, unknown>>('/api/cv/interview-prep', {
    body: {
      ...payload,
      cvText: effectiveCvText,
      structuredCv: cleanCv,
    },
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
  return normalizeInterviewPrepResult(raw);
}

export function searchLocalizedJobsRequest(payload: {
  query: string;
  locality: string;
  targetRole?: string;
  cvHeadline?: string;
  skills?: string[];
  structuredCv?: StructuredCvData;
  language: AppLanguage;
}): Promise<JobSearchResult> {
  return requestJson<JobSearchResult>('/api/jobs/search', {
    body: payload,
    timeoutMs: JOB_SEARCH_TIMEOUT_MS,
  });
}

export function parseExternalOfferUrlRequest(payload: {
  url: string;
  language: AppLanguage;
}): Promise<ParsedExternalOfferResult> {
  return requestJson<ParsedExternalOfferResult>('/api/jobs/parse-url', {
    body: payload,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });
}

// --- Pending Account Type across OAuth / Clerk Redirects ---
const PENDING_ACCOUNT_TYPE_KEY = 'evolys_pending_account_type_v1';

export function savePendingAccountType(
  accountType: 'personal' | 'company',
  companyName?: string
): void {
  try {
    localStorage.setItem(
      PENDING_ACCOUNT_TYPE_KEY,
      JSON.stringify({
        accountType: accountType === 'company' ? 'company' : 'personal',
        companyName: companyName ? companyName.trim().slice(0, 120) : '',
        savedAt: Date.now(),
      })
    );
  } catch {
    // Ignore storage errors
  }
}

export function readPendingAccountType(): {
  accountType: 'personal' | 'company';
  companyName?: string;
} | null {
  try {
    const raw = localStorage.getItem(PENDING_ACCOUNT_TYPE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      accountType?: string;
      companyName?: string;
      savedAt?: number;
    };
    if (parsed.savedAt && Date.now() - parsed.savedAt > 30 * 60 * 1000) {
      localStorage.removeItem(PENDING_ACCOUNT_TYPE_KEY);
      return null;
    }
    const accountType = parsed.accountType === 'company' ? 'company' : 'personal';
    return {
      accountType,
      companyName: parsed.companyName ? String(parsed.companyName).trim().slice(0, 120) : undefined,
    };
  } catch {
    return null;
  }
}

export function clearPendingAccountType(): void {
  try {
    localStorage.removeItem(PENDING_ACCOUNT_TYPE_KEY);
  } catch {
    // Ignore storage errors
  }
}

// --- Instant Account & Workspace Sync ---
export function registerAccountRequest(payload: {
  firstName: string;
  lastName: string;
  identifier: string;
  password: string;
  locality: string;
  accountType?: 'personal' | 'company';
  companyName?: string;
}): Promise<{
  verified: boolean;
  token: string;
  accountVaultToken?: string;
  user: UserAccountProfile;
  pendingUid?: string;
  devOtpPreview?: string;
  persistentStorageReady?: boolean;
  cloudPersistenceDriver?: CloudPersistenceDriver;
  storageWarning?: string;
}> {
  return requestJson('/api/auth/register', { body: payload });
}

export function verifyOtpRequest(payload: {
  pendingUid: string;
  otpCode: string;
}): Promise<{ token: string; user: UserAccountProfile }> {
  return requestJson('/api/auth/verify-otp', { body: payload });
}

export function resendOtpRequest(payload: {
  pendingUid: string;
}): Promise<{ ok: boolean; devOtpPreview?: string }> {
  return requestJson('/api/auth/resend-otp', { body: payload });
}

const ACCOUNT_VAULT_STORAGE_KEY = 'evolys_account_vaults_v1';

export function normalizeVaultLookupKey(identifier: string): string {
  const trimmed = identifier.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('@')) return trimmed.replace(/\s+/g, '').toLowerCase();
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 8 ? digits.slice(-8) : trimmed.toLowerCase();
}

export function saveAccountVaultTokens(
  identifiers: string | Array<string | undefined>,
  vaultToken?: string
): void {
  if (!vaultToken) return;
  const list = Array.isArray(identifiers) ? identifiers : [identifiers];
  const keys = list.map((id) => normalizeVaultLookupKey(String(id || ''))).filter(Boolean);
  if (keys.length === 0) return;
  try {
    const raw = localStorage.getItem(ACCOUNT_VAULT_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    for (const key of keys) {
      map[key] = vaultToken;
    }
    localStorage.setItem(ACCOUNT_VAULT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function readAccountVaultToken(identifier: string): string | undefined {
  const key = normalizeVaultLookupKey(identifier);
  if (!key) return undefined;
  try {
    const raw = localStorage.getItem(ACCOUNT_VAULT_STORAGE_KEY);
    if (!raw) return undefined;
    const map = JSON.parse(raw) as Record<string, string>;
    return typeof map[key] === 'string' ? map[key] : undefined;
  } catch {
    return undefined;
  }
}

export function readAllAccountVaultTokens(): string[] {
  try {
    const raw = localStorage.getItem(ACCOUNT_VAULT_STORAGE_KEY);
    if (!raw) return [];
    const map = JSON.parse(raw) as Record<string, string>;
    return Array.from(
      new Set(Object.values(map).filter((v): v is string => typeof v === 'string' && v.length > 10))
    );
  } catch {
    return [];
  }
}

export function loginAccountRequest(payload: {
  identifier: string;
  password: string;
  accountVaultToken?: string;
  accountVaultTokens?: string[];
}): Promise<{ token: string; accountVaultToken?: string; user: UserAccountProfile }> {
  return requestJson('/api/auth/login', { body: payload });
}

export function cloudRestoreSessionRequest(payload: {
  idToken: string;
  identifier?: string;
  password?: string;
  profile?: UserAccountProfile;
  cvs?: SavedCvHistoryItem[];
  applications?: CandidateApplication[];
  academy?: AcademyState | null;
}): Promise<{ token: string; accountVaultToken?: string; user: UserAccountProfile }> {
  return requestJson('/api/auth/cloud-restore', { body: payload });
}

export function vaultRestoreSessionRequest(payload: {
  accountVaultToken: string;
  cvs?: SavedCvHistoryItem[];
  applications?: CandidateApplication[];
  locality?: string;
}): Promise<{ token: string; accountVaultToken?: string; user: UserAccountProfile }> {
  return requestJson('/api/auth/vault-restore', { body: payload, timeoutMs: 8000 });
}

export function createCvFromScratchRequest(payload: {
  mode: 'text' | 'form' | 'qa';
  rawText?: string;
  formData?: {
    fullName?: string;
    email?: string;
    phone?: string;
    location?: string;
    headline?: string;
    summary?: string;
    skills?: string[];
    languages?: string[];
    interests?: string[];
    additionalInfo?: string;
    experiences?: Array<{ role: string; company: string; period: string; achievements: string[] }>;
    education?: Array<{ degree: string; institution: string; period: string }>;
  };
  qaAnswers?: Record<string, string>;
  targetRole?: string;
  locality?: string;
  language: AppLanguage;
}): Promise<{ analysis: CvAnalysisResult; recreated: RecreatedCvResult }> {
  return requestJson('/api/cv/create-from-scratch', {
    body: payload,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function forgotPasswordRequest(payload: {
  identifier?: string;
  email?: string;
}): Promise<{
  ok: boolean;
  method?: 'totp' | 'email' | 'recovery_code';
  totpEnabled?: boolean;
  expiresMinutes?: number;
  maskedIdentifier?: string;
  maskedEmail?: string;
}> {
  return requestJson('/api/auth/forgot-password', { body: payload });
}

export function resetPasswordRequest(payload: {
  identifier?: string;
  email?: string;
  code: string;
  newPassword: string;
}): Promise<{
  ok: boolean;
  verifiedVia?: 'totp' | 'recovery';
  token: string;
  accountVaultToken?: string;
  user: UserAccountProfile;
}> {
  return requestJson('/api/auth/reset-password', { body: payload });
}

export function setupTwoFactorRequest(bearerToken?: string | null): Promise<{
  ok: boolean;
  secret: string;
  otpauthUri: string;
  qrDataUrl: string;
  accountLabel: string;
}> {
  return requestJson('/api/auth/2fa/setup', { method: 'POST', body: {}, bearerToken });
}

export function verifyTwoFactorSetupRequest(
  code: string,
  bearerToken?: string | null
): Promise<{ ok: boolean; user: UserAccountProfile }> {
  return requestJson('/api/auth/2fa/verify-setup', {
    method: 'POST',
    body: { code },
    bearerToken,
  });
}

export function disableTwoFactorRequest(
  payload: { password?: string; code?: string },
  bearerToken?: string | null
): Promise<{ ok: boolean; user: UserAccountProfile }> {
  return requestJson('/api/auth/2fa/disable', {
    method: 'POST',
    body: payload,
    bearerToken,
  });
}

export function fetchAuthProvidersStatusRequest(): Promise<{
  instantBackend: boolean;
  clerkConfigured?: boolean;
  clerkSecretConfigured?: boolean;
  clerkFrontendConfigured?: boolean;
  clerkMode?: 'live' | 'test' | 'mismatch' | 'none';
  clerkModeMismatch?: boolean;
  clerkPublishableKey?: string;
  clerkAppId?: string;
  googleOAuthConfigured?: boolean;
  appleOAuthConfigured?: boolean;
  supabaseConfigured: boolean;
  mongoConfigured?: boolean;
  persistentStorageReady?: boolean;
  cloudPersistenceDriver?: CloudPersistenceDriver;
  emailOtpConfigured: boolean;
  passwordResetEmailConfigured?: boolean;
  passwordResetEnabled?: boolean;
  twoFactorResetAvailable?: boolean;
  registeredUsersCount?: number;
}> {
  return requestJson('/api/auth/providers-status', { method: 'GET' });
}

export function exchangeOAuthTicketRequest(ticket: string): Promise<{
  token: string;
  accountVaultToken?: string;
  user: UserAccountProfile;
  isNewUser?: boolean;
}> {
  return requestJson('/api/auth/oauth-exchange', { body: { ticket } });
}

export function bridgeFirebaseSessionRequest(payload: {
  idToken: string;
  locality?: string;
}): Promise<{ token: string; user: UserAccountProfile }> {
  return requestJson('/api/auth/firebase-bridge', { body: payload });
}

export function logoutAccountRequest(): Promise<{ ok: boolean }> {
  return requestJson('/api/auth/logout', { method: 'POST', body: {} });
}

export function getMeRequest(bearerToken?: string | null): Promise<{
  user: UserAccountProfile;
  token?: string;
  accountVaultToken?: string;
}> {
  return requestJson('/api/auth/me', { method: 'GET', bearerToken, timeoutMs: 8000 });
}

export function fetchWorkspaceDataRequest(
  bearerToken?: string | null
): Promise<{ cvs: SavedCvHistoryItem[]; applications: CandidateApplication[]; academy?: AcademyState | null }> {
  return requestJson('/api/workspace/data', { method: 'GET', bearerToken });
}

export function syncWorkspaceDataRequest(
  bearerToken: string | null | undefined,
  payload: {
    cvs?: SavedCvHistoryItem[];
    applications?: CandidateApplication[];
    locality?: string;
    accountVaultToken?: string;
    academy?: AcademyState | null;
  }
): Promise<{ ok: boolean }> {
  return requestJson('/api/workspace/sync', { body: payload, bearerToken });
}

// --- EVOLYS Free Access & Legacy Billing Provider Status ---
export interface BillingProviderStatus {
  freeMode?: boolean;
  provider: 'paystack' | 'free';
  configured: boolean;
  publicKeyConfigured: boolean;
  publicKey?: string;
  environment: 'test' | 'live';
  apiBaseUrl: string;
  trialDays?: number;
  plans: {
    free?: { usd: string; xof: number };
    standard: { usd: string; xof: number; pageUrl?: string };
    business?: { usd: string; xof: number; pageUrl?: string };
    premium?: { usd: string; xof: number; pageUrl?: string };
  };
  endpoints: {
    createCheckout: string;
    confirmSession: string;
    webhook: string;
  };
}

export function getBillingProviderStatusRequest(): Promise<BillingProviderStatus> {
  return requestJson('/api/billing/provider-status', { method: 'GET' });
}

export function createCheckoutSessionRequest(payload: {
  plan?: Exclude<SubscriptionPlan, 'trial'>;
  paymentMethod?: 'paystack_hosted' | 'card' | 'mobile_money';
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  uid?: string;
  successUrl?: string;
  cancelUrl?: string;
}): Promise<{
  mode: 'paystack_live' | 'paystack_test' | 'sandbox';
  provider: 'paystack';
  sessionId: string;
  transactionId?: string;
  reference?: string;
  checkoutUrl?: string;
  paymentPageUrl?: string;
  plan: 'standard' | 'business' | 'premium';
  paymentMethod?: string;
  amountUsd: string;
  amountXof: number;
}> {
  return requestJson('/api/billing/create-checkout-session', { body: payload });
}

export function confirmCheckoutSessionRequest(payload: {
  sessionId?: string;
  transactionId?: string;
  reference?: string;
  verifyLatestByEmail?: boolean;
  plan?: Exclude<SubscriptionPlan, 'trial'>;
  uid?: string;
}): Promise<{
  ok: boolean;
  plan: 'standard' | 'business' | 'premium';
  subscriptionStatus: SubscriptionStatus;
  transactionId?: string;
  stripeCustomerId?: string;
}> {
  return requestJson('/api/billing/confirm-session', { body: payload });
}

// --- LinkedIn OAuth 2.0 / OpenID Connect Profile Fetch ---
export interface LinkedInProfilePayload {
  sub: string;
  fullName: string;
  givenName?: string;
  familyName?: string;
  email?: string;
  picture?: string;
  locale?: string;
}

export interface LinkedInUrlImportResult {
  found: boolean;
  fullName: string;
  headline: string;
  location: string;
  summary: string;
  skills: string[];
  experiencesText: string;
  rawText: string;
}

export function importLinkedInUrlRequest(payload: {
  profileUrl: string;
  language: AppLanguage;
}): Promise<LinkedInUrlImportResult> {
  return requestJson('/api/linkedin/import-url', {
    body: payload,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });
}

export function getLinkedInStatusRequest(): Promise<{
  configured: boolean;
  clientIdConfigured?: boolean;
  secretConfigured?: boolean;
  clientId?: string;
  scopes: string[];
  redirectUri: string;
}> {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return requestJson(`/api/linkedin/status?origin=${encodeURIComponent(origin)}`, {
    method: 'GET',
  });
}

// --- Temporary Public ATS Share Links ---
export interface SharedAtsReport {
  fileName: string;
  candidateLabel: string;
  targetRole: string;
  analyzedAt: string;
  language: AppLanguage;
  formatScore: number;
  contentScore: number;
  formatVerdict: string;
  contentVerdict: string;
  summaryBanner: string;
  potentialGainPoints: number;
  radarData: { axis: string; score: number; target: number }[];
  atsChecks: {
    id: string;
    label: string;
    status: 'passed' | 'warning' | 'failed';
    pointsEarned: number;
    maxPoints: number;
  }[];
  missingKeywords: string[];
  quickWins: { title: string; pointsGain: number }[];
}

export function createAtsShareLinkRequest(
  payload: SharedAtsReport & { ttlDays?: number }
): Promise<{ shareToken: string; expiresAt: string }> {
  return requestJson('/api/share/ats', { body: payload });
}

export function fetchSharedAtsRequest(
  token: string
): Promise<{ share: SharedAtsReport; expiresAt: string }> {
  return requestJson(`/api/share/ats/${encodeURIComponent(token)}`, { method: 'GET' });
}

// --- Firebase-Free Auth Alternatives (Direct Google/Apple OAuth, Supabase Bridge & Resend Email OTP) ---
export interface AuthProvidersStatus {
  instantBackend: boolean;
  clerkConfigured?: boolean;
  clerkSecretConfigured?: boolean;
  clerkPublishableKey?: string;
  clerkAppId?: string;
  googleOAuthConfigured?: boolean;
  appleOAuthConfigured?: boolean;
  supabaseConfigured: boolean;
  cloudPersistenceDriver?: CloudPersistenceDriver;
  emailOtpConfigured: boolean;
  passwordResetEmailConfigured?: boolean;
  registeredUsersCount?: number;
}

export function getAuthProvidersStatusRequest(): Promise<AuthProvidersStatus> {
  return requestJson('/api/auth/providers-status', { method: 'GET' });
}

export function bridgeClerkSessionRequest(payload: {
  clerkToken: string;
  locality?: string;
  accountType?: 'personal' | 'company';
  companyName?: string;
}): Promise<{
  token: string;
  accountVaultToken?: string;
  isNewUser?: boolean;
  provider?: 'google' | 'apple' | 'email_otp';
  user: UserAccountProfile;
}> {
  return requestJson('/api/auth/clerk-bridge', { body: payload });
}

export function bridgeSupabaseSessionRequest(payload: {
  accessToken: string;
  locality?: string;
  accountType?: 'personal' | 'company';
  companyName?: string;
}): Promise<{ token: string; accountVaultToken?: string; user: UserAccountProfile }> {
  return requestJson('/api/auth/supabase-bridge', { body: payload });
}

export function sendResendEmailOtpRequest(payload: {
  email: string;
  firstName?: string;
}): Promise<{ ok: boolean; otpToken: string; maskedEmail: string }> {
  return requestJson('/api/auth/email-otp/send', { body: payload });
}

export function verifyResendEmailOtpRequest(payload: {
  otpToken: string;
  otpCode: string;
  firstName?: string;
  lastName?: string;
  locality?: string;
  accountType?: 'personal' | 'company';
  companyName?: string;
}): Promise<{ token: string; user: UserAccountProfile }> {
  return requestJson('/api/auth/email-otp/verify', { body: payload });
}

export function redeemLinkedInTokenRequest(
  token: string
): Promise<{ profile: LinkedInProfilePayload }> {
  return requestJson('/api/linkedin/redeem-token', {
    method: 'POST',
    body: { token },
  });
}

export async function connectLinkedInViaOAuthPopup(): Promise<LinkedInProfilePayload | null> {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const authRes = await requestJson<{
    configured: boolean;
    url?: string;
    redirectUri?: string;
    error?: string;
  }>(`/api/linkedin/auth-url?origin=${encodeURIComponent(origin)}&mode=popup`, {
    method: 'GET',
  });

  if (!authRes.configured || !authRes.url) {
    throw new Error(
      authRes.error ||
        'L’API OAuth LinkedIn nécessite LINKEDIN_CLIENT_SECRET sur le serveur. Utilisez l’import par lien LinkedIn ou PDF ci-dessous.'
    );
  }

  const popup = window.open(
    authRes.url,
    'evolys_linkedin_oauth',
    'width=600,height=700,menubar=no,toolbar=no'
  );

  // Mobile / PWA fallback: redirect current window cleanly instead of failing on blocked popups
  if (!popup) {
    const redirRes = await requestJson<{
      configured: boolean;
      url?: string;
      error?: string;
    }>(`/api/linkedin/auth-url?origin=${encodeURIComponent(origin)}&mode=redirect`, {
      method: 'GET',
    });
    if (redirRes.configured && redirRes.url) {
      window.location.assign(redirRes.url);
      return null;
    }
    throw new Error(
      'La fenêtre pop-up LinkedIn a été bloquée par votre navigateur. Autorisez les pop-ups ou utilisez l’import par lien.'
    );
  }

  return new Promise<LinkedInProfilePayload | null>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      clearInterval(closeTimer);
      clearTimeout(timeoutTimer);
    };

    const apiOrigin = getApiBaseUrl();
    const onMessage = (event: MessageEvent) => {
      if (event.source !== popup) return;
      if (
        event.origin !== window.location.origin &&
        (!apiOrigin || event.origin !== apiOrigin)
      ) {
        return;
      }
      const data = event.data as
        | { type?: string; profile?: LinkedInProfilePayload; error?: string }
        | undefined;
      if (!data || typeof data.type !== 'string') return;

      if (data.type === 'LINKEDIN_OAUTH_SUCCESS' && data.profile) {
        settled = true;
        cleanup();
        resolve(data.profile);
      } else if (data.type === 'LINKEDIN_OAUTH_ERROR') {
        settled = true;
        cleanup();
        reject(new Error(data.error || 'Connexion LinkedIn annulée ou échouée.'));
      }
    };

    const closeTimer = setInterval(() => {
      if (popup.closed && !settled) {
        settled = true;
        cleanup();
        reject(new Error('Fenêtre LinkedIn fermée avant la fin de l’autorisation.'));
      }
    }, 500);

    const timeoutTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error('Délai d’authentification LinkedIn dépassé.'));
      }
    }, 120000);

    window.addEventListener('message', onMessage);
  });
}

// --- Profile Editing ---
export function updateProfileRequest(
  bearerToken: string | null | undefined,
  payload: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    locality?: string;
    targetRole?: string;
    headline?: string;
    photoDataUrl?: string;
    profileLocked?: boolean;
  }
): Promise<{ user: UserAccountProfile; token: string }> {
  return requestJson('/api/profile', {
    method: 'PUT',
    body: payload,
    bearerToken,
  });
}

// --- Smart Notifications ---
export function fetchNotificationsRequest(
  bearerToken: string | null | undefined
): Promise<{ notifications: SmartNotification[]; unreadCount: number }> {
  return requestJson('/api/notifications', { method: 'GET', bearerToken });
}

export function markNotificationsReadRequest(
  bearerToken: string | null | undefined,
  payload: { id?: string; all?: boolean }
): Promise<{ ok: boolean; unreadCount: number }> {
  return requestJson('/api/notifications/read', { body: payload, bearerToken });
}

export function deleteNotificationRequest(
  bearerToken: string | null | undefined,
  notifId: string
): Promise<{ ok: boolean; notifications: SmartNotification[]; unreadCount: number }> {
  return requestJson(`/api/notifications/${encodeURIComponent(notifId)}`, {
    method: 'DELETE',
    bearerToken,
  });
}

export function clearNotificationsRequest(
  bearerToken: string | null | undefined
): Promise<{ ok: boolean; notifications: SmartNotification[]; unreadCount: number }> {
  return requestJson('/api/notifications', {
    method: 'DELETE',
    bearerToken,
  });
}

export function generateAiTipNotificationRequest(
  bearerToken: string | null | undefined,
  payload: { targetRole?: string; locality?: string; language: AppLanguage }
): Promise<{ notification: SmartNotification }> {
  return requestJson('/api/notifications/ai-tip', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function fetchPushPublicKeyRequest(): Promise<{ publicKey: string }> {
  return requestJson('/api/notifications/push-public-key', { method: 'GET' });
}

export function subscribeWebPushRequest(
  bearerToken: string | null | undefined,
  subscription: PushSubscriptionJSON
): Promise<{ ok: boolean; count: number }> {
  return requestJson('/api/notifications/push-subscribe', {
    body: { subscription },
    bearerToken,
  });
}

export function unsubscribeWebPushRequest(
  bearerToken: string | null | undefined,
  endpoint: string
): Promise<{ ok: boolean }> {
  return requestJson('/api/notifications/push-unsubscribe', {
    body: { endpoint },
    bearerToken,
  });
}

// --- LinkedIn-Style In-App Easy Apply Relay ---
export function easyApplyRequest(
  bearerToken: string | null | undefined,
  payload: {
    company: string;
    companyEmail?: string;
    companyPhone?: string;
    contactInfo?: string;
    jobTitle: string;
    jobLocation?: string;
    jobUrl?: string;
    jobDescription: string;
    atsScore: number;
    cvData: StructuredCvData;
    coverLetterText?: string;
    candidateNote?: string;
    language: AppLanguage;
  }
): Promise<{
  ok: boolean;
  dispatchedImmediately?: boolean;
  deliveryMode?: string;
  resolvedCompanyEmail?: string;
  reason?: string;
  notification?: SmartNotification;
  relay: RelayApplicationRecord;
  application?: CandidateApplication;
}> {
  return requestJson('/api/applications/easy-apply', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function deleteApplicationRelayRequest(
  bearerToken: string | null | undefined,
  appId: string
): Promise<{ ok: boolean; deletedRelayId: string | null; expiredRecruiterLink: boolean }> {
  return requestJson(`/api/applications/${encodeURIComponent(appId)}`, {
    method: 'DELETE',
    bearerToken,
  });
}

// --- Admin Console API ---
export function fetchAdminOverviewRequest(
  bearerToken: string | null | undefined,
  forceAudit = false
): Promise<AdminOverviewPayload> {
  return requestJson(`/api/admin/overview${forceAudit ? '?audit=1' : ''}`, {
    method: 'GET',
    bearerToken,
  });
}

export function adminUpdateUserPlanRequest(
  bearerToken: string | null | undefined,
  uid: string,
  payload: {
    plan?: SubscriptionPlan;
    subscriptionStatus?: SubscriptionStatus;
    accountStatus?: AccountModerationStatus;
  }
): Promise<{ ok: boolean; user: UserAccountProfile }> {
  return requestJson(`/api/admin/users/${encodeURIComponent(uid)}/plan`, {
    body: payload,
    bearerToken,
  });
}

export function adminWarnUserRequest(
  bearerToken: string | null | undefined,
  uid: string,
  message?: string
): Promise<{ ok: boolean; user: UserAccountProfile }> {
  return requestJson(`/api/admin/users/${encodeURIComponent(uid)}/warn`, {
    body: { message },
    bearerToken,
  });
}

export function adminGenerateRecoveryCodeRequest(
  bearerToken: string | null | undefined,
  uid: string
): Promise<{ ok: boolean; code: string; expiresMinutes: number; targetLabel: string }> {
  return requestJson(`/api/admin/users/${encodeURIComponent(uid)}/recovery-code`, {
    method: 'POST',
    body: {},
    bearerToken,
  });
}

export function adminDeleteUserPermanentlyRequest(
  bearerToken: string | null | undefined,
  uid: string,
  reason?: string
): Promise<{ ok: boolean; deletedUid: string; bannedIdentifiers: string[] }> {
  return requestJson(`/api/admin/users/${encodeURIComponent(uid)}/delete`, {
    body: { reason },
    bearerToken,
  });
}

export function adminDismissAbuseIncidentRequest(
  bearerToken: string | null | undefined,
  incidentId: string
): Promise<{ ok: boolean }> {
  return requestJson(`/api/admin/abuse/${encodeURIComponent(incidentId)}/dismiss`, {
    body: {},
    bearerToken,
  });
}

// --- Business Workspace API ($2.99/mo Multi-Client Portal) ---
export function fetchBusinessClientsRequest(
  bearerToken?: string | null
): Promise<{ clients: BusinessClientRecord[] }> {
  return requestJson('/api/business/clients', { method: 'GET', bearerToken });
}

export function saveBusinessClientRequest(
  bearerToken: string | null | undefined,
  payload: {
    id?: string;
    clientName: string;
    clientEmail?: string;
    clientPhone?: string;
    targetRole?: string;
    atsScore?: number;
    notes?: string;
    cvData: StructuredCvData;
    extractedText?: string;
  }
): Promise<{ ok: boolean; client: BusinessClientRecord; clients: BusinessClientRecord[] }> {
  return requestJson('/api/business/clients', {
    body: payload,
    bearerToken,
  });
}

export function deleteBusinessClientRequest(
  bearerToken: string | null | undefined,
  clientId: string
): Promise<{ ok: boolean }> {
  return requestJson(`/api/business/clients/${encodeURIComponent(clientId)}`, {
    method: 'DELETE',
    bearerToken,
  });
}

export function adminDispatchApplicationRequest(
  bearerToken: string | null | undefined,
  relayId: string,
  payload: { companyEmail?: string; alreadySentViaGmail?: boolean }
): Promise<{
  ok: boolean;
  relay: RelayApplicationRecord;
  deliveredViaResend: boolean;
  deliveryMode?: string;
  emailError?: string;
  attachmentsCount?: number;
  feedbackUrl: string;
  supportSender: string;
  clientSupportEmail?: string;
}> {
  return requestJson(`/api/admin/applications/${encodeURIComponent(relayId)}/dispatch`, {
    body: payload,
    bearerToken,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });
}

export function adminFindRelayEmailRequest(
  bearerToken: string | null | undefined,
  relayId: string
): Promise<{
  ok: boolean;
  email: string;
  phone: string;
  sourceNote: string;
  relay: RelayApplicationRecord;
}> {
  return requestJson(`/api/admin/applications/${encodeURIComponent(relayId)}/find-email`, {
    method: 'POST',
    body: {},
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export async function downloadAdminRelayFileBlob(
  bearerToken: string | null | undefined,
  relayId: string,
  piece: 'cv' | 'letter' | 'dossier-pdf' | 'dossier-html'
): Promise<{ blob: Blob; filename: string }> {
  const headers: Record<string, string> = {};
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  const resp = await fetch(
    resolveApiUrl(
      `/api/admin/applications/${encodeURIComponent(relayId)}/files/${encodeURIComponent(piece)}`
    ),
    {
      method: 'GET',
      credentials: 'include',
      headers,
    }
  );
  if (!resp.ok) {
    throw new Error(`Téléchargement impossible (${resp.status}).`);
  }
  const disp = resp.headers.get('Content-Disposition') || '';
  const match = /filename="([^"]+)"/.exec(disp);
  const defaultExt = piece === 'dossier-html' ? 'html' : 'pdf';
  const filename = match ? match[1] : `EVOLYS_${piece}.${defaultExt}`;
  const blob = await resp.blob();
  return { blob, filename };
}

export function adminToggleAutoDispatchRequest(
  bearerToken: string | null | undefined,
  relayId: string,
  autoSendEnabled: boolean
): Promise<{ ok: boolean; relay: RelayApplicationRecord }> {
  return requestJson(`/api/admin/applications/${encodeURIComponent(relayId)}/toggle-auto`, {
    body: { autoSendEnabled },
    bearerToken,
  });
}

export function adminNotifyCandidateRequest(
  bearerToken: string | null | undefined,
  relayId: string,
  payload: { title?: string; message: string }
): Promise<{ ok: boolean; notification: SmartNotification; relay: RelayApplicationRecord }> {
  return requestJson(`/api/admin/applications/${encodeURIComponent(relayId)}/notify-candidate`, {
    body: payload,
    bearerToken,
  });
}

export function adminAddCompanyContactRequest(
  bearerToken: string | null | undefined,
  payload: {
    email: string;
    companyName: string;
    lastJobTitle?: string;
    phone?: string;
    contactInfo?: string;
    locality?: string;
    jobUrl?: string;
  }
): Promise<{ ok: boolean; contact: CompanyContact }> {
  return requestJson('/api/admin/company-contacts', {
    body: payload,
    bearerToken,
  });
}

export function adminDraftNewsletterAiRequest(
  bearerToken: string | null | undefined,
  payload: {
    audience: 'users' | 'companies' | 'notification';
    topic?: string;
    segmentFilter?: string;
    category?: string;
    actionView?: string;
    tone?: string;
    objective?: string;
    companyNames?: string[];
    alsoSendEmail?: boolean;
    variationSeed?: number;
    previousSubject?: string;
  }
): Promise<{ subject: string; body: string }> {
  return requestJson('/api/admin/newsletter/ai-draft', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function adminSendUserNewsletterRequest(
  bearerToken: string | null | undefined,
  payload: { subject: string; body: string; filter: 'all' | 'subscribed' | 'trial'; alsoSendEmail?: boolean }
): Promise<{
  ok: boolean;
  campaign: NewsletterCampaign;
  pushedCount: number;
  emailSentCount: number;
  pushTargetedCount?: number;
  pushDeliveredCount?: number;
}> {
  return requestJson('/api/admin/newsletter/users', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function adminCreateNotificationRequest(
  bearerToken: string | null | undefined,
  payload: {
    title: string;
    body: string;
    category: import('../types').NotificationCategory;
    actionView: NonNullable<SmartNotification['actionView']>;
    targetMode: 'all' | 'subscribed' | 'trial' | 'expired' | 'single';
    targetUid?: string;
    alsoSendEmail?: boolean;
  }
): Promise<{
  ok: boolean;
  pushedCount: number;
  emailSentCount: number;
  pushTargetedCount?: number;
  pushDeliveredCount?: number;
  record: import('../types').AdminBroadcastNotificationRecord;
}> {
  return requestJson('/api/admin/notifications', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function adminLogCompanyNewsletterRequest(
  bearerToken: string | null | undefined,
  payload: { subject: string; body: string; recipients: string[]; sendViaServerMailer?: boolean }
): Promise<{
  ok: boolean;
  campaign: NewsletterCampaign;
  emailSentCount?: number;
  emailFailedCount?: number;
  deliveryMode?: string;
}> {
  return requestJson('/api/admin/newsletter/companies', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function fetchEventsTicketRequest(
  bearerToken?: string | null
): Promise<{ ticket: string; isAdmin: boolean }> {
  return requestJson('/api/events/ticket', {
    method: 'POST',
    body: {},
    bearerToken,
    timeoutMs: 8000,
  });
}

export function trackJobInteractionRequest(
  bearerToken: string | null | undefined,
  payload: {
    action: 'viewed' | 'applied';
    companyName: string;
    email?: string;
    phone?: string;
    contactInfo?: string;
    jobTitle?: string;
    jobUrl?: string;
    locality?: string;
    portalSource?: string;
  }
): Promise<{ ok: boolean; contact: CompanyContact | null }> {
  return requestJson('/api/jobs/track', {
    body: payload,
    bearerToken,
    timeoutMs: 8000,
  });
}

export function adminCloudExportStoreRequest(
  bearerToken?: string | null
): Promise<{
  ok: boolean;
  payloadJson: string;
  usersCount: number;
  contactsCount: number;
  applicationsCount: number;
}> {
  return requestJson('/api/admin/cloud-export-store', {
    method: 'GET',
    bearerToken,
  });
}

export function adminCloudRestoreStoreRequest(
  bearerToken: string | null | undefined,
  payload: {
    payloadJson?: string;
    firestoreUsers?: UserAccountProfile[];
    cachedUsers?: Array<UserAccountProfile | import('../types').AdminUserOverview>;
    liveContacts?: import('../types').CompanyContact[];
    liveRelays?: import('../types').RelayApplicationRecord[];
  }
): Promise<{
  ok: boolean;
  restoredUsersCount: number;
  usersCount: number;
  contactsCount: number;
  applicationsCount: number;
}> {
  return requestJson('/api/admin/cloud-restore-store', {
    body: payload,
    bearerToken,
  });
}

export function adminFetchMailConfigRequest(
  bearerToken?: string | null
): Promise<{ config: AdminMailConfigStatus }> {
  return requestJson('/api/admin/mail-config', {
    method: 'GET',
    bearerToken,
  });
}

export function adminSaveMailConfigRequest(
  bearerToken: string | null | undefined,
  payload: {
    provider: Exclude<AdminMailProvider, 'none'>;
    senderEmail: string;
    senderName?: string;
    appPassword?: string;
    smtpHost?: string;
    smtpPort?: number;
  }
): Promise<{ ok: boolean; config: AdminMailConfigStatus }> {
  return requestJson('/api/admin/mail-config', {
    body: payload,
    bearerToken,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });
}

export function adminTestMailConfigRequest(
  bearerToken: string | null | undefined,
  to?: string
): Promise<{
  ok: boolean;
  deliveredTo: string;
  mode: string;
  config: AdminMailConfigStatus;
}> {
  return requestJson('/api/admin/mail-config/test', {
    body: { to },
    bearerToken,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });
}

export function adminDeleteMailConfigRequest(
  bearerToken?: string | null
): Promise<{ ok: boolean; config: AdminMailConfigStatus }> {
  return requestJson('/api/admin/mail-config', {
    method: 'DELETE',
    bearerToken,
  });
}

// --- Public Recruiter Feedback Portal ---
export interface RecruiterPortalApplicationView {
  id: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone: string;
  company: string;
  jobTitle: string;
  jobLocation?: string;
  atsScore: number;
  matchScore: number;
  cvData: StructuredCvData;
  coverLetterText: string;
  adminDossier: RelayApplicationRecord['adminDossier'];
  status: RelayApplicationRecord['status'];
  sentToCompanyAt: string;
  recruiterFeedback?: RecruiterFeedbackPayload;
}

export function fetchRecruiterFeedbackApplicationRequest(
  token: string
): Promise<{ application: RecruiterPortalApplicationView; supportEmail: string }> {
  return requestJson(`/api/recruiter/feedback/${encodeURIComponent(token)}`, { method: 'GET' });
}

export function submitRecruiterFeedbackRequest(
  token: string,
  payload: {
    decision: 'yes' | 'no';
    recruiterName?: string;
    highlights?: string;
    interviewDate?: string;
    interviewTime?: string;
    interviewMode?: 'in_person' | 'online';
    interviewLocation?: string;
    interviewLink?: string;
    companyNotes?: string;
    candidateQuestions?: string;
    refusalReason?: string;
  }
): Promise<{ ok: boolean; decision: 'yes' | 'no'; aiCandidateMessage: string }> {
  return requestJson(`/api/recruiter/feedback/${encodeURIComponent(token)}`, {
    body: payload,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

// --- Promo Missions & Free Month Rewards ---
export function fetchMyPromoTasksRequest(
  bearerToken?: string | null
): Promise<{ submissions: PromoTaskSubmission[]; approvedMonthsCount: number }> {
  return requestJson('/api/promo-tasks', { method: 'GET', bearerToken });
}

export function submitPromoTaskRequest(
  bearerToken: string | null | undefined,
  payload: {
    taskType: PromoTaskType;
    title: string;
    description: string;
    socialHandle?: string;
    externalUrl?: string;
    mediaBase64?: string;
    mediaMimeType?: string;
  }
): Promise<{ ok: boolean; submission: PromoTaskSubmission }> {
  return requestJson('/api/promo-tasks/submit', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function adminReviewPromoTaskRequest(
  bearerToken: string | null | undefined,
  taskId: string,
  payload: { decision: 'approved' | 'rejected'; feedback?: string }
): Promise<{ ok: boolean; submission: PromoTaskSubmission; user?: UserAccountProfile }> {
  return requestJson(`/api/admin/promo-tasks/${encodeURIComponent(taskId)}/review`, {
    body: payload,
    bearerToken,
  });
}

// --- Skill Academy (Duolingo-style Training Paths + Multi-Source + Educational Web Media) ---
export function fetchAcademyStateRequest(
  bearerToken?: string | null
): Promise<{ state: AcademyState; guest?: boolean }> {
  return requestJson('/api/academy/state', { method: 'GET', bearerToken });
}

export function generateAcademyCourseRequest(
  bearerToken: string | null | undefined,
  payload: {
    skillTopic: string;
    level: 'beginner' | 'intermediate' | 'advanced';
    goal?: string;
    language?: AppLanguage;
    sourceDocumentId?: string;
    generationMode?: 'ai_topic' | 'learn_from_cv' | 'teach_from_cv' | 'from_document';
    shareWithCommunity?: boolean;
  }
): Promise<{ course: AcademyCourse; state: AcademyState; guest?: boolean }> {
  return requestJson('/api/academy/generate', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function fetchAcademyDocumentsRequest(
  bearerToken?: string | null
): Promise<{ documents: AcademySourceDocument[] }> {
  return requestJson('/api/academy/documents', { method: 'GET', bearerToken });
}

export function uploadAcademyDocumentRequest(
  bearerToken: string | null | undefined,
  payload: {
    title?: string;
    fileName?: string;
    mimeType?: string;
    fileBase64?: string;
    textContent?: string;
    visibility?: 'public' | 'private';
    language?: AppLanguage;
  }
): Promise<{ ok: boolean; document: AcademySourceDocument }> {
  return requestJson('/api/academy/documents', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function deleteAcademyDocumentRequest(
  bearerToken: string | null | undefined,
  docId: string
): Promise<{ ok: boolean }> {
  return requestJson(`/api/academy/documents/${encodeURIComponent(docId)}`, {
    method: 'DELETE',
    bearerToken,
  });
}

export function fetchAcademyRecommendationsRequest(
  bearerToken: string | null | undefined,
  payload: {
    structuredCv?: Partial<StructuredCvData> | null;
    missingKeywords?: string[];
    contentIssues?: Array<{ title?: string; explanation?: string }>;
    targetRole?: string;
    language?: AppLanguage;
  }
): Promise<AcademyCvRecommendationPayload> {
  return requestJson('/api/academy/recommendations', {
    body: payload,
    bearerToken,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });
}

export function fetchCommunityCoursesRequest(): Promise<{ courses: CommunityAcademyCourse[] }> {
  return requestJson('/api/academy/community', { method: 'GET' });
}

export function publishAcademyCourseRequest(
  bearerToken: string | null | undefined,
  payload: { courseId: string; course?: AcademyCourse }
): Promise<{
  ok: boolean;
  communityCourse: CommunityAcademyCourse;
  course?: AcademyCourse;
  state?: AcademyState;
}> {
  return requestJson('/api/academy/community/publish', {
    body: payload,
    bearerToken,
  });
}

export function enrollCommunityCourseRequest(
  bearerToken: string | null | undefined,
  communityId: string
): Promise<{
  ok: boolean;
  guest?: boolean;
  course: AcademyCourse;
  state?: AcademyState;
  enrollCount?: number;
}> {
  return requestJson(`/api/academy/community/${encodeURIComponent(communityId)}/enroll`, {
    method: 'POST',
    body: {},
    bearerToken,
  });
}

export function deleteCommunityCourseRequest(
  bearerToken: string | null | undefined,
  communityId: string
): Promise<{ ok: boolean }> {
  return requestJson(`/api/academy/community/${encodeURIComponent(communityId)}`, {
    method: 'DELETE',
    bearerToken,
  });
}

export function refreshAcademyMediaRequest(
  bearerToken: string | null | undefined,
  payload: { topic: string; courseId?: string; language?: AppLanguage }
): Promise<{ webMedia: AcademyWebMediaItem[]; coverImageUrl?: string; coverSourceName?: string }> {
  return requestJson('/api/academy/media-refresh', {
    body: payload,
    bearerToken,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });
}

export function completeAcademyDayRequest(
  bearerToken: string | null | undefined,
  payload: { courseId: string; day: number; course?: AcademyCourse }
): Promise<{ ok: boolean; guest?: boolean; gainedXp: number; course?: AcademyCourse; state?: AcademyState }> {
  return requestJson('/api/academy/complete-day', {
    body: payload,
    bearerToken,
  });
}

export function deleteAcademyCourseRequest(
  bearerToken: string | null | undefined,
  courseId: string
): Promise<{ ok: boolean; guest?: boolean; state?: AcademyState }> {
  return requestJson(`/api/academy/courses/${encodeURIComponent(courseId)}`, {
    method: 'DELETE',
    bearerToken,
  });
}

export function resetAcademyStateRequest(
  bearerToken?: string | null
): Promise<{ ok: boolean; guest?: boolean; state: AcademyState }> {
  return requestJson('/api/academy/reset', {
    method: 'POST',
    body: {},
    bearerToken,
  });
}

export function syncAcademyStateRequest(
  bearerToken: string | null | undefined,
  state: AcademyState
): Promise<{ ok: boolean; guest?: boolean; state?: AcademyState }> {
  return requestJson('/api/academy/sync', {
    method: 'POST',
    body: { state },
    bearerToken,
  });
}

// --- EVOLYS Boutique Storefront & Paystack Checkout ---
export function fetchBoutiqueProductsRequest(): Promise<{ products: BoutiqueProduct[] }> {
  return requestJson('/api/boutique/products', { method: 'GET' });
}

export function fetchBoutiqueOrdersRequest(
  bearerToken?: string | null
): Promise<{ orders: BoutiqueOrder[] }> {
  return requestJson('/api/boutique/orders', { method: 'GET', bearerToken });
}

export function checkoutBoutiqueCartRequest(
  bearerToken: string | null | undefined,
  payload: {
    items: { productId: string; quantity: number }[];
    successUrl?: string;
  }
): Promise<{
  mode: 'paystack_live' | 'paystack_test' | 'sandbox';
  sessionId: string;
  orderId: string;
  transactionId?: string;
  reference?: string;
  checkoutUrl?: string;
  totalXof: number;
  totalUsd: number;
}> {
  return requestJson('/api/boutique/checkout', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function confirmBoutiqueOrderRequest(
  bearerToken: string | null | undefined,
  payload: { sessionId?: string; transactionId?: string; reference?: string }
): Promise<{ ok: boolean; order: BoutiqueOrder }> {
  return requestJson('/api/boutique/confirm-order', {
    body: payload,
    bearerToken,
  });
}

export function fetchBoutiqueProductAccessRequest(
  bearerToken: string | null | undefined,
  productId: string
): Promise<{
  ok: boolean;
  unlocked: boolean;
  product: BoutiqueProduct;
  deliveryContent: string;
  deliveryUrl?: string;
}> {
  return requestJson(`/api/boutique/products/${encodeURIComponent(productId)}/access`, {
    method: 'GET',
    bearerToken,
  });
}

export function adminAddBoutiqueProductRequest(
  bearerToken: string | null | undefined,
  payload: {
    title: string;
    subtitle?: string;
    description?: string;
    category: BoutiqueProduct['category'];
    priceUsd: number;
    priceXof: number;
    imageKey: BoutiqueProduct['imageKey'];
    features?: string[];
    badge?: string;
    freeAccessWithoutSubscription?: boolean;
    deliveryContent?: string;
    deliveryUrl?: string;
  }
): Promise<{ ok: boolean; product: BoutiqueProduct; products: BoutiqueProduct[] }> {
  return requestJson('/api/admin/boutique/products', {
    body: payload,
    bearerToken,
  });
}

export function adminDeleteBoutiqueProductRequest(
  bearerToken: string | null | undefined,
  productId: string
): Promise<{ ok: boolean; products: BoutiqueProduct[] }> {
  return requestJson(`/api/admin/boutique/products/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
    bearerToken,
  });
}

export function fetchAppVersionRequest(): Promise<{
  version: string;
  launchDate: string;
  launchLabel: string;
}> {
  return requestJson('/api/app-version', { method: 'GET', timeoutMs: 8000 });
}

export function fetchPublicStatsRequest(): Promise<{
  registeredUsersCount: number;
  activeApplicationsCount: number;
  updatedAt: string;
}> {
  return requestJson('/api/public/stats', { method: 'GET', timeoutMs: 8000 });
}

// --- Auto-Apply Drafts ("Candidatures Automatiques - Brouillons à valider") ---
export function fetchAutoDraftsRequest(
  bearerToken?: string | null
): Promise<AutoDraftsPayload> {
  return requestJson('/api/drafts', { method: 'GET', bearerToken });
}

export function updateAutoApplyPreferencesRequest(
  bearerToken: string | null | undefined,
  payload: Partial<AutoApplyPreferences>
): Promise<{ ok: boolean } & AutoDraftsPayload> {
  return requestJson('/api/drafts/preferences', {
    body: payload,
    bearerToken,
  });
}

export function generateAutoDraftsNowRequest(
  bearerToken: string | null | undefined,
  payload?: Partial<AutoApplyPreferences>
): Promise<
  { ok: boolean; matchesCreated: number; draftsCreated: number; evaluatedCount: number } & AutoDraftsPayload
> {
  return requestJson('/api/drafts/generate', {
    body: payload || {},
    bearerToken,
    timeoutMs: JOB_SEARCH_TIMEOUT_MS,
  });
}

export function updateAutoDraftContentRequest(
  bearerToken: string | null | undefined,
  draftId: string,
  payload: {
    coverLetter?: string;
    coverLetterSubject?: string;
    adaptedCv?: Partial<StructuredCvData>;
  }
): Promise<{ ok: boolean; draft: ApplicationDraftRecord } & AutoDraftsPayload> {
  return requestJson(`/api/drafts/${encodeURIComponent(draftId)}`, {
    method: 'PATCH',
    body: payload,
    bearerToken,
  });
}

export function approveAutoDraftRequest(
  bearerToken: string | null | undefined,
  draftId: string
): Promise<
  {
    ok: boolean;
    draft: ApplicationDraftRecord;
    createdCvCopy?: SavedCvHistoryItem;
    createdApplication?: CandidateApplication;
  } & AutoDraftsPayload
> {
  return requestJson(`/api/drafts/${encodeURIComponent(draftId)}/approve`, {
    method: 'POST',
    body: {},
    bearerToken,
  });
}

export function rejectAutoDraftRequest(
  bearerToken: string | null | undefined,
  draftId: string
): Promise<{ ok: boolean; draft: ApplicationDraftRecord } & AutoDraftsPayload> {
  return requestJson(`/api/drafts/${encodeURIComponent(draftId)}/reject`, {
    method: 'POST',
    body: {},
    bearerToken,
  });
}

export function triggerDailyAutoApplyCronRequest(
  bearerToken: string | null | undefined,
  force = true
): Promise<{
  ok: boolean;
  runDate: string;
  usersProcessed: number;
  totalMatchesCreated: number;
  totalDraftsCreated: number;
}> {
  return requestJson(`/api/cron/daily-auto-apply${force ? '?force=1' : ''}`, {
    method: 'POST',
    body: { force },
    bearerToken,
    timeoutMs: JOB_SEARCH_TIMEOUT_MS,
  });
}

export function autoTickDraftsScheduleRequest(
  bearerToken: string | null | undefined,
  timezone?: string
): Promise<{ ok: boolean; triggered: boolean } & AutoDraftsPayload> {
  return requestJson('/api/drafts/auto-tick', {
    method: 'POST',
    body: { timezone },
    bearerToken,
    timeoutMs: JOB_SEARCH_TIMEOUT_MS,
  });
}

export function fetchUserGmailConfigRequest(
  bearerToken?: string | null
): Promise<{ connected: boolean; gmailEmail: string; lastTestedAt?: string }> {
  return requestJson('/api/user/gmail-config', { method: 'GET', bearerToken });
}

export function saveUserGmailConfigRequest(
  bearerToken: string | null | undefined,
  payload: { gmailEmail: string; appPassword: string }
): Promise<{
  ok: boolean;
  connected: boolean;
  gmailEmail: string;
  lastTestedAt: string;
  user: UserAccountProfile;
}> {
  return requestJson('/api/user/gmail-config', {
    method: 'POST',
    body: payload,
    bearerToken,
  });
}

export function disconnectUserGmailConfigRequest(
  bearerToken?: string | null
): Promise<{ ok: boolean; connected: boolean; gmailEmail: string }> {
  return requestJson('/api/user/gmail-config', {
    method: 'DELETE',
    bearerToken,
  });
}

export function pushDraftToUserGmailRequest(
  bearerToken: string | null | undefined,
  draftId: string,
  toEmail?: string
): Promise<{
  ok: boolean;
  folderUsed: string;
  gmailEmail: string;
  draft: ApplicationDraftRecord;
} & AutoDraftsPayload> {
  return requestJson(`/api/drafts/${encodeURIComponent(draftId)}/push-gmail-draft`, {
    method: 'POST',
    body: { toEmail },
    bearerToken,
  });
}

// --- Voice Note CV Creation ---
export async function createCvFromVoiceRequest(payload: {
  audioBase64: string;
  mimeType: string;
  targetRole?: string;
  locality?: string;
  language: AppLanguage;
}): Promise<{
  transcript: string;
  engine: string;
  analysis: CvAnalysisResult;
  recreated: RecreatedCvResult;
}> {
  const raw = await requestJson<{
    transcript: string;
    engine: string;
    analysis: Record<string, unknown>;
    recreated: RecreatedCvResult;
  }>('/api/cv/from-voice', {
    body: payload,
    timeoutMs: 65000,
  });

  const normalizedAnalysis = normalizeAnalysisResult(raw.analysis, 'CV_Vocal_EVOLYS.pdf');
  const normalizedRecreated: RecreatedCvResult = {
    ...raw.recreated,
    cv: normalizeStructuredCv(raw.recreated.cv),
    improvementsSummary: Array.isArray(raw.recreated.improvementsSummary)
      ? raw.recreated.improvementsSummary
      : [],
  };

  return {
    transcript: String(raw.transcript || ''),
    engine: String(raw.engine || 'gemini-3.5-transcribe'),
    analysis: normalizedAnalysis,
    recreated: normalizedRecreated,
  };
}

// --- Scholarships Directory & Interactive Application Simulator ---
export function searchScholarshipsRequest(
  bearerToken: string | null | undefined,
  payload: {
    query?: string;
    country?: string;
    studyLevel?: string;
    scope?: 'all' | 'national' | 'international';
    field?: string;
    cvText?: string;
    forProfile?: boolean;
    language: AppLanguage;
    refreshLive?: boolean;
  }
): Promise<{
  scholarships: ScholarshipItem[];
  groundingLinks: Array<{ title: string; url: string }>;
  refreshedAt: string;
  liveMeta?: {
    usedGoogleSearch: boolean;
    totalLiveFound: number;
    engine: string;
    error?: string;
  };
}> {
  return requestJson('/api/scholarships/search', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function fetchScholarshipSimulationsHistoryRequest(
  bearerToken?: string | null
): Promise<{ simulations: ScholarshipSimulationHistoryItem[] }> {
  return requestJson('/api/scholarships/history', { method: 'GET', bearerToken });
}

export function startScholarshipSimulationRequest(
  bearerToken: string | null | undefined,
  payload: {
    scholarship: ScholarshipItem;
    cvText?: string;
    targetRole?: string;
    language: AppLanguage;
  }
): Promise<{ pack: ScholarshipSimulationPack }> {
  return requestJson('/api/scholarships/simulate-start', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export function evaluateScholarshipSimulationRequest(
  bearerToken: string | null | undefined,
  payload: {
    scholarshipId: string;
    scholarshipTitle: string;
    scholarshipProvider: string;
    officialUrl?: string;
    eligibilityAnswers: Record<string, 'yes' | 'unsure' | 'no'>;
    checkedDocs: string[];
    totalDocsCount: number;
    formResponses: Record<string, string>;
    cvText?: string;
    language: AppLanguage;
  }
): Promise<{
  ok: boolean;
  simulation: ScholarshipSimulationHistoryItem;
  simulations: ScholarshipSimulationHistoryItem[];
  evaluation?: ScholarshipSimulationEvaluation;
}> {
  return requestJson('/api/scholarships/simulate-evaluate', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

// --- Freelance & Short Missions Hub ---
export function fetchFreelanceFeedRequest(bearerToken?: string | null): Promise<{
  posts: FreelancePostRecord[];
  myPosts: FreelancePostRecord[];
  receivedProposals: FreelanceProposalRecord[];
  sentProposals: FreelanceProposalRecord[];
}> {
  return requestJson('/api/freelance/feed', { method: 'GET', bearerToken });
}

export function createFreelancePostRequest(
  bearerToken: string | null | undefined,
  payload: {
    kind: FreelancePostKind;
    title: string;
    category: string;
    description: string;
    skills: string[] | string;
    budgetLabel: string;
    durationLabel: string;
    remote: boolean;
    locality: string;
    portfolioUrl?: string;
    availabilityLabel?: string;
  }
): Promise<{ ok: boolean; post: FreelancePostRecord }> {
  return requestJson('/api/freelance/posts', {
    body: payload,
    bearerToken,
  });
}

export function updateFreelancePostRequest(
  bearerToken: string | null | undefined,
  postId: string,
  payload: { status?: 'open' | 'paused' | 'closed'; title?: string; description?: string }
): Promise<{ ok: boolean; post: FreelancePostRecord }> {
  return requestJson(`/api/freelance/posts/${encodeURIComponent(postId)}`, {
    method: 'PATCH',
    body: payload,
    bearerToken,
  });
}

export function deleteFreelancePostRequest(
  bearerToken: string | null | undefined,
  postId: string
): Promise<{ ok: boolean }> {
  return requestJson(`/api/freelance/posts/${encodeURIComponent(postId)}`, {
    method: 'DELETE',
    bearerToken,
  });
}

export function connectFreelancePostRequest(
  bearerToken: string | null | undefined,
  postId: string,
  payload: {
    message: string;
    proposedRate?: string;
    availability?: string;
    portfolioUrl?: string;
    proposerHeadline?: string;
  }
): Promise<{ ok: boolean; proposal: FreelanceProposalRecord }> {
  return requestJson(`/api/freelance/posts/${encodeURIComponent(postId)}/connect`, {
    body: payload,
    bearerToken,
  });
}

export function updateFreelanceProposalStatusRequest(
  bearerToken: string | null | undefined,
  proposalId: string,
  payload: { status: 'in_discussion' | 'accepted' | 'declined'; ownerReply?: string }
): Promise<{ ok: boolean; proposal: FreelanceProposalRecord }> {
  return requestJson(`/api/freelance/proposals/${encodeURIComponent(proposalId)}/status`, {
    method: 'PATCH',
    body: payload,
    bearerToken,
  });
}

export function searchOnlineFreelanceJobsRequest(
  bearerToken: string | null | undefined,
  payload: { query?: string; skills?: string[]; locality?: string; language: AppLanguage }
): Promise<{ jobs: OnlineFreelanceJobItem[]; groundingLinks: Array<{ title: string; url: string }> }> {
  return requestJson('/api/freelance/search-online', {
    body: payload,
    bearerToken,
    timeoutMs: AI_HEAVY_TIMEOUT_MS,
  });
}

export interface LanguageVoiceTurnResponse {
  replyText: string;
  translation: string;
  correctionTip: string;
  pronunciationHint: string;
  suggestedReplies: string[];
  grammarScore: number;
  engine: string;
}

export function languageVoiceChatTurnRequest(
  bearerToken: string | null | undefined,
  payload: {
    targetLanguage: string;
    targetLanguageCode: string;
    level: 'beginner' | 'intermediate' | 'advanced';
    scenario: string;
    userMessage: string;
    history?: Array<{ role: 'user' | 'tutor'; text: string }>;
    sessionSeed?: number;
    scenarioId?: string;
    uiLanguage: AppLanguage;
  }
): Promise<LanguageVoiceTurnResponse> {
  return requestJson('/api/academy/language-chat', {
    body: payload,
    bearerToken,
    timeoutMs: 12000,
  });
}

export function getLanguageTtsAudioUrl(text: string, langCode: string): string {
  const cleanText = String(text || '').trim().slice(0, 320);
  const cleanLang = String(langCode || 'en').trim().slice(0, 16);
  return `/api/academy/language-tts?lang=${encodeURIComponent(cleanLang)}&text=${encodeURIComponent(cleanText)}`;
}

export function transcribeLanguageAudioRequest(
  bearerToken: string | null | undefined,
  payload: {
    audioBase64: string;
    mimeType: string;
    targetLanguageCode: string;
  }
): Promise<{ transcript: string; engine: string }> {
  return requestJson('/api/academy/language-transcribe', {
    body: payload,
    bearerToken,
    timeoutMs: 14000,
  });
}




