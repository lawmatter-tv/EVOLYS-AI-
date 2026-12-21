export type AppLanguage = 'fr' | 'en';
export type AppThemeMode = 'light' | 'dark';
export type CvTemplateStyle = 'ats-classic' | 'evolys-modern' | 'minimalist';
export type CvAccentColor = 'black' | 'sky-blue' | 'navy' | 'charcoal' | 'burgundy';

export type CheckStatus = 'passed' | 'warning' | 'failed';

export interface AtsCheckItem {
  id: string;
  label: string;
  pointsEarned: number;
  maxPoints: number;
  status: CheckStatus;
  finding: string;
  explanation: string;
  howToFix: string;
}

export interface ContentPassedCheck {
  title: string;
  detail: string;
}

export interface ContentIssueItem {
  id: string;
  title: string;
  summary: string;
  whyItMatters: string;
  fromYourCv: string;
  howToImprove: string;
  severity: 'high' | 'medium';
}

export interface QuickWinItem {
  id: string;
  title: string;
  pointsGain: number;
  description: string;
  targetSection: string;
}

export interface LineFeedbackItem {
  id: string;
  section: string;
  originalLine: string;
  issue: string;
  improvedLine: string;
  rationale: string;
}

export interface CvExperience {
  role: string;
  company: string;
  period: string;
  location: string;
  bullets: string[];
}

export interface CvEducation {
  degree: string;
  school: string;
  period: string;
  details: string;
}

export interface StructuredCvData {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  links: string[];
  summary: string;
  experiences: CvExperience[];
  education: CvEducation[];
  skills: string[];
  languages: string[];
  certifications: string[];
  interests?: string[];
  additionalInfo?: string;
}

export interface RadarCriteriaMetrics {
  atsCompatibility: number;
  skillRelevance: number;
  experienceImpact: number;
  quantifiedResults: number;
  sectionStructure: number;
  readability: number;
}

export interface CvAnalysisResult {
  fileName: string;
  analyzedAt: string;
  extractedText: string;
  formatScore: number;
  contentScore: number;
  formatVerdict: string;
  contentVerdict: string;
  summaryBanner: string;
  potentialGainPoints: number;
  radarMetrics?: RadarCriteriaMetrics;
  atsChecks: AtsCheckItem[];
  contentPassedChecks: ContentPassedCheck[];
  contentIssues: ContentIssueItem[];
  quickWins: QuickWinItem[];
  lineByLineFeedback: LineFeedbackItem[];
  structuredCv: StructuredCvData;
}

export interface RecreatedCvResult {
  cv: StructuredCvData;
  projectedFormatScore: number;
  projectedContentScore: number;
  improvementsSummary: string[];
  tailoredFor?: {
    company: string;
    jobTitle: string;
    matchScoreAfterTailoring?: number;
  };
}

export interface JobMatchResult {
  matchScore: number;
  roleFitSummary: string;
  matchedKeywords: string[];
  missingKeywords: string[];
  exactAdditions: {
    targetSection: string;
    suggestion: string;
    reason: string;
  }[];
}

export interface CompanyCompatibilityItem {
  company: string;
  sector: string;
  compatibilityScore: number;
  verdict: string;
  keyStrengths: string[];
  priorityGaps: string[];
}

export interface CompanyCompatibilityResult {
  overallReadiness: string;
  companies: CompanyCompatibilityItem[];
}

export interface CoverLetterResult {
  subject: string;
  greeting: string;
  paragraphs: string[];
  closing: string;
  fullText: string;
}

export interface InterviewQuestionItem {
  id: string;
  category: string;
  question: string;
  whyRecruiterAsks: string;
  starAnswerGuide: string;
  starBreakdown?: {
    situation: string;
    task: string;
    action: string;
    result: string;
  };
}

export interface InterviewPrepResult {
  focusSummary: string;
  questions: InterviewQuestionItem[];
}

export interface JobListingItem {
  id: string;
  title: string;
  company: string;
  location: string;
  source: string;
  contractType: string;
  publishedAt: string;
  summary: string;
  description: string;
  url: string;
  scope?: 'local' | 'international';
  matchScore?: number;
  matchReasons?: string[];
  deadline?: string;
  deadlineLabel?: string;
  deadlineStatus?: 'urgent' | 'open' | 'expired' | 'unspecified';
  daysRemaining?: number;
  requiredExperience?: string;
  targetProfile?: string;
  applicationInstructions?: string;
  salaryRange?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactInfo?: string;
}

