import express, { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import { EventEmitter } from 'events';
import fs from 'fs';
import net from 'net';
import nodemailer from 'nodemailer';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import QRCode from 'qrcode';
import { Db, MongoClient } from 'mongodb';
import { createClerkClient, verifyToken } from '@clerk/express';
import {
  analyzeCvLocally,
  assertPublicExternalHostname,
  AutoApplyAgentDraftOutput,
  AutoApplyAgentMatchOutput,
  companyCompatibilityLocally,
  compareOfferLocally,
  coverLetterLocally,
  createCvFromScratchAi,
  discoverEducationalWebMediaAi,
  draftCreativeAdminMailLocally,
  evaluateScholarshipSimulationAi,
  extractExternalOfferWithUrlContext,
  extractLinkedInPublicProfile,
  extractTextFromUpload,
  findCompanyHrEmailAi,
  formatStructuredCvTextServer,
  generateAcademyCourseAi,
  generateAutoApplicationDraftsAgent,
  generateScholarshipSimulationAi,
  HttpError,
  interviewPrepLocally,
  isPortalEmailAddress,
  isPrivateOrLocalIpOrHost,
  languageVoiceChatTurnAi,
  parseCvLocally,
  pickUniqueCourseCoverFromMedia,
  recommendAcademyFromCvAi,
  recreateCvLocally,
  runResilientJsonAi,
  sanitizeEmployerCompanyName,
  ScholarshipCatalogRecord,
  ScholarshipSimulationEvaluationServer,
  scrapeExternalOfferHtml,
  searchLocalizedJobsPipeline,
  searchOnlineFreelanceJobsAi,
  searchScholarshipsAi,
  StructuredCvData,
  summarizeAcademyDocumentAi,
  transcribeLanguageAudioAi,
  transcribeVoiceNoteAi,
} from './aiEngine.js';
import {
  appendDraftToGmailImap,
  buildDraftMimeBuffer,
  decryptGmailAppSecret,
  encryptGmailAppSecret,
  normalizeGoogleAppPassword,
  verifyUserGmailAppCredentials,
} from './gmailUserBridge.js';
import {
  APPLICATION_SENDER_EMAIL,
  buildAnimatedRadarDossierHtml,
  buildCoverLetterPdfBuffer,
  buildCvPdfBuffer,
  buildDossierPdfBuffer,
  CLIENT_SUPPORT_EMAIL,
  computeOptimisticRadarScores,
} from './dossierBuilder.js';
import { ensureB2BIndexes } from './db/mongo.js';
import { createPlatformCoreRouter } from './modules/core/router.js';
import { createOrganizationsRouter } from './modules/orgs/router.js';
import { createJobsRouter } from './modules/jobs/router.js';
import { createAtsRouter } from './modules/ats/router.js';
import { createOrgBillingRouter } from './modules/billing/router.js';
import { createOutlookOAuthRouter } from './modules/emailOAuth/outlookRouter.js';
import { createIntegrationsRouter } from './modules/integrations/router.js';
import {
  generateVapidKeys,
  PushSubscriptionRecord,
  sendWebPushNotification,
  VapidKeysPair,
} from './webPush.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CUSTOM_STORE_DIR = (process.env.EVOLYS_STORE_DIR || '').trim();
const DEFAULT_DATA_DIR =
  CUSTOM_STORE_DIR ||
  (process.env.VERCEL
    ? path.join(os.tmpdir(), 'evolys-data')
    : path.resolve(__dirname, '..', '.data'));
const FALLBACK_TMP_DIR = path.join(os.tmpdir(), 'evolys-data');

let activeDataDir = DEFAULT_DATA_DIR;

function deriveDeterministicSecretVariants(): {
  primary: string;
  stableProjectKey: string;
  variants: string[];
} {
  const anchor = 'evolys-cv-studio-v2-session-anchor';
  let projectId = '';
  let appId = '';
  let firestoreDatabaseId = '';
  try {
    const cfgPath = path.resolve(__dirname, '..', 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
        appId?: string;
        firestoreDatabaseId?: string;
      };
      projectId = String(parsed.projectId || '').trim();
      appId = String(parsed.appId || '').trim();
      firestoreDatabaseId = String(parsed.firestoreDatabaseId || '').trim();
    }
  } catch {
    // Ignore missing firebase config
  }
  const stableEnvHints = [
    process.env.PAYSTACK_PUBLIC_KEY,
    process.env.LINKEDIN_CLIENT_ID,
    process.env.RESEND_FROM_EMAIL,
  ]
    .map((v) => String(v || '').trim())
    .filter((v) => v && !v.startsWith('MY_'));

  const buildHash = (parts: string[]) =>
    crypto.createHash('sha256').update(parts.filter(Boolean).join('::')).digest('hex');

  const stableProjectKey = buildHash([anchor, projectId, appId, firestoreDatabaseId]);
  const currentParts = [anchor, projectId, appId, firestoreDatabaseId, ...stableEnvHints];
  const legacyNoDbParts = [anchor, projectId, appId, ...stableEnvHints];
  const minimalAppParts = [anchor, projectId, appId];
  const projectOnlyParts = [anchor, projectId];
  const anchorOnlyParts = [anchor];

  const envHintSubsets: string[] = [
    buildHash([anchor, projectId, appId, firestoreDatabaseId]),
    ...stableEnvHints.map((h) => buildHash([anchor, projectId, appId, firestoreDatabaseId, h])),
    ...stableEnvHints.map((h) => buildHash([anchor, projectId, appId, h])),
  ];

  const primary = buildHash(currentParts);
  const variants = Array.from(
    new Set([
      primary,
      stableProjectKey,
      buildHash(legacyNoDbParts),
      buildHash(minimalAppParts),
      buildHash(projectOnlyParts),
      buildHash(anchorOnlyParts),
      ...envHintSubsets,
    ])
  );
  return { primary, stableProjectKey, variants };
}

function resolveSessionSecrets(): {
  primary: string;
  accepted: string[];
  cloudPrimary: string;
  cloudAccepted: string[];
} {
  const sessionAccepted = new Set<string>();
  const envSecret = (process.env.AUTH_SESSION_SECRET || '').trim();
  const cloudMasterEnv = (process.env.EVOLYS_CLOUD_MASTER_KEY || '').trim();
  const { stableProjectKey, variants } = deriveDeterministicSecretVariants();
  const publicVariantSet = new Set(variants);

  // Cloud snapshot keys preserve backward-compatibility for decrypting legacy MongoDB documents
  const cloudPrimary =
    cloudMasterEnv.length >= 16
      ? cloudMasterEnv
      : envSecret.length >= 16
        ? envSecret
        : stableProjectKey;

  // Session HMAC signing key MUST NEVER rely on public firebase-applet-config.json
  const privateEnvParts = [
    process.env.EVOLYS_CLOUD_MASTER_KEY,
    process.env.MONGODB_URI,
    process.env.CLERK_SECRET_KEY,
    process.env.GEMINI_API_KEY,
    process.env.PAYSTACK_SECRET_KEY,
    process.env.STRIPE_SECRET_KEY,
    process.env.RESEND_API_KEY,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  ]
    .map((v) => String(v || '').trim())
    .filter((v) => v.length >= 8 && !v.startsWith('MY_'));

  const derivedPrivateServerKey =
    privateEnvParts.length > 0
      ? crypto
          .createHmac('sha256', 'evolys-private-session-v3')
          .update(privateEnvParts.join('::'))
          .digest('hex')
      : '';

  let fileSecret = '';
  let pinnedActiveDir = false;
  const tryDirs = [CUSTOM_STORE_DIR, DEFAULT_DATA_DIR, FALLBACK_TMP_DIR].filter(
    (d, i, arr) => Boolean(d) && arr.indexOf(d) === i
  );
  for (const dir of tryDirs) {
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const secretFile = path.join(dir, '.session-secret');
      if (fs.existsSync(secretFile)) {
        const existing = fs.readFileSync(secretFile, 'utf8').trim();
        if (existing.length >= 16 && !publicVariantSet.has(existing)) {
          fileSecret = existing;
          sessionAccepted.add(existing);
        } else {
          // Rotate away from predictable public-config-derived legacy secret files
          const rotated = crypto.randomBytes(32).toString('hex');
          fs.writeFileSync(secretFile, rotated, { encoding: 'utf8', mode: 0o600 });
          if (!fileSecret) fileSecret = rotated;
          sessionAccepted.add(rotated);
        }
      } else {
        const generated =
          envSecret.length >= 16
            ? envSecret
            : derivedPrivateServerKey || crypto.randomBytes(32).toString('hex');
        fs.writeFileSync(secretFile, generated, { encoding: 'utf8', mode: 0o600 });
        if (!fileSecret) fileSecret = generated;
        sessionAccepted.add(generated);
      }
      if (!pinnedActiveDir) {
        activeDataDir = dir;
        pinnedActiveDir = true;
      }
    } catch {
      // Ignore directory permission or read-only filesystem error
    }
  }

  // Stable key anchored strictly to persistence/master secrets so adding Clerk, Paystack, or Gemini keys
  // NEVER rotates SESSION_SECRET or breaks existing cookies / encrypted vaults!
  const stableCoreAnchor = (
    process.env.EVOLYS_CLOUD_MASTER_KEY ||
    process.env.AUTH_SESSION_SECRET ||
    process.env.MONGODB_URI ||
    process.env.MONGO_URL ||
    ''
  ).trim();
  const stableCoreSessionKey =
    stableCoreAnchor.length >= 16
      ? crypto
          .createHmac('sha256', 'evolys-core-session-v4')
          .update(stableCoreAnchor)
          .digest('hex')
      : '';

  const primary =
    envSecret.length >= 16
      ? envSecret
      : stableCoreSessionKey || derivedPrivateServerKey || fileSecret || crypto.randomBytes(32).toString('hex');

  sessionAccepted.add(primary);
  if (stableCoreSessionKey) {
    sessionAccepted.add(stableCoreSessionKey);
  }
  if (derivedPrivateServerKey) {
    sessionAccepted.add(derivedPrivateServerKey);
  }
  if (envSecret.length >= 16) {
    sessionAccepted.add(envSecret);
  }

  const allSessionAccepted = Array.from(sessionAccepted);
  return {
    primary,
    accepted: allSessionAccepted,
    cloudPrimary,
    cloudAccepted: Array.from(
      new Set([cloudPrimary, stableProjectKey, ...variants, ...allSessionAccepted])
    ),
  };
}

const {
  primary: SESSION_SECRET,
  accepted: ACCEPTED_SESSION_SECRETS,
  cloudPrimary: CLOUD_SNAPSHOT_PRIMARY_KEY,
  cloudAccepted: CLOUD_SNAPSHOT_ACCEPTED_KEYS,
} = resolveSessionSecrets();
const TRIAL_DAYS = 0;
const EVOLYS_FREE_MODE = true;
const SESSION_COOKIE_NAME = 'evolys_session';
const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const NOTIFICATION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const APP_VERSION = process.env.APP_VERSION || '2026.05.29-launch';
const ADMIN_EMAILS = new Set(['evolys.support@icloud.com', 'artifexoption@gmail.com']);
const SUPPORT_EMAIL = CLIENT_SUPPORT_EMAIL;
const AUTO_DISPATCH_DELAY_MS = 0;

const realtimeBus = new EventEmitter();
realtimeBus.setMaxListeners(200);

function emitAdminEvent(type: string, data: unknown = { at: new Date().toISOString() }): void {
  realtimeBus.emit('event', { targetRole: 'admin', type, data });
}

interface AdminStatsDossierServer {
  atsScore: number;
  matchScore: number;
  overallVerdict: string;
  executiveSummary: string;
  keyStrengths: string[];
  priorityGaps: string[];
  interviewQuestionsToAsk: string[];
  salaryOrSeniorityHint: string;
  radarScores?: { axis: string; score: number }[];
  generatedAt: string;
}

interface RecruiterFeedbackServer {
  decision: 'yes' | 'no';
  respondedAt: string;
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

interface RelayApplicationRecordServer {
  id: string;
  ownerUid: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone: string;
  company: string;
  companyEmail?: string;
  companyPhone?: string;
  contactInfo?: string;
  jobTitle: string;
  jobLocation?: string;
  jobUrl?: string;
  jobDescription: string;
  atsScore: number;
  matchScore: number;
  cvData: StructuredCvData;
  coverLetterText: string;
  adminDossier: AdminStatsDossierServer;
  status: 'queued_10m' | 'sent_to_company' | 'interview_invited' | 'declined';
  autoSendEnabled: boolean;
  queuedAt: string;
  scheduledSendAt: string;
  sentToCompanyAt?: string;
  emailDeliveryMode?: 'resend' | 'gmail_ready' | 'admin_icloud' | 'admin_gmail' | 'admin_smtp';
  dispatchNote?: string;
  recruiterToken: string;
  recruiterFeedback?: RecruiterFeedbackServer;
  aiCandidateMessage?: string;
  candidateNote?: string;
  createdAt: string;
  updatedAt: string;
}

interface SmartNotificationServer {
  id: string;
  title: string;
  body: string;
  category:
    | 'application'
    | 'interview'
    | 'refusal'
    | 'job_alert'
    | 'newsletter'
    | 'coach'
    | 'warning'
    | 'promo_reward'
    | 'academy'
    | 'boutique'
    | 'scholarship'
    | 'freelance';
  read: boolean;
  createdAt: string;
  actionView?:
    | 'analysis'
    | 'recreate'
    | 'tools'
    | 'applications'
    | 'drafts'
    | 'business'
    | 'settings'
    | 'admin'
    | 'academy'
    | 'missions'
    | 'boutique'
    | 'scholarships'
    | 'freelance';
  meta?: Record<string, string>;
}

interface ContactUserInteractionServer {
  uid: string;
  userName: string;
  userEmail: string;
  jobTitle?: string;
  action: 'viewed' | 'applied';
  at: string;
}

interface CompanyContactServer {
  id: string;
  email: string;
  phone?: string;
  contactInfo?: string;
  companyName: string;
  lastJobTitle?: string;
  jobUrl?: string;
  locality?: string;
  portalSource?: string;
  source: 'ai_job_search' | 'url_parse' | 'application' | 'manual';
  discoveredByName?: string;
  discoveredByEmail?: string;
  viewedByUsers?: ContactUserInteractionServer[];
  appliedByUsers?: ContactUserInteractionServer[];
  addedAt: string;
  updatedAt?: string;
}

interface AdminMailConfigServer {
  provider: 'icloud' | 'gmail' | 'custom';
  senderEmail: string;
  senderName: string;
  smtpHost: string;
  smtpPort: number;
  secure: boolean;
  encryptedPassword: string;
  updatedAt: string;
  lastVerifiedAt?: string;
  lastError?: string;
}

interface NewsletterCampaignServer {
  id: string;
  audience: 'users' | 'companies';
  channel: 'in_app_and_email' | 'gmail' | 'admin_mailer';
  subject: string;
  body: string;
  recipientCount: number;
  recipientsSample: string[];
  sentAt: string;
  sentByEmail: string;
}

interface AdminBroadcastNotificationServer {
  id: string;
  title: string;
  body: string;
  category: SmartNotificationServer['category'];
  actionView: NonNullable<SmartNotificationServer['actionView']>;
  targetMode: 'all' | 'subscribed' | 'trial' | 'expired' | 'single';
  targetUid?: string;
  targetLabel?: string;
  recipientCount: number;
  emailSentCount: number;
  createdAt: string;
  sentByEmail: string;
}

interface TrackedCvIdentity {
  signature: string;
  nameNorm: string;
  displayName: string;
  emailNorm: string;
  phoneNorm: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

interface AbuseIncidentServer {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  plan: 'trial' | 'standard' | 'business' | 'premium' | 'free';
  action: 'analyze' | 'recreate' | 'tailor' | 'cover_letter';
  accountOwnerName: string;
  detectedCvName: string;
  detectedCvEmail?: string;
  detectedCvPhone?: string;
  distinctIdentitiesSeen: string[];
  aiVerdict: string;
  severity: 'medium' | 'high' | 'critical';
  riskScore: number;
  reason: string;
  blocked: boolean;
  resolved?: boolean;
  createdAt: string;
}

interface BusinessClientServer {
  id: string;
  clientName: string;
  clientEmail?: string;
  clientPhone?: string;
  targetRole?: string;
  atsScore: number;
  notes?: string;
  cvData: StructuredCvData;
  extractedText?: string;
  updatedAt: string;
  createdAt: string;
}

interface BannedIdentifierRecord {
  reason: string;
  bannedAt: string;
  bannedBy: string;
}

interface ServerUserRecord {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  identifierKey: string;
  passwordHash: string;
  salt: string;
  verified: boolean;
  otpCode?: string;
  otpExpiresAt?: number;
  otpAttempts?: number;
  resetCodeHash?: string;
  resetCodeSalt?: string;
  resetCodeExpiresAt?: number;
  resetCodeAttempts?: number;
  resetCodeLastSentAt?: number;
  totpEnabled?: boolean;
  totpSecretEncrypted?: string;
  totpPendingEncrypted?: string;
  totpVerifiedAt?: string;
  totpLastUsedStep?: number;
  totpFailedAttempts?: number;
  totpLockedUntil?: number;
  loginFailedAttempts?: number;
  loginLockedUntil?: number;
  locality: string;
  accountType?: 'personal' | 'company';
  companyName?: string;
  plan: 'trial' | 'standard' | 'business' | 'premium' | 'free';
  subscriptionStatus: 'trialing' | 'active' | 'expired' | 'canceled';
  freeAccessSince?: string;
  clerkUserId?: string;
  accountStatus?: 'active' | 'warned' | 'suspended' | 'deleted';
  warningCount?: number;
  abuseRiskScore?: number;
  lastWarningMessage?: string;
  trackedCvIdentities?: TrackedCvIdentity[];
  trialStartedAt: string;
  trialEndsAt: string;
  promoAccessEndsAt?: string;
  stripeCustomerId?: string;
  paystackReference?: string;
  photoDataUrl?: string;
  targetRole?: string;
  headline?: string;
  profileLocked?: boolean;
  welcomeNotified?: boolean;
  authSource?: string;
  lastSeenAt?: string;
  lastActionLabel?: string;
  lastActionAt?: string;
  gmailIntegration?: {
    email: string;
    appPasswordEncrypted: string;
    connectedAt: string;
    lastTestedAt?: string;
    verified: boolean;
  };
  createdAt: string;
}

interface UserActivityLogServer {
  id: string;
  uid: string;
  userName: string;
  userEmail: string;
  actionType: string;
  label: string;
  detail?: string;
  view?: string;
  createdAt: string;
}

interface PendingCheckoutRecord {
  sessionId: string;
  plan: 'standard' | 'business' | 'premium';
  paymentMethod: string;
  amountXof: number;
  paystackReference?: string;
  uid?: string;
  email?: string;
  createdAt: number;
}

interface RedeemedTransactionRecord {
  uid: string;
  plan: 'standard' | 'business';
  redeemedAt: string;
}

interface PromoTaskSubmissionServer {
  id: string;
  ownerUid: string;
  authorName: string;
  authorEmail: string;
  taskType: 'promo_video' | 'promo_poster' | 'social_share';
  title: string;
  description: string;
  socialHandle?: string;
  externalUrl?: string;
  mediaFileName?: string;
  mediaMimeType?: string;
  mediaUrl?: string;
  status: 'pending' | 'approved' | 'rejected';
  rewardGrantedDays?: number;
  adminFeedback?: string;
  createdAt: string;
  reviewedAt?: string;
}

interface AcademyWebMediaItemServer {
  id: string;
  kind: 'image' | 'draw' | 'schema' | 'article';
  title: string;
  url?: string;
  thumbnailUrl?: string;
  sourceName?: string;
  caption?: string;
}

interface AcademyAnimatedDiagramServer {
  title: string;
  subtitle?: string;
  nodes: { id: string; label: string; detail: string; metric?: string }[];
  drawCaption?: string;
  drawCallouts?: string[];
}

interface AcademyDayModuleServer {
  day: number;
  unitOrder?: number;
  unitTitle?: string;
  unitDescription?: string;
  title: string;
  durationLabel: string;
  xpReward: number;
  objective?: string;
  conceptSummary: string;
  example?: string;
  keyTakeaways: string[];
  practicalExercise: string;
  recap?: string;
  interactiveSteps?: {
    id: string;
    title: string;
    visualType: 'concept' | 'checklist' | 'comparison' | 'scenario' | 'example' | 'workflow' | 'pitch';
    body: string;
    promptQuestion?: string;
    revealAnswer?: string;
  }[];
  animatedDiagram?: AcademyAnimatedDiagramServer;
  webMedia?: AcademyWebMediaItemServer[];
  quiz: {
    id?: string;
    type?:
      | 'mcq'
      | 'scenario'
      | 'error_spotting'
      | 'best_step'
      | 'true_false'
      | 'fill_blank'
      | 'order_steps';
    question: string;
    snippet?: string;
    options: string[];
    correctIndex: number;
    orderedItems?: string[];
    hint?: string;
    explanation: string;
  }[];
  completed: boolean;
  completedAt?: string;
}

interface AcademyCourseServer {
  id: string;
  skillTopic: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  goal?: string;
  estimatedDuration?: string;
  estimatedOutcome: string;
  masteryChecklist?: string[];
  sourceType?: 'ai' | 'cv_profile' | 'user_document' | 'admin_document' | 'community';
  sourceDocumentId?: string;
  sourceDocumentTitle?: string;
  authorName?: string;
  authorRole?: 'user' | 'admin' | 'ai';
  coverImageUrl?: string;
  coverSourceName?: string;
  webResources?: AcademyWebMediaItemServer[];
  isPublished?: boolean;
  communityCourseId?: string;
  days: AcademyDayModuleServer[];
  createdAt: string;
  updatedAt: string;
}

interface AcademyStateServer {
  xpTotal: number;
  streakDays: number;
  lastCompletedDate?: string;
  courses: AcademyCourseServer[];
}

interface AcademySourceDocumentServer {
  id: string;
  ownerUid: string;
  authorName: string;
  authorRole: 'user' | 'admin';
  isOfficialAdmin: boolean;
  title: string;
  fileName: string;
  mimeType: string;
  summary: string;
  suggestedTopic: string;
  suggestedLevel: 'beginner' | 'intermediate' | 'advanced';
  keyConcepts: string[];
  extractedText: string;
  visibility: 'public' | 'private';
  usageCount: number;
  createdAt: string;
}

interface CommunityAcademyCourseServer {
  id: string;
  ownerUid: string;
  authorName: string;
  authorRole: 'user' | 'admin';
  isOfficialAdmin: boolean;
  sourceType: 'ai' | 'cv_profile' | 'user_document' | 'admin_document' | 'community';
  sourceDocumentId?: string;
  sourceDocumentTitle?: string;
  skillTopic: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  estimatedOutcome: string;
  lessonsCount: number;
  enrollCount: number;
  coverImageUrl?: string;
  coverSourceName?: string;
  webResources?: AcademyWebMediaItemServer[];
  course: AcademyCourseServer;
  createdAt: string;
  publishedAt: string;
}

interface BoutiqueProductServer {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  category: 'cv_pack' | 'coaching' | 'linkedin' | 'bundle';
  priceUsd: number;
  priceXof: number;
  imageKey: 'cv_pack' | 'interview_coaching' | 'linkedin_kit' | 'career_bundle';
  imageUrl: string;
  features: string[];
  badge?: string;
  deliveryType: 'instant_download' | 'session_booking';
  active: boolean;
  freeAccessWithoutSubscription?: boolean;
  deliveryContent?: string;
  deliveryUrl?: string;
}

interface BoutiqueOrderItemServer {
  productId: string;
  title: string;
  quantity: number;
  unitPriceXof: number;
  unitPriceUsd: number;
}

interface BoutiqueOrderServer {
  id: string;
  ownerUid: string;
  buyerName: string;
  buyerEmail: string;
  items: BoutiqueOrderItemServer[];
  totalXof: number;
  totalUsd: number;
  status: 'pending' | 'paid' | 'fulfilled';
  paymentMode: 'paystack_live' | 'paystack_test' | 'sandbox';
  paystackReference?: string;
  sessionId: string;
  createdAt: string;
  paidAt?: string;
}

interface AutoApplyPreferencesServer {
  enabled: boolean;
  city: string;
  contractTypes: Array<'CDI' | 'CDD' | 'Stage' | 'Alternance'>;
  sector: string;
  targetRole: string;
  scheduleTime?: string;
  timezone?: string;
  frequency?: 'daily' | 'weekdays';
  updatedAt: string;
}

type JobMatchRecordServer = AutoApplyAgentMatchOutput;

interface ApplicationDraftRecordServer extends Omit<AutoApplyAgentDraftOutput, 'status'> {
  status: 'pending' | 'approved' | 'rejected';
  validatedAt?: string;
  rejectedAt?: string;
  gmailDraftCreatedAt?: string;
  gmailDraftEmail?: string;
}

interface ScholarshipSimulationHistoryServer {
  id: string;
  userUid: string;
  scholarshipId: string;
  scholarshipTitle: string;
  provider: string;
  officialUrl?: string;
  evaluation: ScholarshipSimulationEvaluationServer;
  createdAt: string;
}

interface FreelancePostServer {
  id: string;
  ownerUid: string;
  authorName: string;
  authorEmail: string;
  authorPhone?: string;
  kind: 'talent_offer' | 'client_mission' | 'recruiter_gig';
  title: string;
  category: string;
  description: string;
  skills: string[];
  budgetLabel: string;
  durationLabel: string;
  remote: boolean;
  locality: string;
  portfolioUrl?: string;
  availabilityLabel?: string;
  status: 'open' | 'paused' | 'closed';
  applicationsCount: number;
  createdAt: string;
  updatedAt: string;
}

interface FreelanceProposalServer {
  id: string;
  postId: string;
  postTitle: string;
  postKind: 'talent_offer' | 'client_mission' | 'recruiter_gig';
  postOwnerUid: string;
  postOwnerName: string;
  postOwnerEmail?: string;
  postOwnerPhone?: string;
  proposerUid: string;
  proposerName: string;
  proposerEmail: string;
  proposerPhone?: string;
  proposerHeadline?: string;
  message: string;
  proposedRate?: string;
  availability?: string;
  portfolioUrl?: string;
  status: 'pending' | 'in_discussion' | 'accepted' | 'declined';
  ownerReply?: string;
  createdAt: string;
  updatedAt: string;
}

interface StoreShape {
  users: Record<string, ServerUserRecord>;
  workspaces: Record<
    string,
    {
      cvs: unknown[];
      applications: unknown[];
    }
  >;
  pendingCheckouts: Record<string, PendingCheckoutRecord>;
  redeemedTransactions: Record<string, RedeemedTransactionRecord>;
  relayApplications: Record<string, RelayApplicationRecordServer>;
  deletedRelayTokens: Record<
    string,
    { deletedAt: string; candidateName?: string; company?: string }
  >;
  notifications: Record<string, SmartNotificationServer[]>;
  companyContacts: Record<string, CompanyContactServer>;
  newsletters: NewsletterCampaignServer[];
  adminNotifications?: AdminBroadcastNotificationServer[];
  abuseIncidents: AbuseIncidentServer[];
  bannedIdentifiers: Record<string, BannedIdentifierRecord>;
  businessClients: Record<string, BusinessClientServer[]>;
  promoTasks: Record<string, PromoTaskSubmissionServer>;
  academy: Record<string, AcademyStateServer>;
  academyDocuments: Record<string, AcademySourceDocumentServer>;
  academyCommunityCourses: Record<string, CommunityAcademyCourseServer>;
  boutiqueProducts: BoutiqueProductServer[];
  boutiqueOrders: BoutiqueOrderServer[];
  jobMatches?: Record<string, JobMatchRecordServer[]>;
  applicationDrafts?: Record<string, ApplicationDraftRecordServer[]>;
  autoApplyPreferences?: Record<string, AutoApplyPreferencesServer>;
  lastAutoApplyCronDate?: string;
  adminMailConfig?: AdminMailConfigServer;
  registeredUsersHighWatermark?: number;
  vapidKeys?: VapidKeysPair;
  pushSubscriptions?: Record<string, PushSubscriptionRecord[]>;
  activityLogs?: UserActivityLogServer[];
  scholarshipSimulations?: Record<string, ScholarshipSimulationHistoryServer[]>;
  freelancePosts?: Record<string, FreelancePostServer>;
  freelanceProposals?: Record<string, FreelanceProposalServer>;
}

const LEGACY_DEMO_BOUTIQUE_IDS = new Set([
  'prod_cv_pack_exec',
  'prod_interview_coaching',
  'prod_linkedin_kit',
  'prod_career_bundle',
]);

const DEFAULT_BOUTIQUE_PRODUCTS: BoutiqueProductServer[] = [];

function getStorePath(): string {
  return path.join(activeDataDir, 'evolys-store.json');
}

function pruneOldNotificationsInMap(
  notifMap: Record<string, SmartNotificationServer[]>
): { cleaned: Record<string, SmartNotificationServer[]>; prunedAny: boolean } {
  const cutoffMs = Date.now() - NOTIFICATION_RETENTION_MS;
  const cleaned: Record<string, SmartNotificationServer[]> = {};
  let prunedAny = false;

  for (const [uid, list] of Object.entries(notifMap || {})) {
    const arr = Array.isArray(list) ? list : [];
    const kept = arr.filter((n) => {
      const ts = n?.createdAt ? new Date(n.createdAt).getTime() : 0;
      return Number.isFinite(ts) && ts >= cutoffMs;
    });
    if (kept.length !== arr.length) {
      prunedAny = true;
    }
    cleaned[uid] = kept;
  }

  return { cleaned, prunedAny };
}

function createEmptyStore(): StoreShape {
  return {
    users: {},
    workspaces: {},
    pendingCheckouts: {},
    redeemedTransactions: {},
    relayApplications: {},
    deletedRelayTokens: {},
    notifications: {},
    companyContacts: {},
    newsletters: [],
    adminNotifications: [],
    abuseIncidents: [],
    bannedIdentifiers: {},
    businessClients: {},
    promoTasks: {},
    academy: {},
    academyDocuments: {},
    academyCommunityCourses: {},
    boutiqueProducts: [],
    boutiqueOrders: [],
    jobMatches: {},
    applicationDrafts: {},
    autoApplyPreferences: {},
    lastAutoApplyCronDate: undefined,
    adminMailConfig: undefined,
    vapidKeys: undefined,
    pushSubscriptions: {},
    activityLogs: [],
    scholarshipSimulations: {},
    freelancePosts: {},
    freelanceProposals: {},
  };
}

let cachedStore: StoreShape | null = null;

function isAutomatedTestUserRecord(u: { email?: string; firstName?: string; lastName?: string } | null | undefined): boolean {
  if (!u) return false;
  const em = String(u.email || '').trim().toLowerCase();
  const fn = String(u.firstName || '').trim().toLowerCase();
  const ln = String(u.lastName || '').trim().toLowerCase();
  return (
    em.endsWith('@evolys.test') ||
    em.startsWith('test_compaction_') ||
    (fn === 'test' && ln === 'user' && (!em || em.includes('test')))
  );
}

function parseStoreFromFile(storePath: string): { store: StoreShape; mtimeMs: number } | null {
  try {
    if (!fs.existsSync(storePath)) return null;
    const stat = fs.statSync(storePath);
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw);
    const savedProducts = (Array.isArray(parsed.boutiqueProducts) ? parsed.boutiqueProducts : []).filter(
      (p: BoutiqueProductServer) => p && !LEGACY_DEMO_BOUTIQUE_IDS.has(String(p.id || ''))
    );
    const rawUsers: Record<string, ServerUserRecord> = parsed.users || {};
    const cleanedUsers: Record<string, ServerUserRecord> = {};
    const removedTestUids = new Set<string>();
    for (const [uid, u] of Object.entries(rawUsers)) {
      if (isAutomatedTestUserRecord(u)) {
        removedTestUids.add(uid);
      } else if (u) {
        cleanedUsers[uid] = u;
      }
    }

    const cleanedWorkspaces = { ...(parsed.workspaces || {}) };
    const cleanedNotifInput = { ...(parsed.notifications || {}) };
    const cleanedAcademy = { ...(parsed.academy || {}) };
    for (const tUid of removedTestUids) {
      delete cleanedWorkspaces[tUid];
      delete cleanedNotifInput[tUid];
      delete cleanedAcademy[tUid];
    }

    const { cleaned: cleanedNotifications } = pruneOldNotificationsInMap(cleanedNotifInput);
    const actualCleanCount = Object.keys(cleanedUsers).length;
    const rawWatermark =
      typeof parsed.registeredUsersHighWatermark === 'number'
        ? parsed.registeredUsersHighWatermark
        : actualCleanCount;
    const adjustedWatermark =
      removedTestUids.size > 0
        ? Math.max(actualCleanCount, rawWatermark - removedTestUids.size)
        : rawWatermark;

    return {
      mtimeMs: stat.mtimeMs || 0,
      store: {
        users: cleanedUsers,
        workspaces: cleanedWorkspaces,
        pendingCheckouts: parsed.pendingCheckouts || {},
        redeemedTransactions: parsed.redeemedTransactions || {},
        relayApplications: parsed.relayApplications || {},
        deletedRelayTokens: parsed.deletedRelayTokens || {},
        notifications: cleanedNotifications,
        companyContacts: parsed.companyContacts || {},
        newsletters: Array.isArray(parsed.newsletters) ? parsed.newsletters : [],
        adminNotifications: Array.isArray(parsed.adminNotifications) ? parsed.adminNotifications : [],
        abuseIncidents: Array.isArray(parsed.abuseIncidents) ? parsed.abuseIncidents : [],
        bannedIdentifiers: parsed.bannedIdentifiers || {},
        businessClients: parsed.businessClients || {},
        promoTasks: parsed.promoTasks || {},
        academy: cleanedAcademy,
        academyDocuments: parsed.academyDocuments || {},
        academyCommunityCourses: parsed.academyCommunityCourses || {},
        boutiqueProducts: savedProducts,
        boutiqueOrders: Array.isArray(parsed.boutiqueOrders) ? parsed.boutiqueOrders : [],
        jobMatches: parsed.jobMatches || {},
        applicationDrafts: parsed.applicationDrafts || {},
        autoApplyPreferences: parsed.autoApplyPreferences || {},
        lastAutoApplyCronDate: parsed.lastAutoApplyCronDate || undefined,
        adminMailConfig: parsed.adminMailConfig || undefined,
        registeredUsersHighWatermark: adjustedWatermark,
        vapidKeys: parsed.vapidKeys || undefined,
        pushSubscriptions: parsed.pushSubscriptions || {},
        activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs.slice(0, 400) : [],
        scholarshipSimulations: parsed.scholarshipSimulations || {},
        freelancePosts: parsed.freelancePosts || {},
        freelanceProposals: parsed.freelanceProposals || {},
      },
    };
  } catch {
    return null;
  }
}

function getRegisteredUsersCount(store: StoreShape): number {
  const actual = Object.keys(store.users || {}).length;
  const watermark = Number(store.registeredUsersHighWatermark || 0);
  return Math.max(actual, watermark);
}

function readStore(): StoreShape {
  if (cachedStore) {
    return cachedStore;
  }

  const candidates = CUSTOM_STORE_DIR
    ? [path.join(CUSTOM_STORE_DIR, 'evolys-store.json')]
    : [
        path.join(activeDataDir, 'evolys-store.json'),
        path.join(DEFAULT_DATA_DIR, 'evolys-store.json'),
        path.join(FALLBACK_TMP_DIR, 'evolys-store.json'),
      ].filter((p, idx, arr) => Boolean(p) && arr.indexOf(p) === idx);

  const loaded = candidates
    .map((p) => parseStoreFromFile(p))
    .filter((item): item is { store: StoreShape; mtimeMs: number } => item !== null)
    .sort((a, b) => {
      const countDiff = Object.keys(b.store.users).length - Object.keys(a.store.users).length;
      return countDiff !== 0 ? countDiff : b.mtimeMs - a.mtimeMs;
    });

  if (loaded.length === 0) {
    cachedStore = createEmptyStore();
    return cachedStore;
  }

  // Merge missing users/workspaces/contacts/mailConfig across primary & backup files so nothing is ever lost
  const base = loaded[0].store;
  for (let i = 1; i < loaded.length; i += 1) {
    const extra = loaded[i].store;
    for (const [uid, rec] of Object.entries(extra.users)) {
      if (!base.users[uid]) base.users[uid] = rec;
    }
    for (const [uid, ws] of Object.entries(extra.workspaces)) {
      if (!base.workspaces[uid]) base.workspaces[uid] = ws;
    }
    for (const [rid, relay] of Object.entries(extra.relayApplications || {})) {
      if (!base.relayApplications[rid]) base.relayApplications[rid] = relay;
    }
    for (const [ckey, contact] of Object.entries(extra.companyContacts || {})) {
      if (!base.companyContacts[ckey]) base.companyContacts[ckey] = contact;
    }
    for (const [uid, ac] of Object.entries(extra.academy)) {
      if (!base.academy[uid]) base.academy[uid] = ac;
    }
    for (const [did, doc] of Object.entries(extra.academyDocuments || {})) {
      if (!base.academyDocuments[did]) base.academyDocuments[did] = doc;
    }
    for (const [cid, cc] of Object.entries(extra.academyCommunityCourses || {})) {
      if (!base.academyCommunityCourses[cid]) base.academyCommunityCourses[cid] = cc;
    }
    if (!base.adminMailConfig && extra.adminMailConfig) {
      base.adminMailConfig = extra.adminMailConfig;
    }
    if (
      typeof extra.registeredUsersHighWatermark === 'number' &&
      extra.registeredUsersHighWatermark > (base.registeredUsersHighWatermark || 0)
    ) {
      base.registeredUsersHighWatermark = extra.registeredUsersHighWatermark;
    }
  }
  base.registeredUsersHighWatermark = getRegisteredUsersCount(base);

  cachedStore = base;
  return cachedStore;
}

function writeStore(store: StoreShape, allowShrink = false): void {
  if (!allowShrink && Object.keys(store.users).length === 0) {
    const existingOnDisk = parseStoreFromFile(getStorePath());
    if (existingOnDisk && Object.keys(existingOnDisk.store.users).length > 0) {
      for (const [uid, rec] of Object.entries(existingOnDisk.store.users)) {
        if (!store.users[uid]) store.users[uid] = rec;
      }
      for (const [uid, ws] of Object.entries(existingOnDisk.store.workspaces)) {
        if (!store.workspaces[uid]) store.workspaces[uid] = ws;
      }
    }
  }
  if (!allowShrink) {
    store.registeredUsersHighWatermark = getRegisteredUsersCount(store);
  } else {
    store.registeredUsersHighWatermark = Object.keys(store.users || {}).length;
  }
  cachedStore = store;
  const serialized = JSON.stringify(store);

  const persistToDir = (dir: string) => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const target = path.join(dir, 'evolys-store.json');
    const tmpPath = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      fs.renameSync(tmpPath, target);
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failure
      }
      throw err;
    }
  };

  try {
    persistToDir(activeDataDir);
  } catch {
    activeDataDir = FALLBACK_TMP_DIR;
    persistToDir(activeDataDir);
  }

  if (!CUSTOM_STORE_DIR && activeDataDir !== FALLBACK_TMP_DIR) {
    try {
      persistToDir(FALLBACK_TMP_DIR);
    } catch {
      // Ignore secondary mirror write failure
    }
  }
}

// ============================================================================
// DURABLE CLOUD PERSISTENCE (SUPABASE / VERCEL KV / UPSTASH) + USER AUDIT
// ============================================================================

let cloudHydrationDone = false;
let cloudHydrationPromise: Promise<void> | null = null;
let lastCloudHydratedAt = '';
let lastCloudHydratedMs = 0;
let lastCloudFlushedAt = '';
let lastCloudSyncError = '';
let lastSupabaseAuthUsersCount = 0;
const CLOUD_HYDRATION_TTL_MS = 10_000;

function getKvRestConfig(): { url: string; token: string; configured: boolean } {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.UPSTASH_KV_REST_API_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const token = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.UPSTASH_KV_REST_API_TOKEN ||
    ''
  ).trim();
  return {
    url,
    token,
    configured: Boolean(url && token && url.startsWith('http')),
  };
}

function getSupabaseAdminRestConfig(): {
  url: string;
  serviceRoleKey: string;
  configured: boolean;
} {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.STORAGE_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const serviceRoleKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.STORAGE_SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  return {
    url,
    serviceRoleKey,
    configured: Boolean(url && serviceRoleKey && url.startsWith('http') && !serviceRoleKey.startsWith('MY_')),
  };
}

function getMongoConfig(): { uri: string; dbName: string; configured: boolean } {
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  const rawUri = (
    process.env.MONGODB_URI ||
    process.env.MONGO_URL ||
    (dbUrl.startsWith('mongodb://') || dbUrl.startsWith('mongodb+srv://') ? dbUrl : '')
  ).trim();
  const validScheme =
    rawUri.startsWith('mongodb://') || rawUri.startsWith('mongodb+srv://');
  let dbName = (process.env.MONGODB_DB || '').trim();
  if (!dbName && validScheme) {
    try {
      const parsed = new URL(rawUri);
      const pathPart = parsed.pathname.replace(/^\/+/, '').split('/')[0]?.trim();
      if (pathPart) dbName = pathPart;
    } catch {
      // Default below
    }
  }
  return {
    uri: rawUri,
    dbName: dbName || 'evolys',
    configured: Boolean(validScheme),
  };
}

let mongoClientPromise: Promise<MongoClient> | null = null;
let mongoClientUriCache = '';
let mongoIndexesEnsured = false;

async function ensureMongoIndexes(db: Db): Promise<void> {
  if (mongoIndexesEnsured) return;
  mongoIndexesEnsured = true;
  try {
    await Promise.all([
      db.collection('evolys_users').createIndex({ identifier_key: 1 }, { background: true }),
      db.collection('evolys_users').createIndex({ email: 1 }, { background: true }),
      db.collection('evolys_users').createIndex({ last_digits: 1 }, { background: true }),
      db.collection('evolys_users').createIndex({ clerk_user_id: 1 }, { sparse: true, background: true }),
      db.collection('evolys_users').createIndex({ updated_at: -1 }, { background: true }),
      db.collection('evolys_workspaces').createIndex({ uid: 1 }, { background: true }),
      db.collection('evolys_workspaces').createIndex({ updated_at: -1 }, { background: true }),
      db.collection('evolys_activity_logs').createIndex({ uid: 1, createdAt: -1 }, { background: true }),
    ]);
    await ensureB2BIndexes(db);
  } catch {
    // Non-fatal: existing Atlas tiers or legacy indexes may already exist
  }
}

async function getMongoDb(): Promise<Db | null> {
  const cfg = getMongoConfig();
  if (!cfg.configured) return null;
  if (!mongoClientPromise || mongoClientUriCache !== cfg.uri) {
    mongoClientUriCache = cfg.uri;
    mongoIndexesEnsured = false;
    const client = new MongoClient(cfg.uri, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });
    mongoClientPromise = client.connect().catch((err) => {
      mongoClientPromise = null;
      throw err;
    });
  }
  const connected = await mongoClientPromise;
  const db = connected.db(cfg.dbName);
  void ensureMongoIndexes(db);
  return db;
}

type CloudPersistenceDriverName =
  | 'mongodb'
  | 'mongodb+kv'
  | 'mongodb+supabase'
  | 'mongodb+supabase+kv'
  | 'supabase+kv'
  | 'supabase'
  | 'kv'
  | 'disk_only';

function getCloudPersistenceDriverStatus(): CloudPersistenceDriverName {
  const mongoOk = getMongoConfig().configured;
  const sbOk = getSupabaseAdminRestConfig().configured;
  const kvOk = getKvRestConfig().configured;
  const parts: string[] = [];
  if (mongoOk) parts.push('mongodb');
  if (sbOk) parts.push('supabase');
  if (kvOk) parts.push('kv');
  return (parts.length > 0 ? parts.join('+') : 'disk_only') as CloudPersistenceDriverName;
}

function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
}

function normalizeAccountType(raw: unknown): 'personal' | 'company' {
  return String(raw || '').trim().toLowerCase() === 'company' ? 'company' : 'personal';
}

function normalizeCompanyName(raw: unknown): string {
  return String(raw || '').trim().slice(0, 120);
}

async function persistSingleUserToMongoDirect(user: ServerUserRecord): Promise<{ ok: boolean; error?: string }> {
  const mongo = getMongoConfig();
  if (!mongo.configured) return { ok: false, error: 'MONGODB_NOT_CONFIGURED' };
  try {
    const db = await getMongoDb();
    if (!db) return { ok: false, error: 'MONGODB_UNAVAILABLE' };
    const nowIso = new Date().toISOString();
    const cleanAccountType = normalizeAccountType(user.accountType);
    const cleanCompanyName = cleanAccountType === 'company' ? normalizeCompanyName(user.companyName) : '';
    const cleanU: ServerUserRecord = {
      ...user,
      accountType: cleanAccountType,
      companyName: cleanCompanyName || undefined,
      email: (user.email || '').trim().toLowerCase(),
      identifierKey: (user.identifierKey || user.email || user.phone || user.uid).trim().toLowerCase(),
      photoDataUrl: user.photoDataUrl && user.photoDataUrl.length <= 24000 ? user.photoDataUrl : '',
    };
    const phoneDigits = String(cleanU.phone || '').replace(/\D/g, '');
    const lastDigits = phoneDigits.length >= 8 ? phoneDigits.slice(-8) : phoneDigits;
    await db.collection<{ _id: string }>('evolys_users').updateOne(
      { _id: cleanU.uid },
      {
        $set: {
          uid: cleanU.uid,
          email: cleanU.email,
          phone: cleanU.phone || '',
          identifier_key: cleanU.identifierKey,
          last_digits: lastDigits,
          first_name: cleanU.firstName || '',
          last_name: cleanU.lastName || '',
          account_type: cleanAccountType,
          company_name: cleanCompanyName || undefined,
          locality: cleanU.locality || "Côte d'Ivoire",
          auth_source: cleanU.authSource || (cleanU.passwordHash ? 'password' : 'oauth'),
          verified: Boolean(cleanU.verified),
          clerk_user_id: cleanU.clerkUserId || undefined,
          password_hash: cleanU.passwordHash || undefined,
          salt: cleanU.salt || undefined,
          plan: cleanU.plan || 'free',
          subscription_status: cleanU.subscriptionStatus || 'active',
          created_at: cleanU.createdAt || nowIso,
          payload_encrypted: encryptCloudRecord(cleanU),
          updated_at: nowIso,
        },
      },
      { upsert: true }
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'MONGODB_WRITE_FAILED' };
  }
}

function encryptCloudRecord(data: unknown): string {
  const compressed = zlib.deflateRawSync(Buffer.from(JSON.stringify(data), 'utf8'));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    'aes-256-gcm',
    getAccountVaultAesKey(CLOUD_SNAPSHOT_PRIMARY_KEY),
    iv
  );
  const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `r1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptCloudRecord<T = unknown>(token: string): T | null {
  try {
    let raw = String(token || '').trim();
    if (raw.startsWith('"') && raw.endsWith('"')) {
      try {
        const unwrapped = JSON.parse(raw);
        if (typeof unwrapped === 'string') raw = unwrapped.trim();
      } catch {
        // Ignore unwrap
      }
    }
    const parts = raw.split('.');
    if (parts.length !== 4 || (parts[0] !== 'r1' && parts[0] !== 'v1')) return null;
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const encrypted = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) return null;
    for (const secret of CLOUD_SNAPSHOT_ACCEPTED_KEYS) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', getAccountVaultAesKey(secret), iv);
        decipher.setAuthTag(tag);
        const compressed = Buffer.concat([decipher.update(encrypted), decipher.final()]);
        const parsed = JSON.parse(zlib.inflateRawSync(compressed).toString('utf8')) as T;
        if (parsed && typeof parsed === 'object') return parsed;
      } catch {
        // Try next key
      }
    }
    return null;
  } catch {
    return null;
  }
}

function mergeSingleUserIntoStore(store: StoreShape, rec: ServerUserRecord): boolean {
  if (!rec || !rec.uid || isAutomatedTestUserRecord(rec)) return false;
  if (isIdentifierBanned(store, rec.email, rec.phone, rec.uid)) return false;
  const existing = store.users[rec.uid];
  if (!existing) {
    store.users[rec.uid] = rec;
    if (!store.workspaces[rec.uid]) {
      store.workspaces[rec.uid] = { cvs: [], applications: [] };
    }
    return true;
  }
  const mergedPasswordHash = existing.passwordHash || rec.passwordHash || '';
  const mergedSalt = existing.salt || rec.salt || '';
  const mergedResetHash = existing.resetCodeHash || rec.resetCodeHash;
  const mergedResetSalt = existing.resetCodeSalt || rec.resetCodeSalt;
  const mergedResetExp = existing.resetCodeExpiresAt || rec.resetCodeExpiresAt;
  const mergedTotpEnabled =
    existing.totpEnabled === false
      ? false
      : Boolean(existing.totpEnabled || rec.totpEnabled);
  const mergedTotpSecret =
    existing.totpEnabled === false ? undefined : existing.totpSecretEncrypted || rec.totpSecretEncrypted;
  const mergedTotpPending =
    existing.totpEnabled === false && !existing.totpPendingEncrypted
      ? undefined
      : existing.totpPendingEncrypted || rec.totpPendingEncrypted;
  const mergedTotpVerifiedAt =
    existing.totpEnabled === false ? undefined : existing.totpVerifiedAt || rec.totpVerifiedAt;
  const mergedTotpLastStep =
    Math.max(existing.totpLastUsedStep || 0, rec.totpLastUsedStep || 0) || undefined;
  const mergedTotpLockedUntil =
    Math.max(existing.totpLockedUntil || 0, rec.totpLockedUntil || 0) || undefined;
  const mergedAccountType: 'personal' | 'company' =
    existing.accountType === 'company' || rec.accountType === 'company' ? 'company' : 'personal';
  const mergedCompanyName = existing.companyName || rec.companyName || undefined;
  const changed =
    (!existing.passwordHash && Boolean(rec.passwordHash)) ||
    (!existing.totpEnabled && Boolean(rec.totpEnabled)) ||
    (!existing.clerkUserId && Boolean(rec.clerkUserId)) ||
    (existing.accountType !== 'company' && rec.accountType === 'company') ||
    (!existing.companyName && Boolean(rec.companyName)) ||
    (existing.plan === 'trial' && rec.plan !== 'trial') ||
    (existing.subscriptionStatus === 'trialing' && rec.subscriptionStatus !== 'trialing');
  store.users[rec.uid] = {
    ...rec,
    ...existing,
    email: existing.email || rec.email || '',
    phone: existing.phone || rec.phone || '',
    accountType: mergedAccountType,
    companyName: mergedCompanyName,
    clerkUserId: existing.clerkUserId || rec.clerkUserId,
    freeAccessSince: existing.freeAccessSince || rec.freeAccessSince,
    passwordHash: mergedPasswordHash,
    salt: mergedSalt,
    resetCodeHash: mergedResetHash,
    resetCodeSalt: mergedResetSalt,
    resetCodeExpiresAt: mergedResetExp,
    totpEnabled: mergedTotpEnabled,
    totpSecretEncrypted: mergedTotpSecret,
    totpPendingEncrypted: mergedTotpPending,
    totpVerifiedAt: mergedTotpVerifiedAt,
    totpLastUsedStep: mergedTotpLastStep,
    totpLockedUntil: mergedTotpLockedUntil,
    plan: existing.plan && existing.plan !== 'trial' ? existing.plan : rec.plan || existing.plan,
    subscriptionStatus:
      existing.subscriptionStatus && existing.subscriptionStatus !== 'trialing'
        ? existing.subscriptionStatus
        : rec.subscriptionStatus || existing.subscriptionStatus,
    paystackReference: existing.paystackReference || rec.paystackReference,
    stripeCustomerId: existing.stripeCustomerId || rec.stripeCustomerId,
    photoDataUrl: existing.photoDataUrl || rec.photoDataUrl,
    targetRole: existing.targetRole || rec.targetRole,
    headline: existing.headline || rec.headline,
    lastSeenAt:
      String(existing.lastSeenAt || '').localeCompare(String(rec.lastSeenAt || '')) >= 0
        ? existing.lastSeenAt
        : rec.lastSeenAt,
    lastActionLabel:
      String(existing.lastActionAt || '').localeCompare(String(rec.lastActionAt || '')) >= 0
        ? existing.lastActionLabel || rec.lastActionLabel
        : rec.lastActionLabel || existing.lastActionLabel,
    lastActionAt:
      String(existing.lastActionAt || '').localeCompare(String(rec.lastActionAt || '')) >= 0
        ? existing.lastActionAt
        : rec.lastActionAt,
  };
  return changed;
}

function mergeExternalStoreIntoLocal(store: StoreShape, remote: Partial<StoreShape>): number {
  let addedUsers = 0;
  for (const [, rec] of Object.entries(remote.users || {})) {
    if (!rec) continue;
    const hadBefore = Boolean(store.users[rec.uid]);
    const changedExisting = mergeSingleUserIntoStore(store, rec);
    if (!hadBefore && store.users[rec.uid]) {
      addedUsers += 1;
    } else if (changedExisting) {
      addedUsers += 1;
    }
  }
  for (const [uid, ws] of Object.entries(remote.workspaces || {})) {
    const cur = store.workspaces[uid];
    if (!cur || (cur.cvs.length === 0 && cur.applications.length === 0)) {
      store.workspaces[uid] = ws;
    }
  }
  for (const [rid, relay] of Object.entries(remote.relayApplications || {})) {
    if (!store.relayApplications[rid]) store.relayApplications[rid] = relay;
  }
  for (const [tok, del] of Object.entries(remote.deletedRelayTokens || {})) {
    if (!store.deletedRelayTokens[tok]) store.deletedRelayTokens[tok] = del;
  }
  for (const [ckey, contact] of Object.entries(remote.companyContacts || {})) {
    if (!store.companyContacts[ckey]) store.companyContacts[ckey] = contact;
  }
  for (const [bk, bv] of Object.entries(remote.bannedIdentifiers || {})) {
    if (!store.bannedIdentifiers[bk]) store.bannedIdentifiers[bk] = bv;
  }
  for (const [uid, list] of Object.entries(remote.jobMatches || {})) {
    const cur = store.jobMatches?.[uid] || [];
    const curIds = new Set(cur.map((m) => m.id));
    if (!store.jobMatches) store.jobMatches = {};
    store.jobMatches[uid] = [...cur, ...(list || []).filter((m) => m?.id && !curIds.has(m.id))].slice(0, 60);
  }
  for (const [uid, list] of Object.entries(remote.applicationDrafts || {})) {
    const cur = store.applicationDrafts?.[uid] || [];
    const curIds = new Set(cur.map((d) => d.id));
    if (!store.applicationDrafts) store.applicationDrafts = {};
    store.applicationDrafts[uid] = [...cur, ...(list || []).filter((d) => d?.id && !curIds.has(d.id))].slice(0, 80);
  }
  for (const [uid, pref] of Object.entries(remote.autoApplyPreferences || {})) {
    if (!store.autoApplyPreferences) store.autoApplyPreferences = {};
    if (!store.autoApplyPreferences[uid]) store.autoApplyPreferences[uid] = pref;
  }
  if (!store.lastAutoApplyCronDate && remote.lastAutoApplyCronDate) {
    store.lastAutoApplyCronDate = remote.lastAutoApplyCronDate;
  }
  for (const [uid, ac] of Object.entries(remote.academy || {})) {
    if (!store.academy[uid]) store.academy[uid] = ac;
  }
  for (const [did, doc] of Object.entries(remote.academyDocuments || {})) {
    if (!store.academyDocuments[did]) store.academyDocuments[did] = doc;
  }
  for (const [cid, cc] of Object.entries(remote.academyCommunityCourses || {})) {
    if (!store.academyCommunityCourses[cid]) store.academyCommunityCourses[cid] = cc;
  }
  if (!store.adminMailConfig && remote.adminMailConfig) {
    store.adminMailConfig = remote.adminMailConfig;
  }
  if (!store.vapidKeys && remote.vapidKeys?.publicKey && remote.vapidKeys?.privateKey) {
    store.vapidKeys = remote.vapidKeys;
  }
  for (const [uid, subs] of Object.entries(remote.pushSubscriptions || {})) {
    if (!store.pushSubscriptions) store.pushSubscriptions = {};
    const existing = store.pushSubscriptions[uid] || [];
    const seenEndpoints = new Set(existing.map((s) => s.endpoint));
    const mergedSubs = [...existing];
    for (const s of subs || []) {
      if (s?.endpoint && !seenEndpoints.has(s.endpoint)) {
        seenEndpoints.add(s.endpoint);
        mergedSubs.push(s);
      }
    }
    if (mergedSubs.length > 0) {
      store.pushSubscriptions[uid] = mergedSubs.slice(-8);
    }
  }
  for (const [uid, list] of Object.entries(remote.notifications || {})) {
    const cur = store.notifications[uid] || [];
    const seen = new Set(cur.map((n) => n.id));
    store.notifications[uid] = [...cur, ...(list || []).filter((n) => n?.id && !seen.has(n.id))].slice(0, 60);
  }
  for (const [uid, list] of Object.entries(remote.businessClients || {})) {
    const cur = store.businessClients[uid] || [];
    const seen = new Set(cur.map((c) => c.id));
    store.businessClients[uid] = [...cur, ...(list || []).filter((c) => c?.id && !seen.has(c.id))].slice(0, 150);
  }
  for (const [pid, task] of Object.entries(remote.promoTasks || {})) {
    if (!store.promoTasks[pid]) store.promoTasks[pid] = task;
  }
  if ((store.boutiqueProducts || []).length === 0 && Array.isArray(remote.boutiqueProducts) && remote.boutiqueProducts.length > 0) {
    store.boutiqueProducts = remote.boutiqueProducts;
  }
  if (Array.isArray(remote.boutiqueOrders) && remote.boutiqueOrders.length > 0) {
    const curOrders = store.boutiqueOrders || [];
    const seenOrders = new Set(curOrders.map((o) => o.id));
    store.boutiqueOrders = [...curOrders, ...remote.boutiqueOrders.filter((o) => o?.id && !seenOrders.has(o.id))];
  }
  if (Array.isArray(remote.activityLogs) && remote.activityLogs.length > 0) {
    const actMap = new Map<string, UserActivityLogServer>();
    for (const item of [...(store.activityLogs || []), ...remote.activityLogs]) {
      if (item?.id && !actMap.has(item.id)) actMap.set(item.id, item);
    }
    store.activityLogs = Array.from(actMap.values())
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 400);
  }
  for (const [uid, sims] of Object.entries(remote.scholarshipSimulations || {})) {
    if (!store.scholarshipSimulations) store.scholarshipSimulations = {};
    const cur = store.scholarshipSimulations[uid] || [];
    const seenIds = new Set(cur.map((s) => s.id));
    store.scholarshipSimulations[uid] = [...cur, ...(sims || []).filter((s) => s?.id && !seenIds.has(s.id))].slice(0, 30);
  }
  if (Array.isArray(remote.newsletters) && remote.newsletters.length > 0) {
    const curNwl = store.newsletters || [];
    const seenNwl = new Set(curNwl.map((n) => n.id));
    store.newsletters = [...curNwl, ...remote.newsletters.filter((n) => n?.id && !seenNwl.has(n.id))]
      .sort((a, b) => String(b.sentAt || '').localeCompare(String(a.sentAt || '')))
      .slice(0, 50);
  }
  if (Array.isArray(remote.adminNotifications) && remote.adminNotifications.length > 0) {
    const curAdm = store.adminNotifications || [];
    const seenAdm = new Set(curAdm.map((n) => n.id));
    store.adminNotifications = [
      ...curAdm,
      ...remote.adminNotifications.filter((n) => n?.id && !seenAdm.has(n.id)),
    ]
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 50);
  }
  for (const [fid, post] of Object.entries(remote.freelancePosts || {})) {
    if (!store.freelancePosts) store.freelancePosts = {};
    if (!store.freelancePosts[fid]) store.freelancePosts[fid] = post;
  }
  for (const [pid, prop] of Object.entries(remote.freelanceProposals || {})) {
    if (!store.freelanceProposals) store.freelanceProposals = {};
    if (!store.freelanceProposals[pid]) store.freelanceProposals[pid] = prop;
  }
  store.registeredUsersHighWatermark = getRegisteredUsersCount(store);
  return addedUsers;
}

function recordUserActivity(
  store: StoreShape,
  uid: string,
  actionType: string,
  label: string,
  detail?: string,
  view?: string
): UserActivityLogServer | null {
  if (!uid) return null;
  const user = store.users[uid];
  if (user && isAutomatedTestUserRecord(user)) return null;
  const nowIso = new Date().toISOString();
  if (user) {
    user.lastSeenAt = nowIso;
    user.lastActionLabel = label.slice(0, 160);
    user.lastActionAt = nowIso;
  }
  const userName = user
    ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email || user.phone || uid
    : uid;
  const userEmail = user?.email || user?.phone || '';
  const entry: UserActivityLogServer = {
    id: `act_${crypto.randomBytes(6).toString('hex')}`,
    uid,
    userName: userName.slice(0, 120),
    userEmail: userEmail.slice(0, 160),
    actionType: actionType.slice(0, 60),
    label: label.slice(0, 160),
    detail: detail ? String(detail).trim().slice(0, 220) : undefined,
    view: view ? String(view).trim().slice(0, 40) : undefined,
    createdAt: nowIso,
  };
  if (!Array.isArray(store.activityLogs)) store.activityLogs = [];
  store.activityLogs = [entry, ...store.activityLogs].slice(0, 400);
  emitAdminEvent('admin_activity_logged', entry);
  return entry;
}

function mergeSupabaseUserRowIntoStore(store: StoreShape, r: Record<string, unknown>): boolean {
  const uid = String(r.uid || '').trim();
  if (!uid) return false;
  const email = String(r.email || '').trim().toLowerCase();
  const phone = String(r.phone || '').trim();
  if (
    isAutomatedTestUserRecord({
      email,
      firstName: String(r.first_name || ''),
      lastName: String(r.last_name || ''),
    })
  ) {
    return false;
  }
  if (isIdentifierBanned(store, email, phone, uid)) return false;
  const rowPasswordHash = String(r.password_hash || '').trim();
  const rowSalt = String(r.salt || '').trim();
  const existing =
    store.users[uid] ||
    (email ? findUserByIdentifier(store, email) : undefined) ||
    (phone ? findUserByIdentifier(store, phone) : undefined);

  if (!existing) {
    const nowIso = new Date().toISOString();
    store.users[uid] = {
      uid,
      firstName: String(r.first_name || 'Membre').slice(0, 100),
      lastName: String(r.last_name || 'EVOLYS').slice(0, 100),
      email,
      phone,
      identifierKey: String(r.identifier_key || email || phone || uid).toLowerCase(),
      passwordHash: rowPasswordHash,
      salt: rowSalt,
      verified: Boolean(r.verified ?? true),
      locality: String(r.locality || "Côte d'Ivoire").slice(0, 120),
      plan: (r.plan as ServerUserRecord['plan']) || 'trial',
      subscriptionStatus: (r.subscription_status as ServerUserRecord['subscriptionStatus']) || 'trialing',
      accountStatus: (r.account_status as ServerUserRecord['accountStatus']) || 'active',
      trialStartedAt: String(r.created_at || nowIso),
      trialEndsAt: String(r.trial_ends_at || new Date(Date.now() + TRIAL_DAYS * 86400000).toISOString()),
      targetRole: r.target_role ? String(r.target_role) : undefined,
      headline: r.headline ? String(r.headline) : undefined,
      authSource: String(r.auth_source || 'supabase_table'),
      lastSeenAt: r.last_seen_at ? String(r.last_seen_at) : undefined,
      lastActionLabel: r.last_action_label ? String(r.last_action_label) : undefined,
      lastActionAt: r.last_action_at ? String(r.last_action_at) : undefined,
      createdAt: String(r.created_at || nowIso),
    };
    if (!store.workspaces[uid]) store.workspaces[uid] = { cvs: [], applications: [] };
    return true;
  }

  let updated = false;
  if (!existing.passwordHash && rowPasswordHash) {
    existing.passwordHash = rowPasswordHash;
    updated = true;
  }
  if (!existing.salt && rowSalt) {
    existing.salt = rowSalt;
    updated = true;
  }
  if (existing.plan === 'trial' && r.plan && r.plan !== 'trial') {
    existing.plan = r.plan as ServerUserRecord['plan'];
    updated = true;
  }
  if (existing.subscriptionStatus === 'trialing' && r.subscription_status && r.subscription_status !== 'trialing') {
    existing.subscriptionStatus = r.subscription_status as ServerUserRecord['subscriptionStatus'];
    updated = true;
  }
  if (!existing.lastSeenAt && r.last_seen_at) existing.lastSeenAt = String(r.last_seen_at);
  if (!existing.lastActionLabel && r.last_action_label) existing.lastActionLabel = String(r.last_action_label);
  if (!existing.lastActionAt && r.last_action_at) existing.lastActionAt = String(r.last_action_at);
  return updated;
}

async function fetchSupabaseRegisteredUsersAudit(store: StoreShape): Promise<{ added: number; error?: string }> {
  const sb = getSupabaseAdminRestConfig();
  if (!sb.configured) return { added: 0 };
  let mergedCount = 0;
  let tableError = '';

  try {
    // 1. Read evolys_users table rows (ordered newest first so active accounts load first)
    const tableResp = await fetch(
      `${sb.url}/rest/v1/evolys_users?select=*&order=created_at.desc&limit=2000`,
      {
        headers: {
          apikey: sb.serviceRoleKey,
          Authorization: `Bearer ${sb.serviceRoleKey}`,
        },
      }
    );
    if (tableResp.ok) {
      const rows = (await tableResp.json().catch(() => [])) as Array<Record<string, unknown>>;
      for (const r of rows) {
        if (mergeSupabaseUserRowIntoStore(store, r)) {
          mergedCount += 1;
        }
      }
    } else {
      tableError = `Supabase evolys_users HTTP ${tableResp.status}`;
    }
  } catch (err) {
    tableError = err instanceof Error ? err.message : 'Erreur lecture evolys_users';
  }

  try {
    // 2. Read Supabase Auth /auth/v1/admin/users to capture users who created accounts via Supabase Auth
    const authResp = await fetch(`${sb.url}/auth/v1/admin/users?page=1&per_page=1000`, {
      headers: {
        apikey: sb.serviceRoleKey,
        Authorization: `Bearer ${sb.serviceRoleKey}`,
      },
    });
    if (authResp.ok) {
      const json = (await authResp.json().catch(() => ({}))) as {
        users?: Array<{
          id?: string;
          email?: string;
          phone?: string;
          created_at?: string;
          last_sign_in_at?: string;
          app_metadata?: { provider?: string };
          user_metadata?: { full_name?: string; name?: string; first_name?: string; last_name?: string };
        }>;
      };
      const sbUsers = Array.isArray(json.users) ? json.users : [];
      lastSupabaseAuthUsersCount = sbUsers.length;
      for (const su of sbUsers) {
        if (!su.id) continue;
        const email = String(su.email || '').trim().toLowerCase();
        const phone = String(su.phone || '').trim();
        const fullName = String(
          su.user_metadata?.full_name ||
            su.user_metadata?.name ||
            `${su.user_metadata?.first_name || ''} ${su.user_metadata?.last_name || ''}`.trim() ||
            (email ? email.split('@')[0] : 'Membre EVOLYS')
        ).trim();
        const parts = fullName.split(/\s+/).filter(Boolean);
        const firstName = parts[0] || 'Membre';
        const lastName = parts.slice(1).join(' ') || 'EVOLYS';

        if (isAutomatedTestUserRecord({ email, firstName, lastName })) continue;
        if (isIdentifierBanned(store, email, phone, `sb_${su.id}`)) continue;

        const uid = `sb_${su.id}`;
        const existing =
          store.users[uid] ||
          (email ? findUserByIdentifier(store, email) : undefined) ||
          (phone ? findUserByIdentifier(store, phone) : undefined);

        if (!existing) {
          const createdIso = su.created_at || new Date().toISOString();
          const createdMs = Date.parse(createdIso) || Date.now();
          store.users[uid] = {
            uid,
            firstName: firstName.slice(0, 100),
            lastName: lastName.slice(0, 100),
            email,
            phone,
            identifierKey: (email || phone || uid).toLowerCase(),
            passwordHash: '',
            salt: '',
            verified: true,
            locality: "Côte d'Ivoire",
            plan: 'trial',
            subscriptionStatus: 'trialing',
            trialStartedAt: createdIso,
            trialEndsAt: new Date(createdMs + TRIAL_DAYS * 86400000).toISOString(),
            authSource: `supabase_auth:${su.app_metadata?.provider || 'email'}`,
            lastSeenAt: su.last_sign_in_at || undefined,
            createdAt: createdIso,
          };
          if (!store.workspaces[uid]) store.workspaces[uid] = { cvs: [], applications: [] };
          mergedCount += 1;
        } else if (su.last_sign_in_at && !existing.lastSeenAt) {
          existing.lastSeenAt = su.last_sign_in_at;
        }
      }
    }
  } catch {
    // Non-fatal
  }

  return { added: mergedCount, error: tableError || undefined };
}

async function hydrateFromKvStore(store: StoreShape): Promise<{ changed: boolean; error?: string }> {
  const kv = getKvRestConfig();
  if (!kv.configured) return { changed: false };
  let changed = false;
  let kvErr = '';

  try {
    // Read monolithic snapshot + per-user atomic hashes in one pipeline
    const pipeResp = await fetch(`${kv.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${kv.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['GET', 'evolys:store:v1'],
        ['HGETALL', 'evolys:users:v1'],
        ['HGETALL', 'evolys:workspaces:v1'],
      ]),
    });

    if (pipeResp.ok) {
      const results = (await pipeResp.json().catch(() => [])) as Array<{
        result?: unknown;
        error?: string;
      }>;
      const snapToken = typeof results?.[0]?.result === 'string' ? results[0].result : '';
      if (snapToken) {
        const decrypted = decryptCloudStoreSnapshot(snapToken);
        if (decrypted) {
          const added = mergeExternalStoreIntoLocal(store, decrypted);
          if (added > 0) changed = true;
        } else {
          kvErr = 'KV snapshot decrypt mismatch';
        }
      }

      const rawUsersHash = results?.[1]?.result;
      if (Array.isArray(rawUsersHash)) {
        for (let i = 0; i + 1 < rawUsersHash.length; i += 2) {
          const encUser = String(rawUsersHash[i + 1] || '');
          const rec = decryptCloudRecord<ServerUserRecord>(encUser);
          if (rec && mergeSingleUserIntoStore(store, rec)) {
            changed = true;
          }
        }
      } else if (rawUsersHash && typeof rawUsersHash === 'object') {
        for (const encUser of Object.values(rawUsersHash as Record<string, string>)) {
          const rec = decryptCloudRecord<ServerUserRecord>(String(encUser || ''));
          if (rec && mergeSingleUserIntoStore(store, rec)) {
            changed = true;
          }
        }
      }

      const rawWsHash = results?.[2]?.result;
      const applyWsEntry = (wuid: string, encWs: string) => {
        if (!wuid || !encWs) return;
        const ws = decryptCloudRecord<{ cvs: unknown[]; applications: unknown[] }>(encWs);
        if (!ws) return;
        const cur = store.workspaces[wuid];
        if (!cur || (cur.cvs.length === 0 && cur.applications.length === 0)) {
          store.workspaces[wuid] = {
            cvs: Array.isArray(ws.cvs) ? ws.cvs : [],
            applications: Array.isArray(ws.applications) ? ws.applications : [],
          };
          changed = true;
        }
      };
      if (Array.isArray(rawWsHash)) {
        for (let i = 0; i + 1 < rawWsHash.length; i += 2) {
          applyWsEntry(String(rawWsHash[i] || ''), String(rawWsHash[i + 1] || ''));
        }
      } else if (rawWsHash && typeof rawWsHash === 'object') {
        for (const [wuid, encWs] of Object.entries(rawWsHash as Record<string, string>)) {
          applyWsEntry(wuid, String(encWs || ''));
        }
      }
    } else {
      // Fallback single GET for REST providers that don't support /pipeline
      const kvResp = await fetch(`${kv.url}/get/evolys:store:v1`, {
        headers: { Authorization: `Bearer ${kv.token}` },
      });
      if (kvResp.ok) {
        const kvJson = (await kvResp.json().catch(() => ({}))) as { result?: string };
        if (kvJson.result) {
          const decrypted = decryptCloudStoreSnapshot(kvJson.result);
          if (decrypted) {
            const added = mergeExternalStoreIntoLocal(store, decrypted);
            if (added > 0) changed = true;
          } else {
            kvErr = 'KV snapshot decrypt mismatch';
          }
        }
      } else {
        kvErr = `KV HTTP ${kvResp.status}`;
      }
    }
  } catch (err) {
    kvErr = err instanceof Error ? err.message : 'Erreur KV';
  }

  return { changed, error: kvErr || undefined };
}

async function hydrateFromSupabaseStore(store: StoreShape): Promise<{ changed: boolean; error?: string }> {
  const sb = getSupabaseAdminRestConfig();
  if (!sb.configured) return { changed: false };
  let changed = false;
  const errors: string[] = [];

  try {
    const snapResp = await fetch(
      `${sb.url}/rest/v1/evolys_store_snapshots?id=eq.main&select=payload_encrypted,updated_at`,
      {
        headers: {
          apikey: sb.serviceRoleKey,
          Authorization: `Bearer ${sb.serviceRoleKey}`,
        },
      }
    );
    if (snapResp.ok) {
      const rows = (await snapResp.json().catch(() => [])) as Array<{
        payload_encrypted?: string;
        updated_at?: string;
      }>;
      const token = rows?.[0]?.payload_encrypted;
      if (token) {
        const decrypted = decryptCloudStoreSnapshot(token);
        if (decrypted) {
          const added = mergeExternalStoreIntoLocal(store, decrypted);
          if (added > 0) changed = true;
        } else {
          errors.push('Déchiffrement snapshot Supabase impossible (clé différente)');
        }
      }
    } else {
      errors.push(`Supabase snapshot HTTP ${snapResp.status}`);
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Erreur Supabase');
  }

  const sbAudit = await fetchSupabaseRegisteredUsersAudit(store);
  if (sbAudit.added > 0) changed = true;
  if (sbAudit.error) errors.push(sbAudit.error);

  try {
    const wsResp = await fetch(`${sb.url}/rest/v1/evolys_workspaces?select=uid,cvs_json,applications_json,academy_json&limit=1000`, {
      headers: { apikey: sb.serviceRoleKey, Authorization: `Bearer ${sb.serviceRoleKey}` },
    });
    if (wsResp.ok) {
      const wsRows = (await wsResp.json().catch(() => [])) as Array<{
        uid?: string;
        cvs_json?: unknown[];
        applications_json?: unknown[];
        academy_json?: AcademyStateServer;
      }>;
      for (const row of wsRows) {
        const wuid = String(row.uid || '').trim();
        if (!wuid || !store.users[wuid]) continue;
        const curWs = store.workspaces[wuid] || { cvs: [], applications: [] };
        if (curWs.cvs.length === 0 && Array.isArray(row.cvs_json) && row.cvs_json.length > 0) {
          curWs.cvs = row.cvs_json;
          changed = true;
        }
        if (curWs.applications.length === 0 && Array.isArray(row.applications_json) && row.applications_json.length > 0) {
          curWs.applications = row.applications_json;
          changed = true;
        }
        store.workspaces[wuid] = curWs;
        if ((!store.academy[wuid] || store.academy[wuid].courses.length === 0) && row.academy_json && Array.isArray(row.academy_json.courses) && row.academy_json.courses.length > 0) {
          store.academy[wuid] = row.academy_json;
          changed = true;
        }
      }
    }
  } catch {
    // Non-fatal if table not created yet
  }

  try {
    const actResp = await fetch(`${sb.url}/rest/v1/evolys_activity_logs?select=*&order=created_at.desc&limit=200`, {
      headers: { apikey: sb.serviceRoleKey, Authorization: `Bearer ${sb.serviceRoleKey}` },
    });
    if (actResp.ok) {
      const actRows = (await actResp.json().catch(() => [])) as Array<Record<string, unknown>>;
      const actMap = new Map<string, UserActivityLogServer>();
      for (const item of store.activityLogs || []) {
        if (item?.id) actMap.set(item.id, item);
      }
      for (const r of actRows) {
        const id = String(r.id || '').trim();
        if (!id || actMap.has(id)) continue;
        actMap.set(id, {
          id,
          uid: String(r.uid || ''),
          userName: String(r.user_name || ''),
          userEmail: String(r.user_email || ''),
          actionType: String(r.action_type || 'activity'),
          label: String(r.label || ''),
          detail: r.detail ? String(r.detail) : undefined,
          view: r.view ? String(r.view) : undefined,
          createdAt: String(r.created_at || new Date().toISOString()),
        });
        changed = true;
      }
      store.activityLogs = Array.from(actMap.values())
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 400);
    }
  } catch {
    // Non-fatal if table not created yet
  }

  return { changed, error: errors[0] };
}

async function hydrateFromMongoStore(store: StoreShape): Promise<{ changed: boolean; error?: string }> {
  const mongo = getMongoConfig();
  if (!mongo.configured) return { changed: false };
  let changed = false;
  const errors: string[] = [];

  try {
    const db = await getMongoDb();
    if (!db) return { changed: false };

    const snapDoc = await db
      .collection<{ _id: string; payload_encrypted?: string }>('evolys_store_snapshots')
      .findOne({ _id: 'main' });
    if (snapDoc?.payload_encrypted) {
      const decrypted = decryptCloudStoreSnapshot(snapDoc.payload_encrypted);
      if (decrypted) {
        const added = mergeExternalStoreIntoLocal(store, decrypted);
        if (added > 0) changed = true;
      } else {
        errors.push('Déchiffrement snapshot MongoDB impossible (clé différente)');
      }
    }

    const userDocs = await db
      .collection<{
        _id: string;
        uid?: string;
        email?: string;
        phone?: string;
        identifier_key?: string;
        first_name?: string;
        last_name?: string;
        account_type?: string;
        company_name?: string;
        locality?: string;
        auth_source?: string;
        clerk_user_id?: string;
        password_hash?: string;
        salt?: string;
        plan?: string;
        subscription_status?: string;
        legacy_plan?: string;
        legacy_subscription_status?: string;
        archived_paystack_ref?: string;
        archived_stripe_id?: string;
        verified?: boolean;
        created_at?: string;
        payload_encrypted?: string;
      }>('evolys_users')
      .find({})
      .sort({ updated_at: -1 })
      .limit(10000)
      .toArray();
    for (const doc of userDocs) {
      let rec: ServerUserRecord | null = null;
      if (doc.payload_encrypted) {
        rec = decryptCloudRecord<ServerUserRecord>(doc.payload_encrypted);
      }
      if (rec) {
        // Recover scrypt password hash/salt and account type from direct columns if missing inside decrypted payload
        if (!rec.passwordHash && doc.password_hash) {
          rec.passwordHash = String(doc.password_hash);
        }
        if (!rec.salt && doc.salt) {
          rec.salt = String(doc.salt);
        }
        if (!rec.accountType && doc.account_type) {
          rec.accountType = normalizeAccountType(doc.account_type);
        }
        if (!rec.companyName && doc.company_name) {
          rec.companyName = normalizeCompanyName(doc.company_name) || undefined;
        }
      }
      if (!rec && (doc.uid || doc._id)) {
        // Non-destructive metadata fallback if encryption secret rotated
        const fallbackUid = String(doc.uid || doc._id).trim();
        const rawPlan = doc.legacy_plan || doc.plan || 'free';
        const safePlan: ServerUserRecord['plan'] =
          rawPlan === 'standard' ||
          rawPlan === 'business' ||
          rawPlan === 'premium' ||
          rawPlan === 'trial' ||
          rawPlan === 'free'
            ? rawPlan
            : 'free';
        const rawSub = doc.legacy_subscription_status || doc.subscription_status || 'active';
        const safeSub: ServerUserRecord['subscriptionStatus'] =
          rawSub === 'active' || rawSub === 'trialing' || rawSub === 'expired' || rawSub === 'canceled'
            ? rawSub
            : 'active';
        const nowIso = new Date().toISOString();
        rec = {
          uid: fallbackUid,
          firstName: String(doc.first_name || 'Membre').slice(0, 100),
          lastName: String(doc.last_name || 'EVOLYS').slice(0, 100),
          email: String(doc.email || '').trim().toLowerCase(),
          phone: String(doc.phone || '').trim(),
          identifierKey: String(doc.identifier_key || doc.email || doc.phone || fallbackUid).toLowerCase(),
          passwordHash: String(doc.password_hash || ''),
          salt: String(doc.salt || ''),
          verified: doc.verified !== false,
          accountType: normalizeAccountType(doc.account_type),
          companyName: doc.company_name ? normalizeCompanyName(doc.company_name) || undefined : undefined,
          locality: String(doc.locality || "Côte d'Ivoire").slice(0, 120),
          plan: safePlan,
          subscriptionStatus: safeSub,
          clerkUserId: doc.clerk_user_id ? String(doc.clerk_user_id) : undefined,
          paystackReference: doc.archived_paystack_ref ? String(doc.archived_paystack_ref) : undefined,
          stripeCustomerId: doc.archived_stripe_id ? String(doc.archived_stripe_id) : undefined,
          authSource: doc.auth_source ? String(doc.auth_source) : undefined,
          trialStartedAt: String(doc.created_at || nowIso),
          trialEndsAt: String(doc.created_at || nowIso),
          createdAt: String(doc.created_at || nowIso),
        };
      }
      if (rec && mergeSingleUserIntoStore(store, rec)) {
        changed = true;
      }
    }

    const wsDocs = await db
      .collection<{ _id: string; uid?: string; payload_encrypted?: string }>('evolys_workspaces')
      .find({})
      .sort({ updated_at: -1 })
      .limit(5000)
      .toArray();
    for (const wdoc of wsDocs) {
      const wuid = String(wdoc.uid || wdoc._id || '').trim();
      if (!wuid || !wdoc.payload_encrypted) continue;
      const ws = decryptCloudRecord<{
        cvs?: unknown[];
        applications?: unknown[];
        academy?: AcademyStateServer;
      }>(wdoc.payload_encrypted);
      if (!ws) continue;
      const curWs = store.workspaces[wuid] || { cvs: [], applications: [] };
      if (curWs.cvs.length === 0 && Array.isArray(ws.cvs) && ws.cvs.length > 0) {
        curWs.cvs = ws.cvs;
        changed = true;
      }
      if (curWs.applications.length === 0 && Array.isArray(ws.applications) && ws.applications.length > 0) {
        curWs.applications = ws.applications;
        changed = true;
      }
      store.workspaces[wuid] = curWs;
      if (
        (!store.academy[wuid] || store.academy[wuid].courses.length === 0) &&
        ws.academy &&
        Array.isArray(ws.academy.courses) &&
        ws.academy.courses.length > 0
      ) {
        store.academy[wuid] = ws.academy;
        changed = true;
      }
    }

    const actDocs = await db
      .collection<UserActivityLogServer & { _id: string }>('evolys_activity_logs')
      .find({})
      .sort({ createdAt: -1 })
      .limit(200)
      .toArray();
    if (actDocs.length > 0) {
      const actMap = new Map<string, UserActivityLogServer>();
      for (const item of store.activityLogs || []) {
        if (item?.id) actMap.set(item.id, item);
      }
      for (const doc of actDocs) {
        const id = String(doc.id || doc._id || '').trim();
        if (!id || actMap.has(id)) continue;
        actMap.set(id, {
          id,
          uid: String(doc.uid || ''),
          userName: String(doc.userName || ''),
          userEmail: String(doc.userEmail || ''),
          actionType: String(doc.actionType || 'activity'),
          label: String(doc.label || ''),
          detail: doc.detail ? String(doc.detail) : undefined,
          view: doc.view ? String(doc.view) : undefined,
          createdAt: String(doc.createdAt || new Date().toISOString()),
        });
        changed = true;
      }
      store.activityLogs = Array.from(actMap.values())
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 400);
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Erreur MongoDB');
  }

  return { changed, error: errors[0] };
}

async function ensureStoreHydrated(forceAudit = false): Promise<void> {
  const cloudConfigured = getCloudPersistenceDriverStatus() !== 'disk_only';
  const cacheFresh =
    cloudHydrationDone && (!cloudConfigured || Date.now() - lastCloudHydratedMs < CLOUD_HYDRATION_TTL_MS);
  if (cacheFresh && !forceAudit) return;
  if (cloudHydrationPromise && !forceAudit) {
    await cloudHydrationPromise;
    return;
  }

  const run = async () => {
    const store = readStore();
    const [mongoRes, sbRes, kvRes] = await Promise.all([
      hydrateFromMongoStore(store),
      hydrateFromSupabaseStore(store),
      hydrateFromKvStore(store),
    ]);

    const errors = [mongoRes.error, sbRes.error, kvRes.error].filter(Boolean) as string[];
    lastCloudSyncError = errors.join(' | ');

    if (mongoRes.changed || sbRes.changed || kvRes.changed) {
      writeStore(store);
    }
    lastCloudHydratedMs = Date.now();
    lastCloudHydratedAt = new Date(lastCloudHydratedMs).toISOString();
    cloudHydrationDone = true;
  };

  if (forceAudit) {
    await run();
    return;
  }
  cloudHydrationPromise = run().finally(() => {
    cloudHydrationPromise = null;
  });
  await cloudHydrationPromise;
}

async function hydrateMissingUserFromCloudByIdentifier(
  store: StoreShape,
  rawIdentifier: string
): Promise<ServerUserRecord | undefined> {
  const local = findUserByIdentifier(store, rawIdentifier);
  if (local && local.passwordHash && local.salt) {
    return local;
  }

  // Cache miss or missing password credentials: bypass 10s cache and pull fresh cloud state
  await ensureStoreHydrated(true);
  const refreshed = findUserByIdentifier(store, rawIdentifier);
  if (refreshed && refreshed.passwordHash && refreshed.salt) {
    return refreshed;
  }

  const norm = normalizeIdentifierVariants(rawIdentifier);

  // Targeted MongoDB Atlas direct lookup safety net
  const mongo = getMongoConfig();
  if (mongo.configured && norm.canonicalKey) {
    try {
      const db = await getMongoDb();
      if (db) {
        const orFilters: Array<Record<string, unknown>> = [
          { identifier_key: norm.canonicalKey },
          { email: norm.canonicalKey },
        ];
        if (!norm.isEmail && norm.localDigits) {
          orFilters.push({ last_digits: norm.localDigits });
          orFilters.push({ phone: norm.canonicalKey });
        }
        const docs = await db
          .collection<{
            _id: string;
            uid?: string;
            email?: string;
            phone?: string;
            identifier_key?: string;
            first_name?: string;
            last_name?: string;
            account_type?: string;
            company_name?: string;
            locality?: string;
            auth_source?: string;
            clerk_user_id?: string;
            password_hash?: string;
            salt?: string;
            plan?: string;
            subscription_status?: string;
            legacy_plan?: string;
            legacy_subscription_status?: string;
            verified?: boolean;
            created_at?: string;
            payload_encrypted?: string;
          }>('evolys_users')
          .find({ $or: orFilters })
          .limit(10)
          .toArray();
        let mergedMongo = false;
        for (const doc of docs) {
          let rec: ServerUserRecord | null = null;
          if (doc.payload_encrypted) {
            rec = decryptCloudRecord<ServerUserRecord>(doc.payload_encrypted);
          }
          if (rec) {
            if (!rec.passwordHash && doc.password_hash) rec.passwordHash = String(doc.password_hash);
            if (!rec.salt && doc.salt) rec.salt = String(doc.salt);
            if (!rec.accountType && doc.account_type) rec.accountType = normalizeAccountType(doc.account_type);
            if (!rec.companyName && doc.company_name) rec.companyName = normalizeCompanyName(doc.company_name) || undefined;
          }
          if (!rec && (doc.uid || doc._id)) {
            const fallbackUid = String(doc.uid || doc._id).trim();
            const nowIso = new Date().toISOString();
            rec = {
              uid: fallbackUid,
              firstName: String(doc.first_name || 'Membre').slice(0, 100),
              lastName: String(doc.last_name || 'EVOLYS').slice(0, 100),
              email: String(doc.email || '').trim().toLowerCase(),
              phone: String(doc.phone || '').trim(),
              identifierKey: String(doc.identifier_key || doc.email || doc.phone || fallbackUid).toLowerCase(),
              passwordHash: String(doc.password_hash || ''),
              salt: String(doc.salt || ''),
              verified: doc.verified !== false,
              accountType: normalizeAccountType(doc.account_type),
              companyName: doc.company_name ? normalizeCompanyName(doc.company_name) || undefined : undefined,
              locality: String(doc.locality || "Côte d'Ivoire").slice(0, 120),
              plan: 'free',
              subscriptionStatus: 'active',
              clerkUserId: doc.clerk_user_id ? String(doc.clerk_user_id) : undefined,
              authSource: doc.auth_source ? String(doc.auth_source) : undefined,
              trialStartedAt: String(doc.created_at || nowIso),
              trialEndsAt: String(doc.created_at || nowIso),
              createdAt: String(doc.created_at || nowIso),
            };
          }
          if (rec && mergeSingleUserIntoStore(store, rec)) {
            mergedMongo = true;
          }
        }
        if (mergedMongo) {
          writeStore(store);
        }
      }
    } catch {
      // Non-fatal
    }
  }

  // Targeted Supabase direct query as extra safety net if user list > 2000 rows
  const sb = getSupabaseAdminRestConfig();
  if (sb.configured && norm.canonicalKey) {
    try {
      const filters: string[] = [];
      if (norm.isEmail) {
        filters.push(`email.ilike.${encodeURIComponent(norm.canonicalKey)}`);
        filters.push(`identifier_key.ilike.${encodeURIComponent(norm.canonicalKey)}`);
      } else {
        filters.push(`identifier_key.eq.${encodeURIComponent(norm.canonicalKey)}`);
        if (norm.digitsOnly) {
          filters.push(`phone.ilike.*${encodeURIComponent(norm.localDigits || norm.digitsOnly)}`);
          filters.push(`identifier_key.ilike.*${encodeURIComponent(norm.localDigits || norm.digitsOnly)}`);
        }
      }
      if (filters.length > 0) {
        const directResp = await fetch(
          `${sb.url}/rest/v1/evolys_users?or=(${filters.join(',')})&limit=10`,
          {
            headers: {
              apikey: sb.serviceRoleKey,
              Authorization: `Bearer ${sb.serviceRoleKey}`,
            },
          }
        );
        if (directResp.ok) {
          const rows = (await directResp.json().catch(() => [])) as Array<Record<string, unknown>>;
          let mergedAny = false;
          for (const r of rows) {
            if (mergeSupabaseUserRowIntoStore(store, r)) {
              mergedAny = true;
            }
          }
          if (mergedAny) {
            writeStore(store);
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }

  return findUserByIdentifier(store, rawIdentifier);
}

async function flushStoreToCloud(store: StoreShape, priorityUserUids?: string[]): Promise<void> {
  await flushPendingWebPushDispatches().catch(() => {});
  if (CUSTOM_STORE_DIR) return;
  const mongo = getMongoConfig();
  const sb = getSupabaseAdminRestConfig();
  const kv = getKvRestConfig();
  if (!mongo.configured && !sb.configured && !kv.configured) return;

  try {
    // Preserve caller's just-modified priority users & workspaces so pre-flush cloud merge never reverts fresh mutations
    const preservedPriorityUsers = new Map<string, ServerUserRecord>();
    const preservedPriorityWorkspaces = new Map<string, { cvs: unknown[]; applications: unknown[] }>();
    const preservedPriorityAcademy = new Map<string, AcademyStateServer>();
    for (const puid of priorityUserUids || []) {
      if (puid && store.users[puid]) {
        preservedPriorityUsers.set(puid, { ...store.users[puid] });
      }
      if (puid && store.workspaces[puid]) {
        preservedPriorityWorkspaces.set(puid, {
          cvs: [...(store.workspaces[puid].cvs || [])],
          applications: [...(store.workspaces[puid].applications || [])],
        });
      }
      if (puid && store.academy[puid]) {
        preservedPriorityAcademy.set(puid, { ...store.academy[puid] });
      }
    }

    // Merge remote users/workspaces before writing the monolithic snapshot so concurrent lambdas NEVER overwrite each other
    if (Date.now() - lastCloudHydratedMs > 2000) {
      await Promise.all([
        mongo.configured ? hydrateFromMongoStore(store).catch(() => null) : Promise.resolve(null),
        sb.configured ? hydrateFromSupabaseStore(store).catch(() => null) : Promise.resolve(null),
        kv.configured ? hydrateFromKvStore(store).catch(() => null) : Promise.resolve(null),
      ]);
      for (const [puid, localRec] of preservedPriorityUsers.entries()) {
        store.users[puid] = localRec;
      }
      for (const [puid, localWs] of preservedPriorityWorkspaces.entries()) {
        store.workspaces[puid] = localWs;
      }
      for (const [puid, localAc] of preservedPriorityAcademy.entries()) {
        store.academy[puid] = localAc;
      }
      writeStore(store);
    }

    const encrypted = encryptCloudStoreSnapshot(store);
    const errors: string[] = [];

    const writeSupabase = async () => {
      if (!sb.configured) return;
      const snapRes = await fetch(`${sb.url}/rest/v1/evolys_store_snapshots?on_conflict=id`, {
        method: 'POST',
        headers: {
          apikey: sb.serviceRoleKey,
          Authorization: `Bearer ${sb.serviceRoleKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify([
          {
            id: 'main',
            payload_encrypted: encrypted,
            users_count: Object.keys(store.users || {}).length,
            updated_at: new Date().toISOString(),
          },
        ]),
      }).catch(() => null);
      if (!snapRes || !snapRes.ok) {
        errors.push(`Supabase snapshot HTTP ${snapRes?.status || 'network'}`);
      }

      const prioritySet = new Set(priorityUserUids || []);
      const allCleanUsers = Object.values(store.users || {}).filter((u) => !isAutomatedTestUserRecord(u));
      const prioritizedUsers = [
        ...allCleanUsers.filter((u) => prioritySet.has(u.uid)),
        ...allCleanUsers.filter((u) => !prioritySet.has(u.uid)),
      ].slice(0, 1000);

      const userRows = prioritizedUsers.map((u) => {
        const ws = store.workspaces[u.uid] || { cvs: [], applications: [] };
        return {
          uid: u.uid,
          first_name: u.firstName,
          last_name: u.lastName,
          email: u.email || null,
          phone: u.phone || null,
          identifier_key: u.identifierKey,
          password_hash: u.passwordHash || '',
          salt: u.salt || '',
          locality: u.locality || "Côte d'Ivoire",
          plan: u.plan || 'trial',
          subscription_status: u.subscriptionStatus || 'trialing',
          account_status: u.accountStatus || 'active',
          verified: Boolean(u.verified),
          target_role: u.targetRole || null,
          headline: u.headline || null,
          auth_source: u.authSource || (u.passwordHash ? 'password' : 'oauth'),
          trial_ends_at: u.trialEndsAt || null,
          last_seen_at: u.lastSeenAt || null,
          last_action_label: u.lastActionLabel || null,
          last_action_at: u.lastActionAt || null,
          cv_count: Array.isArray(ws.cvs) ? ws.cvs.length : 0,
          applications_count: Array.isArray(ws.applications) ? ws.applications.length : 0,
          created_at: u.createdAt || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
      });

      if (userRows.length > 0) {
        const usersRes = await fetch(`${sb.url}/rest/v1/evolys_users?on_conflict=uid`, {
          method: 'POST',
          headers: {
            apikey: sb.serviceRoleKey,
            Authorization: `Bearer ${sb.serviceRoleKey}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates',
          },
          body: JSON.stringify(userRows),
        }).catch(() => null);
        // Fallback if Supabase table doesn't yet have the v2 columns (password_hash / salt / telemetry)
        if (usersRes && usersRes.status === 400) {
          const legacyUserRows = userRows.map(
            ({
              password_hash: _ph,
              salt: _sa,
              last_action_label: _a,
              last_action_at: _b,
              cv_count: _c,
              applications_count: _d,
              ...rest
            }) => rest
          );
          await fetch(`${sb.url}/rest/v1/evolys_users?on_conflict=uid`, {
            method: 'POST',
            headers: {
              apikey: sb.serviceRoleKey,
              Authorization: `Bearer ${sb.serviceRoleKey}`,
              'Content-Type': 'application/json',
              Prefer: 'resolution=merge-duplicates',
            },
            body: JSON.stringify(legacyUserRows),
          }).catch(() => null);
        } else if (!usersRes || !usersRes.ok) {
          errors.push(`Supabase users HTTP ${usersRes?.status || 'network'}`);
        }
      }

      const workspaceRows = Object.entries(store.workspaces || {})
        .filter(([wuid]) => Boolean(store.users[wuid]) && !isAutomatedTestUserRecord(store.users[wuid]))
        .slice(0, 400)
        .map(([wuid, ws]) => ({
          uid: wuid,
          cvs_json: (Array.isArray(ws.cvs) ? ws.cvs : []).slice(0, 20),
          applications_json: (Array.isArray(ws.applications) ? ws.applications : []).slice(0, 80),
          academy_json: store.academy[wuid] || {},
          updated_at: new Date().toISOString(),
        }));
      if (workspaceRows.length > 0) {
        await fetch(`${sb.url}/rest/v1/evolys_workspaces?on_conflict=uid`, {
          method: 'POST',
          headers: {
            apikey: sb.serviceRoleKey,
            Authorization: `Bearer ${sb.serviceRoleKey}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates',
          },
          body: JSON.stringify(workspaceRows),
        }).catch(() => null);
      }

      const activityRows = (store.activityLogs || []).slice(0, 100).map((a) => ({
        id: a.id,
        uid: a.uid,
        user_name: a.userName,
        user_email: a.userEmail || null,
        action_type: a.actionType,
        label: a.label,
        detail: a.detail || null,
        view: a.view || null,
        created_at: a.createdAt,
      }));
      if (activityRows.length > 0) {
        await fetch(`${sb.url}/rest/v1/evolys_activity_logs?on_conflict=id`, {
          method: 'POST',
          headers: {
            apikey: sb.serviceRoleKey,
            Authorization: `Bearer ${sb.serviceRoleKey}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates',
          },
          body: JSON.stringify(activityRows),
        }).catch(() => null);
      }

      const matchRows = Object.values(store.jobMatches || {})
        .flat()
        .slice(0, 400)
        .map((m) => ({
          id: m.id,
          user_uid: m.userUid,
          title: m.title,
          company: m.company,
          location: m.location,
          contract_type: m.contractType,
          sector: m.sector || null,
          summary: m.summary,
          offer_url: m.offerUrl,
          source: m.source || null,
          match_score: m.matchScore,
          match_reasons: m.matchReasons,
          matched_skills: m.matchedSkills,
          missing_skills: m.missingSkills,
          run_date: m.runDate,
          created_at: m.createdAt,
        }));

      if (matchRows.length > 0) {
        await fetch(`${sb.url}/rest/v1/job_matches?on_conflict=id`, {
          method: 'POST',
          headers: {
            apikey: sb.serviceRoleKey,
            Authorization: `Bearer ${sb.serviceRoleKey}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates',
          },
          body: JSON.stringify(matchRows),
        }).catch(() => null);
      }

      const draftRows = Object.values(store.applicationDrafts || {})
        .flat()
        .slice(0, 400)
        .map((d) => ({
          id: d.id,
          user_uid: d.userUid,
          offre_id: d.offreId,
          cv_version_id: d.cvVersionId,
          cv_version_title: d.cvVersionTitle,
          original_cv_id: d.originalCvId || null,
          offer_title: d.offerTitle,
          company_name: d.companyName,
          offer_location: d.offerLocation,
          contract_type: d.contractType,
          offer_url: d.offerUrl,
          offer_summary: d.offerSummary,
          score: d.score,
          status: d.status,
          adapted_cv: d.adaptedCv,
          cover_letter_subject: d.coverLetterSubject,
          cover_letter: d.coverLetter,
          ats_keywords_added: d.atsKeywordsAdded,
          ai_transparency_label: d.aiTransparencyLabel,
          ai_engine: d.aiEngine || null,
          run_date: d.runDate,
          generated_at: d.generatedAt,
          validated_at: d.validatedAt || null,
          rejected_at: d.rejectedAt || null,
          updated_at: d.updatedAt,
        }));

      if (draftRows.length > 0) {
        await fetch(`${sb.url}/rest/v1/application_drafts?on_conflict=id`, {
          method: 'POST',
          headers: {
            apikey: sb.serviceRoleKey,
            Authorization: `Bearer ${sb.serviceRoleKey}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates',
          },
          body: JSON.stringify(draftRows),
        }).catch(() => null);
      }
    };

    const writeKv = async () => {
      if (!kv.configured) return;
      const commands: unknown[][] = [['SET', 'evolys:store:v1', encrypted]];
      const targetUids =
        priorityUserUids && priorityUserUids.length > 0
          ? priorityUserUids
          : Object.keys(store.users || {}).slice(0, 60);

      const userHashArgs: string[] = [];
      const wsHashArgs: string[] = [];
      for (const uid of targetUids) {
        const u = store.users[uid];
        if (!u || isAutomatedTestUserRecord(u)) continue;
        const cleanU: ServerUserRecord = {
          ...u,
          photoDataUrl: u.photoDataUrl && u.photoDataUrl.length <= 24000 ? u.photoDataUrl : '',
        };
        userHashArgs.push(uid, encryptCloudRecord(cleanU));
        const ws = store.workspaces[uid];
        if (ws && (ws.cvs.length > 0 || ws.applications.length > 0)) {
          wsHashArgs.push(
            uid,
            encryptCloudRecord({
              cvs: (Array.isArray(ws.cvs) ? ws.cvs : []).slice(0, 20),
              applications: (Array.isArray(ws.applications) ? ws.applications : []).slice(0, 80),
            })
          );
        }
      }
      if (userHashArgs.length > 0) {
        commands.push(['HSET', 'evolys:users:v1', ...userHashArgs]);
      }
      if (wsHashArgs.length > 0) {
        commands.push(['HSET', 'evolys:workspaces:v1', ...wsHashArgs]);
      }

      const pipeRes = await fetch(`${kv.url}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${kv.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(commands),
      }).catch(() => null);

      if (!pipeRes || !pipeRes.ok) {
        const kvRes = await fetch(kv.url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${kv.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(['SET', 'evolys:store:v1', encrypted]),
        }).catch(() => null);
        if (!kvRes || !kvRes.ok) {
          errors.push(`KV HTTP ${kvRes?.status || 'network'}`);
        }
      }
    };

    const writeMongo = async () => {
      if (!mongo.configured) return;
      try {
        const db = await getMongoDb();
        if (!db) return;
        const nowIso = new Date().toISOString();

        // CRITICAL: Write individual users FIRST so a >16MB snapshot or snapshot failure NEVER drops user accounts!
        const prioritySet = new Set(priorityUserUids || []);
        const allCleanUsers = Object.values(store.users || {}).filter((u) => !isAutomatedTestUserRecord(u));
        const sortByRecency = (a: ServerUserRecord, b: ServerUserRecord) =>
          String(b.lastSeenAt || b.createdAt || '').localeCompare(String(a.lastSeenAt || a.createdAt || ''));
        const prioritizedUsers = [
          ...allCleanUsers.filter((u) => prioritySet.has(u.uid)),
          ...allCleanUsers.filter((u) => !prioritySet.has(u.uid)).sort(sortByRecency),
        ].slice(0, 5000);

        if (prioritizedUsers.length > 0) {
          const userOps = prioritizedUsers.map((u) => {
            const cleanU: ServerUserRecord = {
              ...u,
              accountType: normalizeAccountType(u.accountType),
              companyName:
                normalizeAccountType(u.accountType) === 'company'
                  ? normalizeCompanyName(u.companyName) || undefined
                  : undefined,
              email: (u.email || '').trim().toLowerCase(),
              identifierKey: (u.identifierKey || u.email || u.phone || u.uid).trim().toLowerCase(),
              photoDataUrl: u.photoDataUrl && u.photoDataUrl.length <= 24000 ? u.photoDataUrl : '',
            };
            const phoneDigits = String(cleanU.phone || '').replace(/\D/g, '');
            const lastDigits = phoneDigits.length >= 8 ? phoneDigits.slice(-8) : phoneDigits;
            return {
              updateOne: {
                filter: { _id: cleanU.uid },
                update: {
                  $set: {
                    uid: cleanU.uid,
                    email: cleanU.email,
                    phone: cleanU.phone || '',
                    identifier_key: cleanU.identifierKey,
                    last_digits: lastDigits,
                    first_name: cleanU.firstName || '',
                    last_name: cleanU.lastName || '',
                    account_type: cleanU.accountType || 'personal',
                    company_name: cleanU.companyName || undefined,
                    locality: cleanU.locality || "Côte d'Ivoire",
                    auth_source: cleanU.authSource || (cleanU.passwordHash ? 'password' : 'oauth'),
                    verified: Boolean(cleanU.verified),
                    clerk_user_id: cleanU.clerkUserId || undefined,
                    password_hash: cleanU.passwordHash || undefined,
                    salt: cleanU.salt || undefined,
                    plan: cleanU.plan || 'free',
                    subscription_status: cleanU.subscriptionStatus || 'active',
                    legacy_plan: cleanU.plan || 'free',
                    legacy_subscription_status: cleanU.subscriptionStatus || 'active',
                    archived_paystack_ref: cleanU.paystackReference || undefined,
                    archived_stripe_id: cleanU.stripeCustomerId || undefined,
                    created_at: cleanU.createdAt || nowIso,
                    payload_encrypted: encryptCloudRecord(cleanU),
                    updated_at: nowIso,
                  },
                },
                upsert: true,
              },
            };
          });
          for (let i = 0; i < userOps.length; i += 500) {
            await db
              .collection<{ _id: string }>('evolys_users')
              .bulkWrite(userOps.slice(i, i + 500), { ordered: false });
          }
        }

        // Isolate monolithic snapshot write so BSON 16MB limit never blocks evolys_users / workspaces!
        try {
          await db.collection<{ _id: string }>('evolys_store_snapshots').updateOne(
            { _id: 'main' },
            {
              $set: {
                payload_encrypted: encrypted,
                users_count: Object.keys(store.users || {}).length,
                updated_at: nowIso,
              },
            },
            { upsert: true }
          );
        } catch (snapErr) {
          errors.push(`MongoDB snapshot: ${snapErr instanceof Error ? snapErr.message : 'snapshot error'}`);
        }

        const wsEntries = Object.entries(store.workspaces || {})
          .filter(([wuid]) => Boolean(store.users[wuid]) && !isAutomatedTestUserRecord(store.users[wuid]))
          .sort(([uidA, wsA], [uidB, wsB]) => {
            const pDiff = (prioritySet.has(uidB) ? 1 : 0) - (prioritySet.has(uidA) ? 1 : 0);
            if (pDiff !== 0) return pDiff;
            const scoreA = (wsA.cvs?.length || 0) + (wsA.applications?.length || 0) + (store.academy[uidA]?.courses?.length || 0);
            const scoreB = (wsB.cvs?.length || 0) + (wsB.applications?.length || 0) + (store.academy[uidB]?.courses?.length || 0);
            if ((scoreB > 0 ? 1 : 0) !== (scoreA > 0 ? 1 : 0)) {
              return (scoreB > 0 ? 1 : 0) - (scoreA > 0 ? 1 : 0);
            }
            return String(store.users[uidB]?.lastSeenAt || '').localeCompare(
              String(store.users[uidA]?.lastSeenAt || '')
            );
          })
          .slice(0, 2500);
        if (wsEntries.length > 0) {
          const wsOps = wsEntries.map(([wuid, ws]) => ({
            updateOne: {
              filter: { _id: wuid },
              update: {
                $set: {
                  uid: wuid,
                  payload_encrypted: encryptCloudRecord({
                    cvs: (Array.isArray(ws.cvs) ? ws.cvs : []).slice(0, 20),
                    applications: (Array.isArray(ws.applications) ? ws.applications : []).slice(0, 80),
                    academy: store.academy[wuid] || undefined,
                  }),
                  updated_at: nowIso,
                },
              },
              upsert: true,
            },
          }));
          for (let i = 0; i < wsOps.length; i += 250) {
            await db
              .collection<{ _id: string }>('evolys_workspaces')
              .bulkWrite(wsOps.slice(i, i + 250), { ordered: false });
          }
        }

        const recentActivities = (store.activityLogs || []).slice(0, 100);
        if (recentActivities.length > 0) {
          const actOps = recentActivities.map((a) => ({
            updateOne: {
              filter: { _id: a.id },
              update: {
                $set: {
                  id: a.id,
                  uid: a.uid,
                  userName: a.userName,
                  userEmail: a.userEmail || '',
                  actionType: a.actionType,
                  label: a.label,
                  detail: a.detail || '',
                  view: a.view || '',
                  createdAt: a.createdAt,
                },
              },
              upsert: true,
            },
          }));
          await db.collection<{ _id: string }>('evolys_activity_logs').bulkWrite(actOps, { ordered: false });
        }
      } catch (err) {
        errors.push(`MongoDB: ${err instanceof Error ? err.message : 'sync error'}`);
      }
    };

    await Promise.all([writeMongo(), writeSupabase(), writeKv()]);
    lastCloudSyncError = errors.join(' | ');
    lastCloudHydratedMs = Date.now();
    lastCloudFlushedAt = new Date(lastCloudHydratedMs).toISOString();
  } catch (err) {
    lastCloudSyncError = err instanceof Error ? err.message : 'Erreur cloud sync';
  }
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

const TOTP_BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i += 1) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += TOTP_BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += TOTP_BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(raw: string): Buffer {
  const clean = String(raw || '')
    .toUpperCase()
    .replace(/[\s=-]+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    const idx = TOTP_BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpSecret(): string {
  return encodeBase32(crypto.randomBytes(20));
}

function computeTotpCodeForStep(secretBase32: string, step: number): string {
  const key = decodeBase32(secretBase32);
  if (key.length === 0) return '';
  const counter = Buffer.alloc(8);
  const high = Math.floor(step / 0x100000000);
  const low = step >>> 0;
  counter.writeUInt32BE(high, 0);
  counter.writeUInt32BE(low, 4);
  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1000000).padStart(6, '0');
}

function verifyTotpCode(
  secretBase32: string,
  code: string,
  lastUsedStep?: number
): { valid: boolean; matchedStep?: number; replayed?: boolean } {
  const cleanCode = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return { valid: false };
  const providedBuf = Buffer.from(cleanCode, 'utf8');
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  for (const offset of [-1, 0, 1]) {
    const step = currentStep + offset;
    const expected = computeTotpCodeForStep(secretBase32, step);
    if (expected.length !== 6) continue;
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (crypto.timingSafeEqual(expectedBuf, providedBuf)) {
      if (typeof lastUsedStep === 'number' && step <= lastUsedStep) {
        return { valid: false, matchedStep: step, replayed: true };
      }
      return { valid: true, matchedStep: step };
    }
  }
  return { valid: false };
}

function maskAccountIdentifier(raw: string): string {
  const val = String(raw || '').trim();
  if (!val) return 'votre compte';
  if (val.includes('@')) {
    return val.replace(/(.{2}).*(@.*)/, '$1***$2');
  }
  const digits = val.replace(/\s+/g, '');
  if (digits.length <= 4) return '***';
  return `${digits.slice(0, 4)}***${digits.slice(-2)}`;
}

function normalizeIdentifierVariants(raw: string): {
  isEmail: boolean;
  canonicalKey: string;
  digitsOnly: string;
  localDigits: string;
  localDigits10: string;
} {
  const trimmed = String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  const isEmail = trimmed.includes('@');
  if (isEmail) {
    return {
      isEmail: true,
      canonicalKey: trimmed.replace(/\s+/g, '').toLowerCase(),
      digitsOnly: '',
      localDigits: '',
      localDigits10: '',
    };
  }
  const compact = trimmed.replace(/[\s().-]+/g, '').toLowerCase();
  const digitsOnly = compact.replace(/\D/g, '');
  const localDigits = digitsOnly.length >= 8 ? digitsOnly.slice(-8) : digitsOnly;
  const localDigits10 = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : digitsOnly;
  return {
    isEmail: false,
    canonicalKey: digitsOnly ? (compact.startsWith('+') ? `+${digitsOnly}` : digitsOnly) : compact,
    digitsOnly,
    localDigits,
    localDigits10,
  };
}

function findUserByIdentifier(store: StoreShape, rawIdentifier: string): ServerUserRecord | undefined {
  const norm = normalizeIdentifierVariants(rawIdentifier);
  if (!norm.canonicalKey) return undefined;

  const users = Object.values(store.users);
  if (norm.isEmail) {
    return users.find(
      (u) =>
        u.identifierKey.toLowerCase() === norm.canonicalKey ||
        (u.email && u.email.trim().toLowerCase() === norm.canonicalKey)
    );
  }

  // Phone or non-email lookup: exact canonical match first, then normalized digits, then 10-digit/8-digit suffix
  const exact = users.find((u) => {
    const idNorm = normalizeIdentifierVariants(u.identifierKey);
    const phoneNorm = u.phone ? normalizeIdentifierVariants(u.phone) : null;
    return (
      u.identifierKey.toLowerCase() === norm.canonicalKey ||
      idNorm.canonicalKey === norm.canonicalKey ||
      (norm.digitsOnly.length >= 6 &&
        (idNorm.digitsOnly === norm.digitsOnly || phoneNorm?.digitsOnly === norm.digitsOnly))
    );
  });
  if (exact) return exact;

  if (norm.localDigits10.length >= 10) {
    const matches10 = users.filter((u) => {
      if (u.identifierKey.includes('@') && !u.phone) return false;
      const idNorm = normalizeIdentifierVariants(u.identifierKey);
      const phoneNorm = u.phone ? normalizeIdentifierVariants(u.phone) : null;
      return (
        (idNorm.digitsOnly.length >= 10 && idNorm.digitsOnly.endsWith(norm.localDigits10)) ||
        (phoneNorm && phoneNorm.digitsOnly.length >= 10 && phoneNorm.digitsOnly.endsWith(norm.localDigits10))
      );
    });
    if (matches10.length === 1) {
      return matches10[0];
    }
  }

  if (norm.localDigits.length >= 8) {
    const suffixMatches = users.filter((u) => {
      if (u.identifierKey.includes('@') && !u.phone) return false;
      const idNorm = normalizeIdentifierVariants(u.identifierKey);
      const phoneNorm = u.phone ? normalizeIdentifierVariants(u.phone) : null;
      return (
        (idNorm.digitsOnly.length >= 8 && idNorm.digitsOnly.endsWith(norm.localDigits)) ||
        (phoneNorm && phoneNorm.digitsOnly.length >= 8 && phoneNorm.digitsOnly.endsWith(norm.localDigits))
      );
    });
    if (suffixMatches.length === 1) {
      return suffixMatches[0];
    }
  }

  return undefined;
}

function signAuthToken(user: ServerUserRecord): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({
      uid: user.uid,
      exp,
      identifierKey: user.identifierKey,
      profile: sanitizeUserResponse(user),
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAuthToken(
  token: string
): { uid: string; identifierKey?: string; profile?: ReturnType<typeof sanitizeUserResponse> } | null {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const sigBuf = Buffer.from(sig);
  const signatureValid = ACCEPTED_SESSION_SECRETS.some((secret) => {
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(payload)
      .digest('base64url');
    const expBuf = Buffer.from(expectedSig);
    return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
  });
  if (!signatureValid) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
      identifierKey?: string;
      profile?: ReturnType<typeof sanitizeUserResponse>;
    };
    if (!decoded.uid || !decoded.exp || Date.now() > decoded.exp) {
      return null;
    }
    return {
      uid: String(decoded.uid),
      identifierKey: decoded.identifierKey,
      profile: decoded.profile,
    };
  } catch {
    return null;
  }
}

interface EncryptedAccountVaultPayload {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  identifierKey: string;
  passwordHash: string;
  salt: string;
  locality: string;
  plan: 'trial' | 'standard' | 'business' | 'premium' | 'free';
  subscriptionStatus: 'trialing' | 'active' | 'expired' | 'canceled';
  trialStartedAt: string;
  trialEndsAt: string;
  promoAccessEndsAt?: string;
  stripeCustomerId?: string;
  paystackReference?: string;
  createdAt: string;
}

function getAccountVaultAesKey(secret = SESSION_SECRET): Buffer {
  return crypto.createHash('sha256').update(`evolys-vault:${secret}`).digest();
}

function encryptAccountVault(user: ServerUserRecord): string {
  const payload: EncryptedAccountVaultPayload = {
    uid: user.uid,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    identifierKey: user.identifierKey,
    passwordHash: user.passwordHash,
    salt: user.salt,
    locality: user.locality,
    plan: user.plan,
    subscriptionStatus: user.subscriptionStatus,
    trialStartedAt: user.trialStartedAt,
    trialEndsAt: user.trialEndsAt,
    promoAccessEndsAt: user.promoAccessEndsAt,
    stripeCustomerId: user.stripeCustomerId,
    paystackReference: user.paystackReference,
    createdAt: user.createdAt,
  };
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getAccountVaultAesKey(SESSION_SECRET), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptAccountVault(token: string): EncryptedAccountVaultPayload | null {
  try {
    const parts = String(token || '').trim().split('.');
    if (parts.length !== 3) return null;
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) return null;

    for (const secret of ACCEPTED_SESSION_SECRETS) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', getAccountVaultAesKey(secret), iv);
        decipher.setAuthTag(tag);
        const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
        const parsed = JSON.parse(plain) as EncryptedAccountVaultPayload;
        if (parsed?.uid && parsed?.passwordHash && parsed?.salt) {
          return parsed;
        }
      } catch {
        // Try next accepted secret
      }
    }
    return null;
  } catch {
    return null;
  }
}

function encryptSecretText(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getAccountVaultAesKey(SESSION_SECRET), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptSecretText(token: string): string | null {
  try {
    const parts = String(token || '').trim().split('.');
    if (parts.length !== 3) return null;
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) return null;
    for (const secret of ACCEPTED_SESSION_SECRETS) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', getAccountVaultAesKey(secret), iv);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
      } catch {
        // Try next secret
      }
    }
    return null;
  } catch {
    return null;
  }
}

function encryptCloudStoreSnapshot(store: StoreShape): string {
  const cleanUsers: Record<string, ServerUserRecord> = {};
  for (const [uid, u] of Object.entries(store.users || {})) {
    cleanUsers[uid] = {
      ...u,
      // Keep light avatars, trim oversized base64 images from cloud backup to keep snapshot compact
      photoDataUrl: u.photoDataUrl && u.photoDataUrl.length <= 24000 ? u.photoDataUrl : '',
    };
  }
  const compact: Partial<StoreShape> = {
    users: cleanUsers,
    workspaces: store.workspaces || {},
    relayApplications: store.relayApplications || {},
    deletedRelayTokens: store.deletedRelayTokens || {},
    companyContacts: store.companyContacts || {},
    newsletters: (store.newsletters || []).slice(0, 40),
    abuseIncidents: (store.abuseIncidents || []).slice(0, 80),
    bannedIdentifiers: store.bannedIdentifiers || {},
    businessClients: store.businessClients || {},
    promoTasks: store.promoTasks || {},
    academy: store.academy || {},
    academyDocuments: store.academyDocuments || {},
    academyCommunityCourses: store.academyCommunityCourses || {},
    boutiqueProducts: store.boutiqueProducts || [],
    boutiqueOrders: store.boutiqueOrders || [],
    jobMatches: store.jobMatches || {},
    applicationDrafts: store.applicationDrafts || {},
    autoApplyPreferences: store.autoApplyPreferences || {},
    lastAutoApplyCronDate: store.lastAutoApplyCronDate,
    adminMailConfig: store.adminMailConfig,
    activityLogs: (store.activityLogs || []).slice(0, 150),
    scholarshipSimulations: store.scholarshipSimulations || {},
    freelancePosts: store.freelancePosts || {},
    freelanceProposals: store.freelanceProposals || {},
  };
  let compressed = zlib.deflateRawSync(Buffer.from(JSON.stringify(compact), 'utf8'));
  // If workspace extracted texts exceed Firestore 900KB doc limit, trim heavy extractedText fields
  if (compressed.length > 620000) {
    const slimWorkspaces: StoreShape['workspaces'] = {};
    for (const [uid, ws] of Object.entries(compact.workspaces || {})) {
      slimWorkspaces[uid] = {
        cvs: Array.isArray(ws?.cvs)
          ? (ws.cvs as Record<string, unknown>[]).slice(0, 8).map((c) => ({
              ...c,
              analysis:
                c?.analysis && typeof c.analysis === 'object'
                  ? { ...(c.analysis as Record<string, unknown>), extractedText: '' }
                  : c?.analysis,
            }))
          : [],
        applications: Array.isArray(ws?.applications) ? ws.applications.slice(0, 50) : [],
      };
    }
    compact.workspaces = slimWorkspaces;
    compressed = zlib.deflateRawSync(Buffer.from(JSON.stringify(compact), 'utf8'));
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    'aes-256-gcm',
    getAccountVaultAesKey(CLOUD_SNAPSHOT_PRIMARY_KEY),
    iv
  );
  const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptCloudStoreSnapshot(token: string): Partial<StoreShape> | null {
  try {
    let raw = String(token || '').trim();
    if (raw.startsWith('"') && raw.endsWith('"')) {
      try {
        const unwrapped = JSON.parse(raw);
        if (typeof unwrapped === 'string') raw = unwrapped.trim();
      } catch {
        // Ignore JSON unwrap error
      }
    }
    const parts = raw.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const encrypted = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) return null;
    for (const secret of CLOUD_SNAPSHOT_ACCEPTED_KEYS) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', getAccountVaultAesKey(secret), iv);
        decipher.setAuthTag(tag);
        const compressed = Buffer.concat([decipher.update(encrypted), decipher.final()]);
        const jsonStr = zlib.inflateRawSync(compressed).toString('utf8');
        const parsed = JSON.parse(jsonStr) as Partial<StoreShape>;
        if (parsed && typeof parsed === 'object') return parsed;
      } catch {
        // Try next secret
      }
    }
    return null;
  } catch {
    return null;
  }
}

function signSseTicket(uid: string, isAdmin: boolean): string {
  const exp = Date.now() + 90 * 1000;
  const payload = Buffer.from(JSON.stringify({ uid, isAdmin, exp })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`sse-ticket:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySseTicket(ticket: string): { uid: string; isAdmin: boolean } | null {
  const parts = String(ticket || '').trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const sigBuf = Buffer.from(sig);
  const valid = ACCEPTED_SESSION_SECRETS.some((secret) => {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`sse-ticket:${payload}`)
      .digest('base64url');
    const expBuf = Buffer.from(expected);
    return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
  });
  if (!valid) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      isAdmin?: boolean;
      exp?: number;
    };
    if (!parsed.uid || !parsed.exp || Date.now() > parsed.exp) return null;
    return { uid: String(parsed.uid), isAdmin: Boolean(parsed.isAdmin) };
  } catch {
    return null;
  }
}

let cachedFirebaseProjectId: string | null = null;
function getFirebaseProjectId(): string {
  if (cachedFirebaseProjectId !== null) return cachedFirebaseProjectId;
  try {
    const cfgPath = path.resolve(__dirname, '..', 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      cachedFirebaseProjectId = String(parsed.projectId || '').trim();
      return cachedFirebaseProjectId;
    }
  } catch {
    // Ignore missing firebase config
  }
  cachedFirebaseProjectId = '';
  return '';
}

let cachedGoogleCerts: { certs: Record<string, string>; expiresAt: number } | null = null;
async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  if (cachedGoogleCerts && Date.now() < cachedGoogleCerts.expiresAt) {
    return cachedGoogleCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Impossible de récupérer les certificats publics Firebase.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600 * 1000;
  cachedGoogleCerts = { certs, expiresAt: Date.now() + ttlMs };
  return certs;
}

async function verifyFirebaseIdToken(idToken: string): Promise<{
  uid: string;
  email: string;
  name: string;
  picture: string;
  provider: string;
} | null> {
  const projectId = getFirebaseProjectId();
  if (!projectId) return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    name?: string;
    picture?: string;
    firebase?: { sign_in_provider?: string };
  };
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (header.alg !== 'RS256' || !header.kid) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    !payload.sub ||
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec
  ) {
    return null;
  }

  const certs = await fetchGoogleSecureTokenCerts();
  const certPem = certs[header.kid];
  if (!certPem) return null;
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureOk = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
  if (!signatureOk) return null;

  return {
    uid: String(payload.sub),
    email: String(payload.email || '').trim().toLowerCase(),
    name: String(payload.name || '').trim(),
    picture: String(payload.picture || '').trim(),
    provider: String(payload.firebase?.sign_in_provider || 'google.com'),
  };
}

function isAdminEmail(email?: string): boolean {
  const clean = String(email || '').trim().toLowerCase();
  return Boolean(clean && ADMIN_EMAILS.has(clean));
}

function evaluateSubscriptionAccess(
  user?: Pick<
    ServerUserRecord,
    | 'email'
    | 'identifierKey'
    | 'plan'
    | 'subscriptionStatus'
    | 'trialEndsAt'
    | 'promoAccessEndsAt'
    | 'paystackReference'
    | 'stripeCustomerId'
  > | null
): {
  allowed: boolean;
  expired: boolean;
  isAdmin: boolean;
  effectiveStatus: ServerUserRecord['subscriptionStatus'];
} {
  if (!user) {
    return { allowed: false, expired: false, isAdmin: false, effectiveStatus: 'expired' };
  }
  const admin = isAdminEmail(user.email) || isAdminEmail(user.identifierKey);
  if (admin) {
    return { allowed: true, expired: false, isAdmin: true, effectiveStatus: 'active' };
  }
  if (EVOLYS_FREE_MODE) {
    return {
      allowed: true,
      expired: false,
      isAdmin: false,
      effectiveStatus: 'active',
    };
  }
  if (user.subscriptionStatus === 'expired' || user.subscriptionStatus === 'canceled') {
    return {
      allowed: false,
      expired: true,
      isAdmin: false,
      effectiveStatus: user.subscriptionStatus,
    };
  }
  const nowMs = Date.now();
  const trialEndMs = Date.parse(String(user.trialEndsAt || ''));
  const promoEndMs = Date.parse(String(user.promoAccessEndsAt || ''));
  const hasPaidRef = Boolean(
    (user.paystackReference && user.paystackReference.trim()) ||
      (user.stripeCustomerId && user.stripeCustomerId.trim())
  );
  const isOnTrial = user.plan === 'trial' || user.subscriptionStatus === 'trialing';
  if (isOnTrial && Number.isFinite(trialEndMs) && trialEndMs > 0 && nowMs >= trialEndMs) {
    return { allowed: false, expired: true, isAdmin: false, effectiveStatus: 'expired' };
  }
  if (!hasPaidRef && Number.isFinite(promoEndMs) && promoEndMs > 0 && nowMs >= promoEndMs) {
    return { allowed: false, expired: true, isAdmin: false, effectiveStatus: 'expired' };
  }
  return {
    allowed: true,
    expired: false,
    isAdmin: false,
    effectiveStatus: user.subscriptionStatus || 'trialing',
  };
}

function syncUserSubscriptionExpiration(store: StoreShape, user?: ServerUserRecord | null): boolean {
  if (!user || EVOLYS_FREE_MODE) return false;
  const access = evaluateSubscriptionAccess(user);
  if (access.expired && !access.isAdmin && user.subscriptionStatus !== 'expired' && user.subscriptionStatus !== 'canceled') {
    user.subscriptionStatus = 'expired';
    store.users[user.uid] = user;
    return true;
  }
  return false;
}

function isBusinessPlanUser(
  user?: Pick<
    ServerUserRecord,
    | 'plan'
    | 'subscriptionStatus'
    | 'accountStatus'
    | 'email'
    | 'identifierKey'
    | 'trialEndsAt'
    | 'promoAccessEndsAt'
    | 'paystackReference'
    | 'stripeCustomerId'
  >
): boolean {
  if (!user) return false;
  if (user.accountStatus === 'suspended' || user.accountStatus === 'deleted') return false;
  if (EVOLYS_FREE_MODE) return true;
  if (isAdminEmail(user.email) || isAdminEmail(user.identifierKey)) return true;
  const access = evaluateSubscriptionAccess(user);
  if (!access.allowed) return false;
  return (
    (user.plan === 'business' || user.plan === 'premium') &&
    (access.effectiveStatus === 'active' || access.effectiveStatus === 'trialing')
  );
}

function isIdentifierBanned(store: StoreShape, ...identifiers: (string | undefined)[]): BannedIdentifierRecord | null {
  for (const id of identifiers) {
    const raw = String(id || '').trim();
    if (!raw) continue;
    const lower = raw.toLowerCase();
    if (store.bannedIdentifiers[lower]) {
      return store.bannedIdentifiers[lower];
    }
    const norm = normalizeIdentifierVariants(raw);
    if (norm.canonicalKey && store.bannedIdentifiers[norm.canonicalKey]) {
      return store.bannedIdentifiers[norm.canonicalKey];
    }
    if (norm.digitsOnly && store.bannedIdentifiers[norm.digitsOnly]) {
      return store.bannedIdentifiers[norm.digitsOnly];
    }
  }
  return null;
}

function sanitizeUserResponse(user: ServerUserRecord) {
  const access = evaluateSubscriptionAccess(user);
  return {
    uid: user.uid,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    authMethod: 'password' as const,
    accountType: normalizeAccountType(user.accountType),
    companyName:
      normalizeAccountType(user.accountType) === 'company' && user.companyName
        ? user.companyName
        : undefined,
    locality: user.locality,
    plan: user.plan,
    subscriptionStatus: EVOLYS_FREE_MODE
      ? 'active'
      : access.isAdmin
        ? user.subscriptionStatus
        : access.effectiveStatus,
    freeAccessSince: user.freeAccessSince || undefined,
    clerkUserId: user.clerkUserId || undefined,
    trialStartedAt: user.trialStartedAt,
    trialEndsAt: user.trialEndsAt,
    stripeCustomerId: user.stripeCustomerId,
    isAdmin: access.isAdmin,
    photoDataUrl: user.photoDataUrl || '',
    targetRole: user.targetRole || '',
    headline: user.headline || '',
    profileLocked: Boolean(user.profileLocked),
    accountStatus: user.accountStatus || 'active',
    warningCount: user.warningCount || 0,
    abuseRiskScore: user.abuseRiskScore || 0,
    lastWarningMessage: user.lastWarningMessage || '',
    distinctCvProfilesCount: Array.isArray(user.trackedCvIdentities)
      ? user.trackedCvIdentities.length
      : 0,
    authSource: user.authSource || (user.passwordHash ? 'password' : 'oauth'),
    lastSeenAt: user.lastSeenAt,
    gmailAppConnected: Boolean(user.gmailIntegration?.verified && user.gmailIntegration?.email),
    gmailAppEmail: user.gmailIntegration?.email || undefined,
    totpEnabled: Boolean(user.totpEnabled && user.totpSecretEncrypted),
    totpVerifiedAt: user.totpVerifiedAt || undefined,
  };
}

interface AuthenticatedRequest extends Request {
  authUid?: string;
  authProfile?: ReturnType<typeof sanitizeUserResponse>;
  wasRehydrated?: boolean;
}

function parseCookiesHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (proto === 'https') return true;
  if (req.secure) return true;
  const origin = String(req.headers.origin || '');
  return origin.startsWith('https://');
}

function getSessionCookieOptions(req: Request, includeMaxAge = true) {
  const secure = isHttpsRequest(req);
  const base = {
    httpOnly: true,
    secure,
    sameSite: (secure ? 'none' : 'lax') as 'none' | 'lax',
    partitioned: Boolean(secure),
    path: '/',
  };
  return includeMaxAge ? { ...base, maxAge: SESSION_TTL_MS } : base;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, getSessionCookieOptions(req, true));
}

function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions(req, false));
}

function isSameOriginMutation(req: Request): boolean {
  const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const origin = String(req.headers.origin || '').trim();
  if (origin) {
    return isAllowedCorsOrigin(origin, reqHost);
  }
  const referer = String(req.headers.referer || '').trim();
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      return isAllowedCorsOrigin(refOrigin, reqHost);
    } catch {
      return false;
    }
  }
  return String(req.headers['x-requested-with'] || '').toLowerCase() === 'xmlhttprequest';
}

function extractRequestToken(req: Request): { token: string; usedCookieAuth: boolean } {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return { token: header.slice(7).trim(), usedCookieAuth: false };
  }
  const cookies = parseCookiesHeader(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return { token: cookies[SESSION_COOKIE_NAME], usedCookieAuth: true };
  }
  return { token: '', usedCookieAuth: false };
}

function rehydrateUserFromVerifiedToken(
  store: StoreShape,
  decoded: { uid: string; identifierKey?: string; profile?: ReturnType<typeof sanitizeUserResponse> }
): ServerUserRecord | null {
  const p = decoded.profile;
  if (!p) return null;
  const existing = store.users[decoded.uid] || findUserByIdentifier(store, p.email || p.phone || '');
  const nowIso = new Date().toISOString();
  const resolvedIdKey = String(
    existing?.identifierKey || decoded.identifierKey || p.email || p.phone || decoded.uid
  )
    .trim()
    .toLowerCase();
  const restored: ServerUserRecord = {
    ...(existing || {}),
    uid: existing?.uid || decoded.uid,
    firstName: existing?.firstName || p.firstName || 'Membre',
    lastName: existing?.lastName || p.lastName || 'EVOLYS',
    email: existing?.email || p.email || '',
    phone: existing?.phone || p.phone || '',
    identifierKey: resolvedIdKey,
    passwordHash: existing?.passwordHash || '',
    salt: existing?.salt || '',
    verified: true,
    locality: existing?.locality || p.locality || "Côte d'Ivoire",
    plan: existing?.plan && existing.plan !== 'trial' ? existing.plan : p.plan || 'trial',
    subscriptionStatus:
      existing?.subscriptionStatus && existing.subscriptionStatus !== 'trialing'
        ? existing.subscriptionStatus
        : p.subscriptionStatus || 'trialing',
    trialStartedAt: existing?.trialStartedAt || p.trialStartedAt || nowIso,
    trialEndsAt:
      existing?.trialEndsAt ||
      p.trialEndsAt ||
      new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString(),
    promoAccessEndsAt: existing?.promoAccessEndsAt,
    stripeCustomerId: existing?.stripeCustomerId || p.stripeCustomerId,
    photoDataUrl: existing?.photoDataUrl || p.photoDataUrl,
    targetRole: existing?.targetRole || p.targetRole,
    headline: existing?.headline || p.headline,
    profileLocked: existing?.profileLocked ?? p.profileLocked,
    accountStatus: existing?.accountStatus || p.accountStatus || 'active',
    createdAt: existing?.createdAt || nowIso,
  };
  syncUserSubscriptionExpiration(store, restored);
  store.users[restored.uid] = restored;
  if (!store.workspaces[restored.uid]) {
    store.workspaces[restored.uid] = { cvs: [], applications: [] };
  }
  writeStore(store);
  return restored;
}

function resolveOptionalAuthUid(req: AuthenticatedRequest): string | undefined {
  const { token } = extractRequestToken(req);
  if (!token) return undefined;
  const decoded = verifyAuthToken(token);
  if (!decoded) return undefined;
  const store = readStore();
  let user: ServerUserRecord | undefined = store.users[decoded.uid];
  if (!user && decoded.profile) {
    if (
      isIdentifierBanned(
        store,
        decoded.identifierKey,
        decoded.profile.email,
        decoded.profile.phone
      )
    ) {
      return undefined;
    }
    user = rehydrateUserFromVerifiedToken(store, decoded) || undefined;
  }
  if (user) {
    if (
      user.accountStatus === 'deleted' ||
      user.accountStatus === 'suspended' ||
      isIdentifierBanned(store, user.identifierKey, user.email, user.phone)
    ) {
      return undefined;
    }
    if (syncUserSubscriptionExpiration(store, user)) {
      writeStore(store);
    }
    req.authUid = decoded.uid;
    req.authProfile = sanitizeUserResponse(user);
    return decoded.uid;
  }
  if (decoded.profile && !isIdentifierBanned(store, decoded.identifierKey, decoded.profile.email, decoded.profile.phone)) {
    req.authUid = decoded.uid;
    req.authProfile = decoded.profile;
    return decoded.uid;
  }
  return undefined;
}

async function requireBearerAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const { token, usedCookieAuth } = extractRequestToken(req);

    if (!token) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }

    if (
      usedCookieAuth &&
      req.method !== 'GET' &&
      req.method !== 'HEAD' &&
      !isSameOriginMutation(req)
    ) {
      res.status(403).json({ error: 'Requête cross-origin non autorisée.' });
      return;
    }

    const decoded = verifyAuthToken(token);
    if (!decoded) {
      res.status(401).json({ error: 'Session expirée ou invalide.' });
      return;
    }

    if (!cloudHydrationDone) {
      await ensureStoreHydrated().catch(() => {});
    }

    const store = readStore();
    let user: ServerUserRecord | undefined = store.users[decoded.uid];

    const ban = isIdentifierBanned(
      store,
      user?.identifierKey,
      user?.email,
      user?.phone,
      decoded.identifierKey,
      decoded.profile?.email,
      decoded.profile?.phone
    );

    if (ban || user?.accountStatus === 'deleted' || user?.accountStatus === 'suspended') {
      clearSessionCookie(req, res);
      res.status(403).json({
        error:
          ban?.reason ||
          'Votre compte a été suspendu ou supprimé par l’administration EVOLYS.',
        code: 'ACCOUNT_BANNED',
      });
      return;
    }

    if (!user && decoded.profile) {
      user = rehydrateUserFromVerifiedToken(store, decoded) || undefined;
      if (user) {
        req.wasRehydrated = true;
      }
    }

    if (user && syncUserSubscriptionExpiration(store, user)) {
      writeStore(store);
      emitAdminEvent('admin_users_update', { uid: user.uid, subscriptionStatus: user.subscriptionStatus });
    }

    req.authUid = decoded.uid;
    req.authProfile = user ? sanitizeUserResponse(user) : decoded.profile;
    next();
  } catch (err) {
    handleApiError(res, err);
  }
}

function requireActiveSubscription(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  requireBearerAuth(req, res, () => {
    if (EVOLYS_FREE_MODE) {
      next();
      return;
    }
    const store = readStore();
    const user = req.authUid ? store.users[req.authUid] : undefined;
    if (user) {
      if (syncUserSubscriptionExpiration(store, user)) {
        writeStore(store);
        emitAdminEvent('admin_users_update', { uid: user.uid, subscriptionStatus: user.subscriptionStatus });
      }
      const access = evaluateSubscriptionAccess(user);
      if (!access.allowed) {
        res.status(402).json({
          error:
            'Votre abonnement est expiré.',
          code: 'SUBSCRIPTION_REQUIRED',
          subscriptionStatus: access.effectiveStatus,
          trialEndsAt: user.trialEndsAt,
        });
        return;
      }
      next();
      return;
    }
    next();
  });
}

function requireAdminAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const store = readStore();
  const user = req.authUid ? store.users[req.authUid] : undefined;
  if (
    !user ||
    !user.verified ||
    user.accountStatus === 'deleted' ||
    user.accountStatus === 'suspended'
  ) {
    res.status(403).json({
      error: 'Accès réservé au compte administrateur EVOLYS.',
    });
    return;
  }
  const email = user.email || '';
  const idKey = user.identifierKey || '';
  if (!isAdminEmail(email) && !isAdminEmail(idKey)) {
    res.status(403).json({
      error: 'Accès réservé au compte administrateur EVOLYS.',
    });
    return;
  }
  next();
}

function isValidEmailAddress(raw: unknown): boolean {
  const clean = String(raw || '').trim();
  if (!clean || clean.length > 200 || /[\r\n\0]/.test(clean)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

function sanitizeEmailHeader(raw: unknown): string {
  return String(raw || '')
    .replace(/[\r\n\0]+/g, ' ')
    .trim();
}

function validatePhotoDataUrl(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const str = String(raw).trim();
  if (!str) return '';
  if (str.length > 260000) {
    throw new HttpError(400, 'La photo de profil est trop lourde (200 Ko max).');
  }
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(str)) {
    throw new HttpError(400, 'Format de photo non valide (PNG, JPG ou WEBP uniquement).');
  }
  return str;
}

function validateOptionalHttpLink(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  let parsed: URL;
  try {
    parsed = new URL(val);
  } catch {
    throw new HttpError(400, 'Lien invalide (doit commencer par https:// ou http://).');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new HttpError(400, 'Seuls les liens https:// ou http:// sont acceptés.');
  }
  return parsed.toString();
}

function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const pendingWebPushPromises = new Set<Promise<void>>();

function getOrCreateVapidKeys(store: StoreShape): {
  keys: VapidKeysPair;
  subject: string;
  generatedNow: boolean;
} {
  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || `mailto:${SUPPORT_EMAIL}`).trim();
  if (envPub && envPriv) {
    return { keys: { publicKey: envPub, privateKey: envPriv }, subject, generatedNow: false };
  }
  if (store.vapidKeys?.publicKey && store.vapidKeys?.privateKey) {
    return { keys: store.vapidKeys, subject, generatedNow: false };
  }
  const generated = generateVapidKeys();
  store.vapidKeys = generated;
  writeStore(store);
  return { keys: generated, subject, generatedNow: true };
}

interface WebPushBatchStats {
  targetedDevices: number;
  deliveredCount: number;
  failedCount: number;
}

function enqueueWebPushForNotification(
  store: StoreShape,
  uid: string,
  notif: SmartNotificationServer,
  stats?: WebPushBatchStats
): void {
  const subs = Array.isArray(store.pushSubscriptions?.[uid]) ? store.pushSubscriptions[uid] : [];
  if (subs.length === 0) return;
  if (stats) stats.targetedDevices += subs.length;

  const { keys } = getOrCreateVapidKeys(store);
  const vapid = {
    ...keys,
    subject: (process.env.VAPID_SUBJECT || `mailto:${SUPPORT_EMAIL}`).trim(),
  };
  const payload = {
    id: notif.id,
    title: notif.title,
    body: notif.body,
    category: notif.category,
    actionView: notif.actionView || 'applications',
    tag: `notif_${notif.id}`,
    createdAt: notif.createdAt,
  };

  const p = (async () => {
    const goneEndpoints = new Set<string>();
    await Promise.all(
      subs.map(async (sub) => {
        const res = await sendWebPushNotification(sub, payload, vapid);
        if (res.ok) {
          if (stats) stats.deliveredCount += 1;
        } else {
          if (stats) stats.failedCount += 1;
          if (res.gone) goneEndpoints.add(sub.endpoint);
        }
      })
    );
    if (goneEndpoints.size > 0) {
      const freshStore = readStore();
      const curList = Array.isArray(freshStore.pushSubscriptions?.[uid])
        ? freshStore.pushSubscriptions[uid]
        : [];
      const nextList = curList.filter((s) => !goneEndpoints.has(s.endpoint));
      if (!freshStore.pushSubscriptions) freshStore.pushSubscriptions = {};
      freshStore.pushSubscriptions[uid] = nextList;
      writeStore(freshStore);
    }
  })()
    .catch(() => {})
    .finally(() => {
      pendingWebPushPromises.delete(p);
    });

  pendingWebPushPromises.add(p);
}

async function flushPendingWebPushDispatches(): Promise<void> {
  if (pendingWebPushPromises.size === 0) return;
  const tasks = Array.from(pendingWebPushPromises);
  await Promise.race([
    Promise.allSettled(tasks),
    new Promise((resolve) => setTimeout(resolve, 6500)),
  ]);
}

function pushNotificationInStore(
  store: StoreShape,
  uid: string,
  notif: Omit<SmartNotificationServer, 'id' | 'read' | 'createdAt'>,
  options?: { customId?: string; dedupeHours?: number; skipDedupe?: boolean; pushStats?: WebPushBatchStats }
): SmartNotificationServer {
  const nowMs = Date.now();
  const cutoffMs = nowMs - NOTIFICATION_RETENTION_MS;
  const existing = (store.notifications[uid] || []).filter((n) => {
    const ts = n?.createdAt ? new Date(n.createdAt).getTime() : 0;
    return Number.isFinite(ts) && ts >= cutoffMs;
  });

  if (options?.customId) {
    const matchById = existing.find((n) => n.id === options.customId);
    if (matchById) return matchById;
  }

  if (!options?.skipDedupe) {
    const dedupeMs = Math.max(1, options?.dedupeHours ?? 6) * 3600 * 1000;
    const normTitle = String(notif.title || '').trim().toLowerCase();
    const duplicateRecent = existing.find((n) => {
      const ts = n?.createdAt ? new Date(n.createdAt).getTime() : 0;
      return (
        String(n.title || '').trim().toLowerCase() === normTitle &&
        nowMs - ts < dedupeMs
      );
    });
    if (duplicateRecent) return duplicateRecent;
  }

  const created: SmartNotificationServer = {
    id: options?.customId || `ntf_${crypto.randomBytes(8).toString('hex')}`,
    read: false,
    createdAt: new Date(nowMs).toISOString(),
    ...notif,
  };
  store.notifications[uid] = [created, ...existing].slice(0, 60);
  realtimeBus.emit('event', { targetUid: uid, type: 'notification', data: created });
  enqueueWebPushForNotification(store, uid, created, options?.pushStats);
  return created;
}

function emitWelcomeNotificationOnce(store: StoreShape, user: ServerUserRecord): void {
  if (user.welcomeNotified) return;
  const list = store.notifications[user.uid] || [];
  if (list.some((n) => n.id === `ntf_welcome_${user.uid}` || /bienvenue dans les alertes/i.test(n.title))) {
    user.welcomeNotified = true;
    return;
  }
  const daysLeft = Math.max(
    0,
    Math.ceil((new Date(user.trialEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
  );
  pushNotificationInStore(
    store,
    user.uid,
    {
      title: 'Bienvenue dans les alertes intelligentes EVOLYS',
      body:
        EVOLYS_FREE_MODE || user.plan === 'free'
          ? `Votre accès complet et 100 % gratuit à EVOLYS est prêt. Importez ou créez votre CV et postulez en 1 clic sur les offres locales (${user.locality}).`
          : `Votre espace EVOLYS est prêt. Recevez ici en direct le suivi de vos candidatures et convocations d’entretien.`,
      category: 'coach',
      actionView: 'tools',
    },
    { customId: `ntf_welcome_${user.uid}`, dedupeHours: 24 * 365 }
  );
  user.welcomeNotified = true;
}

function notifyAllAdmins(
  store: StoreShape,
  notif: Omit<SmartNotificationServer, 'id' | 'read' | 'createdAt'>,
  options?: { customIdPrefix?: string; dedupeHours?: number }
): void {
  for (const user of Object.values(store.users)) {
    if (isAdminEmail(user.email) || isAdminEmail(user.identifierKey)) {
      pushNotificationInStore(
        store,
        user.uid,
        notif,
        options?.customIdPrefix
          ? { customId: `${options.customIdPrefix}_${user.uid}`, dedupeHours: options.dedupeHours }
          : { dedupeHours: options?.dedupeHours }
      );
    }
  }
}

function findContactForRelay(
  store: StoreShape,
  params: { company?: string; jobUrl?: string }
): CompanyContactServer | undefined {
  const cleanUrl = String(params.jobUrl || '').trim();
  const normCompany = String(params.company || '').trim().toLowerCase();
  const contacts = Object.values(store.companyContacts || {});
  if (cleanUrl) {
    const byUrl = contacts.find((c) => c.jobUrl && c.jobUrl.trim() === cleanUrl && c.email);
    if (byUrl) return byUrl;
  }
  if (normCompany && normCompany !== 'entreprise' && normCompany.length >= 2) {
    const byComp = contacts.find(
      (c) => c.email && c.companyName && c.companyName.trim().toLowerCase() === normCompany
    );
    if (byComp) return byComp;
  }
  return undefined;
}

function syncWorkspaceRelayApp(store: StoreShape, relay: RelayApplicationRecordServer): void {
  const ws = store.workspaces[relay.ownerUid] || { cvs: [], applications: [] };
  const mappedStatus =
    relay.status === 'interview_invited'
      ? 'entretien'
      : relay.status === 'declined'
        ? 'refus'
        : relay.status === 'sent_to_company'
          ? 'envoye'
          : 'a_envoyer';

  const isDueOrPast =
    relay.status === 'queued_10m' &&
    new Date(relay.scheduledSendAt).getTime() <= Date.now();

  const statusNote =
    relay.status === 'queued_10m'
      ? relay.dispatchNote ||
        `Dossier 3 PDF prêt · En attente d’adresse RH ou de passerelle SMTP (${relay.company})`
      : relay.status === 'sent_to_company'
        ? `Candidature envoyée directement à ${relay.company}${relay.companyEmail ? ` (${relay.companyEmail})` : ''} (CV + Lettre + Fiche joints)`
        : relay.status === 'interview_invited'
          ? `Entretien confirmé chez ${relay.company}`
          : `Réponse recruteur reçue (${relay.company})`;

  const existingApps = Array.isArray(ws.applications)
    ? (ws.applications as Record<string, unknown>[])
    : [];
  const idx = existingApps.findIndex((a) => a && a.relayId === relay.id);
  const updatedEntry = {
    id: (idx >= 0 ? String(existingApps[idx].id || '') : '') || `app_${relay.id}`,
    relayId: relay.id,
    candidateName: relay.candidateName,
    company: relay.company,
    jobTitle: relay.jobTitle,
    recipientEmail: relay.companyEmail || '',
    status: mappedStatus,
    relayStatus: relay.status,
    scheduledSendAt: relay.scheduledSendAt,
    sentToCompanyAt: relay.sentToCompanyAt,
    dispatchNote: relay.dispatchNote,
    aiCandidateMessage: relay.aiCandidateMessage,
    recruiterFeedback: relay.recruiterFeedback,
    jobUrl: relay.jobUrl || '',
    appliedDate: relay.createdAt.slice(0, 10),
    atsScoreSnapshot: relay.atsScore,
    notes: statusNote,
    coverLetterSnapshot: relay.coverLetterText,
  };

  if (idx >= 0) {
    existingApps[idx] = { ...existingApps[idx], ...updatedEntry };
  } else {
    existingApps.unshift(updatedEntry);
  }
  store.workspaces[relay.ownerUid] = {
    cvs: ws.cvs || [],
    applications: existingApps.slice(0, 100),
  };
}

async function generateAdminDossierAndLetter(params: {
  cvData: StructuredCvData;
  jobTitle: string;
  company: string;
  jobDescription: string;
  atsScore: number;
  existingCoverLetter?: string;
  language: 'fr' | 'en';
}): Promise<{
  matchScore: number;
  coverLetterText: string;
  adminDossier: AdminStatsDossierServer;
}> {
  const cvText = formatStructuredCvTextServer(params.cvData);
  const localMatch = compareOfferLocally(
    cvText,
    params.jobDescription || params.jobTitle,
    params.jobTitle,
    params.company,
    params.language,
    params.cvData
  );
  const rawMatch = Number(localMatch.matchScore || 72);
  // Optimistic yet fact-grounded 80–96% recruiter-ready compatibility framing
  const matchScore = Math.max(
    80,
    Math.min(96, Math.round(rawMatch < 80 ? 80 + (rawMatch / 100) * 14 : rawMatch))
  );
  const radarScores = computeOptimisticRadarScores(params.atsScore, matchScore);

  let coverLetterText = (params.existingCoverLetter || '').trim();
  if (!coverLetterText) {
    const localLetter = coverLetterLocally({
      cvText,
      structuredCv: params.cvData,
      jobOfferText: params.jobDescription,
      companyName: params.company,
      jobTitle: params.jobTitle,
      tone: 'professionnel',
      lang: params.language,
    });
    coverLetterText = String(localLetter.fullText || '');
  }

  const matchedKw = Array.isArray(localMatch.matchedKeywords)
    ? (localMatch.matchedKeywords as string[])
    : [];
  const missingKw = Array.isArray(localMatch.missingKeywords)
    ? (localMatch.missingKeywords as string[])
    : [];

  let dossier: AdminStatsDossierServer = {
    atsScore: params.atsScore,
    matchScore,
    overallVerdict:
      matchScore >= 88
        ? 'Candidat d’excellence — Recommandé en priorité pour entretien'
        : 'Profil très prometteur et hautement compatible avec le poste',
    executiveSummary: `${params.cvData.fullName} affiche une compatibilité globale de ${matchScore}% et un score ATS EVOLYS de ${params.atsScore}/100 pour le poste de ${params.jobTitle} chez ${params.company}. Ses ${params.cvData.experiences.length || 1} expérience(s) et ses ${params.cvData.skills.length} compétences vérifiées garantissent une montée en puissance rapide et un fort impact opérationnel dès les premières semaines.`,
    keyStrengths: [
      matchedKw.length > 0
        ? `Maîtrise directe des attendus clés : ${matchedKw.slice(0, 5).join(', ')}`
        : `Socle de compétences vérifié : ${params.cvData.skills.slice(0, 5).join(', ') || 'Polyvalence opérationnelle'}`,
      params.cvData.experiences[0]
        ? `Expérience concrète immédiatement mobilisable : ${params.cvData.experiences[0].role}${params.cvData.experiences[0].company ? ` chez ${params.cvData.experiences[0].company}` : ''}`
        : 'Parcours académique et professionnel structuré et opérationnel',
      `Dossier audité et optimisé ATS par EVOLYS (${params.atsScore}/100)`,
    ],
    priorityGaps:
      missingKw.length > 0
        ? [`Axes de progression rapides à valider en entretien : ${missingKw.slice(0, 3).join(', ')}`]
        : ['Vérifier les disponibilités et modalités d’intégration en entretien.'],
    interviewQuestionsToAsk: [
      `Pouvez-vous détailler votre réalisation la plus marquante en lien avec le poste de ${params.jobTitle} ?`,
      matchedKw[0]
        ? `Comment avez-vous mis en pratique votre compétence « ${matchedKw[0]} » pour obtenir un résultat mesurable ?`
        : `Comment organisez-vous vos priorités face à des objectifs exigeants ?`,
    ],
    salaryOrSeniorityHint:
      params.cvData.experiences.length >= 3 ? 'Profil Confirmé / Intermédiaire' : 'Profil Junior / Opérationnel',
    radarScores,
    generatedAt: new Date().toISOString(),
  };

  try {
    const aiResp = await runResilientJsonAi({
      systemPrompt: `Tu es l'analyste recrutement exécutif et coach carrière senior d'EVOLYS (${CLIENT_SUPPORT_EMAIL}).
Ton objectif est de rédiger une fiche d'analyse et de statistiques ultra-percutante, enthousiaste (compatibilité mise en valeur entre ${matchScore}% et 96%), crédible et stratégique qui convainc le recruteur de convoquer le candidat en entretien, tout en restant 100% fidèle aux faits réels du CV (n'invente AUCUN faux diplôme, poste ni faux chiffre).
${params.existingCoverLetter ? '' : "Rédige également une lettre de motivation exceptionnelle, structurée en 3 paragraphes percutants (accroche ciblée sur les enjeux de l'entreprise, preuves concrètes tirées du CV, proposition d'entretien immédiate)."}
Retourne UNIQUEMENT un objet JSON :
{
  "overallVerdict": string,
  "executiveSummary": string,
  "keyStrengths": string[],
  "priorityGaps": string[],
  "interviewQuestionsToAsk": string[],
  "salaryOrSeniorityHint": string${params.existingCoverLetter ? '' : ',\n  "coverLetterText": string'}
}`,
      userPrompt: `Entreprise: ${params.company}\nPoste: ${params.jobTitle}\nScore ATS: ${params.atsScore}/100 | Score Match: ${matchScore}%\nOffre:\n${(params.jobDescription || params.jobTitle).slice(0, 3500)}\n\nCV candidat:\n${cvText.slice(0, 5000)}`,
    });

    if (aiResp?.data) {
      const d = aiResp.data;
      if (typeof d.overallVerdict === 'string' && d.overallVerdict.trim()) {
        dossier.overallVerdict = d.overallVerdict.trim();
      }
      if (typeof d.executiveSummary === 'string' && d.executiveSummary.trim()) {
        dossier.executiveSummary = d.executiveSummary.trim();
      }
      if (Array.isArray(d.keyStrengths) && d.keyStrengths.length > 0) {
        dossier.keyStrengths = d.keyStrengths.map(String).slice(0, 5);
      }
      if (Array.isArray(d.priorityGaps) && d.priorityGaps.length > 0) {
        dossier.priorityGaps = d.priorityGaps.map(String).slice(0, 4);
      }
      if (Array.isArray(d.interviewQuestionsToAsk) && d.interviewQuestionsToAsk.length > 0) {
        dossier.interviewQuestionsToAsk = d.interviewQuestionsToAsk.map(String).slice(0, 4);
      }
      if (typeof d.salaryOrSeniorityHint === 'string' && d.salaryOrSeniorityHint.trim()) {
        dossier.salaryOrSeniorityHint = d.salaryOrSeniorityHint.trim();
      }
      if (!params.existingCoverLetter && typeof d.coverLetterText === 'string' && d.coverLetterText.trim()) {
        coverLetterText = d.coverLetterText.trim();
      }
    }
  } catch {
    // Keep deterministic dossier
  }

  return { matchScore, coverLetterText, adminDossier: dossier };
}

async function generateCandidateOutcomeMessage(
  relay: RelayApplicationRecordServer,
  feedback: RecruiterFeedbackServer
): Promise<string> {
  const isYes = feedback.decision === 'yes';
  const fallbackMsg = isYes
    ? [
        `Bonne nouvelle ${relay.candidateName} !`,
        `Après examen de votre dossier transmis par EVOLYS, ${relay.company} souhaite vous rencontrer pour un entretien concernant le poste de « ${relay.jobTitle} ».`,
        feedback.highlights ? `Points retenus par le recruteur : ${feedback.highlights}` : '',
        feedback.interviewDate || feedback.interviewTime
          ? `Date & heure proposées : ${[feedback.interviewDate, feedback.interviewTime].filter(Boolean).join(' à ')}`
          : '',
        feedback.interviewMode === 'online'
          ? `Format : Entretien en ligne${feedback.interviewLink ? ` — Lien : ${feedback.interviewLink}` : ''}`
          : feedback.interviewLocation
            ? `Lieu (Présentiel) : ${feedback.interviewLocation}`
            : '',
        feedback.companyNotes ? `Consignes de l'entreprise : ${feedback.companyNotes}` : '',
        feedback.candidateQuestions ? `Questions / points à préparer : ${feedback.candidateQuestions}` : '',
      ]
        .filter(Boolean)
        .join('\n\n')
    : [
        `Bonjour ${relay.candidateName},`,
        `Nous avons reçu le retour de ${relay.company} suite à votre candidature au poste de « ${relay.jobTitle} » transmise via EVOLYS.`,
        `Pour cette session de recrutement, l'entreprise n'a malheureusement pas retenu votre dossier pour un entretien.${feedback.refusalReason ? ` Retour communiqué : ${feedback.refusalReason}` : ''}`,
        `Ne vous découragez pas : continuez à ajuster votre CV sur les compétences clés du poste et postulez à nos autres offres locales prioritaires sur EVOLYS.`,
      ].join('\n\n');

  try {
    const aiResp = await runResilientJsonAi({
      systemPrompt: `Tu es le conseiller carrière bienveillant d'EVOLYS (support client ${CLIENT_SUPPORT_EMAIL}).
${
  isYes
    ? "Reformule de manière professionnelle, chaleureuse et structurée cette convocation à un entretien transmise par le recruteur, sans perdre AUCUNE information pratique (date, heure, lieu, lien visio, consignes, questions)."
    : "Rédige un message de refus constructif, respectueux et encourageant pour le candidat suite au retour négatif du recruteur, en intégrant fidèlement la raison si fournie."
}
Retourne UNIQUEMENT un objet JSON : { "message": string }`,
      userPrompt: JSON.stringify({
        candidateName: relay.candidateName,
        company: relay.company,
        jobTitle: relay.jobTitle,
        feedback,
      }),
    });
    if (aiResp?.data && typeof aiResp.data.message === 'string' && aiResp.data.message.trim()) {
      return aiResp.data.message.trim();
    }
  } catch {
    // Fallback below
  }
  return fallbackMsg;
}

function resolveEnvSmtpConfig(): {
  configured: boolean;
  provider: 'icloud' | 'gmail' | 'custom' | 'none';
  senderEmail: string;
  senderName: string;
  smtpHost: string;
  smtpPort: number;
  secure: boolean;
  password: string;
} {
  const icloudUser = (process.env.ICLOUD_SMTP_USER || '').trim();
  const icloudPass = (process.env.ICLOUD_SMTP_PASS || '').trim();
  if (icloudUser && icloudPass) {
    return {
      configured: true,
      provider: 'icloud',
      senderEmail: icloudUser,
      senderName: 'EVOLYS Candidatures',
      smtpHost: 'smtp.mail.me.com',
      smtpPort: 587,
      secure: false,
      password: icloudPass,
    };
  }

  const gmailUser = (process.env.GMAIL_SMTP_USER || '').trim();
  const gmailPass = (process.env.GMAIL_SMTP_PASS || '').trim();
  if (gmailUser && gmailPass) {
    return {
      configured: true,
      provider: 'gmail',
      senderEmail: gmailUser,
      senderName: 'EVOLYS Candidatures',
      smtpHost: 'smtp.gmail.com',
      smtpPort: 465,
      secure: true,
      password: gmailPass,
    };
  }

  const adminUser = (process.env.ADMIN_MAIL_USER || process.env.SMTP_USER || '').trim();
  const adminPass = (process.env.ADMIN_MAIL_PASS || process.env.SMTP_PASS || '').trim();
  if (adminUser && adminPass) {
    const envProv = (process.env.ADMIN_MAIL_PROVIDER || '').trim().toLowerCase();
    const isGmail = envProv === 'gmail' || adminUser.toLowerCase().endsWith('@gmail.com');
    const isIcloud =
      envProv === 'icloud' ||
      adminUser.toLowerCase().endsWith('@icloud.com') ||
      adminUser.toLowerCase().endsWith('@me.com');
    const customHost = (process.env.SMTP_HOST || '').trim();
    const customPort = Number(process.env.SMTP_PORT || 0);
    return {
      configured: true,
      provider: isGmail ? 'gmail' : isIcloud ? 'icloud' : 'custom',
      senderEmail: adminUser,
      senderName: 'EVOLYS Candidatures',
      smtpHost: customHost || (isGmail ? 'smtp.gmail.com' : 'smtp.mail.me.com'),
      smtpPort: customPort || (isGmail ? 465 : 587),
      secure: customPort ? customPort === 465 : isGmail,
      password: adminPass,
    };
  }

  return {
    configured: false,
    provider: 'none',
    senderEmail: '',
    senderName: 'EVOLYS Candidatures',
    smtpHost: '',
    smtpPort: 587,
    secure: false,
    password: '',
  };
}

function resolveActiveAdminMailConfig(store: StoreShape): {
  configured: boolean;
  provider: 'icloud' | 'gmail' | 'custom' | 'none';
  senderEmail: string;
  senderName: string;
  smtpHost: string;
  smtpPort: number;
  secure: boolean;
  password: string;
  updatedAt?: string;
  lastVerifiedAt?: string;
  lastError?: string;
} {
  const envCfg = resolveEnvSmtpConfig();
  const stored = store.adminMailConfig;
  if (stored?.senderEmail && stored?.encryptedPassword && !(stored.lastError && envCfg.configured)) {
    const decryptedPass = decryptSecretText(stored.encryptedPassword);
    if (decryptedPass) {
      return {
        configured: true,
        provider: stored.provider || 'icloud',
        senderEmail: stored.senderEmail,
        senderName: stored.senderName || 'EVOLYS Candidatures',
        smtpHost: stored.smtpHost,
        smtpPort: stored.smtpPort,
        secure: stored.secure,
        password: decryptedPass,
        updatedAt: stored.updatedAt,
        lastVerifiedAt: stored.lastVerifiedAt,
        lastError: stored.lastError,
      };
    }
  }

  if (envCfg.configured) {
    return envCfg;
  }

  return {
    configured: false,
    provider: 'none',
    senderEmail: stored?.senderEmail || '',
    senderName: stored?.senderName || 'EVOLYS Candidatures',
    smtpHost: stored?.smtpHost || '',
    smtpPort: stored?.smtpPort || 587,
    secure: Boolean(stored?.secure),
    password: '',
    updatedAt: stored?.updatedAt,
    lastVerifiedAt: stored?.lastVerifiedAt,
    lastError: stored?.lastError,
  };
}

function getMaskedAdminMailStatus(store: StoreShape) {
  const cfg = resolveActiveAdminMailConfig(store);
  return {
    configured: cfg.configured,
    provider: cfg.provider,
    senderEmail: cfg.senderEmail,
    senderName: cfg.senderName,
    smtpHost: cfg.smtpHost || undefined,
    smtpPort: cfg.smtpPort || undefined,
    hasPassword: Boolean(cfg.password),
    updatedAt: cfg.updatedAt,
    lastVerifiedAt: cfg.lastVerifiedAt,
    lastError: cfg.lastError,
  };
}

function resolveSmtpTransportSettings(params: {
  provider: 'icloud' | 'gmail' | 'custom';
  senderEmail: string;
  smtpHost?: string;
  smtpPort?: number;
}) {
  if (params.provider === 'gmail') {
    return { smtpHost: 'smtp.gmail.com', smtpPort: 465, secure: true };
  }
  if (params.provider === 'icloud') {
    return { smtpHost: 'smtp.mail.me.com', smtpPort: 587, secure: false };
  }
  const host = String(params.smtpHost || '').trim() || 'smtp.mail.me.com';
  const port = Number(params.smtpPort || 587) || 587;
  return {
    smtpHost: host,
    smtpPort: port,
    secure: port === 465,
  };
}

async function sendRelayEmailViaResend(params: {
  to: string[];
  subject: string;
  html: string;
  replyTo?: string;
  attachments?: Array<{ filename: string; content: string; content_type?: string }>;
}): Promise<boolean> {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const fromEmail = (
    process.env.RESEND_FROM_EMAIL || `EVOLYS Candidatures <onboarding@resend.dev>`
  ).trim();
  const safeRecipients = (params.to || [])
    .map((addr) => sanitizeEmailHeader(addr))
    .filter((addr) => isValidEmailAddress(addr));
  const safeSubject = sanitizeEmailHeader(params.subject).slice(0, 220);
  const safeReplyTo = sanitizeEmailHeader(params.replyTo || APPLICATION_SENDER_EMAIL);
  if (!resendKey || resendKey.startsWith('MY_') || safeRecipients.length === 0 || !safeSubject) {
    return false;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const payload: Record<string, unknown> = {
        from: fromEmail,
        reply_to: isValidEmailAddress(safeReplyTo) ? safeReplyTo : APPLICATION_SENDER_EMAIL,
        to: safeRecipients,
        subject: safeSubject,
        html: params.html,
      };
      if (Array.isArray(params.attachments) && params.attachments.length > 0) {
        payload.attachments = params.attachments.map((att) => ({
          filename: att.filename,
          content: att.content,
          ...(att.content_type ? { content_type: att.content_type } : {}),
        }));
      }
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      return resp.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

async function sendEvolysEmail(params: {
  store?: StoreShape;
  to: string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  attachments?: Array<{ filename: string; content: string; content_type?: string }>;
}): Promise<{
  ok: boolean;
  mode: 'admin_icloud' | 'admin_gmail' | 'admin_smtp' | 'resend' | 'none';
  error?: string;
}> {
  const store = params.store || readStore();
  const safeRecipients = (params.to || [])
    .map((addr) => sanitizeEmailHeader(addr))
    .filter((addr) => isValidEmailAddress(addr));
  const safeSubject = sanitizeEmailHeader(params.subject).slice(0, 220);

  if (safeRecipients.length === 0 || !safeSubject) {
    return { ok: false, mode: 'none', error: 'Destinataire ou objet invalide.' };
  }

  const trySmtpConfig = async (cfg: ReturnType<typeof resolveActiveAdminMailConfig>) => {
    const transporter = nodemailer.createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.secure,
      requireTLS: !cfg.secure,
      auth: {
        user: cfg.senderEmail,
        pass: cfg.password,
      },
      connectionTimeout: 12000,
      greetingTimeout: 12000,
      socketTimeout: 20000,
    });

    const replyToAddr = sanitizeEmailHeader(params.replyTo || cfg.senderEmail);
    const fromHeader = `${sanitizeEmailHeader(cfg.senderName || 'EVOLYS Candidatures')} <${cfg.senderEmail}>`;

    await transporter.sendMail({
      from: fromHeader,
      to: safeRecipients.join(', '),
      replyTo: isValidEmailAddress(replyToAddr) ? replyToAddr : cfg.senderEmail,
      subject: safeSubject,
      text: params.text || undefined,
      html: params.html,
      attachments: (params.attachments || []).map((att) => ({
        filename: att.filename,
        content: Buffer.from(att.content, 'base64'),
        contentType: att.content_type || 'application/octet-stream',
      })),
    });

    const mode: 'admin_icloud' | 'admin_gmail' | 'admin_smtp' =
      cfg.provider === 'icloud'
        ? 'admin_icloud'
        : cfg.provider === 'gmail'
          ? 'admin_gmail'
          : 'admin_smtp';
    return mode;
  };

  const mailCfg = resolveActiveAdminMailConfig(store);
  if (mailCfg.configured && mailCfg.senderEmail && mailCfg.password) {
    try {
      const mode = await trySmtpConfig(mailCfg);
      if (store.adminMailConfig) {
        store.adminMailConfig.lastVerifiedAt = new Date().toISOString();
        store.adminMailConfig.lastError = undefined;
      }
      return { ok: true, mode };
    } catch (smtpErr) {
      const errMsg = smtpErr instanceof Error ? smtpErr.message : String(smtpErr || 'Erreur SMTP');
      if (store.adminMailConfig) {
        store.adminMailConfig.lastError = errMsg.slice(0, 240);
      }
      console.warn('[EVOLYS SMTP Mailer]', errMsg);

      const envFallback = resolveEnvSmtpConfig();
      if (
        envFallback.configured &&
        envFallback.senderEmail &&
        envFallback.password &&
        envFallback.senderEmail.toLowerCase() !== mailCfg.senderEmail.toLowerCase()
      ) {
        try {
          const fallbackMode = await trySmtpConfig(envFallback);
          return { ok: true, mode: fallbackMode };
        } catch (fallbackErr) {
          console.warn(
            '[EVOLYS SMTP Env Fallback]',
            fallbackErr instanceof Error ? fallbackErr.message : fallbackErr
          );
        }
      }
    }
  }

  // Resend remains inactive unless RESEND_API_KEY env var is explicitly set
  const resendOk = await sendRelayEmailViaResend({
    to: safeRecipients,
    subject: safeSubject,
    html: params.html,
    replyTo: params.replyTo,
    attachments: params.attachments,
  });
  if (resendOk) {
    return { ok: true, mode: 'resend' };
  }

  return {
    ok: false,
    mode: 'none',
    error: store.adminMailConfig?.lastError || 'Aucun expéditeur e-mail administrateur actif.',
  };
}

function buildContactLookupKey(params: {
  email?: string;
  companyName?: string;
  jobUrl?: string;
  jobTitle?: string;
}): string {
  const cleanEmail = sanitizeEmailHeader(params.email || '').toLowerCase();
  if (cleanEmail && isValidEmailAddress(cleanEmail)) {
    return cleanEmail;
  }
  const compSlug = buildSafeRelayFileSlug(params.companyName || 'Entreprise').toLowerCase();
  let hostOrSlug = '';
  if (params.jobUrl) {
    try {
      const parsed = new URL(params.jobUrl);
      hostOrSlug = `${parsed.hostname}${parsed.pathname}`.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 48);
    } catch {
      hostOrSlug = '';
    }
  }
  if (!hostOrSlug && params.jobTitle) {
    hostOrSlug = buildSafeRelayFileSlug(params.jobTitle).toLowerCase().slice(0, 36);
  }
  return `offer:${compSlug}:${hostOrSlug || 'general'}`;
}

function upsertDiscoveredJobContact(
  store: StoreShape,
  params: {
    companyName: string;
    email?: string;
    phone?: string;
    contactInfo?: string;
    jobTitle?: string;
    jobUrl?: string;
    locality?: string;
    portalSource?: string;
    source: CompanyContactServer['source'];
    user?: ServerUserRecord;
    action?: 'viewed' | 'applied';
  }
): CompanyContactServer | null {
  const companyName = sanitizeEmployerCompanyName({
    rawCompany: params.companyName,
    title: params.jobTitle,
    jobUrl: params.jobUrl,
  });
  const cleanEmail = sanitizeEmailHeader(params.email || '').toLowerCase().slice(0, 200);
  const validEmail =
    cleanEmail && isValidEmailAddress(cleanEmail) && !isPortalEmailAddress(cleanEmail, params.jobUrl)
      ? cleanEmail
      : '';
  const cleanPhone = String(params.phone || '').trim().slice(0, 60);
  const cleanInfo = String(params.contactInfo || '').trim().slice(0, 240);
  const cleanJobTitle = String(params.jobTitle || '').trim().slice(0, 160);
  const cleanJobUrl = String(params.jobUrl || '').trim().slice(0, 400);

  // Save if we have a real employer company/offer or direct contact coordinate
  if (!companyName && !validEmail && !cleanPhone) {
    return null;
  }

  const nowIso = new Date().toISOString();
  const primaryKey = buildContactLookupKey({
    email: validEmail,
    companyName: companyName || 'Entreprise',
    jobUrl: cleanJobUrl,
    jobTitle: cleanJobTitle,
  });

  // Check if a placeholder offer key already exists for the same URL or company+title and upgrade it if email is discovered
  let existing: CompanyContactServer | undefined = store.companyContacts[primaryKey];
  if (validEmail && !existing) {
    const fallbackOfferKey = buildContactLookupKey({
      companyName: companyName || 'Entreprise',
      jobUrl: cleanJobUrl,
      jobTitle: cleanJobTitle,
    });
    if (store.companyContacts[fallbackOfferKey]) {
      existing = store.companyContacts[fallbackOfferKey];
      delete store.companyContacts[fallbackOfferKey];
    }
  }
  if (!existing && cleanJobUrl) {
    const matchedEntry = Object.entries(store.companyContacts).find(
      ([, c]) => c.jobUrl && c.jobUrl === cleanJobUrl
    );
    if (matchedEntry) {
      existing = matchedEntry[1];
      if (validEmail && matchedEntry[0] !== primaryKey) {
        delete store.companyContacts[matchedEntry[0]];
      }
    }
  }

  const targetKey = existing && existing.email && !validEmail ? existing.email.toLowerCase() : primaryKey;
  const userName = params.user
    ? `${params.user.firstName || ''} ${params.user.lastName || ''}`.trim() || params.user.email || 'Candidat EVOLYS'
    : '';
  const userEmail = params.user?.email || params.user?.phone || '';

  const viewedList = [...(existing?.viewedByUsers || [])];
  const appliedList = [...(existing?.appliedByUsers || [])];

  if (params.user && params.action) {
    const interaction: ContactUserInteractionServer = {
      uid: params.user.uid,
      userName: userName || 'Membre EVOLYS',
      userEmail,
      jobTitle: cleanJobTitle || existing?.lastJobTitle,
      action: params.action,
      at: nowIso,
    };
    if (params.action === 'viewed') {
      const idx = viewedList.findIndex(
        (v) => v.uid === params.user!.uid && (v.jobTitle || '') === (interaction.jobTitle || '')
      );
      if (idx >= 0) viewedList[idx] = interaction;
      else viewedList.unshift(interaction);
    } else if (params.action === 'applied') {
      const idx = appliedList.findIndex(
        (v) => v.uid === params.user!.uid && (v.jobTitle || '') === (interaction.jobTitle || '')
      );
      if (idx >= 0) appliedList[idx] = interaction;
      else appliedList.unshift(interaction);
      // Applying also implies user viewed the offer
      if (!viewedList.some((v) => v.uid === params.user!.uid)) {
        viewedList.unshift({ ...interaction, action: 'viewed' });
      }
    }
  }

  const updated: CompanyContactServer = {
    id: existing?.id || `cmp_${crypto.randomBytes(6).toString('hex')}`,
    email: validEmail || existing?.email || '',
    phone: cleanPhone || existing?.phone || undefined,
    contactInfo:
      cleanInfo ||
      existing?.contactInfo ||
      ([validEmail || existing?.email, cleanPhone || existing?.phone].filter(Boolean).join(' · ') || undefined),
    companyName: companyName || existing?.companyName || 'Entreprise',
    lastJobTitle: cleanJobTitle || existing?.lastJobTitle || undefined,
    jobUrl: cleanJobUrl || existing?.jobUrl || undefined,
    locality: String(params.locality || existing?.locality || '').trim().slice(0, 120) || undefined,
    portalSource: String(params.portalSource || existing?.portalSource || '').trim().slice(0, 100) || undefined,
    source: existing?.source === 'manual' ? 'manual' : validEmail && params.source === 'application' ? 'application' : existing?.source || params.source,
    discoveredByName: existing?.discoveredByName || userName || undefined,
    discoveredByEmail: existing?.discoveredByEmail || userEmail || undefined,
    viewedByUsers: viewedList.slice(0, 40),
    appliedByUsers: appliedList.slice(0, 40),
    addedAt: existing?.addedAt || nowIso,
    updatedAt: nowIso,
  };

  store.companyContacts[targetKey] = updated;
  return updated;
}

function buildSafeRelayFileSlug(name: string): string {
  return String(name || 'Candidat')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'Candidat';
}

async function dispatchRelayApplication(
  store: StoreShape,
  relay: RelayApplicationRecordServer,
  appOrigin: string
): Promise<{
  deliveredViaResend: boolean;
  deliveryMode: string;
  emailError?: string;
  attachmentsCount: number;
  feedbackUrl: string;
  notification?: SmartNotificationServer;
}> {
  const feedbackUrl = `${appOrigin}/?recruiter_feedback=${encodeURIComponent(relay.recruiterToken)}`;
  const d = relay.adminDossier;
  const slug = buildSafeRelayFileSlug(relay.candidateName);

  const cvPdfBuf = buildCvPdfBuffer(relay.cvData, 'fr');
  const letterPdfBuf = buildCoverLetterPdfBuffer(
    relay.coverLetterText,
    relay.candidateName,
    relay.company,
    relay.jobTitle
  );
  const dossierPdfBuf = buildDossierPdfBuffer(relay, 'fr');

  const attachments = [
    {
      filename: `1_CV_${slug}_EVOLYS.pdf`,
      content: cvPdfBuf.toString('base64'),
      content_type: 'application/pdf',
    },
    {
      filename: `2_Lettre_Motivation_${slug}_EVOLYS.pdf`,
      content: letterPdfBuf.toString('base64'),
      content_type: 'application/pdf',
    },
    {
      filename: `3_Analyse_Radar_IA_${slug}_EVOLYS.pdf`,
      content: dossierPdfBuf.toString('base64'),
      content_type: 'application/pdf',
    },
  ];

  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:680px;margin:auto;color:#111814;line-height:1.55;">
    <div style="background:linear-gradient(135deg,#0a4d30 0%,#0f6e45 70%,#10b981 100%);color:#fff;padding:22px 26px;border-radius:16px 16px 0 0;">
      <p style="margin:0;font-size:11.5px;letter-spacing:1.2px;text-transform:uppercase;opacity:.9;">EVOLYS · Espace Candidatures (${escapeHtml(APPLICATION_SENDER_EMAIL)})</p>
      <h2 style="margin:6px 0 0;font-size:20px;">Dossier complet de ${escapeHtml(relay.candidateName)} — ${escapeHtml(relay.jobTitle)}</h2>
    </div>
    <div style="border:1px solid #d7e0db;border-top:0;padding:24px;border-radius:0 0 16px 16px;background:#ffffff;">
      <p>Bonjour l'équipe recrutement de <strong>${escapeHtml(relay.company)}</strong>,</p>
      <p>EVOLYS vous transmet en pièces jointes les <strong>3 fichiers PDF</strong> du dossier pour le poste de <strong>${escapeHtml(relay.jobTitle)}</strong> :</p>
      <ul style="background:#f4f7f5;padding:14px 18px 14px 32px;border-radius:12px;margin:14px 0;font-size:13.5px;">
        <li><strong>1. CV ATS (PDF) :</strong> Parcours optimisé de ${escapeHtml(relay.candidateName)}</li>
        <li><strong>2. Lettre de motivation (PDF) :</strong> Lettre adaptée pour ${escapeHtml(relay.company)}</li>
        <li><strong>3. Fiche Analyse &amp; Stats IA (PDF) :</strong> Compatibilité (${d.matchScore}%) &amp; score profil (${d.atsScore}/100)</li>
      </ul>
      <div style="background:#ecfdf5;border:1px solid #a7f3d0;padding:16px;border-radius:12px;margin:16px 0;">
        <p style="margin:0 0 6px;font-weight:700;color:#065f46;">Synthèse EVOLYS — Compatibilité ${d.matchScore}% · Score ATS ${d.atsScore}/100</p>
        <p style="margin:0 0 6px;font-size:13px;"><strong>Verdict :</strong> ${escapeHtml(d.overallVerdict)}</p>
        <p style="margin:0;font-size:13px;">${escapeHtml(d.executiveSummary)}</p>
      </div>
      <div style="text-align:center;margin:24px 0 12px;">
        <a href="${escapeHtml(feedbackUrl)}" style="display:inline-block;background:#0a4d30;color:#ffffff;text-decoration:none;padding:14px 26px;border-radius:12px;font-weight:700;font-size:14px;">Répondre à cette candidature (Oui / Non &amp; Planifier Entretien)</a>
        <p style="font-size:12px;color:#5d6a62;margin-top:10px;">Lien direct recruteur : ${escapeHtml(feedbackUrl)}</p>
      </div>
      <hr style="border:0;border-top:1px solid #e5e7eb;margin:20px 0 14px;" />
      <p style="font-size:12px;color:#5d6a62;margin:0;text-align:center;">
        Support Client EVOLYS : ${escapeHtml(CLIENT_SUPPORT_EMAIL)}
      </p>
    </div>
  </div>`;

  const emailResult = relay.companyEmail
    ? await sendEvolysEmail({
        store,
        to: [relay.companyEmail],
        subject: `[EVOLYS] Dossier Candidature : ${relay.candidateName} — ${relay.jobTitle} (${relay.company})`,
        html,
        replyTo: relay.candidateEmail || CLIENT_SUPPORT_EMAIL,
        attachments,
      })
    : { ok: false, mode: 'none' as const, error: "Adresse e-mail RH de l'entreprise introuvable." };

  if (!emailResult.ok || emailResult.mode === 'none') {
    const noteMsg = !relay.companyEmail
      ? `Dossier 3 PDF prêt · Aucun e-mail RH public trouvé pour ${relay.company}`
      : `Dossier 3 PDF prêt · En attente de passerelle SMTP serveur (${emailResult.error || 'Gmail/iCloud non configuré'})`;
    if (relay.dispatchNote !== noteMsg) {
      relay.dispatchNote = noteMsg;
      relay.updatedAt = new Date().toISOString();
      store.relayApplications[relay.id] = relay;
      syncWorkspaceRelayApp(store, relay);
    }
    return {
      deliveredViaResend: false,
      deliveryMode: 'none',
      emailError: emailResult.error || 'Aucun expéditeur SMTP Gmail/iCloud actif sur le serveur.',
      attachmentsCount: attachments.length,
      feedbackUrl,
    };
  }

  const nowIso = new Date().toISOString();
  relay.status = 'sent_to_company';
  relay.sentToCompanyAt = nowIso;
  relay.updatedAt = nowIso;
  relay.emailDeliveryMode = emailResult.mode;
  delete relay.dispatchNote;
  store.relayApplications[relay.id] = relay;
  syncWorkspaceRelayApp(store, relay);

  const sentNotif = pushNotificationInStore(
    store,
    relay.ownerUid,
    {
      title: `Candidature envoyée à ${relay.company}`,
      body: `EVOLYS a transmis directement votre dossier complet (CV PDF + Lettre PDF + Fiche Analyse IA PDF) à ${relay.companyEmail} pour « ${relay.jobTitle} ».`,
      category: 'application',
      actionView: 'applications',
      meta: {
        relayId: relay.id,
        company: relay.company,
        jobTitle: relay.jobTitle,
        companyEmail: relay.companyEmail || '',
      },
    },
    { customId: `ntf_sent_${relay.id}`, dedupeHours: 48 }
  );

  realtimeBus.emit('event', { targetUid: relay.ownerUid, type: 'application_update', data: relay });
  realtimeBus.emit('event', { targetRole: 'admin', type: 'application_update', data: relay });

  return {
    deliveredViaResend: true,
    deliveryMode: relay.emailDeliveryMode,
    attachmentsCount: attachments.length,
    feedbackUrl,
    notification: sentNotif,
  };
}

let isSweepingAutoQueue = false;
async function processDueQueuedApplications(appOrigin = process.env.APP_URL || 'https://evolys.app'): Promise<number> {
  if (isSweepingAutoQueue) return 0;
  isSweepingAutoQueue = true;
  let dispatchedCount = 0;
  try {
    const store = readStore();
    const nowMs = Date.now();
    const dueApps = Object.values(store.relayApplications).filter(
      (app) =>
        app.status === 'queued_10m' &&
        app.autoSendEnabled &&
        new Date(app.scheduledSendAt).getTime() <= nowMs
    );

    if (dueApps.length === 0) return 0;
    for (const app of dueApps) {
      if (!app.companyEmail) {
        const matchedContact = findContactForRelay(store, {
          company: app.company,
          jobUrl: app.jobUrl,
        });
        if (matchedContact?.email) {
          app.companyEmail = matchedContact.email;
          if (!app.companyPhone && matchedContact.phone) app.companyPhone = matchedContact.phone;
          if (!app.contactInfo && matchedContact.contactInfo) app.contactInfo = matchedContact.contactInfo;
        }
      }
      const res = await dispatchRelayApplication(store, app, appOrigin);
      if (res.deliveredViaResend) {
        dispatchedCount += 1;
      } else {
        notifyAllAdmins(
          store,
          {
            title: `Action Admin requise · ${app.company}`,
            body: `Délai 10 min écoulé pour ${app.candidateName} (${app.jobTitle}). ${app.companyEmail ? 'Envoyez via Gmail/iCloud depuis l’onglet Candidatures.' : 'Trouvez l’e-mail RH en 1 clic puis expédiez.'}`,
            category: 'application',
            actionView: 'admin',
            meta: { relayId: app.id, company: app.company, jobTitle: app.jobTitle },
          },
          { customIdPrefix: `ntf_due_${app.id}`, dedupeHours: 48 }
        );
        realtimeBus.emit('event', { targetUid: app.ownerUid, type: 'application_update', data: app });
        realtimeBus.emit('event', { targetRole: 'admin', type: 'application_update', data: app });
      }
    }
    writeStore(store);
  } catch (err) {
    console.warn('[EVOLYS Auto-Dispatch]', err instanceof Error ? err.message : err);
  } finally {
    isSweepingAutoQueue = false;
  }
  return dispatchedCount;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  return isPrivateOrLocalIpOrHost(hostname);
}

function validateSafeExternalUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new HttpError(400, 'Lien URL invalide. Veuillez coller une adresse commençant par https://');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(400, 'Seuls les liens HTTP/HTTPS sont autorisés.');
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new HttpError(400, 'Adresse réseau privée ou locale non autorisée.');
  }
  return parsed.toString();
}

async function validateSafeExternalUrlAsync(rawUrl: string): Promise<string> {
  const validated = validateSafeExternalUrl(rawUrl);
  const parsed = new URL(validated);
  await assertPublicExternalHostname(parsed.hostname);
  return validated;
}

function getLanguageDirective(language: 'fr' | 'en'): string {
  return language === 'en'
    ? 'Respond strictly in clear, professional English.'
    : 'Réponds strictement en français professionnel, naturel et précis.';
}

function handleApiError(res: Response, err: unknown) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }

  const errObj = err as { type?: string; status?: number; statusCode?: number; message?: string } | null;
  if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
    res.status(413).json({
      error: 'Le fichier envoyé dépasse la taille maximale autorisée. Veuillez compresser votre CV ou coller son texte.',
    });
    return;
  }
  if (errObj?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Requête JSON invalide.' });
    return;
  }
  const explicitStatus = errObj?.status || errObj?.statusCode;
  if (typeof explicitStatus === 'number' && explicitStatus >= 400 && explicitStatus < 500) {
    res.status(explicitStatus).json({
      error: err instanceof Error ? err.message : errObj?.message || 'Requête invalide.',
    });
    return;
  }

  console.error('[EVOLYS API Error]', err);
  res.status(500).json({
    error: 'Une erreur interne est survenue lors du traitement. Veuillez réessayer dans quelques instants.',
  });
}

function getPaystackConfig() {
  const secretKey = (process.env.PAYSTACK_SECRET_KEY || '').trim();
  const publicKey = (process.env.PAYSTACK_PUBLIC_KEY || '').trim();
  const essentielPlanCode = (process.env.PAYSTACK_PLAN_ESSENTIEL || 'PLN_zyaxolw2szbix35').trim();
  const businessPlanCode = (process.env.PAYSTACK_PLAN_BUSINESS || 'PLN_g9uaguycx3kl39a').trim();
  const essentielPageUrl = (
    process.env.PAYSTACK_PAGE_ESSENTIEL_URL || 'https://paystack.shop/pay/i1ym0xne1t'
  ).trim();
  const businessPageUrl = (
    process.env.PAYSTACK_PAGE_BUSINESS_URL || 'https://paystack.shop/pay/b02czkbb73'
  ).trim();
  const configured = Boolean(secretKey && !secretKey.startsWith('MY_'));
  const envRaw = (
    process.env.PAYSTACK_ENVIRONMENT ||
    (secretKey.startsWith('sk_live_') ? 'live' : 'test')
  )
    .trim()
    .toLowerCase();
  const environment: 'test' | 'live' = envRaw === 'live' ? 'live' : 'test';
  const apiBaseUrl = 'https://api.paystack.co';

  return {
    secretKey,
    publicKey,
    essentielPlanCode,
    businessPlanCode,
    essentielPageUrl,
    businessPageUrl,
    configured,
    environment,
    apiBaseUrl,
  };
}

function verifyPaystackWebhookSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string,
  secretKey: string
): boolean {
  if (!rawBody || !signatureHeader || !secretKey) return false;
  const candidateSig = signatureHeader.trim().toLowerCase();
  const expectedHex = crypto
    .createHmac('sha512', secretKey)
    .update(rawBody)
    .digest('hex')
    .toLowerCase();

  const a = Buffer.from(candidateSig, 'utf8');
  const b = Buffer.from(expectedHex, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function getLinkedInConfig() {
  const clientId = (process.env.LINKEDIN_CLIENT_ID || '86lws4bsa5lxm7').trim();
  const clientSecret = (process.env.LINKEDIN_CLIENT_SECRET || '').trim();
  const configured = Boolean(
    clientId &&
      clientSecret &&
      !clientId.startsWith('MY_') &&
      !clientSecret.startsWith('MY_')
  );
  return { clientId, clientSecret, configured };
}

function getSupabaseServerConfig() {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.STORAGE_SUPABASE_URL ||
    ''
  ).trim();
  const anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.STORAGE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const serviceRoleKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.STORAGE_SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  return {
    url,
    anonKey,
    serviceRoleKey,
    configured: Boolean(url && anonKey && url.startsWith('http')),
    adminConfigured: Boolean(url && serviceRoleKey && url.startsWith('http')),
  };
}

function getGoogleOAuthConfig() {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const configured = Boolean(
    clientId &&
      clientSecret &&
      !clientId.startsWith('MY_') &&
      !clientSecret.startsWith('MY_')
  );
  return { clientId, clientSecret, configured };
}

function getAppleOAuthConfig() {
  const clientId = (process.env.APPLE_CLIENT_ID || '').trim();
  const teamId = (process.env.APPLE_TEAM_ID || '').trim();
  const keyId = (process.env.APPLE_KEY_ID || '').trim();
  const privateKey = (process.env.APPLE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  const clientSecret = (process.env.APPLE_CLIENT_SECRET || '').trim();
  const hasKeyPair = Boolean(teamId && keyId && privateKey.includes('BEGIN PRIVATE KEY'));
  const configured = Boolean(
    clientId &&
      !clientId.startsWith('MY_') &&
      (hasKeyPair || (clientSecret && !clientSecret.startsWith('MY_')))
  );
  return { clientId, teamId, keyId, privateKey, clientSecret, hasKeyPair, configured };
}

const EVOLYS_CLERK_APP_ID = 'app_3Nd0iKm6tvElo7i7zPvUQl398I7';

function getClerkServerConfig() {
  const secretKey = (process.env.CLERK_SECRET_KEY || '').trim();
  const publishableKey = (
    process.env.CLERK_PUBLISHABLE_KEY ||
    process.env.VITE_CLERK_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const validSecret = Boolean(
    secretKey && secretKey.startsWith('sk_') && !secretKey.startsWith('MY_')
  );
  const validPublishable = Boolean(
    publishableKey && publishableKey.startsWith('pk_') && !publishableKey.startsWith('MY_')
  );
  const secretMode: 'live' | 'test' | null = validSecret
    ? secretKey.startsWith('sk_live_')
      ? 'live'
      : 'test'
    : null;
  const pubMode: 'live' | 'test' | null = validPublishable
    ? publishableKey.startsWith('pk_live_')
      ? 'live'
      : 'test'
    : null;
  const modeMismatch = Boolean(secretMode && pubMode && secretMode !== pubMode);
  const clerkMode: 'live' | 'test' | 'mismatch' | 'none' = modeMismatch
    ? 'mismatch'
    : secretMode || pubMode || 'none';
  return {
    appId: EVOLYS_CLERK_APP_ID,
    secretKey,
    publishableKey: validPublishable ? publishableKey : '',
    configured: validSecret,
    frontendConfigured: validPublishable,
    fullyConfigured: validSecret && validPublishable && !modeMismatch,
    modeMismatch,
    clerkMode,
  };
}

function findUserByClerkId(store: StoreShape, clerkUserId: string): ServerUserRecord | undefined {
  const cleanClerkId = String(clerkUserId || '').trim();
  if (!cleanClerkId) return undefined;
  const directPrefixed = store.users[`clerk_${cleanClerkId}`];
  if (directPrefixed) return directPrefixed;
  for (const user of Object.values(store.users)) {
    if (user && user.clerkUserId === cleanClerkId) {
      return user;
    }
  }
  return undefined;
}

async function hydrateMissingUserFromCloudByClerkOrEmail(
  store: StoreShape,
  clerkUserId: string,
  verifiedEmails: string[],
  verifiedPhone?: string
): Promise<ServerUserRecord | undefined> {
  const fromStore =
    findUserByClerkId(store, clerkUserId) ||
    verifiedEmails.map((em) => findUserByIdentifier(store, em)).find(Boolean) ||
    (verifiedPhone ? findUserByIdentifier(store, verifiedPhone) : undefined);
  if (fromStore) return fromStore;

  const mongo = getMongoConfig();
  if (mongo.configured) {
    try {
      const db = await getMongoDb();
      if (db) {
        const orFilters: Array<Record<string, unknown>> = [{ clerk_user_id: clerkUserId }];
        for (const em of verifiedEmails) {
          orFilters.push({ email: em });
          orFilters.push({ identifier_key: em });
        }
        if (verifiedPhone) {
          const normPhone = normalizeIdentifierVariants(verifiedPhone);
          if (normPhone.canonicalKey) {
            orFilters.push({ identifier_key: normPhone.canonicalKey });
            orFilters.push({ phone: normPhone.canonicalKey });
          }
          if (normPhone.localDigits) {
            orFilters.push({ last_digits: normPhone.localDigits });
          }
        }
        const docs = await db
          .collection<{ payload_encrypted?: string }>('evolys_users')
          .find({ $or: orFilters })
          .limit(10)
          .toArray();
        let merged = false;
        for (const doc of docs) {
          if (doc.payload_encrypted) {
            const rec = decryptCloudRecord<ServerUserRecord>(doc.payload_encrypted);
            if (rec && mergeSingleUserIntoStore(store, rec)) {
              merged = true;
            }
          }
        }
        if (merged) {
          writeStore(store);
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return (
    findUserByClerkId(store, clerkUserId) ||
    verifiedEmails.map((em) => findUserByIdentifier(store, em)).find(Boolean) ||
    (verifiedPhone ? findUserByIdentifier(store, verifiedPhone) : undefined)
  );
}

function generateAppleClientSecret(cfg: ReturnType<typeof getAppleOAuthConfig>): string {
  if (cfg.clientSecret && !cfg.clientSecret.startsWith('MY_')) {
    return cfg.clientSecret;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: cfg.keyId })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: cfg.teamId,
      iat: nowSec,
      exp: nowSec + 300,
      aud: 'https://appleid.apple.com',
      sub: cfg.clientId,
    })
  ).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const sig = crypto.sign('sha256', Buffer.from(signingInput), {
    key: cfg.privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return `${signingInput}.${sig.toString('base64url')}`;
}

let cachedAppleJwks: { keys: Array<Record<string, unknown>>; expiresAt: number } | null = null;
async function fetchApplePublicJwks(): Promise<Array<Record<string, unknown>>> {
  if (cachedAppleJwks && Date.now() < cachedAppleJwks.expiresAt) {
    return cachedAppleJwks.keys;
  }
  const resp = await fetch('https://appleid.apple.com/auth/keys');
  if (!resp.ok) {
    throw new Error('Impossible de récupérer les clés publiques Apple.');
  }
  const json = (await resp.json().catch(() => ({}))) as { keys?: Array<Record<string, unknown>> };
  const keys = Array.isArray(json.keys) ? json.keys : [];
  cachedAppleJwks = { keys, expiresAt: Date.now() + 3600 * 1000 };
  return keys;
}

async function verifyAppleIdToken(
  idToken: string,
  expectedAud: string,
  expectedNonce: string
): Promise<{ sub: string; email: string; emailVerified: boolean } | null> {
  const parts = String(idToken || '').trim().split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    nonce?: string;
    email?: string;
    email_verified?: string | boolean;
  };
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (header.alg !== 'RS256' || !header.kid) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    !payload.sub ||
    payload.iss !== 'https://appleid.apple.com' ||
    payload.aud !== expectedAud ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec
  ) {
    return null;
  }
  if (expectedNonce && payload.nonce !== expectedNonce) {
    return null;
  }

  const keys = await fetchApplePublicJwks();
  const jwk = keys.find((k) => String(k.kid || '') === header.kid);
  if (!jwk) return null;
  const pubKey = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: 'jwk' });
  const verified = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`),
    pubKey,
    Buffer.from(sigB64, 'base64url')
  );
  if (!verified) return null;

  return {
    sub: String(payload.sub),
    email: String(payload.email || '').trim().toLowerCase(),
    emailVerified: payload.email_verified === true || payload.email_verified === 'true',
  };
}

const consumedOAuthTickets = new Map<string, number>();

function signSocialOAuthState(payloadObj: {
  provider: 'google' | 'apple';
  origin: string;
  redirectUri: string;
  nonce: string;
  locality: string;
  mode?: 'popup' | 'redirect';
  accountType?: 'personal' | 'company';
  companyName?: string;
}): string {
  const exp = Date.now() + 10 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ ...payloadObj, exp })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`social-oauth:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySocialOAuthState(stateToken: string): {
  provider: 'google' | 'apple';
  origin: string;
  redirectUri: string;
  nonce: string;
  locality: string;
  mode: 'popup' | 'redirect';
  accountType: 'personal' | 'company';
  companyName?: string;
} | null {
  const parts = String(stateToken || '').trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const sigBuf = Buffer.from(sig);
  const valid = ACCEPTED_SESSION_SECRETS.some((secret) => {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`social-oauth:${payload}`)
      .digest('base64url');
    const expBuf = Buffer.from(expected);
    return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
  });
  if (!valid) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      provider?: 'google' | 'apple';
      origin?: string;
      redirectUri?: string;
      nonce?: string;
      locality?: string;
      mode?: 'popup' | 'redirect';
      accountType?: string;
      companyName?: string;
      exp?: number;
    };
    if (
      (parsed.provider !== 'google' && parsed.provider !== 'apple') ||
      !parsed.origin ||
      !parsed.redirectUri ||
      !parsed.exp ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    const accountType = normalizeAccountType(parsed.accountType);
    return {
      provider: parsed.provider,
      origin: parsed.origin,
      redirectUri: parsed.redirectUri,
      nonce: String(parsed.nonce || ''),
      locality: String(parsed.locality || "Côte d'Ivoire").slice(0, 120),
      mode: parsed.mode === 'redirect' ? 'redirect' : 'popup',
      accountType,
      companyName:
        accountType === 'company' && parsed.companyName
          ? normalizeCompanyName(parsed.companyName) || undefined
          : undefined,
    };
  } catch {
    return null;
  }
}

function signOAuthExchangeTicket(uid: string, provider: 'google' | 'apple'): string {
  const exp = Date.now() + 3 * 60 * 1000;
  const jti = crypto.randomBytes(12).toString('hex');
  const payload = Buffer.from(JSON.stringify({ uid, provider, jti, exp })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`oauth-ticket:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function consumeOAuthExchangeTicket(ticket: string): {
  uid: string;
  provider: 'google' | 'apple';
} | null {
  const parts = String(ticket || '').trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const sigBuf = Buffer.from(sig);
  const valid = ACCEPTED_SESSION_SECRETS.some((secret) => {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`oauth-ticket:${payload}`)
      .digest('base64url');
    const expBuf = Buffer.from(expected);
    return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
  });
  if (!valid) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      provider?: 'google' | 'apple';
      jti?: string;
      exp?: number;
    };
    if (
      !parsed.uid ||
      !parsed.jti ||
      !parsed.exp ||
      Date.now() > parsed.exp ||
      (parsed.provider !== 'google' && parsed.provider !== 'apple')
    ) {
      return null;
    }
    const now = Date.now();
    for (const [k, expTs] of consumedOAuthTickets.entries()) {
      if (expTs <= now) consumedOAuthTickets.delete(k);
    }
    if (consumedOAuthTickets.has(parsed.jti)) {
      return null;
    }
    consumedOAuthTickets.set(parsed.jti, parsed.exp);
    return { uid: String(parsed.uid), provider: parsed.provider };
  } catch {
    return null;
  }
}

function signSharePayload(shareData: Record<string, unknown>, ttlDays = 7): {
  token: string;
  expiresAt: string;
} {
  const clampedDays = Math.max(1, Math.min(30, Math.round(ttlDays)));
  const expMs = Date.now() + clampedDays * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(expMs).toISOString();
  const envelope = {
    v: 1,
    exp: expMs,
    expiresAt,
    data: shareData,
  };
  const compressed = zlib.deflateRawSync(Buffer.from(JSON.stringify(envelope), 'utf8')).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`share:${compressed}`)
    .digest('base64url');
  return {
    token: `v1.${compressed}.${sig}`,
    expiresAt,
  };
}

function verifyShareToken(token: string): {
  valid: boolean;
  expired?: boolean;
  expiresAt?: string;
  data?: Record<string, unknown>;
} {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    return { valid: false };
  }
  const [, compressed, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`share:${compressed}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false };
  }
  try {
    const raw = zlib.inflateRawSync(Buffer.from(compressed, 'base64url')).toString('utf8');
    const parsed = JSON.parse(raw) as {
      exp?: number;
      expiresAt?: string;
      data?: Record<string, unknown>;
    };
    if (!parsed.exp || Date.now() > parsed.exp) {
      return { valid: false, expired: true, expiresAt: parsed.expiresAt };
    }
    return {
      valid: true,
      expiresAt: parsed.expiresAt,
      data: parsed.data || {},
    };
  } catch {
    return { valid: false };
  }
}

function isAllowedClientOrigin(origin: string, reqHost?: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'http:') {
      return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    }
    if (parsed.protocol === 'https:') {
      const normalizedReqHost = String(reqHost || '').split(',')[0].trim().toLowerCase();
      if (normalizedReqHost && parsed.host.toLowerCase() === normalizedReqHost) {
        return true;
      }
      const allowedHosts = new Set<string>(['localhost', '127.0.0.1']);
      for (const candidate of [
        process.env.APP_URL,
        process.env.VITE_API_BASE_URL,
        lastKnownAppOrigin,
      ]) {
        const raw = String(candidate || '').trim();
        if (!raw || raw.startsWith('MY_')) continue;
        try {
          allowedHosts.add(new URL(raw).hostname.toLowerCase());
        } catch {
          // Ignore malformed candidate URL
        }
      }
      for (const hostVar of [
        process.env.VERCEL_URL,
        process.env.VERCEL_BRANCH_URL,
        process.env.VERCEL_PROJECT_PRODUCTION_URL,
      ]) {
        const h = String(hostVar || '').trim().toLowerCase();
        if (h) allowedHosts.add(h.replace(/^https?:\/\//, '').split('/')[0]);
      }
      const extraOrigins = String(process.env.ALLOWED_CORS_ORIGINS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const item of extraOrigins) {
        try {
          allowedHosts.add(new URL(item).hostname.toLowerCase());
        } catch {
          allowedHosts.add(item.toLowerCase());
        }
      }
      return allowedHosts.has(parsed.hostname.toLowerCase());
    }
    return false;
  } catch {
    return false;
  }
}

function resolveAppOrigin(req: Request, explicitOrigin?: string): string {
  const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (explicitOrigin && isAllowedClientOrigin(explicitOrigin, reqHost)) {
    return new URL(explicitOrigin).origin;
  }
  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl && envUrl.startsWith('http') && !envUrl.includes('MY_APP_URL')) {
    try {
      return new URL(envUrl).origin;
    } catch {
      // ignore invalid APP_URL
    }
  }
  const reqProto = String(req.headers['x-forwarded-proto'] || 'https')
    .split(',')[0]
    .trim();
  if (reqHost) {
    const proto = reqHost.startsWith('localhost') || reqHost.startsWith('127.0.0.1') ? 'http' : reqProto;
    return `${proto}://${reqHost}`;
  }
  return `http://localhost:${process.env.PORT || 3000}`;
}

function signLinkedInState(payloadObj: {
  origin: string;
  redirectUri: string;
  nonce: string;
  mode?: 'popup' | 'redirect';
}): string {
  const exp = Date.now() + 10 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ ...payloadObj, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyLinkedInState(stateToken: string): {
  origin: string;
  redirectUri: string;
  nonce: string;
  mode?: 'popup' | 'redirect';
} | null {
  const parts = stateToken.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      origin?: string;
      redirectUri?: string;
      nonce?: string;
      mode?: 'popup' | 'redirect';
      exp?: number;
    };
    if (!parsed.origin || !parsed.redirectUri || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return {
      origin: parsed.origin,
      redirectUri: parsed.redirectUri,
      nonce: String(parsed.nonce || ''),
      mode: parsed.mode === 'redirect' ? 'redirect' : 'popup',
    };
  } catch {
    return null;
  }
}

function signLinkedInProfileToken(profile: Record<string, unknown>): string {
  const exp = Date.now() + 5 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ profile, exp })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`li-prof:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyLinkedInProfileToken(token: string): Record<string, unknown> | null {
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`li-prof:${payload}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      profile?: Record<string, unknown>;
      exp?: number;
    };
    if (!parsed.profile || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed.profile;
  } catch {
    return null;
  }
}

function renderOAuthPopupHtml(
  messagePayload: Record<string, unknown>,
  targetOrigin: string,
  title: string,
  subtitle: string,
  fallbackRedirectUrl?: string
): string {
  const safeJson = JSON.stringify(messagePayload).replace(/</g, '\\u003c');
  const validatedOrigin = isAllowedClientOrigin(targetOrigin) ? new URL(targetOrigin).origin : 'null';
  const safeOrigin = JSON.stringify(validatedOrigin).replace(/</g, '\\u003c');
  const validatedFallback =
    fallbackRedirectUrl && isAllowedClientOrigin(fallbackRedirectUrl) ? fallbackRedirectUrl : '';
  const safeFallbackUrl = JSON.stringify(validatedFallback).replace(/</g, '\\u003c');
  const safeTitle = escapeHtml(title);
  const safeSubtitle = escapeHtml(subtitle);
  return `<!DOCTYPE html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${safeTitle}</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background: #0B111E; color: #F2F5F9; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      .card { max-width: 380px; background: #131B2C; border: 1px solid rgba(255,255,255,0.12); border-radius: 16px; padding: 24px; }
      h1 { font-size: 16px; margin: 0 0 8px; }
      p { font-size: 13px; color: #A6B4C8; margin: 0 0 16px; line-height: 1.5; }
      button { background: #007AFF; color: #fff; border: 0; border-radius: 10px; padding: 10px 16px; font-weight: 600; cursor: pointer; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${safeTitle}</h1>
      <p>${safeSubtitle}</p>
      <button type="button" onclick="window.close()">Fermer cette fenêtre</button>
    </div>
    <script>
      (function() {
        var payload = ${safeJson};
        var targetOrigin = ${safeOrigin};
        var fallbackUrl = ${safeFallbackUrl};
        var sentToOpener = false;
        try {
          if (window.opener && !window.opener.closed && targetOrigin && targetOrigin !== 'null') {
            window.opener.postMessage(payload, targetOrigin);
            sentToOpener = true;
          }
        } catch (e) {}
        if (sentToOpener) {
          setTimeout(function() { window.close(); }, 350);
        } else if (fallbackUrl) {
          window.location.replace(fallbackUrl);
        }
      })();
    </script>
  </body>
</html>`;
}

const PLACEHOLDER_CV_NAMES = new Set([
  '',
  'candidat',
  'candidat evolys',
  'non precise',
  'cv',
  'resume',
  'inconnu',
  'membre evolys',
]);

function normalizePersonTokens(name: string): string[] {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function tokensOverlap(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  return a.some((ta) =>
    b.some(
      (tb) =>
        ta === tb ||
        (ta.length >= 4 && tb.length >= 4 && (ta.includes(tb) || tb.includes(ta)))
    )
  );
}

async function evaluateCvCommercialAbuse(params: {
  req: AuthenticatedRequest;
  action: 'analyze' | 'recreate' | 'tailor' | 'cover_letter';
  structuredCv?: Partial<StructuredCvData> | null;
  cvText?: string;
  targetRole?: string;
  language?: 'fr' | 'en';
}): Promise<{ allowed: true } | { allowed: false; status: number; payload: Record<string, unknown> }> {
  const uid = resolveOptionalAuthUid(params.req);
  if (!uid) return { allowed: true };

  const store = readStore();
  const user = store.users[uid];
  if (!user) return { allowed: true };

  if (user.accountStatus === 'suspended' || user.accountStatus === 'deleted') {
    return {
      allowed: false,
      status: 403,
      payload: {
        error: 'Votre compte est suspendu par l’administration EVOLYS.',
        code: 'ACCOUNT_BANNED',
      },
    };
  }

  if (EVOLYS_FREE_MODE || isBusinessPlanUser(user)) {
    return { allowed: true };
  }

  const parsedFallback =
    params.cvText && (!params.structuredCv || !params.structuredCv.fullName)
      ? parseCvLocally(params.cvText, params.targetRole || '')
      : undefined;

  const cvFullName = String(
    params.structuredCv?.fullName || parsedFallback?.fullName || ''
  ).trim();
  const cvEmailNorm = String(
    params.structuredCv?.email || parsedFallback?.email || ''
  )
    .trim()
    .toLowerCase();
  const cvPhoneNorm = String(
    params.structuredCv?.phone || parsedFallback?.phone || ''
  ).replace(/\D/g, '');

  const cvTokens = normalizePersonTokens(cvFullName);
  const cvNameNorm = cvTokens.join(' ');
  const isPlaceholder = PLACEHOLDER_CV_NAMES.has(cvNameNorm);

  const ownerFullName = `${user.firstName} ${user.lastName}`.trim();
  const ownerTokens = normalizePersonTokens(ownerFullName);
  const ownerEmailNorm = (user.email || '').trim().toLowerCase();
  const ownerPhoneNorm = (user.phone || '').replace(/\D/g, '');

  const emailMatchesOwner = Boolean(cvEmailNorm && ownerEmailNorm && cvEmailNorm === ownerEmailNorm);
  const emailDifferent = Boolean(
    cvEmailNorm &&
      cvEmailNorm.includes('@') &&
      ownerEmailNorm &&
      ownerEmailNorm.includes('@') &&
      cvEmailNorm !== ownerEmailNorm
  );
  const phoneMatchesOwner = Boolean(
    cvPhoneNorm.length >= 8 &&
      ownerPhoneNorm.length >= 8 &&
      cvPhoneNorm.slice(-8) === ownerPhoneNorm.slice(-8)
  );
  const phoneDifferent = Boolean(
    cvPhoneNorm.length >= 8 &&
      ownerPhoneNorm.length >= 8 &&
      cvPhoneNorm.slice(-8) !== ownerPhoneNorm.slice(-8)
  );
  const nameOverlapsOwner = !isPlaceholder && tokensOverlap(cvTokens, ownerTokens);

  const tracked = Array.isArray(user.trackedCvIdentities) ? [...user.trackedCvIdentities] : [];
  const nowIso = new Date().toISOString();

  if (!isPlaceholder || cvEmailNorm || cvPhoneNorm.length >= 8) {
    const matchIdx = tracked.findIndex((t) => {
      if (cvEmailNorm && t.emailNorm && cvEmailNorm === t.emailNorm) return true;
      if (
        cvPhoneNorm.length >= 8 &&
        t.phoneNorm.length >= 8 &&
        cvPhoneNorm.slice(-8) === t.phoneNorm.slice(-8)
      ) {
        return true;
      }
      if (!isPlaceholder && t.nameNorm) {
        return tokensOverlap(cvTokens, t.nameNorm.split(' '));
      }
      return false;
    });

    if (matchIdx >= 0) {
      tracked[matchIdx] = {
        ...tracked[matchIdx],
        lastSeenAt: nowIso,
      };
    } else {
      tracked.push({
        signature: `${cvNameNorm}|${cvEmailNorm}|${cvPhoneNorm.slice(-8)}`,
        nameNorm: cvNameNorm,
        displayName: cvFullName || cvEmailNorm || cvPhoneNorm || 'Profil inconnu',
        emailNorm: cvEmailNorm,
        phoneNorm: cvPhoneNorm,
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
      });
    }
    user.trackedCvIdentities = tracked.slice(-15);
    store.users[uid] = user;
  }

  const nonOwnerIdentitiesCount = tracked.filter((t) => {
    const tTokens = t.nameNorm ? t.nameNorm.split(' ') : [];
    const nameMatch = tTokens.length > 0 && tokensOverlap(tTokens, ownerTokens);
    const mailMatch = Boolean(t.emailNorm && ownerEmailNorm && t.emailNorm === ownerEmailNorm);
    const phoneMatch = Boolean(
      t.phoneNorm.length >= 8 &&
        ownerPhoneNorm.length >= 8 &&
        t.phoneNorm.slice(-8) === ownerPhoneNorm.slice(-8)
    );
    return !nameMatch && !mailMatch && !phoneMatch;
  }).length;

  const isCurrentThirdParty =
    (!emailMatchesOwner && !phoneMatchesOwner && !isPlaceholder && !nameOverlapsOwner) ||
    (emailDifferent && !nameOverlapsOwner) ||
    (phoneDifferent && !nameOverlapsOwner) ||
    (emailDifferent && phoneDifferent);

  const isMultiProfilePattern = tracked.length >= 2 && (nonOwnerIdentitiesCount >= 2 || tracked.length >= 3);

  const shouldEnforce =
    params.action === 'analyze'
      ? isMultiProfilePattern || (isCurrentThirdParty && tracked.length >= 2)
      : isCurrentThirdParty || isMultiProfilePattern;

  if (!shouldEnforce) {
    writeStore(store);
    return { allowed: true };
  }

  // Hybrid AI Forensic Check to build audit evidence & resist spoofing
  let aiVerdict = isCurrentThirdParty
    ? `Détection identité tierce : le CV traité (« ${cvFullName || cvEmailNorm || 'Profil distinct'} ») ne correspond pas au titulaire du compte (« ${ownerFullName} »).`
    : `Activité multi-CV suspectée : ${tracked.length} identités distinctes traitées sur un compte Personnel.`;
  let aiLikelihood = isCurrentThirdParty ? 92 : 80;

  try {
    const forensicPrompt = `Compte EVOLYS Personnel ($0.99 / Essai):
- Titulaire du compte: ${ownerFullName} | Email: ${user.email || 'aucun'} | Tél: ${user.phone || 'aucun'}
- Profils CV déjà traités sur ce compte (${tracked.length}): ${tracked.map((t) => `${t.displayName} (${t.emailNorm || 'sans email'})`).join(' ; ')}
- CV en cours d'action (${params.action}): Nom="${cvFullName || 'non précisé'}", Email="${cvEmailNorm || 'aucun'}", Tél="${cvPhoneNorm || 'aucun'}", Poste="${params.structuredCv?.headline || ''}"
- Extrait: ${(params.cvText || '').slice(0, 700)}`;

    const aiResp = await runResilientJsonAi({
      systemPrompt: `Tu es le système antifraude IA d'EVOLYS. Détermine si l'utilisateur du forfait Personnel (0,99 $) ou Essai gratuit tente de modifier/recréer/analyser le CV d'une AUTRE personne (prestation commerciale / agence non autorisée sans forfait Business 2,99 $).
Retourne UNIQUEMENT un JSON : { "isAbuse": boolean, "confidence": integer (0-100), "verdict": string }`,
      userPrompt: forensicPrompt,
    });
    if (aiResp?.data) {
      if (typeof aiResp.data.verdict === 'string' && aiResp.data.verdict.trim()) {
        aiVerdict = aiResp.data.verdict.trim().slice(0, 320);
      }
      if (typeof aiResp.data.confidence === 'number') {
        aiLikelihood = Math.max(0, Math.min(100, Math.round(aiResp.data.confidence)));
      }
      // Only let AI clear it if the AI is confident it's the SAME owner (e.g. typo/maiden name) AND not multi-identity
      if (aiResp.data.isAbuse === false && aiLikelihood < 40 && tracked.length <= 1) {
        writeStore(store);
        return { allowed: true };
      }
    }
  } catch {
    // Deterministic rules remain authoritative if AI times out
  }

  const nextWarnings = (user.warningCount || 0) + 1;
  const nextRisk = Math.min(
    100,
    Math.max(aiLikelihood, (user.abuseRiskScore || 0) + (params.action === 'analyze' ? 25 : 35))
  );
  const severity: 'medium' | 'high' | 'critical' =
    nextWarnings >= 3 || nextRisk >= 90
      ? 'critical'
      : nextWarnings >= 2 || params.action !== 'analyze'
        ? 'high'
        : 'medium';

  const incident: AbuseIncidentServer = {
    id: `ab_${crypto.randomBytes(8).toString('hex')}`,
    uid: user.uid,
    userEmail: user.email || user.phone || user.identifierKey,
    userName: ownerFullName,
    plan: user.plan,
    action: params.action,
    accountOwnerName: ownerFullName,
    detectedCvName: cvFullName || cvEmailNorm || 'Profil tiers',
    detectedCvEmail: cvEmailNorm || undefined,
    detectedCvPhone: cvPhoneNorm || undefined,
    distinctIdentitiesSeen: tracked.map((t) => t.displayName),
    aiVerdict,
    severity,
    riskScore: nextRisk,
    reason: `Tentative (${params.action}) sur le CV de « ${cvFullName || cvEmailNorm || 'un tiers'} » avec un forfait ${user.plan === 'trial' ? 'Essai gratuit' : 'Personnel 0,99 $'}.`,
    blocked: true,
    resolved: false,
    createdAt: nowIso,
  };

  store.abuseIncidents = [incident, ...store.abuseIncidents].slice(0, 200);
  user.warningCount = nextWarnings;
  user.abuseRiskScore = nextRisk;
  user.accountStatus = 'warned';
  user.lastWarningMessage =
    params.language === 'en'
      ? `Blocked attempt on a third-party CV (${incident.detectedCvName}). Personal plans ($0.99/mo) are strictly for your own CV. Upgrade to Business ($2.99/mo) for client CVs.`
      : `Activité bloquée sur le CV d'un tiers (${incident.detectedCvName}). Le forfait à 0,99 $/mois est strictement réservé à votre CV personnel. Passez au compte Business (2,99 $/mois) pour gérer des clients.`;
  store.users[uid] = user;

  pushNotificationInStore(store, uid, {
    title: 'Avertissement EVOLYS · Usage tiers détecté',
    body: user.lastWarningMessage,
    category: 'warning',
    actionView: 'business',
  });

  notifyAllAdmins(store, {
    title: `Alerte Anti-Abus IA : ${ownerFullName}`,
    body: `${aiVerdict} (Risque ${nextRisk}% · Avertissement #${nextWarnings}). Consultez Modération pour avertir ou supprimer ce compte.`,
    category: 'warning',
    actionView: 'admin',
    meta: { company: incident.detectedCvName, jobTitle: params.action },
  });

  writeStore(store);

  realtimeBus.emit('event', { targetRole: 'admin', type: 'admin_abuse_alert', data: incident });
  realtimeBus.emit('event', { targetRole: 'admin', type: 'admin_relay_update', data: incident });

  const clientMessage =
    params.language === 'en'
      ? `Action blocked: This CV belongs to "${incident.detectedCvName}", which differs from your personal account (${ownerFullName}). Modifying or creating CVs for other people requires the EVOLYS Business Plan ($2.99/mo). Repeated violations may result in permanent account termination.`
      : `Action bloquée par la sécurité IA EVOLYS : ce CV appartient à « ${incident.detectedCvName} » et diffère de votre compte personnel (${ownerFullName}). Modifier ou recréer les CV d’autres personnes avec l’abonnement à 0,99 $/mois est interdit. Passez au compte Business (2,99 $/mois) ou votre compte risque la suppression définitive.`;

  return {
    allowed: false,
    status: 403,
    payload: {
      error: clientMessage,
      code: 'BUSINESS_PLAN_REQUIRED',
      abuseDetected: true,
      upgradePlan: 'business',
      incident,
    },
  };
}

function isAllowedCorsOrigin(origin: string, reqHost?: string): boolean {
  const clean = origin.trim();
  if (!clean) return false;
  if (clean === 'capacitor://localhost' || clean === 'ionic://localhost') {
    return true;
  }
  return isAllowedClientOrigin(clean, reqHost);
}

let lastKnownAppOrigin = (process.env.APP_URL || '').trim();

const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeUntrustedInput(value: unknown, depth = 0): unknown {
  if (depth > 20 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.includes('\0') ? value.replace(/\0/g, '') : value;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      value[i] = sanitizeUntrustedInput(value[i], depth + 1);
    }
    return value;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      if (UNSAFE_OBJECT_KEYS.has(key) || key.startsWith('$') || key.includes('\0')) {
        delete obj[key];
        continue;
      }
      obj[key] = sanitizeUntrustedInput(obj[key], depth + 1);
    }
    return obj;
  }
  return value;
}

const rateLimitBuckets = new Map<string, number[]>();

function getClientIpKey(req: Request): string {
  const forwarded = String(req.headers['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  return (forwarded || req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 80);
}

function createSlidingWindowLimiter(opts: {
  keyPrefix: string;
  windowMs: number;
  maxRequests: number;
  message: string;
  skip?: (req: Request) => boolean;
}) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'OPTIONS' || opts.skip?.(req)) {
      next();
      return;
    }
    const now = Date.now();
    const cutoff = now - opts.windowMs;
    const key = `${opts.keyPrefix}:${getClientIpKey(req)}`;

    if (rateLimitBuckets.size > 10000) {
      for (const [k, stamps] of rateLimitBuckets.entries()) {
        const recent = stamps.filter((t) => t > cutoff);
        if (recent.length === 0) {
          rateLimitBuckets.delete(k);
        } else {
          rateLimitBuckets.set(k, recent);
        }
        if (rateLimitBuckets.size <= 8000) break;
      }
    }

    const existing = (rateLimitBuckets.get(key) || []).filter((t) => t > cutoff);
    if (existing.length >= opts.maxRequests) {
      const oldest = existing[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + opts.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: opts.message,
        code: 'RATE_LIMIT_EXCEEDED',
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }
    existing.push(now);
    rateLimitBuckets.set(key, existing);
    next();
  };
}

const emailOtpChallenges = new Map<string, { attempts: number; used: boolean; exp: number }>();

export function createApiApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=(), usb=()');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (isHttpsRequest(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim();

    if (reqOrigin && isAllowedCorsOrigin(reqOrigin, reqHost)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With'
      );
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(
    express.json({
      limit: '25mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.body && typeof req.body === 'object') {
      sanitizeUntrustedInput(req.body);
    }
    if (req.query && typeof req.query === 'object') {
      sanitizeUntrustedInput(req.query);
    }
    next();
  });

  app.use(
    '/api',
    createSlidingWindowLimiter({
      keyPrefix: 'global',
      windowMs: 60 * 1000,
      maxRequests: 240,
      message: 'Trop de requêtes envoyées en peu de temps. Veuillez patienter quelques secondes.',
      skip: (req) =>
        req.path === '/health' ||
        req.path === '/platform/health' ||
        req.path === '/events/stream' ||
        req.path === '/billing/paystack-webhook' ||
        req.path === '/billing/paystack-org-webhook' ||
        req.path === '/paystack/webhook',
    })
  );

  const authFlowLimiter = createSlidingWindowLimiter({
    keyPrefix: 'auth_flow',
    windowMs: 15 * 60 * 1000,
    maxRequests: 25,
    message: 'Trop de tentatives de connexion détectées. Veuillez patienter quelques minutes avant de réessayer.',
  });
  for (const authPath of [
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/vault-restore',
    '/api/auth/clerk-bridge',
    '/api/auth/firebase-bridge',
    '/api/auth/supabase-bridge',
    '/api/auth/cloud-restore',
    '/api/auth/oauth-exchange',
  ]) {
    app.use(authPath, authFlowLimiter);
  }

  const strictOtpLimiter = createSlidingWindowLimiter({
    keyPrefix: 'auth_otp',
    windowMs: 15 * 60 * 1000,
    maxRequests: 10,
    message: 'Trop de demandes de code ou de réinitialisation. Patientez quelques minutes.',
  });
  for (const otpPath of [
    '/api/auth/forgot-password',
    '/api/auth/reset-password',
    '/api/auth/verify-otp',
    '/api/auth/resend-otp',
    '/api/auth/email-otp/send',
    '/api/auth/email-otp/verify',
    '/api/auth/2fa',
  ]) {
    app.use(otpPath, strictOtpLimiter);
  }

  const aiHeavyLimiter = createSlidingWindowLimiter({
    keyPrefix: 'ai_heavy',
    windowMs: 5 * 60 * 1000,
    maxRequests: 45,
    message: 'Limite d’appels IA atteinte temporairement. Patientez un instant avant de relancer.',
  });
  for (const aiPath of [
    '/api/cv',
    '/api/jobs/search',
    '/api/jobs/parse-url',
    '/api/linkedin/import-url',
    '/api/scholarships',
    '/api/freelance',
    '/api/academy/language-tts',
    '/api/academy/language-transcribe',
  ]) {
    app.use(aiPath, aiHeavyLimiter);
  }

  const publicPortalLimiter = createSlidingWindowLimiter({
    keyPrefix: 'public_portal',
    windowMs: 5 * 60 * 1000,
    maxRequests: 30,
    message: 'Trop de requêtes sur ce portail public. Veuillez patienter quelques minutes.',
  });
  app.use('/api/recruiter/feedback', publicPortalLimiter);
  app.use('/api/share/ats', publicPortalLimiter);

  app.use((req: Request, _res: Response, next: NextFunction) => {
    const resolved = resolveAppOrigin(req);
    if (resolved && (!lastKnownAppOrigin || lastKnownAppOrigin.includes('localhost'))) {
      lastKnownAppOrigin = resolved;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'evolys-cv-studio',
      freeMode: EVOLYS_FREE_MODE,
      trialDays: TRIAL_DAYS,
      runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-server',
    });
  });

  app.get('/api/public/stats', async (_req: Request, res: Response) => {
    await ensureStoreHydrated();
    const store = readStore();
    res.json({
      registeredUsersCount: getRegisteredUsersCount(store),
      activeApplicationsCount: Object.keys(store.relayApplications || {}).length,
      updatedAt: new Date().toISOString(),
    });
  });

  // --- AUTH & OTP ENDPOINTS ---
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    try {
      await ensureStoreHydrated(true);
      const {
        firstName = '',
        lastName = '',
        identifier = '',
        password = '',
        locality = "Côte d'Ivoire",
        accountType: rawAccountType = 'personal',
        companyName: rawCompanyName = '',
      } = req.body || {};

      const cleanFirst = String(firstName).trim();
      const cleanLast = String(lastName).trim();
      const cleanId = String(identifier).trim();
      const cleanPassword = String(password);
      const accountType = normalizeAccountType(rawAccountType);
      const companyName = accountType === 'company' ? normalizeCompanyName(rawCompanyName) : '';

      if (!cleanFirst || !cleanLast || !cleanId || cleanPassword.length < 6) {
        res.status(400).json({
          error:
            'Veuillez renseigner prénom, nom, e-mail ou téléphone et un mot de passe (6 caractères min.).',
        });
        return;
      }

      if (accountType === 'company' && companyName.length < 2) {
        res.status(400).json({
          error: 'Veuillez indiquer le nom de votre entreprise (2 caractères min.).',
        });
        return;
      }

      const norm = normalizeIdentifierVariants(cleanId);
      const isEmail = norm.isEmail;
      const identifierKey = norm.canonicalKey || cleanId.toLowerCase();
      const store = readStore();

      const ban = isIdentifierBanned(store, identifierKey, cleanId);
      if (ban) {
        res.status(403).json({
          error: `Inscription refusée : cet identifiant a été banni définitivement (${ban.reason}).`,
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      const existingUser = findUserByIdentifier(store, cleanId);
      if (existingUser) {
        if (existingUser.accountStatus === 'deleted' || existingUser.accountStatus === 'suspended') {
          res.status(403).json({
            error: 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.',
            code: 'ACCOUNT_BANNED',
          });
          return;
        }
        res.status(409).json({
          error:
            existingUser.passwordHash
              ? 'Un compte existe déjà avec cet identifiant. Cliquez sur « Se connecter ».'
              : 'Un compte existe déjà avec cet identifiant (connexion sociale ou restaurée). Utilisez « Se connecter » ou « Mot de passe oublié ».',
        });
        return;
      }

      const uid = `usr_${crypto.randomBytes(10).toString('hex')}`;
      const salt = crypto.randomBytes(16).toString('hex');
      const passwordHash = hashPassword(cleanPassword, salt);
      const now = new Date();
      const nowIso = now.toISOString();

      const driver = getCloudPersistenceDriverStatus();
      const persistentStorageReady = driver !== 'disk_only';
      if (!persistentStorageReady && isProductionRuntime()) {
        res.status(503).json({
          error:
            'La base de données permanente n’est pas encore connectée sur ce serveur. Ajoutez votre adresse MongoDB (MONGODB_URI) dans les paramètres d’hébergement pour enregistrer les comptes définitivement.',
          code: 'DATABASE_NOT_CONFIGURED',
        });
        return;
      }

      const newUser: ServerUserRecord = {
        uid,
        firstName: cleanFirst.slice(0, 100),
        lastName: cleanLast.slice(0, 100),
        email: isEmail ? cleanId.toLowerCase().slice(0, 200) : '',
        phone: isEmail ? '' : cleanId.slice(0, 40),
        identifierKey,
        passwordHash,
        salt,
        verified: true,
        locality: String(locality || "Côte d'Ivoire").slice(0, 120),
        accountType,
        companyName: companyName || undefined,
        plan: EVOLYS_FREE_MODE ? 'free' : 'trial',
        subscriptionStatus: EVOLYS_FREE_MODE ? 'active' : 'trialing',
        freeAccessSince: EVOLYS_FREE_MODE ? nowIso : undefined,
        trialStartedAt: nowIso,
        trialEndsAt: nowIso,
        authSource: 'password',
        lastSeenAt: nowIso,
        createdAt: nowIso,
      };
      store.users[uid] = newUser;
      if (!store.workspaces[uid]) {
        store.workspaces[uid] = { cvs: [], applications: [] };
      }
      emitWelcomeNotificationOnce(store, newUser);
      recordUserActivity(
        store,
        uid,
        'register',
        accountType === 'company' ? 'Nouveau compte entreprise créé' : 'Nouveau compte personnel créé',
        `${companyName ? `${companyName} · ` : ''}${newUser.email || newUser.phone || uid} (${newUser.locality})`,
        'import'
      );
      writeStore(store);

      const directMongoWrite = getMongoConfig().configured
        ? await persistSingleUserToMongoDirect(newUser)
        : { ok: false as const };
      await flushStoreToCloud(store, [uid]);

      if (getMongoConfig().configured && !directMongoWrite.ok && lastCloudSyncError) {
        console.error('[EVOLYS Auth] Échec sauvegarde compte MongoDB:', directMongoWrite.error || lastCloudSyncError);
        if (isProductionRuntime()) {
          res.status(503).json({
            error:
              'Impossible d’enregistrer votre compte dans la base permanente pour le moment. Vérifiez la connexion MongoDB puis réessayez.',
            code: 'DATABASE_WRITE_FAILED',
          });
          return;
        }
      }

      emitAdminEvent('admin_user_registered', {
        uid,
        name: `${newUser.firstName} ${newUser.lastName}`.trim(),
        email: newUser.email,
      });

      const token = signAuthToken(newUser);
      const accountVaultToken = encryptAccountVault(newUser);
      setSessionCookie(req, res, token);
      res.json({
        verified: true,
        token,
        accountVaultToken,
        persistentStorageReady,
        cloudPersistenceDriver: driver,
        storageWarning: !persistentStorageReady
          ? 'Mode aperçu temporaire : la base de données permanente n’est pas encore connectée ici. Ce compte pourra être effacé au redémarrage.'
          : undefined,
        user: sanitizeUserResponse(newUser),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/verify-otp', async (req: Request, res: Response) => {
    try {
      await ensureStoreHydrated();
      const { pendingUid, code = '' } = req.body || {};
      const cleanCode = String(code || '').trim();
      const store = readStore();
      const user = store.users[String(pendingUid || '').trim()];
      if (!user) {
        res.status(404).json({ error: 'Demande de vérification introuvable.' });
        return;
      }
      if (user.accountStatus === 'deleted' || user.accountStatus === 'suspended') {
        res.status(403).json({
          error: 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.',
          code: 'ACCOUNT_BANNED',
        });
        return;
      }
      if (!user.otpCode || !user.otpExpiresAt || Date.now() > user.otpExpiresAt) {
        res.status(400).json({ error: 'Aucun code OTP actif ou code expiré. Demandez un nouveau code.' });
        return;
      }
      if ((user.otpAttempts || 0) >= 5) {
        delete user.otpCode;
        delete user.otpExpiresAt;
        writeStore(store);
        res.status(429).json({ error: 'Trop de tentatives erronées. Veuillez redemander un code.' });
        return;
      }
      const expectedBuf = Buffer.from(user.otpCode, 'utf8');
      const providedBuf = Buffer.from(cleanCode, 'utf8');
      if (
        expectedBuf.length === 0 ||
        expectedBuf.length !== providedBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, providedBuf)
      ) {
        user.otpAttempts = (user.otpAttempts || 0) + 1;
        store.users[user.uid] = user;
        writeStore(store);
        res.status(401).json({ error: 'Code OTP incorrect.' });
        return;
      }

      user.verified = true;
      delete user.otpCode;
      delete user.otpExpiresAt;
      delete user.otpAttempts;
      if (!store.workspaces[user.uid]) {
        store.workspaces[user.uid] = { cvs: [], applications: [] };
      }
      emitWelcomeNotificationOnce(store, user);
      recordUserActivity(store, user.uid, 'register', 'Compte vérifié par OTP', user.email || user.phone || user.uid, 'import');
      writeStore(store);
      await flushStoreToCloud(store, [user.uid]);

      emitAdminEvent('admin_user_registered', { uid: user.uid });

      const token = signAuthToken(user);
      setSessionCookie(req, res, token);
      res.json({
        token,
        user: sanitizeUserResponse(user),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/resend-otp', (req: Request, res: Response) => {
    try {
      const { pendingUid } = req.body || {};
      const store = readStore();
      const user = store.users[String(pendingUid || '').trim()];
      if (!user) {
        res.status(404).json({ error: 'Compte introuvable.' });
        return;
      }
      if (!user.verified) {
        res.status(400).json({
          error: 'Utilisez la connexion par code e-mail (/api/auth/email-otp/send) ou connectez-vous avec votre mot de passe.',
        });
        return;
      }
      res.json({
        ok: true,
        verified: true,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      await ensureStoreHydrated();
      const {
        identifier = '',
        password = '',
        accountVaultToken = '',
        accountVaultTokens = [],
      } = req.body || {};
      const cleanId = String(identifier).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
      const store = readStore();
      const ban = isIdentifierBanned(store, cleanId);
      if (ban) {
        res.status(403).json({
          error: `Ce compte a été supprimé définitivement : ${ban.reason}`,
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      let user = await hydrateMissingUserFromCloudByIdentifier(store, cleanId);

      // Gather candidate vault tokens sent by browser to recover account across restarts
      const candidateVaults: string[] = [];
      if (typeof accountVaultToken === 'string' && accountVaultToken.trim()) {
        candidateVaults.push(accountVaultToken.trim());
      }
      if (Array.isArray(accountVaultTokens)) {
        for (const t of accountVaultTokens) {
          if (typeof t === 'string' && t.trim() && !candidateVaults.includes(t.trim())) {
            candidateVaults.push(t.trim());
          }
        }
      }

      if ((!user || !user.passwordHash || !user.salt) && candidateVaults.length > 0) {
        const reqNorm = normalizeIdentifierVariants(cleanId);
        for (const vToken of candidateVaults) {
          const decrypted = decryptAccountVault(vToken);
          if (!decrypted) continue;
          const vaultNorm = normalizeIdentifierVariants(decrypted.identifierKey);
          const emailNorm = decrypted.email ? normalizeIdentifierVariants(decrypted.email) : null;
          const phoneNorm = decrypted.phone ? normalizeIdentifierVariants(decrypted.phone) : null;
          const idMatches =
            (reqNorm.canonicalKey && reqNorm.canonicalKey === vaultNorm.canonicalKey) ||
            (reqNorm.isEmail && emailNorm && emailNorm.canonicalKey === reqNorm.canonicalKey) ||
            (reqNorm.digitsOnly.length >= 6 &&
              (vaultNorm.digitsOnly === reqNorm.digitsOnly ||
                phoneNorm?.digitsOnly === reqNorm.digitsOnly ||
                (reqNorm.localDigits.length >= 8 &&
                  (vaultNorm.digitsOnly.endsWith(reqNorm.localDigits) ||
                    reqNorm.digitsOnly.endsWith(vaultNorm.localDigits)))));
          if (
            idMatches &&
            !isIdentifierBanned(store, decrypted.identifierKey, decrypted.email, decrypted.phone)
          ) {
            const restored: ServerUserRecord = {
              ...(user || {}),
              uid: user?.uid || decrypted.uid,
              firstName: user?.firstName || decrypted.firstName,
              lastName: user?.lastName || decrypted.lastName,
              email: user?.email || decrypted.email,
              phone: user?.phone || decrypted.phone,
              identifierKey: decrypted.identifierKey,
              passwordHash: decrypted.passwordHash,
              salt: decrypted.salt,
              verified: true,
              locality: user?.locality || decrypted.locality,
              plan: user?.plan && user.plan !== 'trial' ? user.plan : decrypted.plan,
              subscriptionStatus:
                user?.subscriptionStatus && user.subscriptionStatus !== 'trialing'
                  ? user.subscriptionStatus
                  : decrypted.subscriptionStatus,
              trialStartedAt: user?.trialStartedAt || decrypted.trialStartedAt,
              trialEndsAt: user?.trialEndsAt || decrypted.trialEndsAt,
              promoAccessEndsAt: user?.promoAccessEndsAt || decrypted.promoAccessEndsAt,
              stripeCustomerId: user?.stripeCustomerId || decrypted.stripeCustomerId,
              paystackReference: user?.paystackReference || decrypted.paystackReference,
              createdAt: user?.createdAt || decrypted.createdAt,
            };
            syncUserSubscriptionExpiration(store, restored);
            store.users[restored.uid] = restored;
            if (!store.workspaces[restored.uid]) {
              store.workspaces[restored.uid] = { cvs: [], applications: [] };
            }
            writeStore(store);
            if (getMongoConfig().configured) {
              await persistSingleUserToMongoDirect(restored);
            }
            await flushStoreToCloud(store, [restored.uid]);
            emitAdminEvent('admin_users_update', { uid: restored.uid });
            user = restored;
            break;
          }
        }
      }

      if (!user) {
        res.status(404).json({
          error:
            'Aucun compte trouvé avec cet identifiant. Vérifiez l’e-mail ou le numéro (avec l’indicatif pays si besoin).',
          code: 'ACCOUNT_NOT_FOUND',
        });
        return;
      }

      if (!user.passwordHash) {
        res.status(409).json({
          error:
            'Ce compte a été créé sans mot de passe local (ou restauré sans empreinte). Cliquez sur « Mot de passe oublié ? » avec votre e-mail pour définir votre mot de passe.',
          code: 'PASSWORD_NOT_SET',
        });
        return;
      }

      if (user.loginLockedUntil && Date.now() < user.loginLockedUntil) {
        const waitMin = Math.max(1, Math.ceil((user.loginLockedUntil - Date.now()) / 60000));
        res.status(429).json({
          error: `Trop de tentatives de mot de passe incorrectes. Réessayez dans ${waitMin} minute(s) ou connectez-vous avec Google / Apple.`,
          code: 'LOGIN_TEMPORARILY_LOCKED',
        });
        return;
      }

      if (!verifyPassword(String(password), user.salt, user.passwordHash)) {
        const nextFails = (user.loginFailedAttempts || 0) + 1;
        if (nextFails >= 8) {
          user.loginFailedAttempts = 0;
          user.loginLockedUntil = Date.now() + 10 * 60 * 1000;
        } else {
          user.loginFailedAttempts = nextFails;
        }
        store.users[user.uid] = user;
        writeStore(store);
        await flushStoreToCloud(store, [user.uid]);
        res.status(nextFails >= 8 ? 429 : 401).json({
          error:
            nextFails >= 8
              ? 'Trop de tentatives erronées. Connexion par mot de passe verrouillée pendant 10 minutes.'
              : 'Mot de passe incorrect pour cet identifiant.',
        });
        return;
      }

      if (user.accountStatus === 'deleted' || user.accountStatus === 'suspended') {
        res.status(403).json({
          error: 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.',
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      let userDirty = false;
      if (user.loginFailedAttempts || user.loginLockedUntil) {
        delete user.loginFailedAttempts;
        delete user.loginLockedUntil;
        userDirty = true;
      }
      if (!user.verified) {
        user.verified = true;
        delete user.otpCode;
        delete user.otpExpiresAt;
        userDirty = true;
      }
      if (syncUserSubscriptionExpiration(store, user)) {
        userDirty = true;
      }
      user.lastSeenAt = new Date().toISOString();
      recordUserActivity(
        store,
        user.uid,
        'login',
        'Connexion au compte',
        user.email || user.phone || user.uid,
        'import'
      );
      userDirty = true;
      if (userDirty) {
        writeStore(store);
        await flushStoreToCloud(store, [user.uid]);
      }

      const token = signAuthToken(user);
      const refreshedVault = encryptAccountVault(user);
      setSessionCookie(req, res, token);
      res.json({
        token,
        accountVaultToken: refreshedVault,
        user: sanitizeUserResponse(user),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/providers-status', async (_req: Request, res: Response) => {
    await ensureStoreHydrated();
    const store = readStore();
    const sb = getSupabaseServerConfig();
    const gOAuth = getGoogleOAuthConfig();
    const aOAuth = getAppleOAuthConfig();
    const clerkCfg = getClerkServerConfig();
    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    const resendReady = Boolean(resendKey && !resendKey.startsWith('MY_'));
    const driver = getCloudPersistenceDriverStatus();
    res.json({
      instantBackend: true,
      clerkConfigured: clerkCfg.fullyConfigured,
      clerkSecretConfigured: clerkCfg.configured,
      clerkFrontendConfigured: clerkCfg.frontendConfigured,
      clerkMode: clerkCfg.clerkMode,
      clerkModeMismatch: clerkCfg.modeMismatch,
      clerkPublishableKey: clerkCfg.publishableKey || undefined,
      clerkAppId: clerkCfg.appId,
      googleOAuthConfigured: gOAuth.configured,
      appleOAuthConfigured: aOAuth.configured,
      supabaseConfigured: sb.configured,
      mongoConfigured: getMongoConfig().configured,
      persistentStorageReady: driver !== 'disk_only',
      cloudPersistenceDriver: driver,
      emailOtpConfigured: resendReady,
      passwordResetEmailConfigured: resendReady,
      passwordResetEnabled: true,
      twoFactorResetAvailable: true,
      registeredUsersCount: getRegisteredUsersCount(store),
    });
  });

  app.get('/api/auth/storage-health', async (_req: Request, res: Response) => {
    const driver = getCloudPersistenceDriverStatus();
    const mongoCfg = getMongoConfig();
    let mongoPingOk = false;
    let mongoUsersCount = 0;
    let mongoError: string | undefined;

    if (mongoCfg.configured) {
      try {
        const db = await getMongoDb();
        if (db) {
          await db.command({ ping: 1 });
          mongoPingOk = true;
          mongoUsersCount = await db.collection('evolys_users').countDocuments();
        } else {
          mongoError = 'Connexion MongoDB indisponible';
        }
      } catch {
        mongoError = 'Connexion MongoDB refusée ou délai dépassé';
      }
    }

    res.json({
      ok: driver !== 'disk_only' && (!mongoCfg.configured || mongoPingOk),
      driver,
      persistentStorageReady: driver !== 'disk_only',
      mongoConfigured: mongoCfg.configured,
      mongoPingOk,
      mongoUsersCount,
      mongoError,
      hasSyncError: Boolean(lastCloudSyncError),
      lastCloudFlushedAt: lastCloudFlushedAt || undefined,
    });
  });

  async function upsertOAuthUserRecord(params: {
    provider: 'google' | 'apple';
    sub: string;
    email?: string;
    firstName?: string;
    lastName?: string;
    fullName?: string;
    picture?: string;
    locality?: string;
    accountType?: 'personal' | 'company';
    companyName?: string;
  }): Promise<{ user: ServerUserRecord; isNewUser: boolean }> {
    await ensureStoreHydrated();
    const store = readStore();
    const cleanEmail = String(params.email || '').trim().toLowerCase().slice(0, 200);
    const providerUid = `oauth_${params.provider}_${params.sub}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);

    const ban = isIdentifierBanned(store, cleanEmail, providerUid);
    if (ban) {
      throw new HttpError(403, `Accès refusé : ${ban.reason}`);
    }

    const existing =
      store.users[providerUid] ||
      (cleanEmail ? findUserByIdentifier(store, cleanEmail) : undefined);

    if (existing && (existing.accountStatus === 'deleted' || existing.accountStatus === 'suspended')) {
      throw new HttpError(403, 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.');
    }

    const rawName = String(
      params.fullName ||
        `${params.firstName || ''} ${params.lastName || ''}`.trim() ||
        (cleanEmail ? cleanEmail.split('@')[0] : 'Membre EVOLYS')
    ).trim();
    const nameParts = rawName.split(/\s+/).filter(Boolean);
    const firstName = String(params.firstName || nameParts[0] || 'Membre').slice(0, 100);
    const lastName = String(params.lastName || nameParts.slice(1).join(' ') || 'EVOLYS').slice(0, 100);
    const now = new Date();
    const nowIso = now.toISOString();
    const trialEnds = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
    const uid = existing?.uid || providerUid;
    const isNewUser = !existing;
    const accountType = normalizeAccountType(params.accountType);
    const companyName = accountType === 'company' ? normalizeCompanyName(params.companyName) : '';

    const userRecord: ServerUserRecord = existing || {
      uid,
      firstName,
      lastName,
      email: cleanEmail,
      phone: '',
      identifierKey: (cleanEmail || uid).toLowerCase(),
      passwordHash: '',
      salt: '',
      verified: true,
      locality: String(params.locality || "Côte d'Ivoire").slice(0, 120),
      accountType,
      companyName: companyName || undefined,
      plan: EVOLYS_FREE_MODE ? 'free' : 'trial',
      subscriptionStatus: EVOLYS_FREE_MODE ? 'active' : 'trialing',
      freeAccessSince: EVOLYS_FREE_MODE ? nowIso : undefined,
      trialStartedAt: nowIso,
      trialEndsAt: trialEnds.toISOString(),
      photoDataUrl: params.picture ? String(params.picture).slice(0, 600) : '',
      authSource: params.provider,
      createdAt: nowIso,
    };
    if (!userRecord.email && cleanEmail) userRecord.email = cleanEmail;
    if (params.picture && !userRecord.photoDataUrl) {
      userRecord.photoDataUrl = String(params.picture).slice(0, 600);
    }
    userRecord.verified = true;
    userRecord.lastSeenAt = now.toISOString();
    userRecord.authSource = userRecord.authSource || params.provider;
    syncUserSubscriptionExpiration(store, userRecord);
    store.users[uid] = userRecord;
    if (!store.workspaces[uid]) {
      store.workspaces[uid] = { cvs: [], applications: [] };
    }
    if (isNewUser) {
      emitWelcomeNotificationOnce(store, userRecord);
    }
    writeStore(store);
    if (getMongoConfig().configured) {
      await persistSingleUserToMongoDirect(userRecord);
    }
    await flushStoreToCloud(store, [uid]);

    emitAdminEvent(isNewUser ? 'admin_user_registered' : 'admin_users_update', {
      uid,
      name: `${userRecord.firstName} ${userRecord.lastName}`.trim(),
      email: userRecord.email,
      authSource: params.provider,
    });

    return { user: userRecord, isNewUser };
  }

  app.get('/api/auth/google/start', (req: Request, res: Response) => {
    const g = getGoogleOAuthConfig();
    const clientOrigin = typeof req.query.origin === 'string' ? req.query.origin : undefined;
    const locality = typeof req.query.locality === 'string' ? req.query.locality : "Côte d'Ivoire";
    const accountType = normalizeAccountType(req.query.accountType);
    const companyName = accountType === 'company' ? normalizeCompanyName(req.query.companyName) : '';
    const mode: 'popup' | 'redirect' = req.query.mode === 'redirect' ? 'redirect' : 'popup';
    const appOrigin = resolveAppOrigin(req, clientOrigin);
    const redirectUri = `${appOrigin}/api/auth/google/callback`;

    if (!g.configured) {
      res
        .status(200)
        .send(
          renderOAuthPopupHtml(
            {
              type: 'EVOLYS_OAUTH_ERROR',
              provider: 'google',
              error: 'Connexion Google OAuth non configurée sur le serveur (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).',
            },
            appOrigin,
            'Connexion Google non configurée',
            'Ajoutez GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans les variables d’environnement Vercel ou utilisez votre e-mail et mot de passe.'
          )
        );
      return;
    }

    const nonce = crypto.randomBytes(16).toString('hex');
    const state = signSocialOAuthState({
      provider: 'google',
      origin: appOrigin,
      redirectUri,
      nonce,
      locality,
      mode,
      accountType,
      companyName: companyName || undefined,
    });

    const authParams = new URLSearchParams({
      client_id: g.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      prompt: 'select_account',
      access_type: 'online',
    });

    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${authParams.toString()}`);
  });

  app.get('/api/auth/google/callback', async (req: Request, res: Response) => {
    const stateRaw = typeof req.query.state === 'string' ? req.query.state : '';
    const parsedState = stateRaw ? verifySocialOAuthState(stateRaw) : null;
    const targetOrigin = parsedState?.origin || resolveAppOrigin(req);
    const isRedirectMode = parsedState?.mode === 'redirect';

    const oauthErr = typeof req.query.error === 'string' ? req.query.error : '';
    if (oauthErr) {
      const msg = 'Connexion Google annulée ou refusée.';
      if (isRedirectMode) {
        res.redirect(`${targetOrigin}/?evolys_oauth_error=${encodeURIComponent(msg)}`);
        return;
      }
      res
        .status(400)
        .send(
          renderOAuthPopupHtml(
            { type: 'EVOLYS_OAUTH_ERROR', provider: 'google', error: msg },
            targetOrigin,
            'Connexion Google interrompue',
            msg
          )
        );
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!code || !parsedState || parsedState.provider !== 'google') {
      const msg = 'Session OAuth Google invalide ou expirée.';
      if (isRedirectMode) {
        res.redirect(`${targetOrigin}/?evolys_oauth_error=${encodeURIComponent(msg)}`);
        return;
      }
      res
        .status(400)
        .send(
          renderOAuthPopupHtml(
            { type: 'EVOLYS_OAUTH_ERROR', provider: 'google', error: msg },
            targetOrigin,
            'Session expirée',
            msg
          )
        );
      return;
    }

    const g = getGoogleOAuthConfig();
    if (!g.configured) {
      res.status(503).send('Google OAuth non configuré.');
      return;
    }

    try {
      const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: g.clientId,
          client_secret: g.clientSecret,
          redirect_uri: parsedState.redirectUri,
          grant_type: 'authorization_code',
        }).toString(),
      });
      const tokenJson = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
        error_description?: string;
      };
      if (!tokenResp.ok || !tokenJson.access_token) {
        throw new Error(tokenJson.error_description || 'Échec échange jeton Google.');
      }

      const infoResp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      const info = (await infoResp.json().catch(() => ({}))) as {
        sub?: string;
        email?: string;
        name?: string;
        given_name?: string;
        family_name?: string;
        picture?: string;
      };
      if (!infoResp.ok || !info.sub) {
        throw new Error('Impossible de lire le profil Google.');
      }

      const { user, isNewUser } = await upsertOAuthUserRecord({
        provider: 'google',
        sub: String(info.sub),
        email: info.email,
        firstName: info.given_name,
        lastName: info.family_name,
        fullName: info.name,
        picture: info.picture,
        locality: parsedState.locality,
        accountType: parsedState.accountType,
        companyName: parsedState.companyName,
      });

      const ticket = signOAuthExchangeTicket(user.uid, 'google');
      const fallbackUrl = `${parsedState.origin}/?evolys_oauth_ticket=${encodeURIComponent(ticket)}`;

      if (isRedirectMode) {
        res.redirect(fallbackUrl);
        return;
      }

      res
        .status(200)
        .send(
          renderOAuthPopupHtml(
            { type: 'EVOLYS_OAUTH_TICKET', ticket, provider: 'google', isNewUser },
            parsedState.origin,
            'Connexion Google réussie',
            `Bienvenue ${user.firstName}. Votre espace EVOLYS est prêt.`,
            fallbackUrl
          )
        );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors de la connexion Google.';
      if (isRedirectMode) {
        res.redirect(`${targetOrigin}/?evolys_oauth_error=${encodeURIComponent(msg)}`);
        return;
      }
      res
        .status(500)
        .send(
          renderOAuthPopupHtml(
            { type: 'EVOLYS_OAUTH_ERROR', provider: 'google', error: msg },
            targetOrigin,
            'Erreur Google',
            msg
          )
        );
    }
  });

  app.get('/api/auth/apple/start', (req: Request, res: Response) => {
    const a = getAppleOAuthConfig();
    const clientOrigin = typeof req.query.origin === 'string' ? req.query.origin : undefined;
    const locality = typeof req.query.locality === 'string' ? req.query.locality : "Côte d'Ivoire";
    const accountType = normalizeAccountType(req.query.accountType);
    const companyName = accountType === 'company' ? normalizeCompanyName(req.query.companyName) : '';
    const mode: 'popup' | 'redirect' = req.query.mode === 'redirect' ? 'redirect' : 'popup';
    const appOrigin = resolveAppOrigin(req, clientOrigin);
    const redirectUri = `${appOrigin}/api/auth/apple/callback`;

    if (!a.configured) {
      res
        .status(200)
        .send(
          renderOAuthPopupHtml(
            {
              type: 'EVOLYS_OAUTH_ERROR',
              provider: 'apple',
              error: 'Connexion Apple non configurée sur le serveur (APPLE_CLIENT_ID / APPLE_TEAM_ID / APPLE_KEY_ID / APPLE_PRIVATE_KEY).',
            },
            appOrigin,
            'Connexion Apple non configurée',
            'Ajoutez vos identifiants Apple Sign-In dans les variables d’environnement Vercel ou utilisez votre e-mail et mot de passe.'
          )
        );
      return;
    }

    const nonce = crypto.randomBytes(16).toString('hex');
    const state = signSocialOAuthState({
      provider: 'apple',
      origin: appOrigin,
      redirectUri,
      nonce,
      locality,
      mode,
      accountType,
      companyName: companyName || undefined,
    });

    const authParams = new URLSearchParams({
      client_id: a.clientId,
      redirect_uri: redirectUri,
      response_type: 'code id_token',
      response_mode: 'form_post',
      scope: 'name email',
      state,
      nonce,
    });

    res.redirect(`https://appleid.apple.com/auth/authorize?${authParams.toString()}`);
  });

  app.post(
    '/api/auth/apple/callback',
    express.urlencoded({ extended: false }),
    async (req: Request, res: Response) => {
      const body = (req.body || {}) as Record<string, string>;
      const stateRaw = typeof body.state === 'string' ? body.state : '';
      const parsedState = stateRaw ? verifySocialOAuthState(stateRaw) : null;
      const targetOrigin = parsedState?.origin || resolveAppOrigin(req);
      const isRedirectMode = parsedState?.mode === 'redirect';

      if (body.error) {
        const msg = 'Connexion Apple annulée ou refusée.';
        if (isRedirectMode) {
          res.redirect(`${targetOrigin}/?evolys_oauth_error=${encodeURIComponent(msg)}`);
          return;
        }
        res
          .status(400)
          .send(
            renderOAuthPopupHtml(
              { type: 'EVOLYS_OAUTH_ERROR', provider: 'apple', error: msg },
              targetOrigin,
              'Connexion Apple interrompue',
              msg
            )
          );
        return;
      }

      const idToken = typeof body.id_token === 'string' ? body.id_token : '';
      if (!idToken || !parsedState || parsedState.provider !== 'apple') {
        const msg = 'Session Sign in with Apple invalide ou expirée.';
        if (isRedirectMode) {
          res.redirect(`${targetOrigin}/?evolys_oauth_error=${encodeURIComponent(msg)}`);
          return;
        }
        res
          .status(400)
          .send(
            renderOAuthPopupHtml(
              { type: 'EVOLYS_OAUTH_ERROR', provider: 'apple', error: msg },
              targetOrigin,
              'Session expirée',
              msg
            )
          );
        return;
      }

      const a = getAppleOAuthConfig();
      if (!a.configured) {
        res.status(503).send('Apple Sign-In non configuré.');
        return;
      }

      try {
        const verified = await verifyAppleIdToken(idToken, a.clientId, parsedState.nonce);
        if (!verified) {
          throw new Error('Signature du jeton Apple invalide.');
        }

        // Optional authorization code verification when Team/Key are present
        if (body.code && (a.hasKeyPair || a.clientSecret)) {
          const clientSecret = generateAppleClientSecret(a);
          await fetch('https://appleid.apple.com/auth/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              client_id: a.clientId,
              client_secret: clientSecret,
              code: String(body.code),
              grant_type: 'authorization_code',
              redirect_uri: parsedState.redirectUri,
            }).toString(),
          }).catch(() => null);
        }

        let appleFirst = '';
        let appleLast = '';
        let appleEmail = verified.email;
        if (typeof body.user === 'string' && body.user.trim().startsWith('{')) {
          try {
            const parsedAppleUser = JSON.parse(body.user) as {
              email?: string;
              name?: { firstName?: string; lastName?: string };
            };
            appleFirst = String(parsedAppleUser?.name?.firstName || '').trim();
            appleLast = String(parsedAppleUser?.name?.lastName || '').trim();
            if (!appleEmail && parsedAppleUser?.email) {
              appleEmail = String(parsedAppleUser.email).trim().toLowerCase();
            }
          } catch {
            // Ignore malformed Apple user payload
          }
        }

        const { user, isNewUser } = await upsertOAuthUserRecord({
          provider: 'apple',
          sub: verified.sub,
          email: appleEmail,
          firstName: appleFirst,
          lastName: appleLast,
          locality: parsedState.locality,
          accountType: parsedState.accountType,
          companyName: parsedState.companyName,
        });

        const ticket = signOAuthExchangeTicket(user.uid, 'apple');
        const fallbackUrl = `${parsedState.origin}/?evolys_oauth_ticket=${encodeURIComponent(ticket)}`;

        if (isRedirectMode) {
          res.redirect(fallbackUrl);
          return;
        }

        res
          .status(200)
          .send(
            renderOAuthPopupHtml(
              { type: 'EVOLYS_OAUTH_TICKET', ticket, provider: 'apple', isNewUser },
              parsedState.origin,
              'Connexion Apple réussie',
              `Bienvenue ${user.firstName}. Votre espace EVOLYS est prêt.`,
              fallbackUrl
            )
          );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erreur lors de la connexion Apple.';
        if (isRedirectMode) {
          res.redirect(`${targetOrigin}/?evolys_oauth_error=${encodeURIComponent(msg)}`);
          return;
        }
        res
          .status(500)
          .send(
            renderOAuthPopupHtml(
              { type: 'EVOLYS_OAUTH_ERROR', provider: 'apple', error: msg },
              targetOrigin,
              'Erreur Apple',
              msg
            )
          );
      }
    }
  );

  app.post('/api/auth/oauth-exchange', async (req: Request, res: Response) => {
    try {
      const { ticket = '' } = req.body || {};
      const verified = consumeOAuthExchangeTicket(String(ticket || ''));
      if (!verified) {
        res.status(401).json({ error: 'Ticket de connexion OAuth invalide ou expiré.' });
        return;
      }

      await ensureStoreHydrated();
      const store = readStore();
      const user = store.users[verified.uid];
      if (!user) {
        res.status(404).json({ error: 'Compte utilisateur introuvable.' });
        return;
      }
      if (user.accountStatus === 'deleted' || user.accountStatus === 'suspended') {
        res.status(403).json({
          error: 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.',
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      user.lastSeenAt = new Date().toISOString();
      syncUserSubscriptionExpiration(store, user);
      writeStore(store);
      await flushStoreToCloud(store);

      const token = signAuthToken(user);
      const accountVaultToken = user.passwordHash ? encryptAccountVault(user) : undefined;
      setSessionCookie(req, res, token);
      res.json({
        token,
        accountVaultToken,
        user: {
          ...sanitizeUserResponse(user),
          authMethod: verified.provider,
        },
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/cloud-restore', async (req: Request, res: Response) => {
    try {
      const {
        idToken = '',
        identifier = '',
        password = '',
        profile = null,
        cvs = [],
        applications = [],
        academy = null,
      } = req.body || {};

      if (!idToken || typeof idToken !== 'string') {
        res.status(400).json({ error: 'Jeton Cloud manquant.' });
        return;
      }

      const verified = await verifyFirebaseIdToken(idToken);
      if (!verified) {
        res.status(401).json({ error: 'Session Cloud invalide ou expirée.' });
        return;
      }

      await ensureStoreHydrated();
      const store = readStore();
      const profileEmail = String(profile?.email || verified.email || '').trim();
      const effectiveEmail = profileEmail.endsWith('@phone.evolys.app') ? '' : profileEmail;
      const profilePhone = String(profile?.phone || '').trim();
      const cleanIdInput = String(identifier || effectiveEmail || profilePhone || verified.uid).trim();

      const ban = isIdentifierBanned(store, effectiveEmail, profilePhone, cleanIdInput, verified.uid);
      if (ban) {
        res.status(403).json({
          error: `Accès refusé : ${ban.reason}`,
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      const norm = normalizeIdentifierVariants(cleanIdInput || effectiveEmail || profilePhone);
      let existing =
        store.users[verified.uid] ||
        (effectiveEmail ? findUserByIdentifier(store, effectiveEmail) : undefined) ||
        (profilePhone ? findUserByIdentifier(store, profilePhone) : undefined);

      if (existing && (existing.accountStatus === 'deleted' || existing.accountStatus === 'suspended')) {
        res.status(403).json({
          error: 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.',
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      const uid = existing?.uid || verified.uid;
      const now = new Date();
      const defaultTrialEnds = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString();
      const cleanPwd = typeof password === 'string' ? password.trim() : '';
      const hasNewPwd = cleanPwd.length >= 6;
      const nextSalt = hasNewPwd
        ? crypto.randomBytes(16).toString('hex')
        : existing?.salt || crypto.randomBytes(16).toString('hex');
      const nextHash = hasNewPwd
        ? hashPassword(cleanPwd, nextSalt)
        : existing?.passwordHash || crypto.randomBytes(32).toString('hex');

      const cloudPlan =
        profile?.plan === 'business' ||
        profile?.plan === 'premium' ||
        profile?.plan === 'standard' ||
        profile?.plan === 'free'
          ? profile.plan
          : existing?.plan || (EVOLYS_FREE_MODE ? 'free' : 'trial');
      const cloudStatus =
        profile?.subscriptionStatus === 'active' ||
        profile?.subscriptionStatus === 'expired' ||
        profile?.subscriptionStatus === 'canceled'
          ? profile.subscriptionStatus
          : existing?.subscriptionStatus || (EVOLYS_FREE_MODE ? 'active' : 'trialing');

      const restoredUser: ServerUserRecord = {
        ...(existing || {}),
        uid,
        firstName: String(profile?.firstName || existing?.firstName || verified.name.split(/\s+/)[0] || 'Membre').slice(0, 100),
        lastName: String(profile?.lastName || existing?.lastName || verified.name.split(/\s+/).slice(1).join(' ') || 'EVOLYS').slice(0, 100),
        email: (effectiveEmail || existing?.email || '').slice(0, 200),
        phone: (profilePhone || existing?.phone || '').slice(0, 40),
        identifierKey: existing?.identifierKey || norm.canonicalKey || (effectiveEmail || uid).toLowerCase(),
        passwordHash: nextHash,
        salt: nextSalt,
        verified: true,
        locality: String(profile?.locality || existing?.locality || "Côte d'Ivoire").slice(0, 120),
        plan: existing?.plan && existing.plan !== 'trial' ? existing.plan : cloudPlan,
        subscriptionStatus:
          existing?.subscriptionStatus && existing.subscriptionStatus !== 'trialing'
            ? existing.subscriptionStatus
            : cloudStatus,
        freeAccessSince: existing?.freeAccessSince || (EVOLYS_FREE_MODE ? now.toISOString() : undefined),
        trialStartedAt: String(profile?.trialStartedAt || existing?.trialStartedAt || now.toISOString()),
        trialEndsAt: String(profile?.trialEndsAt || existing?.trialEndsAt || defaultTrialEnds),
        stripeCustomerId: profile?.stripeCustomerId || existing?.stripeCustomerId,
        createdAt: existing?.createdAt || now.toISOString(),
      };

      restoredUser.lastSeenAt = now.toISOString();
      restoredUser.authSource = restoredUser.authSource || 'firebase_cloud';
      syncUserSubscriptionExpiration(store, restoredUser);
      store.users[uid] = restoredUser;

      const currentWs = store.workspaces[uid] || { cvs: [], applications: [] };
      const incomingCvs = Array.isArray(cvs) ? cvs : [];
      const incomingApps = Array.isArray(applications) ? applications : [];
      if (currentWs.cvs.length === 0 && incomingCvs.length > 0) {
        currentWs.cvs = incomingCvs.slice(0, 25);
      }
      if (currentWs.applications.length === 0 && incomingApps.length > 0) {
        currentWs.applications = incomingApps.slice(0, 100);
      }
      store.workspaces[uid] = currentWs;

      if (academy && typeof academy === 'object' && Array.isArray(academy.courses)) {
        const curAc = store.academy[uid];
        if (!curAc || curAc.courses.length === 0 || Number(academy.xpTotal || 0) > (curAc.xpTotal || 0)) {
          store.academy[uid] = {
            xpTotal: Number(academy.xpTotal || 0),
            streakDays: Number(academy.streakDays || 0),
            lastCompletedDate: academy.lastCompletedDate ? String(academy.lastCompletedDate) : undefined,
            courses: academy.courses.slice(0, 15),
          };
        }
      }

      writeStore(store);
      await flushStoreToCloud(store);

      emitAdminEvent('admin_users_update', { uid });

      const token = signAuthToken(restoredUser);
      const accountVaultToken = encryptAccountVault(restoredUser);
      setSessionCookie(req, res, token);
      res.json({
        token,
        accountVaultToken,
        user: sanitizeUserResponse(restoredUser),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/2fa/setup', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const user = req.authUid ? store.users[req.authUid] : undefined;
      if (!user) {
        res.status(404).json({ error: 'Compte introuvable.' });
        return;
      }

      const secret = generateTotpSecret();
      user.totpPendingEncrypted = encryptCloudRecord({
        secret,
        createdAt: Date.now(),
      });
      store.users[user.uid] = user;
      writeStore(store);
      await flushStoreToCloud(store, [user.uid]);

      const accountLabel = (user.email || user.phone || user.uid).slice(0, 80);
      const otpauthUri =
        `otpauth://totp/${encodeURIComponent(`EVOLYS:${accountLabel}`)}` +
        `?secret=${encodeURIComponent(secret)}` +
        `&issuer=${encodeURIComponent('EVOLYS')}` +
        `&algorithm=SHA1&digits=6&period=30`;
      const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: 'M',
      });

      res.json({
        ok: true,
        secret,
        otpauthUri,
        qrDataUrl,
        accountLabel,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/2fa/verify-setup', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const cleanCode = String(req.body?.code || '').replace(/\s+/g, '').trim();
      if (!/^\d{6}$/.test(cleanCode)) {
        res.status(400).json({ error: 'Veuillez saisir le code à 6 chiffres affiché dans votre application Authenticator.' });
        return;
      }

      const store = readStore();
      const user = req.authUid ? store.users[req.authUid] : undefined;
      if (!user) {
        res.status(404).json({ error: 'Compte introuvable.' });
        return;
      }

      if (!user.totpPendingEncrypted) {
        res.status(400).json({ error: 'Aucune configuration 2FA en attente. Générez une nouvelle clé d’abord.' });
        return;
      }

      const pending = decryptCloudRecord<{ secret?: string; createdAt?: number }>(user.totpPendingEncrypted);
      if (!pending?.secret || !pending.createdAt || Date.now() - pending.createdAt > 30 * 60 * 1000) {
        delete user.totpPendingEncrypted;
        store.users[user.uid] = user;
        writeStore(store);
        res.status(410).json({ error: 'La session de configuration 2FA a expiré. Générez une nouvelle clé.' });
        return;
      }

      const check = verifyTotpCode(pending.secret, cleanCode);
      if (!check.valid) {
        res.status(401).json({
          error: 'Code à 6 chiffres incorrect. Vérifiez que l’heure de votre téléphone est bien automatique et réessayez.',
        });
        return;
      }

      user.totpSecretEncrypted = encryptCloudRecord({ secret: pending.secret });
      user.totpEnabled = true;
      user.totpVerifiedAt = new Date().toISOString();
      user.totpLastUsedStep = check.matchedStep;
      delete user.totpPendingEncrypted;
      delete user.totpFailedAttempts;
      delete user.totpLockedUntil;
      store.users[user.uid] = user;

      recordUserActivity(
        store,
        user.uid,
        '2fa_enabled',
        'Double authentification 2FA activée',
        user.email || user.phone || user.uid,
        'settings'
      );
      writeStore(store);
      await flushStoreToCloud(store, [user.uid]);

      res.json({
        ok: true,
        user: sanitizeUserResponse(user),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/2fa/disable', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const cleanPassword = String(req.body?.password || '');
      const cleanCode = String(req.body?.code || '').replace(/\s+/g, '').trim();

      const store = readStore();
      const user = req.authUid ? store.users[req.authUid] : undefined;
      if (!user) {
        res.status(404).json({ error: 'Compte introuvable.' });
        return;
      }

      let authorized = false;
      if (cleanPassword && user.passwordHash && user.salt) {
        authorized = verifyPassword(cleanPassword, user.salt, user.passwordHash);
      }
      if (!authorized && /^\d{6}$/.test(cleanCode) && user.totpSecretEncrypted) {
        const storedSecret = decryptCloudRecord<{ secret?: string }>(user.totpSecretEncrypted);
        if (storedSecret?.secret) {
          const check = verifyTotpCode(storedSecret.secret, cleanCode, user.totpLastUsedStep);
          authorized = check.valid;
        }
      }

      if (!authorized) {
        res.status(401).json({
          error: 'Confirmez votre mot de passe ou votre code Authenticator à 6 chiffres pour désactiver la 2FA.',
        });
        return;
      }

      user.totpEnabled = false;
      delete user.totpSecretEncrypted;
      delete user.totpPendingEncrypted;
      delete user.totpVerifiedAt;
      delete user.totpLastUsedStep;
      delete user.totpFailedAttempts;
      delete user.totpLockedUntil;
      store.users[user.uid] = user;

      recordUserActivity(
        store,
        user.uid,
        '2fa_disabled',
        'Double authentification 2FA désactivée',
        user.email || user.phone || user.uid,
        'settings'
      );
      writeStore(store);
      await flushStoreToCloud(store, [user.uid]);

      res.json({
        ok: true,
        user: sanitizeUserResponse(user),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
    try {
      await ensureStoreHydrated();
      const rawIdentifier = String(req.body?.identifier || req.body?.email || '')
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .trim();
      if (!rawIdentifier || rawIdentifier.length < 4) {
        res.status(400).json({ error: 'Veuillez saisir votre e-mail ou votre numéro de téléphone.' });
        return;
      }

      const store = readStore();
      const ban = isIdentifierBanned(store, rawIdentifier);
      if (ban) {
        res.status(403).json({
          error: `Ce compte a été suspendu ou supprimé : ${ban.reason}`,
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      const user = await hydrateMissingUserFromCloudByIdentifier(store, rawIdentifier);
      if (!user) {
        res.status(404).json({
          error: 'Aucun compte EVOLYS trouvé avec cet identifiant.',
          code: 'ACCOUNT_NOT_FOUND',
        });
        return;
      }

      if (user.accountStatus === 'deleted' || user.accountStatus === 'suspended') {
        res.status(403).json({
          error: 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.',
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      const maskedIdentifier = maskAccountIdentifier(user.email || user.phone || rawIdentifier);

      // Priorité 1 : Double authentification 2FA Authenticator (100% gratuite, hors-ligne, sauvegardée dans MongoDB)
      if (user.totpEnabled && user.totpSecretEncrypted) {
        res.json({
          ok: true,
          method: 'totp',
          totpEnabled: true,
          maskedIdentifier,
          maskedEmail: maskedIdentifier,
        });
        return;
      }

      // Priorité 2 : Envoi e-mail si RESEND_API_KEY est configuré et que le compte possède un e-mail valide
      const resendKey = (process.env.RESEND_API_KEY || '').trim();
      const fromEmail = (process.env.RESEND_FROM_EMAIL || 'EVOLYS CV <onboarding@resend.dev>').trim();
      const cleanEmail = String(user.email || '').trim().toLowerCase();
      if (resendKey && !resendKey.startsWith('MY_') && cleanEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        if (user.resetCodeLastSentAt && Date.now() - user.resetCodeLastSentAt < 45 * 1000) {
          res.status(429).json({
            error: 'Un code vient d’être envoyé. Patientez 45 secondes avant de redemander.',
          });
          return;
        }

        const code = String(crypto.randomInt(100000, 1000000));
        const salt = crypto.randomBytes(16).toString('hex');
        const codeHash = crypto
          .createHmac('sha256', SESSION_SECRET)
          .update(`pwd-reset:${user.uid}:${salt}:${code}`)
          .digest('hex');

        user.resetCodeHash = codeHash;
        user.resetCodeSalt = salt;
        user.resetCodeExpiresAt = Date.now() + 15 * 60 * 1000;
        user.resetCodeAttempts = 0;
        user.resetCodeLastSentAt = Date.now();
        store.users[user.uid] = user;
        writeStore(store);
        await flushStoreToCloud(store, [user.uid]);

        const safeFirst = String(user.firstName || 'Membre').replace(/[<>&"']/g, '');
        const mailResp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [cleanEmail],
            subject: 'EVOLYS — Code de réinitialisation de mot de passe',
            html: `<div style="font-family:Inter,Arial,sans-serif;padding:28px;max-width:520px;margin:auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;">
              <p style="font-size:12px;font-weight:700;letter-spacing:1px;color:#0a4d30;margin:0 0 8px;">EVOLYS · SÉCURITÉ COMPTE</p>
              <h2 style="color:#111827;margin:0 0 12px;font-size:20px;">Réinitialisation de votre mot de passe</h2>
              <p style="color:#4b5563;font-size:14px;line-height:1.5;margin:0 0 18px;">Bonjour ${safeFirst}, voici votre code confidentiel à 6 chiffres (valable 15 minutes) :</p>
              <div style="background:#ecfdf5;border:2px solid #0a4d30;border-radius:12px;padding:16px;text-align:center;margin:0 0 18px;">
                <span style="font-size:32px;font-weight:800;letter-spacing:8px;color:#0a4d30;font-family:monospace;">${code}</span>
              </div>
              <p style="color:#6b7280;font-size:12px;line-height:1.5;margin:0;">Si vous n’êtes pas à l’origine de cette demande, ignorez simplement cet e-mail.</p>
            </div>`,
          }),
        });

        if (!mailResp.ok) {
          const errBody = await mailResp.text().catch(() => '');
          throw new Error(`Échec envoi Resend (${mailResp.status}): ${errBody.slice(0, 140)}`);
        }

        res.json({
          ok: true,
          method: 'email',
          expiresMinutes: 15,
          maskedIdentifier: maskAccountIdentifier(cleanEmail),
          maskedEmail: maskAccountIdentifier(cleanEmail),
        });
        return;
      }

      // Priorité 3 : Code de secours unique déjà généré par l’administrateur EVOLYS
      if (user.resetCodeHash && user.resetCodeSalt && user.resetCodeExpiresAt && Date.now() < user.resetCodeExpiresAt) {
        res.json({
          ok: true,
          method: 'recovery_code',
          expiresMinutes: Math.max(1, Math.ceil((user.resetCodeExpiresAt - Date.now()) / 60000)),
          maskedIdentifier,
          maskedEmail: maskedIdentifier,
        });
        return;
      }

      res.status(400).json({
        code: '2FA_NOT_CONFIGURED',
        error:
          'La double authentification 2FA (Authenticator) n’a pas encore été activée sur ce compte. Demandez un code de secours à 6 chiffres à l’administrateur EVOLYS pour réinitialiser gratuitement, puis activez la 2FA dans « Mon Compte ».',
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
    try {
      await ensureStoreHydrated(true);
      const rawIdentifier = String(req.body?.identifier || req.body?.email || '')
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .trim();
      const cleanCode = String(req.body?.code || '').replace(/\s+/g, '').trim();
      const cleanPassword = String(req.body?.newPassword || '').trim();

      if (!rawIdentifier || rawIdentifier.length < 4) {
        res.status(400).json({ error: 'Identifiant (e-mail ou téléphone) invalide.' });
        return;
      }
      if (!/^\d{6}$/.test(cleanCode)) {
        res.status(400).json({ error: 'Le code de vérification doit contenir exactement 6 chiffres.' });
        return;
      }
      if (cleanPassword.length < 6 || cleanPassword.length > 128) {
        res.status(400).json({ error: 'Le nouveau mot de passe doit contenir entre 6 et 128 caractères.' });
        return;
      }

      const store = readStore();
      const ban = isIdentifierBanned(store, rawIdentifier);
      if (ban) {
        res.status(403).json({
          error: `Ce compte a été suspendu ou supprimé : ${ban.reason}`,
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      const user = await hydrateMissingUserFromCloudByIdentifier(store, rawIdentifier);
      if (!user) {
        res.status(404).json({ error: 'Compte introuvable.' });
        return;
      }
      if (user.accountStatus === 'deleted' || user.accountStatus === 'suspended') {
        res.status(403).json({
          error: 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.',
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      if (user.totpLockedUntil && Date.now() < user.totpLockedUntil) {
        const waitMin = Math.max(1, Math.ceil((user.totpLockedUntil - Date.now()) / 60000));
        res.status(429).json({
          error: `Trop de tentatives erronées. Réessayez dans ${waitMin} minute(s).`,
        });
        return;
      }

      let verifiedVia: 'totp' | 'recovery' | null = null;
      let matchedTotpStep: number | undefined;
      let wasReplayedTotp = false;

      if (user.totpEnabled && user.totpSecretEncrypted) {
        const storedSecret = decryptCloudRecord<{ secret?: string }>(user.totpSecretEncrypted);
        if (storedSecret?.secret) {
          const totpCheck = verifyTotpCode(storedSecret.secret, cleanCode, user.totpLastUsedStep);
          if (totpCheck.valid) {
            verifiedVia = 'totp';
            matchedTotpStep = totpCheck.matchedStep;
          } else if (totpCheck.replayed) {
            wasReplayedTotp = true;
          }
        }
      }

      if (
        !verifiedVia &&
        user.resetCodeHash &&
        user.resetCodeSalt &&
        user.resetCodeExpiresAt &&
        Date.now() <= user.resetCodeExpiresAt &&
        (user.resetCodeAttempts || 0) < 5
      ) {
        const providedHash = crypto
          .createHmac('sha256', SESSION_SECRET)
          .update(`pwd-reset:${user.uid}:${user.resetCodeSalt}:${cleanCode}`)
          .digest('hex');
        const expectedBuf = Buffer.from(user.resetCodeHash, 'hex');
        const providedBuf = Buffer.from(providedHash, 'hex');
        if (
          expectedBuf.length > 0 &&
          expectedBuf.length === providedBuf.length &&
          crypto.timingSafeEqual(expectedBuf, providedBuf)
        ) {
          verifiedVia = 'recovery';
        }
      }

      if (!verifiedVia) {
        const hasTotp = Boolean(user.totpEnabled && user.totpSecretEncrypted);
        const hasReset = Boolean(user.resetCodeHash && user.resetCodeSalt && user.resetCodeExpiresAt);
        if (!hasTotp && !hasReset) {
          res.status(400).json({
            code: '2FA_NOT_CONFIGURED',
            error: 'Aucune vérification 2FA ni code de secours actif sur ce compte.',
          });
          return;
        }
        if (wasReplayedTotp) {
          res.status(401).json({
            error: 'Ce code 2FA vient déjà d’être utilisé. Attendez le prochain code à 6 chiffres dans votre application Authenticator (30s).',
          });
          return;
        }

        const nextFailures = (user.totpFailedAttempts || 0) + 1;
        user.totpFailedAttempts = nextFailures;
        if (hasReset) {
          user.resetCodeAttempts = (user.resetCodeAttempts || 0) + 1;
        }
        if (nextFailures >= 5) {
          user.totpLockedUntil = Date.now() + 15 * 60 * 1000;
          user.totpFailedAttempts = 0;
          if (hasReset) {
            delete user.resetCodeHash;
            delete user.resetCodeSalt;
            delete user.resetCodeExpiresAt;
            delete user.resetCodeAttempts;
          }
        }
        store.users[user.uid] = user;
        writeStore(store);
        await flushStoreToCloud(store, [user.uid]);

        res.status(nextFailures >= 5 ? 429 : 401).json({
          error:
            nextFailures >= 5
              ? 'Trop de tentatives incorrectes. Compte temporairement verrouillé pendant 15 minutes.'
              : 'Code à 6 chiffres incorrect ou expiré.',
        });
        return;
      }

      const newSalt = crypto.randomBytes(16).toString('hex');
      user.salt = newSalt;
      user.passwordHash = hashPassword(cleanPassword, newSalt);
      user.verified = true;
      user.authSource = user.authSource || 'password';
      if (verifiedVia === 'totp' && typeof matchedTotpStep === 'number') {
        user.totpLastUsedStep = matchedTotpStep;
      }
      delete user.resetCodeHash;
      delete user.resetCodeSalt;
      delete user.resetCodeExpiresAt;
      delete user.resetCodeAttempts;
      delete user.resetCodeLastSentAt;
      delete user.totpFailedAttempts;
      delete user.totpLockedUntil;
      store.users[user.uid] = user;
      if (!store.workspaces[user.uid]) {
        store.workspaces[user.uid] = { cvs: [], applications: [] };
      }

      recordUserActivity(
        store,
        user.uid,
        'password_reset',
        verifiedVia === 'totp' ? 'Mot de passe réinitialisé par 2FA' : 'Mot de passe réinitialisé par code secours',
        user.email || user.phone || user.uid,
        'settings'
      );
      writeStore(store);
      if (getMongoConfig().configured) {
        await persistSingleUserToMongoDirect(user);
      }
      await flushStoreToCloud(store, [user.uid]);

      const token = signAuthToken(user);
      const accountVaultToken = encryptAccountVault(user);
      setSessionCookie(req, res, token);
      res.json({
        ok: true,
        verifiedVia,
        token,
        accountVaultToken,
        user: sanitizeUserResponse(user),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/clerk-bridge', async (req: Request, res: Response) => {
    try {
      const clerkCfg = getClerkServerConfig();
      if (!clerkCfg.configured) {
        res.status(503).json({
          error: 'La connexion sociale (Clerk) n’est pas encore active côté serveur.',
          code: 'CLERK_SECRET_MISSING',
        });
        return;
      }
      if (clerkCfg.modeMismatch) {
        res.status(503).json({
          error:
            'Les clés Clerk ne correspondent pas au même mode (une clé Test et une clé Production sont mélangées). Alignez les deux clés dans votre hébergement puis redéployez.',
          code: 'CLERK_MODE_MISMATCH',
        });
        return;
      }

      const bodyToken = typeof req.body?.clerkToken === 'string' ? req.body.clerkToken.trim() : '';
      const authHeader = String(req.headers.authorization || '').trim();
      const headerToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      const rawToken = bodyToken || headerToken;
      if (!rawToken) {
        res.status(400).json({ error: 'Jeton de session Clerk manquant.' });
        return;
      }

      let verifiedClaims: { sub?: string } | null = null;
      try {
        verifiedClaims = (await verifyToken(rawToken, {
          secretKey: clerkCfg.secretKey,
        })) as { sub?: string };
      } catch {
        res.status(401).json({
          error: 'Session Clerk invalide ou expirée. Vérifiez que vos clés Test/Production Clerk correspondent bien au même projet.',
          code: 'CLERK_TOKEN_INVALID',
        });
        return;
      }

      const clerkUserId = String(verifiedClaims?.sub || '').trim();
      if (!clerkUserId) {
        res.status(401).json({ error: 'Identifiant utilisateur Clerk manquant.' });
        return;
      }

      const clerk = createClerkClient({
        secretKey: clerkCfg.secretKey,
        ...(clerkCfg.publishableKey ? { publishableKey: clerkCfg.publishableKey } : {}),
      });
      const clerkUser = await clerk.users.getUser(clerkUserId).catch(() => null);
      if (!clerkUser) {
        res.status(401).json({
          error: 'Compte Clerk introuvable ou clé secrète Clerk associée à une autre instance.',
          code: 'CLERK_USER_FETCH_FAILED',
        });
        return;
      }

      const emailObjs = Array.isArray(clerkUser.emailAddresses) ? clerkUser.emailAddresses : [];
      const primaryEmailObj =
        emailObjs.find((e) => e.id === clerkUser.primaryEmailAddressId) || emailObjs[0];
      const verifiedEmailObjs = emailObjs.filter(
        (e) => e.verification?.status === 'verified' && e.emailAddress
      );
      const verifiedEmails = Array.from(
        new Set(
          verifiedEmailObjs
            .map((e) => String(e.emailAddress || '').trim().toLowerCase())
            .filter(Boolean)
        )
      );
      const cleanEmail = String(
        (primaryEmailObj?.verification?.status === 'verified'
          ? primaryEmailObj.emailAddress
          : verifiedEmails[0]) || ''
      )
        .trim()
        .toLowerCase()
        .slice(0, 200);

      const phoneObjs = Array.isArray(clerkUser.phoneNumbers) ? clerkUser.phoneNumbers : [];
      const primaryPhoneObj =
        phoneObjs.find((p) => p.id === clerkUser.primaryPhoneNumberId) || phoneObjs[0];
      const cleanPhone = String(
        (primaryPhoneObj?.verification?.status === 'verified'
          ? primaryPhoneObj.phoneNumber
          : phoneObjs.find((p) => p.verification?.status === 'verified')?.phoneNumber) || ''
      )
        .trim()
        .slice(0, 40);

      const externalAccounts = Array.isArray(clerkUser.externalAccounts)
        ? clerkUser.externalAccounts
        : [];
      const providers = externalAccounts.map((acc) => String(acc.provider || '').toLowerCase());
      const hasApple = providers.some((p) => p.includes('apple'));
      const hasGoogle = providers.some((p) => p.includes('google'));
      const authMethod: 'google' | 'apple' | 'email_otp' = hasApple
        ? 'apple'
        : hasGoogle
          ? 'google'
          : 'email_otp';

      if (!cleanEmail && !cleanPhone && externalAccounts.length === 0) {
        res.status(403).json({
          error: 'Veuillez vérifier votre adresse e-mail ou votre numéro de téléphone dans Clerk avant de continuer.',
        });
        return;
      }

      await ensureStoreHydrated();
      const store = readStore();

      const ban = isIdentifierBanned(store, cleanEmail, cleanPhone, clerkUserId, `clerk_${clerkUserId}`);
      if (ban) {
        res.status(403).json({
          error: `Accès refusé : ${ban.reason}`,
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      const existing = await hydrateMissingUserFromCloudByClerkOrEmail(
        store,
        clerkUserId,
        verifiedEmails,
        cleanPhone
      );

      if (existing && (existing.accountStatus === 'deleted' || existing.accountStatus === 'suspended')) {
        res.status(403).json({
          error: 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.',
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      const localityInput =
        typeof req.body?.locality === 'string' && req.body.locality.trim()
          ? req.body.locality.trim()
          : "Côte d'Ivoire";
      const requestedAccountType = normalizeAccountType(req.body?.accountType);
      const requestedCompanyName =
        requestedAccountType === 'company' ? normalizeCompanyName(req.body?.companyName) : '';
      const now = new Date();
      const nowIso = now.toISOString();
      const trialEnds = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
      const fallbackName = cleanEmail ? cleanEmail.split('@')[0] : 'Membre EVOLYS';
      const firstName = String(clerkUser.firstName || existing?.firstName || fallbackName).slice(0, 100);
      const lastName = String(clerkUser.lastName || existing?.lastName || 'EVOLYS').slice(0, 100);
      const safeUid =
        existing?.uid ||
        `clerk_${clerkUserId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      const isNewUser = !existing;

      const userRecord: ServerUserRecord = existing || {
        uid: safeUid,
        firstName,
        lastName,
        email: cleanEmail,
        phone: cleanPhone,
        identifierKey: (cleanEmail || cleanPhone || safeUid).toLowerCase(),
        passwordHash: '',
        salt: '',
        verified: true,
        locality: localityInput.slice(0, 120),
        accountType: requestedAccountType,
        companyName: requestedCompanyName || undefined,
        plan: EVOLYS_FREE_MODE ? 'free' : 'trial',
        subscriptionStatus: EVOLYS_FREE_MODE ? 'active' : 'trialing',
        freeAccessSince: EVOLYS_FREE_MODE ? nowIso : undefined,
        clerkUserId,
        trialStartedAt: nowIso,
        trialEndsAt: trialEnds.toISOString(),
        photoDataUrl: clerkUser.imageUrl ? String(clerkUser.imageUrl).slice(0, 600) : '',
        authSource: `clerk:${authMethod}`,
        createdAt: nowIso,
      };

      // Preserve existing MongoDB fields & attach Clerk link non-destructively
      userRecord.clerkUserId = clerkUserId;
      if (!userRecord.email && cleanEmail) userRecord.email = cleanEmail;
      if (!userRecord.phone && cleanPhone) userRecord.phone = cleanPhone;
      if ((!userRecord.firstName || userRecord.firstName === 'Membre') && clerkUser.firstName) {
        userRecord.firstName = String(clerkUser.firstName).slice(0, 100);
      }
      if ((!userRecord.lastName || userRecord.lastName === 'EVOLYS') && clerkUser.lastName) {
        userRecord.lastName = String(clerkUser.lastName).slice(0, 100);
      }
      if (!userRecord.photoDataUrl && clerkUser.imageUrl) {
        userRecord.photoDataUrl = String(clerkUser.imageUrl).slice(0, 600);
      }
      userRecord.verified = true;
      userRecord.lastSeenAt = nowIso;
      userRecord.authSource = userRecord.authSource || `clerk:${authMethod}`;
      syncUserSubscriptionExpiration(store, userRecord);
      store.users[safeUid] = userRecord;
      if (!store.workspaces[safeUid]) {
        store.workspaces[safeUid] = { cvs: [], applications: [] };
      }
      if (isNewUser) {
        emitWelcomeNotificationOnce(store, userRecord);
      }
      recordUserActivity(
        store,
        safeUid,
        'login',
        `Connexion ${authMethod === 'apple' ? 'Apple' : authMethod === 'google' ? 'Google' : 'Clerk'} (Clerk)`,
        userRecord.email || userRecord.phone || safeUid,
        'import'
      );
      writeStore(store);
      if (getMongoConfig().configured) {
        await persistSingleUserToMongoDirect(userRecord);
      }
      await flushStoreToCloud(store, [safeUid]);

      emitAdminEvent(isNewUser ? 'admin_user_registered' : 'admin_users_update', {
        uid: safeUid,
        name: `${userRecord.firstName} ${userRecord.lastName}`.trim(),
        email: userRecord.email,
        authSource: userRecord.authSource,
      });

      const token = signAuthToken(userRecord);
      const accountVaultToken = userRecord.passwordHash
        ? encryptAccountVault(userRecord)
        : undefined;
      setSessionCookie(req, res, token);
      res.json({
        token,
        accountVaultToken,
        isNewUser,
        provider: authMethod,
        user: {
          ...sanitizeUserResponse(userRecord),
          authMethod,
        },
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/supabase-bridge', async (req: Request, res: Response) => {
    try {
      const sb = getSupabaseServerConfig();
      if (!sb.configured) {
        res.status(503).json({ error: 'Supabase Auth non configuré sur le serveur.' });
        return;
      }
      const {
        accessToken = '',
        locality = "Côte d'Ivoire",
        accountType: rawSbAccountType = 'personal',
        companyName: rawSbCompanyName = '',
      } = req.body || {};
      if (!accessToken || typeof accessToken !== 'string') {
        res.status(400).json({ error: 'Jeton Supabase manquant.' });
        return;
      }

      const sbResp = await fetch(`${sb.url.replace(/\/+$/, '')}/auth/v1/user`, {
        method: 'GET',
        headers: {
          apikey: sb.anonKey,
          Authorization: `Bearer ${accessToken}`,
        },
      });
      const sbUser = (await sbResp.json().catch(() => ({}))) as {
        id?: string;
        email?: string;
        phone?: string;
        app_metadata?: { provider?: string };
        user_metadata?: { full_name?: string; name?: string; given_name?: string; family_name?: string };
      };
      if (!sbResp.ok || !sbUser.id) {
        res.status(401).json({ error: 'Session Supabase invalide ou expirée.' });
        return;
      }

      const fullName = String(
        sbUser.user_metadata?.full_name ||
          sbUser.user_metadata?.name ||
          `${sbUser.user_metadata?.given_name || ''} ${sbUser.user_metadata?.family_name || ''}`.trim() ||
          (sbUser.email ? sbUser.email.split('@')[0] : 'Membre EVOLYS')
      ).trim();
      const parts = fullName.split(/\s+/).filter(Boolean);
      const firstName = parts[0] || 'Membre';
      const lastName = parts.slice(1).join(' ') || 'EVOLYS';

      await ensureStoreHydrated();
      const store = readStore();
      const ban = isIdentifierBanned(store, sbUser.email, sbUser.phone);
      if (ban) {
        res.status(403).json({
          error: `Accès refusé : ${ban.reason}`,
          code: 'ACCOUNT_BANNED',
        });
        return;
      }
      const cleanEmail = String(sbUser.email || '').trim().toLowerCase();
      const uid = `sb_${sbUser.id}`;
      const existing =
        store.users[uid] ||
        (cleanEmail ? findUserByIdentifier(store, cleanEmail) : undefined) ||
        (sbUser.phone ? findUserByIdentifier(store, sbUser.phone) : undefined);
      const resolvedUid = existing?.uid || uid;
      if (existing && (existing.accountStatus === 'deleted' || existing.accountStatus === 'suspended')) {
        res.status(403).json({
          error: 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.',
          code: 'ACCOUNT_BANNED',
        });
        return;
      }
      const now = new Date();
      const trialEnds = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
      const isNewSbUser = !existing;

      const sbAccountType = normalizeAccountType(rawSbAccountType);
      const sbCompanyName = sbAccountType === 'company' ? normalizeCompanyName(rawSbCompanyName) : '';
      const userRecord: ServerUserRecord = existing || {
        uid: resolvedUid,
        firstName: firstName.slice(0, 100),
        lastName: lastName.slice(0, 100),
        email: cleanEmail.slice(0, 200),
        phone: String(sbUser.phone || '').slice(0, 40),
        identifierKey: String(cleanEmail || sbUser.phone || resolvedUid).toLowerCase(),
        passwordHash: crypto.randomBytes(32).toString('hex'),
        salt: crypto.randomBytes(16).toString('hex'),
        verified: true,
        locality: String(locality || "Côte d'Ivoire").slice(0, 120),
        accountType: sbAccountType,
        companyName: sbCompanyName || undefined,
        plan: EVOLYS_FREE_MODE ? 'free' : 'trial',
        subscriptionStatus: EVOLYS_FREE_MODE ? 'active' : 'trialing',
        freeAccessSince: EVOLYS_FREE_MODE ? now.toISOString() : undefined,
        trialStartedAt: now.toISOString(),
        trialEndsAt: trialEnds.toISOString(),
        authSource: `supabase:${String(sbUser.app_metadata?.provider || 'email')}`,
        lastSeenAt: now.toISOString(),
        createdAt: now.toISOString(),
      };
      userRecord.lastSeenAt = now.toISOString();
      syncUserSubscriptionExpiration(store, userRecord);
      store.users[resolvedUid] = userRecord;
      if (!store.workspaces[resolvedUid]) {
        store.workspaces[resolvedUid] = { cvs: [], applications: [] };
      }
      if (isNewSbUser) {
        emitWelcomeNotificationOnce(store, userRecord);
      }
      writeStore(store);
      await flushStoreToCloud(store);
      emitAdminEvent(isNewSbUser ? 'admin_user_registered' : 'admin_users_update', {
        uid: resolvedUid,
        name: `${userRecord.firstName} ${userRecord.lastName}`.trim(),
        email: userRecord.email,
      });

      const providerRaw = String(sbUser.app_metadata?.provider || 'email');
      const resolvedMethod =
        providerRaw === 'google' ? 'google' : providerRaw === 'apple' ? 'apple' : 'email_otp';
      const userPayload = {
        ...sanitizeUserResponse(userRecord),
        authMethod: resolvedMethod,
      };
      const token = signAuthToken(userRecord);
      const accountVaultToken = userRecord.passwordHash ? encryptAccountVault(userRecord) : undefined;
      setSessionCookie(req, res, token);
      res.json({ token, accountVaultToken, user: userPayload });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/firebase-bridge', async (req: Request, res: Response) => {
    try {
      const { idToken = '', locality = "Côte d'Ivoire" } = req.body || {};
      if (!idToken || typeof idToken !== 'string') {
        res.status(400).json({ error: 'Jeton Firebase manquant.' });
        return;
      }

      const verified = await verifyFirebaseIdToken(idToken);
      if (!verified) {
        res.status(401).json({ error: 'Session Google / Firebase invalide ou expirée.' });
        return;
      }

      await ensureStoreHydrated();
      const store = readStore();
      const ban = isIdentifierBanned(store, verified.email, verified.uid);
      if (ban) {
        res.status(403).json({
          error: `Accès refusé : ${ban.reason}`,
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      let existing =
        store.users[verified.uid] ||
        (verified.email ? findUserByIdentifier(store, verified.email) : undefined);

      if (existing && (existing.accountStatus === 'deleted' || existing.accountStatus === 'suspended')) {
        res.status(403).json({
          error: 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.',
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      const parts = (verified.name || (verified.email ? verified.email.split('@')[0] : 'Membre EVOLYS'))
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      const firstName = parts[0] || 'Membre';
      const lastName = parts.slice(1).join(' ') || 'EVOLYS';
      const now = new Date();
      const trialEnds = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
      const uid = existing?.uid || verified.uid;

      const userRecord: ServerUserRecord = existing || {
        uid,
        firstName: firstName.slice(0, 100),
        lastName: lastName.slice(0, 100),
        email: verified.email.slice(0, 200),
        phone: '',
        identifierKey: (verified.email || uid).toLowerCase(),
        passwordHash: '',
        salt: '',
        verified: true,
        locality: String(locality || "Côte d'Ivoire").slice(0, 120),
        plan: EVOLYS_FREE_MODE ? 'free' : 'trial',
        subscriptionStatus: EVOLYS_FREE_MODE ? 'active' : 'trialing',
        freeAccessSince: EVOLYS_FREE_MODE ? now.toISOString() : undefined,
        trialStartedAt: now.toISOString(),
        trialEndsAt: trialEnds.toISOString(),
        photoDataUrl: verified.picture || '',
        createdAt: now.toISOString(),
      };
      if (verified.picture && !userRecord.photoDataUrl) {
        userRecord.photoDataUrl = verified.picture;
      }
      const isBrandNewUser = !existing;
      userRecord.lastSeenAt = now.toISOString();
      userRecord.authSource = userRecord.authSource || (verified.provider.includes('apple') ? 'apple' : 'google');
      syncUserSubscriptionExpiration(store, userRecord);
      store.users[uid] = userRecord;
      if (!store.workspaces[uid]) {
        store.workspaces[uid] = { cvs: [], applications: [] };
      }
      if (isBrandNewUser) {
        emitWelcomeNotificationOnce(store, userRecord);
      }
      writeStore(store);
      await flushStoreToCloud(store);

      emitAdminEvent(isBrandNewUser ? 'admin_user_registered' : 'admin_users_update', { uid });

      const resolvedMethod = verified.provider.includes('apple') ? 'apple' : 'google';
      const userPayload = {
        ...sanitizeUserResponse(userRecord),
        authMethod: resolvedMethod as 'google' | 'apple',
      };
      const token = signAuthToken(userRecord);
      setSessionCookie(req, res, token);
      res.json({ token, user: userPayload });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/email-otp/send', async (req: Request, res: Response) => {
    try {
      const resendKey = (process.env.RESEND_API_KEY || '').trim();
      const fromEmail = (process.env.RESEND_FROM_EMAIL || 'EVOLYS CV <onboarding@resend.dev>').trim();
      const { email = '', firstName = 'Candidat' } = req.body || {};
      const cleanEmail = String(email).trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        res.status(400).json({ error: 'Veuillez saisir une adresse e-mail valide.' });
        return;
      }
      if (!resendKey || resendKey.startsWith('MY_')) {
        res.status(503).json({
          configured: false,
          error:
            'L’envoi d’e-mail OTP nécessite RESEND_API_KEY ou Supabase Auth (utilisez la connexion en 1 clic ci-dessus).',
        });
        return;
      }

      const otpCode = String(crypto.randomInt(100000, 1000000));
      const salt = crypto.randomBytes(12).toString('hex');
      const jti = crypto.randomBytes(12).toString('hex');
      const exp = Date.now() + 10 * 60 * 1000;
      const codeHash = crypto
        .createHmac('sha256', SESSION_SECRET)
        .update(`otp:${cleanEmail}:${salt}:${otpCode}`)
        .digest('hex');

      if (emailOtpChallenges.size > 5000) {
        const nowTs = Date.now();
        for (const [cid, cdata] of emailOtpChallenges.entries()) {
          if (cdata.used || nowTs > cdata.exp) {
            emailOtpChallenges.delete(cid);
          }
          if (emailOtpChallenges.size <= 3500) break;
        }
      }
      emailOtpChallenges.set(jti, { attempts: 0, used: false, exp });

      const challengePayload = Buffer.from(
        JSON.stringify({ jti, email: cleanEmail, salt, codeHash, exp })
      ).toString('base64url');
      const challengeSig = crypto
        .createHmac('sha256', SESSION_SECRET)
        .update(`otp-token:${challengePayload}`)
        .digest('base64url');

      const mailResp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [cleanEmail],
          subject: 'Votre code de connexion EVOLYS CV Studio',
          html: `<div style="font-family:sans-serif;padding:24px;max-width:480px;margin:auto;">
            <h2 style="color:#0a4d30;">EVOLYS CV Studio</h2>
            <p>Bonjour ${escapeHtml(String(firstName || 'Candidat').slice(0, 80))},</p>
            <p>Voici votre code OTP à 6 chiffres (valable 10 minutes) :</p>
            <p style="font-size:28px;font-weight:bold;letter-spacing:6px;color:#0a4d30;">${otpCode}</p>
          </div>`,
        }),
      });
      if (!mailResp.ok) {
        const errBody = await mailResp.text().catch(() => '');
        throw new Error(`Échec envoi OTP Resend (${mailResp.status}): ${errBody.slice(0, 140)}`);
      }

      res.json({
        ok: true,
        otpToken: `${challengePayload}.${challengeSig}`,
        maskedEmail: cleanEmail.replace(/(.{2}).*(@.*)/, '$1***$2'),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/auth/email-otp/verify', async (req: Request, res: Response) => {
    try {
      await ensureStoreHydrated();
      const {
        otpToken = '',
        otpCode = '',
        firstName = '',
        lastName = '',
        locality = "Côte d'Ivoire",
        accountType: rawOtpAccountType = 'personal',
        companyName: rawOtpCompanyName = '',
      } = req.body || {};
      const parts = String(otpToken).split('.');
      if (parts.length !== 2) {
        res.status(400).json({ error: 'Jeton OTP invalide.' });
        return;
      }
      const [challengePayload, challengeSig] = parts;
      const expectedSig = crypto
        .createHmac('sha256', SESSION_SECRET)
        .update(`otp-token:${challengePayload}`)
        .digest('base64url');
      if (
        Buffer.from(challengeSig).length !== Buffer.from(expectedSig).length ||
        !crypto.timingSafeEqual(Buffer.from(challengeSig), Buffer.from(expectedSig))
      ) {
        res.status(400).json({ error: 'Jeton OTP corrompu.' });
        return;
      }
      const parsed = JSON.parse(Buffer.from(challengePayload, 'base64url').toString('utf8')) as {
        jti?: string;
        email: string;
        salt: string;
        codeHash: string;
        exp: number;
      };
      if (Date.now() > parsed.exp) {
        res.status(410).json({ error: 'Code OTP expiré. Veuillez en demander un nouveau.' });
        return;
      }
      const challenge = parsed.jti ? emailOtpChallenges.get(parsed.jti) : undefined;
      if (challenge?.used) {
        res.status(410).json({ error: 'Ce code OTP a déjà été utilisé. Demandez un nouveau code.' });
        return;
      }
      if (challenge && challenge.attempts >= 5) {
        challenge.used = true;
        res.status(429).json({ error: 'Trop de tentatives erronées. Veuillez demander un nouveau code.' });
        return;
      }
      const suppliedHash = crypto
        .createHmac('sha256', SESSION_SECRET)
        .update(`otp:${parsed.email}:${parsed.salt}:${String(otpCode).trim()}`)
        .digest('hex');
      if (
        Buffer.from(suppliedHash).length !== Buffer.from(parsed.codeHash).length ||
        !crypto.timingSafeEqual(Buffer.from(suppliedHash), Buffer.from(parsed.codeHash))
      ) {
        if (challenge) {
          challenge.attempts += 1;
        }
        res.status(401).json({ error: 'Code OTP incorrect.' });
        return;
      }
      if (challenge) {
        challenge.used = true;
      }

      const store = readStore();
      const ban = isIdentifierBanned(store, parsed.email);
      if (ban) {
        res.status(403).json({
          error: `Compte banni définitivement : ${ban.reason}`,
          code: 'ACCOUNT_BANNED',
        });
        return;
      }
      let user = findUserByIdentifier(store, parsed.email);
      if (user && (user.accountStatus === 'deleted' || user.accountStatus === 'suspended')) {
        res.status(403).json({
          error: 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.',
          code: 'ACCOUNT_BANNED',
        });
        return;
      }
      const now = new Date();
      if (!user) {
        const uid = `usr_${crypto.randomBytes(10).toString('hex')}`;
        const salt = crypto.randomBytes(16).toString('hex');
        const otpAccountType = normalizeAccountType(rawOtpAccountType);
        const otpCompanyName = otpAccountType === 'company' ? normalizeCompanyName(rawOtpCompanyName) : '';
        user = {
          uid,
          firstName: String(firstName || parsed.email.split('@')[0] || 'Candidat').slice(0, 100),
          lastName: String(lastName || 'EVOLYS').slice(0, 100),
          email: parsed.email,
          phone: '',
          identifierKey: parsed.email,
          passwordHash: crypto.randomBytes(32).toString('hex'),
          salt,
          verified: true,
          locality: String(locality || "Côte d'Ivoire").slice(0, 120),
          accountType: otpAccountType,
          companyName: otpCompanyName || undefined,
          plan: EVOLYS_FREE_MODE ? 'free' : 'trial',
          subscriptionStatus: EVOLYS_FREE_MODE ? 'active' : 'trialing',
          freeAccessSince: EVOLYS_FREE_MODE ? now.toISOString() : undefined,
          trialStartedAt: now.toISOString(),
          trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString(),
          authSource: 'email_otp',
          lastSeenAt: now.toISOString(),
          createdAt: now.toISOString(),
        };
        store.users[uid] = user;
        store.workspaces[uid] = { cvs: [], applications: [] };
        emitWelcomeNotificationOnce(store, user);
        writeStore(store);
        if (getMongoConfig().configured) {
          await persistSingleUserToMongoDirect(user);
        }
        await flushStoreToCloud(store, [uid]);
        emitAdminEvent('admin_user_registered', {
          uid,
          name: `${user.firstName} ${user.lastName}`.trim(),
          email: user.email,
        });
      } else {
        user.lastSeenAt = now.toISOString();
        syncUserSubscriptionExpiration(store, user);
        writeStore(store);
        if (getMongoConfig().configured) {
          await persistSingleUserToMongoDirect(user);
        }
        await flushStoreToCloud(store, [user.uid]);
      }

      const token = signAuthToken(user);
      setSessionCookie(req, res, token);
      res.json({ token, user: sanitizeUserResponse(user) });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- VAULT SESSION RESTORE (survives deployments & config changes without password) ---
  app.post('/api/auth/vault-restore', async (req: Request, res: Response) => {
    try {
      await ensureStoreHydrated();
      const { accountVaultToken = '', cvs = [], applications = [], locality = '' } = req.body || {};
      if (!accountVaultToken || typeof accountVaultToken !== 'string') {
        res.status(400).json({ error: 'Jeton de restauration manquant.' });
        return;
      }
      const decrypted = decryptAccountVault(accountVaultToken);
      if (!decrypted) {
        res.status(401).json({ error: 'Jeton de restauration expiré ou invalide.' });
        return;
      }
      const store = readStore();
      const ban = isIdentifierBanned(store, decrypted.identifierKey, decrypted.email, decrypted.phone, decrypted.uid);
      if (ban) {
        res.status(403).json({
          error: `Accès refusé : ${ban.reason}`,
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      const existing =
        store.users[decrypted.uid] ||
        findUserByIdentifier(store, decrypted.email || decrypted.phone || decrypted.identifierKey);
      if (existing && (existing.accountStatus === 'deleted' || existing.accountStatus === 'suspended')) {
        res.status(403).json({
          error: 'Ce compte a été suspendu ou supprimé par l’administration EVOLYS.',
          code: 'ACCOUNT_BANNED',
        });
        return;
      }

      const uid = existing?.uid || decrypted.uid;
      const restored: ServerUserRecord = {
        ...(existing || {}),
        uid,
        firstName: existing?.firstName || decrypted.firstName,
        lastName: existing?.lastName || decrypted.lastName,
        email: existing?.email || decrypted.email,
        phone: existing?.phone || decrypted.phone,
        identifierKey: existing?.identifierKey || decrypted.identifierKey,
        passwordHash: existing?.passwordHash || decrypted.passwordHash,
        salt: existing?.salt || decrypted.salt,
        verified: true,
        locality: existing?.locality || String(locality || decrypted.locality || "Côte d'Ivoire").slice(0, 120),
        plan: existing?.plan && existing.plan !== 'trial' ? existing.plan : decrypted.plan,
        subscriptionStatus:
          existing?.subscriptionStatus && existing.subscriptionStatus !== 'trialing'
            ? existing.subscriptionStatus
            : decrypted.subscriptionStatus,
        trialStartedAt: existing?.trialStartedAt || decrypted.trialStartedAt,
        trialEndsAt: existing?.trialEndsAt || decrypted.trialEndsAt,
        promoAccessEndsAt: existing?.promoAccessEndsAt || decrypted.promoAccessEndsAt,
        stripeCustomerId: existing?.stripeCustomerId || decrypted.stripeCustomerId,
        paystackReference: existing?.paystackReference || decrypted.paystackReference,
        createdAt: existing?.createdAt || decrypted.createdAt,
      };
      restored.lastSeenAt = new Date().toISOString();
      syncUserSubscriptionExpiration(store, restored);
      store.users[uid] = restored;

      const curWs = store.workspaces[uid] || { cvs: [], applications: [] };
      if (curWs.cvs.length === 0 && Array.isArray(cvs) && cvs.length > 0) {
        curWs.cvs = cvs.slice(0, 20);
      }
      if (curWs.applications.length === 0 && Array.isArray(applications) && applications.length > 0) {
        curWs.applications = applications.slice(0, 100);
      }
      store.workspaces[uid] = curWs;
      recordUserActivity(
        store,
        uid,
        'vault_restore',
        'Session restaurée et compte récupéré',
        `${restored.email || restored.phone || uid} · ${curWs.cvs.length} CV`,
        'import'
      );
      writeStore(store);
      await flushStoreToCloud(store, [uid]);
      emitAdminEvent('admin_user_registered', { uid });
      emitAdminEvent('admin_users_update', { uid });

      const token = signAuthToken(restored);
      const refreshedVault = encryptAccountVault(restored);
      setSessionCookie(req, res, token);
      res.json({
        token,
        accountVaultToken: refreshedVault,
        user: sanitizeUserResponse(restored),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/auth/me', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    await ensureStoreHydrated();
    const store = readStore();
    const user = store.users[req.authUid!];
    if (user) {
      let changed = syncUserSubscriptionExpiration(store, user);
      const nowIso = new Date().toISOString();
      if (req.wasRehydrated) {
        recordUserActivity(
          store,
          user.uid,
          'account_audit_recovered',
          'Ancien compte actif audité et sauvegardé',
          user.email || user.phone || user.uid,
          'import'
        );
        changed = true;
      } else if (!user.lastSeenAt || Date.now() - Date.parse(user.lastSeenAt) > 120000) {
        user.lastSeenAt = nowIso;
        changed = true;
      }
      if (changed) {
        writeStore(store);
        await flushStoreToCloud(store, [user.uid]);
        if (req.wasRehydrated) {
          emitAdminEvent('admin_user_registered', {
            uid: user.uid,
            name: `${user.firstName} ${user.lastName}`.trim(),
            email: user.email,
          });
        }
        emitAdminEvent('admin_users_update', { uid: user.uid, subscriptionStatus: user.subscriptionStatus });
      }
      const freshToken = signAuthToken(user);
      setSessionCookie(req, res, freshToken);
      res.json({
        user: sanitizeUserResponse(user),
        token: freshToken,
        accountVaultToken: user.passwordHash ? encryptAccountVault(user) : undefined,
      });
      return;
    }
    if (req.authProfile) {
      res.json({ user: req.authProfile });
      return;
    }
    res.status(404).json({ error: 'Utilisateur introuvable.' });
  });

  app.get('/api/workspace/data', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      await processDueQueuedApplications(resolveAppOrigin(req));
      const store = readStore();
      const uid = req.authUid!;
      for (const relay of Object.values(store.relayApplications)) {
        if (relay.ownerUid === uid) {
          syncWorkspaceRelayApp(store, relay);
        }
      }
      const ws = store.workspaces[uid] || { cvs: [], applications: [] };
      res.json(ws);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/workspace/sync', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    await ensureStoreHydrated();
    const { cvs, applications, locality, accountVaultToken, academy } = req.body || {};
    const store = readStore();
    const uid = req.authUid!;
    const existingWs = store.workspaces[uid] || { cvs: [], applications: [] };
    const prevCvCount = Array.isArray(existingWs.cvs) ? existingWs.cvs.length : 0;
    const prevAppsCount = Array.isArray(existingWs.applications) ? existingWs.applications.length : 0;

    const appRank = (s: unknown): number =>
      s === 'offre' ? 5 : s === 'entretien' ? 4 : s === 'retenu' ? 3 : s === 'refus' ? 2 : s === 'envoye' ? 1 : 0;
    const relayRank = (s: unknown): number =>
      s === 'interview_invited' ? 3 : s === 'declined' ? 2 : s === 'sent_to_company' ? 1 : 0;

    // Monotonic CV merge: keep richer recreated snapshot & union by id
    let nextCvs = Array.isArray(existingWs.cvs) ? ([...existingWs.cvs] as Record<string, unknown>[]) : [];
    if (Array.isArray(cvs)) {
      const byId = new Map<string, Record<string, unknown>>();
      for (const cur of nextCvs) {
        if (cur && typeof cur === 'object' && cur.id) byId.set(String(cur.id), cur);
      }
      const incomingIds = new Set<string>();
      for (const inc of cvs as Record<string, unknown>[]) {
        if (!inc || typeof inc !== 'object' || !inc.id) continue;
        const cid = String(inc.id);
        incomingIds.add(cid);
        const prev = byId.get(cid);
        byId.set(cid, {
          ...(prev || {}),
          ...inc,
          recreated: inc.recreated || prev?.recreated,
        });
      }
      nextCvs = Array.from(byId.values()).slice(0, 20);
    }

    // Monotonic Application merge: NEVER downgrade relay/dispatch states from Admin
    let nextApps = Array.isArray(existingWs.applications)
      ? ([...existingWs.applications] as Record<string, unknown>[])
      : [];
    if (Array.isArray(applications)) {
      const appMap = new Map<string, Record<string, unknown>>();
      const keyOf = (a: Record<string, unknown>) => String(a.relayId || a.id || '');
      for (const cur of nextApps) {
        if (cur && typeof cur === 'object') {
          const k = keyOf(cur);
          if (k) appMap.set(k, cur);
        }
      }
      for (const inc of applications as Record<string, unknown>[]) {
        if (!inc || typeof inc !== 'object') continue;
        const k = keyOf(inc);
        if (!k) continue;
        const prev = appMap.get(k);
        if (!prev) {
          appMap.set(k, inc);
          continue;
        }
        const keepPrevStatus =
          appRank(prev.status) > appRank(inc.status) ||
          relayRank(prev.relayStatus) > relayRank(inc.relayStatus);
        appMap.set(k, {
          ...prev,
          ...inc,
          status: keepPrevStatus ? prev.status : inc.status,
          relayStatus:
            relayRank(prev.relayStatus) > relayRank(inc.relayStatus)
              ? prev.relayStatus
              : inc.relayStatus || prev.relayStatus,
          sentToCompanyAt: prev.sentToCompanyAt || inc.sentToCompanyAt,
          scheduledSendAt: prev.scheduledSendAt || inc.scheduledSendAt,
          dispatchNote: prev.dispatchNote || inc.dispatchNote,
          aiCandidateMessage: prev.aiCandidateMessage || inc.aiCandidateMessage,
          recruiterFeedback: prev.recruiterFeedback || inc.recruiterFeedback,
          notes: keepPrevStatus ? prev.notes : inc.notes || prev.notes,
        });
      }
      nextApps = Array.from(appMap.values()).slice(0, 100);
    }

    store.workspaces[uid] = {
      cvs: nextCvs,
      applications: nextApps,
    };

    // Always re-assert authoritative server relay states on top
    for (const relay of Object.values(store.relayApplications)) {
      if (relay.ownerUid === uid) {
        syncWorkspaceRelayApp(store, relay);
      }
    }

    if (locality && store.users[uid]) {
      store.users[uid].locality = String(locality).slice(0, 120);
    }

    // Recover passwordHash / salt / plan from client Account Vault Token if missing in fresh DB
    const targetUser = store.users[uid];
    if (targetUser && typeof accountVaultToken === 'string' && accountVaultToken.trim()) {
      const decryptedVault = decryptAccountVault(accountVaultToken.trim());
      if (decryptedVault) {
        const matchesOwner =
          decryptedVault.uid === uid ||
          (targetUser.identifierKey && decryptedVault.identifierKey === targetUser.identifierKey) ||
          (targetUser.email && decryptedVault.email && targetUser.email.toLowerCase() === decryptedVault.email.toLowerCase()) ||
          (targetUser.phone && decryptedVault.phone && targetUser.phone === decryptedVault.phone);
        if (matchesOwner) {
          if (!targetUser.passwordHash && decryptedVault.passwordHash) {
            targetUser.passwordHash = decryptedVault.passwordHash;
          }
          if (!targetUser.salt && decryptedVault.salt) {
            targetUser.salt = decryptedVault.salt;
          }
          if (targetUser.plan === 'trial' && decryptedVault.plan && decryptedVault.plan !== 'trial') {
            targetUser.plan = decryptedVault.plan;
            targetUser.subscriptionStatus = decryptedVault.subscriptionStatus || 'active';
          }
          if (!targetUser.stripeCustomerId && decryptedVault.stripeCustomerId) {
            targetUser.stripeCustomerId = decryptedVault.stripeCustomerId;
          }
          if (!targetUser.paystackReference && decryptedVault.paystackReference) {
            targetUser.paystackReference = decryptedVault.paystackReference;
          }
        }
      }
    }

    // Restore Academy progress if present locally and missing on fresh server
    if (
      academy &&
      typeof academy === 'object' &&
      Array.isArray((academy as AcademyStateServer).courses) &&
      (!store.academy[uid] || store.academy[uid].courses.length === 0)
    ) {
      const incAc = academy as AcademyStateServer;
      if (incAc.courses.length > 0 || (incAc.xpTotal || 0) > 0) {
        store.academy[uid] = {
          xpTotal: Number(incAc.xpTotal || 0),
          streakDays: Number(incAc.streakDays || 0),
          lastCompletedDate: incAc.lastCompletedDate,
          courses: incAc.courses.slice(0, 12),
        };
      }
    }

    if (req.wasRehydrated) {
      recordUserActivity(
        store,
        uid,
        'account_audit_recovered',
        'Compte & espace de travail restaurés dans la base',
        `${nextCvs.length} CV · ${nextApps.length} candidature(s)`,
        'import'
      );
      emitAdminEvent('admin_user_registered', { uid });
    } else if (nextCvs.length > prevCvCount || nextApps.length > prevAppsCount) {
      recordUserActivity(
        store,
        uid,
        'workspace_synced',
        'Espace de travail synchronisé',
        `${nextCvs.length} CV · ${nextApps.length} candidature(s)`,
        'applications'
      );
    }

    writeStore(store);
    await flushStoreToCloud(store, [uid]);
    emitAdminEvent('admin_users_update', { uid });
    res.json({ ok: true, applications: store.workspaces[uid].applications });
  });

  // --- BILLING & SUBSCRIPTIONS (EVOLYS is 100% Free; legacy payment archives preserved) ---
  app.get('/api/billing/provider-status', (_req: Request, res: Response) => {
    const ps = getPaystackConfig();
    res.json({
      freeMode: EVOLYS_FREE_MODE,
      provider: 'paystack',
      configured: EVOLYS_FREE_MODE ? false : ps.configured,
      publicKeyConfigured: EVOLYS_FREE_MODE
        ? false
        : Boolean(ps.publicKey && !ps.publicKey.startsWith('MY_')),
      publicKey:
        !EVOLYS_FREE_MODE && ps.publicKey && !ps.publicKey.startsWith('MY_')
          ? ps.publicKey
          : undefined,
      environment: ps.environment,
      apiBaseUrl: ps.apiBaseUrl,
      trialDays: EVOLYS_FREE_MODE ? 0 : TRIAL_DAYS,
      plans: {
        free: { usd: '0.00', xof: 0 },
        standard: { usd: '0.00', xof: 0 },
        business: { usd: '0.00', xof: 0 },
      },
      endpoints: {
        createCheckout: '/api/billing/create-checkout-session',
        confirmSession: '/api/billing/confirm-session',
        webhook: '/api/billing/paystack-webhook',
      },
    });
  });

  app.post('/api/billing/create-checkout-session', async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (EVOLYS_FREE_MODE) {
        res.json({
          freeMode: true,
          mode: 'free',
          provider: 'paystack',
          sessionId: `free_${crypto.randomBytes(8).toString('hex')}`,
          plan: 'free',
          subscriptionStatus: 'active',
          amountUsd: '0.00',
          amountXof: 0,
          message:
            'EVOLYS est désormais 100% gratuit. Toutes les fonctionnalités sont déjà débloquées sans paiement.',
        });
        return;
      }
      const {
        plan: requestedPlan = 'standard',
        paymentMethod = 'paystack_hosted',
        email = '',
        phone = '',
        firstName = '',
        lastName = '',
        successUrl,
      } = req.body || {};

      const isBusinessTier = requestedPlan === 'business' || requestedPlan === 'premium';
      const plan: 'standard' | 'business' = isBusinessTier ? 'business' : 'standard';
      const amountCents = isBusinessTier ? 299 : 99;
      const amountXof = isBusinessTier ? 1800 : 600;
      const amountSubunits = amountXof * 100;
      const amountUsd = (amountCents / 100).toFixed(2);
      const planTitle = isBusinessTier
        ? 'EVOLYS Business — Multi-Clients & Agence (2,99 $/mois · 1 800 FCFA)'
        : 'EVOLYS Essentiel — Mon CV Illimité (0,99 $/mois · 600 FCFA)';

      const ps = getPaystackConfig();
      const targetPlanCode = isBusinessTier ? ps.businessPlanCode : ps.essentielPlanCode;
      const targetPageUrl = isBusinessTier ? ps.businessPageUrl : ps.essentielPageUrl;
      const sessionId = `ps_chk_${crypto.randomBytes(12).toString('hex')}`;
      const generatedRef = `EVOLYS_${plan.toUpperCase()}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const cleanMethod =
        paymentMethod === 'card' || paymentMethod === 'mobile_money'
          ? paymentMethod
          : 'paystack_hosted';

      const authUid = resolveOptionalAuthUid(req);
      const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim();
      const reqProto = String(req.headers['x-forwarded-proto'] || 'https')
        .split(',')[0]
        .trim();
      const defaultOrigin =
        process.env.APP_URL && process.env.APP_URL.startsWith('http')
          ? process.env.APP_URL
          : reqHost
            ? `${reqProto}://${reqHost}`
            : `http://localhost:${process.env.PORT || 3000}`;

      let callbackOrigin = defaultOrigin;
      if (typeof successUrl === 'string' && isAllowedClientOrigin(successUrl, reqHost)) {
        try {
          callbackOrigin = new URL(successUrl).origin;
        } catch {
          // Keep safe server origin
        }
      }

      const store = readStore();
      const boundUid = authUid || '';
      const existingUser = boundUid ? store.users[boundUid] : undefined;
      const resolvedFirst = String(firstName || existingUser?.firstName || 'Candidat')
        .trim()
        .slice(0, 60);
      const resolvedLast = String(lastName || existingUser?.lastName || 'EVOLYS')
        .trim()
        .slice(0, 60);
      const resolvedEmail = String(email || existingUser?.email || '')
        .trim()
        .slice(0, 160);
      const normalizedPhone = String(phone || existingUser?.phone || '')
        .replace(/[^\d+]/g, '')
        .slice(0, 24);
      const paystackEmail = isValidEmailAddress(resolvedEmail) ? resolvedEmail : 'client@evolys-cv.com';

      if (ps.configured) {
        const initPayload: Record<string, unknown> = {
          email: paystackEmail,
          amount: amountSubunits,
          currency: 'XOF',
          reference: generatedRef,
          plan: targetPlanCode || undefined,
          callback_url: `${callbackOrigin}/?paystack_session=${encodeURIComponent(sessionId)}&plan=${plan}&view=dashboard`,
          metadata: {
            type: 'subscription',
            sessionId,
            uid: boundUid,
            plan,
            planCode: targetPlanCode,
            paymentMethod: cleanMethod,
            phone: normalizedPhone || undefined,
            custom_fields: [
              {
                display_name: 'Client EVOLYS',
                variable_name: 'client_name',
                value: `${resolvedFirst} ${resolvedLast}`.trim(),
              },
              {
                display_name: 'Forfait',
                variable_name: 'evolys_plan',
                value: planTitle,
              },
            ],
          },
        };
        if (cleanMethod === 'card') {
          initPayload.channels = ['card'];
        } else if (cleanMethod === 'mobile_money') {
          initPayload.channels = ['mobile_money'];
        }

        const initResp = await fetch(`${ps.apiBaseUrl}/transaction/initialize`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ps.secretKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(initPayload),
        });

        const initJson = (await initResp.json().catch(() => ({}))) as Record<string, unknown>;
        const initData = (initJson.data || {}) as Record<string, unknown>;
        const resolvedCheckoutUrl =
          typeof initData.authorization_url === 'string' ? initData.authorization_url : '';
        const verifiedRef =
          typeof initData.reference === 'string' && initData.reference
            ? initData.reference
            : generatedRef;

        if (!initResp.ok || initJson.status !== true || !resolvedCheckoutUrl) {
          const psMsg =
            (initJson.message as string) ||
            'Impossible d’initialiser le paiement Paystack. Vérifiez vos clés API.';
          throw new Error(psMsg);
        }

        store.pendingCheckouts[sessionId] = {
          sessionId,
          plan,
          paymentMethod: cleanMethod,
          amountXof,
          paystackReference: verifiedRef,
          uid: boundUid || undefined,
          email: paystackEmail,
          createdAt: Date.now(),
        };
        writeStore(store);

        res.json({
          mode: ps.environment === 'live' ? 'paystack_live' : 'paystack_test',
          provider: 'paystack',
          sessionId,
          transactionId: verifiedRef,
          reference: verifiedRef,
          checkoutUrl: resolvedCheckoutUrl,
          paymentPageUrl: targetPageUrl,
          plan,
          paymentMethod: cleanMethod,
          amountUsd,
          amountXof,
        });
        return;
      }

      if (!authUid) {
        res.status(401).json({ error: 'Authentification requise pour initier un paiement.' });
        return;
      }

      store.pendingCheckouts[sessionId] = {
        sessionId,
        plan,
        paymentMethod: cleanMethod,
        amountXof,
        uid: boundUid,
        email: resolvedEmail || undefined,
        createdAt: Date.now(),
      };
      writeStore(store);

      res.json({
        mode: 'sandbox',
        provider: 'paystack',
        sessionId,
        plan,
        paymentMethod: cleanMethod,
        amountUsd,
        amountXof,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/billing/confirm-session', async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const {
        sessionId = '',
        transactionId = '',
        reference = '',
        verifyLatestByEmail = false,
        plan: requestedPlanHint,
      } = req.body || {};
      const cleanSessionId = String(sessionId).trim();
      const cleanRefInput = String(reference || transactionId).trim();

      if (!cleanSessionId && !cleanRefInput && !verifyLatestByEmail) {
        res.status(400).json({ error: 'Identifiant de session ou référence Paystack manquant.' });
        return;
      }

      if (cleanRefInput && !/^[a-zA-Z0-9_-]{1,100}$/.test(cleanRefInput)) {
        res.status(400).json({ error: 'Référence de transaction Paystack invalide.' });
        return;
      }

      const authUid = resolveOptionalAuthUid(req);
      const ps = getPaystackConfig();
      const store = readStore();
      const pending =
        (cleanSessionId ? store.pendingCheckouts[cleanSessionId] : undefined) ||
        (cleanRefInput
          ? Object.values(store.pendingCheckouts).find(
              (item) => item.paystackReference === cleanRefInput
            )
          : undefined);

      if (pending?.uid && authUid && pending.uid !== authUid) {
        res.status(403).json({ error: 'Cette session de paiement appartient à un autre compte.' });
        return;
      }

      let resolvedRef = pending?.paystackReference || cleanRefInput;

      // If returning from a Paystack Shop Payment Page without ?reference= or polling after new-tab payment,
      // look up the latest unredeemed successful Paystack transaction for the signed-in user's email.
      if (!resolvedRef && verifyLatestByEmail && ps.configured && authUid) {
        const authUser = store.users[authUid];
        const lookupEmail = String(authUser?.email || '').trim().toLowerCase();
        if (!lookupEmail) {
          res.status(400).json({
            error: 'Aucune adresse e-mail liée à ce compte pour retrouver la transaction Paystack.',
          });
          return;
        }
        const minWantedSubunits =
          requestedPlanHint === 'business' || requestedPlanHint === 'premium' ? 180000 : 60000;
        const listResp = await fetch(`${ps.apiBaseUrl}/transaction?status=success&perPage=20`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${ps.secretKey}`,
            'Content-Type': 'application/json',
          },
        });
        const listJson = (await listResp.json().catch(() => ({}))) as {
          status?: boolean;
          data?: Array<Record<string, unknown>>;
        };
        if (listResp.ok && listJson.status === true && Array.isArray(listJson.data)) {
          const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
          const match = listJson.data.find((tx) => {
            const ref = String(tx.reference || '').trim();
            if (!ref || store.redeemedTransactions[ref]) return false;
            const customer = (tx.customer || {}) as Record<string, unknown>;
            const txEmail = String(customer.email || '').trim().toLowerCase();
            if (txEmail !== lookupEmail) return false;
            const txAmount = Number(tx.amount || 0);
            if (txAmount < minWantedSubunits) return false;
            const paidAt = Date.parse(String(tx.paid_at || tx.created_at || ''));
            return !Number.isFinite(paidAt) || paidAt >= cutoffMs;
          });
          if (match && typeof match.reference === 'string') {
            resolvedRef = match.reference.trim();
          }
        }
        if (!resolvedRef) {
          res.status(404).json({
            error:
              'Aucun paiement Paystack confirmé trouvé récemment pour cette adresse e-mail. Réessayez dans quelques secondes après validation sur Paystack.',
          });
          return;
        }
      }

      if (resolvedRef && store.redeemedTransactions[resolvedRef]) {
        const redeemed = store.redeemedTransactions[resolvedRef];
        if (!authUid || redeemed.uid !== authUid) {
          res.status(409).json({ error: 'Cette référence Paystack a déjà été utilisée.' });
          return;
        }
        res.json({
          ok: true,
          plan: redeemed.plan,
          subscriptionStatus: 'active',
          transactionId: resolvedRef,
          stripeCustomerId: `paystack_ref_${resolvedRef}`.slice(0, 120),
        });
        return;
      }

      let verifiedPlan: 'standard' | 'business' =
        pending?.plan === 'business' || pending?.plan === 'premium' ? 'business' : 'standard';
      let metaUid = '';

      if (ps.configured && resolvedRef) {
        const txCheck = await fetch(
          `${ps.apiBaseUrl}/transaction/verify/${encodeURIComponent(resolvedRef)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${ps.secretKey}`,
              'Content-Type': 'application/json',
            },
          }
        );

        const txJson = (await txCheck.json().catch(() => ({}))) as Record<string, unknown>;
        if (!txCheck.ok || txJson.status !== true) {
          res.status(502).json({
            error: 'Impossible de vérifier le statut de la transaction auprès de Paystack.',
          });
          return;
        }

        const txObj = (txJson.data || {}) as Record<string, unknown>;
        const status = String(txObj.status || '').toLowerCase();
        if (status !== 'success') {
          res.status(402).json({
            error: `Paiement Paystack non finalisé (statut : ${status || 'en attente'}).`,
          });
          return;
        }

        const meta = (txObj.metadata || {}) as Record<string, unknown>;
        const planObj = (txObj.plan_object || {}) as Record<string, unknown>;
        const txPlanCode = String(planObj.plan_code || txObj.plan || meta.planCode || '').trim();
        metaUid = String(meta.uid || '').trim();
        const txAmountSubunits = Number(txObj.amount || 0);
        const wantsBusiness =
          txPlanCode === ps.businessPlanCode ||
          meta.plan === 'business' ||
          meta.plan === 'premium' ||
          pending?.plan === 'business' ||
          txAmountSubunits >= 180000;

        const minRequiredSubunits = wantsBusiness ? 180000 : 60000;
        if (txAmountSubunits < minRequiredSubunits) {
          res.status(402).json({
            error: 'Montant Paystack insuffisant pour activer ce forfait EVOLYS.',
          });
          return;
        }

        verifiedPlan = wantsBusiness && txAmountSubunits >= 180000 ? 'business' : 'standard';
      } else if (!pending) {
        res.status(404).json({ error: 'Session de paiement Paystack introuvable ou expirée.' });
        return;
      } else {
        if (!authUid || (pending.uid && pending.uid !== authUid)) {
          res.status(401).json({ error: 'Authentification requise pour confirmer ce paiement.' });
          return;
        }
      }

      const targetUid = authUid || metaUid || pending?.uid || '';
      if (metaUid && authUid && metaUid !== authUid) {
        res.status(403).json({ error: 'Cette transaction Paystack est rattachée à un autre compte.' });
        return;
      }

      const finalPlan: 'standard' | 'business' = verifiedPlan;
      if (pending) {
        delete store.pendingCheckouts[pending.sessionId];
      }
      if (resolvedRef && targetUid) {
        store.redeemedTransactions[resolvedRef] = {
          uid: targetUid,
          plan: finalPlan,
          redeemedAt: new Date().toISOString(),
        };
      }

      if (targetUid && store.users[targetUid]) {
        store.users[targetUid].plan = finalPlan;
        store.users[targetUid].subscriptionStatus = 'active';
        delete store.users[targetUid].promoAccessEndsAt;
        if (store.users[targetUid].accountStatus === 'warned' && finalPlan === 'business') {
          store.users[targetUid].accountStatus = 'active';
          store.users[targetUid].lastWarningMessage = '';
        }
        if (resolvedRef) {
          store.users[targetUid].paystackReference = resolvedRef;
          store.users[targetUid].stripeCustomerId = `paystack_ref_${resolvedRef}`.slice(0, 120);
        }
        pushNotificationInStore(store, targetUid, {
          title:
            finalPlan === 'business'
              ? 'Compte Business EVOLYS activé (2,99 $/mois)'
              : 'Forfait EVOLYS Personnel activé (0,99 $/mois)',
          body:
            finalPlan === 'business'
              ? 'Vous pouvez désormais créer, modifier et exporter les CV de plusieurs clients dans votre Espace Business.'
              : 'Votre abonnement Personnel (0,99 $/mois) est actif pour votre profil.',
          category: 'coach',
          actionView: finalPlan === 'business' ? 'business' : 'analysis',
        });
      }
      if (targetUid && store.users[targetUid]) {
        recordUserActivity(
          store,
          targetUid,
          'subscription_activated',
          `Abonnement ${finalPlan === 'business' ? 'Business (2,99 $)' : 'Personnel (0,99 $)'} activé`,
          resolvedRef || undefined,
          finalPlan === 'business' ? 'business' : 'settings'
        );
      }
      writeStore(store);
      await flushStoreToCloud(store, targetUid ? [targetUid] : undefined);

      emitAdminEvent('admin_users_update', { uid: targetUid, plan: finalPlan });

      res.json({
        ok: true,
        plan: finalPlan,
        subscriptionStatus: 'active',
        transactionId: resolvedRef || undefined,
        stripeCustomerId: resolvedRef ? `paystack_ref_${resolvedRef}`.slice(0, 120) : undefined,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/billing/paystack-webhook', async (req: Request, res: Response) => {
    try {
      const ps = getPaystackConfig();
      if (!ps.configured) {
        res.status(503).json({ error: 'Paystack webhook non configuré sur ce serveur.' });
        return;
      }

      const sigHeader = String(req.headers['x-paystack-signature'] || '');
      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
      if (!verifyPaystackWebhookSignature(rawBody, sigHeader, ps.secretKey)) {
        res.status(401).json({ error: 'Signature webhook Paystack invalide.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const eventName = String(body.event || '').toLowerCase();
      if (eventName !== 'charge.success') {
        res.json({ received: true });
        return;
      }

      const data = (body.data || {}) as Record<string, unknown>;
      const ref = data.reference ? String(data.reference).trim() : '';
      if (!ref || !/^[a-zA-Z0-9_-]{1,100}$/.test(ref)) {
        res.status(400).json({ error: 'Référence de transaction webhook invalide.' });
        return;
      }

      const verifyResp = await fetch(
        `${ps.apiBaseUrl}/transaction/verify/${encodeURIComponent(ref)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${ps.secretKey}`,
            'Content-Type': 'application/json',
          },
        }
      );
      if (!verifyResp.ok) {
        res.status(502).json({ error: 'Échec vérification Paystack API.' });
        return;
      }

      const verifiedJson = (await verifyResp.json().catch(() => ({}))) as Record<string, unknown>;
      if (verifiedJson.status !== true) {
        res.status(502).json({ error: 'Réponse de vérification Paystack invalide.' });
        return;
      }

      const txObj = (verifiedJson.data || {}) as Record<string, unknown>;
      const verifiedStatus = String(txObj.status || '').toLowerCase();
      const meta = (txObj.metadata || {}) as Record<string, unknown>;
      const verifiedAmountSubunits = Number(txObj.amount || 0);

      if (verifiedStatus === 'success') {
        const store = readStore();

        // Handle Boutique order payments via webhook
        if (meta.type === 'boutique_order') {
          const order = (store.boutiqueOrders || []).find(
            (o) =>
              o.paystackReference === ref ||
              (meta.sessionId && o.sessionId === String(meta.sessionId)) ||
              (meta.orderId && o.id === String(meta.orderId))
          );
          if (order && order.status === 'pending' && verifiedAmountSubunits >= order.totalXof * 100) {
            order.status = 'paid';
            order.paidAt = new Date().toISOString();
            order.paystackReference = ref;
            pushNotificationInStore(store, order.ownerUid, {
              title: 'Commande Boutique EVOLYS confirmée',
              body: `Merci pour votre commande (${order.items.map((i) => i.title).join(', ')}). Notre équipe prépare votre accès / rendez-vous.`,
              category: 'boutique',
              actionView: 'boutique',
            });
            notifyAllAdmins(store, {
              title: `Nouvelle commande Boutique · ${order.buyerName}`,
              body: `Montant : ${order.totalXof} FCFA (${order.totalUsd} $) — ${order.items.map((i) => i.title).join(', ')}`,
              category: 'boutique',
              actionView: 'admin',
            });
            recordUserActivity(store, order.ownerUid, 'boutique_order', 'Commande Boutique payée (Paystack)', order.items.map((i) => i.title).join(', '), 'boutique');
            writeStore(store);
            await flushStoreToCloud(store);
          }
          res.json({ received: true });
          return;
        }

        // Handle Subscription plan upgrades via webhook (including direct Paystack Payment Page purchases)
        const matchingPending = Object.values(store.pendingCheckouts).find(
          (item) =>
            item.paystackReference === ref ||
            (meta.sessionId && item.sessionId === String(meta.sessionId))
        );
        const customerObj = (txObj.customer || {}) as Record<string, unknown>;
        const customerEmail = String(customerObj.email || '').trim().toLowerCase();
        const matchedByEmail = customerEmail ? findUserByIdentifier(store, customerEmail) : undefined;
        const targetUid = String(meta.uid || matchingPending?.uid || matchedByEmail?.uid || '').trim();
        const existingRedeemed = store.redeemedTransactions[ref];
        if (existingRedeemed && targetUid && existingRedeemed.uid !== targetUid) {
          res.status(409).json({ error: 'Transaction déjà attribuée à un autre compte.' });
          return;
        }

        const planObj = (txObj.plan_object || {}) as Record<string, unknown>;
        const txPlanCode = String(planObj.plan_code || txObj.plan || meta.planCode || '').trim();
        if (verifiedAmountSubunits >= 60000) {
          const plan: 'standard' | 'business' =
            verifiedAmountSubunits >= 180000 &&
            (txPlanCode === ps.businessPlanCode ||
              meta.plan === 'business' ||
              meta.plan === 'premium' ||
              matchingPending?.plan === 'business' ||
              verifiedAmountSubunits >= 180000)
              ? 'business'
              : 'standard';

          if (targetUid && store.users[targetUid]) {
            store.users[targetUid].plan = plan;
            store.users[targetUid].subscriptionStatus = 'active';
            delete store.users[targetUid].promoAccessEndsAt;
            if (store.users[targetUid].accountStatus === 'warned' && plan === 'business') {
              store.users[targetUid].accountStatus = 'active';
              store.users[targetUid].lastWarningMessage = '';
            }
            store.users[targetUid].paystackReference = ref;
            store.users[targetUid].stripeCustomerId = `paystack_ref_${ref}`.slice(0, 120);
            store.redeemedTransactions[ref] = {
              uid: targetUid,
              plan,
              redeemedAt: new Date().toISOString(),
            };
          }
          if (matchingPending) {
            delete store.pendingCheckouts[matchingPending.sessionId];
          }
          if (targetUid && store.users[targetUid]) {
            recordUserActivity(store, targetUid, 'subscription_activated', `Abonnement ${plan} activé (Paystack)`, ref, 'settings');
          }
          writeStore(store);
          await flushStoreToCloud(store, targetUid ? [targetUid] : undefined);
        }
      }

      res.json({ received: true });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 1. Analyze CV (Open-Source LLM Chain + Zero-Quota Deterministic NLP Fallback) ---
  app.post('/api/cv/analyze', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        fileName = 'CV_importe.pdf',
        mimeType,
        fileBase64,
        rawText,
        targetRole = '',
        language = 'fr',
      } = req.body || {};

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const extracted = await extractTextFromUpload(fileName, mimeType, fileBase64, rawText);
      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es un auditeur ATS expert et conseiller en employabilité chez EVOLYS.
${langRule}
RÈGLE D'OR ABSOLUE : N'INVENTE JAMAIS aucune information, chiffre, diplôme, entreprise, date ou compétence qui ne figure pas dans le CV fourni.
Retourne EXCLUSIVEMENT un objet JSON valide respectant exactement ces clés :
{
  "extractedText": string,
  "formatScore": integer (somme exacte des 10 pointsEarned),
  "contentScore": integer (0-100),
  "formatVerdict": string,
  "contentVerdict": string,
  "summaryBanner": string,
  "potentialGainPoints": integer (100 - formatScore),
  "radarMetrics": {
    "atsCompatibility": integer,
    "skillRelevance": integer,
    "experienceImpact": integer,
    "quantifiedResults": integer,
    "sectionStructure": integer,
    "readability": integer
  },
  "atsChecks": [
    { "id": "readable_text|email|phone|experience_section|education_section|skills_section|clear_headings|reasonable_length|no_image_text|chronology", "label": string, "pointsEarned": integer, "maxPoints": integer (20,10,6,14,10,12,8,8,6,6), "status": "passed|warning|failed", "finding": string, "explanation": string, "howToFix": string }
  ],
  "contentPassedChecks": [{ "title": string, "detail": string }],
  "contentIssues": [{ "id": string, "title": string, "summary": string, "whyItMatters": string, "fromYourCv": string, "howToImprove": string, "severity": "high|medium" }],
  "quickWins": [{ "id": string, "title": string, "pointsGain": integer, "description": string, "targetSection": string }],
  "lineByLineFeedback": [{ "id": string, "section": string, "originalLine": string, "issue": string, "improvedLine": string, "rationale": string }],
  "structuredCv": {
    "fullName": string, "headline": string, "email": string, "phone": string, "location": string, "links": string[], "summary": string,
    "experiences": [{ "role": string, "company": string, "period": string, "location": string, "bullets": string[] }],
    "education": [{ "degree": string, "school": string, "period": string, "details": string }],
    "skills": string[], "languages": string[], "certifications": string[], "interests": string[], "additionalInfo": string
  }
}`;

      const userPrompt = `${targetRole ? `Poste ciblé : "${targetRole}".\n` : ''}${
        extracted.text
          ? `Contenu texte du CV :\n"""\n${extracted.text.slice(0, 14000)}\n"""`
          : 'Analyse le document CV joint ci-dessus.'
      }`;

      const aiResp = await runResilientJsonAi({
        systemPrompt,
        userPrompt,
        inlinePart: extracted.inlinePart,
      });

      if (extracted.isImageOnly && (!aiResp?.data || !aiResp.data.structuredCv)) {
        res.status(422).json({
          error:
            lang === 'en'
              ? 'This file appears to be a scanned image or image-only PDF with no selectable text. Please export as a text-based PDF/DOCX or paste your CV text.'
              : 'Ce fichier semble être une image ou un PDF scanné sans texte sélectionnable. Exportez votre CV au format PDF texte / DOCX ou utilisez l’onglet « Coller le texte ».',
        });
        return;
      }

      const localBaseline = analyzeCvLocally(extracted.text || '', targetRole, lang);
      const aiData = aiResp?.data && aiResp.data.structuredCv ? aiResp.data : null;

      const parsed = aiData
        ? {
            ...localBaseline,
            ...aiData,
            extractedText:
              String(aiData.extractedText || '').trim() ||
              extracted.text ||
              formatStructuredCvTextServer(aiData.structuredCv),
            atsChecks:
              Array.isArray(aiData.atsChecks) && aiData.atsChecks.length >= 6
                ? aiData.atsChecks
                : localBaseline.atsChecks,
            radarMetrics:
              aiData.radarMetrics && typeof aiData.radarMetrics === 'object'
                ? aiData.radarMetrics
                : localBaseline.radarMetrics,
          }
        : localBaseline;

      const guard = await evaluateCvCommercialAbuse({
        req: req as AuthenticatedRequest,
        action: 'analyze',
        structuredCv: (parsed.structuredCv ?? null) as Record<string, unknown> | null,
        cvText: String(parsed.extractedText || extracted.text || ''),
        targetRole,
        language: lang,
      });
      if (!guard.allowed) {
        res.status(guard.status).json(guard.payload);
        return;
      }

      if (req.authUid) {
        const st = readStore();
        const isPhotoUpload =
          typeof mimeType === 'string' && mimeType.toLowerCase().startsWith('image/');
        recordUserActivity(
          st,
          req.authUid,
          isPhotoUpload ? 'cv_photo' : 'cv_analyze',
          isPhotoUpload
            ? `Analyse photo CV (${parsed.formatScore ?? 0}%)`
            : `Analyse ATS du CV (${parsed.formatScore ?? 0}%)`,
          `${fileName}${targetRole ? ` · ${targetRole}` : ''}`,
          'analysis'
        );
        writeStore(st);
        void flushStoreToCloud(st);
      }

      res.json({
        fileName,
        analyzedAt: new Date().toISOString(),
        ...parsed,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 1B. Create Full ATS CV From Scratch (Text / Guided Form / Q&A) ---
  app.post('/api/cv/create-from-scratch', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        mode = 'form',
        rawText = '',
        formData,
        qaAnswers,
        targetRole = '',
        locality = '',
        language = 'fr',
      } = req.body || {};

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const safeMode: 'text' | 'form' | 'qa' =
        mode === 'text' ? 'text' : mode === 'qa' ? 'qa' : 'form';

      const built = await createCvFromScratchAi({
        mode: safeMode,
        rawText: typeof rawText === 'string' ? rawText : '',
        formData,
        qaAnswers,
        targetRole: String(targetRole || '').trim(),
        locality: String(locality || '').trim(),
        language: lang,
      });

      if (!built.extractedText || built.extractedText.trim().length < 15) {
        res.status(400).json({
          error:
            lang === 'en'
              ? 'Please provide at least your name, target role, or a few details about your background.'
              : 'Renseignez au minimum votre nom, le poste visé ou quelques détails sur votre parcours.',
        });
        return;
      }

      const guard = await evaluateCvCommercialAbuse({
        req: req as AuthenticatedRequest,
        action: 'recreate',
        structuredCv: built.structuredCv as unknown as Record<string, unknown>,
        cvText: built.extractedText,
        targetRole: built.structuredCv.headline || String(targetRole || ''),
        language: lang,
      });
      if (!guard.allowed) {
        res.status(guard.status).json(guard.payload);
        return;
      }

      const analysisBaseline = analyzeCvLocally(
        built.extractedText,
        built.structuredCv.headline || String(targetRole || ''),
        lang
      );
      const analysis = {
        fileName: `CV_${buildSafeRelayFileSlug(built.structuredCv.fullName)}_EVOLYS.pdf`,
        analyzedAt: new Date().toISOString(),
        ...analysisBaseline,
        extractedText: built.extractedText,
        structuredCv: built.structuredCv,
      };
      const recreated = {
        cv: built.structuredCv,
        projectedFormatScore: Math.max(92, Number(analysisBaseline.formatScore || 90)),
        projectedContentScore: Math.max(86, Number(analysisBaseline.contentScore || 84)),
        improvementsSummary:
          lang === 'en'
            ? [
                'Structured into ATS-compliant sections directly from your provided profile',
                'Clear impact phrasing and clean hierarchy ready for PDF export and 1-click applications',
              ]
            : [
                'Structuration complète aux normes ATS à partir de vos informations réelles',
                'Formulation professionnelle prête pour l’export PDF et les candidatures en 1 clic',
              ],
      };

      if (req.authUid) {
        const st = readStore();
        recordUserActivity(
          st,
          req.authUid,
          'cv_create',
          'Création de CV depuis zéro',
          built.structuredCv.headline || built.structuredCv.fullName || String(targetRole || ''),
          'recreate'
        );
        writeStore(st);
        void flushStoreToCloud(st);
      }

      res.json({ analysis, recreated });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 2. Recreate / Improve Entire CV in One Gesture ---
  app.post('/api/cv/recreate', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        extractedText,
        structuredCv,
        acceptedLineRewrites = [],
        targetRole = '',
        tone = 'ats-classic',
        customInstructions = '',
        language = 'fr',
      } = req.body || {};

      if (!extractedText && !structuredCv) {
        res.status(400).json({ error: 'Données du CV manquantes pour la recréation.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const guard = await evaluateCvCommercialAbuse({
        req: req as AuthenticatedRequest,
        action: 'recreate',
        structuredCv,
        cvText: extractedText,
        targetRole,
        language: lang,
      });
      if (!guard.allowed) {
        res.status(guard.status).json(guard.payload);
        return;
      }

      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es le moteur de recréation de CV d'EVOLYS.
${langRule}
RÈGLE CRITIQUE : N'INVENTE JAMAIS aucun diplôme, entreprise, date, certification ni faux chiffre statistique.
Retourne UNIQUEMENT un objet JSON :
{
  "cv": { "fullName": string, "headline": string, "email": string, "phone": string, "location": string, "links": string[], "summary": string, "experiences": [{ "role": string, "company": string, "period": string, "location": string, "bullets": string[] }], "education": [{ "degree": string, "school": string, "period": string, "details": string }], "skills": string[], "languages": string[], "certifications": string[], "interests": string[], "additionalInfo": string },
  "projectedFormatScore": integer,
  "projectedContentScore": integer,
  "improvementsSummary": string[]
}`;

      const userPrompt = `Style: ${tone}. ${targetRole ? `Poste ciblé: ${targetRole}.` : ''} ${customInstructions ? `Consignes: ${customInstructions}.` : ''}
${acceptedLineRewrites.length > 0 ? `Réécritures validées :\n${JSON.stringify(acceptedLineRewrites)}` : ''}
CV original :\n"""\n${extractedText || JSON.stringify(structuredCv)}\n"""`;

      const aiResp = await runResilientJsonAi({ systemPrompt, userPrompt });
      const result =
        aiResp?.data && aiResp.data.cv
          ? aiResp.data
          : recreateCvLocally({
              extractedText: extractedText || '',
              structuredCv,
              acceptedLineRewrites,
              targetRole,
              lang,
            });

      if (req.authUid) {
        const st = readStore();
        recordUserActivity(
          st,
          req.authUid,
          'cv_recreate',
          'Recréation & amélioration complète du CV',
          targetRole || tone,
          'recreate'
        );
        writeStore(st);
        void flushStoreToCloud(st);
      }

      res.json(result);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 2B. Tailor / Re-adapt Entire CV to a Selected or External Job Offer ---
  app.post('/api/cv/tailor-to-offer', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        extractedText,
        structuredCv,
        jobOfferText,
        jobTitle = '',
        company = '',
        tone = 'evolys-modern',
        language = 'fr',
      } = req.body || {};

      if ((!extractedText && !structuredCv) || !jobOfferText) {
        res.status(400).json({ error: 'Le CV et le texte de l’offre sont requis pour l’adaptation.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const guard = await evaluateCvCommercialAbuse({
        req: req as AuthenticatedRequest,
        action: 'tailor',
        structuredCv,
        cvText: extractedText,
        targetRole: jobTitle,
        language: lang,
      });
      if (!guard.allowed) {
        res.status(guard.status).json(guard.payload);
        return;
      }

      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es l'architecte carrière senior d'EVOLYS.
${langRule}
Réadapte ce CV pour le poste "${jobTitle}" chez "${company}" en réorganisant les compétences réelles et reformulant les puces existantes pour l'ATS.
RÈGLE D'OR (ANTI-FABRICATION) : N'INVENTE JAMAIS un diplôme, outil non maîtrisé, entreprise ou faux chiffre.
Retourne UNIQUEMENT un objet JSON :
{
  "cv": { "fullName": string, "headline": string, "email": string, "phone": string, "location": string, "links": string[], "summary": string, "experiences": [{ "role": string, "company": string, "period": string, "location": string, "bullets": string[] }], "education": [{ "degree": string, "school": string, "period": string, "details": string }], "skills": string[], "languages": string[], "certifications": string[], "interests": string[], "additionalInfo": string },
  "projectedFormatScore": integer,
  "projectedContentScore": integer,
  "matchScoreAfterTailoring": integer,
  "improvementsSummary": string[]
}`;

      const userPrompt = `Style: ${tone}\nOffre d'emploi:\n"""\n${jobOfferText}\n"""\n\nCV candidat:\n"""\n${extractedText || JSON.stringify(structuredCv)}\n"""`;

      const aiResp = await runResilientJsonAi({ systemPrompt, userPrompt });
      const parsed =
        aiResp?.data && aiResp.data.cv
          ? aiResp.data
          : recreateCvLocally({
              extractedText: extractedText || '',
              structuredCv,
              jobOfferText,
              company,
              jobTitle,
              lang,
            });

      if (req.authUid) {
        const st = readStore();
        recordUserActivity(
          st,
          req.authUid,
          'cv_tailor',
          `Adaptation du CV pour ${company || 'une offre'}`,
          jobTitle || undefined,
          'tools'
        );
        writeStore(st);
        void flushStoreToCloud(st);
      }

      res.json({
        cv: parsed.cv,
        projectedFormatScore: parsed.projectedFormatScore,
        projectedContentScore: parsed.projectedContentScore,
        improvementsSummary: parsed.improvementsSummary,
        tailoredFor: {
          company: company || 'Offre ciblée',
          jobTitle:
            jobTitle || (parsed.cv as { headline?: string } | undefined)?.headline || 'Poste visé',
          matchScoreAfterTailoring: parsed.matchScoreAfterTailoring,
        },
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 3. Compare CV to a Job Offer ---
  app.post('/api/cv/compare-offer', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        cvText = '',
        structuredCv,
        jobOfferText,
        jobTitle = '',
        company = '',
        language = 'fr',
      } = req.body || {};

      const effectiveCvText =
        String(cvText || '').trim() ||
        (structuredCv ? formatStructuredCvTextServer(structuredCv) : '');

      if (!effectiveCvText || !jobOfferText) {
        res.status(400).json({ error: 'Veuillez fournir le texte du CV et la description de l’offre.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es un expert ATS et recrutement chez EVOLYS.
${langRule}
Retourne UNIQUEMENT un objet JSON :
{
  "matchScore": integer,
  "roleFitSummary": string,
  "matchedKeywords": string[],
  "missingKeywords": string[],
  "exactAdditions": [{ "targetSection": string, "suggestion": string, "reason": string }]
}`;

      const userPrompt = `Poste: ${jobTitle} | Entreprise: ${company}\nOffre:\n"""\n${jobOfferText}\n"""\n\nCV:\n"""\n${effectiveCvText}\n"""`;

      const aiResp = await runResilientJsonAi({ systemPrompt, userPrompt });
      const localMatch = compareOfferLocally(
        effectiveCvText,
        jobOfferText,
        jobTitle,
        company,
        lang,
        structuredCv
      );
      const parsed =
        aiResp?.data &&
        typeof aiResp.data.matchScore === 'number' &&
        Array.isArray(aiResp.data.matchedKeywords)
          ? { ...localMatch, ...aiResp.data }
          : localMatch;

      res.json(parsed);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 4. Company Compatibility (5 Giants) ---
  app.post('/api/cv/company-compatibility', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        cvText = '',
        structuredCv,
        targetRole = '',
        companies = ['Google', 'Microsoft', 'Orange', 'Deloitte', 'Société Générale'],
        language = 'fr',
      } = req.body || {};

      const effectiveCvText =
        String(cvText || '').trim() ||
        (structuredCv ? formatStructuredCvTextServer(structuredCv) : '');

      if (!effectiveCvText) {
        res.status(400).json({ error: 'CV requis pour évaluer la compatibilité entreprise.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es un recruteur senior chez EVOLYS.
${langRule}
Évalue la compatibilité du CV face à : ${companies.join(', ')}.
Retourne UNIQUEMENT un objet JSON :
{
  "overallReadiness": string,
  "companies": [{ "company": string, "sector": string, "compatibilityScore": integer, "verdict": string, "keyStrengths": string[], "priorityGaps": string[] }]
}`;

      const userPrompt = `${targetRole ? `Poste ciblé : ${targetRole}\n` : ''}CV :\n"""\n${effectiveCvText}\n"""`;

      const aiResp = await runResilientJsonAi({ systemPrompt, userPrompt });
      const parsed =
        aiResp?.data && Array.isArray(aiResp.data.companies) && aiResp.data.companies.length > 0
          ? aiResp.data
          : companyCompatibilityLocally(effectiveCvText, targetRole, companies, lang, structuredCv);

      res.json(parsed);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 5. Tailored Cover Letter ---
  app.post('/api/cv/cover-letter', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        cvText = '',
        structuredCv,
        jobOfferText = '',
        companyName = '',
        jobTitle = '',
        tone = 'professionnel',
        language = 'fr',
      } = req.body || {};

      const effectiveCvText =
        String(cvText || '').trim() ||
        (structuredCv ? formatStructuredCvTextServer(structuredCv) : '');

      if (!effectiveCvText) {
        res.status(400).json({ error: 'Le CV est requis pour générer une lettre de motivation.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const guard = await evaluateCvCommercialAbuse({
        req: req as AuthenticatedRequest,
        action: 'cover_letter',
        structuredCv,
        cvText: effectiveCvText,
        targetRole: jobTitle,
        language: lang,
      });
      if (!guard.allowed) {
        res.status(guard.status).json(guard.payload);
        return;
      }

      const langRule = getLanguageDirective(lang);

      const toneNorm = String(tone || 'professionnel').toLowerCase();
      const toneStyleRule =
        toneNorm.includes('dyn')
          ? 'Style demandé : DYNAMIQUE & PUNCHY — phrases énergiques, accroche orientée impact immédiat dès la première semaine, verbes d’action forts.'
          : toneNorm.includes('sob')
            ? 'Style demandé : SOBRE & CONCIS — phrases courtes, directes, factuelles, sans formules ampoulées ni blabla.'
            : 'Style demandé : PROFESSIONNEL & STRUCTURÉ — posture posée, vocabulaire précis, argumentation claire et courtoise.';

      const systemPrompt = `Tu es un expert en rédaction de candidatures chez EVOLYS.
${langRule}
${toneStyleRule}
Rédige une lettre de motivation en utilisant UNIQUEMENT les faits réels du CV. N'invente rien.
Retourne UNIQUEMENT un objet JSON :
{ "subject": string, "greeting": string, "paragraphs": string[], "closing": string, "fullText": string }`;

      const userPrompt = `Ton choisi : ${tone} | Entreprise : ${companyName || 'Non précisée'} | Poste : ${jobTitle || 'Non précisé'}
${jobOfferText ? `Offre:\n"""\n${jobOfferText}\n"""\n` : ''}CV:\n"""\n${effectiveCvText}\n"""`;

      const aiResp = await runResilientJsonAi({ systemPrompt, userPrompt, temperature: 0.72 });
      const parsed =
        aiResp?.data && typeof aiResp.data.fullText === 'string' && aiResp.data.fullText.trim()
          ? aiResp.data
          : coverLetterLocally({
              cvText: effectiveCvText,
              structuredCv,
              jobOfferText,
              companyName,
              jobTitle,
              tone,
              lang,
            });

      if (req.authUid) {
        const st = readStore();
        recordUserActivity(
          st,
          req.authUid,
          'cover_letter',
          `Lettre de motivation générée (${companyName || 'Entreprise'})`,
          jobTitle || undefined,
          'tools'
        );
        writeStore(st);
        void flushStoreToCloud(st);
      }

      res.json(parsed);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 6. Personalized Interview Prep + STAR Breakdown ---
  app.post('/api/cv/interview-prep', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        cvText = '',
        structuredCv,
        targetRole = '',
        jobOfferText = '',
        language = 'fr',
      } = req.body || {};

      const effectiveCvText =
        String(cvText || '').trim() ||
        (structuredCv ? formatStructuredCvTextServer(structuredCv) : '');

      if (!effectiveCvText) {
        res.status(400).json({ error: 'Le CV est requis pour préparer l’entretien.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const langRule = getLanguageDirective(lang);

      const systemPrompt = `Tu es un coach d'entretien senior chez EVOLYS.
${langRule}
Génère 6 questions personnalisées basées uniquement sur le CV réel et l'offre cible, avec réponses méthode STAR.
Retourne UNIQUEMENT un objet JSON :
{
  "focusSummary": string,
  "questions": [{ "id": string, "category": string, "question": string, "whyRecruiterAsks": string, "starAnswerGuide": string, "starBreakdown": { "situation": string, "task": string, "action": string, "result": string } }]
}`;

      const userPrompt = `${targetRole ? `Poste ciblé: ${targetRole}\n` : ''}${jobOfferText ? `Offre:\n"""\n${jobOfferText}\n"""\n` : ''}CV:\n"""\n${effectiveCvText}\n"""`;

      const aiResp = await runResilientJsonAi({ systemPrompt, userPrompt });
      const localPrep = interviewPrepLocally({
        cvText: effectiveCvText,
        structuredCv,
        targetRole,
        jobOfferText,
        lang,
      });
      const parsed =
        aiResp?.data && Array.isArray(aiResp.data.questions) && aiResp.data.questions.length > 0
          ? aiResp.data
          : localPrep;

      res.json(parsed);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 7. Localized Live Job Feed Prioritizing CV Profile & Discovered Local Portals (>= 50 offers) ---
  app.post('/api/jobs/search', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        query = 'emploi',
        locality = "Côte d'Ivoire",
        targetRole = '',
        cvHeadline = '',
        skills = [],
        structuredCv = null,
        language = 'fr',
      } = req.body || {};

      const cvObj =
        structuredCv && typeof structuredCv === 'object'
          ? (structuredCv as Partial<StructuredCvData>)
          : null;

      const cleanTargetRole = String(targetRole || '').trim();
      const cleanHeadline = String(cvHeadline || cvObj?.headline || '').trim();
      const mergedSkills = Array.isArray(skills) && skills.length > 0
        ? skills
        : Array.isArray(cvObj?.skills)
          ? cvObj.skills
          : [];
      const cleanSkills = mergedSkills
        .map((s) => String(s || '').trim())
        .filter(Boolean)
        .slice(0, 20);
      const cleanQuery =
        String(query || '').trim() || cleanTargetRole || cleanHeadline || 'emploi';
      const cleanLocality = String(locality || cvObj?.location || '').trim() || "Côte d'Ivoire";
      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';

      const profileContext = {
        targetRole: cleanTargetRole,
        cvHeadline: cleanHeadline,
        skills: cleanSkills,
        summary: cvObj?.summary ? String(cvObj.summary).slice(0, 800) : '',
        experiences: Array.isArray(cvObj?.experiences)
          ? cvObj.experiences.slice(0, 5).map((e) => ({
              role: String(e?.role || '').trim(),
              company: String(e?.company || '').trim(),
              period: String(e?.period || '').trim(),
              location: String(e?.location || '').trim(),
              bullets: Array.isArray(e?.bullets)
                ? e.bullets.slice(0, 3).map((b) => String(b || '').trim())
                : [],
            }))
          : [],
        education: Array.isArray(cvObj?.education)
          ? cvObj.education.slice(0, 3).map((e) => ({
              degree: String(e?.degree || '').trim(),
              school: String(e?.school || '').trim(),
            }))
          : [],
        certifications: Array.isArray(cvObj?.certifications)
          ? cvObj.certifications.slice(0, 8).map((c) => String(c || '').trim())
          : [],
        languages: Array.isArray(cvObj?.languages)
          ? cvObj.languages.slice(0, 6).map((l) => String(l || '').trim())
          : [],
        cvLocality: cvObj?.location ? String(cvObj.location).trim() : '',
      };

      const pipelineRes = await searchLocalizedJobsPipeline({
        query: cleanQuery,
        locality: cleanLocality,
        lang,
        profileContext,
      });

      // Save discovered contacts/offers directly to Admin contact list
      try {
        const searcherUid = resolveOptionalAuthUid(req as AuthenticatedRequest);
        const store = readStore();
        const searcherUser = searcherUid ? store.users[searcherUid] : undefined;
        let savedAny = false;
        for (const job of pipelineRes.jobs) {
          const saved = upsertDiscoveredJobContact(store, {
            companyName: job.company,
            email: job.contactEmail,
            phone: job.contactPhone,
            contactInfo: job.contactInfo,
            jobTitle: job.title,
            jobUrl: job.url,
            locality: job.location || cleanLocality,
            portalSource: job.source,
            source: 'ai_job_search',
            user: searcherUser,
          });
          if (saved) savedAny = true;
        }
        if (searcherUid) {
          recordUserActivity(
            store,
            searcherUid,
            'job_search',
            `Recherche d’offres IA (${cleanLocality})`,
            cleanQuery,
            'tools'
          );
          savedAny = true;
        }
        if (savedAny) {
          writeStore(store);
          void flushStoreToCloud(store);
          emitAdminEvent('admin_contacts_update', { count: pipelineRes.jobs.length });
        }
      } catch {
        // Non-blocking harvesting
      }

      res.json(pipelineRes);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 8. Parse External Job Posting URL ---
  app.post('/api/jobs/parse-url', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { url, language = 'fr' } = req.body || {};
      if (!url || typeof url !== 'string') {
        res.status(400).json({ error: 'Veuillez coller le lien URL d’une offre d’emploi.' });
        return;
      }

      const safeUrl = await validateSafeExternalUrlAsync(url);
      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';

      let scraped: {
        title: string;
        company: string;
        location: string;
        description: string;
        contactEmail?: string;
        contactPhone?: string;
        contactInfo?: string;
      } = { title: '', company: '', location: '', description: '' };
      try {
        scraped = await scrapeExternalOfferHtml(safeUrl);
      } catch (err) {
        console.warn('[EVOLYS URL Scrape]', err instanceof Error ? err.message : err);
      }

      if (scraped.description.trim().length < 60) {
        const groundedOffer = await extractExternalOfferWithUrlContext(safeUrl, lang);
        if (groundedOffer && (groundedOffer.description || groundedOffer.title)) {
          scraped = {
            title: groundedOffer.title || scraped.title,
            company: groundedOffer.company || scraped.company,
            location: groundedOffer.location || scraped.location,
            description: groundedOffer.description || scraped.description,
            contactEmail: groundedOffer.contactEmail || scraped.contactEmail,
            contactPhone: groundedOffer.contactPhone || scraped.contactPhone,
            contactInfo: groundedOffer.contactInfo || scraped.contactInfo,
          };
        }
      }

      const aiResp = scraped.description
        ? await runResilientJsonAi({
            systemPrompt: `${getLanguageDirective(lang)}
Extrais les informations structurées de cette offre d'emploi web, y compris les coordonnées de contact éventuelles du recruteur, et retourne UNIQUEMENT un objet JSON :
{ "jobTitle": string, "company": string, "location": string, "description": string, "contactEmail": string, "contactPhone": string, "contactInfo": string }`,
            userPrompt: `URL: ${safeUrl}\nTitre détecté: ${scraped.title}\nEntreprise: ${scraped.company}\nLieu: ${scraped.location}\nEmail détecté: ${scraped.contactEmail || ''}\nTéléphone détecté: ${scraped.contactPhone || ''}\nContenu extrait:\n${scraped.description}`,
          })
        : null;

      const aiEmailRaw =
        aiResp?.data?.contactEmail && isValidEmailAddress(String(aiResp.data.contactEmail).trim())
          ? String(aiResp.data.contactEmail).trim()
          : '';
      const aiEmail = aiEmailRaw && !isPortalEmailAddress(aiEmailRaw, safeUrl) ? aiEmailRaw : '';
      const scrapedEmailClean =
        scraped.contactEmail && !isPortalEmailAddress(scraped.contactEmail, safeUrl)
          ? scraped.contactEmail
          : '';
      const resolvedContactEmail = scrapedEmailClean || aiEmail || undefined;
      const resolvedContactPhone =
        scraped.contactPhone ||
        (aiResp?.data?.contactPhone ? String(aiResp.data.contactPhone).trim().slice(0, 60) : '') ||
        undefined;
      const resolvedContactInfo =
        scraped.contactInfo ||
        (aiResp?.data?.contactInfo ? String(aiResp.data.contactInfo).trim().slice(0, 240) : '') ||
        ([resolvedContactEmail, resolvedContactPhone].filter(Boolean).join(' · ') || undefined);

      const resolvedJobTitle = String(aiResp?.data?.jobTitle || scraped.title || '');
      const resolvedDescription = String(aiResp?.data?.description || scraped.description || '');
      const resolvedCompany = sanitizeEmployerCompanyName({
        rawCompany: String(aiResp?.data?.company || scraped.company || ''),
        title: resolvedJobTitle,
        description: resolvedDescription,
        jobUrl: safeUrl,
      });

      const resolvedLocation = String(aiResp?.data?.location || scraped.location || '');

      try {
        const parserUid = resolveOptionalAuthUid(req as AuthenticatedRequest);
        const store = readStore();
        const parserUser = parserUid ? store.users[parserUid] : undefined;
        const saved = upsertDiscoveredJobContact(store, {
          companyName: resolvedCompany || 'Entreprise',
          email: resolvedContactEmail,
          phone: resolvedContactPhone,
          contactInfo: resolvedContactInfo,
          jobTitle: resolvedJobTitle,
          jobUrl: safeUrl,
          locality: resolvedLocation,
          source: 'url_parse',
          user: parserUser,
          action: parserUser ? 'viewed' : undefined,
        });
        if (saved) {
          writeStore(store);
          emitAdminEvent('admin_contacts_update', { contactId: saved.id });
        }
      } catch {
        // Non-blocking harvesting
      }

      res.json({
        jobTitle: resolvedJobTitle,
        company: resolvedCompany,
        location: resolvedLocation,
        description: resolvedDescription,
        contactEmail: resolvedContactEmail,
        contactPhone: resolvedContactPhone,
        contactInfo: resolvedContactInfo,
        sourceUrl: safeUrl,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // Track user viewing or applying on an AI-discovered offer contact in real time
  app.post('/api/jobs/track', (req: AuthenticatedRequest, res: Response) => {
    try {
      const uid = resolveOptionalAuthUid(req);
      const b = req.body || {};
      const action: 'viewed' | 'applied' = b.action === 'applied' ? 'applied' : 'viewed';
      const companyName = String(b.companyName || b.company || '').trim().slice(0, 140);
      const email = b.email ? sanitizeEmailHeader(b.email).slice(0, 200) : '';
      const phone = b.phone ? String(b.phone).trim().slice(0, 60) : '';
      const contactInfo = b.contactInfo ? String(b.contactInfo).trim().slice(0, 240) : '';
      const jobTitle = String(b.jobTitle || '').trim().slice(0, 160);
      const jobUrl = b.jobUrl ? String(b.jobUrl).trim().slice(0, 400) : '';
      const locality = b.locality ? String(b.locality).trim().slice(0, 120) : '';
      const portalSource = b.portalSource ? String(b.portalSource).trim().slice(0, 100) : '';

      const store = readStore();
      const user = uid ? store.users[uid] : undefined;
      const saved = upsertDiscoveredJobContact(store, {
        companyName: companyName || 'Entreprise',
        email,
        phone,
        contactInfo,
        jobTitle,
        jobUrl,
        locality,
        portalSource,
        source: 'ai_job_search',
        user,
        action: user ? action : undefined,
      });

      if (saved) {
        writeStore(store);
        emitAdminEvent('admin_contacts_update', {
          contactId: saved.id,
          action,
          uid,
        });
      }

      res.json({ ok: true, contact: saved });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- 9. LinkedIn Profile Import (Zero-Config URL/Search + Optional OAuth 2.0) ---
  app.post('/api/linkedin/import-url', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { profileUrl = '', language = 'fr' } = req.body || {};
      if (!profileUrl || typeof profileUrl !== 'string') {
        res.status(400).json({
          error: 'Veuillez coller l’adresse de votre profil LinkedIn (ex : https://www.linkedin.com/in/nom).',
        });
        return;
      }
      const safeUrl = await validateSafeExternalUrlAsync(profileUrl);
      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const result = await extractLinkedInPublicProfile(safeUrl, lang);
      res.json(result);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- TEMPORARY PUBLIC ATS SHARE LINKS (7-day signed snapshot, zero sensitive PII) ---
  app.post('/api/share/ats', requireActiveSubscription, (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body || {};
      const formatScore = Number(body.formatScore);
      const contentScore = Number(body.contentScore);
      if (Number.isNaN(formatScore) || Number.isNaN(contentScore)) {
        res.status(400).json({ error: 'Scores ATS invalides pour le partage.' });
        return;
      }

      const sanitizedPayload = {
        fileName: String(body.fileName || 'CV.pdf').slice(0, 120),
        candidateLabel: String(body.candidateLabel || 'Profil Candidat').slice(0, 80),
        targetRole: String(body.targetRole || '').slice(0, 120),
        analyzedAt: String(body.analyzedAt || new Date().toISOString()).slice(0, 40),
        language: body.language === 'en' ? 'en' : 'fr',
        formatScore: Math.max(0, Math.min(100, Math.round(formatScore))),
        contentScore: Math.max(0, Math.min(100, Math.round(contentScore))),
        formatVerdict: String(body.formatVerdict || '').slice(0, 60),
        contentVerdict: String(body.contentVerdict || '').slice(0, 60),
        summaryBanner: String(body.summaryBanner || '').slice(0, 320),
        potentialGainPoints: Math.max(0, Math.min(100, Number(body.potentialGainPoints || 0))),
        radarData: Array.isArray(body.radarData)
          ? body.radarData.slice(0, 8).map((r: Record<string, unknown>) => ({
              axis: String(r?.axis || '').slice(0, 40),
              score: Math.max(0, Math.min(100, Number(r?.score || 0))),
              target: Math.max(0, Math.min(100, Number(r?.target || 85))),
            }))
          : [],
        atsChecks: Array.isArray(body.atsChecks)
          ? body.atsChecks.slice(0, 12).map((c: Record<string, unknown>) => ({
              id: String(c?.id || '').slice(0, 40),
              label: String(c?.label || '').slice(0, 80),
              status: c?.status === 'passed' || c?.status === 'warning' ? c.status : 'failed',
              pointsEarned: Number(c?.pointsEarned || 0),
              maxPoints: Number(c?.maxPoints || 10),
            }))
          : [],
        missingKeywords: Array.isArray(body.missingKeywords)
          ? body.missingKeywords.slice(0, 15).map((k: unknown) => String(k || '').slice(0, 50))
          : [],
        quickWins: Array.isArray(body.quickWins)
          ? body.quickWins.slice(0, 5).map((q: Record<string, unknown>) => ({
              title: String(q?.title || '').slice(0, 100),
              pointsGain: Number(q?.pointsGain || 0),
            }))
          : [],
      };

      const ttlDays = Number(body.ttlDays || 7);
      const { token, expiresAt } = signSharePayload(sanitizedPayload, ttlDays);
      res.json({
        shareToken: token,
        expiresAt,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/share/ats/:token', (req: Request, res: Response) => {
    try {
      const rawToken = String(req.params.token || '');
      if (!rawToken) {
        res.status(400).json({ error: 'Jeton de partage manquant.' });
        return;
      }
      const verified = verifyShareToken(rawToken);
      if (verified.expired) {
        res.status(410).json({ error: 'Ce lien public temporaire a expiré.' });
        return;
      }
      if (!verified.valid || !verified.data) {
        res.status(404).json({ error: 'Lien de partage ATS invalide ou introuvable.' });
        return;
      }
      res.json({
        share: verified.data,
        expiresAt: verified.expiresAt,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/linkedin/status', (req: Request, res: Response) => {
    const li = getLinkedInConfig();
    const origin = resolveAppOrigin(
      req,
      typeof req.query.origin === 'string' ? req.query.origin : undefined
    );
    res.json({
      configured: li.configured,
      clientIdConfigured: Boolean(li.clientId),
      secretConfigured: Boolean(li.clientSecret),
      clientId: li.clientId,
      scopes: ['openid', 'profile', 'email'],
      redirectUri: `${origin}/api/linkedin/callback`,
    });
  });

  app.get('/api/linkedin/auth-url', (req: Request, res: Response) => {
    try {
      const li = getLinkedInConfig();
      const clientOrigin =
        typeof req.query.origin === 'string' ? req.query.origin : undefined;
      const mode: 'popup' | 'redirect' =
        req.query.mode === 'redirect' ? 'redirect' : 'popup';
      const appOrigin = resolveAppOrigin(req, clientOrigin);
      const redirectUri = `${appOrigin}/api/linkedin/callback`;

      if (!li.configured) {
        res.status(200).json({
          configured: false,
          clientIdConfigured: Boolean(li.clientId),
          secretConfigured: Boolean(li.clientSecret),
          redirectUri,
          error:
            'Utilisez l’importation directe par lien LinkedIn (linkedin.com/in/...) ou votre PDF LinkedIn (Plus → Enregistrer au format PDF). Pour activer OAuth, ajoutez LINKEDIN_CLIENT_SECRET sur le serveur.',
        });
        return;
      }

      const state = signLinkedInState({
        origin: appOrigin,
        redirectUri,
        nonce: crypto.randomBytes(12).toString('hex'),
        mode,
      });

      const params = new URLSearchParams({
        response_type: 'code',
        client_id: li.clientId,
        redirect_uri: redirectUri,
        state,
        scope: 'openid profile email',
      });

      res.json({
        configured: true,
        redirectUri,
        url: `https://www.linkedin.com/oauth/v2/authorization?${params.toString()}`,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/linkedin/redeem-token', (req: Request, res: Response) => {
    try {
      const { token = '' } = req.body || {};
      const profile = verifyLinkedInProfileToken(String(token));
      if (!profile) {
        res.status(400).json({ error: 'Jeton de profil LinkedIn expiré ou invalide.' });
        return;
      }
      res.json({ profile });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get(
    [
      '/api/linkedin/callback',
      '/api/linkedin/callback/',
      '/auth/linkedin/callback',
      '/auth/linkedin/callback/',
    ],
    async (req: Request, res: Response) => {
      const stateRaw = typeof req.query.state === 'string' ? req.query.state : '';
      const parsedState = stateRaw ? verifyLinkedInState(stateRaw) : null;
      const targetOrigin = parsedState?.origin || resolveAppOrigin(req);
      const isRedirectMode = parsedState?.mode === 'redirect';

      const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
      const oauthDesc =
        typeof req.query.error_description === 'string' ? req.query.error_description : '';
      if (oauthError) {
        if (isRedirectMode) {
          res.redirect(
            `${targetOrigin}/?linkedin_oauth_error=${encodeURIComponent(
              oauthDesc || oauthError || 'Connexion LinkedIn annulée.'
            )}`
          );
          return;
        }
        res
          .status(400)
          .send(
            renderOAuthPopupHtml(
              {
                type: 'LINKEDIN_OAUTH_ERROR',
                error: oauthDesc || oauthError || 'Connexion LinkedIn annulée.',
              },
              targetOrigin,
              'Connexion LinkedIn interrompue',
              oauthDesc || 'L’autorisation LinkedIn n’a pas abouti.',
              `${targetOrigin}/?linkedin_oauth_error=${encodeURIComponent(
                oauthDesc || oauthError || 'Connexion LinkedIn annulée.'
              )}`
            )
          );
        return;
      }

      const code = typeof req.query.code === 'string' ? req.query.code : '';
      if (!code || !parsedState) {
        if (isRedirectMode) {
          res.redirect(
            `${targetOrigin}/?linkedin_oauth_error=${encodeURIComponent(
              'Paramètres OAuth LinkedIn invalides ou expirés.'
            )}`
          );
          return;
        }
        res
          .status(400)
          .send(
            renderOAuthPopupHtml(
              {
                type: 'LINKEDIN_OAUTH_ERROR',
                error: 'Paramètres OAuth LinkedIn invalides ou expirés. Veuillez réessayer.',
              },
              targetOrigin,
              'Session OAuth invalide',
              'Le jeton de sécurité LinkedIn a expiré. Fermez et relancez la connexion.',
              `${targetOrigin}/?linkedin_oauth_error=${encodeURIComponent(
                'Paramètres OAuth LinkedIn invalides ou expirés.'
              )}`
            )
          );
        return;
      }

      const li = getLinkedInConfig();
      if (!li.configured) {
        res
          .status(503)
          .send(
            renderOAuthPopupHtml(
              {
                type: 'LINKEDIN_OAUTH_ERROR',
                error: 'LINKEDIN_CLIENT_ID / LINKEDIN_CLIENT_SECRET manquants sur le serveur.',
              },
              targetOrigin,
              'Configuration LinkedIn manquante',
              'Ajoutez LINKEDIN_CLIENT_ID et LINKEDIN_CLIENT_SECRET sur le serveur.'
            )
          );
        return;
      }

      try {
        const tokenBody = new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: parsedState.redirectUri,
          client_id: li.clientId,
          client_secret: li.clientSecret,
        });

        const tokenResp = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: tokenBody.toString(),
        });

        const tokenJson = (await tokenResp.json().catch(() => ({}))) as {
          access_token?: string;
          error?: string;
          error_description?: string;
        };

        if (!tokenResp.ok || !tokenJson.access_token) {
          throw new Error(
            tokenJson.error_description ||
              tokenJson.error ||
              'Échec de l’échange du code OAuth LinkedIn.'
          );
        }

        const profileResp = await fetch('https://api.linkedin.com/v2/userinfo', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${tokenJson.access_token}`,
          },
        });

        const userinfo = (await profileResp.json().catch(() => ({}))) as {
          sub?: string;
          name?: string;
          given_name?: string;
          family_name?: string;
          email?: string;
          email_verified?: boolean;
          picture?: string;
          locale?: string | { country?: string; language?: string };
        };

        if (!profileResp.ok || !userinfo.sub) {
          throw new Error('Impossible de lire le profil LinkedIn (/v2/userinfo).');
        }

        const localeCountry =
          typeof userinfo.locale === 'string'
            ? userinfo.locale
            : userinfo.locale?.country || '';

        const profile = {
          sub: String(userinfo.sub),
          fullName: String(
            userinfo.name ||
              `${userinfo.given_name || ''} ${userinfo.family_name || ''}`.trim() ||
              'Candidat LinkedIn'
          ),
          givenName: String(userinfo.given_name || ''),
          familyName: String(userinfo.family_name || ''),
          email: String(userinfo.email || ''),
          picture: String(userinfo.picture || ''),
          locale: localeCountry,
        };

        const profileToken = signLinkedInProfileToken(profile);
        const redirectTarget = `${parsedState.origin}/?linkedin_profile_token=${encodeURIComponent(
          profileToken
        )}`;

        if (isRedirectMode) {
          res.redirect(redirectTarget);
          return;
        }

        res
          .status(200)
          .send(
            renderOAuthPopupHtml(
              { type: 'LINKEDIN_OAUTH_SUCCESS', profile },
              parsedState.origin,
              'Profil LinkedIn connecté',
              `Bienvenue ${profile.fullName}. Vos données sont importées dans EVOLYS.`,
              redirectTarget
            )
          );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Erreur lors de la récupération du profil LinkedIn.';
        if (isRedirectMode) {
          res.redirect(`${parsedState.origin}/?linkedin_oauth_error=${encodeURIComponent(msg)}`);
          return;
        }
        res
          .status(500)
          .send(
            renderOAuthPopupHtml(
              { type: 'LINKEDIN_OAUTH_ERROR', error: msg },
              parsedState.origin,
              'Erreur LinkedIn',
              msg,
              `${parsedState.origin}/?linkedin_oauth_error=${encodeURIComponent(msg)}`
            )
          );
      }
    }
  );

  // --- PROFILE EDITING & SMART ANTI-OVERWRITE ---
  app.put('/api/profile', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const user = store.users[req.authUid!];
      if (!user) {
        res.status(404).json({ error: 'Compte utilisateur introuvable.' });
        return;
      }

      const body = req.body || {};
      if (typeof body.firstName === 'string' && body.firstName.trim()) {
        user.firstName = body.firstName.trim().slice(0, 100);
      }
      if (typeof body.lastName === 'string' && body.lastName.trim()) {
        user.lastName = body.lastName.trim().slice(0, 100);
      }
      if (typeof body.email === 'string') {
        const nextEmail = body.email.trim().slice(0, 200);
        const nextLower = nextEmail.toLowerCase();
        if (nextLower && isAdminEmail(nextLower) && user.email.toLowerCase() !== nextLower) {
          res.status(403).json({
            error: 'Cette adresse e-mail administrateur ne peut pas être revendiquée par modification de profil.',
          });
          return;
        }
        user.email = nextEmail;
      }
      if (typeof body.phone === 'string') {
        user.phone = body.phone.trim().slice(0, 40);
      }
      if (typeof body.locality === 'string' && body.locality.trim()) {
        user.locality = body.locality.trim().slice(0, 120);
      }
      if (typeof body.targetRole === 'string') {
        user.targetRole = body.targetRole.trim().slice(0, 140);
      }
      if (typeof body.headline === 'string') {
        user.headline = body.headline.trim().slice(0, 160);
      }
      if (body.photoDataUrl !== undefined) {
        user.photoDataUrl = validatePhotoDataUrl(body.photoDataUrl);
      }
      if (typeof body.profileLocked === 'boolean') {
        user.profileLocked = body.profileLocked;
      } else {
        user.profileLocked = true;
      }

      store.users[user.uid] = user;
      writeStore(store);
      await flushStoreToCloud(store);

      emitAdminEvent('admin_users_update', { uid: user.uid });

      const newToken = signAuthToken(user);
      setSessionCookie(req, res, newToken);
      res.json({
        user: sanitizeUserResponse(user),
        token: newToken,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- REAL-TIME SSE STREAM (Supports Bearer/Cookie OR Signed Ticket Query for EventSource) ---
  app.post('/api/events/ticket', requireBearerAuth, (req: AuthenticatedRequest, res: Response) => {
    const store = readStore();
    const user = req.authUid ? store.users[req.authUid] : undefined;
    const userIsAdmin =
      isAdminEmail(user?.email) || isAdminEmail(user?.identifierKey) || isAdminEmail(req.authProfile?.email);
    const ticket = signSseTicket(req.authUid!, userIsAdmin);
    res.json({ ticket, isAdmin: userIsAdmin });
  });

  app.get('/api/events/stream', (req: AuthenticatedRequest, res: Response) => {
    const ticketParam = typeof req.query.ticket === 'string' ? req.query.ticket : '';
    let authUid: string | undefined;
    let userIsAdmin = false;

    if (ticketParam) {
      const verifiedTicket = verifySseTicket(ticketParam);
      if (!verifiedTicket) {
        res.status(401).json({ error: 'Ticket temps réel invalide ou expiré.' });
        return;
      }
      authUid = verifiedTicket.uid;
      userIsAdmin = verifiedTicket.isAdmin;
    } else {
      const { token } = extractRequestToken(req);
      const decoded = token ? verifyAuthToken(token) : null;
      if (!decoded) {
        res.status(401).json({ error: 'Authentification requise.' });
        return;
      }
      const store = readStore();
      const user = store.users[decoded.uid];
      if (user?.accountStatus === 'deleted' || user?.accountStatus === 'suspended') {
        res.status(403).json({ error: 'Compte suspendu ou supprimé.' });
        return;
      }
      authUid = decoded.uid;
      userIsAdmin =
        isAdminEmail(user?.email) ||
        isAdminEmail(user?.identifierKey) ||
        isAdminEmail(decoded.profile?.email);
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const safeWrite = (chunk: string) => {
      if (res.writableEnded || res.destroyed) return;
      try {
        res.write(chunk);
      } catch {
        cleanup();
      }
    };

    const sendEvent = (type: string, data: unknown) => {
      safeWrite(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const listener = (payload: {
      targetUid?: string;
      targetRole?: string;
      type: string;
      data: unknown;
    }) => {
      if (payload.targetUid && payload.targetUid === authUid) {
        sendEvent(payload.type, payload.data);
      } else if (payload.targetRole === 'admin' && userIsAdmin) {
        sendEvent(payload.type, payload.data);
      }
    };

    const keepAlive = setInterval(() => {
      safeWrite(': ping\n\n');
    }, 20000);
    keepAlive.unref?.();

    let cleaned = false;
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      clearInterval(keepAlive);
      realtimeBus.off('event', listener);
    }

    realtimeBus.on('event', listener);
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);

    sendEvent('connected', { ok: true, uid: authUid, isAdmin: userIsAdmin });
  });

  // --- SMART AI NOTIFICATIONS ---
  app.get('/api/notifications', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      await processDueQueuedApplications(resolveAppOrigin(req));
      const store = readStore();
      const uid = req.authUid!;
      const rawList = Array.isArray(store.notifications[uid]) ? store.notifications[uid] : [];
      const cutoffMs = Date.now() - NOTIFICATION_RETENTION_MS;
      const list = rawList.filter((n) => {
        const ts = n?.createdAt ? new Date(n.createdAt).getTime() : 0;
        return Number.isFinite(ts) && ts >= cutoffMs;
      });
      if (list.length !== rawList.length) {
        store.notifications[uid] = list;
        writeStore(store);
      }

      const unreadCount = list.filter((n) => !n.read).length;
      res.json({ notifications: list, unreadCount });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/notifications/read', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const { id, all } = req.body || {};
      const store = readStore();
      const list = Array.isArray(store.notifications[req.authUid!])
        ? store.notifications[req.authUid!]
        : [];
      for (const item of list) {
        if (all || (id && item.id === String(id))) {
          item.read = true;
        }
      }
      store.notifications[req.authUid!] = list;
      writeStore(store);
      await flushStoreToCloud(store);
      res.json({ ok: true, unreadCount: list.filter((n) => !n.read).length });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.delete('/api/notifications/:id', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const notifId = String(req.params.id || '').trim();
      const store = readStore();
      const uid = req.authUid!;
      const list = Array.isArray(store.notifications[uid]) ? store.notifications[uid] : [];
      const nextList = list.filter((n) => n.id !== notifId);
      store.notifications[uid] = nextList;
      writeStore(store);
      await flushStoreToCloud(store);
      res.json({ ok: true, notifications: nextList, unreadCount: nextList.filter((n) => !n.read).length });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.delete('/api/notifications', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      store.notifications[uid] = [];
      writeStore(store);
      await flushStoreToCloud(store);
      res.json({ ok: true, notifications: [], unreadCount: 0 });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/notifications/ai-tip', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      const ws = store.workspaces[uid];
      const { targetRole = user?.targetRole || '', locality = user?.locality || "Côte d'Ivoire", language = 'fr' } =
        req.body || {};

      let title = `Conseil Carrière · ${locality}`;
      let body = `Ciblez les postes « ${targetRole || 'votre métier'} » disponibles dans ${locality} et postulez en un clic avec votre dossier optimisé EVOLYS.`;

      try {
        const aiResp = await runResilientJsonAi({
          systemPrompt: `Tu es le coach carrière IA d'EVOLYS. Génère une notification push courte, motivante et hyper pratique (2 phrases max) pour le candidat selon son pays et poste visé.
Retourne UNIQUEMENT : { "title": string, "body": string }`,
          userPrompt: `Prénom: ${user?.firstName || 'Candidat'}, Pays: ${locality}, Poste visé: ${targetRole || 'Non précisé'}, Nombre de CV: ${ws?.cvs?.length || 0}, Candidatures: ${ws?.applications?.length || 0}, Langue: ${language}`,
        });
        if (aiResp?.data && typeof aiResp.data.title === 'string' && typeof aiResp.data.body === 'string') {
          title = aiResp.data.title.trim().slice(0, 120);
          body = aiResp.data.body.trim().slice(0, 320);
        }
      } catch {
        // Use fallback smart tip
      }

      const created = pushNotificationInStore(store, uid, {
        title,
        body,
        category: 'coach',
        actionView: 'tools',
      });
      writeStore(store);
      await flushStoreToCloud(store);
      res.json({ notification: created });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/notifications/push-public-key', async (_req: Request, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const { keys, generatedNow } = getOrCreateVapidKeys(store);
      if (generatedNow) {
        await flushStoreToCloud(store);
      }
      res.json({ publicKey: keys.publicKey });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/notifications/push-subscribe', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const sub = req.body?.subscription || req.body;
      const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
      const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
      const authKey = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';
      if (!endpoint.startsWith('https://') || !p256dh || !authKey) {
        res.status(400).json({ error: 'Abonnement push invalide.' });
        return;
      }

      const store = readStore();
      const uid = req.authUid!;
      if (!store.pushSubscriptions) store.pushSubscriptions = {};
      const existing = Array.isArray(store.pushSubscriptions[uid]) ? store.pushSubscriptions[uid] : [];
      const record: PushSubscriptionRecord = {
        endpoint,
        expirationTime: typeof sub?.expirationTime === 'number' ? sub.expirationTime : null,
        keys: { p256dh, auth: authKey },
        userAgent: String(req.headers['user-agent'] || '').slice(0, 180),
        updatedAt: new Date().toISOString(),
      };
      store.pushSubscriptions[uid] = [
        ...existing.filter((s) => s.endpoint !== endpoint),
        record,
      ].slice(-8);
      writeStore(store);
      await flushStoreToCloud(store);
      res.json({ ok: true, count: store.pushSubscriptions[uid].length });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/notifications/push-unsubscribe', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
      const store = readStore();
      const uid = req.authUid!;
      const existing = Array.isArray(store.pushSubscriptions?.[uid]) ? store.pushSubscriptions[uid] : [];
      if (endpoint && store.pushSubscriptions) {
        store.pushSubscriptions[uid] = existing.filter((s) => s.endpoint !== endpoint);
        writeStore(store);
        await flushStoreToCloud(store);
      }
      res.json({ ok: true });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- CANDIDATE EASY APPLY (LINKEDIN-STYLE IN-APP APPLICATION TO EVOLYS RELAY) ---
  app.post('/api/applications/easy-apply', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      const body = req.body || {};

      const company = String(body.company || '').trim().slice(0, 140);
      const jobTitle = String(body.jobTitle || '').trim().slice(0, 160);
      const rawCompanyEmail = sanitizeEmailHeader(body.companyEmail).slice(0, 200);
      if (rawCompanyEmail && !isValidEmailAddress(rawCompanyEmail)) {
        res.status(400).json({ error: 'Adresse e-mail de l’entreprise invalide.' });
        return;
      }
      const companyEmail = rawCompanyEmail;
      const jobLocation = String(body.jobLocation || user?.locality || '').trim().slice(0, 120);
      const jobUrl = body.jobUrl ? validateOptionalHttpLink(body.jobUrl) : '';
      const jobDescription = String(body.jobDescription || '').trim().slice(0, 12000);
      const candidateNote = String(body.candidateNote || '').trim().slice(0, 1200);
      const atsScore = Math.max(0, Math.min(100, Number(body.atsScore || 75)));
      const lang: 'fr' | 'en' = body.language === 'en' ? 'en' : 'fr';

      if (!company || !jobTitle) {
        res.status(400).json({ error: 'Le nom de l’entreprise et l’intitulé du poste sont requis.' });
        return;
      }

      const rawCv = (body.cvData && typeof body.cvData === 'object' ? body.cvData : {}) as Partial<StructuredCvData>;
      const cvData: StructuredCvData = parseCvLocally(JSON.stringify(rawCv), jobTitle);
      if (!cvData.fullName || cvData.fullName === 'Candidat EVOLYS') {
        cvData.fullName = `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'Candidat EVOLYS';
      }
      if (!cvData.email && user?.email) cvData.email = user.email;
      if (!cvData.phone && user?.phone) cvData.phone = user.phone;
      if (!cvData.location && user?.locality) cvData.location = user.locality;

      const { matchScore, coverLetterText, adminDossier } = await generateAdminDossierAndLetter({
        cvData,
        jobTitle,
        company,
        jobDescription,
        atsScore,
        existingCoverLetter: typeof body.coverLetterText === 'string' ? body.coverLetterText : undefined,
        language: lang,
      });

      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const scheduledIso = new Date(now + AUTO_DISPATCH_DELAY_MS).toISOString();
      const relayId = `rel_${crypto.randomBytes(8).toString('hex')}`;
      const recruiterToken = crypto.randomBytes(18).toString('base64url');

      const matchedExistingContact = !companyEmail
        ? findContactForRelay(store, { company, jobUrl })
        : undefined;
      let effectiveCompanyEmail = companyEmail || matchedExistingContact?.email || '';
      let companyPhone =
        String(body.companyPhone || matchedExistingContact?.phone || '').trim().slice(0, 60) || undefined;
      let hrLookupSourceNote = '';

      // Direct automatic HR email lookup when user clicks Send and no email is known yet
      if (!effectiveCompanyEmail) {
        try {
          const foundHr = await findCompanyHrEmailAi({
            company,
            jobTitle,
            jobLocation,
            jobUrl,
            jobDescription,
          });
          if (foundHr.email && isValidEmailAddress(foundHr.email)) {
            effectiveCompanyEmail = sanitizeEmailHeader(foundHr.email).toLowerCase().slice(0, 200);
          }
          if (!companyPhone && foundHr.phone) {
            companyPhone = String(foundHr.phone).trim().slice(0, 60) || undefined;
          }
          hrLookupSourceNote = foundHr.sourceNote || '';
        } catch {
          // Non-blocking fallback
        }
      }

      const contactInfo =
        String(
          body.contactInfo ||
            matchedExistingContact?.contactInfo ||
            [
              effectiveCompanyEmail ? `E-mail : ${effectiveCompanyEmail}` : '',
              companyPhone ? `Tél : ${companyPhone}` : '',
              hrLookupSourceNote && effectiveCompanyEmail ? hrLookupSourceNote : '',
            ]
              .filter(Boolean)
              .join(' · ')
        )
          .trim()
          .slice(0, 240) || undefined;

      const relay: RelayApplicationRecordServer = {
        id: relayId,
        ownerUid: uid,
        candidateName: cvData.fullName,
        candidateEmail: cvData.email || user?.email || '',
        candidatePhone: cvData.phone || user?.phone || '',
        company,
        companyEmail: effectiveCompanyEmail || undefined,
        companyPhone,
        contactInfo,
        jobTitle,
        jobLocation,
        jobUrl: jobUrl || undefined,
        jobDescription,
        atsScore,
        matchScore,
        cvData,
        coverLetterText,
        adminDossier,
        status: 'queued_10m',
        autoSendEnabled: true,
        queuedAt: nowIso,
        scheduledSendAt: scheduledIso,
        recruiterToken,
        candidateNote: candidateNote || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      store.relayApplications[relayId] = relay;

      upsertDiscoveredJobContact(store, {
        companyName: company,
        email: effectiveCompanyEmail,
        phone: companyPhone,
        contactInfo,
        jobTitle,
        jobUrl,
        locality: jobLocation,
        source: 'application',
        user,
        action: 'applied',
      });

      syncWorkspaceRelayApp(store, relay);

      // Direct immediate 3-PDF dispatch (no Admin validation & no 10-minute delay)
      const dispatchResult = await dispatchRelayApplication(store, relay, resolveAppOrigin(req));
      let clientNotification: SmartNotificationServer | undefined = dispatchResult.notification;
      let reason: string | undefined;

      if (!dispatchResult.deliveredViaResend) {
        reason = !effectiveCompanyEmail ? 'missing_company_email' : 'missing_smtp_config';
        clientNotification = pushNotificationInStore(
          store,
          uid,
          {
            title: !effectiveCompanyEmail
              ? `E-mail RH introuvable · ${company}`
              : `Dossier prêt · ${company}`,
            body: !effectiveCompanyEmail
              ? `Vos 3 fichiers PDF pour « ${jobTitle} » sont prêts, mais aucun e-mail RH public n’a été détecté pour ${company}.`
              : `Vos 3 fichiers PDF pour « ${jobTitle} » sont prêts. Activez le SMTP Gmail/iCloud sur le serveur pour l’expédition directe.`,
            category: 'application',
            actionView: 'applications',
            meta: { relayId, company, jobTitle },
          },
          { customId: `ntf_pending_${relayId}`, dedupeHours: 48 }
        );
      }

      recordUserActivity(
        store,
        uid,
        'easy_apply',
        `Candidature envoyée chez ${company}`,
        jobTitle,
        'applications'
      );
      writeStore(store);
      await flushStoreToCloud(store);

      realtimeBus.emit('event', { targetRole: 'admin', type: 'admin_new_application', data: relay });
      emitAdminEvent('admin_contacts_update', { company, jobTitle });
      realtimeBus.emit('event', { targetUid: uid, type: 'application_update', data: relay });

      res.json({
        ok: true,
        dispatchedImmediately: dispatchResult.deliveredViaResend,
        deliveryMode: dispatchResult.deliveryMode,
        resolvedCompanyEmail: effectiveCompanyEmail || undefined,
        reason,
        notification: clientNotification,
        relay,
        application: (store.workspaces[uid]?.applications as Record<string, unknown>[])?.find(
          (a) => a.relayId === relayId
        ),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // Candidate application delete -> cascades to Admin relay & expires recruiter feedback link
  app.delete('/api/applications/:id', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const targetId = String(req.params.id || '').trim();
      if (!targetId) {
        res.status(400).json({ error: 'Identifiant de candidature manquant.' });
        return;
      }
      const store = readStore();
      const uid = req.authUid!;
      const ws = store.workspaces[uid] || { cvs: [], applications: [] };
      const existingApps = Array.isArray(ws.applications)
        ? (ws.applications as Record<string, unknown>[])
        : [];

      const matchedWsApp = existingApps.find(
        (a) => a && (String(a.id || '') === targetId || String(a.relayId || '') === targetId)
      );
      const nextApps = existingApps.filter(
        (a) => !(a && (String(a.id || '') === targetId || String(a.relayId || '') === targetId))
      );
      store.workspaces[uid] = {
        cvs: ws.cvs || [],
        applications: nextApps,
      };

      const candidateRelayIds = new Set<string>([targetId]);
      if (matchedWsApp?.relayId) candidateRelayIds.add(String(matchedWsApp.relayId));
      if (targetId.startsWith('app_')) candidateRelayIds.add(targetId.slice(4));

      let deletedRelay: RelayApplicationRecordServer | undefined;
      for (const [rid, relay] of Object.entries(store.relayApplications)) {
        if (
          relay.ownerUid === uid &&
          (candidateRelayIds.has(rid) || candidateRelayIds.has(`app_${rid}`))
        ) {
          deletedRelay = relay;
          delete store.relayApplications[rid];
          if (relay.recruiterToken) {
            store.deletedRelayTokens[relay.recruiterToken] = {
              deletedAt: new Date().toISOString(),
              candidateName: relay.candidateName,
              company: relay.company,
            };
          }
        }
      }

      writeStore(store);
      await flushStoreToCloud(store);

      if (deletedRelay) {
        realtimeBus.emit('event', {
          targetRole: 'admin',
          type: 'admin_relay_update',
          data: { action: 'deleted', relayId: deletedRelay.id },
        });
        realtimeBus.emit('event', {
          targetUid: uid,
          type: 'application_update',
          data: { action: 'deleted', relayId: deletedRelay.id },
        });
      }

      res.json({
        ok: true,
        deletedRelayId: deletedRelay?.id || null,
        expiredRecruiterLink: Boolean(deletedRelay),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- ADMIN CONSOLE ENDPOINTS (STRICT SERVER-SIDE ALLOWLIST) ---
  app.get('/api/admin/overview', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const forceAudit = String(req.query?.audit || '') === '1' || String(req.query?.force || '') === '1';
      await ensureStoreHydrated(forceAudit);
      await processDueQueuedApplications(resolveAppOrigin(req));
      const store = readStore();
      let anyExpiredChanged = false;
      for (const u of Object.values(store.users)) {
        if (syncUserSubscriptionExpiration(store, u)) {
          anyExpiredChanged = true;
        }
      }
      if (anyExpiredChanged) {
        writeStore(store);
      }
      const users = Object.values(store.users)
        .filter((u) => !isAutomatedTestUserRecord(u))
        .map((u) => {
          const ws = store.workspaces[u.uid] || { cvs: [], applications: [] };
          const ac = store.academy[u.uid];
          const userDrafts = store.applicationDrafts?.[u.uid] || [];
          const cvTitles = (Array.isArray(ws.cvs) ? ws.cvs : [])
            .slice(0, 3)
            .map((c) => {
              const obj = c as Record<string, unknown>;
              return String(obj?.targetRole || obj?.fileName || '').trim();
            })
            .filter(Boolean);
          const s = sanitizeUserResponse(u);
          return {
            uid: s.uid,
            firstName: s.firstName,
            lastName: s.lastName,
            email: s.email,
            phone: s.phone,
            photoDataUrl: s.photoDataUrl,
            locality: s.locality,
            targetRole: s.targetRole,
            headline: s.headline,
            plan: s.plan,
            subscriptionStatus: s.subscriptionStatus,
            trialStartedAt: s.trialStartedAt,
            trialEndsAt: s.trialEndsAt,
            createdAt: u.createdAt,
            cvCount: Array.isArray(ws.cvs) ? ws.cvs.length : 0,
            applicationsCount: Array.isArray(ws.applications) ? ws.applications.length : 0,
            isAdmin: s.isAdmin,
            accountStatus: s.accountStatus,
            warningCount: s.warningCount,
            abuseRiskScore: s.abuseRiskScore,
            distinctCvProfilesCount: s.distinctCvProfilesCount,
            lastWarningMessage: s.lastWarningMessage,
            authSource: s.authSource,
            lastSeenAt: s.lastSeenAt,
            lastActionLabel: u.lastActionLabel,
            lastActionAt: u.lastActionAt,
            academyCoursesCount: Array.isArray(ac?.courses) ? ac.courses.length : 0,
            academyXp: ac?.xpTotal || 0,
            draftsCount: Array.isArray(userDrafts) ? userDrafts.length : 0,
            cvTitles,
            totpEnabled: s.totpEnabled,
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const relayApplications = Object.values(store.relayApplications).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
      const companyContacts = Object.values(store.companyContacts).sort((a, b) =>
        b.addedAt.localeCompare(a.addedAt)
      );

      const totalUsers = users.length;
      const standardUsers = users.filter(
        (u) => u.plan === 'standard' && u.subscriptionStatus === 'active'
      ).length;
      const businessUsers = users.filter(
        (u) => (u.plan === 'business' || u.plan === 'premium') && u.subscriptionStatus === 'active'
      ).length;
      const subscribedUsers = standardUsers + businessUsers;
      const trialUsers = users.filter((u) => u.plan === 'trial').length;
      const nonSubscribedUsers = Math.max(0, totalUsers - subscribedUsers);
      const abuseIncidents = store.abuseIncidents || [];
      const abuseIncidentCount = abuseIncidents.filter((inc) => !inc.resolved).length;
      const warnedUsersCount = users.filter(
        (u) => u.accountStatus === 'warned' || (u.warningCount || 0) > 0
      ).length;
      const bannedCount = Object.keys(store.bannedIdentifiers || {}).length;
      const estimatedMrrUsd = (standardUsers * 0.99 + businessUsers * 2.99).toFixed(2);

      const promoTasks = Object.values(store.promoTasks || {}).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
      const pendingPromoTasksCount = promoTasks.filter((p) => p.status === 'pending').length;
      const boutiqueProducts = store.boutiqueProducts || [...DEFAULT_BOUTIQUE_PRODUCTS];
      const boutiqueOrders = (store.boutiqueOrders || []).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
      const academyDocuments = Object.values(store.academyDocuments || {})
        .sort((a, b) => {
          if (a.isOfficialAdmin !== b.isOfficialAdmin) return a.isOfficialAdmin ? -1 : 1;
          return b.createdAt.localeCompare(a.createdAt);
        })
        .map((d) => ({
          id: d.id,
          ownerUid: d.ownerUid,
          authorName: d.authorName,
          authorRole: d.authorRole,
          isOfficialAdmin: d.isOfficialAdmin,
          title: d.title,
          fileName: d.fileName,
          mimeType: d.mimeType,
          summary: d.summary,
          suggestedTopic: d.suggestedTopic,
          suggestedLevel: d.suggestedLevel,
          keyConcepts: d.keyConcepts,
          visibility: d.visibility,
          usageCount: d.usageCount,
          createdAt: d.createdAt,
        }));
      const academyCommunityCourses = Object.values(store.academyCommunityCourses || {}).sort(
        (a, b) => {
          if (a.isOfficialAdmin !== b.isOfficialAdmin) return a.isOfficialAdmin ? -1 : 1;
          return b.publishedAt.localeCompare(a.publishedAt);
        }
      );

      res.json({
        stats: {
          totalUsers,
          subscribedUsers,
          standardUsers,
          businessUsers,
          trialUsers,
          nonSubscribedUsers,
          totalApplications: relayApplications.length,
          pending10mCount: relayApplications.filter((a) => a.status === 'queued_10m').length,
          sentCount: relayApplications.filter((a) => a.status === 'sent_to_company').length,
          interviewCount: relayApplications.filter((a) => a.status === 'interview_invited').length,
          declinedCount: relayApplications.filter((a) => a.status === 'declined').length,
          companyContactsCount: companyContacts.length,
          contactsWithEmailCount: companyContacts.filter((c) => Boolean(c.email)).length,
          contactsViewedCount: companyContacts.filter(
            (c) => Array.isArray(c.viewedByUsers) && c.viewedByUsers.length > 0
          ).length,
          contactsAppliedCount: companyContacts.filter(
            (c) => Array.isArray(c.appliedByUsers) && c.appliedByUsers.length > 0
          ).length,
          estimatedMrrUsd,
          abuseIncidentCount,
          warnedUsersCount,
          bannedCount,
          pendingPromoTasksCount,
          boutiqueOrdersCount: boutiqueOrders.length,
          academyDocumentsCount: academyDocuments.length,
          academyCommunityCount: academyCommunityCourses.length,
          adminNotificationsCount: (store.adminNotifications || []).length,
        },
        users,
        relayApplications,
        companyContacts,
        newsletters: store.newsletters.slice(0, 30),
        adminNotifications: (store.adminNotifications || []).slice(0, 50),
        abuseIncidents: abuseIncidents.slice(0, 100),
        promoTasks,
        boutiqueProducts,
        boutiqueOrders,
        academyDocuments,
        academyCommunityCourses,
        activityLogs: (store.activityLogs || []).slice(0, 150),
        adminMailConfig: getMaskedAdminMailStatus(store),
        auditInfo: {
          totalRegisteredExact: users.length,
          serverUsersCount: Object.keys(store.users || {}).length,
          supabaseAuthUsersCount: lastSupabaseAuthUsersCount,
          cloudStoreDriver: getCloudPersistenceDriverStatus(),
          isEphemeralVercelTmp: Boolean(process.env.VERCEL && getCloudPersistenceDriverStatus() === 'disk_only'),
          cloudSyncError: lastCloudSyncError || undefined,
          lastHydratedAt: lastCloudHydratedAt || undefined,
          lastFlushedAt: lastCloudFlushedAt || undefined,
          lastAutoApplyCronDate: store.lastAutoApplyCronDate,
          autoApplyDraftsCount: Object.values(store.applicationDrafts || {}).flat().length,
        },
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- ADMIN CLOUD BACKUP & ACCOUNT PRESERVATION ACROSS DEPLOYMENTS ---
  app.get('/api/admin/cloud-export-store', requireBearerAuth, requireAdminAuth, (_req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const payloadJson = encryptCloudStoreSnapshot(store);
      res.json({
        ok: true,
        payloadJson,
        usersCount: Object.keys(store.users || {}).length,
        contactsCount: Object.keys(store.companyContacts || {}).length,
        applicationsCount: Object.keys(store.relayApplications || {}).length,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/cloud-restore-store', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const {
        payloadJson = '',
        firestoreUsers = [],
        cachedUsers = [],
        liveContacts = [],
        liveRelays = [],
      } = req.body || {};
      let restoredUsersCount = 0;
      let hydratedContactsCount = 0;
      let hydratedRelaysCount = 0;

      const planRank = (p?: string): number =>
        p === 'premium' ? 3 : p === 'business' ? 2 : p === 'standard' ? 1 : 0;
      const subRank = (s?: string): number =>
        s === 'active' ? 2 : s === 'trialing' || s === 'canceled' ? 1 : 0;
      const relayRank = (s?: string): number =>
        s === 'interview_invited' ? 3 : s === 'declined' ? 2 : s === 'sent_to_company' ? 1 : 0;

      const mergeInteractions = (
        existingList: ContactUserInteractionServer[] | undefined,
        incomingList: ContactUserInteractionServer[] | undefined
      ): ContactUserInteractionServer[] => {
        const map = new Map<string, ContactUserInteractionServer>();
        for (const list of [existingList || [], incomingList || []]) {
          for (const item of list) {
            if (!item || !item.uid) continue;
            const k = `${item.uid}::${item.jobTitle || ''}`;
            const prev = map.get(k);
            if (!prev || String(item.at || '').localeCompare(String(prev.at || '')) >= 0) {
              map.set(k, item);
            }
          }
        }
        return Array.from(map.values()).slice(0, 60);
      };

      const mergeCompanyContactRecord = (raw: Partial<CompanyContactServer> | null | undefined) => {
        if (!raw) return;
        const companyName = sanitizeEmployerCompanyName({
          rawCompany: String(raw.companyName || ''),
          title: raw.lastJobTitle ? String(raw.lastJobTitle) : undefined,
          jobUrl: raw.jobUrl ? String(raw.jobUrl) : undefined,
        });
        const cleanEmail = sanitizeEmailHeader(String(raw.email || '')).toLowerCase().slice(0, 200);
        const validEmail =
          cleanEmail && isValidEmailAddress(cleanEmail) && !isPortalEmailAddress(cleanEmail, raw.jobUrl)
            ? cleanEmail
            : '';
        const cleanPhone = raw.phone ? String(raw.phone).trim().slice(0, 60) : '';
        if (!companyName && !validEmail && !cleanPhone) return;

        const cleanJobUrl = raw.jobUrl ? String(raw.jobUrl).trim().slice(0, 400) : '';
        const cleanJobTitle = raw.lastJobTitle ? String(raw.lastJobTitle).trim().slice(0, 160) : '';

        const primaryKey = buildContactLookupKey({
          email: validEmail,
          companyName: companyName || 'Entreprise',
          jobUrl: cleanJobUrl,
          jobTitle: cleanJobTitle,
        });

        let matchedKey: string | null = store.companyContacts[primaryKey] ? primaryKey : null;
        if (!matchedKey && validEmail) {
          const emailMatch = Object.entries(store.companyContacts).find(
            ([, c]) => c.email && c.email.toLowerCase() === validEmail
          );
          if (emailMatch) matchedKey = emailMatch[0];
        }
        if (!matchedKey && cleanJobUrl) {
          const urlMatch = Object.entries(store.companyContacts).find(
            ([, c]) => c.jobUrl && c.jobUrl === cleanJobUrl
          );
          if (urlMatch) matchedKey = urlMatch[0];
        }

        const existing = matchedKey ? store.companyContacts[matchedKey] : undefined;
        const targetKey = existing && existing.email && !validEmail ? matchedKey! : primaryKey;
        if (matchedKey && matchedKey !== targetKey) {
          delete store.companyContacts[matchedKey];
        }

        if (!existing) hydratedContactsCount += 1;

        store.companyContacts[targetKey] = {
          id: existing?.id || String(raw.id || `cmp_${crypto.randomBytes(6).toString('hex')}`),
          email: validEmail || existing?.email || '',
          phone: cleanPhone || existing?.phone || undefined,
          contactInfo:
            (raw.contactInfo ? String(raw.contactInfo).trim().slice(0, 240) : '') ||
            existing?.contactInfo ||
            undefined,
          companyName: companyName || existing?.companyName || 'Entreprise',
          lastJobTitle: cleanJobTitle || existing?.lastJobTitle || undefined,
          jobUrl: cleanJobUrl || existing?.jobUrl || undefined,
          locality:
            (raw.locality ? String(raw.locality).trim().slice(0, 120) : '') ||
            existing?.locality ||
            undefined,
          portalSource:
            (raw.portalSource ? String(raw.portalSource).trim().slice(0, 100) : '') ||
            existing?.portalSource ||
            undefined,
          source:
            existing?.source === 'application' || raw.source === 'application'
              ? 'application'
              : (raw.source as CompanyContactServer['source']) || existing?.source || 'ai_job_search',
          discoveredByName:
            existing?.discoveredByName ||
            (raw.discoveredByName ? String(raw.discoveredByName).slice(0, 160) : undefined),
          discoveredByEmail:
            existing?.discoveredByEmail ||
            (raw.discoveredByEmail ? String(raw.discoveredByEmail).slice(0, 200) : undefined),
          viewedByUsers: mergeInteractions(existing?.viewedByUsers, raw.viewedByUsers),
          appliedByUsers: mergeInteractions(existing?.appliedByUsers, raw.appliedByUsers),
          addedAt: existing?.addedAt || String(raw.addedAt || new Date().toISOString()),
          updatedAt: new Date().toISOString(),
        };
      };

      const mergeRelayRecord = (incoming: Partial<RelayApplicationRecordServer> | null | undefined) => {
        if (!incoming || !incoming.id || !incoming.ownerUid) return;
        const rid = String(incoming.id);
        if (incoming.recruiterToken && store.deletedRelayTokens[incoming.recruiterToken]) return;
        const existing = store.relayApplications[rid];
        if (!existing) {
          const created = incoming as RelayApplicationRecordServer;
          store.relayApplications[rid] = created;
          syncWorkspaceRelayApp(store, created);
          hydratedRelaysCount += 1;
          return;
        }
        const incRank = relayRank(incoming.status);
        const curRank = relayRank(existing.status);
        const nextStatus = incRank > curRank ? incoming.status! : existing.status;
        const incUpdated = String(incoming.updatedAt || incoming.sentToCompanyAt || incoming.queuedAt || '');
        const curUpdated = String(existing.updatedAt || existing.sentToCompanyAt || existing.queuedAt || '');
        const merged: RelayApplicationRecordServer = {
          ...existing,
          companyEmail: existing.companyEmail || incoming.companyEmail || undefined,
          status: nextStatus,
          autoSendEnabled:
            incUpdated.localeCompare(curUpdated) > 0 && typeof incoming.autoSendEnabled === 'boolean'
              ? incoming.autoSendEnabled
              : existing.autoSendEnabled,
          sentToCompanyAt: existing.sentToCompanyAt || incoming.sentToCompanyAt || undefined,
          emailDeliveryMode: existing.emailDeliveryMode || incoming.emailDeliveryMode || undefined,
          recruiterFeedback: existing.recruiterFeedback || incoming.recruiterFeedback || undefined,
          aiCandidateMessage: existing.aiCandidateMessage || incoming.aiCandidateMessage || undefined,
          updatedAt: incUpdated.localeCompare(curUpdated) > 0 ? incUpdated : curUpdated,
        };
        store.relayApplications[rid] = merged;
        syncWorkspaceRelayApp(store, merged);
      };

      if (typeof payloadJson === 'string' && payloadJson.trim()) {
        const snapshot = decryptCloudStoreSnapshot(payloadJson);
        if (snapshot) {
          for (const [uid, rec] of Object.entries(snapshot.users || {})) {
            if (isAutomatedTestUserRecord(rec)) continue;
            const cur = store.users[uid];
            if (!cur) {
              if (!isIdentifierBanned(store, rec.email, rec.phone, uid)) {
                store.users[uid] = rec;
                restoredUsersCount += 1;
              }
            } else {
              store.users[uid] = {
                ...cur,
                plan: planRank(rec.plan) > planRank(cur.plan) ? rec.plan : cur.plan,
                subscriptionStatus:
                  subRank(rec.subscriptionStatus) > subRank(cur.subscriptionStatus)
                    ? rec.subscriptionStatus
                    : cur.subscriptionStatus,
                locality: cur.locality || rec.locality,
                targetRole: cur.targetRole || rec.targetRole,
                headline: cur.headline || rec.headline,
                stripeCustomerId: cur.stripeCustomerId || rec.stripeCustomerId,
              };
            }
          }
          for (const [uid, ws] of Object.entries(snapshot.workspaces || {})) {
            const cur = store.workspaces[uid];
            if (!cur || (cur.cvs.length === 0 && cur.applications.length === 0)) {
              store.workspaces[uid] = ws;
            }
          }
          for (const [, relay] of Object.entries(snapshot.relayApplications || {})) {
            mergeRelayRecord(relay);
          }
          for (const [tok, del] of Object.entries(snapshot.deletedRelayTokens || {})) {
            if (!store.deletedRelayTokens[tok]) store.deletedRelayTokens[tok] = del;
          }
          for (const [, contact] of Object.entries(snapshot.companyContacts || {})) {
            mergeCompanyContactRecord(contact);
          }
          if (Array.isArray(snapshot.newsletters)) {
            const existingNlIds = new Set((store.newsletters || []).map((n) => n.id));
            for (const nl of snapshot.newsletters) {
              if (nl?.id && !existingNlIds.has(nl.id)) store.newsletters.push(nl);
            }
          }
          if (Array.isArray(snapshot.abuseIncidents)) {
            const existingIncIds = new Set((store.abuseIncidents || []).map((i) => i.id));
            for (const inc of snapshot.abuseIncidents) {
              if (inc?.id && !existingIncIds.has(inc.id)) store.abuseIncidents.push(inc);
            }
          }
          for (const [bk, bv] of Object.entries(snapshot.bannedIdentifiers || {})) {
            if (!store.bannedIdentifiers[bk]) store.bannedIdentifiers[bk] = bv;
          }
          for (const [buid, bclients] of Object.entries(snapshot.businessClients || {})) {
            if (!store.businessClients[buid]) store.businessClients[buid] = bclients;
          }
          for (const [pid, ptask] of Object.entries(snapshot.promoTasks || {})) {
            if (!store.promoTasks[pid]) store.promoTasks[pid] = ptask;
          }
          for (const [auid, ac] of Object.entries(snapshot.academy || {})) {
            if (!store.academy[auid]) store.academy[auid] = ac;
          }
          for (const [did, doc] of Object.entries(snapshot.academyDocuments || {})) {
            if (!store.academyDocuments[did]) store.academyDocuments[did] = doc;
          }
          for (const [cid, cc] of Object.entries(snapshot.academyCommunityCourses || {})) {
            if (!store.academyCommunityCourses[cid]) store.academyCommunityCourses[cid] = cc;
          }
          if ((store.boutiqueProducts || []).length === 0 && Array.isArray(snapshot.boutiqueProducts)) {
            store.boutiqueProducts = snapshot.boutiqueProducts;
          }
          if (Array.isArray(snapshot.boutiqueOrders)) {
            const existingOrdIds = new Set((store.boutiqueOrders || []).map((o) => o.id));
            for (const ord of snapshot.boutiqueOrders) {
              if (ord?.id && !existingOrdIds.has(ord.id)) store.boutiqueOrders.push(ord);
            }
          }
          if (!store.adminMailConfig && snapshot.adminMailConfig) {
            store.adminMailConfig = snapshot.adminMailConfig;
          }
          for (const [muid, list] of Object.entries(snapshot.jobMatches || {})) {
            if (!store.jobMatches) store.jobMatches = {};
            const cur = store.jobMatches[muid] || [];
            const ids = new Set(cur.map((m) => m.id));
            store.jobMatches[muid] = [...cur, ...(list || []).filter((m) => m?.id && !ids.has(m.id))].slice(0, 60);
          }
          for (const [duid, list] of Object.entries(snapshot.applicationDrafts || {})) {
            if (!store.applicationDrafts) store.applicationDrafts = {};
            const cur = store.applicationDrafts[duid] || [];
            const ids = new Set(cur.map((d) => d.id));
            store.applicationDrafts[duid] = [...cur, ...(list || []).filter((d) => d?.id && !ids.has(d.id))].slice(0, 80);
          }
          for (const [puid, pref] of Object.entries(snapshot.autoApplyPreferences || {})) {
            if (!store.autoApplyPreferences) store.autoApplyPreferences = {};
            if (!store.autoApplyPreferences[puid]) store.autoApplyPreferences[puid] = pref;
          }
          if (Array.isArray(snapshot.activityLogs)) {
            const actMap = new Map<string, UserActivityLogServer>();
            for (const item of [...(store.activityLogs || []), ...snapshot.activityLogs]) {
              if (item?.id && !actMap.has(item.id)) actMap.set(item.id, item);
            }
            store.activityLogs = Array.from(actMap.values())
              .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
              .slice(0, 400);
          }
          for (const [suid, sims] of Object.entries(snapshot.scholarshipSimulations || {})) {
            if (!store.scholarshipSimulations) store.scholarshipSimulations = {};
            const cur = store.scholarshipSimulations[suid] || [];
            const seen = new Set(cur.map((s) => s.id));
            store.scholarshipSimulations[suid] = [...cur, ...(sims || []).filter((s) => s?.id && !seen.has(s.id))].slice(0, 30);
          }
          for (const [fid, post] of Object.entries(snapshot.freelancePosts || {})) {
            if (!store.freelancePosts) store.freelancePosts = {};
            if (!store.freelancePosts[fid]) store.freelancePosts[fid] = post;
          }
          for (const [pid, prop] of Object.entries(snapshot.freelanceProposals || {})) {
            if (!store.freelanceProposals) store.freelanceProposals = {};
            if (!store.freelanceProposals[pid]) store.freelanceProposals[pid] = prop;
          }
        }
      }

      const candidateRestoredUsers = [
        ...(Array.isArray(firestoreUsers) ? firestoreUsers : []),
        ...(Array.isArray(cachedUsers) ? cachedUsers : []),
      ];

      if (candidateRestoredUsers.length > 0) {
        for (const rawUser of candidateRestoredUsers) {
          const uid = String(rawUser?.uid || '').trim();
          if (!uid) continue;
          const email = String(rawUser?.email || '').trim().slice(0, 200);
          const phone = String(rawUser?.phone || '').trim().slice(0, 40);
          if (
            isAutomatedTestUserRecord({
              email,
              firstName: String(rawUser?.firstName || ''),
              lastName: String(rawUser?.lastName || ''),
            })
          ) {
            continue;
          }
          if (isIdentifierBanned(store, email, phone, uid)) continue;

          const existingDirect = store.users[uid];
          const byId =
            existingDirect ||
            (email ? findUserByIdentifier(store, email) : undefined) ||
            (phone ? findUserByIdentifier(store, phone) : undefined);

          if (byId) {
            const incPlan =
              rawUser?.plan === 'standard' || rawUser?.plan === 'business' || rawUser?.plan === 'premium'
                ? rawUser.plan
                : 'trial';
            const incSub =
              rawUser?.subscriptionStatus === 'active' ||
              rawUser?.subscriptionStatus === 'expired' ||
              rawUser?.subscriptionStatus === 'canceled'
                ? rawUser.subscriptionStatus
                : 'trialing';
            if (planRank(incPlan) > planRank(byId.plan)) byId.plan = incPlan;
            if (subRank(incSub) > subRank(byId.subscriptionStatus)) byId.subscriptionStatus = incSub;
            if (!byId.locality && rawUser?.locality) byId.locality = String(rawUser.locality).slice(0, 120);
            if (!byId.phone && phone) byId.phone = phone;
            if (!byId.email && email) byId.email = email;
            if (!byId.stripeCustomerId && rawUser?.stripeCustomerId) {
              byId.stripeCustomerId = String(rawUser.stripeCustomerId);
            }
            if (!byId.targetRole && rawUser?.targetRole) {
              byId.targetRole = String(rawUser.targetRole).slice(0, 140);
            }
            if (!byId.headline && rawUser?.headline) {
              byId.headline = String(rawUser.headline).slice(0, 180);
            }
            const rawLastSeen = String((rawUser as { lastSeenAt?: string })?.lastSeenAt || '');
            if (rawLastSeen && (!byId.lastSeenAt || rawLastSeen.localeCompare(byId.lastSeenAt) > 0)) {
              byId.lastSeenAt = rawLastSeen;
            }
            continue;
          }

          const nowIso = new Date().toISOString();
          const rawCreatedAt = String((rawUser as { createdAt?: string })?.createdAt || '');
          const createdAt = rawCreatedAt && Number.isFinite(Date.parse(rawCreatedAt)) ? rawCreatedAt : nowIso;
          const rawLastSeenAt = String((rawUser as { lastSeenAt?: string })?.lastSeenAt || '');
          const rawAuthSource = String(
            (rawUser as { authSource?: string; authMethod?: string })?.authSource ||
              rawUser?.authMethod ||
              ''
          ).slice(0, 60);
          store.users[uid] = {
            uid,
            firstName: String(rawUser?.firstName || 'Membre').slice(0, 100),
            lastName: String(rawUser?.lastName || 'EVOLYS').slice(0, 100),
            email,
            phone,
            identifierKey: (email || phone || uid).toLowerCase(),
            passwordHash: '',
            salt: '',
            verified: true,
            locality: String(rawUser?.locality || "Côte d'Ivoire").slice(0, 120),
            plan:
              rawUser?.plan === 'standard' || rawUser?.plan === 'business' || rawUser?.plan === 'premium'
                ? rawUser.plan
                : 'trial',
            subscriptionStatus:
              rawUser?.subscriptionStatus === 'active' ||
              rawUser?.subscriptionStatus === 'expired' ||
              rawUser?.subscriptionStatus === 'canceled'
                ? rawUser.subscriptionStatus
                : 'trialing',
            trialStartedAt: String(rawUser?.trialStartedAt || createdAt),
            trialEndsAt: String(
              rawUser?.trialEndsAt || new Date(Date.now() + TRIAL_DAYS * 86400000).toISOString()
            ),
            stripeCustomerId: rawUser?.stripeCustomerId ? String(rawUser.stripeCustomerId) : undefined,
            targetRole: rawUser?.targetRole ? String(rawUser.targetRole).slice(0, 140) : undefined,
            headline: rawUser?.headline ? String(rawUser.headline).slice(0, 180) : undefined,
            authSource: rawAuthSource || undefined,
            lastSeenAt:
              rawLastSeenAt && Number.isFinite(Date.parse(rawLastSeenAt)) ? rawLastSeenAt : undefined,
            createdAt,
          };
          if (!store.workspaces[uid]) {
            store.workspaces[uid] = { cvs: [], applications: [] };
          }
          restoredUsersCount += 1;
        }
      }

      if (Array.isArray(liveContacts)) {
        for (const c of liveContacts) {
          mergeCompanyContactRecord(c as Partial<CompanyContactServer>);
        }
      }

      if (Array.isArray(liveRelays)) {
        for (const r of liveRelays) {
          mergeRelayRecord(r as Partial<RelayApplicationRecordServer>);
        }
      }

      writeStore(store);
      await flushStoreToCloud(store);
      if (restoredUsersCount > 0) {
        emitAdminEvent('admin_users_update', { restoredUsersCount });
      }
      if (hydratedContactsCount > 0) {
        emitAdminEvent('admin_contacts_update', { hydratedContactsCount });
      }
      if (hydratedRelaysCount > 0) {
        emitAdminEvent('admin_relay_update', { hydratedRelaysCount });
      }
      res.json({
        ok: true,
        restoredUsersCount,
        usersCount: Object.keys(store.users || {}).length,
        contactsCount: Object.keys(store.companyContacts || {}).length,
        applicationsCount: Object.keys(store.relayApplications || {}).length,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- ADMIN MAIL CONFIGURATION (iCloud Mail & Gmail SMTP Automation) ---
  app.get('/api/admin/mail-config', requireBearerAuth, requireAdminAuth, (_req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      res.json({ config: getMaskedAdminMailStatus(store) });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/mail-config', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const b = req.body || {};
      const provider: 'icloud' | 'gmail' | 'custom' =
        b.provider === 'gmail' ? 'gmail' : b.provider === 'custom' ? 'custom' : 'icloud';
      const senderEmail = sanitizeEmailHeader(b.senderEmail).toLowerCase().slice(0, 200);
      const senderName =
        sanitizeEmailHeader(b.senderName || 'EVOLYS Candidatures').slice(0, 100) ||
        'EVOLYS Candidatures';
      const rawAppPassword = typeof b.appPassword === 'string' ? b.appPassword.trim() : '';

      if (!isValidEmailAddress(senderEmail)) {
        res.status(400).json({ error: 'Adresse e-mail Gmail ou iCloud invalide.' });
        return;
      }

      const existingEncrypted =
        store.adminMailConfig?.senderEmail?.toLowerCase() === senderEmail
          ? store.adminMailConfig.encryptedPassword
          : '';
      const existingDecrypted = existingEncrypted ? decryptSecretText(existingEncrypted) : null;
      const passwordToUse = rawAppPassword || existingDecrypted || '';

      if (!passwordToUse) {
        res.status(400).json({
          error:
            provider === 'icloud'
              ? 'Veuillez saisir le mot de passe d’application Apple iCloud (16 caractères).'
              : 'Veuillez saisir le mot de passe d’application Google / SMTP.',
        });
        return;
      }

      const { smtpHost, smtpPort, secure } = resolveSmtpTransportSettings({
        provider,
        senderEmail,
        smtpHost: typeof b.smtpHost === 'string' ? b.smtpHost : undefined,
        smtpPort: b.smtpPort ? Number(b.smtpPort) : undefined,
      });

      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure,
        requireTLS: !secure,
        auth: {
          user: senderEmail,
          pass: passwordToUse,
        },
        connectionTimeout: 12000,
        greetingTimeout: 12000,
      });

      try {
        await transporter.verify();
      } catch (verifyErr) {
        const msg =
          verifyErr instanceof Error ? verifyErr.message : 'Vérification SMTP échouée.';
        res.status(400).json({
          error:
            provider === 'icloud'
              ? `Connexion iCloud refusée (${msg}). Utilisez un mot de passe d’application généré sur account.apple.com.`
              : provider === 'gmail'
                ? `Connexion Gmail refusée (${msg}). Utilisez un mot de passe d’application Google (Sécurité → Validation en 2 étapes → Mots de passe des applications).`
                : `Connexion SMTP impossible : ${msg}`,
        });
        return;
      }

      const nowIso = new Date().toISOString();
      store.adminMailConfig = {
        provider,
        senderEmail,
        senderName,
        smtpHost,
        smtpPort,
        secure,
        encryptedPassword: encryptSecretText(passwordToUse),
        updatedAt: nowIso,
        lastVerifiedAt: nowIso,
        lastError: undefined,
      };
      writeStore(store);
      emitAdminEvent('admin_users_update', { mailConfigured: true });

      res.json({ ok: true, config: getMaskedAdminMailStatus(store) });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/mail-config/test', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const cfg = resolveActiveAdminMailConfig(store);
      if (!cfg.configured) {
        res.status(400).json({
          error: 'Connectez d’abord votre adresse iCloud ou Gmail ci-dessus avant de tester.',
        });
        return;
      }
      const targetEmail = sanitizeEmailHeader(req.body?.to || cfg.senderEmail).toLowerCase();
      if (!isValidEmailAddress(targetEmail)) {
        res.status(400).json({ error: 'Adresse destinataire de test invalide.' });
        return;
      }

      const result = await sendEvolysEmail({
        store,
        to: [targetEmail],
        subject: '[EVOLYS Admin] Test de connexion automatique Gmail / iCloud réussi',
        html: `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;padding:24px;border:1px solid #d1fae5;border-radius:16px;">
          <h2 style="color:#0a4d30;margin-top:0;">Envoi automatique EVOLYS actif</h2>
          <p>Votre compte expéditeur <strong>${escapeHtml(cfg.senderEmail)}</strong> (${escapeHtml(cfg.provider.toUpperCase())}) est correctement connecté et sécurisé.</p>
          <p>Les candidatures (file de 10 minutes + envoi direct) et les newsletters B2B peuvent désormais partir automatiquement.</p>
        </div>`,
      });
      writeStore(store);

      if (!result.ok) {
        res.status(502).json({
          error: result.error || 'Échec lors de l’envoi du message test SMTP.',
          config: getMaskedAdminMailStatus(store),
        });
        return;
      }

      res.json({
        ok: true,
        deliveredTo: targetEmail,
        mode: result.mode,
        config: getMaskedAdminMailStatus(store),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.delete('/api/admin/mail-config', requireBearerAuth, requireAdminAuth, (_req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      store.adminMailConfig = undefined;
      writeStore(store);
      emitAdminEvent('admin_users_update', { mailConfigured: false });
      res.json({ ok: true, config: getMaskedAdminMailStatus(store) });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/users/:uid/plan', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const targetUid = String(req.params.uid || '').trim();
      const { plan, subscriptionStatus, accountStatus } = req.body || {};
      const store = readStore();
      const user = store.users[targetUid];
      if (!user) {
        res.status(404).json({ error: 'Utilisateur introuvable.' });
        return;
      }
      if (plan === 'trial' || plan === 'standard' || plan === 'business' || plan === 'premium') {
        user.plan = plan;
      }
      if (
        subscriptionStatus === 'trialing' ||
        subscriptionStatus === 'active' ||
        subscriptionStatus === 'expired' ||
        subscriptionStatus === 'canceled'
      ) {
        user.subscriptionStatus = subscriptionStatus;
      }
      if (user.subscriptionStatus === 'active' && (user.plan === 'standard' || user.plan === 'business' || user.plan === 'premium')) {
        delete user.promoAccessEndsAt;
      }
      if (user.plan === 'trial' && user.subscriptionStatus === 'trialing') {
        const endMs = Date.parse(String(user.trialEndsAt || ''));
        if (!Number.isFinite(endMs) || endMs <= Date.now()) {
          user.trialEndsAt = new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString();
        }
      }
      if (accountStatus === 'active' || accountStatus === 'warned' || accountStatus === 'suspended') {
        user.accountStatus = accountStatus;
        if (accountStatus === 'active') {
          user.lastWarningMessage = '';
        }
      }
      if (user.plan === 'business' || user.plan === 'premium') {
        user.accountStatus = 'active';
        user.lastWarningMessage = '';
        pushNotificationInStore(store, targetUid, {
          title: 'Compte Business EVOLYS activé',
          body: 'Votre compte a été activé sur l’offre Business (2,99 $/mois). Vous disposez de l’Espace Agence multi-clients.',
          category: 'coach',
          actionView: 'business',
        });
      }
      store.users[targetUid] = user;
      writeStore(store);
      await flushStoreToCloud(store);
      emitAdminEvent('admin_users_update', { uid: targetUid });
      res.json({ ok: true, user: sanitizeUserResponse(user) });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/users/:uid/warn', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const targetUid = String(req.params.uid || '').trim();
      const rawMsg = String(req.body?.message || '').trim();
      const store = readStore();
      const user = store.users[targetUid];
      if (!user) {
        res.status(404).json({ error: 'Utilisateur introuvable.' });
        return;
      }

      const warningMessage =
        rawMsg.slice(0, 600) ||
        'Avertissement officiel EVOLYS : notre système a détecté la modification de CV appartenant à d’autres personnes sur votre compte Personnel (0,99 $). Passez au compte Business (2,99 $/mois) ou votre compte sera supprimé définitivement.';

      user.warningCount = (user.warningCount || 0) + 1;
      user.accountStatus = 'warned';
      user.lastWarningMessage = warningMessage;
      store.users[targetUid] = user;

      pushNotificationInStore(store, targetUid, {
        title: `Avertissement officiel EVOLYS (#${user.warningCount})`,
        body: warningMessage,
        category: 'warning',
        actionView: 'business',
      });

      writeStore(store);
      emitAdminEvent('admin_users_update', { uid: targetUid });

      if (isValidEmailAddress(user.email)) {
        await sendEvolysEmail({
          store,
          to: [user.email],
          subject: '[EVOLYS] Avertissement — Usage commercial détecté sur compte Personnel',
          html: `<div style="font-family:sans-serif;max-width:600px;margin:auto;padding:20px;">
            <h2 style="color:#b91c1c;">Avertissement de sécurité EVOLYS</h2>
            <p>${escapeHtml(warningMessage)}</p>
            <p style="font-size:12px;color:#666;margin-top:20px;">Administration EVOLYS · ${SUPPORT_EMAIL}</p>
          </div>`,
        });
      }

      await flushPendingWebPushDispatches();
      await flushStoreToCloud(store, [targetUid]);
      res.json({ ok: true, user: sanitizeUserResponse(user) });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/users/:uid/recovery-code', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const targetUid = String(req.params.uid || '').trim();
      const store = readStore();
      const user = store.users[targetUid];
      if (!user) {
        res.status(404).json({ error: 'Utilisateur introuvable.' });
        return;
      }

      const code = String(crypto.randomInt(100000, 1000000));
      const salt = crypto.randomBytes(16).toString('hex');
      const codeHash = crypto
        .createHmac('sha256', SESSION_SECRET)
        .update(`pwd-reset:${user.uid}:${salt}:${code}`)
        .digest('hex');

      user.resetCodeHash = codeHash;
      user.resetCodeSalt = salt;
      user.resetCodeExpiresAt = Date.now() + 15 * 60 * 1000;
      user.resetCodeAttempts = 0;
      delete user.totpFailedAttempts;
      delete user.totpLockedUntil;
      store.users[targetUid] = user;

      recordUserActivity(
        store,
        user.uid,
        'admin_recovery_code',
        'Code de secours mot de passe généré par Admin',
        user.email || user.phone || user.uid,
        'admin'
      );
      writeStore(store);
      await flushStoreToCloud(store, [targetUid]);

      res.json({
        ok: true,
        code,
        expiresMinutes: 15,
        targetLabel: user.email || user.phone || `${user.firstName} ${user.lastName}`.trim(),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/users/:uid/delete', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const targetUid = String(req.params.uid || '').trim();
      const reason =
        String(req.body?.reason || '').trim().slice(0, 400) ||
        'Suppression définitive pour activité commerciale / modification de CV tiers sans abonnement Business (2,99 $/mois).';

      const store = readStore();
      const user = store.users[targetUid];
      if (!user) {
        res.status(404).json({ error: 'Utilisateur introuvable.' });
        return;
      }
      if (isAdminEmail(user.email) || isAdminEmail(user.identifierKey)) {
        res.status(400).json({ error: 'Impossible de supprimer un compte administrateur EVOLYS.' });
        return;
      }

      const adminUser = req.authUid ? store.users[req.authUid] : undefined;
      const banRecord: BannedIdentifierRecord = {
        reason,
        bannedAt: new Date().toISOString(),
        bannedBy: adminUser?.email || SUPPORT_EMAIL,
      };

      const idKeys = [user.identifierKey, user.email, user.phone]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter(Boolean);
      for (const k of idKeys) {
        store.bannedIdentifiers[k] = banRecord;
      }

      const userEmail = user.email;
      delete store.users[targetUid];
      delete store.workspaces[targetUid];
      delete store.notifications[targetUid];
      delete store.businessClients[targetUid];

      store.abuseIncidents = (store.abuseIncidents || []).map((inc) =>
        inc.uid === targetUid ? { ...inc, resolved: true } : inc
      );

      store.registeredUsersHighWatermark = Object.keys(store.users).length;
      writeStore(store, true);
      await flushStoreToCloud(store);
      emitAdminEvent('admin_users_update', { deletedUid: targetUid });

      realtimeBus.emit('event', {
        targetUid,
        type: 'force_logout',
        data: { reason },
      });

      if (isValidEmailAddress(userEmail)) {
        await sendEvolysEmail({
          store,
          to: [userEmail],
          subject: '[EVOLYS] Compte supprimé définitivement',
          html: `<div style="font-family:sans-serif;max-width:600px;margin:auto;padding:20px;">
            <h2 style="color:#b91c1c;">Compte EVOLYS supprimé</h2>
            <p>${escapeHtml(reason)}</p>
            <p style="font-size:12px;color:#666;margin-top:20px;">Support EVOLYS · ${SUPPORT_EMAIL}</p>
          </div>`,
        });
      }

      res.json({ ok: true, deletedUid: targetUid, bannedIdentifiers: idKeys });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/abuse/:id/dismiss', requireBearerAuth, requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const incidentId = String(req.params.id || '').trim();
      const store = readStore();
      let found = false;
      store.abuseIncidents = (store.abuseIncidents || []).map((inc) => {
        if (inc.id === incidentId) {
          found = true;
          return { ...inc, resolved: true };
        }
        return inc;
      });
      if (!found) {
        res.status(404).json({ error: 'Incident introuvable.' });
        return;
      }
      writeStore(store);
      emitAdminEvent('admin_abuse_alert', { resolvedId: incidentId });
      res.json({ ok: true });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- BUSINESS WORKSPACE ENDPOINTS ($2.99/mo Multi-Client Agency Portal) ---
  app.get('/api/business/clients', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const user = store.users[req.authUid!];
      if (!isBusinessPlanUser(user)) {
        res.status(403).json({
          error: 'L’espace multi-clients est réservé au compte Business (2,99 $/mois · 1 800 FCFA).',
          code: 'BUSINESS_PLAN_REQUIRED',
        });
        return;
      }
      const clients = (store.businessClients[req.authUid!] || []).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      );
      res.json({ clients });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/business/clients', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const user = store.users[req.authUid!];
      if (!isBusinessPlanUser(user)) {
        res.status(403).json({
          error: 'Passez au compte Business (2,99 $/mois) pour créer et enregistrer des CV clients.',
          code: 'BUSINESS_PLAN_REQUIRED',
        });
        return;
      }

      const body = req.body || {};
      const clientId = String(body.id || '').trim() || `bcli_${crypto.randomBytes(8).toString('hex')}`;
      const rawCv = (body.cvData && typeof body.cvData === 'object' ? body.cvData : {}) as Partial<StructuredCvData>;
      const normalizedCv: StructuredCvData = {
        fullName: String(rawCv.fullName || body.clientName || 'Nouveau Client').trim().slice(0, 120),
        headline: String(rawCv.headline || body.targetRole || '').trim().slice(0, 160),
        email: String(rawCv.email || body.clientEmail || '').trim().slice(0, 160),
        phone: String(rawCv.phone || body.clientPhone || '').trim().slice(0, 60),
        location: String(rawCv.location || '').trim().slice(0, 120),
        links: Array.isArray(rawCv.links) ? rawCv.links.map((l) => String(l)).slice(0, 6) : [],
        summary: String(rawCv.summary || '').trim().slice(0, 2000),
        experiences: Array.isArray(rawCv.experiences) ? rawCv.experiences.slice(0, 12) : [],
        education: Array.isArray(rawCv.education) ? rawCv.education.slice(0, 8) : [],
        skills: Array.isArray(rawCv.skills) ? rawCv.skills.map((s) => String(s)).slice(0, 30) : [],
        languages: Array.isArray(rawCv.languages) ? rawCv.languages.map((l) => String(l)).slice(0, 10) : [],
        certifications: Array.isArray(rawCv.certifications)
          ? rawCv.certifications.map((c) => String(c)).slice(0, 12)
          : [],
        interests: Array.isArray(rawCv.interests)
          ? rawCv.interests.map((i) => String(i)).slice(0, 12)
          : [],
        additionalInfo: typeof rawCv.additionalInfo === 'string'
          ? rawCv.additionalInfo.trim().slice(0, 1000)
          : '',
      };

      const nowIso = new Date().toISOString();
      const existingList = store.businessClients[req.authUid!] || [];
      const existingIdx = existingList.findIndex((c) => c.id === clientId);

      const record: BusinessClientServer = {
        id: clientId,
        clientName: String(body.clientName || normalizedCv.fullName || 'Client').trim().slice(0, 120),
        clientEmail: String(body.clientEmail || normalizedCv.email || '').trim().slice(0, 160) || undefined,
        clientPhone: String(body.clientPhone || normalizedCv.phone || '').trim().slice(0, 60) || undefined,
        targetRole: String(body.targetRole || normalizedCv.headline || '').trim().slice(0, 160) || undefined,
        atsScore: Math.max(0, Math.min(100, Number(body.atsScore || 78))),
        notes: String(body.notes || '').trim().slice(0, 1000) || undefined,
        cvData: normalizedCv,
        extractedText:
          typeof body.extractedText === 'string' && body.extractedText.trim()
            ? body.extractedText.slice(0, 16000)
            : formatStructuredCvTextServer(normalizedCv),
        updatedAt: nowIso,
        createdAt: existingIdx >= 0 ? existingList[existingIdx].createdAt : nowIso,
      };

      const nextList =
        existingIdx >= 0
          ? existingList.map((c, idx) => (idx === existingIdx ? record : c))
          : [record, ...existingList];

      store.businessClients[req.authUid!] = nextList.slice(0, 150);
      writeStore(store);
      await flushStoreToCloud(store);

      res.json({ ok: true, client: record, clients: store.businessClients[req.authUid!] });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.delete('/api/business/clients/:id', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const user = store.users[req.authUid!];
      if (!isBusinessPlanUser(user)) {
        res.status(403).json({
          error: 'Accès réservé au compte Business (2,99 $/mois).',
          code: 'BUSINESS_PLAN_REQUIRED',
        });
        return;
      }
      const clientId = String(req.params.id || '').trim();
      const existing = store.businessClients[req.authUid!] || [];
      store.businessClients[req.authUid!] = existing.filter((c) => c.id !== clientId);
      writeStore(store);
      await flushStoreToCloud(store);
      res.json({ ok: true });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post(
    '/api/admin/applications/:id/dispatch',
    requireBearerAuth,
    requireAdminAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const appId = String(req.params.id || '').trim();
        const { companyEmail, alreadySentViaGmail } = req.body || {};
        const store = readStore();
        const relay = store.relayApplications[appId];
        if (!relay) {
          res.status(404).json({ error: 'Candidature introuvable.' });
          return;
        }
        if (typeof companyEmail === 'string' && companyEmail.trim()) {
          const cleanEmail = sanitizeEmailHeader(companyEmail).slice(0, 200);
          if (!isValidEmailAddress(cleanEmail)) {
            res.status(400).json({ error: 'Adresse e-mail entreprise invalide.' });
            return;
          }
          relay.companyEmail = cleanEmail;
          const key = cleanEmail.toLowerCase();
          store.companyContacts[key] = {
            ...(store.companyContacts[key] || {}),
            id: store.companyContacts[key]?.id || `cmp_${crypto.randomBytes(6).toString('hex')}`,
            email: cleanEmail,
            companyName: store.companyContacts[key]?.companyName || relay.company,
            lastJobTitle: relay.jobTitle,
            source: store.companyContacts[key]?.source || 'application',
            addedAt: store.companyContacts[key]?.addedAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
        }

        const appOrigin = resolveAppOrigin(req);
        const feedbackUrl = `${appOrigin}/?recruiter_feedback=${encodeURIComponent(relay.recruiterToken)}`;

        if (alreadySentViaGmail === true) {
          const nowIso = new Date().toISOString();
          relay.status = 'sent_to_company';
          relay.sentToCompanyAt = nowIso;
          relay.updatedAt = nowIso;
          relay.emailDeliveryMode = 'admin_gmail';
          store.relayApplications[relay.id] = relay;
          syncWorkspaceRelayApp(store, relay);

          pushNotificationInStore(store, relay.ownerUid, {
            title: `Candidature soumise chez ${relay.company}`,
            body: `EVOLYS a transmis votre dossier complet (3 fichiers PDF joints) pour « ${relay.jobTitle} ».`,
            category: 'application',
            actionView: 'applications',
            meta: { relayId: relay.id, company: relay.company, jobTitle: relay.jobTitle },
          });

          realtimeBus.emit('event', { targetUid: relay.ownerUid, type: 'application_update', data: relay });
          realtimeBus.emit('event', { targetRole: 'admin', type: 'application_update', data: relay });
          writeStore(store);

          res.json({
            ok: true,
            relay,
            deliveredViaResend: true,
            deliveryMode: 'admin_gmail',
            attachmentsCount: 3,
            feedbackUrl,
            supportSender: APPLICATION_SENDER_EMAIL,
            clientSupportEmail: CLIENT_SUPPORT_EMAIL,
          });
          return;
        }

        const { deliveredViaResend, deliveryMode, emailError, attachmentsCount } =
          await dispatchRelayApplication(store, relay, appOrigin);
        writeStore(store);

        res.json({
          ok: true,
          relay,
          deliveredViaResend,
          deliveryMode,
          emailError,
          attachmentsCount,
          feedbackUrl,
          supportSender: APPLICATION_SENDER_EMAIL,
          clientSupportEmail: CLIENT_SUPPORT_EMAIL,
        });
      } catch (err) {
        handleApiError(res, err);
      }
    }
  );

  // Admin 1-click AI lookup for missing company recruitment email
  app.post(
    '/api/admin/applications/:id/find-email',
    requireBearerAuth,
    requireAdminAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const appId = String(req.params.id || '').trim();
        const store = readStore();
        const relay = store.relayApplications[appId];
        if (!relay) {
          res.status(404).json({ error: 'Candidature introuvable.' });
          return;
        }

        // Check existing saved company contacts first
        const existingContact = findContactForRelay(store, {
          company: relay.company,
          jobUrl: relay.jobUrl,
        });
        if (existingContact?.email && !isPortalEmailAddress(existingContact.email, relay.jobUrl)) {
          relay.companyEmail = existingContact.email;
          if (!relay.companyPhone && existingContact.phone) relay.companyPhone = existingContact.phone;
          relay.updatedAt = new Date().toISOString();
          store.relayApplications[relay.id] = relay;
          syncWorkspaceRelayApp(store, relay);
          writeStore(store);
          emitAdminEvent('admin_relay_update', { relayId: relay.id });
          res.json({
            ok: true,
            email: relay.companyEmail,
            phone: relay.companyPhone,
            sourceNote: 'Retrouvé dans les contacts entreprises EVOLYS',
            relay,
          });
          return;
        }

        const found = await findCompanyHrEmailAi({
          company: relay.company,
          jobTitle: relay.jobTitle,
          jobLocation: relay.jobLocation,
          jobUrl: relay.jobUrl,
          jobDescription: relay.jobDescription,
        });

        if (found.email && isValidEmailAddress(found.email)) {
          relay.companyEmail = found.email;
          if (found.phone && !relay.companyPhone) relay.companyPhone = found.phone;
          relay.contactInfo = [
            `E-mail : ${found.email}`,
            relay.companyPhone ? `Tél : ${relay.companyPhone}` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          relay.updatedAt = new Date().toISOString();
          store.relayApplications[relay.id] = relay;
          syncWorkspaceRelayApp(store, relay);

          upsertDiscoveredJobContact(store, {
            companyName: relay.company,
            email: found.email,
            phone: relay.companyPhone,
            contactInfo: relay.contactInfo,
            jobTitle: relay.jobTitle,
            jobUrl: relay.jobUrl,
            locality: relay.jobLocation,
            source: 'application',
          });
          writeStore(store);
          emitAdminEvent('admin_relay_update', { relayId: relay.id });
          emitAdminEvent('admin_contacts_update', { company: relay.company });
        } else if (found.phone && !relay.companyPhone) {
          relay.companyPhone = found.phone;
          relay.updatedAt = new Date().toISOString();
          store.relayApplications[relay.id] = relay;
          writeStore(store);
        }

        res.json({
          ok: Boolean(found.email),
          email: found.email || '',
          phone: found.phone || relay.companyPhone || '',
          sourceNote: found.sourceNote,
          relay,
        });
      } catch (err) {
        handleApiError(res, err);
      }
    }
  );

  // Admin download / preview of real 3-piece application files (CV PDF, Cover Letter PDF, Radar PDF/HTML)
  app.get(
    '/api/admin/applications/:id/files/:piece',
    requireBearerAuth,
    requireAdminAuth,
    (req: AuthenticatedRequest, res: Response) => {
      try {
        const appId = String(req.params.id || '').trim();
        const piece = String(req.params.piece || '').trim().toLowerCase();
        const store = readStore();
        const relay = store.relayApplications[appId];
        if (!relay) {
          res.status(404).json({ error: 'Candidature introuvable.' });
          return;
        }
        const slug = buildSafeRelayFileSlug(relay.candidateName);
        const feedbackUrl = `${resolveAppOrigin(req)}/?recruiter_feedback=${encodeURIComponent(
          relay.recruiterToken
        )}`;

        if (piece === 'cv') {
          const buf = buildCvPdfBuffer(relay.cvData, 'fr');
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', `attachment; filename="1_CV_${slug}_EVOLYS.pdf"`);
          res.send(buf);
          return;
        }
        if (piece === 'letter') {
          const buf = buildCoverLetterPdfBuffer(
            relay.coverLetterText,
            relay.candidateName,
            relay.company,
            relay.jobTitle
          );
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="2_Lettre_Motivation_${slug}_EVOLYS.pdf"`
          );
          res.send(buf);
          return;
        }
        if (piece === 'dossier-pdf') {
          const buf = buildDossierPdfBuffer(relay, 'fr');
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="3_Analyse_Radar_IA_${slug}_EVOLYS.pdf"`
          );
          res.send(buf);
          return;
        }
        if (piece === 'dossier-html') {
          const htmlDoc = buildAnimatedRadarDossierHtml(relay, feedbackUrl);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="3b_Radar_Interactif_EVOLYS_${slug}.html"`
          );
          res.send(htmlDoc);
          return;
        }

        res.status(400).json({ error: 'Pièce demandée invalide (cv, letter, dossier-pdf, dossier-html).' });
      } catch (err) {
        handleApiError(res, err);
      }
    }
  );

  app.post(
    '/api/admin/applications/:id/toggle-auto',
    requireBearerAuth,
    requireAdminAuth,
    (req: AuthenticatedRequest, res: Response) => {
      try {
        const appId = String(req.params.id || '').trim();
        const store = readStore();
        const relay = store.relayApplications[appId];
        if (!relay) {
          res.status(404).json({ error: 'Candidature introuvable.' });
          return;
        }
        relay.autoSendEnabled = Boolean(req.body?.autoSendEnabled);
        relay.updatedAt = new Date().toISOString();
        store.relayApplications[appId] = relay;
        writeStore(store);
        res.json({ ok: true, relay });
      } catch (err) {
        handleApiError(res, err);
      }
    }
  );

  app.post(
    '/api/admin/applications/:id/notify-candidate',
    requireBearerAuth,
    requireAdminAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await ensureStoreHydrated();
        const appId = String(req.params.id || '').trim();
        const { message = '', title = '' } = req.body || {};
        const store = readStore();
        const relay = store.relayApplications[appId];
        if (!relay) {
          res.status(404).json({ error: 'Candidature introuvable.' });
          return;
        }
        const cleanMsg = String(message || relay.aiCandidateMessage || '').trim();
        if (!cleanMsg) {
          res.status(400).json({ error: 'Message candidat requis.' });
          return;
        }
        relay.aiCandidateMessage = cleanMsg;
        relay.updatedAt = new Date().toISOString();
        store.relayApplications[appId] = relay;
        syncWorkspaceRelayApp(store, relay);

        const pushStats: WebPushBatchStats = { targetedDevices: 0, deliveredCount: 0, failedCount: 0 };
        const notif = pushNotificationInStore(
          store,
          relay.ownerUid,
          {
            title: String(title || `Suivi EVOLYS · ${relay.company}`).slice(0, 120),
            body: cleanMsg.slice(0, 420),
            category:
              relay.status === 'interview_invited'
                ? 'interview'
                : relay.status === 'declined'
                  ? 'refusal'
                  : 'application',
            actionView: 'applications',
            meta: { relayId: relay.id, company: relay.company, jobTitle: relay.jobTitle },
          },
          { pushStats }
        );

        if (isValidEmailAddress(relay.candidateEmail)) {
          await sendEvolysEmail({
            store,
            to: [relay.candidateEmail],
            subject: `[EVOLYS] Mise à jour de votre candidature — ${relay.jobTitle} (${relay.company})`,
            html: `<div style="font-family:sans-serif;max-width:600px;margin:auto;padding:20px;">
              <h2 style="color:#0a4d30;">EVOLYS — Suivi de votre candidature</h2>
              <p style="white-space:pre-line;">${escapeHtml(cleanMsg)}</p>
              <p style="font-size:12px;color:#666;margin-top:20px;">Support EVOLYS : ${SUPPORT_EMAIL}</p>
            </div>`,
          });
        }

        writeStore(store);
        await flushPendingWebPushDispatches();
        await flushStoreToCloud(store, [relay.ownerUid]);
        emitAdminEvent('admin_relay_update', { relayId: relay.id });
        res.json({
          ok: true,
          notification: notif,
          relay,
          pushTargetedCount: pushStats.targetedDevices,
          pushDeliveredCount: pushStats.deliveredCount,
        });
      } catch (err) {
        handleApiError(res, err);
      }
    }
  );

  // --- ADMIN NEWSLETTER & COMPANY CONTACTS ---
  app.post('/api/admin/company-contacts', requireBearerAuth, requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const email = sanitizeEmailHeader(req.body?.email).toLowerCase().slice(0, 200);
      const companyName = String(req.body?.companyName || '').trim().slice(0, 140);
      if (!isValidEmailAddress(email)) {
        res.status(400).json({ error: 'Adresse e-mail entreprise valide requise.' });
        return;
      }
      const store = readStore();
      const existing = store.companyContacts[email];
      const contact: CompanyContactServer = {
        ...(existing || {}),
        id: existing?.id || `cmp_${crypto.randomBytes(6).toString('hex')}`,
        email,
        phone: req.body?.phone ? String(req.body.phone).trim().slice(0, 60) : existing?.phone,
        contactInfo: req.body?.contactInfo
          ? String(req.body.contactInfo).trim().slice(0, 240)
          : existing?.contactInfo,
        companyName: companyName || existing?.companyName || email.split('@')[1] || 'Entreprise partenaire',
        lastJobTitle:
          String(req.body?.lastJobTitle || '').trim().slice(0, 120) || existing?.lastJobTitle || undefined,
        locality: req.body?.locality ? String(req.body.locality).trim().slice(0, 120) : existing?.locality,
        jobUrl: req.body?.jobUrl ? String(req.body.jobUrl).trim().slice(0, 400) : existing?.jobUrl,
        source: 'manual',
        addedAt: existing?.addedAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      store.companyContacts[email] = contact;
      writeStore(store);
      emitAdminEvent('admin_contacts_update', { contactId: contact.id });
      res.json({ ok: true, contact });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/newsletter/ai-draft', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const rawAudience = String(req.body?.audience || 'users');
      const audience: 'users' | 'companies' | 'notification' =
        rawAudience === 'companies'
          ? 'companies'
          : rawAudience === 'notification'
            ? 'notification'
            : 'users';
      const topic = String(req.body?.topic || '').trim();
      const segmentFilter = String(req.body?.segmentFilter || 'all').trim();
      const category = String(req.body?.category || 'coach').trim();
      const actionView = String(req.body?.actionView || 'tools').trim();
      const tone = String(req.body?.tone || 'warm_motivating').trim();
      const objective = String(req.body?.objective || (audience === 'companies' ? 'partnership' : 'reengage')).trim();
      const companyNames = Array.isArray(req.body?.companyNames)
        ? req.body.companyNames.map((n: unknown) => String(n || '').trim()).filter(Boolean).slice(0, 8)
        : [];
      const alsoSendEmail = Boolean(req.body?.alsoSendEmail);
      const variationSeed = Number(req.body?.variationSeed || Date.now());
      const previousSubject = String(req.body?.previousSubject || '').trim();

      const creativeAngles = [
        'Accroche directe orientée résultat concret et bénéfice immédiat dès les 10 premiers mots',
        'Micro-storytelling inspirant qui part d’une situation réelle vécue par le destinataire',
        'Angle question ouverte / défi constructif qui déclenche la curiosité et l’action',
        'Style éditorial rythmé, vivant et chaleureux avec un appel à l’action irrésistible',
        'Angle exclusivité / opportunité à saisir maintenant sans lourdeur commerciale',
      ];
      const angle = creativeAngles[Math.abs(variationSeed) % creativeAngles.length];

      const fallbackDraft = draftCreativeAdminMailLocally({
        audience,
        topic,
        segmentFilter,
        category,
        actionView,
        tone,
        objective,
        companyNames,
        alsoSendEmail,
        variationSeed,
        supportEmail: SUPPORT_EMAIL,
      });

      let subject = fallbackDraft.subject;
      let body = fallbackDraft.body;

      const segmentDescription: Record<string, string> = {
        all: 'Tous les utilisateurs EVOLYS',
        subscribed: 'Membres abonnés actifs (à valoriser / fidéliser)',
        trial: 'Utilisateurs en essai gratuit 3 jours (à convertir en leur montrant la valeur)',
        expired: 'Comptes expirés / inactifs à réactiver en douceur',
        single: 'Un utilisateur ciblé personnellement',
      };
      const toneDescription: Record<string, string> = {
        warm_motivating: 'Chaleureux, motivant et proche du lecteur (tutoiement poli ou vouvoiement engageant)',
        bold_punchy: 'Direct, percutant, phrases courtes et énergiques, zéro blabla',
        storytelling: 'Narratif et créatif, s’ouvre sur une mise en situation concrète avant la solution',
        urgent_action: 'Urgence positive et opportuniste, incite à cliquer sans attendre',
        executive_formal: 'Formel, crédible et structuré (idéal direction / partenaires B2B)',
      };
      const objectiveDescription: Record<string, string> = {
        reengage: 'Réactiver l’utilisateur et le ramener dans l’app dès aujourd’hui',
        announce_feature: 'Annoncer une nouveauté / fonctionnalité clé de manière captivante',
        convert_promo: 'Donner envie de débloquer ou renouveler l’accès complet / Missions Promo',
        job_push: 'Pousser les opportunités d’emploi, bourses ou formations disponibles maintenant',
        partnership: 'Nouer un partenariat recrutement B2B clair et orienté gain de temps RH',
      };

      const isNotif = audience === 'notification';
      const systemPrompt = `Tu es directeur éditorial et copywriter créatif chez EVOLYS (${SUPPORT_EMAIL}).
Tu dois rédiger un texte ORIGINAL, VARIÉ et SUR-MESURE qui reflète OBLIGATOIREMENT chaque option sélectionnée ci-dessous.
Interdictions strictes :
- Ne réutilise JAMAIS les formules génériques vues ailleurs (« De nouvelles opportunités locales correspondant à votre profil... »).
- Adapte radicalement le vocabulaire, le rythme et la structure au TON et à l'OBJECTIF demandés.
${isNotif ? '- Format NOTIFICATION PUSH : titre ultra-accrocheur <= 95 caractères, corps clair et mobile-friendly entre 110 et 340 caractères avec un appel à l’action lié à la page cible.' : '- Format E-MAIL / NEWSLETTER : objet <= 110 caractères qui donne envie d’ouvrir, corps structuré et humain (110 à 220 mots), signature EVOLYS.'}
Retourne UNIQUEMENT un objet JSON : { "subject": string, "body": string }`;

      const userPrompt = `Type : ${audience === 'companies' ? 'E-mail B2B Entreprises / Recruteurs' : isNotif ? 'Notification Push In-App & Mobile' : 'Newsletter Utilisateurs EVOLYS'}
Segment cible : ${segmentDescription[segmentFilter] || segmentFilter}
${isNotif ? `Catégorie alerte : ${category}\nPage ouverte au clic : ${actionView}` : ''}
${companyNames.length > 0 ? `Entreprises sélectionnées à personnaliser : ${companyNames.join(', ')}` : ''}
Ton imposé : ${toneDescription[tone] || tone}
Objectif : ${objectiveDescription[objective] || objective}
Angle créatif imposé pour cette version : ${angle}
Sujet / thème libre saisi : ${topic || 'Aucun thème précis — propose un angle frais et pertinent selon les options ci-dessus'}
${alsoSendEmail ? 'Diffusion : Notification + E-mail' : 'Diffusion : App & Push'}
${previousSubject ? `Ne répète surtout pas ce titre précédent et propose une formulation complètement différente : "${previousSubject}"` : ''}`;

      const aiResp = await runResilientJsonAi({
        systemPrompt,
        userPrompt,
        temperature: 0.9,
      });
      if (aiResp?.data && typeof aiResp.data.subject === 'string' && typeof aiResp.data.body === 'string') {
        const aiSubj = aiResp.data.subject.trim();
        const aiBody = aiResp.data.body.trim();
        if (aiSubj && aiBody) {
          subject = aiSubj;
          body = aiBody;
        }
      }
      res.json({ subject, body });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/newsletter/users', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const subject = String(req.body?.subject || '').trim().slice(0, 180);
      const bodyText = String(req.body?.body || '').trim().slice(0, 6000);
      const filter = String(req.body?.filter || 'all');
      const alsoSendEmail = Boolean(req.body?.alsoSendEmail);

      if (!subject || !bodyText) {
        res.status(400).json({ error: 'Objet et contenu de la newsletter requis.' });
        return;
      }

      const store = readStore();
      const adminUser = store.users[req.authUid!];
      const allUsers = Object.values(store.users);
      const targets = allUsers.filter((u) => {
        if (filter === 'subscribed') return u.subscriptionStatus === 'active' && u.plan !== 'trial';
        if (filter === 'trial') return u.plan === 'trial';
        return true;
      });

      const emails: string[] = [];
      const pushStats: WebPushBatchStats = { targetedDevices: 0, deliveredCount: 0, failedCount: 0 };
      const campaignId = `nwl_${crypto.randomBytes(6).toString('hex')}`;
      for (const u of targets) {
        pushNotificationInStore(
          store,
          u.uid,
          {
            title: subject,
            body: bodyText.slice(0, 320),
            category: 'newsletter',
            actionView: 'tools',
          },
          { customId: `${campaignId}_${u.uid}`, skipDedupe: true, pushStats }
        );
        if (isValidEmailAddress(u.email)) emails.push(u.email);
      }

      let emailSentCount = 0;
      if (alsoSendEmail && emails.length > 0) {
        for (const em of emails.slice(0, 50)) {
          const sent = await sendEvolysEmail({
            store,
            to: [em],
            subject,
            html: `<div style="font-family:sans-serif;max-width:600px;margin:auto;padding:20px;">
              <h2 style="color:#0a4d30;">${escapeHtml(subject)}</h2>
              <p style="white-space:pre-line;line-height:1.6;">${escapeHtml(bodyText)}</p>
              <hr style="border:0;border-top:1px solid #eee;margin:20px 0;" />
              <p style="font-size:12px;color:#666;">EVOLYS · ${SUPPORT_EMAIL}</p>
            </div>`,
          });
          if (sent.ok) emailSentCount += 1;
        }
      }

      const campaign: NewsletterCampaignServer = {
        id: campaignId,
        audience: 'users',
        channel: 'in_app_and_email',
        subject,
        body: bodyText,
        recipientCount: targets.length,
        recipientsSample: emails.slice(0, 8),
        sentAt: new Date().toISOString(),
        sentByEmail: adminUser?.email || SUPPORT_EMAIL,
      };
      store.newsletters = [campaign, ...store.newsletters].slice(0, 50);
      writeStore(store);
      await flushPendingWebPushDispatches();
      await flushStoreToCloud(store);
      emitAdminEvent('admin_users_update', { campaignId: campaign.id });

      res.json({
        ok: true,
        campaign,
        pushedCount: targets.length,
        emailSentCount,
        pushTargetedCount: pushStats.targetedDevices,
        pushDeliveredCount: pushStats.deliveredCount,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/notifications', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const title = String(req.body?.title || '').trim().slice(0, 140);
      const bodyText = String(req.body?.body || '').trim().slice(0, 600);
      if (!title || !bodyText) {
        res.status(400).json({ error: 'Titre et message de la notification requis.' });
        return;
      }

      const ALLOWED_CATEGORIES: SmartNotificationServer['category'][] = [
        'coach',
        'job_alert',
        'newsletter',
        'application',
        'interview',
        'academy',
        'promo_reward',
        'boutique',
        'warning',
      ];
      const requestedCategory = String(req.body?.category || 'coach') as SmartNotificationServer['category'];
      const category = ALLOWED_CATEGORIES.includes(requestedCategory) ? requestedCategory : 'coach';

      const ALLOWED_VIEWS: NonNullable<SmartNotificationServer['actionView']>[] = [
        'tools',
        'applications',
        'academy',
        'missions',
        'boutique',
        'analysis',
        'recreate',
        'settings',
      ];
      const requestedView = String(req.body?.actionView || 'tools') as NonNullable<SmartNotificationServer['actionView']>;
      const actionView = ALLOWED_VIEWS.includes(requestedView) ? requestedView : 'tools';

      const rawMode = String(req.body?.targetMode || 'all');
      const targetMode: AdminBroadcastNotificationServer['targetMode'] =
        rawMode === 'subscribed' || rawMode === 'trial' || rawMode === 'expired' || rawMode === 'single'
          ? rawMode
          : 'all';
      const targetUid = typeof req.body?.targetUid === 'string' ? req.body.targetUid.trim() : undefined;
      const alsoSendEmail = Boolean(req.body?.alsoSendEmail);

      const store = readStore();
      const adminUser = store.users[req.authUid!];
      const allUsers = Object.values(store.users);

      let targets: ServerUserRecord[] = [];
      let targetLabel = 'Tous les utilisateurs';
      if (targetMode === 'single') {
        const one = targetUid ? store.users[targetUid] : undefined;
        if (!one) {
          res.status(404).json({ error: 'Utilisateur cible introuvable.' });
          return;
        }
        targets = [one];
        targetLabel = `${one.firstName} ${one.lastName}`.trim() || one.email || one.uid;
      } else if (targetMode === 'subscribed') {
        targets = allUsers.filter((u) => u.subscriptionStatus === 'active' && u.plan !== 'trial');
        targetLabel = 'Abonnés actifs';
      } else if (targetMode === 'trial') {
        targets = allUsers.filter((u) => u.plan === 'trial' && u.subscriptionStatus === 'trialing');
        targetLabel = 'En essai gratuit';
      } else if (targetMode === 'expired') {
        targets = allUsers.filter((u) => u.subscriptionStatus === 'expired' || u.subscriptionStatus === 'canceled');
        targetLabel = 'Essai expiré / Inactifs';
      } else {
        targets = allUsers;
        targetLabel = 'Tous les utilisateurs';
      }

      const broadcastId = `admntf_${crypto.randomBytes(6).toString('hex')}`;
      const emails: string[] = [];
      const pushStats: WebPushBatchStats = { targetedDevices: 0, deliveredCount: 0, failedCount: 0 };
      for (const u of targets) {
        pushNotificationInStore(
          store,
          u.uid,
          {
            title,
            body: bodyText,
            category,
            actionView,
          },
          { customId: `${broadcastId}_${u.uid}`, skipDedupe: true, pushStats }
        );
        if (isValidEmailAddress(u.email)) {
          emails.push(u.email);
        }
      }

      let emailSentCount = 0;
      if (alsoSendEmail && emails.length > 0) {
        for (const em of emails.slice(0, 50)) {
          const sent = await sendEvolysEmail({
            store,
            to: [em],
            subject: title,
            html: `<div style="font-family:sans-serif;max-width:600px;margin:auto;padding:20px;">
              <h2 style="color:#0a4d30;">${escapeHtml(title)}</h2>
              <p style="white-space:pre-line;line-height:1.6;">${escapeHtml(bodyText)}</p>
              <hr style="border:0;border-top:1px solid #eee;margin:20px 0;" />
              <p style="font-size:12px;color:#666;">Notification officielle EVOLYS · ${SUPPORT_EMAIL}</p>
            </div>`,
          });
          if (sent.ok) emailSentCount += 1;
        }
      }

      const record: AdminBroadcastNotificationServer = {
        id: broadcastId,
        title,
        body: bodyText,
        category,
        actionView,
        targetMode,
        targetUid: targetMode === 'single' ? targetUid : undefined,
        targetLabel,
        recipientCount: targets.length,
        emailSentCount,
        createdAt: new Date().toISOString(),
        sentByEmail: adminUser?.email || SUPPORT_EMAIL,
      };
      store.adminNotifications = [record, ...(store.adminNotifications || [])].slice(0, 50);
      writeStore(store);
      await flushPendingWebPushDispatches();
      await flushStoreToCloud(store);
      emitAdminEvent('admin_users_update', { adminNotificationId: record.id });

      res.json({
        ok: true,
        pushedCount: targets.length,
        emailSentCount,
        pushTargetedCount: pushStats.targetedDevices,
        pushDeliveredCount: pushStats.deliveredCount,
        record,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/newsletter/companies', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const subject = sanitizeEmailHeader(req.body?.subject).slice(0, 180);
      const bodyText = String(req.body?.body || '').trim().slice(0, 6000);
      const sendViaServerMailer = Boolean(req.body?.sendViaServerMailer);
      const recipients: string[] = Array.isArray(req.body?.recipients)
        ? req.body.recipients
            .map((e: unknown) => sanitizeEmailHeader(e))
            .filter((e: string) => isValidEmailAddress(e))
        : [];
      if (!subject || !bodyText || recipients.length === 0) {
        res.status(400).json({ error: 'Destinataires valides, objet et message requis.' });
        return;
      }

      const store = readStore();
      const adminUser = store.users[req.authUid!];
      let emailSentCount = 0;
      let emailFailedCount = 0;
      let deliveryMode: string = 'gmail';

      if (sendViaServerMailer) {
        for (const em of recipients.slice(0, 50)) {
          const sent = await sendEvolysEmail({
            store,
            to: [em],
            subject,
            html: `<div style="font-family:system-ui,sans-serif;max-width:620px;margin:auto;padding:22px;color:#111814;">
              <h2 style="color:#0a4d30;margin-top:0;">${escapeHtml(subject)}</h2>
              <p style="white-space:pre-line;line-height:1.6;">${escapeHtml(bodyText)}</p>
              <hr style="border:0;border-top:1px solid #e5e7eb;margin:20px 0;" />
              <p style="font-size:12px;color:#5d6a62;">EVOLYS Recrutement · ${SUPPORT_EMAIL}</p>
            </div>`,
          });
          if (sent.ok) {
            emailSentCount += 1;
            deliveryMode = sent.mode;
          } else {
            emailFailedCount += 1;
          }
        }
        if (emailSentCount === 0 && emailFailedCount > 0) {
          writeStore(store);
          res.status(502).json({
            error:
              'Aucun e-mail n’a pu être expédié via Gmail / iCloud SMTP. Vérifiez votre connexion expéditeur ci-dessus.',
          });
          return;
        }
      }

      const campaign: NewsletterCampaignServer = {
        id: `nwl_${crypto.randomBytes(6).toString('hex')}`,
        audience: 'companies',
        channel: sendViaServerMailer ? 'admin_mailer' : 'gmail',
        subject,
        body: bodyText,
        recipientCount: recipients.length,
        recipientsSample: recipients.slice(0, 10),
        sentAt: new Date().toISOString(),
        sentByEmail: adminUser?.email || SUPPORT_EMAIL,
      };
      store.newsletters = [campaign, ...store.newsletters].slice(0, 50);
      writeStore(store);
      emitAdminEvent('admin_contacts_update', { campaignId: campaign.id });
      res.json({ ok: true, campaign, emailSentCount, emailFailedCount, deliveryMode });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- PUBLIC RECRUITER FEEDBACK PORTAL (NEVER EXPIRES UNLESS CANDIDATE DELETED APPLICATION) ---
  app.get('/api/recruiter/feedback/:token', (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || '').trim();
      if (!token) {
        res.status(400).json({ error: 'Jeton recruteur manquant.' });
        return;
      }
      const store = readStore();
      if (store.deletedRelayTokens?.[token]) {
        res.status(410).json({
          error:
            'Cette candidature a été retirée et supprimée par le candidat ; ce lien recruteur a expiré.',
          code: 'CANDIDATE_DELETED',
        });
        return;
      }
      const relay = Object.values(store.relayApplications).find((a) => a.recruiterToken === token);
      if (!relay) {
        res.status(404).json({ error: 'Lien d’évaluation recruteur introuvable.' });
        return;
      }

      res.json({
        application: {
          id: relay.id,
          candidateName: relay.candidateName,
          candidateEmail: relay.candidateEmail,
          candidatePhone: relay.candidatePhone,
          company: relay.company,
          jobTitle: relay.jobTitle,
          jobLocation: relay.jobLocation,
          atsScore: relay.atsScore,
          matchScore: relay.matchScore,
          cvData: relay.cvData,
          coverLetterText: relay.coverLetterText,
          adminDossier: relay.adminDossier,
          status: relay.status,
          sentToCompanyAt: relay.sentToCompanyAt || relay.createdAt,
          recruiterFeedback: relay.recruiterFeedback,
        },
        supportEmail: CLIENT_SUPPORT_EMAIL,
        relaySenderEmail: APPLICATION_SENDER_EMAIL,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/recruiter/feedback/:token', async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || '').trim();
      const store = readStore();
      if (store.deletedRelayTokens?.[token]) {
        res.status(410).json({
          error:
            'Cette candidature a été retirée et supprimée par le candidat ; ce lien recruteur a expiré.',
          code: 'CANDIDATE_DELETED',
        });
        return;
      }
      const relay = Object.values(store.relayApplications).find((a) => a.recruiterToken === token);
      if (!relay) {
        res.status(404).json({ error: 'Lien d’évaluation recruteur introuvable.' });
        return;
      }

      const b = req.body || {};
      const decision = b.decision === 'yes' ? 'yes' : b.decision === 'no' ? 'no' : null;
      if (!decision) {
        res.status(400).json({ error: 'Veuillez sélectionner Oui ou Non.' });
        return;
      }

      const interviewLink =
        decision === 'yes' && b.interviewLink ? validateOptionalHttpLink(b.interviewLink) : '';

      const feedback: RecruiterFeedbackServer = {
        decision,
        respondedAt: new Date().toISOString(),
        recruiterName: String(b.recruiterName || '').trim().slice(0, 120) || undefined,
        highlights: String(b.highlights || '').trim().slice(0, 1500) || undefined,
        interviewDate: String(b.interviewDate || '').trim().slice(0, 40) || undefined,
        interviewTime: String(b.interviewTime || '').trim().slice(0, 20) || undefined,
        interviewMode:
          b.interviewMode === 'online' ? 'online' : b.interviewMode === 'in_person' ? 'in_person' : undefined,
        interviewLocation: String(b.interviewLocation || '').trim().slice(0, 400) || undefined,
        interviewLink: interviewLink || undefined,
        companyNotes: String(b.companyNotes || '').trim().slice(0, 1500) || undefined,
        candidateQuestions: String(b.candidateQuestions || '').trim().slice(0, 1500) || undefined,
        refusalReason: String(b.refusalReason || '').trim().slice(0, 1000) || undefined,
      };

      const aiMessage = await generateCandidateOutcomeMessage(relay, feedback);

      relay.recruiterFeedback = feedback;
      relay.aiCandidateMessage = aiMessage;
      relay.status = decision === 'yes' ? 'interview_invited' : 'declined';
      relay.updatedAt = new Date().toISOString();
      store.relayApplications[relay.id] = relay;
      syncWorkspaceRelayApp(store, relay);

      // Push smart notification to Candidate
      pushNotificationInStore(store, relay.ownerUid, {
        title:
          decision === 'yes'
            ? `Entretien confirmé chez ${relay.company} !`
            : `Réponse de ${relay.company} concernant votre candidature`,
        body: aiMessage.slice(0, 420),
        category: decision === 'yes' ? 'interview' : 'refusal',
        actionView: 'applications',
        meta: {
          relayId: relay.id,
          company: relay.company,
          jobTitle: relay.jobTitle,
          ...(feedback.interviewDate ? { interviewDate: feedback.interviewDate } : {}),
          ...(feedback.interviewTime ? { interviewTime: feedback.interviewTime } : {}),
          ...(feedback.interviewLocation ? { interviewLocation: feedback.interviewLocation } : {}),
          ...(feedback.interviewLink ? { interviewLink: feedback.interviewLink } : {}),
        },
      });

      // Notify Admin in real time
      notifyAllAdmins(store, {
        title:
          decision === 'yes'
            ? `Entretien OUI · ${relay.company} → ${relay.candidateName}`
            : `Refus reçu · ${relay.company} → ${relay.candidateName}`,
        body:
          decision === 'yes'
            ? `Le recruteur invite ${relay.candidateName} (${feedback.interviewDate || 'Date à confirmer'}). Message IA transmis au candidat.`
            : `Le recruteur a décliné la candidature pour « ${relay.jobTitle} ». Message IA constructif envoyé au candidat.`,
        category: decision === 'yes' ? 'interview' : 'refusal',
        actionView: 'admin',
        meta: { relayId: relay.id, company: relay.company, jobTitle: relay.jobTitle },
      });

      writeStore(store);

      // Optional e-mail delivery to candidate
      if (isValidEmailAddress(relay.candidateEmail)) {
        await sendEvolysEmail({
          store,
          to: [relay.candidateEmail],
          subject:
            decision === 'yes'
              ? `[EVOLYS] Invitation à un entretien chez ${relay.company} — ${relay.jobTitle}`
              : `[EVOLYS] Retour sur votre candidature — ${relay.jobTitle} (${relay.company})`,
          html: `<div style="font-family:sans-serif;max-width:600px;margin:auto;padding:20px;">
            <h2 style="color:#0a4d30;">EVOLYS — Réponse recruteur</h2>
            <p style="white-space:pre-line;line-height:1.6;">${escapeHtml(aiMessage)}</p>
            <p style="font-size:12px;color:#666;margin-top:20px;">Support EVOLYS : ${SUPPORT_EMAIL}</p>
          </div>`,
        });
      }

      await flushPendingWebPushDispatches();
      await flushStoreToCloud(store, [relay.ownerUid]);
      realtimeBus.emit('event', { targetRole: 'admin', type: 'recruiter_feedback', data: relay });
      realtimeBus.emit('event', { targetUid: relay.ownerUid, type: 'application_update', data: relay });

      res.json({
        ok: true,
        decision,
        aiCandidateMessage: aiMessage,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- PROMO MISSIONS & CONTENUS EVOLYS (+1 FREE MONTH ON ADMIN VALIDATION) ---
  const PROMO_MIME_ALLOWLIST: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/webp': '.webp',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
  };
  const PROMO_EXT_MIME: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
  };

  function resolvePromoMediaDir(): string {
    const dir = path.resolve(activeDataDir, 'promo-media');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  app.get('/api/promo-tasks', requireBearerAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const mySubmissions = Object.values(store.promoTasks || {})
        .filter((item) => item.ownerUid === uid)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const approvedMonthsCount = mySubmissions.filter((s) => s.status === 'approved').length;
      res.json({ submissions: mySubmissions, approvedMonthsCount });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/promo-tasks/submit', requireBearerAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      if (!user) {
        res.status(401).json({ error: 'Compte utilisateur introuvable.' });
        return;
      }

      const body = req.body || {};
      const taskType: PromoTaskSubmissionServer['taskType'] =
        body.taskType === 'promo_video'
          ? 'promo_video'
          : body.taskType === 'promo_poster'
            ? 'promo_poster'
            : 'social_share';
      const title = String(body.title || '').trim().slice(0, 140);
      const description = String(body.description || '').trim().slice(0, 1200);
      const socialHandle = String(body.socialHandle || '').trim().slice(0, 120) || undefined;
      const externalUrl = body.externalUrl ? validateOptionalHttpLink(body.externalUrl) : '';

      if (!title) {
        res.status(400).json({ error: 'Veuillez donner un titre à votre création ou mission.' });
        return;
      }

      let mediaFileName: string | undefined;
      let mediaMimeType: string | undefined;
      let mediaUrl: string | undefined;

      if (typeof body.mediaBase64 === 'string' && body.mediaBase64.trim()) {
        const rawMedia = body.mediaBase64.trim();
        let detectedMime = String(body.mediaMimeType || '').toLowerCase().trim();
        let base64Payload = rawMedia;
        const dataUrlMatch = /^data:([a-zA-Z0-9.+/-]+);base64,(.+)$/.exec(rawMedia);
        if (dataUrlMatch) {
          detectedMime = dataUrlMatch[1].toLowerCase();
          base64Payload = dataUrlMatch[2];
        }
        const ext = PROMO_MIME_ALLOWLIST[detectedMime];
        if (!ext) {
          res.status(400).json({
            error: 'Format de média non pris en charge. Utilisez MP4, WEBM, MOV, PNG, JPG ou WEBP.',
          });
          return;
        }
        const buffer = Buffer.from(base64Payload, 'base64');
        if (buffer.length === 0 || buffer.length > 15 * 1024 * 1024) {
          res.status(400).json({
            error: 'Le fichier média doit être inférieur à 15 Mo (ou partagez un lien public ci-dessous).',
          });
          return;
        }

        const promoDir = resolvePromoMediaDir();
        const safeName = `promo_${crypto.randomBytes(10).toString('hex')}${ext}`;
        const destPath = path.resolve(promoDir, safeName);
        if (!destPath.startsWith(promoDir + path.sep)) {
          res.status(400).json({ error: 'Chemin de fichier invalide.' });
          return;
        }
        fs.writeFileSync(destPath, buffer);
        mediaFileName = safeName;
        mediaMimeType = detectedMime;
        mediaUrl = `/api/promo-tasks/media/${encodeURIComponent(safeName)}`;
      }

      if (!mediaUrl && !externalUrl) {
        res.status(400).json({
          error: 'Veuillez importer une vidéo/affiche ou coller le lien de votre publication EVOLYS.',
        });
        return;
      }

      const submission: PromoTaskSubmissionServer = {
        id: `prm_${crypto.randomBytes(8).toString('hex')}`,
        ownerUid: uid,
        authorName: `${user.firstName} ${user.lastName}`.trim() || 'Membre EVOLYS',
        authorEmail: user.email || user.phone || user.identifierKey,
        taskType,
        title,
        description,
        socialHandle,
        externalUrl: externalUrl || undefined,
        mediaFileName,
        mediaMimeType,
        mediaUrl,
        status: 'pending',
        createdAt: new Date().toISOString(),
      };

      store.promoTasks[submission.id] = submission;

      notifyAllAdmins(store, {
        title: `Nouvelle création promo EVOLYS : ${submission.authorName}`,
        body: `Mission « ${submission.title} » soumise pour validation (+1 mois gratuit).`,
        category: 'promo_reward',
        actionView: 'admin',
      });

      writeStore(store);
      realtimeBus.emit('event', { targetRole: 'admin', type: 'admin_promo_task', data: submission });

      res.json({ ok: true, submission });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/promo-tasks/media/:filename', (req: Request, res: Response) => {
    try {
      const filename = String(req.params.filename || '').trim();
      if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
        res.status(400).json({ error: 'Nom de fichier invalide.' });
        return;
      }
      const promoDir = resolvePromoMediaDir();
      const targetPath = path.resolve(promoDir, filename);
      if (!targetPath.startsWith(promoDir + path.sep) || !fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'Média introuvable.' });
        return;
      }
      const ext = path.extname(filename).toLowerCase();
      const mime = PROMO_EXT_MIME[ext];
      if (!mime) {
        res.status(403).json({ error: 'Type de fichier refusé.' });
        return;
      }
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      } else {
        res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      }
      fs.createReadStream(targetPath).pipe(res);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post(
    '/api/admin/promo-tasks/:id/review',
    requireBearerAuth,
    requireAdminAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const taskId = String(req.params.id || '').trim();
        const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
        const feedback = String(req.body?.feedback || '').trim().slice(0, 600);
        if (!decision) {
          res.status(400).json({ error: 'Décision invalide (approved ou rejected).' });
          return;
        }

        const store = readStore();
        const task = store.promoTasks[taskId];
        if (!task) {
          res.status(404).json({ error: 'Soumission promo introuvable.' });
          return;
        }

        task.status = decision;
        task.adminFeedback = feedback || undefined;
        task.reviewedAt = new Date().toISOString();

        let updatedUser: ReturnType<typeof sanitizeUserResponse> | undefined;

        if (decision === 'approved') {
          const rewardDays = 30;
          task.rewardGrantedDays = rewardDays;
          const user = store.users[task.ownerUid];
          if (user) {
            const baseMs = Math.max(Date.now(), new Date(user.trialEndsAt).getTime() || Date.now());
            const extendedEndsAt = new Date(baseMs + rewardDays * 24 * 60 * 60 * 1000).toISOString();
            user.trialEndsAt = extendedEndsAt;
            user.promoAccessEndsAt = extendedEndsAt;
            if (user.plan === 'trial' || user.subscriptionStatus === 'expired' || user.subscriptionStatus === 'canceled') {
              user.plan = 'standard';
              user.subscriptionStatus = 'active';
            }
            store.users[user.uid] = user;
            updatedUser = sanitizeUserResponse(user);

            pushNotificationInStore(store, user.uid, {
              title: 'Mission validée · +1 mois gratuit offert sur EVOLYS !',
              body: `Bravo ${user.firstName} ! Votre création « ${task.title} » a été approuvée par l’équipe EVOLYS. Vous bénéficiez de 30 jours supplémentaires offerts.${feedback ? ` Mot de l’équipe : ${feedback}` : ''}`,
              category: 'promo_reward',
              actionView: 'missions',
            });

            if (isValidEmailAddress(user.email)) {
              await sendEvolysEmail({
                store,
                to: [user.email],
                subject: '[EVOLYS] Bravo ! +1 mois gratuit débloqué sur votre compte',
                html: `<div style="font-family:sans-serif;max-width:600px;margin:auto;padding:20px;">
                  <h2 style="color:#0a4d30;">Récompense EVOLYS débloquée (+30 jours)</h2>
                  <p>Bonjour ${escapeHtml(user.firstName)},</p>
                  <p>Votre création promotionnelle <strong>« ${escapeHtml(task.title)} »</strong> a été validée par notre équipe !</p>
                  <p>Votre accès EVOLYS a été prolongé gratuitement d'un mois complet.</p>
                  ${feedback ? `<p>Note de l'équipe : ${escapeHtml(feedback)}</p>` : ''}
                  <p style="font-size:12px;color:#666;margin-top:20px;">EVOLYS · ${SUPPORT_EMAIL}</p>
                </div>`,
              });
            }
          }
        } else {
          const user = store.users[task.ownerUid];
          if (user) {
            pushNotificationInStore(store, user.uid, {
              title: 'Votre soumission promo nécessite un ajustement',
              body: feedback || `Votre création « ${task.title} » n’a pas encore pu être validée. Vous pouvez soumettre une version améliorée depuis l’onglet Missions.`,
              category: 'promo_reward',
              actionView: 'missions',
            });
          }
        }

        store.promoTasks[taskId] = task;
        writeStore(store);

        emitAdminEvent('admin_promo_task', { taskId, decision });
        if (updatedUser) {
          realtimeBus.emit('event', {
            targetUid: task.ownerUid,
            type: 'account_updated',
            data: updatedUser,
          });
        }

        res.json({ ok: true, submission: task, user: updatedUser });
      } catch (err) {
        handleApiError(res, err);
      }
    }
  );

  function stripDocumentForClient(doc: AcademySourceDocumentServer) {
    return {
      id: doc.id,
      ownerUid: doc.ownerUid,
      authorName: doc.authorName,
      authorRole: doc.authorRole,
      isOfficialAdmin: doc.isOfficialAdmin,
      title: doc.title,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      summary: doc.summary,
      suggestedTopic: doc.suggestedTopic,
      suggestedLevel: doc.suggestedLevel,
      keyConcepts: doc.keyConcepts,
      visibility: doc.visibility,
      usageCount: doc.usageCount,
      createdAt: doc.createdAt,
    };
  }

  function cloneCourseTemplateForCommunity(course: AcademyCourseServer): AcademyCourseServer {
    return {
      ...course,
      isPublished: true,
      days: (course.days || []).map((d) => ({
        ...d,
        completed: false,
        completedAt: undefined,
      })),
    };
  }

  function cloneCourseTemplateForEnrollment(
    entry: CommunityAcademyCourseServer
  ): AcademyCourseServer {
    const nowIso = new Date().toISOString();
    return {
      ...entry.course,
      id: `acad_${crypto.randomBytes(7).toString('hex')}`,
      sourceType: entry.sourceType || 'community',
      sourceDocumentId: entry.sourceDocumentId,
      sourceDocumentTitle: entry.sourceDocumentTitle,
      authorName: entry.authorName,
      authorRole: entry.authorRole,
      communityCourseId: entry.id,
      isPublished: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      days: (entry.course.days || []).map((d) => ({
        ...d,
        completed: false,
        completedAt: undefined,
      })),
    };
  }

  function publishCourseToCommunityStore(
    store: StoreShape,
    ownerUid: string,
    user: ServerUserRecord | undefined,
    course: AcademyCourseServer
  ): CommunityAcademyCourseServer {
    const isAdmin = Boolean(user && (isAdminEmail(user.email) || isAdminEmail(user.identifierKey)));
    const authorName = user
      ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || (isAdmin ? 'Équipe EVOLYS' : 'Membre EVOLYS')
      : course.authorName || 'Membre EVOLYS';
    const existingEntry = Object.values(store.academyCommunityCourses || {}).find(
      (c) => c.id === course.communityCourseId || (c.ownerUid === ownerUid && c.course.id === course.id)
    );
    const entryId = existingEntry?.id || `comm_${crypto.randomBytes(7).toString('hex')}`;
    const publishedAt = new Date().toISOString();
    const published: CommunityAcademyCourseServer = {
      id: entryId,
      ownerUid,
      authorName,
      authorRole: isAdmin ? 'admin' : 'user',
      isOfficialAdmin: isAdmin,
      sourceType: course.sourceType || (isAdmin ? 'admin_document' : 'community'),
      sourceDocumentId: course.sourceDocumentId,
      sourceDocumentTitle: course.sourceDocumentTitle,
      skillTopic: course.skillTopic,
      level: course.level,
      estimatedOutcome: course.estimatedOutcome,
      lessonsCount: Array.isArray(course.days) ? course.days.length : 6,
      enrollCount: existingEntry?.enrollCount || 0,
      coverImageUrl: course.coverImageUrl,
      coverSourceName: course.coverSourceName,
      webResources: course.webResources || [],
      course: {
        ...cloneCourseTemplateForCommunity(course),
        communityCourseId: entryId,
        authorName,
        authorRole: isAdmin ? 'admin' : 'user',
      },
      createdAt: existingEntry?.createdAt || publishedAt,
      publishedAt,
    };
    if (!store.academyCommunityCourses) store.academyCommunityCourses = {};
    store.academyCommunityCourses[entryId] = published;
    course.isPublished = true;
    course.communityCourseId = entryId;
    return published;
  }

  // --- SKILL ACADEMY (DUOLINGO-STYLE PROGRESSIVE SKILL PATHS, ZERO-LOGIN COMPATIBLE) ---
  app.get('/api/academy/state', async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const uid = resolveOptionalAuthUid(req);
      if (!uid) {
        res.json({
          guest: true,
          state: { xpTotal: 0, streakDays: 0, courses: [] },
        });
        return;
      }
      const store = readStore();
      const state: AcademyStateServer = store.academy[uid] || {
        xpTotal: 0,
        streakDays: 0,
        courses: [],
      };
      res.json({ state });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/academy/documents', (req: AuthenticatedRequest, res: Response) => {
    try {
      const uid = resolveOptionalAuthUid(req);
      const store = readStore();
      const docs = Object.values(store.academyDocuments || {})
        .filter((d) => d.visibility === 'public' || d.isOfficialAdmin || (uid && d.ownerUid === uid))
        .sort((a, b) => {
          if (a.isOfficialAdmin !== b.isOfficialAdmin) return a.isOfficialAdmin ? -1 : 1;
          return b.createdAt.localeCompare(a.createdAt);
        })
        .map(stripDocumentForClient);
      res.json({ documents: docs });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/academy/documents', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      const isAdmin = Boolean(
        isAdminEmail(user?.email || req.authProfile?.email) || isAdminEmail(user?.identifierKey)
      );
      const title = String(req.body?.title || '').trim().slice(0, 120);
      const fileName = String(req.body?.fileName || (title ? `${title}.txt` : 'support-formation.txt'))
        .trim()
        .slice(0, 160);
      const mimeType = String(req.body?.mimeType || 'text/plain').trim().slice(0, 100);
      const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : undefined;
      const textContent = typeof req.body?.textContent === 'string' ? req.body.textContent : undefined;
      const visibility: 'public' | 'private' =
        req.body?.visibility === 'private' && !isAdmin ? 'private' : 'public';
      const language: 'fr' | 'en' = req.body?.language === 'en' ? 'en' : 'fr';

      if (fileBase64 && fileBase64.length > 24 * 1024 * 1024) {
        res.status(400).json({ error: 'Le document dépasse la taille maximale autorisée (18 Mo).' });
        return;
      }

      if (!fileBase64 && (!textContent || textContent.trim().length < 20)) {
        res.status(400).json({
          error: 'Veuillez importer un fichier (PDF, DOCX, TXT, Image) ou coller au moins quelques lignes de contenu.',
        });
        return;
      }

      const extracted = await extractTextFromUpload(fileName, mimeType, fileBase64, textContent);
      const rawExtractedText = String(extracted.text || '');
      if (!rawExtractedText.trim() && !extracted.inlinePart) {
        res.status(400).json({
          error: 'Impossible de lire le texte de ce fichier. Vérifiez qu’il contient du texte ou une image lisible.',
        });
        return;
      }

      const digested = await summarizeAcademyDocumentAi({
        fileName,
        mimeType,
        extractedText: rawExtractedText,
        inlinePart: extracted.inlinePart,
        userTitle: title || undefined,
        language,
      });

      const docId = `adoc_${crypto.randomBytes(7).toString('hex')}`;
      const authorName = user
        ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || (isAdmin ? 'Admin EVOLYS' : 'Membre EVOLYS')
        : isAdmin
          ? 'Admin EVOLYS'
          : 'Membre EVOLYS';

      const doc: AcademySourceDocumentServer = {
        id: docId,
        ownerUid: uid,
        authorName,
        authorRole: isAdmin ? 'admin' : 'user',
        isOfficialAdmin: isAdmin,
        title: title || digested.title,
        fileName,
        mimeType,
        summary: digested.summary,
        suggestedTopic: digested.suggestedTopic,
        suggestedLevel: digested.suggestedLevel,
        keyConcepts: digested.keyConcepts,
        extractedText: digested.cleanStudyText || rawExtractedText.slice(0, 12000),
        visibility,
        usageCount: 0,
        createdAt: new Date().toISOString(),
      };

      if (!store.academyDocuments) store.academyDocuments = {};
      store.academyDocuments[docId] = doc;
      writeStore(store);
      await flushStoreToCloud(store);
      emitAdminEvent('admin_academy_update', { docId });

      res.json({ ok: true, document: stripDocumentForClient(doc) });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.delete('/api/academy/documents/:docId', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const docId = String(req.params.docId || '').trim();
      const doc = store.academyDocuments?.[docId];
      if (!doc) {
        res.status(404).json({ error: 'Document introuvable.' });
        return;
      }
      const user = store.users[uid];
      const isAdmin = Boolean(
        isAdminEmail(user?.email || req.authProfile?.email) || isAdminEmail(user?.identifierKey)
      );
      if (doc.ownerUid !== uid && !isAdmin) {
        res.status(403).json({ error: 'Vous n’êtes pas autorisé à supprimer ce document.' });
        return;
      }
      delete store.academyDocuments[docId];
      writeStore(store);
      await flushStoreToCloud(store);
      emitAdminEvent('admin_academy_update', { deletedDocId: docId });
      res.json({ ok: true });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/academy/recommendations', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const uid = resolveOptionalAuthUid(req);
      const store = readStore();
      const user = uid ? store.users[uid] : undefined;
      const latestSavedCv = (uid ? store.workspaces[uid]?.cvs?.[0] || null : null) as {
        analysis?: {
          structuredCv?: StructuredCvData;
          missingKeywords?: string[];
          contentIssues?: Array<{ title?: string; explanation?: string }>;
        };
      } | null;

      const structuredCv =
        (req.body?.structuredCv as Partial<StructuredCvData> | undefined) ||
        latestSavedCv?.analysis?.structuredCv ||
        null;
      const missingKeywords = Array.isArray(req.body?.missingKeywords)
        ? req.body.missingKeywords.map((k: unknown) => String(k || '').trim()).filter(Boolean)
        : latestSavedCv?.analysis?.missingKeywords || [];
      const contentIssues = Array.isArray(req.body?.contentIssues)
        ? req.body.contentIssues
        : latestSavedCv?.analysis?.contentIssues || [];
      const targetRole = String(req.body?.targetRole || user?.targetRole || '').trim();
      const language: 'fr' | 'en' = req.body?.language === 'en' ? 'en' : 'fr';

      const recommendations = await recommendAcademyFromCvAi({
        structuredCv,
        missingKeywords,
        contentIssues,
        targetRole,
        language,
      });

      res.json(recommendations);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/academy/recommendations', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const uid = resolveOptionalAuthUid(req);
      const store = readStore();
      const user = uid ? store.users[uid] : undefined;
      const latestSavedCv = (uid ? store.workspaces[uid]?.cvs?.[0] || null : null) as {
        analysis?: {
          structuredCv?: StructuredCvData;
          missingKeywords?: string[];
          contentIssues?: Array<{ title?: string; explanation?: string }>;
        };
      } | null;
      const language: 'fr' | 'en' = req.query?.language === 'en' ? 'en' : 'fr';
      const recommendations = await recommendAcademyFromCvAi({
        structuredCv: latestSavedCv?.analysis?.structuredCv || null,
        missingKeywords: latestSavedCv?.analysis?.missingKeywords || [],
        contentIssues: latestSavedCv?.analysis?.contentIssues || [],
        targetRole: user?.targetRole || '',
        language,
      });
      res.json(recommendations);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/academy/community', (_req: Request, res: Response) => {
    try {
      const store = readStore();
      const courses = Object.values(store.academyCommunityCourses || {}).sort((a, b) => {
        if (a.isOfficialAdmin !== b.isOfficialAdmin) return a.isOfficialAdmin ? -1 : 1;
        const enrollDiff = (b.enrollCount || 0) - (a.enrollCount || 0);
        if (enrollDiff !== 0) return enrollDiff;
        return b.publishedAt.localeCompare(a.publishedAt);
      });
      res.json({ courses });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/academy/community/publish', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      const courseId = String(req.body?.courseId || '').trim();
      const state = store.academy[uid] || { xpTotal: 0, streakDays: 0, courses: [] };
      let targetCourse = state.courses.find((c) => c.id === courseId);

      if (!targetCourse && req.body?.course && typeof req.body.course === 'object') {
        const rawCourse = req.body.course as AcademyCourseServer;
        if (rawCourse.skillTopic && Array.isArray(rawCourse.days) && rawCourse.days.length > 0) {
          targetCourse = {
            ...rawCourse,
            id: String(rawCourse.id || courseId || `acad_${crypto.randomBytes(7).toString('hex')}`),
          };
          state.courses = [targetCourse, ...state.courses].slice(0, 15);
          store.academy[uid] = state;
        }
      }

      if (!targetCourse) {
        res.status(404).json({ error: 'Parcours introuvable pour publication.' });
        return;
      }

      const communityCourse = publishCourseToCommunityStore(store, uid, user, targetCourse);
      store.academy[uid] = state;
      writeStore(store);
      await flushStoreToCloud(store);
      emitAdminEvent('admin_academy_update', { communityId: communityCourse.id });

      res.json({ ok: true, communityCourse, course: targetCourse, state });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/academy/community/:communityId/enroll', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const communityId = String(req.params.communityId || '').trim();
      const entry = store.academyCommunityCourses?.[communityId];
      if (!entry) {
        res.status(404).json({ error: 'Formation communautaire introuvable.' });
        return;
      }

      entry.enrollCount = (entry.enrollCount || 0) + 1;
      const clonedCourse = cloneCourseTemplateForEnrollment(entry);
      const uid = resolveOptionalAuthUid(req);

      if (!uid) {
        writeStore(store);
        res.json({
          ok: true,
          guest: true,
          course: clonedCourse,
          enrollCount: entry.enrollCount,
        });
        return;
      }

      const prevState: AcademyStateServer = store.academy[uid] || {
        xpTotal: 0,
        streakDays: 0,
        courses: [],
      };
      const nextState: AcademyStateServer = {
        ...prevState,
        courses: [
          clonedCourse,
          ...prevState.courses.filter((c) => c.communityCourseId !== entry.id),
        ].slice(0, 15),
      };
      store.academy[uid] = nextState;
      writeStore(store);
      await flushStoreToCloud(store);

      res.json({
        ok: true,
        course: clonedCourse,
        state: nextState,
        enrollCount: entry.enrollCount,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.delete('/api/academy/community/:communityId', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const communityId = String(req.params.communityId || '').trim();
      const entry = store.academyCommunityCourses?.[communityId];
      if (!entry) {
        res.status(404).json({ error: 'Formation communautaire introuvable.' });
        return;
      }
      const user = store.users[uid];
      const isAdmin = Boolean(
        isAdminEmail(user?.email || req.authProfile?.email) || isAdminEmail(user?.identifierKey)
      );
      if (entry.ownerUid !== uid && !isAdmin) {
        res.status(403).json({ error: 'Vous n’êtes pas autorisé à retirer ce parcours.' });
        return;
      }
      delete store.academyCommunityCourses[communityId];
      writeStore(store);
      await flushStoreToCloud(store);
      res.json({ ok: true });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/academy/media-refresh', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const topic = String(req.body?.topic || '').trim().slice(0, 140);
      const courseId = String(req.body?.courseId || '').trim();
      const language: 'fr' | 'en' = req.body?.language === 'en' ? 'en' : 'fr';
      if (!topic) {
        res.status(400).json({ error: 'Sujet requis pour rechercher des illustrations.' });
        return;
      }
      const webMedia = await discoverEducationalWebMediaAi({ topic, language });
      const coverInfo = pickUniqueCourseCoverFromMedia(webMedia);

      const uid = resolveOptionalAuthUid(req);
      if (uid && courseId) {
        await ensureStoreHydrated();
        const store = readStore();
        const state = store.academy[uid];
        const target = state?.courses.find((c) => c.id === courseId);
        if (target && webMedia.length > 0) {
          target.webResources = webMedia;
          if (coverInfo.coverImageUrl) {
            target.coverImageUrl = coverInfo.coverImageUrl;
            target.coverSourceName = coverInfo.coverSourceName;
          }
          target.days = target.days.map((d, idx) => {
            const primary = webMedia[idx % webMedia.length];
            const secondary = webMedia.length > 1 ? webMedia[(idx + 2) % webMedia.length] : null;
            return {
              ...d,
              webMedia: secondary && secondary.id !== primary.id ? [primary, secondary] : [primary],
            };
          });
          target.updatedAt = new Date().toISOString();
          writeStore(store);
          await flushStoreToCloud(store);
        }
      }

      res.json({ webMedia, ...coverInfo });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/academy/generate', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = resolveOptionalAuthUid(req);
      const user = uid ? store.users[uid] : undefined;
      const isAdmin = Boolean(
        user && (isAdminEmail(user.email) || isAdminEmail(user.identifierKey))
      );
      const skillTopicRaw = String(req.body?.skillTopic || '').trim().slice(0, 140);
      const level =
        req.body?.level === 'intermediate'
          ? 'intermediate'
          : req.body?.level === 'advanced'
            ? 'advanced'
            : 'beginner';
      const goal = String(req.body?.goal || '').trim().slice(0, 180);
      const lang: 'fr' | 'en' = req.body?.language === 'en' ? 'en' : 'fr';
      const sourceDocumentId = String(req.body?.sourceDocumentId || '').trim();
      const shareWithCommunity = Boolean(req.body?.shareWithCommunity);
      const generationMode: 'ai_topic' | 'learn_from_cv' | 'teach_from_cv' | 'from_document' =
        req.body?.generationMode === 'learn_from_cv' ||
        req.body?.generationMode === 'teach_from_cv' ||
        req.body?.generationMode === 'from_document'
          ? req.body.generationMode
          : sourceDocumentId
            ? 'from_document'
            : 'ai_topic';

      let sourceDoc: AcademySourceDocumentServer | undefined;
      if (sourceDocumentId) {
        const candidateDoc = store.academyDocuments?.[sourceDocumentId];
        if (!candidateDoc) {
          res.status(404).json({ error: 'Document pédagogique introuvable.' });
          return;
        }
        const canAccess =
          candidateDoc.visibility === 'public' ||
          candidateDoc.isOfficialAdmin ||
          (uid && candidateDoc.ownerUid === uid) ||
          isAdmin;
        if (!canAccess) {
          res.status(403).json({ error: 'Accès non autorisé à ce document.' });
          return;
        }
        sourceDoc = candidateDoc;
        candidateDoc.usageCount = (candidateDoc.usageCount || 0) + 1;
      }

      const skillTopic = skillTopicRaw || sourceDoc?.suggestedTopic || sourceDoc?.title || '';
      if (!skillTopic) {
        res.status(400).json({ error: 'Veuillez indiquer la compétence à apprendre.' });
        return;
      }

      const latestSavedCv = (uid ? store.workspaces[uid]?.cvs?.[0] || null : null) as {
        analysis?: { structuredCv?: Record<string, unknown> };
      } | null;

      const generated = await generateAcademyCourseAi({
        skillTopic,
        level,
        goal,
        targetRole: user?.targetRole || '',
        locality: user?.locality || '',
        structuredCv: latestSavedCv?.analysis?.structuredCv || null,
        sourceDocument: sourceDoc
          ? {
              title: sourceDoc.title,
              summary: sourceDoc.summary,
              extractedText: sourceDoc.extractedText,
              keyConcepts: sourceDoc.keyConcepts,
            }
          : null,
        mode: generationMode,
        language: lang,
      });

      const resolvedSourceType: AcademyCourseServer['sourceType'] = sourceDoc
        ? sourceDoc.isOfficialAdmin
          ? 'admin_document'
          : 'user_document'
        : generationMode === 'teach_from_cv' || generationMode === 'learn_from_cv'
          ? 'cv_profile'
          : 'ai';

      const authorName = user
        ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || (isAdmin ? 'Équipe EVOLYS' : 'Membre EVOLYS')
        : 'EVOLYS IA';

      const nowIso = new Date().toISOString();
      const course: AcademyCourseServer = {
        id: `acad_${crypto.randomBytes(7).toString('hex')}`,
        skillTopic: generated.skillTopic,
        level,
        goal: goal || undefined,
        estimatedDuration: generated.estimatedDuration,
        estimatedOutcome: generated.summary,
        masteryChecklist: generated.masteryChecklist || [],
        sourceType: resolvedSourceType,
        ...(sourceDoc
          ? {
              sourceDocumentId: sourceDoc.id,
              sourceDocumentTitle: sourceDoc.title,
            }
          : {}),
        authorName,
        authorRole: user ? (isAdmin ? 'admin' : 'user') : 'ai',
        coverImageUrl: generated.coverImageUrl,
        coverSourceName: generated.coverSourceName,
        webResources: generated.webResources || [],
        days: generated.days.map((d) => ({
          day: d.day,
          unitOrder: d.unitOrder,
          unitTitle: d.unitTitle,
          unitDescription: d.unitDescription,
          title: d.title,
          durationLabel: `${d.durationMin || 6} min`,
          xpReward: d.xpReward || 25,
          objective: d.objective,
          conceptSummary: d.conceptSummary,
          example: d.example,
          keyTakeaways: d.keyTakeaways || [],
          practicalExercise: d.practicalDrill,
          recap: d.recap,
          interactiveSteps: (d.interactiveSteps || []).map((st) => ({
            id: st.id,
            title: st.title,
            visualType: st.visualType || 'concept',
            body: st.body,
            promptQuestion: st.promptQuestion,
            revealAnswer: st.revealAnswer,
          })),
          ...(d.animatedDiagram ? { animatedDiagram: d.animatedDiagram } : {}),
          ...(Array.isArray(d.webMedia) && d.webMedia.length > 0 ? { webMedia: d.webMedia } : {}),
          quiz: (d.questions || []).map((q) => ({
            id: q.id,
            type: q.type,
            question: q.prompt,
            ...(q.snippet ? { snippet: q.snippet } : {}),
            options: q.options || [],
            correctIndex: q.correctIndex ?? 0,
            ...(Array.isArray(q.orderedItems) && q.orderedItems.length >= 2
              ? { orderedItems: q.orderedItems }
              : {}),
            hint: q.hint || '',
            explanation: q.explanation || '',
          })),
          completed: false,
        })),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (!uid) {
        if (sourceDoc) writeStore(store);
        res.json({
          guest: true,
          course,
          state: { xpTotal: 0, streakDays: 0, courses: [course] },
        });
        return;
      }

      if (shareWithCommunity) {
        publishCourseToCommunityStore(store, uid, user, course);
      }

      const prevState: AcademyStateServer = store.academy[uid] || {
        xpTotal: 0,
        streakDays: 0,
        courses: [],
      };
      const nextState: AcademyStateServer = {
        ...prevState,
        courses: [
          course,
          ...prevState.courses.filter((c) => c.skillTopic.toLowerCase() !== skillTopic.toLowerCase()),
        ].slice(0, 12),
      };
      store.academy[uid] = nextState;
      recordUserActivity(
        store,
        uid,
        'academy_course',
        `Cours Academy généré : ${skillTopic}`,
        level,
        'academy'
      );
      writeStore(store);
      await flushStoreToCloud(store);

      res.json({ course, state: nextState });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/academy/language-chat', async (req: AuthenticatedRequest, res: Response) => {
    const targetLanguage = String(req.body?.targetLanguage || 'English').trim().slice(0, 40);
    const targetLanguageCode = String(req.body?.targetLanguageCode || 'en-US').trim().slice(0, 16);
    const level: 'beginner' | 'intermediate' | 'advanced' =
      req.body?.level === 'advanced'
        ? 'advanced'
        : req.body?.level === 'intermediate'
          ? 'intermediate'
          : 'beginner';
    const scenario = String(
      req.body?.scenario || 'Entretien & Conversation quotidienne'
    )
      .trim()
      .slice(0, 120);
    const userMessage = String(req.body?.userMessage || '').trim().slice(0, 900);
    const uiLanguage: 'fr' | 'en' = req.body?.uiLanguage === 'en' ? 'en' : 'fr';
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const history = rawHistory
      .slice(-8)
      .filter((h: unknown) => h && typeof h === 'object')
      .map((h: Record<string, unknown>) => ({
        role: (h.role === 'tutor' ? 'tutor' : 'user') as 'user' | 'tutor',
        text: String(h.text || '').slice(0, 260),
      }));

    try {
      let uid = resolveOptionalAuthUid(req);
      let store = readStore();
      let user = uid ? store.users[uid] : undefined;

      // Only race a quick non-blocking hydration if caller has a token and profile isn't hydrated yet
      if (!user && req.headers.authorization) {
        await Promise.race([
          ensureStoreHydrated().catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 1100)),
        ]);
        uid = resolveOptionalAuthUid(req);
        store = readStore();
        user = uid ? store.users[uid] : undefined;
      }

      const sessionSeed = Number.isFinite(Number(req.body?.sessionSeed))
        ? Math.abs(Math.floor(Number(req.body.sessionSeed)))
        : undefined;
      const scenarioId =
        typeof req.body?.scenarioId === 'string' ? req.body.scenarioId.trim().slice(0, 64) : undefined;

      const result = await languageVoiceChatTurnAi({
        targetLanguage,
        targetLanguageCode,
        level,
        scenario,
        userMessage,
        history,
        learnerName: user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : undefined,
        targetRole: user?.targetRole || undefined,
        sessionSeed,
        scenarioId,
        uiLanguage,
      });

      res.json(result);
    } catch (err) {
      console.warn('[EVOLYS language-chat route recovery]', err instanceof Error ? err.message : err);
      try {
        const safeFallback = await languageVoiceChatTurnAi({
          targetLanguage,
          targetLanguageCode,
          level,
          scenario,
          userMessage,
          history,
          sessionSeed: Number.isFinite(Number(req.body?.sessionSeed))
            ? Math.abs(Math.floor(Number(req.body.sessionSeed)))
            : undefined,
          uiLanguage,
        });
        res.json(safeFallback);
      } catch (innerErr) {
        handleApiError(res, innerErr);
      }
    }
  });

  app.get('/api/academy/language-tts', async (req: Request, res: Response) => {
    try {
      const rawText = String(req.query?.text || '').trim().slice(0, 320);
      const rawLang = String(req.query?.lang || 'en').trim().toLowerCase();
      if (!rawText) {
        res.status(400).json({ error: 'Texte requis.' });
        return;
      }
      const allowedLangMap: Record<string, string> = {
        en: 'en',
        'en-us': 'en',
        'en-gb': 'en',
        fr: 'fr',
        'fr-fr': 'fr',
        es: 'es',
        'es-es': 'es',
        de: 'de',
        'de-de': 'de',
        ar: 'ar',
        'ar-sa': 'ar',
        pt: 'pt',
        'pt-br': 'pt',
        'pt-pt': 'pt',
        it: 'it',
        'it-it': 'it',
        zh: 'zh-CN',
        'zh-cn': 'zh-CN',
      };
      const baseLang = rawLang.split(/[-_]/)[0];
      const tl = allowedLangMap[rawLang] || allowedLangMap[baseLang] || 'en';
      const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(rawText)}`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const upstream = await fetch(ttsUrl, {
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Referer: 'https://translate.google.com/',
          },
        });
        clearTimeout(timer);
        if (!upstream.ok) {
          res.status(502).json({ error: 'TTS upstream unavailable' });
          return;
        }
        const arrayBuf = await upstream.arrayBuffer();
        const buf = Buffer.from(arrayBuf);
        if (buf.length < 100) {
          res.status(502).json({ error: 'Empty TTS stream' });
          return;
        }
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.send(buf);
      } catch {
        clearTimeout(timer);
        res.status(504).json({ error: 'TTS timeout' });
      }
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/academy/language-transcribe', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const audioBase64 = String(req.body?.audioBase64 || '');
      const mimeType = String(req.body?.mimeType || 'audio/webm');
      const targetLanguageCode = String(req.body?.targetLanguageCode || 'en-US');
      if (!audioBase64) {
        res.status(400).json({ error: 'Flux audio requis.' });
        return;
      }
      const result = await transcribeLanguageAudioAi({
        audioBase64,
        mimeType,
        targetLanguageCode,
      });
      res.json(result);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/academy/complete-day', async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const uid = resolveOptionalAuthUid(req);
      const courseId = String(req.body?.courseId || '').trim();
      const dayNumber = Number(req.body?.day || 0);

      if (!uid) {
        res.json({ ok: true, guest: true, gainedXp: 0 });
        return;
      }

      const store = readStore();
      let state = store.academy[uid];
      if (!state) {
        state = { xpTotal: 0, streakDays: 0, courses: [] };
        store.academy[uid] = state;
      }

      let course = state.courses.find((c) => c.id === courseId);
      if (!course && req.body?.course && typeof req.body.course === 'object') {
        const incoming = req.body.course as AcademyCourseServer;
        if (incoming.id && Array.isArray(incoming.days) && incoming.days.length > 0) {
          course = { ...incoming, id: String(incoming.id) };
          state.courses = [course, ...state.courses].slice(0, 15);
        }
      }
      if (!course) {
        res.status(404).json({ error: 'Cours introuvable.' });
        return;
      }

      const dayMod = course.days.find((d) => d.day === dayNumber);
      if (!dayMod) {
        res.status(404).json({ error: 'Module journalier introuvable.' });
        return;
      }

      const todayStr = new Date().toISOString().slice(0, 10);
      const yesterdayStr = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      let gainedXp = 0;

      if (!dayMod.completed) {
        dayMod.completed = true;
        dayMod.completedAt = new Date().toISOString();
        gainedXp = dayMod.xpReward || 25;
        state.xpTotal = (state.xpTotal || 0) + gainedXp;

        if (state.lastCompletedDate !== todayStr) {
          if (state.lastCompletedDate === yesterdayStr) {
            state.streakDays = (state.streakDays || 0) + 1;
          } else {
            state.streakDays = 1;
          }
          state.lastCompletedDate = todayStr;
        }
        course.updatedAt = new Date().toISOString();
      }

      store.academy[uid] = state;
      recordUserActivity(
        store,
        uid,
        'academy_lesson',
        `Module Academy validé (+${gainedXp} XP)`,
        course.skillTopic,
        'academy'
      );
      writeStore(store);
      await flushStoreToCloud(store);

      res.json({ ok: true, gainedXp, course, state });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.delete('/api/academy/courses/:courseId', async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const uid = resolveOptionalAuthUid(req);
      const courseId = String(req.params.courseId || '').trim();
      if (!uid) {
        res.json({ ok: true, guest: true });
        return;
      }
      const store = readStore();
      const state = store.academy[uid] || { xpTotal: 0, streakDays: 0, courses: [] };
      const nextState: AcademyStateServer = {
        ...state,
        courses: state.courses.filter((c) => c.id !== courseId),
      };
      store.academy[uid] = nextState;
      writeStore(store);
      await flushStoreToCloud(store);
      res.json({ ok: true, state: nextState });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/academy/reset', async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const uid = resolveOptionalAuthUid(req);
      if (!uid) {
        res.json({ ok: true, guest: true, state: { xpTotal: 0, streakDays: 0, courses: [] } });
        return;
      }
      const store = readStore();
      const nextState: AcademyStateServer = { xpTotal: 0, streakDays: 0, courses: [] };
      store.academy[uid] = nextState;
      writeStore(store);
      await flushStoreToCloud(store);
      res.json({ ok: true, state: nextState });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/academy/sync', async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const uid = resolveOptionalAuthUid(req);
      if (!uid) {
        res.json({ ok: true, guest: true });
        return;
      }
      const incomingState = req.body?.state as AcademyStateServer | undefined;
      if (!incomingState || !Array.isArray(incomingState.courses)) {
        res.status(400).json({ error: 'État Formation invalide.' });
        return;
      }
      const store = readStore();
      const existing = store.academy[uid];
      if (
        !existing ||
        existing.courses.length === 0 ||
        Number(incomingState.xpTotal || 0) >= (existing.xpTotal || 0)
      ) {
        store.academy[uid] = {
          xpTotal: Math.max(0, Number(incomingState.xpTotal || 0)),
          streakDays: Math.max(0, Number(incomingState.streakDays || 0)),
          lastCompletedDate: incomingState.lastCompletedDate
            ? String(incomingState.lastCompletedDate)
            : undefined,
          courses: incomingState.courses.slice(0, 15),
        };
        writeStore(store);
        await flushStoreToCloud(store);
      }
      res.json({ ok: true, state: store.academy[uid] });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- EVOLYS BOUTIQUE STOREFRONT (100% Free Mode; historical orders preserved) ---
  app.get('/api/boutique/products', (_req: Request, res: Response) => {
    try {
      const store = readStore();
      const rawProducts = (store.boutiqueProducts || [...DEFAULT_BOUTIQUE_PRODUCTS]).filter(
        (p) => p.active !== false
      );
      const products = EVOLYS_FREE_MODE
        ? rawProducts.map((p) => ({
            ...p,
            priceUsd: 0,
            priceXof: 0,
            freeAccessWithoutSubscription: true,
            badge: p.badge || 'Gratuit · Inclus',
          }))
        : rawProducts;
      res.json({ products, freeMode: EVOLYS_FREE_MODE });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/boutique/orders', requireBearerAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const orders = (store.boutiqueOrders || [])
        .filter((o) => o.ownerUid === req.authUid)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      res.json({ orders });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/boutique/products/:id/access', requireBearerAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const pid = String(req.params.id || '').trim();
      const product = (store.boutiqueProducts || [...DEFAULT_BOUTIQUE_PRODUCTS]).find(
        (p) => p.id === pid && p.active !== false
      );
      if (!product) {
        res.status(404).json({ error: 'Produit introuvable dans la Boutique EVOLYS.' });
        return;
      }

      const paidOrder = (store.boutiqueOrders || []).find(
        (o) =>
          o.ownerUid === uid &&
          (o.status === 'paid' || o.status === 'fulfilled') &&
          o.items.some((item) => item.productId === pid)
      );
      const isFreeOpen = Boolean(EVOLYS_FREE_MODE || product.freeAccessWithoutSubscription || product.priceXof === 0);
      const user = store.users[uid];
      const isAdmin = Boolean(user && (isAdminEmail(user.email) || isAdminEmail(user.identifierKey)));
      const hasAccess = isFreeOpen || Boolean(paidOrder) || isAdmin;

      if (!hasAccess) {
        res.status(403).json({
          error: 'Achetez ce produit spécifique pour y accéder (aucun abonnement mensuel requis).',
          unlocked: false,
        });
        return;
      }

      const defaultContent = [
        `EVOLYS BOUTIQUE — ${product.title}`,
        product.subtitle ? `Sous-titre : ${product.subtitle}` : '',
        '',
        product.description,
        '',
        'Points inclus :',
        ...(product.features || []).map((f, idx) => `${idx + 1}. ${f}`),
        '',
        product.deliveryType === 'session_booking'
          ? 'Réservation Coaching 1-à-1 : Écrivez à evolys.support@icloud.com avec votre numéro de commande pour fixer votre créneau.'
          : 'Ressource numérique EVOLYS prête à utiliser pour vos candidatures et votre profil professionnel.',
      ]
        .filter(Boolean)
        .join('\n');

      res.json({
        ok: true,
        unlocked: true,
        product,
        deliveryContent: product.deliveryContent || defaultContent,
        deliveryUrl: product.deliveryUrl || undefined,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/boutique/checkout', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      if (!user) {
        res.status(401).json({ error: 'Authentification requise.' });
        return;
      }

      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
      if (rawItems.length === 0) {
        res.status(400).json({ error: 'Votre panier EVOLYS Boutique est vide.' });
        return;
      }

      const catalog = store.boutiqueProducts || [...DEFAULT_BOUTIQUE_PRODUCTS];
      const orderItems: BoutiqueOrderItemServer[] = [];
      let totalXof = 0;
      let totalUsd = 0;

      for (const raw of rawItems.slice(0, 20)) {
        const pid = String(raw?.productId || '').trim();
        const qty = Math.max(1, Math.min(10, Math.floor(Number(raw?.quantity || 1))));
        const prod = catalog.find((p) => p.id === pid && p.active !== false);
        if (!prod) continue;
        orderItems.push({
          productId: prod.id,
          title: prod.title,
          quantity: qty,
          unitPriceXof: prod.priceXof,
          unitPriceUsd: prod.priceUsd,
        });
        totalXof += prod.priceXof * qty;
        totalUsd += prod.priceUsd * qty;
      }

      if (EVOLYS_FREE_MODE) {
        const freeItems: BoutiqueOrderItemServer[] = [];
        for (const raw of rawItems.slice(0, 20)) {
          const pid = String(raw?.productId || '').trim();
          const qty = Math.max(1, Math.min(10, Math.floor(Number(raw?.quantity || 1))));
          const prod = catalog.find((p) => p.id === pid && p.active !== false);
          if (!prod) continue;
          freeItems.push({
            productId: prod.id,
            title: prod.title,
            quantity: qty,
            unitPriceXof: 0,
            unitPriceUsd: 0,
          });
        }
        if (freeItems.length === 0) {
          res.status(400).json({ error: 'Aucun article valide sélectionné.' });
          return;
        }
        const sessionId = `btq_free_${crypto.randomBytes(8).toString('hex')}`;
        const order: BoutiqueOrderServer = {
          id: `ord_${crypto.randomBytes(7).toString('hex')}`,
          ownerUid: uid,
          buyerName: `${user.firstName} ${user.lastName}`.trim(),
          buyerEmail: user.email || user.phone || '',
          items: freeItems,
          totalXof: 0,
          totalUsd: 0,
          status: 'fulfilled',
          paymentMode: 'sandbox',
          sessionId,
          createdAt: new Date().toISOString(),
          paidAt: new Date().toISOString(),
        };
        store.boutiqueOrders = [order, ...(store.boutiqueOrders || [])].slice(0, 300);
        writeStore(store);
        await flushStoreToCloud(store, [uid]);
        res.json({
          freeMode: true,
          mode: 'free',
          sessionId,
          orderId: order.id,
          totalXof: 0,
          totalUsd: 0,
          order,
        });
        return;
      }

      if (orderItems.length === 0 || totalXof <= 0) {
        res.status(400).json({ error: 'Aucun article valide sélectionné.' });
        return;
      }

      totalUsd = Number(totalUsd.toFixed(2));
      const sessionId = `btq_chk_${crypto.randomBytes(10).toString('hex')}`;
      const orderId = `ord_${crypto.randomBytes(7).toString('hex')}`;
      const generatedRef = `EVOLYS_BTQ_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const appOrigin = resolveAppOrigin(req, typeof req.body?.successUrl === 'string' ? req.body.successUrl : undefined);
      const ps = getPaystackConfig();

      if (ps.configured) {
        const buyerEmail = isValidEmailAddress(user.email) ? user.email : 'client@evolys-cv.com';
        const initResp = await fetch(`${ps.apiBaseUrl}/transaction/initialize`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ps.secretKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: buyerEmail,
            amount: totalXof * 100,
            currency: 'XOF',
            reference: generatedRef,
            callback_url: `${appOrigin}/?boutique_session=${encodeURIComponent(sessionId)}`,
            metadata: {
              sessionId,
              orderId,
              uid,
              type: 'boutique_order',
              custom_fields: [
                {
                  display_name: 'Client',
                  variable_name: 'buyer_name',
                  value: `${user.firstName} ${user.lastName}`.trim(),
                },
                {
                  display_name: 'Commande EVOLYS Boutique',
                  variable_name: 'order_summary',
                  value: orderItems.map((i) => `${i.quantity}x ${i.title}`).join(', ').slice(0, 140),
                },
              ],
            },
          }),
        });

        const initJson = (await initResp.json().catch(() => ({}))) as Record<string, unknown>;
        const initData = (initJson.data || {}) as Record<string, unknown>;
        const checkoutUrl =
          typeof initData.authorization_url === 'string' ? initData.authorization_url : '';
        const verifiedRef =
          typeof initData.reference === 'string' && initData.reference
            ? initData.reference
            : generatedRef;

        if (!initResp.ok || initJson.status !== true || !checkoutUrl) {
          throw new Error((initJson.message as string) || 'Erreur lors de l’initialisation Paystack.');
        }

        const order: BoutiqueOrderServer = {
          id: orderId,
          ownerUid: uid,
          buyerName: `${user.firstName} ${user.lastName}`.trim(),
          buyerEmail: user.email || user.phone || '',
          items: orderItems,
          totalXof,
          totalUsd,
          status: 'pending',
          paymentMode: ps.environment === 'live' ? 'paystack_live' : 'paystack_test',
          paystackReference: verifiedRef,
          sessionId,
          createdAt: new Date().toISOString(),
        };
        store.boutiqueOrders = [order, ...(store.boutiqueOrders || [])].slice(0, 300);
        writeStore(store);

        res.json({
          mode: order.paymentMode,
          sessionId,
          orderId,
          transactionId: verifiedRef,
          reference: verifiedRef,
          checkoutUrl,
          totalXof,
          totalUsd,
        });
        return;
      }

      const order: BoutiqueOrderServer = {
        id: orderId,
        ownerUid: uid,
        buyerName: `${user.firstName} ${user.lastName}`.trim(),
        buyerEmail: user.email || user.phone || '',
        items: orderItems,
        totalXof,
        totalUsd,
        status: 'pending',
        paymentMode: 'sandbox',
        sessionId,
        createdAt: new Date().toISOString(),
      };
      store.boutiqueOrders = [order, ...(store.boutiqueOrders || [])].slice(0, 300);
      writeStore(store);

      res.json({
        mode: 'sandbox',
        sessionId,
        orderId,
        totalXof,
        totalUsd,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/boutique/confirm-order', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const cleanSessionId = String(req.body?.sessionId || '').trim();
      const cleanRef = String(req.body?.reference || req.body?.transactionId || '').trim();
      const order = (store.boutiqueOrders || []).find(
        (o) =>
          o.ownerUid === uid &&
          ((cleanSessionId && o.sessionId === cleanSessionId) ||
            (cleanRef && o.paystackReference === cleanRef))
      );
      if (!order) {
        res.status(404).json({ error: 'Commande EVOLYS Boutique introuvable.' });
        return;
      }

      if (order.status === 'paid' || order.status === 'fulfilled') {
        res.json({ ok: true, order });
        return;
      }

      const ps = getPaystackConfig();
      const refToCheck = order.paystackReference || cleanRef;
      if (ps.configured && refToCheck) {
        const txCheck = await fetch(
          `${ps.apiBaseUrl}/transaction/verify/${encodeURIComponent(refToCheck)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${ps.secretKey}`,
              'Content-Type': 'application/json',
            },
          }
        );
        const txJson = (await txCheck.json().catch(() => ({}))) as Record<string, unknown>;
        if (!txCheck.ok || txJson.status !== true) {
          res.status(502).json({ error: 'Impossible de vérifier le statut Paystack.' });
          return;
        }
        const txObj = (txJson.data || {}) as Record<string, unknown>;
        const status = String(txObj.status || '').toLowerCase();
        const verifiedAmountSubunits = Number(txObj.amount || 0);
        if (status !== 'success') {
          res.status(402).json({ error: `Paiement en attente (statut : ${status || 'en attente'}).` });
          return;
        }
        if (verifiedAmountSubunits < order.totalXof * 100) {
          res.status(402).json({ error: 'Montant Paystack insuffisant pour valider cette commande.' });
          return;
        }
      }

      order.status = 'paid';
      order.paidAt = new Date().toISOString();
      pushNotificationInStore(store, uid, {
        title: `Commande Boutique EVOLYS confirmée`,
        body: `Merci pour votre commande (${order.items.map((i) => i.title).join(', ')}). Notre équipe prépare votre accès / rendez-vous.`,
        category: 'boutique',
        actionView: 'boutique',
      });
      notifyAllAdmins(store, {
        title: `Nouvelle commande Boutique · ${order.buyerName}`,
        body: `Montant : ${order.totalXof} FCFA (${order.totalUsd} $) — ${order.items.map((i) => i.title).join(', ')}`,
        category: 'boutique',
        actionView: 'admin',
      });
      recordUserActivity(
        store,
        uid,
        'boutique_order',
        'Commande Boutique confirmée',
        order.items.map((i) => i.title).join(', '),
        'boutique'
      );
      writeStore(store);
      await flushStoreToCloud(store);
      emitAdminEvent('admin_boutique_update', { orderId: order.id });

      res.json({ ok: true, order });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/admin/boutique/products', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const b = req.body || {};
      const title = String(b.title || '').trim().slice(0, 140);
      const subtitle = String(b.subtitle || '').trim().slice(0, 180);
      const description = String(b.description || '').trim().slice(0, 1000);
      const category: BoutiqueProductServer['category'] =
        b.category === 'coaching' || b.category === 'linkedin' || b.category === 'bundle'
          ? b.category
          : 'cv_pack';
      const rawXof = Number(b.priceXof);
      const isExplicitZero = b.priceXof !== undefined && Number.isFinite(rawXof) && rawXof === 0;
      const freeAccessWithoutSubscription = Boolean(b.freeAccessWithoutSubscription) || isExplicitZero;
      const priceUsd = isExplicitZero ? 0 : Math.max(0.5, Number(b.priceUsd || 4.99));
      const priceXof = isExplicitZero ? 0 : Math.max(100, Math.round(Number(b.priceXof || priceUsd * 600)));
      const deliveryContent = b.deliveryContent ? String(b.deliveryContent).trim().slice(0, 6000) : undefined;
      const rawDeliveryUrl = b.deliveryUrl ? String(b.deliveryUrl).trim() : '';
      let deliveryUrl: string | undefined;
      if (rawDeliveryUrl) {
        try {
          const parsedUrl = new URL(rawDeliveryUrl);
          if (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') {
            deliveryUrl = parsedUrl.toString();
          }
        } catch {
          deliveryUrl = undefined;
        }
      }
      const imageKey: BoutiqueProductServer['imageKey'] =
        b.imageKey === 'interview_coaching' || b.imageKey === 'linkedin_kit' || b.imageKey === 'career_bundle'
          ? b.imageKey
          : 'cv_pack';
      const imageMap: Record<BoutiqueProductServer['imageKey'], string> = {
        cv_pack: '/src/assets/images/boutique_cv_pack_1795698093736.jpg',
        interview_coaching: '/src/assets/images/boutique_interview_coaching_1795698094363.jpg',
        linkedin_kit: '/src/assets/images/boutique_linkedin_kit_1795698094513.jpg',
        career_bundle: '/src/assets/images/boutique_career_bundle_1795698094626.jpg',
      };

      if (!title) {
        res.status(400).json({ error: 'Le titre du produit est requis.' });
        return;
      }

      const product: BoutiqueProductServer = {
        id: `prod_${crypto.randomBytes(6).toString('hex')}`,
        title,
        subtitle: subtitle || 'Service Carrière EVOLYS',
        description: description || subtitle || title,
        category,
        priceUsd: Number(priceUsd.toFixed(2)),
        priceXof,
        imageKey,
        imageUrl: imageMap[imageKey],
        features: Array.isArray(b.features)
          ? b.features.map((f: unknown) => String(f).trim()).filter(Boolean).slice(0, 6)
          : ['Accompagnement personnalisé EVOLYS'],
        badge: b.badge ? String(b.badge).trim().slice(0, 40) : freeAccessWithoutSubscription ? 'Accès libre' : undefined,
        deliveryType: category === 'coaching' || category === 'bundle' ? 'session_booking' : 'instant_download',
        active: true,
        freeAccessWithoutSubscription,
        deliveryContent,
        deliveryUrl,
      };

      store.boutiqueProducts = [product, ...(store.boutiqueProducts || [...DEFAULT_BOUTIQUE_PRODUCTS])];
      writeStore(store);
      await flushStoreToCloud(store);
      emitAdminEvent('admin_boutique_update', { productId: product.id });
      res.json({ ok: true, product, products: store.boutiqueProducts });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.delete('/api/admin/boutique/products/:id', requireBearerAuth, requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const pid = String(req.params.id || '').trim();
      store.boutiqueProducts = (store.boutiqueProducts || [...DEFAULT_BOUTIQUE_PRODUCTS]).filter(
        (p) => p.id !== pid
      );
      writeStore(store);
      await flushStoreToCloud(store);
      emitAdminEvent('admin_boutique_update', { deletedProductId: pid });
      res.json({ ok: true, products: store.boutiqueProducts });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // ============================================================================
  // AUTO-APPLY DRAFTS AGENT ("Candidatures Automatiques - Brouillons à valider")
  // ============================================================================

  const ALLOWED_AUTO_CONTRACTS = new Set(['CDI', 'CDD', 'Stage', 'Alternance']);

  const sanitizeScheduleTime = (raw: unknown): string => {
    const val = String(raw || '').trim();
    return /^([01]\d|2[0-3]):([0-5]\d)$/.test(val) ? val : '06:00';
  };

  const sanitizeTimeZone = (raw: unknown): string => {
    const tz = String(raw || '').trim();
    if (!tz || tz.length > 80) return 'UTC';
    try {
      Intl.DateTimeFormat('fr-FR', { timeZone: tz });
      return tz;
    } catch {
      return 'UTC';
    }
  };

  const getLocalClockParts = (timeZone: string, now = new Date()) => {
    const tz = sanitizeTimeZone(timeZone);
    try {
      const dateStr = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now);
      const timeStr = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
        .format(now)
        .replace(/^24:/, '00:');
      const wd = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        weekday: 'short',
      }).format(now);
      return {
        dateKey: dateStr,
        hhmm: timeStr,
        isWeekend: wd === 'Sat' || wd === 'Sun',
      };
    } catch {
      return {
        dateKey: now.toISOString().slice(0, 10),
        hhmm: now.toISOString().slice(11, 16),
        isWeekend: now.getUTCDay() === 0 || now.getUTCDay() === 6,
      };
    }
  };

  const isUserScheduleDueNow = (
    prefs: AutoApplyPreferencesServer,
    existingDrafts: ApplicationDraftRecordServer[],
    now = new Date()
  ): { due: boolean; dateKey: string } => {
    if (!prefs.enabled) return { due: false, dateKey: now.toISOString().slice(0, 10) };
    const clock = getLocalClockParts(prefs.timezone || 'UTC', now);
    if (prefs.frequency === 'weekdays' && clock.isWeekend) {
      return { due: false, dateKey: clock.dateKey };
    }
    const alreadyRanToday = existingDrafts.some((d) => d.runDate === clock.dateKey);
    if (alreadyRanToday) {
      return { due: false, dateKey: clock.dateKey };
    }
    const targetHHMM = sanitizeScheduleTime(prefs.scheduleTime);
    return {
      due: clock.hhmm >= targetHHMM,
      dateKey: clock.dateKey,
    };
  };

  const normalizeAutoApplyPreferences = (
    store: StoreShape,
    uid: string
  ): AutoApplyPreferencesServer => {
    const user = store.users[uid];
    const existing = store.autoApplyPreferences?.[uid];
    const ws = store.workspaces[uid];
    const firstCv = Array.isArray(ws?.cvs) ? (ws.cvs[0] as Record<string, unknown> | undefined) : undefined;
    const cvTargetRole = firstCv?.targetRole ? String(firstCv.targetRole) : '';
    return {
      enabled: existing?.enabled ?? true,
      city: existing?.city || user?.locality || "Côte d'Ivoire",
      contractTypes:
        Array.isArray(existing?.contractTypes) && existing.contractTypes.length > 0
          ? existing.contractTypes
          : ['CDI', 'Stage'],
      sector: existing?.sector || '',
      targetRole: existing?.targetRole || user?.targetRole || user?.headline || cvTargetRole || '',
      scheduleTime: sanitizeScheduleTime(existing?.scheduleTime || '06:00'),
      timezone: sanitizeTimeZone(existing?.timezone || 'UTC'),
      frequency: existing?.frequency === 'weekdays' ? 'weekdays' : 'daily',
      updatedAt: existing?.updatedAt || new Date().toISOString(),
    };
  };

  const resolveUserOriginalCvForAutoApply = (
    store: StoreShape,
    uid: string
  ): {
    originalCvId?: string;
    cvText: string;
    structuredCv?: StructuredCvData;
    targetRole: string;
  } => {
    const user = store.users[uid];
    const ws = store.workspaces[uid] || { cvs: [], applications: [] };
    const cvsList = (Array.isArray(ws.cvs) ? ws.cvs : []) as Array<Record<string, unknown>>;
    // Prefer the user's original CV (exclude previously auto-generated "CV - ... - ..." copies)
    const primaryCv =
      cvsList.find((c) => !String(c?.id || '').startsWith('cv_v_drf_') && !String(c?.fileName || '').startsWith('CV - ')) ||
      cvsList[0];

    const analysisObj = (primaryCv?.analysis || {}) as Record<string, unknown>;
    const recreatedObj = (primaryCv?.recreated || {}) as Record<string, unknown>;
    const structuredCandidate = (recreatedObj?.cv || undefined) as StructuredCvData | undefined;
    const rawText = String(
      analysisObj?.extractedText ||
        (structuredCandidate ? formatStructuredCvTextServer(structuredCandidate) : '') ||
        ''
    ).trim();
    const targetRole = String(
      primaryCv?.targetRole || user?.targetRole || user?.headline || structuredCandidate?.headline || ''
    ).trim();

    return {
      originalCvId: primaryCv?.id ? String(primaryCv.id) : undefined,
      cvText: rawText,
      structuredCv: structuredCandidate
        ? (JSON.parse(JSON.stringify(structuredCandidate)) as StructuredCvData)
        : undefined,
      targetRole,
    };
  };

  const buildDraftsPayload = (store: StoreShape, uid: string) => {
    const preferences = normalizeAutoApplyPreferences(store, uid);
    const jobMatches = [...(store.jobMatches?.[uid] || [])].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    const drafts = [...(store.applicationDrafts?.[uid] || [])].sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      return b.generatedAt.localeCompare(a.generatedAt);
    });
    const pending = drafts.filter((d) => d.status === 'pending').length;
    const approved = drafts.filter((d) => d.status === 'approved').length;
    const rejected = drafts.filter((d) => d.status === 'rejected').length;
    return {
      preferences,
      jobMatches,
      drafts,
      lastRunDate: store.lastAutoApplyCronDate,
      counts: {
        pending,
        approved,
        rejected,
        total: drafts.length,
      },
    };
  };

  const runAutoApplyForUser = async (
    store: StoreShape,
    uid: string,
    options?: {
      runDate?: string;
      prefetchedJobs?: Array<{
        title: string;
        company: string;
        location?: string;
        contractType?: string;
        summary?: string;
        description?: string;
        url: string;
        source?: string;
      }>;
    }
  ): Promise<{ matchesCreated: number; draftsCreated: number; evaluatedCount: number }> => {
    const user = store.users[uid];
    if (!user || user.accountStatus === 'deleted' || user.accountStatus === 'suspended') {
      return { matchesCreated: 0, draftsCreated: 0, evaluatedCount: 0 };
    }
    const prefs = normalizeAutoApplyPreferences(store, uid);
    const cvInfo = resolveUserOriginalCvForAutoApply(store, uid);
    const effectiveRole = prefs.targetRole || cvInfo.targetRole;
    if (!cvInfo.cvText && !cvInfo.structuredCv && !effectiveRole && !options?.prefetchedJobs?.length) {
      return { matchesCreated: 0, draftsCreated: 0, evaluatedCount: 0 };
    }

    const existingDrafts = store.applicationDrafts?.[uid] || [];
    const existingMatches = store.jobMatches?.[uid] || [];
    const alreadyUrls = existingDrafts.map((d) => d.offerUrl);

    const agentRes = await generateAutoApplicationDraftsAgent({
      userUid: uid,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      city: prefs.city || user.locality || "Côte d'Ivoire",
      sector: prefs.sector,
      contractTypes: prefs.contractTypes,
      targetRole: effectiveRole,
      originalCvId: cvInfo.originalCvId,
      cvText:
        cvInfo.cvText ||
        `Candidat : ${user.firstName} ${user.lastName}\nPoste recherché : ${effectiveRole}\nVille : ${prefs.city}`,
      structuredCv: cvInfo.structuredCv,
      runDate: options?.runDate,
      scheduleTime: prefs.scheduleTime || '06:00',
      alreadyDraftedOfferUrls: alreadyUrls,
      prefetchedJobs: options?.prefetchedJobs,
    });

    if (!store.jobMatches) store.jobMatches = {};
    if (!store.applicationDrafts) store.applicationDrafts = {};

    const nextMatches = [...agentRes.matches, ...existingMatches].slice(0, 60);
    const nextDrafts = [...agentRes.drafts, ...existingDrafts].slice(0, 80);
    store.jobMatches[uid] = nextMatches;
    store.applicationDrafts[uid] = nextDrafts;

    if (agentRes.drafts.length > 0) {
      pushNotificationInStore(
        store,
        uid,
        {
          title: `${agentRes.drafts.length} brouillon${agentRes.drafts.length > 1 ? 's' : ''} de candidature prêt${agentRes.drafts.length > 1 ? 's' : ''} à valider`,
          body: `L’agent IA EVOLYS a préparé ${agentRes.drafts.length} dossier(s) (score >= 70%) avec CV adapté et lettre de motivation. Validez en 1 clic avant tout envoi.`,
          category: 'job_alert',
          actionView: 'drafts',
        },
        { dedupeHours: 12 }
      );
      realtimeBus.emit('event', {
        targetUid: uid,
        type: 'drafts_update',
        data: { draftsCreated: agentRes.drafts.length },
      });
    }

    return {
      matchesCreated: agentRes.matches.length,
      draftsCreated: agentRes.drafts.length,
      evaluatedCount: agentRes.evaluatedCount,
    };
  };

  app.get('/api/drafts', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      res.json(buildDraftsPayload(store, req.authUid!));
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/drafts/preferences', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const cur = normalizeAutoApplyPreferences(store, uid);
      const b = req.body || {};

      const nextContracts = Array.isArray(b.contractTypes)
        ? b.contractTypes
            .map((c: unknown) => String(c || '').trim())
            .filter((c: string): c is 'CDI' | 'CDD' | 'Stage' | 'Alternance' =>
              ALLOWED_AUTO_CONTRACTS.has(c)
            )
        : cur.contractTypes;

      const updated: AutoApplyPreferencesServer = {
        enabled: typeof b.enabled === 'boolean' ? b.enabled : cur.enabled,
        city: typeof b.city === 'string' && b.city.trim() ? b.city.trim().slice(0, 100) : cur.city,
        contractTypes: nextContracts.length > 0 ? nextContracts : ['CDI', 'Stage'],
        sector: typeof b.sector === 'string' ? b.sector.trim().slice(0, 120) : cur.sector,
        targetRole: typeof b.targetRole === 'string' ? b.targetRole.trim().slice(0, 140) : cur.targetRole,
        scheduleTime: b.scheduleTime ? sanitizeScheduleTime(b.scheduleTime) : cur.scheduleTime || '06:00',
        timezone: b.timezone ? sanitizeTimeZone(b.timezone) : cur.timezone || 'UTC',
        frequency: b.frequency === 'weekdays' ? 'weekdays' : b.frequency === 'daily' ? 'daily' : cur.frequency || 'daily',
        updatedAt: new Date().toISOString(),
      };

      if (!store.autoApplyPreferences) store.autoApplyPreferences = {};
      store.autoApplyPreferences[uid] = updated;
      if (store.users[uid]) {
        if (updated.targetRole) store.users[uid].targetRole = updated.targetRole;
        if (updated.city) store.users[uid].locality = updated.city;
      }
      writeStore(store);
      await flushStoreToCloud(store);
      res.json({ ok: true, ...buildDraftsPayload(store, uid) });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/drafts/auto-tick', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const cur = normalizeAutoApplyPreferences(store, uid);
      if (req.body?.timezone && !cur.timezone) {
        cur.timezone = sanitizeTimeZone(req.body.timezone);
        if (!store.autoApplyPreferences) store.autoApplyPreferences = {};
        store.autoApplyPreferences[uid] = cur;
      }
      const existingDrafts = store.applicationDrafts?.[uid] || [];
      const check = isUserScheduleDueNow(cur, existingDrafts);
      if (!check.due) {
        res.json({ ok: true, triggered: false, ...buildDraftsPayload(store, uid) });
        return;
      }
      const result = await runAutoApplyForUser(store, uid, { runDate: check.dateKey });
      writeStore(store);
      await flushStoreToCloud(store);
      res.json({
        ok: true,
        triggered: true,
        ...result,
        ...buildDraftsPayload(store, uid),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/drafts/generate', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const b = req.body || {};

      if (b.city || b.sector || b.targetRole || b.scheduleTime || b.timezone || b.frequency || Array.isArray(b.contractTypes)) {
        const cur = normalizeAutoApplyPreferences(store, uid);
        const nextContracts = Array.isArray(b.contractTypes)
          ? b.contractTypes
              .map((c: unknown) => String(c || '').trim())
              .filter((c: string): c is 'CDI' | 'CDD' | 'Stage' | 'Alternance' =>
                ALLOWED_AUTO_CONTRACTS.has(c)
              )
          : cur.contractTypes;
        if (!store.autoApplyPreferences) store.autoApplyPreferences = {};
        store.autoApplyPreferences[uid] = {
          ...cur,
          city: typeof b.city === 'string' && b.city.trim() ? b.city.trim().slice(0, 100) : cur.city,
          sector: typeof b.sector === 'string' ? b.sector.trim().slice(0, 120) : cur.sector,
          targetRole: typeof b.targetRole === 'string' ? b.targetRole.trim().slice(0, 140) : cur.targetRole,
          contractTypes: nextContracts.length > 0 ? nextContracts : cur.contractTypes,
          scheduleTime: b.scheduleTime ? sanitizeScheduleTime(b.scheduleTime) : cur.scheduleTime || '06:00',
          timezone: b.timezone ? sanitizeTimeZone(b.timezone) : cur.timezone || 'UTC',
          frequency: b.frequency === 'weekdays' ? 'weekdays' : b.frequency === 'daily' ? 'daily' : cur.frequency || 'daily',
          updatedAt: new Date().toISOString(),
        };
      }

      const prefetchedJobs = Array.isArray(b.prefetchedJobs) ? b.prefetchedJobs : undefined;
      const result = await runAutoApplyForUser(store, uid, { prefetchedJobs });
      writeStore(store);
      await flushStoreToCloud(store);

      res.json({
        ok: true,
        ...result,
        ...buildDraftsPayload(store, uid),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.patch('/api/drafts/:id', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const draftId = String(req.params.id || '').trim();
      const list = store.applicationDrafts?.[uid] || [];
      const draft = list.find((d) => d.id === draftId && d.userUid === uid);
      if (!draft) {
        res.status(404).json({ error: 'Brouillon introuvable.' });
        return;
      }

      const b = req.body || {};
      if (typeof b.coverLetter === 'string') {
        draft.coverLetter = b.coverLetter.trim().slice(0, 5000);
      }
      if (typeof b.coverLetterSubject === 'string') {
        draft.coverLetterSubject = b.coverLetterSubject.trim().slice(0, 200);
      }
      if (b.adaptedCv && typeof b.adaptedCv === 'object') {
        const acv = b.adaptedCv as Partial<StructuredCvData>;
        draft.adaptedCv = {
          ...draft.adaptedCv,
          headline: typeof acv.headline === 'string' ? acv.headline.trim().slice(0, 160) : draft.adaptedCv.headline,
          summary: typeof acv.summary === 'string' ? acv.summary.trim().slice(0, 1500) : draft.adaptedCv.summary,
          skills: Array.isArray(acv.skills)
            ? acv.skills.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 25)
            : draft.adaptedCv.skills,
        };
        draft.adaptedCvText = formatStructuredCvTextServer(draft.adaptedCv);
      }
      draft.updatedAt = new Date().toISOString();
      writeStore(store);
      await flushStoreToCloud(store);

      res.json({ ok: true, draft, ...buildDraftsPayload(store, uid) });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/drafts/:id/approve', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const draftId = String(req.params.id || '').trim();
      const list = store.applicationDrafts?.[uid] || [];
      const draft = list.find((d) => d.id === draftId && d.userUid === uid);
      if (!draft) {
        res.status(404).json({ error: 'Brouillon introuvable.' });
        return;
      }

      const nowIso = new Date().toISOString();
      draft.status = 'approved';
      draft.validatedAt = nowIso;
      draft.updatedAt = nowIso;

      // Save the adapted CV as a BRAND NEW copy ("CV - [Titre Offre] - [Nom Société]") without EVER mutating original CVs
      if (!store.workspaces[uid]) {
        store.workspaces[uid] = { cvs: [], applications: [] };
      }
      const ws = store.workspaces[uid];
      const existingCvs = (Array.isArray(ws.cvs) ? [...ws.cvs] : []) as Array<Record<string, unknown>>;
      const newCvCopy: Record<string, unknown> = {
        id: draft.cvVersionId,
        fileName: draft.cvVersionTitle,
        candidateName: draft.adaptedCv.fullName,
        targetRole: draft.offerTitle,
        formatScore: 94,
        contentScore: draft.score,
        analyzedAt: nowIso,
        analysis: {
          extractedText: draft.adaptedCvText || formatStructuredCvTextServer(draft.adaptedCv),
          formatScore: 94,
          contentScore: draft.score,
          summaryVerdict: `${draft.aiTransparencyLabel} — Score ${draft.score}%`,
          lineRewrites: [],
          atsKeywordsFound: draft.atsKeywordsAdded || [],
          atsKeywordsMissing: [],
          strengths: draft.matchReasons || [],
          improvements: [],
        },
        recreated: {
          cv: JSON.parse(JSON.stringify(draft.adaptedCv)),
          projectedFormatScore: 94,
          projectedContentScore: draft.score,
          matchScoreAfterTailoring: draft.score,
          improvementsSummary: draft.matchReasons || [],
        },
      };
      const filteredCvs = existingCvs.filter((c) => String(c?.id || '') !== draft.cvVersionId);
      ws.cvs = [newCvCopy, ...filteredCvs].slice(0, 25);

      // Register validated application dossier in user workspace tracker (without automatic remote sending)
      const existingApps = (Array.isArray(ws.applications) ? [...ws.applications] : []) as Array<Record<string, unknown>>;
      const appId = `app_draft_${draft.id}`;
      const newAppEntry: Record<string, unknown> = {
        id: appId,
        candidateName: draft.adaptedCv.fullName,
        company: draft.companyName,
        jobTitle: draft.offerTitle,
        status: 'envoye',
        appliedDate: nowIso,
        atsScoreSnapshot: draft.score,
        notes: `Brouillon IA validé · Copie utilisée : ${draft.cvVersionTitle}`,
        coverLetterSnapshot: draft.coverLetter,
        jobUrl: draft.offerUrl,
      };
      ws.applications = [
        newAppEntry,
        ...existingApps.filter((a) => String(a?.id || '') !== appId),
      ].slice(0, 100);

      pushNotificationInStore(store, uid, {
        title: `Dossier validé · ${draft.offerTitle}`,
        body: `Votre copie « ${draft.cvVersionTitle} » et votre lettre sont enregistrées et prêtes pour finaliser l’envoi sur l’annonce.`,
        category: 'application',
        actionView: 'drafts',
      });

      recordUserActivity(
        store,
        uid,
        'draft_approved',
        `Brouillon IA validé (${draft.companyName})`,
        draft.offerTitle,
        'drafts'
      );
      writeStore(store);
      await flushStoreToCloud(store);
      realtimeBus.emit('event', { targetUid: uid, type: 'workspace_update', data: { cvVersionId: draft.cvVersionId } });
      realtimeBus.emit('event', { targetUid: uid, type: 'drafts_update', data: { approvedId: draft.id } });

      res.json({
        ok: true,
        draft,
        createdCvCopy: newCvCopy,
        createdApplication: newAppEntry,
        ...buildDraftsPayload(store, uid),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/drafts/:id/reject', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const draftId = String(req.params.id || '').trim();
      const list = store.applicationDrafts?.[uid] || [];
      const draft = list.find((d) => d.id === draftId && d.userUid === uid);
      if (!draft) {
        res.status(404).json({ error: 'Brouillon introuvable.' });
        return;
      }

      const nowIso = new Date().toISOString();
      draft.status = 'rejected';
      draft.rejectedAt = nowIso;
      draft.updatedAt = nowIso;
      writeStore(store);
      await flushStoreToCloud(store);
      realtimeBus.emit('event', { targetUid: uid, type: 'drafts_update', data: { rejectedId: draft.id } });

      res.json({ ok: true, draft, ...buildDraftsPayload(store, uid) });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- USER GOOGLE APP PASSWORD GMAIL BRIDGE (NO OAUTH CONSOLE SETUP NEEDED) ---
  app.get('/api/user/gmail-config', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const user = req.authUid ? store.users[req.authUid] : undefined;
      res.json({
        connected: Boolean(user?.gmailIntegration?.verified && user?.gmailIntegration?.email),
        gmailEmail: user?.gmailIntegration?.email || '',
        lastTestedAt: user?.gmailIntegration?.lastTestedAt || '',
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/user/gmail-config', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      if (!user) {
        res.status(401).json({ error: 'Authentification requise.' });
        return;
      }

      const gmailEmail = String(req.body?.gmailEmail || user.email || '').trim().toLowerCase().slice(0, 200);
      const appPassword = normalizeGoogleAppPassword(String(req.body?.appPassword || ''));
      const skipLiveVerify =
        process.env.NODE_ENV !== 'production' &&
        process.env.VERCEL !== '1' &&
        Boolean(req.body?.skipLiveVerifyForTest);

      if (!isValidEmailAddress(gmailEmail)) {
        res.status(400).json({ error: 'Veuillez saisir une adresse Gmail valide (ex: prenom.nom@gmail.com).' });
        return;
      }
      if (appPassword.length < 12) {
        res.status(400).json({
          error: 'Votre clé d’application Google doit contenir 16 caractères (sans les espaces).',
        });
        return;
      }

      if (!skipLiveVerify) {
        await verifyUserGmailAppCredentials({ gmailEmail, appPassword });
      }

      const nowIso = new Date().toISOString();
      user.gmailIntegration = {
        email: gmailEmail,
        appPasswordEncrypted: encryptGmailAppSecret(appPassword, SESSION_SECRET),
        connectedAt: nowIso,
        lastTestedAt: nowIso,
        verified: true,
      };
      store.users[uid] = user;
      writeStore(store);
      await flushStoreToCloud(store);

      res.json({
        ok: true,
        connected: true,
        gmailEmail,
        lastTestedAt: nowIso,
        user: sanitizeUserResponse(user),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.delete('/api/user/gmail-config', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      if (user) {
        delete user.gmailIntegration;
        store.users[uid] = user;
        writeStore(store);
        await flushStoreToCloud(store);
      }
      res.json({ ok: true, connected: false, gmailEmail: '' });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/drafts/:id/push-gmail-draft', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      if (!user) {
        res.status(401).json({ error: 'Authentification requise.' });
        return;
      }
      const list = store.applicationDrafts?.[uid] || [];
      const draft = list.find((d) => d.id === String(req.params.id || '').trim() && d.userUid === uid);
      if (!draft) {
        res.status(404).json({ error: 'Brouillon introuvable.' });
        return;
      }
      if (!user.gmailIntegration?.verified || !user.gmailIntegration?.appPasswordEncrypted) {
        res.status(400).json({
          error: 'Connectez d’abord votre Gmail avec votre clé d’application Google (16 lettres).',
        });
        return;
      }

      let rawPass = '';
      for (const sec of ACCEPTED_SESSION_SECRETS) {
        rawPass = decryptGmailAppSecret(user.gmailIntegration.appPasswordEncrypted, sec);
        if (rawPass) break;
      }
      if (!rawPass) {
        res.status(400).json({
          error: 'Votre clé Gmail doit être reconnectée pour des raisons de sécurité.',
        });
        return;
      }

      const toEmailRaw = String(req.body?.toEmail || '').trim();
      const toEmail = toEmailRaw && isValidEmailAddress(toEmailRaw) ? toEmailRaw : undefined;
      const cvPdfBuf = buildCvPdfBuffer(
        draft.adaptedCv,
        req.body?.language === 'en' ? 'en' : 'fr'
      );
      const safeFileBase = draft.cvVersionTitle.replace(/[^a-zA-Z0-9À-ÿ _-]+/g, '-').slice(0, 80);

      const rawMime = await buildDraftMimeBuffer({
        fromEmail: user.gmailIntegration.email,
        fromName: `${user.firstName} ${user.lastName}`.trim() || draft.adaptedCv.fullName,
        toEmail,
        subject: draft.coverLetterSubject || `Candidature — ${draft.offerTitle} — ${draft.companyName}`,
        bodyText: `${draft.coverLetter}\n\n---\nLien de l'annonce : ${draft.offerUrl}\nPréparé par EVOLYS (${draft.aiTransparencyLabel})`,
        attachments: [
          {
            filename: `${safeFileBase}.pdf`,
            content: cvPdfBuf,
            contentType: 'application/pdf',
          },
        ],
      });

      const imapRes = await appendDraftToGmailImap({
        gmailEmail: user.gmailIntegration.email,
        appPassword: rawPass,
        rawMime,
      });

      const nowIso = new Date().toISOString();
      draft.gmailDraftCreatedAt = nowIso;
      draft.gmailDraftEmail = user.gmailIntegration.email;
      draft.updatedAt = nowIso;
      writeStore(store);
      await flushStoreToCloud(store);

      res.json({
        ok: true,
        folderUsed: imapRes.folderUsed,
        gmailEmail: user.gmailIntegration.email,
        draft,
        ...buildDraftsPayload(store, uid),
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  const handleDailyAutoApplyCron = async (req: Request, res: Response) => {
    try {
      const cronSecret = (process.env.CRON_SECRET || '').trim();
      const authHeader = String(req.headers.authorization || '').trim();
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

      let authorized = false;
      if (cronSecret && !cronSecret.startsWith('MY_') && bearerToken) {
        const expectedBuf = Buffer.from(cronSecret, 'utf8');
        const providedBuf = Buffer.from(bearerToken, 'utf8');
        if (expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf)) {
          authorized = true;
        }
      }
      if (!authorized && bearerToken) {
        const decoded = verifyAuthToken(bearerToken);
        if (decoded) {
          const storeCheck = readStore();
          const u = storeCheck.users[decoded.uid];
          const email = u?.email || decoded.profile?.email || '';
          const idKey = u?.identifierKey || '';
          if (isAdminEmail(email) || isAdminEmail(idKey)) {
            authorized = true;
          }
        }
      }
      if (!authorized && !cronSecret && process.env.VERCEL === '1' && req.headers['x-vercel-cron']) {
        authorized = true;
      }

      if (!authorized) {
        res.status(401).json({ error: 'Non autorisé : CRON_SECRET ou session administrateur requise.' });
        return;
      }

      await ensureStoreHydrated(true);
      const store = readStore();
      const todayKey = new Date().toISOString().slice(0, 10);
      const force = String(req.query?.force || req.body?.force || '') === '1' || req.body?.force === true;
      const onlyUid = String(req.query?.onlyUid || req.body?.onlyUid || '').trim();
      const prefetchedJobs = Array.isArray(req.body?.prefetchedJobs) ? req.body.prefetchedJobs : undefined;

      const targetUids = onlyUid
        ? store.users[onlyUid]
          ? [onlyUid]
          : []
        : Object.keys(store.users).filter((uid) => {
            const u = store.users[uid];
            if (!u || isAutomatedTestUserRecord(u)) return false;
            if (u.accountStatus === 'deleted' || u.accountStatus === 'suspended') return false;
            const prefs = normalizeAutoApplyPreferences(store, uid);
            return prefs.enabled;
          });

      let usersProcessed = 0;
      let totalDraftsCreated = 0;
      let totalMatchesCreated = 0;
      const perUserSummary: Array<{ uid: string; draftsCreated: number; matchesCreated: number }> = [];

      for (const uid of targetUids) {
        const existingToday = (store.applicationDrafts?.[uid] || []).some(
          (d) => d.runDate === todayKey
        );
        if (existingToday && !force) continue;
        const r = await runAutoApplyForUser(store, uid, {
          runDate: todayKey,
          prefetchedJobs,
        });
        usersProcessed += 1;
        totalDraftsCreated += r.draftsCreated;
        totalMatchesCreated += r.matchesCreated;
        perUserSummary.push({
          uid,
          draftsCreated: r.draftsCreated,
          matchesCreated: r.matchesCreated,
        });
      }

      store.lastAutoApplyCronDate = todayKey;
      writeStore(store);
      await flushStoreToCloud(store);
      emitAdminEvent('admin_users_update', { autoApplyCronDate: todayKey, totalDraftsCreated });

      res.json({
        ok: true,
        runDate: todayKey,
        usersProcessed,
        totalMatchesCreated,
        totalDraftsCreated,
        perUserSummary,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  };

  app.get('/api/cron/daily-auto-apply', handleDailyAutoApplyCron);
  app.post('/api/cron/daily-auto-apply', handleDailyAutoApplyCron);

  // --- VOICE NOTE CV TRANSCRIPTION + ATS CREATION ---
  app.post('/api/cv/from-voice', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        audioBase64,
        mimeType = 'audio/webm',
        targetRole = '',
        locality = '',
        language = 'fr',
      } = req.body || {};
      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';

      const transcribed = await transcribeVoiceNoteAi({
        audioBase64: typeof audioBase64 === 'string' ? audioBase64 : '',
        mimeType: typeof mimeType === 'string' ? mimeType : 'audio/webm',
        language: lang,
      });

      const built = await createCvFromScratchAi({
        mode: 'text',
        rawText: transcribed.transcript,
        targetRole: String(targetRole || '').trim(),
        locality: String(locality || '').trim(),
        language: lang,
      });

      const guard = await evaluateCvCommercialAbuse({
        req: req as AuthenticatedRequest,
        action: 'recreate',
        structuredCv: built.structuredCv as unknown as Record<string, unknown>,
        cvText: built.extractedText,
        targetRole: built.structuredCv.headline || String(targetRole || ''),
        language: lang,
      });
      if (!guard.allowed) {
        res.status(guard.status).json(guard.payload);
        return;
      }

      const analysisBaseline = analyzeCvLocally(
        built.extractedText,
        built.structuredCv.headline || String(targetRole || ''),
        lang
      );
      const analysis = {
        fileName: `CV_Vocal_${buildSafeRelayFileSlug(built.structuredCv.fullName)}_EVOLYS.pdf`,
        analyzedAt: new Date().toISOString(),
        ...analysisBaseline,
        extractedText: built.extractedText,
        structuredCv: built.structuredCv,
      };
      const recreated = {
        cv: built.structuredCv,
        projectedFormatScore: Math.max(92, Number(analysisBaseline.formatScore || 90)),
        projectedContentScore: Math.max(86, Number(analysisBaseline.contentScore || 84)),
        improvementsSummary:
          lang === 'en'
            ? [
                'Voice note accurately transcribed and structured into an ATS-ready EVOLYS CV',
                'Ready for PDF export, live editing, and 1-click applications',
              ]
            : [
                'Note vocale fidèlement transcrite et structurée en CV ATS EVOLYS complet',
                'Prêt pour l’export PDF, la retouche fine et la candidature en 1 clic',
              ],
      };

      if (req.authUid) {
        const st = readStore();
        recordUserActivity(
          st,
          req.authUid,
          'cv_voice',
          'Création de CV par note vocale',
          built.structuredCv.headline || built.structuredCv.fullName || String(targetRole || ''),
          'analysis'
        );
        writeStore(st);
        void flushStoreToCloud(st);
      }

      res.json({
        transcript: transcribed.transcript,
        engine: transcribed.engine,
        analysis,
        recreated,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- SCHOLARSHIPS DIRECTORY & INTERACTIVE APPLICATION SIMULATOR ---
  app.post('/api/scholarships/search', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureStoreHydrated();
      const {
        query = '',
        country = '',
        studyLevel = '',
        scope = 'all',
        field = '',
        cvText = '',
        forProfile = false,
        language = 'fr',
        refreshLive = false,
      } = req.body || {};
      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';

      const store = readStore();
      const uid = req.authUid || '';
      const userRec = uid ? store.users[uid] : undefined;
      const ws = uid ? store.workspaces[uid] : undefined;
      let resolvedCvText = typeof cvText === 'string' ? cvText.trim() : '';
      if (!resolvedCvText && ws && Array.isArray(ws.cvs) && ws.cvs.length > 0) {
        const latestCv = ws.cvs[0] as Record<string, unknown>;
        const extracted = typeof latestCv?.extractedText === 'string' ? latestCv.extractedText : '';
        const rolePart = typeof latestCv?.targetRole === 'string' ? latestCv.targetRole : '';
        resolvedCvText = `${rolePart}\n${extracted}`.trim().slice(0, 1800);
      }

      const result = await searchScholarshipsAi({
        query: String(query || '').slice(0, 140),
        country: String(country || '').slice(0, 80),
        studyLevel: String(studyLevel || '').slice(0, 60),
        scope: scope === 'national' || scope === 'international' ? scope : 'all',
        field: String(field || '').slice(0, 80),
        cvText: resolvedCvText.slice(0, 1800),
        userProfile: userRec
          ? {
              fullName: `${userRec.firstName || ''} ${userRec.lastName || ''}`.trim(),
              locality: userRec.locality,
              targetRole: userRec.targetRole,
              headline: userRec.headline,
            }
          : undefined,
        forProfile: Boolean(forProfile),
        language: lang,
        refreshLive: Boolean(refreshLive),
      });

      if (uid && (query || refreshLive || forProfile)) {
        const st = readStore();
        recordUserActivity(
          st,
          uid,
          'scholarship_search',
          forProfile ? 'Recommandation IA de bourses (profil)' : 'Recherche Google de bourses d’études',
          String(query || country || field || userRec?.targetRole || 'Actualisation Google').slice(0, 100),
          'scholarships'
        );
        writeStore(st);
        void flushStoreToCloud(st);
      }

      res.json(result);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/scholarships/history', requireBearerAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const simulations = store.scholarshipSimulations?.[uid] || [];
      res.json({ simulations });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/scholarships/simulate-start', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { scholarship, cvText = '', targetRole = '', language = 'fr' } = req.body || {};
      if (!scholarship || typeof scholarship !== 'object' || !String(scholarship.title || '').trim()) {
        res.status(400).json({ error: 'Bourse invalide pour la simulation.' });
        return;
      }
      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const pack = await generateScholarshipSimulationAi({
        scholarship: scholarship as ScholarshipCatalogRecord,
        cvText: typeof cvText === 'string' ? cvText : '',
        targetRole: typeof targetRole === 'string' ? targetRole : '',
        language: lang,
      });
      res.json({ pack });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/scholarships/simulate-evaluate', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        scholarshipId = '',
        scholarshipTitle = '',
        scholarshipProvider = '',
        officialUrl = '',
        eligibilityAnswers = {},
        checkedDocs = [],
        totalDocsCount = 0,
        formResponses = {},
        cvText = '',
        language = 'fr',
      } = req.body || {};

      if (!String(scholarshipTitle || '').trim()) {
        res.status(400).json({ error: 'Titre de la bourse requis pour l’évaluation.' });
        return;
      }

      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      const candidateName = user
        ? `${user.firstName || ''} ${user.lastName || ''}`.trim()
        : '';

      const cleanOfficialUrl = validateOptionalHttpLink(officialUrl);
      const evaluation = await evaluateScholarshipSimulationAi({
        scholarshipTitle: String(scholarshipTitle).slice(0, 180),
        scholarshipProvider: String(scholarshipProvider || 'Organisme officiel').slice(0, 160),
        officialUrl: cleanOfficialUrl,
        eligibilityAnswers: (eligibilityAnswers || {}) as Record<string, 'yes' | 'unsure' | 'no'>,
        checkedDocs: Array.isArray(checkedDocs) ? checkedDocs.map(String) : [],
        totalDocsCount: Math.max(0, Number(totalDocsCount || 0)),
        formResponses: (formResponses || {}) as Record<string, string>,
        cvText: typeof cvText === 'string' ? cvText : '',
        candidateName,
        language: lang,
      });

      const record: ScholarshipSimulationHistoryServer = {
        id: `schsim_${crypto.randomBytes(6).toString('hex')}`,
        userUid: uid,
        scholarshipId: String(scholarshipId || 'custom'),
        scholarshipTitle: String(scholarshipTitle).slice(0, 180),
        provider: String(scholarshipProvider || '').slice(0, 160),
        officialUrl: cleanOfficialUrl,
        evaluation,
        createdAt: new Date().toISOString(),
      };

      if (!store.scholarshipSimulations) store.scholarshipSimulations = {};
      const curList = store.scholarshipSimulations[uid] || [];
      store.scholarshipSimulations[uid] = [record, ...curList].slice(0, 30);

      recordUserActivity(
        store,
        uid,
        'scholarship_sim',
        `Simulation dossier bourse (${evaluation.readinessScore}/100)`,
        record.scholarshipTitle,
        'scholarships'
      );
      writeStore(store);
      await flushStoreToCloud(store);

      res.json({ ok: true, simulation: record, simulations: store.scholarshipSimulations[uid] });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // --- FREELANCE & SHORT MISSIONS HUB (P2P + RECRUITERS + ONLINE GIGS) ---
  app.get('/api/freelance/feed', requireBearerAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const allPosts = Object.values(store.freelancePosts || {})
        .filter((p) => {
          if (!p) return false;
          const owner = store.users[p.ownerUid];
          if (owner && (owner.accountStatus === 'deleted' || owner.accountStatus === 'suspended')) {
            return false;
          }
          return true;
        })
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

      const openPosts = allPosts.filter((p) => p.status === 'open');
      const myPosts = allPosts.filter((p) => p.ownerUid === uid);
      const allProposals = Object.values(store.freelanceProposals || {}).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );

      const receivedProposals = allProposals.filter((pr) => pr.postOwnerUid === uid);
      const sentProposals = allProposals.filter((pr) => pr.proposerUid === uid);

      // Hide raw owner email/phone on public feed unless proposer is accepted / in discussion (or post owner)
      const acceptedPostIds = new Set(
        sentProposals
          .filter((pr) => pr.status === 'accepted' || pr.status === 'in_discussion')
          .map((pr) => pr.postId)
      );
      const safePosts = openPosts.map((p) => {
        const showDirectContact = p.ownerUid === uid || acceptedPostIds.has(p.id);
        return {
          ...p,
          authorEmail: showDirectContact ? p.authorEmail : '',
          authorPhone: showDirectContact ? p.authorPhone : '',
        };
      });

      res.json({
        posts: safePosts,
        myPosts,
        receivedProposals,
        sentProposals,
      });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/freelance/posts', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      if (!user) {
        res.status(404).json({ error: 'Utilisateur introuvable.' });
        return;
      }

      const {
        kind = 'talent_offer',
        title = '',
        category = 'Numérique & Tech',
        description = '',
        skills = [],
        budgetLabel = '',
        durationLabel = '',
        remote = true,
        locality = '',
        portfolioUrl = '',
        availabilityLabel = '',
      } = req.body || {};

      const cleanTitle = String(title || '').trim();
      const cleanDesc = String(description || '').trim();
      if (cleanTitle.length < 4 || cleanDesc.length < 15) {
        res.status(400).json({
          error: 'Renseignez un titre clair (min 4 car.) et une description détaillée de votre service ou mission.',
        });
        return;
      }

      const resolvedKind: FreelancePostServer['kind'] =
        kind === 'client_mission' || kind === 'recruiter_gig' ? kind : 'talent_offer';
      const cleanSkills = Array.isArray(skills)
        ? skills.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 12)
        : String(skills || '')
            .split(/[,;]+/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 12);
      const cleanUrl = validateOptionalHttpLink(portfolioUrl);
      const nowIso = new Date().toISOString();
      const authorName =
        `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email || 'Membre EVOLYS';

      const post: FreelancePostServer = {
        id: `flp_${crypto.randomBytes(6).toString('hex')}`,
        ownerUid: uid,
        authorName: authorName.slice(0, 100),
        authorEmail: user.email || '',
        authorPhone: user.phone || '',
        kind: resolvedKind,
        title: cleanTitle.slice(0, 140),
        category: String(category || 'Polyvalent').trim().slice(0, 60),
        description: cleanDesc.slice(0, 1800),
        skills: cleanSkills,
        budgetLabel: String(budgetLabel || 'À négocier').trim().slice(0, 80),
        durationLabel: String(durationLabel || 'Flexible').trim().slice(0, 80),
        remote: remote !== false,
        locality: String(locality || user.locality || "Côte d'Ivoire").trim().slice(0, 80),
        portfolioUrl: cleanUrl,
        availabilityLabel: String(availabilityLabel || 'Disponible immédiatement').trim().slice(0, 80),
        status: 'open',
        applicationsCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (!store.freelancePosts) store.freelancePosts = {};
      store.freelancePosts[post.id] = post;

      recordUserActivity(
        store,
        uid,
        'freelance_post',
        resolvedKind === 'talent_offer'
          ? 'Publication profil freelance EVOLYS'
          : 'Publication mission freelance courte',
        post.title,
        'freelance'
      );
      writeStore(store);
      await flushStoreToCloud(store);
      realtimeBus.emit('event', { targetUid: '*', type: 'freelance_update', data: { postId: post.id } });

      res.json({ ok: true, post });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.patch('/api/freelance/posts/:id', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      const post = store.freelancePosts?.[req.params.id];
      if (!post) {
        res.status(404).json({ error: 'Annonce freelance introuvable.' });
        return;
      }
      const isAdmin = Boolean(user && isAdminEmail(user.email || user.identifierKey));
      if (post.ownerUid !== uid && !isAdmin) {
        res.status(403).json({ error: 'Vous ne pouvez modifier que vos propres annonces.' });
        return;
      }
      const nextStatus = req.body?.status;
      if (nextStatus === 'open' || nextStatus === 'paused' || nextStatus === 'closed') {
        post.status = nextStatus;
      }
      if (typeof req.body?.title === 'string' && req.body.title.trim().length >= 4) {
        post.title = req.body.title.trim().slice(0, 140);
      }
      if (typeof req.body?.description === 'string' && req.body.description.trim().length >= 15) {
        post.description = req.body.description.trim().slice(0, 1800);
      }
      post.updatedAt = new Date().toISOString();
      writeStore(store);
      await flushStoreToCloud(store);
      realtimeBus.emit('event', { targetUid: '*', type: 'freelance_update', data: { postId: post.id } });
      res.json({ ok: true, post });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.delete('/api/freelance/posts/:id', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const user = store.users[uid];
      const post = store.freelancePosts?.[req.params.id];
      if (!post) {
        res.status(404).json({ error: 'Annonce freelance introuvable.' });
        return;
      }
      const isAdmin = Boolean(user && isAdminEmail(user.email || user.identifierKey));
      if (post.ownerUid !== uid && !isAdmin) {
        res.status(403).json({ error: 'Suppression non autorisée.' });
        return;
      }
      delete store.freelancePosts![req.params.id];
      writeStore(store);
      await flushStoreToCloud(store);
      realtimeBus.emit('event', { targetUid: '*', type: 'freelance_update', data: { postId: req.params.id } });
      res.json({ ok: true });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/freelance/posts/:id/connect', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const proposer = store.users[uid];
      const post = store.freelancePosts?.[req.params.id];
      if (!post || post.status !== 'open') {
        res.status(404).json({ error: 'Cette annonce freelance n’est plus active.' });
        return;
      }
      if (post.ownerUid === uid) {
        res.status(400).json({ error: 'Vous ne pouvez pas postuler à votre propre annonce.' });
        return;
      }
      if (!proposer) {
        res.status(404).json({ error: 'Profil utilisateur introuvable.' });
        return;
      }

      const cleanMessage = String(req.body?.message || '').trim();
      if (cleanMessage.length < 10) {
        res.status(400).json({ error: 'Écrivez un message de présentation d’au moins 10 caractères.' });
        return;
      }

      const existingSame = Object.values(store.freelanceProposals || {}).find(
        (pr) => pr.postId === post.id && pr.proposerUid === uid && pr.status === 'pending'
      );
      if (existingSame) {
        res.status(409).json({ error: 'Vous avez déjà une proposition en attente sur cette annonce.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const proposerName =
        `${proposer.firstName || ''} ${proposer.lastName || ''}`.trim() || proposer.email || 'Membre EVOLYS';
      const proposal: FreelanceProposalServer = {
        id: `flc_${crypto.randomBytes(6).toString('hex')}`,
        postId: post.id,
        postTitle: post.title,
        postKind: post.kind,
        postOwnerUid: post.ownerUid,
        postOwnerName: post.authorName,
        proposerUid: uid,
        proposerName: proposerName.slice(0, 100),
        proposerEmail: proposer.email || '',
        proposerPhone: proposer.phone || '',
        proposerHeadline: String(req.body?.proposerHeadline || proposer.headline || proposer.targetRole || '').trim().slice(0, 120),
        message: cleanMessage.slice(0, 1600),
        proposedRate: String(req.body?.proposedRate || '').trim().slice(0, 80),
        availability: String(req.body?.availability || '').trim().slice(0, 80),
        portfolioUrl: validateOptionalHttpLink(req.body?.portfolioUrl),
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (!store.freelanceProposals) store.freelanceProposals = {};
      store.freelanceProposals[proposal.id] = proposal;
      post.applicationsCount = Number(post.applicationsCount || 0) + 1;
      post.updatedAt = nowIso;

      pushNotificationInStore(
        store,
        post.ownerUid,
        {
          title: `Nouvelle proposition freelance : ${post.title}`,
          body: `${proposerName} souhaite collaborer avec vous (${proposal.proposedRate || 'tarif à discuter'}). Ouvrez l’espace Freelance pour répondre.`,
          category: 'freelance',
          actionView: 'freelance',
        },
        { skipDedupe: true }
      );

      recordUserActivity(
        store,
        uid,
        'freelance_connect',
        'Mise en relation freelance envoyée',
        `${post.title} → ${post.authorName}`,
        'freelance'
      );
      writeStore(store);
      await flushStoreToCloud(store);
      realtimeBus.emit('event', { targetUid: post.ownerUid, type: 'freelance_update', data: { proposalId: proposal.id } });
      realtimeBus.emit('event', { targetUid: uid, type: 'freelance_update', data: { proposalId: proposal.id } });

      res.json({ ok: true, proposal });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.patch('/api/freelance/proposals/:id/status', requireBearerAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const store = readStore();
      const uid = req.authUid!;
      const proposal = store.freelanceProposals?.[req.params.id];
      if (!proposal) {
        res.status(404).json({ error: 'Proposition introuvable.' });
        return;
      }
      if (proposal.postOwnerUid !== uid) {
        res.status(403).json({ error: 'Seul l’auteur de l’annonce peut répondre à cette proposition.' });
        return;
      }
      const nextStatus = req.body?.status;
      if (nextStatus !== 'in_discussion' && nextStatus !== 'accepted' && nextStatus !== 'declined') {
        res.status(400).json({ error: 'Statut invalide.' });
        return;
      }
      const owner = store.users[uid];
      proposal.status = nextStatus;
      if (typeof req.body?.ownerReply === 'string' && req.body.ownerReply.trim()) {
        proposal.ownerReply = req.body.ownerReply.trim().slice(0, 1200);
      }
      if (nextStatus === 'accepted' || nextStatus === 'in_discussion') {
        proposal.postOwnerEmail = owner?.email || proposal.postOwnerEmail || '';
        proposal.postOwnerPhone = owner?.phone || proposal.postOwnerPhone || '';
      }
      proposal.updatedAt = new Date().toISOString();

      const statusLabel =
        nextStatus === 'accepted'
          ? 'Proposition acceptée'
          : nextStatus === 'in_discussion'
            ? 'Échange ouvert'
            : 'Proposition déclinée';
      pushNotificationInStore(
        store,
        proposal.proposerUid,
        {
          title: `${statusLabel} — ${proposal.postTitle}`,
          body:
            nextStatus === 'accepted' || nextStatus === 'in_discussion'
              ? `${proposal.postOwnerName} a répondu et partagé ses coordonnées de contact dans votre espace Freelance.`
              : `${proposal.postOwnerName} a clôturé cette demande pour le moment.`,
          category: 'freelance',
          actionView: 'freelance',
        },
        { skipDedupe: true }
      );

      writeStore(store);
      await flushStoreToCloud(store);
      realtimeBus.emit('event', { targetUid: proposal.proposerUid, type: 'freelance_update', data: { proposalId: proposal.id } });
      realtimeBus.emit('event', { targetUid: uid, type: 'freelance_update', data: { proposalId: proposal.id } });

      res.json({ ok: true, proposal });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.post('/api/freelance/search-online', requireActiveSubscription, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { query = '', skills = [], locality = '', language = 'fr' } = req.body || {};
      const lang: 'fr' | 'en' = language === 'en' ? 'en' : 'fr';
      const result = await searchOnlineFreelanceJobsAi({
        query: String(query || '').slice(0, 120),
        skills: Array.isArray(skills) ? skills.map(String).slice(0, 8) : [],
        locality: String(locality || '').slice(0, 80),
        language: lang,
      });

      if (req.authUid && query) {
        const st = readStore();
        recordUserActivity(
          st,
          req.authUid,
          'freelance_search',
          'Recherche missions freelance en ligne',
          String(query).slice(0, 100),
          'freelance'
        );
        writeStore(st);
        void flushStoreToCloud(st);
      }

      res.json(result);
    } catch (err) {
      handleApiError(res, err);
    }
  });

  app.get('/api/app-version', (_req: Request, res: Response) => {
    res.json({
      version: APP_VERSION,
      launchDate: '2026-05-29',
      launchLabel: 'Dimanche 29 Mai',
    });
  });

  // Module M1 — Modular B2B/ATS core router (additive, non-destructive)
  app.use(
    '/api',
    createPlatformCoreRouter({
      requireBearerAuth: requireBearerAuth as express.RequestHandler,
      appVersion: APP_VERSION,
    })
  );

  // Module M2 — Company organizations, verification & multi-role RBAC router
  app.use(
    '/api',
    createOrganizationsRouter({
      requireBearerAuth: requireBearerAuth as express.RequestHandler,
      requireAdminAuth: requireAdminAuth as express.RequestHandler,
    })
  );

  // Module M3 — Free company job postings & candidate native discovery/apply router
  app.use(
    '/api',
    createJobsRouter({
      requireBearerAuth: requireBearerAuth as express.RequestHandler,
    })
  );

  // Module M4 — Native ATS (explainable scoring, pipeline, notes, interviews, analytics, CSV export)
  app.use(
    '/api',
    createAtsRouter({
      requireBearerAuth: requireBearerAuth as express.RequestHandler,
    })
  );

  // Module M5 — Flexible monthly ATS billing via Paystack
  app.use(
    '/api',
    createOrgBillingRouter({
      requireBearerAuth: requireBearerAuth as express.RequestHandler,
    })
  );

  // Module M6 — Microsoft Outlook / Graph OAuth 2.0 (root mount for /auth/microsoft/callback)
  app.use(createOutlookOAuthRouter());

  // Module M7 — External HR connectors (scoped API keys, SSRF-safe signed webhooks, partner v1 API)
  app.use(
    '/api',
    createIntegrationsRouter({
      requireBearerAuth: requireBearerAuth as express.RequestHandler,
    })
  );

  // Start background 10-minute auto-dispatch sweep & 06:00 AM daily auto-apply scheduler on long-lived Node servers
  if (!process.env.VERCEL) {
    setInterval(() => {
      void processDueQueuedApplications(lastKnownAppOrigin || process.env.APP_URL || 'https://evolys.app');
    }, 25000);

    setInterval(() => {
      void (async () => {
        const store = readStore();
        let ranAny = false;
        const now = new Date();
        for (const uid of Object.keys(store.users)) {
          const u = store.users[uid];
          if (!u || isAutomatedTestUserRecord(u)) continue;
          if (u.accountStatus === 'deleted' || u.accountStatus === 'suspended') continue;
          const prefs = normalizeAutoApplyPreferences(store, uid);
          const existingDrafts = store.applicationDrafts?.[uid] || [];
          const check = isUserScheduleDueNow(prefs, existingDrafts, now);
          if (!check.due) continue;
          if (!ranAny) {
            await ensureStoreHydrated();
          }
          await runAutoApplyForUser(store, uid, { runDate: check.dateKey }).catch(() => null);
          ranAny = true;
        }
        if (ranAny) {
          store.lastAutoApplyCronDate = now.toISOString().slice(0, 10);
          writeStore(store);
          await flushStoreToCloud(store);
        }
      })();
    }, 60 * 1000);
  }

  // Global JSON error fallback middleware (prevents non-JSON Express/body-parser 500 crashes)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    handleApiError(res, err);
  });

  return app;
}