export interface JobSearchResult {
  locality: string;
  query: string;
  jobs: JobListingItem[];
  sourcesUsed: string[];
  groundingLinks: { title: string; url: string }[];
  detectedProfileSummary?: string;
  detectedRoles?: string[];
  discoveredLocalPortals?: Array<{ name: string; domain: string; url?: string }>;
  localCount?: number;
  internationalCount?: number;
  expiredFilteredCount?: number;
}

export interface ParsedExternalOfferResult {
  jobTitle: string;
  company: string;
  location: string;
  description: string;
  sourceUrl: string;
  contactEmail?: string;
  contactPhone?: string;
  contactInfo?: string;
}

export type ApplicationStatus = 'a_envoyer' | 'envoye' | 'retenu' | 'entretien' | 'offre' | 'refus';

export type RelayApplicationStatus =
  | 'queued_10m'
  | 'sent_to_company'
  | 'interview_invited'
  | 'declined';

export interface AdminRadarScoreItem {
  axis: string;
  score: number;
}

export interface AdminStatsDossier {
  atsScore: number;
  matchScore: number;
  overallVerdict: string;
  executiveSummary: string;
  keyStrengths: string[];
  priorityGaps: string[];
  interviewQuestionsToAsk: string[];
  salaryOrSeniorityHint: string;
  radarScores?: AdminRadarScoreItem[];
  generatedAt: string;
}

export interface RecruiterFeedbackPayload {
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

export interface RelayApplicationRecord {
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
  adminDossier: AdminStatsDossier;
  status: RelayApplicationStatus;
  autoSendEnabled: boolean;
  queuedAt: string;
  scheduledSendAt: string;
  sentToCompanyAt?: string;
  emailDeliveryMode?: 'resend' | 'gmail_ready' | 'admin_icloud' | 'admin_gmail' | 'admin_smtp';
  dispatchNote?: string;
  recruiterToken: string;
  recruiterFeedback?: RecruiterFeedbackPayload;
  aiCandidateMessage?: string;
  candidateNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CandidateApplication {
  id: string;
  candidateName: string;
  company: string;
  jobTitle: string;
  recipientEmail?: string;
  status: ApplicationStatus;
  appliedDate: string;
  atsScoreSnapshot: number;
  notes: string;
  coverLetterSnapshot?: string;
  gmailMessageId?: string;
  relayId?: string;
  relayStatus?: RelayApplicationStatus;
  scheduledSendAt?: string;
  sentToCompanyAt?: string;
  dispatchNote?: string;
  aiCandidateMessage?: string;
  recruiterFeedback?: RecruiterFeedbackPayload;
  jobUrl?: string;
}

export interface SavedCvHistoryItem {
  id: string;
  fileName: string;
  candidateName: string;
  targetRole: string;
  formatScore: number;
  contentScore: number;
  analyzedAt: string;
  analysis: CvAnalysisResult;
  recreated?: RecreatedCvResult;
}

export type AuthMethod = 'password' | 'google' | 'apple' | 'email_otp';
export type SubscriptionPlan = 'trial' | 'standard' | 'business' | 'premium' | 'free';
export type SubscriptionStatus = 'trialing' | 'active' | 'expired' | 'canceled';
export type AccountType = 'personal' | 'company';
export type AccountModerationStatus = 'active' | 'warned' | 'suspended' | 'deleted';

export interface UserAccountProfile {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  authMethod: AuthMethod;
  accountType?: AccountType;
  companyName?: string;
  locality: string;
  plan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  freeAccessSince?: string;
  clerkUserId?: string;
  trialStartedAt: string;
  trialEndsAt: string;
  stripeCustomerId?: string;
  isAdmin?: boolean;
  photoDataUrl?: string;
  targetRole?: string;
  headline?: string;
  profileLocked?: boolean;
  accountStatus?: AccountModerationStatus;
  warningCount?: number;
  abuseRiskScore?: number;
  lastWarningMessage?: string;
  distinctCvProfilesCount?: number;
  gmailAppConnected?: boolean;
  gmailAppEmail?: string;
  totpEnabled?: boolean;
  totpVerifiedAt?: string;
}

export type NotificationCategory =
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

export interface SmartNotification {
  id: string;
  title: string;
  body: string;
  category: NotificationCategory;
  read: boolean;
  createdAt: string;
  actionView?:
    | 'analysis'
    | 'recreate'
    | 'tools'
    | 'applications'
    | 'drafts'
    | 'business'
    | 'academy'
    | 'missions'
    | 'boutique'
    | 'scholarships'
    | 'freelance'
    | 'settings'
    | 'admin';
  meta?: {
    relayId?: string;
    interviewDate?: string;
    interviewTime?: string;
    interviewLocation?: string;
    interviewLink?: string;
    company?: string;
    jobTitle?: string;
  };
}

export interface ContactUserInteraction {
  uid: string;
  userName: string;
  userEmail: string;
  jobTitle?: string;
  action: 'viewed' | 'applied';
  at: string;
}

export interface CompanyContact {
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
  viewedByUsers?: ContactUserInteraction[];
  appliedByUsers?: ContactUserInteraction[];
  addedAt: string;
  updatedAt?: string;
}

export type AdminMailProvider = 'icloud' | 'gmail' | 'custom' | 'none';

export interface AdminMailConfigStatus {
  configured: boolean;
  provider: AdminMailProvider;
  senderEmail: string;
  senderName: string;
  smtpHost?: string;
  smtpPort?: number;
  hasPassword: boolean;
  updatedAt?: string;
  lastVerifiedAt?: string;
  lastError?: string;
}

export interface NewsletterCampaign {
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

export interface AbuseIncidentRecord {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  plan: SubscriptionPlan;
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

export interface BusinessClientRecord {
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

export interface AdminUserOverview {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  photoDataUrl?: string;
  locality: string;
  targetRole?: string;
  headline?: string;
  plan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  accountStatus: AccountModerationStatus;
  warningCount: number;
  abuseRiskScore: number;
  distinctCvProfilesCount: number;
  lastWarningMessage?: string;
  trialStartedAt: string;
  trialEndsAt: string;
  createdAt: string;
  cvCount: number;
  applicationsCount: number;
  isAdmin: boolean;
  authSource?: string;
  lastSeenAt?: string;
  lastActionLabel?: string;
  lastActionAt?: string;
  academyCoursesCount?: number;
  academyXp?: number;
  draftsCount?: number;
  cvTitles?: string[];
  totpEnabled?: boolean;
}

export interface AdminActivityLogEntry {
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

export type PromoTaskType = 'promo_video' | 'promo_poster' | 'social_share';

export interface PromoTaskSubmission {
  id: string;
  ownerUid: string;
  authorName: string;
  authorEmail: string;
  taskType: PromoTaskType;
  title: string;
  description: string;
  socialHandle?: string;
  externalUrl?: string;
  mediaFileName?: string;
  mediaMimeType?: string;
  mediaUrl?: string;
  status: 'pending' | 'approved' | 'rejected';
  adminFeedback?: string;
  rewardMonthsGranted?: number;
  createdAt: string;
  reviewedAt?: string;
}

export interface AcademyInteractiveStep {
  id: string;
  title: string;
  visualType: 'concept' | 'checklist' | 'comparison' | 'scenario' | 'example' | 'workflow' | 'pitch';
  body: string;
  promptQuestion?: string;
  revealAnswer?: string;
}

export interface AcademyWebMediaItem {
  id: string;
  kind: 'image' | 'draw' | 'schema' | 'article';
  title: string;
  url?: string;
  thumbnailUrl?: string;
  caption?: string;
  sourceName?: string;
}

export interface AcademyAnimatedDiagram {
  title: string;
  subtitle?: string;
  nodes: Array<{
    id: string;
    label: string;
    detail: string;
    metric?: string;
  }>;
  drawCaption?: string;
  drawCallouts?: string[];
}

export interface AcademyQuizQuestion {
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
}

export interface AcademyDayModule {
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
  interactiveSteps?: AcademyInteractiveStep[];
  animatedDiagram?: AcademyAnimatedDiagram;
  webMedia?: AcademyWebMediaItem[];
  quiz: AcademyQuizQuestion[];
  completed: boolean;
  completedAt?: string;
}

export type AcademyCourseSourceType =
  | 'ai'
  | 'cv_profile'
  | 'user_document'
  | 'admin_document'
  | 'community';

export interface AcademyCourse {
  id: string;
  skillTopic: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  goal?: string;
  estimatedDuration?: string;
  estimatedOutcome: string;
  masteryChecklist?: string[];
  sourceType?: AcademyCourseSourceType;
  sourceDocumentId?: string;
  sourceDocumentTitle?: string;
  authorName?: string;
  authorRole?: 'admin' | 'user' | 'ai';
  coverImageUrl?: string;
  coverSourceName?: string;
  webResources?: AcademyWebMediaItem[];
  isPublished?: boolean;
  communityCourseId?: string;
  days: AcademyDayModule[];
  createdAt: string;
  updatedAt: string;
}

export interface AcademyState {
  xpTotal: number;
  streakDays: number;
  lastCompletedDate?: string;
  courses: AcademyCourse[];
}

export interface AcademySourceDocument {
  id: string;
  ownerUid: string;
  authorName: string;
  authorRole: 'admin' | 'user';
  isOfficialAdmin?: boolean;
  title: string;
  fileName: string;
  mimeType: string;
  visibility: 'public' | 'private';
  summary: string;
  keyConcepts: string[];
  suggestedTopic: string;
  suggestedLevel: 'beginner' | 'intermediate' | 'advanced';
  usageCount: number;
  createdAt: string;
}

export interface CommunityAcademyCourse {
  id: string;
  ownerUid: string;
  authorName: string;
  authorRole: 'admin' | 'user';
  isOfficialAdmin?: boolean;
  sourceType: AcademyCourseSourceType;
  sourceDocumentTitle?: string;
  skillTopic: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  estimatedOutcome: string;
  lessonsCount: number;
  enrollCount: number;
  coverImageUrl?: string;
  coverSourceName?: string;
  webResources?: AcademyWebMediaItem[];
  course: AcademyCourse;
  createdAt: string;
}

export interface AcademyCvRecommendationPayload {
  forYou: Array<{
    id: string;
    topic: string;
    level: 'beginner' | 'intermediate' | 'advanced';
    reason: string;
    goal: string;
    priority: 'high' | 'medium';
  }>;
  shareFromYourCv: Array<{
    id: string;
    topic: string;
    level: 'intermediate' | 'advanced';
    experienceProof: string;
    reasonToShare: string;
  }>;
}

export type BoutiqueProductCategory = 'cv_pack' | 'coaching' | 'linkedin' | 'bundle';
export type BoutiqueProductImageKey = 'cv_pack' | 'interview_coaching' | 'linkedin_kit' | 'career_bundle';

export interface BoutiqueProduct {
  id: string;
  title: string;
  subtitle?: string;
  description: string;
  category: BoutiqueProductCategory;
  badge?: string;
  features: string[];
  deliveryType?: 'instant_download' | 'session_booking';
  priceUsd: number;
  priceXof: number;
  imageUrl?: string;
  imageKey: BoutiqueProductImageKey;
  active?: boolean;
  freeAccessWithoutSubscription?: boolean;
  deliveryContent?: string;
  deliveryUrl?: string;
}

export interface BoutiqueOrderItem {
  productId: string;
  title: string;
  quantity: number;
  unitPriceXof: number;
  unitPriceUsd: number;
}

export interface BoutiqueOrder {
  id: string;
  ownerUid: string;
  buyerName: string;
  buyerEmail: string;
  items: BoutiqueOrderItem[];
  totalXof: number;
  totalUsd: number;
  status: 'pending' | 'paid' | 'fulfilled';
  paymentMode: 'paystack_live' | 'paystack_test' | 'sandbox';
  sessionId: string;
  paystackReference?: string;
  createdAt: string;
  paidAt?: string;
}

export interface AdminBroadcastNotificationRecord {
  id: string;
  title: string;
  body: string;
  category: NotificationCategory;
  actionView: NonNullable<SmartNotification['actionView']>;
  targetMode: 'all' | 'subscribed' | 'trial' | 'expired' | 'single';
  targetUid?: string;
  targetLabel?: string;
  recipientCount: number;
  emailSentCount: number;
  createdAt: string;
  sentByEmail: string;
}

export type CloudPersistenceDriver =
  | 'mongodb'
  | 'mongodb+kv'
  | 'mongodb+supabase'
  | 'mongodb+supabase+kv'
  | 'supabase+kv'
  | 'supabase'
  | 'kv'
  | 'disk_only';

export interface AdminOverviewPayload {
  stats: {
    totalUsers: number;
    subscribedUsers: number;
    standardUsers: number;
    businessUsers: number;
    trialUsers: number;
    nonSubscribedUsers: number;
    totalApplications: number;
    pending10mCount: number;
    sentCount: number;
    interviewCount: number;
    declinedCount: number;
    companyContactsCount: number;
    abuseIncidentCount: number;
    warnedUsersCount: number;
    bannedCount: number;
    pendingPromoTasksCount?: number;
    boutiqueOrdersCount?: number;
    academyDocumentsCount?: number;
    academyCommunityCount?: number;
    contactsWithEmailCount?: number;
    contactsViewedCount?: number;
    contactsAppliedCount?: number;
    adminNotificationsCount?: number;
    estimatedMrrUsd: string;
  };
  users: AdminUserOverview[];
  relayApplications: RelayApplicationRecord[];
  companyContacts: CompanyContact[];
  newsletters: NewsletterCampaign[];
  adminNotifications?: AdminBroadcastNotificationRecord[];
  abuseIncidents: AbuseIncidentRecord[];
  promoTasks?: PromoTaskSubmission[];
  boutiqueProducts?: BoutiqueProduct[];
  boutiqueOrders?: BoutiqueOrder[];
  academyDocuments?: AcademySourceDocument[];
  academyCommunityCourses?: CommunityAcademyCourse[];
  activityLogs?: AdminActivityLogEntry[];
  adminMailConfig?: AdminMailConfigStatus;
  auditInfo?: {
    totalRegisteredExact: number;
    serverUsersCount: number;
    firestoreUsersCount?: number;
    supabaseAuthUsersCount: number;
    cloudStoreDriver: CloudPersistenceDriver;
    isEphemeralVercelTmp: boolean;
    cloudSyncError?: string;
    lastHydratedAt?: string;
    lastFlushedAt?: string;
    lastAutoApplyCronDate?: string;
    autoApplyDraftsCount?: number;
  };
}

export type AutoApplyContractType = 'CDI' | 'CDD' | 'Stage' | 'Alternance';

export interface AutoApplyPreferences {
  enabled: boolean;
  city: string;
  contractTypes: AutoApplyContractType[];
  sector: string;
  targetRole: string;
  scheduleTime?: string;
  timezone?: string;
  frequency?: 'daily' | 'weekdays';
  updatedAt?: string;
}

export interface JobMatchRecord {
  id: string;
  userUid: string;
  title: string;
  company: string;
  location: string;
  contractType: string;
  sector?: string;
  summary: string;
  offerUrl: string;
  source?: string;
  matchScore: number;
  matchReasons: string[];
  matchedSkills: string[];
  missingSkills: string[];
  runDate: string;
  createdAt: string;
}

export type ApplicationDraftStatus = 'pending' | 'approved' | 'rejected';

export interface ApplicationDraftRecord {
  id: string;
  userUid: string;
  offreId: string;
  cvVersionId: string;
  cvVersionTitle: string;
  originalCvId?: string;
  offerTitle: string;
  companyName: string;
  offerLocation: string;
  contractType: string;
  offerUrl: string;
  offerSummary: string;
  score: number;
  matchReasons: string[];
  status: ApplicationDraftStatus;
  adaptedCv: StructuredCvData;
  adaptedCvText: string;
  coverLetterSubject: string;
  coverLetter: string;
  atsKeywordsAdded: string[];
  aiTransparencyLabel: string;
  aiEngine?: string;
  runDate: string;
  generatedAt: string;
  validatedAt?: string;
  rejectedAt?: string;
  gmailDraftCreatedAt?: string;
  gmailDraftEmail?: string;
  updatedAt: string;
}

export interface AutoDraftsPayload {
  preferences: AutoApplyPreferences;
  jobMatches: JobMatchRecord[];
  drafts: ApplicationDraftRecord[];
  lastRunDate?: string;
  counts: {
    pending: number;
    approved: number;
    rejected: number;
    total: number;
  };
}

export interface ScholarshipItem {
  id: string;
  title: string;
  provider: string;
  country: string;
  scope: 'national' | 'international';
  studyLevels: string[];
  fields: string[];
  fundingSummary: string;
  eligibilityConditions: string[];
  requiredDocuments: string[];
  deadlineLabel: string;
  applicationStepsSummary: string[];
  officialUrl: string;
  updatedAt: string;
  isLiveGrounded?: boolean;
  matchScore?: number;
  matchReason?: string;
  languageRequirements?: string;
  ageLimit?: string;
}

export interface ScholarshipSimulationPack {
  scholarshipId: string;
  scholarshipTitle: string;
  provider: string;
  officialUrl: string;
  eligibilityQuestions: Array<{
    id: string;
    question: string;
    criterionHint: string;
    expectedPositiveAnswer: string;
  }>;
  dossierChecklist: Array<{
    id: string;
    label: string;
    required: boolean;
    preparationTip: string;
  }>;
  simulatedFormFields: Array<{
    id: string;
    label: string;
    promptGuide: string;
    placeholder: string;
    recommendedMinWords: number;
  }>;
  portalWalkthroughSteps: string[];
}

export interface ScholarshipSimulationEvaluation {
  readinessScore: number;
  eligibilityVerdict: 'admissible' | 'a_renforcer' | 'incomplet';
  verdictSummary: string;
  strengths: string[];
  missingOrWeakPoints: string[];
  documentAlerts: string[];
  rewrittenMotivationDraft: string;
  nextRealSteps: string[];
}

export interface ScholarshipSimulationHistoryItem {
  id: string;
  userUid: string;
  scholarshipId: string;
  scholarshipTitle: string;
  provider: string;
  officialUrl?: string;
  evaluation: ScholarshipSimulationEvaluation;
  createdAt: string;
}

export type FreelancePostKind = 'talent_offer' | 'client_mission' | 'recruiter_gig';

export interface FreelancePostRecord {
  id: string;
  ownerUid: string;
  authorName: string;
  authorEmail: string;
  authorPhone?: string;
  kind: FreelancePostKind;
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

export interface FreelanceProposalRecord {
  id: string;
  postId: string;
  postTitle: string;
  postKind: FreelancePostKind;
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

export interface OnlineFreelanceJobItem {
  id: string;
  title: string;
  clientOrPlatform: string;
  budgetLabel: string;
  durationLabel: string;
  skills: string[];
  remote: boolean;
  summary: string;
  applyUrl: string;
  source: string;
}

// ---------------------------------------------------------------------------
// Module M1 — Dual-Account, Company Organizations, RBAC & ATS Foundations
// (Strictly additive types; zero impact on legacy candidate models)
// ---------------------------------------------------------------------------

export type AccountCategory = 'candidate' | 'business';

export type OrgMemberRole =
  | 'owner'
  | 'admin'
  | 'hr_manager'
  | 'recruiter'
  | 'collaborator';

export type OrgPermission =
  | 'org:read'
  | 'org:update'
  | 'org:delete'
  | 'org:verify_submit'
  | 'org:billing_read'
  | 'org:billing_manage'
  | 'org:audit_read'
  | 'members:read'
  | 'members:invite'
  | 'members:manage_roles'
  | 'members:remove'
  | 'jobs:read'
  | 'jobs:create'
  | 'jobs:update'
  | 'jobs:manage_status'
  | 'jobs:duplicate'
  | 'applications:read_basic'
  | 'applications:read_full'
  | 'applications:manage_stage'
  | 'applications:notes_read'
  | 'applications:notes_write'
  | 'applications:interviews_manage'
  | 'ats:analytics_read'
  | 'ats:export'
  | 'integrations:manage';

export type OrgVerificationStatus =
  | 'pending'
  | 'under_review'
  | 'verified'
  | 'rejected'
  | 'suspended';

export type OrgAtsFeature =
  | 'job:create'
  | 'job:edit'
  | 'job:suspend'
  | 'job:close'
  | 'job:duplicate'
  | 'application:receive'
  | 'application:list_basic'
  | 'application:view_basic'
  | 'ats:cv_parsing'
  | 'ats:explainable_matching'
  | 'ats:ranking'
  | 'ats:custom_pipeline'
  | 'ats:team_collaboration'
  | 'ats:internal_notes'
  | 'ats:interviews'
  | 'ats:analytics'
  | 'ats:exports'
  | 'integrations:api'
  | 'integrations:webhooks';

export type OrgSubscriptionStatus =
  | 'none'
  | 'active'
  | 'past_due'
  | 'grace'
  | 'expired'
  | 'canceled';

export interface OrganizationRecord {
  id: string;
  slug: string;
  ownerUid: string;
  legalName: string;
  tradeName?: string;
  sector: string;
  description?: string;
  address?: string;
  country: string;
  website?: string;
  businessEmail: string;
  businessPhone?: string;
  logoUrl?: string;
  representativeName: string;
  representativeTitle?: string;
  verificationStatus: OrgVerificationStatus;
  verificationNote?: string;
  status: 'active' | 'suspended' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface OrgMemberRecord {
  id: string;
  orgId: string;
  uid?: string;
  email?: string;
  role: OrgMemberRole;
  permissions?: Partial<Record<OrgPermission, boolean>>;
  status: 'invited' | 'active' | 'suspended' | 'removed';
  invitedByUid?: string;
  inviteTokenHash?: string;
  joinedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type JobPostingStatus = 'draft' | 'published' | 'suspended' | 'closed';

export interface JobPostingRecord {
  id: string;
  orgId: string;
  createdByUid: string;
  title: string;
  opportunityType: 'job' | 'internship' | 'scholarship' | 'training' | 'program' | 'contest';
  sector: string;
  description: string;
  location: string;
  country: string;
  remoteMode: 'onsite' | 'hybrid' | 'remote';
  contractType?: string;
  experienceLevel?: string;
  requiredSkills: string[];
  preferredSkills: string[];
  languages: string[];
  deadlineAt?: string;
  status: JobPostingStatus;
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type AtsPipelineStage =
  | 'new'
  | 'screening'
  | 'shortlisted'
  | 'interview'
  | 'offer'
  | 'hired'
  | 'rejected';

export interface AtsScoreCriterion {
  criterion: string;
  score: number;
  weight: number;
  explanation: string;
}

export interface AtsScoreBreakdown {
  overallScore: number;
  criteria: AtsScoreCriterion[];
  matchedSkills: string[];
  missingSkills: string[];
  generatedAt: string;
  humanDecisionRequired: true;
}

export interface AtsApplicationRecord {
  id: string;
  orgId: string;
  jobId: string;
  candidateUid?: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone?: string;
  coverLetterText?: string;
  parsedCvSummary?: string;
  stage: AtsPipelineStage;
  scoreBreakdown?: AtsScoreBreakdown;
  source: 'native_evolys' | 'relay_import' | 'manual_entry';
  assignedRecruiterUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AtsInternalNoteRecord {
  id: string;
  orgId: string;
  applicationId: string;
  authorUid: string;
  body: string;
  createdAt: string;
}

export interface AtsInterviewRecord {
  id: string;
  orgId: string;
  applicationId: string;
  jobId: string;
  scheduledAt: string;
  durationMinutes: number;
  mode: 'video' | 'onsite' | 'phone';
  locationOrLink?: string;
  interviewerUids: string[];
  status: 'scheduled' | 'completed' | 'canceled';
  feedbackSummary?: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrgSubscriptionRecord {
  id: string;
  orgId: string;
  provider: 'paystack';
  planCode?: string;
  planLabel?: string;
  status: OrgSubscriptionStatus;
  enabledFeatures?: OrgAtsFeature[];
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  gracePeriodEnd?: string;
  paystackCustomerCode?: string;
  paystackSubscriptionCode?: string;
  paystackReference?: string;
  updatedAt: string;
}

export interface OrgAuditLogRecord {
  id: string;
  orgId: string;
  actorUid: string;
  action: string;
  resourceType:
    | 'organization'
    | 'member'
    | 'job'
    | 'application'
    | 'note'
    | 'interview'
    | 'subscription'
    | 'integration';
  resourceId?: string;
  meta?: Record<string, unknown>;
  createdAt: string;
}



