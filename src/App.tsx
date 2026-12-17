import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AcademyState,
  ApplicationStatus,
  AppLanguage,
  AppThemeMode,
  BusinessClientRecord,
  CandidateApplication,
  CvAnalysisResult,
  RecreatedCvResult,
  RelayApplicationRecord,
  SavedCvHistoryItem,
  SmartNotification,
  SubscriptionPlan,
  UserAccountProfile,
} from './types';
import {
  analyzeCvRequest,
  bridgeSupabaseSessionRequest,
  clearNotificationsRequest,
  cloudRestoreSessionRequest,
  confirmCheckoutSessionRequest,
  createCvFromScratchRequest,
  createCvFromVoiceRequest,
  deleteNotificationRequest,
  exchangeOAuthTicketRequest,
  fetchEventsTicketRequest,
  fetchNotificationsRequest,
  fetchPublicStatsRequest,
  fetchSharedAtsRequest,
  fetchWorkspaceDataRequest,
  generateAiTipNotificationRequest,
  getMeRequest,
  isUserSubscriptionExpired,
  LinkedInProfilePayload,
  logoutAccountRequest,
  markNotificationsReadRequest,
  readAccountVaultToken,
  readAllAccountVaultTokens,
  redeemLinkedInTokenRequest,
  resolveApiUrl,
  saveAccountVaultTokens,
  setActiveApiBearerToken,
  autoTickDraftsScheduleRequest,
  fetchAutoDraftsRequest,
  SharedAtsReport,
  syncWorkspaceDataRequest,
  updateProfileRequest,
  vaultRestoreSessionRequest,
} from './utils/api';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import {
  getActiveSupabaseSession,
  isSupabaseConfigured,
  signOutSupabase,
  subscribeSupabaseAuth,
} from './lib/supabaseAuth';
import {
  auth,
  consumeFirebaseRedirectResult,
  ensureFirestoreUserProfile,
  firebaseSignOut,
  getAcademyStateFromFirestore,
  isFirebaseCloudEnabled,
  isFirestoreWriteQuotaExhausted,
  listApplicationsFromFirestore,
  listCvsFromFirestore,
  saveApplicationToFirestore,
  saveCvToFirestore,
  subscribeUserRelaysLive,
  updateFirestoreUserPlan,
  updateFirestoreUserProfileDetails,
} from './firebase';
import { buildCvTextForTools, formatStructuredCvAsText } from './utils/cvFormat';
import {
  readCachedNotificationsOffline,
  registerBackgroundNotificationSync,
  requestBrowserNotificationPermission,
  showBrowserPushNotification,
  subscribeDeviceToWebPush,
  syncOfflineNotificationReminders,
  syncSwNotificationState,
  triggerOfflineReminderCheck,
  writeCachedNotificationsOffline,
} from './utils/notifications';
import { ImportLanding } from './components/ImportLanding';
import { AnalysisDashboard, WorkspaceToolTarget } from './components/AnalysisDashboard';
import { CvRecreatorStudio } from './components/CvRecreatorStudio';
import { OfferAndToolsStudio, OfferToolTab } from './components/OfferAndToolsStudio';
import { ApplicationsTracker } from './components/ApplicationsTracker';
import { SettingsView } from './components/SettingsView';
import { AuthBillingModal } from './components/AuthBillingModal';
import { OnboardingGuideModal } from './components/OnboardingGuideModal';
import { SharedAtsView } from './components/SharedAtsView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { NotificationsCenter } from './components/NotificationsCenter';
import { ProfileEditorModal } from './components/ProfileEditorModal';
import { AdminDashboard } from './components/AdminDashboard';
import { BusinessWorkspaceView } from './components/BusinessWorkspaceView';
import { RecruiterFeedbackView } from './components/RecruiterFeedbackView';
import { SkillAcademyView } from './components/SkillAcademyView';
import { PromoTasksHub } from './components/PromoTasksHub';
import { BoutiqueView } from './components/BoutiqueView';
import { AutoDraftsView } from './components/AutoDraftsView';
import { ScholarshipsView } from './components/ScholarshipsView';
import { FreelanceHubView } from './components/FreelanceHubView';
import { EvolysEmblem } from './components/EvolysEmblem';
import { LogoSplashScreen } from './components/LogoSplashScreen';
import { Ani1NavGlyph, EvolysSquircleIcon } from './components/EvolysSquircleIcon';
import {
  SeasonalAmbientOverlay,
  SeasonalBrandDoodle,
  SeasonalDoodleBanner,
} from './components/SeasonalDoodleLayer';
import {
  getActiveSeasonalEvent,
  readSeasonalMode,
  readSeasonalPreviewId,
  SeasonalEventId,
  SeasonalMode,
  syncDynamicSeasonalFavicon,
  writeSeasonalMode,
  writeSeasonalPreviewId,
} from './utils/seasonalEvents';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Loader2,
  Lock,
  Moon,
  ShieldCheck,
  ShoppingBag,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

type MainView =
  | 'import'
  | 'analysis'
  | 'recreate'
  | 'tools'
  | 'applications'
  | 'drafts'
  | 'academy'
  | 'scholarships'
  | 'freelance'
  | 'missions'
  | 'boutique'
  | 'business'
  | 'settings'
  | 'admin';

const STORAGE_HISTORY_PREFIX = 'evolys_cv_history_v2_';
const STORAGE_APPS_PREFIX = 'evolys_cv_applications_v2_';
const STORAGE_ROLE_PREFIX = 'evolys_cv_target_role_v2_';
const STORAGE_LOCALITY_PREFIX = 'evolys_cv_locality_v2_';
const STORAGE_SEEN_NOTIF_PREFIX = 'evolys_seen_notif_ids_v2_';
const STORAGE_LANG_KEY = 'evolys_cv_language_v1';
const STORAGE_THEME_KEY = 'evolys_theme_mode_v1';
const STORAGE_SESSION_TOKEN_KEY = 'evolys_session_token_v1';
const STORAGE_ACTIVE_USER_KEY = 'evolys_active_user_v1';
const STORAGE_EXPLICIT_LOGOUT_KEY = 'evolys_explicit_logout_v1';
const STORAGE_PUBLIC_STATS_KEY = 'evolys_public_stats_cache_v1';
const STORAGE_NOTIF_PROMPT_DISMISSED_KEY = 'evolys_notif_prompt_dismissed_v1';

function isEmbeddedPreviewFrame(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

function readStoredSessionToken(): string | null {
  try {
    if (localStorage.getItem(STORAGE_EXPLICIT_LOGOUT_KEY) === '1') return null;
    if (Capacitor.isNativePlatform() || isEmbeddedPreviewFrame()) {
      return (
        localStorage.getItem(STORAGE_SESSION_TOKEN_KEY) ||
        sessionStorage.getItem(STORAGE_SESSION_TOKEN_KEY) ||
        null
      );
    }
    return (
      sessionStorage.getItem(STORAGE_SESSION_TOKEN_KEY) ||
      localStorage.getItem(STORAGE_SESSION_TOKEN_KEY) ||
      null
    );
  } catch {
    return null;
  }
}

function persistStoredSessionToken(token: string | null): void {
  try {
    if (!token) {
      sessionStorage.removeItem(STORAGE_SESSION_TOKEN_KEY);
      localStorage.removeItem(STORAGE_SESSION_TOKEN_KEY);
      return;
    }
    sessionStorage.setItem(STORAGE_SESSION_TOKEN_KEY, token);
    if (Capacitor.isNativePlatform() || isEmbeddedPreviewFrame()) {
      localStorage.setItem(STORAGE_SESSION_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(STORAGE_SESSION_TOKEN_KEY);
    }
  } catch {
    // Ignore storage error
  }
}

function readInitialCachedUser(): UserAccountProfile | null {
  try {
    if (localStorage.getItem(STORAGE_EXPLICIT_LOGOUT_KEY) === '1') {
      return null;
    }
    const raw = localStorage.getItem(STORAGE_ACTIVE_USER_KEY);
    if (Capacitor.isNativePlatform()) {
      const token = readStoredSessionToken();
      if (raw && token) {
        const parsed = JSON.parse(raw) as UserAccountProfile;
        return parsed?.uid ? parsed : null;
      }
      return null;
    }
    if (raw) {
      const parsed = JSON.parse(raw) as UserAccountProfile;
      return parsed?.uid ? parsed : null;
    }
    return null;
  } catch {
    return null;
  }
}

function readScopedHistory(uid?: string | null): SavedCvHistoryItem[] {
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(`${STORAGE_HISTORY_PREFIX}${uid}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeScopedHistory(uid: string | null | undefined, items: SavedCvHistoryItem[]): void {
  if (!uid) return;
  try {
    localStorage.setItem(`${STORAGE_HISTORY_PREFIX}${uid}`, JSON.stringify(items.slice(0, 12)));
  } catch {
    // Ignore storage quota errors
  }
}

function readScopedApps(uid?: string | null): CandidateApplication[] {
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(`${STORAGE_APPS_PREFIX}${uid}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeScopedApps(uid: string | null | undefined, items: CandidateApplication[]): void {
  if (!uid) return;
  try {
    localStorage.setItem(`${STORAGE_APPS_PREFIX}${uid}`, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function readScopedRole(uid?: string | null): string {
  if (!uid) return '';
  try {
    return localStorage.getItem(`${STORAGE_ROLE_PREFIX}${uid}`) || '';
  } catch {
    return '';
  }
}

function writeScopedRole(uid: string | null | undefined, role: string): void {
  if (!uid) return;
  try {
    localStorage.setItem(`${STORAGE_ROLE_PREFIX}${uid}`, role);
  } catch {
    // Ignore storage quota errors
  }
}

function readScopedLocality(uid?: string | null): string {
  if (!uid) return "Côte d'Ivoire";
  try {
    return localStorage.getItem(`${STORAGE_LOCALITY_PREFIX}${uid}`) || "Côte d'Ivoire";
  } catch {
    return "Côte d'Ivoire";
  }
}

function writeScopedLocality(uid: string | null | undefined, locality: string): void {
  if (!uid) return;
  try {
    localStorage.setItem(`${STORAGE_LOCALITY_PREFIX}${uid}`, locality);
  } catch {
    // Ignore storage quota errors
  }
}

function readScopedSeenNotifIds(uid?: string | null): Set<string> {
  if (!uid) return new Set<string>();
  try {
    const raw = localStorage.getItem(`${STORAGE_SEEN_NOTIF_PREFIX}${uid}`);
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(arr) ? arr.slice(0, 200) : []);
  } catch {
    return new Set<string>();
  }
}

function writeScopedSeenNotifIds(uid: string | null | undefined, ids: Set<string>): void {
  if (!uid) return;
  try {
    localStorage.setItem(
      `${STORAGE_SEEN_NOTIF_PREFIX}${uid}`,
      JSON.stringify(Array.from(ids).slice(-200))
    );
  } catch {
    // Ignore storage quota errors
  }
}

function readScopedAcademyState(uid?: string | null): AcademyState | undefined {
  if (!uid) return undefined;
  try {
    const rawUser = localStorage.getItem(`evolys_academy_user_v2_${uid.trim()}`);
    const rawGuest = !rawUser ? localStorage.getItem('evolys_academy_guest_v1') : null;
    const raw = rawUser || rawGuest;
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as AcademyState;
    if (parsed && Array.isArray(parsed.courses) && (parsed.courses.length > 0 || (parsed.xpTotal || 0) > 0)) {
      return parsed;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function mergeWorkspaceAcademyStates(
  primary?: AcademyState | null,
  secondary?: AcademyState | null
): AcademyState | undefined {
  if (!primary && !secondary) return undefined;
  const a: AcademyState = primary || { xpTotal: 0, streakDays: 0, courses: [] };
  const b: AcademyState = secondary || { xpTotal: 0, streakDays: 0, courses: [] };
  const byId = new Map<string, AcademyState['courses'][number]>();
  for (const c of [...(b.courses || []), ...(a.courses || [])]) {
    if (!c?.id) continue;
    const prev = byId.get(c.id);
    if (!prev) {
      byId.set(c.id, c);
      continue;
    }
    const prevDone = prev.days.filter((d) => d.completed).length;
    const nextDone = c.days.filter((d) => d.completed).length;
    if (nextDone >= prevDone) {
      byId.set(c.id, c);
    }
  }
  const courses = Array.from(byId.values())
    .sort((x, y) => String(y.updatedAt || '').localeCompare(String(x.updatedAt || '')))
    .slice(0, 15);
  return {
    xpTotal: Math.max(a.xpTotal || 0, b.xpTotal || 0),
    streakDays: Math.max(a.streakDays || 0, b.streakDays || 0),
    lastCompletedDate:
      [a.lastCompletedDate, b.lastCompletedDate].filter(Boolean).sort().slice(-1)[0] || undefined,
    courses,
  };
}

function isMatchingFirebaseUser(
  fbUser: { uid?: string | null; email?: string | null } | null | undefined,
  user: UserAccountProfile | null | undefined
): boolean {
  if (!fbUser || !user) return false;
  if (fbUser.uid && user.uid && fbUser.uid === user.uid) return true;
  const fbEmail = String(fbUser.email || '').trim().toLowerCase();
  const userEmail = String(user.email || '').trim().toLowerCase();
  return Boolean(fbEmail && userEmail && fbEmail === userEmail);
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire ce fichier.'));
    reader.readAsDataURL(file);
  });
}

function mergeCloudCvs(
  primary: SavedCvHistoryItem[],
  secondary: SavedCvHistoryItem[]
): SavedCvHistoryItem[] {
  const byId = new Map<string, SavedCvHistoryItem>();
  for (const item of [...primary, ...secondary]) {
    if (!item || !item.id) continue;
    const prev = byId.get(item.id);
    if (!prev || (item.recreated && !prev.recreated)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => String(b.analyzedAt || '').localeCompare(String(a.analyzedAt || '')))
    .slice(0, 12);
}

function mergeCloudApplications(
  primary: CandidateApplication[],
  secondary: CandidateApplication[]
): CandidateApplication[] {
  const byId = new Map<string, CandidateApplication>();
  for (const item of [...primary, ...secondary]) {
    if (!item || !item.id) continue;
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    String(b.appliedDate || '').localeCompare(String(a.appliedDate || ''))
  );
}

function computeCvSyncSig(cvItem: SavedCvHistoryItem): string {
  return `${cvItem.analyzedAt}|${cvItem.formatScore}|${cvItem.contentScore}|${Boolean(cvItem.recreated)}|${cvItem.targetRole}|${cvItem.analysis?.summaryBanner?.length || 0}|${cvItem.recreated?.cv?.summary?.length || 0}`;
}

function computeAppSyncSig(appItem: CandidateApplication): string {
  return `${appItem.status}|${appItem.notes || ''}|${appItem.recipientEmail || ''}|${appItem.gmailMessageId || ''}|${appItem.coverLetterSnapshot?.length || 0}`;
}

export default function App() {
  const initialCachedUser = useMemo(() => readInitialCachedUser(), []);
  const hydratedUidRef = useRef<string | null>(initialCachedUser?.uid || null);
  const ensuredFirestoreUidRef = useRef<string | null>(null);
  const syncedFirestoreCvSigsRef = useRef<Map<string, string>>(
    new Map(
      readScopedHistory(initialCachedUser?.uid).map((c) => [c.id, computeCvSyncSig(c)])
    )
  );
  const syncedFirestoreAppSigsRef = useRef<Map<string, string>>(
    new Map(
      readScopedApps(initialCachedUser?.uid).map((a) => [a.id, computeAppSyncSig(a)])
    )
  );

  const seedHydratedFirestoreSignatures = (
    cvs: SavedCvHistoryItem[],
    apps: CandidateApplication[]
  ) => {
    for (const c of cvs) {
      syncedFirestoreCvSigsRef.current.set(c.id, computeCvSyncSig(c));
    }
    for (const a of apps) {
      syncedFirestoreAppSigsRef.current.set(a.id, computeAppSyncSig(a));
    }
  };

  const [language, setLanguage] = useState<AppLanguage>(() => {
    const saved = localStorage.getItem(STORAGE_LANG_KEY);
    return saved === 'en' ? 'en' : 'fr';
  });
  const [themeMode, setThemeMode] = useState<AppThemeMode>(() => {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    return 'light';
  });
  const [seasonalMode, setSeasonalMode] = useState<SeasonalMode>(() => readSeasonalMode());
  const [seasonalPreviewId, setSeasonalPreviewId] = useState<SeasonalEventId | null>(() =>
    readSeasonalPreviewId()
  );
  const [seasonalBurstTick, setSeasonalBurstTick] = useState(0);
  const [seasonalBannerForceTick, setSeasonalBannerForceTick] = useState(0);
  const [seasonalClockTick, setSeasonalClockTick] = useState(0);
  const [targetRole, setTargetRole] = useState<string>(
    () => initialCachedUser?.targetRole || readScopedRole(initialCachedUser?.uid)
  );
  const [userLocality, setUserLocality] = useState<string>(
    () => initialCachedUser?.locality || readScopedLocality(initialCachedUser?.uid)
  );

  const [history, setHistory] = useState<SavedCvHistoryItem[]>(
    () => readScopedHistory(initialCachedUser?.uid)
  );

  const [applications, setApplications] = useState<CandidateApplication[]>(
    () => readScopedApps(initialCachedUser?.uid)
  );

  const [activeView, setActiveView] = useState<MainView>('import');
  const [viewHistory, setViewHistory] = useState<MainView[]>([]);
  const [navAnimTick, setNavAnimTick] = useState<Record<string, number>>({});
  const [currentAnalysis, setCurrentAnalysis] = useState<CvAnalysisResult | null>(null);
  const [currentRecreated, setCurrentRecreated] = useState<RecreatedCvResult | null>(null);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [recreateTab, setRecreateTab] = useState<'line-feedback' | 'recreate'>('recreate');
  const [offerToolTab, setOfferToolTab] = useState<OfferToolTab>('job-feed');

  const triggerNavIconAnim = (key: string) => {
    setNavAnimTick((prev) => ({ ...prev, [key]: (prev[key] || 0) + 1 }));
  };

  const navigateToView = (nextView: MainView) => {
    setActiveView((prev) => {
      if (prev !== nextView) {
        setViewHistory((hist) => {
          const trimmed = hist[hist.length - 1] === prev ? hist : [...hist, prev];
          return trimmed.slice(-15);
        });
      }
      return nextView;
    });
  };

  const getFallbackParentView = (cur: MainView): MainView => {
    if (cur === 'recreate' || cur === 'tools') {
      return currentAnalysis ? 'analysis' : 'import';
    }
    if (cur === 'analysis') return 'import';
    return currentAnalysis ? 'analysis' : 'import';
  };

  const goBackView = () => {
    setOpenNavDropdown(null);
    setMobileDrawerOpen(false);
    setViewHistory((hist) => {
      const cleaned = hist.filter((v) => v !== activeView);
      const prev = cleaned[cleaned.length - 1];
      if (prev) {
        setActiveView(prev);
        return cleaned.slice(0, -1);
      }
      setActiveView(getFallbackParentView(activeView));
      return [];
    });
  };

  // Account, Trial & Session Auth State (HttpOnly cookie + sessionStorage/iframe persistence)
  const [otpBearerToken, setOtpBearerToken] = useState<string | null>(() => {
    const saved = readStoredSessionToken();
    if (saved) setActiveApiBearerToken(saved);
    return saved;
  });
  const [currentUser, setCurrentUser] = useState<UserAccountProfile | null>(() => initialCachedUser);
  const [authChecking, setAuthChecking] = useState<boolean>(() => {
    try {
      if (localStorage.getItem(STORAGE_EXPLICIT_LOGOUT_KEY) === '1') return false;
      const hasCachedUser = Boolean(localStorage.getItem(STORAGE_ACTIVE_USER_KEY));
      const hasToken = Boolean(readStoredSessionToken());
      const hasOAuthTicket =
        typeof window !== 'undefined' &&
        Boolean(new URLSearchParams(window.location.search).get('evolys_oauth_ticket'));
      return (hasToken || hasOAuthTicket) && !hasCachedUser;
    } catch {
      return false;
    }
  });
  const [gmailAccessToken, setGmailAccessToken] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<'account' | 'billing'>('account');
  const [authBillingPlanChoice, setAuthBillingPlanChoice] = useState<'standard' | 'business'>('standard');
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [linkedInRedirectProfile, setLinkedInRedirectProfile] =
    useState<LinkedInProfilePayload | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [analyzeNeedsBusiness, setAnalyzeNeedsBusiness] = useState(false);
  const [accountStatusNotice, setAccountStatusNotice] = useState<string | null>(null);
  const [paymentReturnNotice, setPaymentReturnNotice] = useState<string | null>(null);
  const [logoLoadError, setLogoLoadError] = useState(false);
  const [showSplash, setShowSplash] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('evolys_splash_shown') !== '1';
    } catch {
      return true;
    }
  });

  const [recruiterFeedbackToken, setRecruiterFeedbackToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('recruiter_feedback');
  });

  const [notifications, setNotifications] = useState<SmartNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pendingDraftsCount, setPendingDraftsCount] = useState(0);
  const seenNotifIdsRef = useRef<Set<string>>(
    readScopedSeenNotifIds(initialCachedUser?.uid)
  );
  const persistSeenNotifIds = () => {
    const uid = hydratedUidRef.current || currentUser?.uid;
    writeScopedSeenNotifIds(uid, seenNotifIdsRef.current);
  };
  const [publicStats, setPublicStats] = useState<{
    registeredUsersCount: number;
    activeApplicationsCount: number;
  }>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PUBLIC_STATS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          registeredUsersCount?: number;
          activeApplicationsCount?: number;
        };
        if (typeof parsed.registeredUsersCount === 'number') {
          return {
            registeredUsersCount: Math.max(0, parsed.registeredUsersCount),
            activeApplicationsCount: Math.max(0, parsed.activeApplicationsCount || 0),
          };
        }
      }
    } catch {
      // Ignore parse error
    }
    return { registeredUsersCount: 0, activeApplicationsCount: 0 };
  });
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const [notifPromptDismissed, setNotifPromptDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_NOTIF_PROMPT_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [twoFactorPromptDismissed, setTwoFactorPromptDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('evolys_2fa_prompt_dismissed_v1') === '1';
    } catch {
      return false;
    }
  });
  const deletedNotifIdsRef = useRef<Set<string>>(new Set());
  const deletedAppIdsRef = useRef<Set<string>>(new Set());
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [adminRefreshTick, setAdminRefreshTick] = useState(0);
  const [freelanceRefreshTick, setFreelanceRefreshTick] = useState(0);
  const [lastVoiceTranscript, setLastVoiceTranscript] = useState<string | null>(null);
  const [cvMismatchNotice, setCvMismatchNotice] = useState<string | null>(null);
  const [openNavDropdown, setOpenNavDropdown] = useState<'cv' | 'more' | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [pendingBoutiqueSessionId, setPendingBoutiqueSessionId] = useState<string | null>(null);
  const [pendingBoutiqueTxId, setPendingBoutiqueTxId] = useState<string | null>(null);
  const [nativeDeepLinkTick, setNativeDeepLinkTick] = useState(0);
  const navRef = useRef<HTMLElement | null>(null);
  const nativeUiStateRef = useRef({
    mobileDrawerOpen: false,
    authModalOpen: false,
    profileModalOpen: false,
    onboardingOpen: false,
    openNavDropdown: null as 'cv' | 'more' | null,
    activeView: 'import' as MainView,
    hasAnalysis: false,
  });

  nativeUiStateRef.current = {
    mobileDrawerOpen,
    authModalOpen,
    profileModalOpen,
    onboardingOpen,
    openNavDropdown,
    activeView,
    hasAnalysis: Boolean(currentAnalysis),
  };

  const [sharedReport, setSharedReport] = useState<{
    report: SharedAtsReport;
    expiresAt: string;
  } | null>(null);
  const [sharedLoading, setSharedLoading] = useState(false);
  const [sharedError, setSharedError] = useState<string | null>(null);

  const [trialNowTick, setTrialNowTick] = useState(0);
  const subscriptionExpired = isUserSubscriptionExpired(currentUser) && trialNowTick >= 0;

  const isEn = language === 'en';

  useEffect(() => {
    localStorage.setItem(STORAGE_LANG_KEY, language);
  }, [language]);

  const activeSeasonalEvent = React.useMemo(
    () => getActiveSeasonalEvent(seasonalMode, seasonalPreviewId),
    [seasonalMode, seasonalPreviewId, seasonalClockTick]
  );

  useEffect(() => {
    writeSeasonalMode(seasonalMode);
  }, [seasonalMode]);

  useEffect(() => {
    writeSeasonalPreviewId(seasonalPreviewId);
  }, [seasonalPreviewId]);

  useEffect(() => {
    syncDynamicSeasonalFavicon(activeSeasonalEvent);
  }, [activeSeasonalEvent]);

  useEffect(() => {
    const refreshCalendar = () => setSeasonalClockTick((t) => t + 1);
    const interval = window.setInterval(refreshCalendar, 3_600_000);
    window.addEventListener('focus', refreshCalendar);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshCalendar);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_THEME_KEY, themeMode);
    document.documentElement.setAttribute('data-theme', themeMode);
    document.documentElement.style.colorScheme = themeMode === 'light' ? 'light' : 'dark';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', themeMode === 'dark' ? '#07090d' : '#f2f2f7');
    }
  }, [themeMode]);

  useEffect(() => {
    if (!currentUser?.uid || hydratedUidRef.current !== currentUser.uid) return;
    writeScopedRole(currentUser.uid, targetRole);
  }, [targetRole, currentUser?.uid]);

  useEffect(() => {
    if (!currentUser?.uid || hydratedUidRef.current !== currentUser.uid) return;
    writeScopedLocality(currentUser.uid, userLocality);
  }, [userLocality, currentUser?.uid]);

  useEffect(() => {
    if (!currentUser?.uid || hydratedUidRef.current !== currentUser.uid) return;
    writeScopedHistory(currentUser.uid, history);
  }, [history, currentUser?.uid]);

  useEffect(() => {
    if (!currentUser?.uid || hydratedUidRef.current !== currentUser.uid) return;
    writeScopedApps(currentUser.uid, applications);
  }, [applications, currentUser?.uid]);

  useEffect(() => {
    setActiveApiBearerToken(otpBearerToken);
  }, [otpBearerToken]);

  useEffect(() => {
    const onSubRequired = () => {
      setCurrentUser((prev) => {
        if (!prev || prev.isAdmin) return prev;
        const updated = { ...prev, subscriptionStatus: 'expired' as const };
        try {
          localStorage.setItem(STORAGE_ACTIVE_USER_KEY, JSON.stringify(updated));
        } catch {
          // Ignore storage error
        }
        return updated;
      });
    };
    window.addEventListener('evolys:subscription-required', onSubRequired);
    return () => window.removeEventListener('evolys:subscription-required', onSubRequired);
  }, []);

  useEffect(() => {
    if (!currentUser || currentUser.isAdmin) return;
    if (currentUser.subscriptionStatus === 'expired' || currentUser.subscriptionStatus === 'canceled') {
      return;
    }
    const endMs = Date.parse(String(currentUser.trialEndsAt || ''));
    if (!Number.isFinite(endMs) || endMs <= 0) return;

    const remaining = endMs - Date.now();
    if (remaining <= 0) {
      setTrialNowTick((t) => t + 1);
      return;
    }

    const intervalId = window.setInterval(() => {
      if (Date.now() >= endMs) {
        setTrialNowTick((t) => t + 1);
      }
    }, 30000);
    const timeoutId =
      remaining < 2147483647
        ? window.setTimeout(() => setTrialNowTick((t) => t + 1), remaining + 250)
        : null;

    return () => {
      window.clearInterval(intervalId);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    };
  }, [currentUser?.uid, currentUser?.trialEndsAt, currentUser?.subscriptionStatus, currentUser?.isAdmin]);

  useEffect(() => {
    const handleOutsideClick = (event: PointerEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenNavDropdown(null);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenNavDropdown(null);
        setMobileDrawerOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const backListenerPromise = CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      const state = nativeUiStateRef.current;
      if (state.mobileDrawerOpen) {
        setMobileDrawerOpen(false);
        return;
      }
      if (state.openNavDropdown) {
        setOpenNavDropdown(null);
        return;
      }
      if (state.authModalOpen) {
        setAuthModalOpen(false);
        return;
      }
      if (state.profileModalOpen) {
        setProfileModalOpen(false);
        return;
      }
      if (state.onboardingOpen) {
        setOnboardingOpen(false);
        return;
      }
      if (state.activeView !== 'import') {
        goBackView();
        return;
      }
      if (canGoBack) {
        window.history.back();
        return;
      }
      void CapacitorApp.exitApp();
    });

    const urlListenerPromise = CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      try {
        const parsed = new URL(url);
        if (parsed.search) {
          window.history.replaceState({}, document.title, `${window.location.pathname}${parsed.search}`);
          setNativeDeepLinkTick((t) => t + 1);
        }
      } catch {
        // Ignore malformed deep-link URLs
      }
    });

    return () => {
      void backListenerPromise.then((handle) => handle.remove());
      void urlListenerPromise.then((handle) => handle.remove());
    };
  }, []);

  const refreshLivePublicStats = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void fetchPublicStatsRequest()
      .then((stats) => {
        if (typeof stats?.registeredUsersCount === 'number') {
          const next = {
            registeredUsersCount: Math.max(0, stats.registeredUsersCount),
            activeApplicationsCount: Math.max(0, stats.activeApplicationsCount || 0),
          };
          setPublicStats(next);
          try {
            localStorage.setItem(STORAGE_PUBLIC_STATS_KEY, JSON.stringify(next));
          } catch {
            // Ignore storage errors
          }
        }
      })
      .catch(() => {});
  };

  // Restore persistent HttpOnly cookie / token session, LinkedIn/Social OAuth redirect & shared ATS reports
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    // Load shared public ATS report if ?share= is present in URL
    const shareToken = params.get('share');
    if (shareToken) {
      setSharedLoading(true);
      fetchSharedAtsRequest(shareToken)
        .then((res) => {
          setSharedReport({ report: res.share, expiresAt: res.expiresAt });
        })
        .catch((err) => {
          setSharedError(
            err instanceof Error ? err.message : 'Lien de partage ATS invalide ou expiré.'
          );
        })
        .finally(() => {
          setSharedLoading(false);
        });
    }

    // Redeem LinkedIn mobile/PWA redirect profile token if returning from LinkedIn OAuth
    const liProfileToken = params.get('linkedin_profile_token');
    const liOAuthError = params.get('linkedin_oauth_error');
    if (liProfileToken) {
      redeemLinkedInTokenRequest(liProfileToken)
        .then((res) => {
          if (res?.profile) {
            setLinkedInRedirectProfile(res.profile);
          }
        })
        .catch((err) => {
          setAnalyzeError(
            err instanceof Error ? err.message : 'Impossible de récupérer le profil LinkedIn.'
          );
        })
        .finally(() => {
          params.delete('linkedin_profile_token');
          const nextSearch = params.toString();
          window.history.replaceState(
            {},
            document.title,
            nextSearch ? `${window.location.pathname}?${nextSearch}` : window.location.pathname
          );
        });
    } else if (liOAuthError) {
      setAnalyzeError(liOAuthError);
      params.delete('linkedin_oauth_error');
      const nextSearch = params.toString();
      window.history.replaceState(
        {},
        document.title,
        nextSearch ? `${window.location.pathname}?${nextSearch}` : window.location.pathname
      );
    }

    const activateAccountWorkspace = async (
      user: UserAccountProfile,
      effectiveToken: string | null | undefined,
      preloadedCloud?: { cvs?: SavedCvHistoryItem[]; apps?: CandidateApplication[] }
    ) => {
      const previousUid = hydratedUidRef.current;
      const switchedAccount = previousUid !== user.uid;

      try {
        localStorage.removeItem(STORAGE_EXPLICIT_LOGOUT_KEY);
        if (effectiveToken && Capacitor.isNativePlatform()) {
          localStorage.setItem(STORAGE_SESSION_TOKEN_KEY, effectiveToken);
        } else {
          localStorage.removeItem(STORAGE_SESSION_TOKEN_KEY);
        }
        localStorage.setItem(STORAGE_ACTIVE_USER_KEY, JSON.stringify(user));
      } catch {
        // Ignore storage errors
      }

      if (effectiveToken) {
        setActiveApiBearerToken(effectiveToken);
        setOtpBearerToken(effectiveToken);
      }

      if (isFirebaseCloudEnabled() && auth.currentUser && !isMatchingFirebaseUser(auth.currentUser, user)) {
        void firebaseSignOut().catch(() => {});
      }

      if (switchedAccount) {
        setCurrentAnalysis(null);
        setCurrentRecreated(null);
        setCurrentSessionId(null);
        setCvMismatchNotice(null);
        setAnalyzeError(null);
        setNotifications([]);
        setUnreadCount(0);
        deletedAppIdsRef.current.clear();
        deletedNotifIdsRef.current.clear();
        setActiveView('import');
      }

      const localCvs = readScopedHistory(user.uid);
      const localApps = readScopedApps(user.uid);
      const localRole = readScopedRole(user.uid);
      const localLocality = readScopedLocality(user.uid);
      seenNotifIdsRef.current = readScopedSeenNotifIds(user.uid);

      hydratedUidRef.current = user.uid;
      seedHydratedFirestoreSignatures(localCvs, localApps);
      setCurrentUser(user);
      setHistory(localCvs);
      setApplications(localApps);
      setTargetRole(user.targetRole || localRole || '');
      setUserLocality(user.locality || localLocality || "Côte d'Ivoire");

      const ws = await fetchWorkspaceDataRequest(effectiveToken).catch(() => null);
      const fbUser = isFirebaseCloudEnabled() ? auth.currentUser : null;
      const [cloudCvs, cloudApps] =
        preloadedCloud
          ? [preloadedCloud.cvs || [], preloadedCloud.apps || []]
          : fbUser && isMatchingFirebaseUser(fbUser, user)
            ? await Promise.all([
                listCvsFromFirestore(fbUser.uid).catch(() => []),
                listApplicationsFromFirestore(fbUser.uid).catch(() => []),
              ])
            : [[], []];

      const mergedCvs = mergeCloudCvs(ws?.cvs || [], mergeCloudCvs(cloudCvs, localCvs));
      const mergedApps = mergeApplicationsMonotonic(
        mergeCloudApplications(ws?.applications || [], cloudApps),
        localApps
      );

      // Verify user hasn't switched/logged out while async fetch was in flight
      if (hydratedUidRef.current !== user.uid) return;

      writeScopedHistory(user.uid, mergedCvs);
      writeScopedApps(user.uid, mergedApps);
      seedHydratedFirestoreSignatures(mergedCvs, mergedApps);
      setHistory(mergedCvs);
      setApplications(mergedApps);

      const matchingVaultToken =
        (user.email ? readAccountVaultToken(user.email) : undefined) ||
        (user.phone ? readAccountVaultToken(user.phone) : undefined) ||
        readAllAccountVaultTokens()[0];
      const localAcademy = readScopedAcademyState(user.uid);
      const mergedAcademy = mergeWorkspaceAcademyStates(localAcademy, ws?.academy);
      if (mergedAcademy && (mergedAcademy.courses.length > 0 || (mergedAcademy.xpTotal || 0) > 0)) {
        try {
          localStorage.setItem(`evolys_academy_user_v2_${user.uid.trim()}`, JSON.stringify(mergedAcademy));
          window.dispatchEvent(new CustomEvent('evolys-academy-updated'));
        } catch {
          // Ignore storage quota errors
        }
      }
      const needsBootCloudBackup =
        mergedCvs.length > (ws?.cvs?.length || 0) ||
        mergedApps.length > (ws?.applications?.length || 0) ||
        Boolean(matchingVaultToken) ||
        Boolean((mergedAcademy?.courses?.length || 0) > (ws?.academy?.courses?.length || 0));

      if (effectiveToken && needsBootCloudBackup) {
        syncWorkspaceDataRequest(effectiveToken, {
          cvs: mergedCvs,
          applications: mergedApps,
          locality: user.locality || localLocality || "Côte d'Ivoire",
          accountVaultToken: matchingVaultToken,
          academy: mergedAcademy,
        }).catch(() => {});
      }
    };

    // Bridge Supabase Auth sessions
    const syncSupabaseSession = async (accessToken: string) => {
      try {
        if (localStorage.getItem(STORAGE_EXPLICIT_LOGOUT_KEY) === '1') return;
        const bridged = await bridgeSupabaseSessionRequest({
          accessToken,
          locality: userLocality,
        });
        await activateAccountWorkspace(bridged.user, bridged.token);
      } catch (err) {
        console.warn('Supabase session bridge warning:', err);
      }
    };

    if (isSupabaseConfigured()) {
      getActiveSupabaseSession().then((sbSession) => {
        if (sbSession?.access_token) {
          void syncSupabaseSession(sbSession.access_token);
        }
      });
    }

    const unsubscribeSupabase = subscribeSupabaseAuth((sbSession) => {
      if (sbSession?.access_token) {
        void syncSupabaseSession(sbSession.access_token);
      }
    });

    const explicitlyLoggedOut = (() => {
      try {
        return localStorage.getItem(STORAGE_EXPLICIT_LOGOUT_KEY) === '1';
      } catch {
        return false;
      }
    })();

    // Restore persistent session (HttpOnly cookie on web; signed token on Capacitor native)
    let savedToken: string | null = null;
    if (!explicitlyLoggedOut && Capacitor.isNativePlatform()) {
      try {
        savedToken = localStorage.getItem(STORAGE_SESSION_TOKEN_KEY);
      } catch {
        savedToken = null;
      }
    } else if (!Capacitor.isNativePlatform()) {
      try {
        localStorage.removeItem(STORAGE_SESSION_TOKEN_KEY);
      } catch {
        // Ignore storage error
      }
    }
    if (savedToken) {
      setActiveApiBearerToken(savedToken);
      setOtpBearerToken(savedToken);
    }

    // Public registered users counter (syncs live and caches in localStorage for offline visibility)
    refreshLivePublicStats();
    const statsIntervalId = window.setInterval(refreshLivePublicStats, 60000);

    // Handle notification click deep navigation (?view=... or SW postMessage)
    const applyTargetView = (viewCandidate?: string | null) => {
      const allowed: MainView[] = [
        'import',
        'analysis',
        'recreate',
        'tools',
        'applications',
        'drafts',
        'academy',
        'scholarships',
        'freelance',
        'missions',
        'boutique',
        'business',
        'settings',
        'admin',
      ];
      if (viewCandidate && allowed.includes(viewCandidate as MainView)) {
        setActiveView(viewCandidate as MainView);
      }
    };
    applyTargetView(params.get('view'));

    const onSwMessage = (ev: MessageEvent) => {
      const data = ev.data as { type?: string; view?: string } | undefined;
      if (data?.type === 'EVOLYS_NAVIGATE' && data.view) {
        applyTargetView(data.view);
      }
    };
    const onCustomNav = (ev: Event) => {
      const detail = (ev as CustomEvent<{ view?: string }>).detail;
      if (detail?.view) applyTargetView(detail.view);
    };
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }
    window.addEventListener('evolys:navigate', onCustomNav);

    let unmounted = false;
    void (async () => {
      try {
        // Direct Google / Apple OAuth redirect ticket exchange (zero-Firebase)
        const oauthTicket = params.get('evolys_oauth_ticket');
        const oauthError = params.get('evolys_oauth_error');
        if (oauthError) {
          setAccountStatusNotice(oauthError);
          params.delete('evolys_oauth_error');
          const nextSearch = params.toString();
          window.history.replaceState(
            {},
            document.title,
            nextSearch ? `${window.location.pathname}?${nextSearch}` : window.location.pathname
          );
        }
        if (oauthTicket) {
          params.delete('evolys_oauth_ticket');
          const nextSearch = params.toString();
          window.history.replaceState(
            {},
            document.title,
            nextSearch ? `${window.location.pathname}?${nextSearch}` : window.location.pathname
          );
          try {
            const exchanged = await exchangeOAuthTicketRequest(oauthTicket);
            if (!unmounted && exchanged?.user) {
              if (exchanged.accountVaultToken) {
                saveAccountVaultTokens(
                  [exchanged.user.email, exchanged.user.phone],
                  exchanged.accountVaultToken
                );
              }
              await activateAccountWorkspace(exchanged.user, exchanged.token);
              refreshLivePublicStats();
              return;
            }
          } catch (oauthErr) {
            if (!unmounted) {
              setAccountStatusNotice(
                oauthErr instanceof Error
                  ? oauthErr.message
                  : 'Impossible de finaliser la connexion Google / Apple.'
              );
            }
          }
        }

        const redirectRes = isFirebaseCloudEnabled()
          ? await consumeFirebaseRedirectResult().catch(() => null)
          : null;
        if (unmounted) return;
        if (redirectRes?.gmailAccessToken) {
          setGmailAccessToken(redirectRes.gmailAccessToken);
        }
        if (redirectRes?.user && isFirebaseCloudEnabled()) {
          try {
            localStorage.removeItem(STORAGE_EXPLICIT_LOGOUT_KEY);
          } catch {
            // Ignore storage error
          }
          try {
            const idToken = await redirectRes.user.getIdToken();
            const [profile, cloudCvs, cloudApps, cloudAcademy] = await Promise.all([
              ensureFirestoreUserProfile(
                redirectRes.user,
                { authMethod: 'google', locality: userLocality },
                userLocality
              ).catch(() => undefined),
              listCvsFromFirestore(redirectRes.user.uid).catch(() => []),
              listApplicationsFromFirestore(redirectRes.user.uid).catch(() => []),
              getAcademyStateFromFirestore(redirectRes.user.uid).catch(() => null),
            ]);
            const restored = await cloudRestoreSessionRequest({
              idToken,
              identifier: profile?.email || redirectRes.user.email || undefined,
              profile,
              cvs: cloudCvs,
              applications: cloudApps,
              academy: cloudAcademy,
            });
            if (!unmounted && restored?.user) {
              if (restored.accountVaultToken) {
                saveAccountVaultTokens(
                  [restored.user.email, restored.user.phone],
                  restored.accountVaultToken
                );
              }
              await activateAccountWorkspace(restored.user, restored.token, {
                cvs: cloudCvs,
                apps: cloudApps,
              });
              return;
            }
          } catch (redirectErr) {
            console.warn('[EVOLYS Redirect Session Restore]', redirectErr);
          }
        }

        if (explicitlyLoggedOut) {
          return;
        }

        try {
          const res = await getMeRequest(savedToken);
          if (!unmounted && res?.user) {
            const effectiveToken = res.token || savedToken || '';
            if (effectiveToken) {
              persistStoredSessionToken(effectiveToken);
            }
            if (res.accountVaultToken) {
              saveAccountVaultTokens([res.user.email, res.user.phone], res.accountVaultToken);
            }
            await activateAccountWorkspace(res.user, effectiveToken);
          }
        } catch (err) {
          if (unmounted) return;
          const status = (err as { status?: number })?.status;
          const code = (err as { code?: string })?.code;
          if (code === 'ACCOUNT_BANNED') {
            setAccountStatusNotice(
              err instanceof Error
                ? err.message
                : 'Votre compte a été supprimé définitivement suite à un usage commercial non autorisé.'
            );
            hydratedUidRef.current = null;
            try {
              localStorage.removeItem(STORAGE_SESSION_TOKEN_KEY);
              localStorage.removeItem(STORAGE_ACTIVE_USER_KEY);
            } catch {
              // Ignore storage error
            }
            setCurrentUser(null);
            setActiveApiBearerToken(null);
            setOtpBearerToken(null);
            setHistory([]);
            setApplications([]);
            return;
          }

          // Attempt seamless recovery if encrypted local Vault token (or opted-in Firebase session) exists
          if (status === 401 || status === 403 || status === 404 || !savedToken) {
            if (isFirebaseCloudEnabled()) {
              try {
                if (typeof (auth as { authStateReady?: () => Promise<void> }).authStateReady === 'function') {
                  await (auth as { authStateReady: () => Promise<void> }).authStateReady();
                }
              } catch {
                // Ignore authStateReady error
              }
              const fbUser = auth.currentUser;
              if (fbUser) {
                try {
                  const idToken = await fbUser.getIdToken();
                  let cachedUser: UserAccountProfile | undefined;
                  try {
                    const rawCached = localStorage.getItem(STORAGE_ACTIVE_USER_KEY);
                    const parsedCached = rawCached ? (JSON.parse(rawCached) as UserAccountProfile) : undefined;
                    if (parsedCached && isMatchingFirebaseUser(fbUser, parsedCached)) {
                      cachedUser = parsedCached;
                    }
                  } catch {
                    cachedUser = undefined;
                  }
                  const scopedFallbackCvs = readScopedHistory(cachedUser?.uid || fbUser.uid);
                  const scopedFallbackApps = readScopedApps(cachedUser?.uid || fbUser.uid);
                  const [profile, cloudCvs, cloudApps, cloudAcademy] = await Promise.all([
                    ensureFirestoreUserProfile(fbUser, cachedUser, userLocality).catch(() => cachedUser),
                    listCvsFromFirestore(fbUser.uid).catch(() => []),
                    listApplicationsFromFirestore(fbUser.uid).catch(() => []),
                    getAcademyStateFromFirestore(fbUser.uid).catch(() => null),
                  ]);
                  const restored = await cloudRestoreSessionRequest({
                    idToken,
                    identifier: profile?.email || fbUser.email || undefined,
                    profile,
                    cvs: mergeCloudCvs(cloudCvs, scopedFallbackCvs),
                    applications: mergeCloudApplications(cloudApps, scopedFallbackApps),
                    academy: cloudAcademy,
                  });
                  if (!unmounted && restored?.user) {
                    if (restored.accountVaultToken) {
                      saveAccountVaultTokens(
                        [restored.user.email, restored.user.phone],
                        restored.accountVaultToken
                      );
                    }
                    await activateAccountWorkspace(restored.user, restored.token, {
                      cvs: cloudCvs,
                      apps: cloudApps,
                    });
                    return;
                  }
                } catch {
                  // Fall through to Vault token recovery
                }
              }
            }

            // Try local encrypted Account Vault token(s) so deployments never log users out
            const vaultTokens = readAllAccountVaultTokens();
            for (const vt of vaultTokens) {
              try {
                const restored = await vaultRestoreSessionRequest({
                  accountVaultToken: vt,
                });
                if (!unmounted && restored?.user) {
                  if (restored.accountVaultToken) {
                    saveAccountVaultTokens(
                      [restored.user.email, restored.user.phone],
                      restored.accountVaultToken
                    );
                  }
                  await activateAccountWorkspace(restored.user, restored.token);
                  return;
                }
              } catch (vErr) {
                if ((vErr as { code?: string })?.code === 'ACCOUNT_BANNED') {
                  setAccountStatusNotice(
                    vErr instanceof Error ? vErr.message : 'Ce compte a été suspendu.'
                  );
                  break;
                }
              }
            }
          }

          // Only drop cached session if server explicitly rejected all tokens (401/403), NEVER on network/5xx offline errors
          if (status === 401 || status === 403) {
            const hadCachedSession = Boolean(
              (() => {
                try {
                  return localStorage.getItem(STORAGE_ACTIVE_USER_KEY);
                } catch {
                  return null;
                }
              })()
            );
            hydratedUidRef.current = null;
            persistStoredSessionToken(null);
            try {
              localStorage.removeItem(STORAGE_ACTIVE_USER_KEY);
            } catch {
              // Ignore storage error
            }
            setCurrentUser(null);
            setActiveApiBearerToken(null);
            setOtpBearerToken(null);
            setHistory([]);
            setApplications([]);
            if (hadCachedSession) {
              setAccountStatusNotice(
                isEn
                  ? 'Your previous session expired after a server security update. Please sign back in with Google, Email OTP, or your password.'
                  : 'Votre session précédente a expiré suite à une mise à jour de sécurité du serveur. Reconnectez-vous en 1 clic avec Google, Code e-mail ou votre mot de passe.'
              );
            }
          }
        }
      } finally {
        if (!unmounted) {
          setAuthChecking(false);
        }
      }
    })();

    return () => {
      unmounted = true;
      unsubscribeSupabase();
      window.clearInterval(statsIntervalId);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
      window.removeEventListener('evolys:navigate', onCustomNav);
    };
  }, []);

  // Verify returning Paystack checkout session (plan OR boutique order) and return user to dashboard
  useEffect(() => {
    if (authChecking) return;
    const params = new URLSearchParams(window.location.search);
    const boutiqueSession = params.get('boutique_session');
    const paystackSessionId = params.get('paystack_session') || params.get('checkout_session');
    const isPaystackPageReturn = params.get('paystack_page') === '1';
    const viewParam = params.get('view');
    const paystackRef = params.get('reference') || params.get('trxref') || params.get('id');

    if (boutiqueSession) {
      setPendingBoutiqueSessionId(boutiqueSession);
      if (paystackRef) setPendingBoutiqueTxId(paystackRef);
      setActiveView('boutique');
      window.history.replaceState({}, document.title, window.location.pathname);
      return;
    }

    if (paystackSessionId || paystackRef || isPaystackPageReturn) {
      const requestedPlanParam = params.get('plan');
      const hintedPlan: 'standard' | 'business' | undefined =
        requestedPlanParam === 'business' || requestedPlanParam === 'premium'
          ? 'business'
          : requestedPlanParam === 'standard'
            ? 'standard'
            : undefined;

      if (paystackSessionId || paystackRef || (isPaystackPageReturn && currentUser?.email)) {
        confirmCheckoutSessionRequest({
          sessionId: paystackSessionId || undefined,
          reference: paystackRef || undefined,
          verifyLatestByEmail: !paystackSessionId && !paystackRef && isPaystackPageReturn,
          plan: hintedPlan,
          uid: currentUser?.uid,
        })
          .then(async (res) => {
            if (res.ok) {
              await handlePlanActivated(res.plan, res.stripeCustomerId);
              setAuthModalOpen(false);
              const isBiz = res.plan === 'business' || res.plan === 'premium';
              setActiveView(isBiz ? 'business' : currentAnalysis ? 'analysis' : 'import');
              setPaymentReturnNotice(
                isBiz
                  ? isEn
                    ? 'EVOLYS Business ($2.99/mo · 1,800 FCFA) is now active on your dashboard!'
                    : 'Votre abonnement EVOLYS Business (1 800 FCFA/mois) est actif sur votre tableau de bord !'
                  : isEn
                    ? 'EVOLYS Essential ($0.99/mo · 600 FCFA) is now active on your dashboard!'
                    : 'Votre abonnement EVOLYS Essentiel (600 FCFA/mois) est actif sur votre tableau de bord !'
              );
            }
          })
          .catch(() => {
            if (viewParam === 'dashboard') {
              setAuthModalOpen(false);
              setActiveView(
                hintedPlan === 'business' ||
                  currentUser?.plan === 'business' ||
                  currentUser?.plan === 'premium'
                  ? 'business'
                  : currentAnalysis
                    ? 'analysis'
                    : 'import'
              );
            }
          })
          .finally(() => {
            window.history.replaceState({}, document.title, window.location.pathname);
          });
      } else {
        if (viewParam === 'dashboard') {
          setAuthModalOpen(false);
          setActiveView(
            hintedPlan === 'business' ||
              currentUser?.plan === 'business' ||
              currentUser?.plan === 'premium'
              ? 'business'
              : currentAnalysis
                ? 'analysis'
                : 'import'
          );
        }
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    }
  }, [authChecking, currentUser?.uid, nativeDeepLinkTick]);

  // Sync workspace to MongoDB + deduplicated Firestore delta sync (never rewrites unchanged docs or loops on quota errors)
  useEffect(() => {
    if (!currentUser?.uid || hydratedUidRef.current !== currentUser.uid) {
      return;
    }
    const targetUid = currentUser.uid;
    const timer = window.setTimeout(() => {
      if (hydratedUidRef.current !== targetUid) return;
      if (otpBearerToken) {
        syncWorkspaceDataRequest(otpBearerToken, {
          cvs: history,
          applications,
          locality: userLocality,
        })
          .then(() => {
            try {
              if (typeof BroadcastChannel !== 'undefined') {
                const bc = new BroadcastChannel('evolys_sync_v1');
                bc.postMessage({ type: 'workspace_updated', uid: targetUid });
                bc.close();
              }
            } catch {
              // Ignore BroadcastChannel error
            }
          })
          .catch(() => {});
      }

      const fbUser = isFirebaseCloudEnabled() ? auth.currentUser : null;
      if (
        fbUser &&
        isMatchingFirebaseUser(fbUser, currentUser) &&
        !isFirestoreWriteQuotaExhausted() &&
        (history.length > 0 || applications.length > 0)
      ) {
        const changedCvs: Array<{ item: SavedCvHistoryItem; sig: string }> = [];
        for (const cvItem of history.slice(0, 4)) {
          const sig = computeCvSyncSig(cvItem);
          if (syncedFirestoreCvSigsRef.current.get(cvItem.id) !== sig) {
            changedCvs.push({ item: cvItem, sig });
          }
          if (changedCvs.length >= 3) break;
        }

        const changedApps: Array<{ item: CandidateApplication; sig: string }> = [];
        for (const appItem of applications.slice(0, 12)) {
          const sig = computeAppSyncSig(appItem);
          if (syncedFirestoreAppSigsRef.current.get(appItem.id) !== sig) {
            changedApps.push({ item: appItem, sig });
          }
          if (changedApps.length >= 4) break;
        }

        if (changedCvs.length === 0 && changedApps.length === 0) {
          return;
        }

        const ensurePromise =
          ensuredFirestoreUidRef.current === fbUser.uid
            ? Promise.resolve(null)
            : ensureFirestoreUserProfile(fbUser, currentUser, userLocality).then((p) => {
                ensuredFirestoreUidRef.current = fbUser.uid;
                return p;
              });

        ensurePromise
          .then(async () => {
            if (hydratedUidRef.current !== targetUid || isFirestoreWriteQuotaExhausted()) return;
            for (const { item, sig } of changedCvs) {
              if (isFirestoreWriteQuotaExhausted()) break;
              try {
                await saveCvToFirestore(fbUser.uid, item);
                syncedFirestoreCvSigsRef.current.set(item.id, sig);
              } catch {
                if (isFirestoreWriteQuotaExhausted()) break;
              }
            }
            for (const { item, sig } of changedApps) {
              if (isFirestoreWriteQuotaExhausted()) break;
              try {
                await saveApplicationToFirestore(fbUser.uid, item);
                syncedFirestoreAppSigsRef.current.set(item.id, sig);
              } catch {
                if (isFirestoreWriteQuotaExhausted()) break;
              }
            }
          })
          .catch(() => {});
      }
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [history, applications, userLocality, otpBearerToken, currentUser]);

  const handleConnectGmail = async () => {
    const fb = await import('./firebase');
    const { gmailAccessToken: token } = await fb.connectGmailComposeAccount();
    if (token) setGmailAccessToken(token);
  };

  const appStatusRank = (s?: ApplicationStatus): number =>
    s === 'offre'
      ? 5
      : s === 'entretien'
        ? 4
        : s === 'retenu'
          ? 3
          : s === 'refus'
            ? 2
            : s === 'envoye'
              ? 1
              : 0;

  const relayStatusRank = (s?: string): number =>
    s === 'interview_invited' ? 3 : s === 'declined' ? 2 : s === 'sent_to_company' ? 1 : 0;

  const mapRelayRecordToCandidateApp = (relay: RelayApplicationRecord): CandidateApplication => {
    const mappedStatus: ApplicationStatus =
      relay.status === 'interview_invited'
        ? 'entretien'
        : relay.status === 'declined'
          ? 'refus'
          : relay.status === 'sent_to_company'
            ? 'envoye'
            : 'a_envoyer';
    const statusNote =
      relay.dispatchNote ||
      (relay.status === 'queued_10m'
        ? 'Dossier 3 PDF prêt · En attente d’e-mail RH ou SMTP actif'
        : relay.status === 'sent_to_company'
          ? `Envoyée directement à ${relay.company} par EVOLYS (3 PDF joints)`
          : relay.status === 'interview_invited'
            ? `Entretien confirmé chez ${relay.company}`
            : `Réponse recruteur reçue (${relay.company})`);
    return {
      id: `app_${relay.id}`,
      relayId: relay.id,
      candidateName: relay.candidateName,
      company: relay.company,
      jobTitle: relay.jobTitle,
      recipientEmail: relay.companyEmail || '',
      status: mappedStatus,
      relayStatus: relay.status,
      dispatchNote: relay.dispatchNote || statusNote,
      scheduledSendAt: relay.scheduledSendAt,
      sentToCompanyAt: relay.sentToCompanyAt,
      aiCandidateMessage: relay.aiCandidateMessage,
      recruiterFeedback: relay.recruiterFeedback,
      jobUrl: relay.jobUrl || '',
      appliedDate: (relay.createdAt || relay.queuedAt || new Date().toISOString()).slice(0, 10),
      atsScoreSnapshot: relay.atsScore || 75,
      notes: statusNote,
      coverLetterSnapshot: relay.coverLetterText,
    };
  };

  const mergeApplicationsMonotonic = (
    prev: CandidateApplication[],
    incoming: CandidateApplication[]
  ): CandidateApplication[] => {
    const map = new Map<string, CandidateApplication>();
    const keyOf = (a: CandidateApplication) => (a.relayId ? `relay:${a.relayId}` : `id:${a.id}`);
    for (const a of prev) {
      if (deletedAppIdsRef.current.has(a.id) || (a.relayId && deletedAppIdsRef.current.has(a.relayId))) {
        continue;
      }
      map.set(keyOf(a), a);
    }
    for (const inc of incoming) {
      if (
        deletedAppIdsRef.current.has(inc.id) ||
        (inc.relayId && deletedAppIdsRef.current.has(inc.relayId))
      ) {
        continue;
      }
      const k = keyOf(inc);
      const cur = map.get(k);
      if (!cur) {
        map.set(k, inc);
      } else {
        const nextStatus =
          appStatusRank(inc.status) >= appStatusRank(cur.status) ? inc.status : cur.status;
        const nextRelayStatus =
          relayStatusRank(inc.relayStatus) >= relayStatusRank(cur.relayStatus)
            ? inc.relayStatus
            : cur.relayStatus;
        map.set(k, {
          ...cur,
          ...inc,
          status: nextStatus,
          relayStatus: nextRelayStatus || cur.relayStatus || inc.relayStatus,
          dispatchNote: inc.dispatchNote || cur.dispatchNote,
          recipientEmail: inc.recipientEmail || cur.recipientEmail,
          sentToCompanyAt: inc.sentToCompanyAt || cur.sentToCompanyAt,
          aiCandidateMessage: inc.aiCandidateMessage || cur.aiCandidateMessage,
          recruiterFeedback: inc.recruiterFeedback || cur.recruiterFeedback,
          coverLetterSnapshot: inc.coverLetterSnapshot || cur.coverLetterSnapshot,
          notes:
            relayStatusRank(inc.relayStatus) >= relayStatusRank(cur.relayStatus)
              ? inc.notes || cur.notes
              : cur.notes,
        });
      }
    }
    return Array.from(map.values()).slice(0, 100);
  };

  useEffect(() => {
    setUnreadCount(notifications.filter((n) => !n.read).length);
    if (currentUser?.uid) {
      writeCachedNotificationsOffline(currentUser.uid, notifications);
      void syncSwNotificationState({
        bearerToken: otpBearerToken,
        seenIds: Array.from(seenNotifIdsRef.current),
        notifications,
      });
    }
  }, [notifications, currentUser?.uid, otpBearerToken]);

  useEffect(() => {
    if (!currentUser) return;
    void syncOfflineNotificationReminders({
      applications,
      currentUser,
      language,
    });
  }, [applications, currentUser, language]);

  useEffect(() => {
    if (!currentUser || !otpBearerToken) return;
    if (notifPermission === 'granted') {
      void subscribeDeviceToWebPush(otpBearerToken);
    }
  }, [currentUser?.uid, otpBearerToken, notifPermission]);

  const refreshNotifications = async (firePushForNew = false) => {
    if (!currentUser) return;
    try {
      const res = await fetchNotificationsRequest(otpBearerToken);
      const incomingList = Array.isArray(res?.notifications) ? res.notifications : null;
      if (!incomingList) return;

      setNotifications((prev) => {
        const safePrev = Array.isArray(prev) ? prev : [];
        const map = new Map<string, SmartNotification>();
        for (const n of safePrev) {
          if (n?.id && !deletedNotifIdsRef.current.has(n.id)) map.set(n.id, n);
        }
        for (const n of incomingList) {
          if (!n?.id || deletedNotifIdsRef.current.has(n.id)) continue;
          const existing = map.get(n.id);
          map.set(n.id, existing ? { ...n, read: existing.read || n.read } : n);
        }
        return Array.from(map.values()).sort((a, b) =>
          String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        );
      });
      if (firePushForNew) {
        for (const n of incomingList) {
          if (
            n?.id &&
            !n.read &&
            !seenNotifIdsRef.current.has(n.id) &&
            !deletedNotifIdsRef.current.has(n.id)
          ) {
            void showBrowserPushNotification(n.title, n.body, {
              tag: `notif_${n.id}`,
              actionView: n.actionView,
            });
          }
        }
      }
      for (const n of incomingList) {
        if (n?.id) seenNotifIdsRef.current.add(n.id);
      }
      persistSeenNotifIds();
    } catch {
      // Ignore transient polling failures
    }
  };

  // Real-time SSE stream + Firestore live relays + background-aware polling for out-of-app Push Alerts
  useEffect(() => {
    if (!currentUser) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }

    const offlineCached = readCachedNotificationsOffline(currentUser.uid);
    if (offlineCached.length > 0) {
      setNotifications((prev) => {
        if (prev.length > 0) return prev;
        return offlineCached;
      });
    }

    void refreshNotifications(false);
    void triggerOfflineReminderCheck();

    let cancelled = false;
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let unsubRelays: (() => void) | null = null;

    const startUserRelayListener = async () => {
      if (!isFirebaseCloudEnabled()) return;
      try {
        if (typeof (auth as { authStateReady?: () => Promise<void> }).authStateReady === 'function') {
          await (auth as { authStateReady: () => Promise<void> }).authStateReady();
        }
      } catch {
        // Ignore
      }
      if (cancelled) return;
      if (auth.currentUser && auth.currentUser.uid === currentUser.uid) {
        unsubRelays = subscribeUserRelaysLive(currentUser.uid, (relays) => {
          if (relays.length === 0) return;
          const mapped = relays.map(mapRelayRecordToCandidateApp);
          setApplications((prev) => mergeApplicationsMonotonic(prev, mapped));
        });
      }
    };
    void startUserRelayListener();

    const connectSse = async () => {
      if (cancelled || typeof EventSource === 'undefined') return;
      try {
        let streamUrl = resolveApiUrl('/api/events/stream');
        try {
          const ticketRes = await fetchEventsTicketRequest(otpBearerToken);
          if (cancelled) return;
          if (ticketRes?.ticket) {
            streamUrl = resolveApiUrl(
              `/api/events/stream?ticket=${encodeURIComponent(ticketRes.ticket)}`
            );
          }
        } catch {
          // Fallback to cookie-authenticated stream URL
        }
        if (cancelled) return;

        es = new EventSource(streamUrl, { withCredentials: true });
        es.addEventListener('notification', (ev) => {
          try {
            const payload = JSON.parse((ev as MessageEvent).data) as SmartNotification;
            deletedNotifIdsRef.current.delete(payload.id);
            setNotifications((prev) => [payload, ...prev.filter((n) => n.id !== payload.id)]);
            setUnreadCount((c) => c + 1);
            if (!seenNotifIdsRef.current.has(payload.id)) {
              seenNotifIdsRef.current.add(payload.id);
              persistSeenNotifIds();
              void showBrowserPushNotification(payload.title, payload.body, {
                tag: `notif_${payload.id}`,
                actionView: payload.actionView,
              });
            }
          } catch {
            void refreshNotifications(true);
          }
        });
        es.addEventListener('application_update', () => {
          void fetchWorkspaceDataRequest(otpBearerToken)
            .then((ws) => {
              if (ws?.applications?.length) {
                setApplications((prev) => mergeApplicationsMonotonic(prev, ws.applications));
              }
            })
            .catch(() => {});
          setAdminRefreshTick((t) => t + 1);
        });
        es.addEventListener('recruiter_feedback', () => {
          void refreshNotifications(true);
          void fetchWorkspaceDataRequest(otpBearerToken)
            .then((ws) => {
              if (ws?.applications?.length) {
                setApplications((prev) => mergeApplicationsMonotonic(prev, ws.applications));
              }
            })
            .catch(() => {});
          setAdminRefreshTick((t) => t + 1);
        });
        es.addEventListener('drafts_update', () => {
          void fetchAutoDraftsRequest(otpBearerToken)
            .then((res) => setPendingDraftsCount(res?.counts?.pending || 0))
            .catch(() => {});
          void refreshNotifications(true);
        });
        es.addEventListener('freelance_update', () => {
          setFreelanceRefreshTick((t) => t + 1);
          void refreshNotifications(true);
          setAdminRefreshTick((t) => t + 1);
        });
        const adminLiveEvents = [
          'admin_new_application',
          'admin_relay_update',
          'admin_user_registered',
          'admin_users_update',
          'admin_activity_logged',
          'admin_contacts_update',
          'admin_boutique_update',
          'admin_academy_update',
        ];
        for (const evName of adminLiveEvents) {
          es.addEventListener(evName, () => {
            setAdminRefreshTick((t) => t + 1);
          });
        }
        es.addEventListener('admin_promo_task', () => {
          setAdminRefreshTick((t) => t + 1);
          void refreshNotifications(true);
        });
        es.addEventListener('account_updated', () => {
          void getMeRequest(otpBearerToken)
            .then((res) => {
              if (res?.user) setCurrentUser(res.user);
            })
            .catch(() => {});
          void refreshNotifications(true);
          setAdminRefreshTick((t) => t + 1);
        });
        es.addEventListener('admin_abuse_alert', () => {
          setAdminRefreshTick((t) => t + 1);
          void refreshNotifications(true);
        });
        es.addEventListener('force_logout', (ev) => {
          try {
            const payload = JSON.parse((ev as MessageEvent).data) as { reason?: string };
            setAccountStatusNotice(
              payload.reason ||
                (isEn
                  ? 'Your account has been permanently deleted by the EVOLYS administrator.'
                  : 'Votre compte a été supprimé définitivement par l’administrateur EVOLYS.')
            );
          } catch {
            setAccountStatusNotice(
              'Votre compte a été supprimé définitivement par l’administrateur EVOLYS.'
            );
          }
          void handleLogout();
        });
        es.onerror = () => {
          if (es) {
            es.close();
            es = null;
          }
          if (!cancelled && reconnectTimer === null) {
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null;
              void connectSse();
            }, 5000);
          }
        };
      } catch {
        // Fallback polling below handles it
      }
    };

    void connectSse();
    const browserTimezone = (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone;
      } catch {
        return undefined;
      }
    })();
    void autoTickDraftsScheduleRequest(otpBearerToken, browserTimezone)
      .then((res) => setPendingDraftsCount(res?.counts?.pending || 0))
      .catch(() => {
        void fetchAutoDraftsRequest(otpBearerToken)
          .then((res) => setPendingDraftsCount(res?.counts?.pending || 0))
          .catch(() => {});
      });

    let lastBgPollAt = 0;
    let lastMeRefreshAt = 0;
    let lastDraftsPollAt = Date.now();
    const syncLiveNow = () => {
      const now = Date.now();
      const isHidden = typeof document !== 'undefined' && document.hidden;
      // Continue smart push polling in background tabs/PWA every ~20s so OS alerts fire outside the app
      if (isHidden && now - lastBgPollAt < 20000) return;
      lastBgPollAt = now;
      void refreshNotifications(true);
      void fetchWorkspaceDataRequest(otpBearerToken)
        .then((ws) => {
          if (ws?.cvs?.length) {
            setHistory((prev) => mergeCloudCvs(prev, ws.cvs));
          }
          if (ws?.applications?.length) {
            setApplications((prev) => mergeApplicationsMonotonic(prev, ws.applications));
          }
        })
        .catch(() => {});
      if (!isHidden && now - lastMeRefreshAt >= 30000) {
        lastMeRefreshAt = now;
        void getMeRequest(otpBearerToken)
          .then((res) => {
            if (res?.user) {
              setCurrentUser(res.user);
              try {
                localStorage.setItem(STORAGE_ACTIVE_USER_KEY, JSON.stringify(res.user));
              } catch {
                // Ignore storage error
              }
            }
          })
          .catch(() => {});
      }
      if (!isHidden && now - lastDraftsPollAt >= 60000) {
        lastDraftsPollAt = now;
        void fetchAutoDraftsRequest(otpBearerToken)
          .then((res) => setPendingDraftsCount(res?.counts?.pending || 0))
          .catch(() => {});
      }
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      lastMeRefreshAt = 0;
      syncLiveNow();
    };

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('evolys_sync_v1');
        bc.onmessage = (ev: MessageEvent) => {
          const msg = ev?.data as { type?: string; uid?: string } | undefined;
          if (msg?.type === 'workspace_updated' && msg.uid === currentUser.uid) {
            syncLiveNow();
          }
        };
      }
    } catch {
      bc = null;
    }

    const handleOfflineDisconnect = () => {
      void registerBackgroundNotificationSync();
    };
    const handleOnlineReconnect = () => {
      void refreshNotifications(true);
      void triggerOfflineReminderCheck();
      if (Notification.permission === 'granted' && otpBearerToken) {
        void subscribeDeviceToWebPush(otpBearerToken);
      }
      syncLiveNow();
    };
    const offlineReminderTimer = setInterval(() => {
      void triggerOfflineReminderCheck();
    }, 60000);

    if (currentUser?.uid) {
      void registerBackgroundNotificationSync();
    }

    const pollTimer = setInterval(syncLiveNow, 10000);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('offline', handleOfflineDisconnect);
    window.addEventListener('online', handleOnlineReconnect);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      clearInterval(pollTimer);
      clearInterval(offlineReminderTimer);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('offline', handleOfflineDisconnect);
      window.removeEventListener('online', handleOnlineReconnect);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      if (bc) bc.close();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (es) es.close();
      if (unsubRelays) {
        try {
          unsubRelays();
        } catch {
          // Ignore unsubscribe error
        }
      }
    };
  }, [currentUser?.uid, otpBearerToken]);

  const handleOtpLoginSuccess = async (
    user: UserAccountProfile,
    token: string,
    isNewAccount = false
  ) => {
    const switchingAccount = hydratedUidRef.current !== user.uid;

    setAccountStatusNotice(null);
    setActiveApiBearerToken(token);
    setOtpBearerToken(token);

    try {
      localStorage.removeItem(STORAGE_EXPLICIT_LOGOUT_KEY);
      persistStoredSessionToken(token || null);
      localStorage.setItem(STORAGE_ACTIVE_USER_KEY, JSON.stringify(user));
    } catch {
      // Ignore storage error
    }

    if (isFirebaseCloudEnabled() && auth.currentUser && !isMatchingFirebaseUser(auth.currentUser, user)) {
      void firebaseSignOut().catch(() => {});
    }

    refreshLivePublicStats();

    if (switchingAccount) {
      setCurrentAnalysis(null);
      setCurrentRecreated(null);
      setCurrentSessionId(null);
      setCvMismatchNotice(null);
      setAnalyzeError(null);
      setAnalyzeNeedsBusiness(false);
      setPaymentReturnNotice(null);
      setNotifications([]);
      setUnreadCount(0);
      deletedAppIdsRef.current.clear();
      deletedNotifIdsRef.current.clear();
      setActiveView('import');
    }

    const localCvs = readScopedHistory(user.uid);
    const localApps = readScopedApps(user.uid);
    const localRole = readScopedRole(user.uid);
    const localLocality = readScopedLocality(user.uid);
    seenNotifIdsRef.current = readScopedSeenNotifIds(user.uid);

    hydratedUidRef.current = user.uid;
    seedHydratedFirestoreSignatures(localCvs, localApps);
    setCurrentUser(user);
    setHistory(localCvs);
    setApplications(localApps);
    setTargetRole(user.targetRole || localRole || '');
    setUserLocality(user.locality || localLocality || "Côte d'Ivoire");

    setAuthModalOpen(false);
    const seenKey = `evolys_onboarding_seen_${user.uid}`;
    if (isNewAccount || !localStorage.getItem(seenKey)) {
      setOnboardingOpen(true);
    }

    fetchWorkspaceDataRequest(token)
      .then(async (ws) => {
        if (hydratedUidRef.current !== user.uid) return;
        const fbUser = isFirebaseCloudEnabled() ? auth.currentUser : null;
        const [cloudCvs, cloudApps] =
          fbUser && isMatchingFirebaseUser(fbUser, user)
            ? await Promise.all([
                listCvsFromFirestore(fbUser.uid).catch(() => []),
                listApplicationsFromFirestore(fbUser.uid).catch(() => []),
              ])
            : [[], []];
        if (hydratedUidRef.current !== user.uid) return;

        const mergedCvs = mergeCloudCvs(ws?.cvs || [], mergeCloudCvs(cloudCvs, localCvs));
        const mergedApps = mergeApplicationsMonotonic(
          mergeCloudApplications(ws?.applications || [], cloudApps),
          localApps
        );

        writeScopedHistory(user.uid, mergedCvs);
        writeScopedApps(user.uid, mergedApps);
        seedHydratedFirestoreSignatures(mergedCvs, mergedApps);
        setHistory(mergedCvs);
        setApplications(mergedApps);

        const matchingVaultToken =
          (user.email ? readAccountVaultToken(user.email) : undefined) ||
          (user.phone ? readAccountVaultToken(user.phone) : undefined);
        const localAcademy = readScopedAcademyState(user.uid);
        if (
          token &&
          (mergedCvs.length > (ws?.cvs?.length || 0) ||
            mergedApps.length > (ws?.applications?.length || 0) ||
            Boolean(localAcademy?.courses?.length))
        ) {
          syncWorkspaceDataRequest(token, {
            cvs: mergedCvs,
            applications: mergedApps,
            locality: user.locality || localLocality || "Côte d'Ivoire",
            accountVaultToken: matchingVaultToken,
            academy: localAcademy,
          }).catch(() => {});
        }
      })
      .catch(() => {});
  };

  const handleProfileUpdated = (updatedUser: UserAccountProfile, newToken?: string) => {
    setCurrentUser(updatedUser);
    try {
      localStorage.setItem(STORAGE_ACTIVE_USER_KEY, JSON.stringify(updatedUser));
    } catch {
      // Ignore storage error
    }
    if (updatedUser.locality) setUserLocality(updatedUser.locality);
    if (updatedUser.targetRole) setTargetRole(updatedUser.targetRole);
    if (newToken) {
      setActiveApiBearerToken(newToken);
      setOtpBearerToken(newToken);
      try {
        if (Capacitor.isNativePlatform()) {
          localStorage.setItem(STORAGE_SESSION_TOKEN_KEY, newToken);
        } else {
          localStorage.removeItem(STORAGE_SESSION_TOKEN_KEY);
        }
      } catch {
        // Ignore storage error
      }
    }
    const fbUser = isFirebaseCloudEnabled() ? auth.currentUser : null;
    if (fbUser && isMatchingFirebaseUser(fbUser, updatedUser) && !isFirestoreWriteQuotaExhausted()) {
      ensureFirestoreUserProfile(fbUser, updatedUser, updatedUser.locality || userLocality)
        .then(() => {
          ensuredFirestoreUidRef.current = fbUser.uid;
          return updateFirestoreUserProfileDetails(fbUser.uid, {
            firstName: updatedUser.firstName,
            lastName: updatedUser.lastName,
            phone: updatedUser.phone,
            locality: updatedUser.locality,
          });
        })
        .catch(() => {});
    }
  };

  const handlePlanActivated = async (
    plan: Exclude<SubscriptionPlan, 'trial'>,
    stripeCustomerId?: string
  ) => {
    if (!currentUser) return;
    const nextUser: UserAccountProfile = {
      ...currentUser,
      plan,
      subscriptionStatus: 'active',
      accountStatus: plan === 'business' || plan === 'premium' ? 'active' : currentUser.accountStatus,
      stripeCustomerId: stripeCustomerId || currentUser.stripeCustomerId,
    };
    setCurrentUser((prev) => {
      if (!prev) return prev;
      const next: UserAccountProfile = {
        ...prev,
        plan,
        subscriptionStatus: 'active',
        accountStatus: plan === 'business' || plan === 'premium' ? 'active' : prev.accountStatus,
        stripeCustomerId: stripeCustomerId || prev.stripeCustomerId,
      };
      try {
        localStorage.setItem(STORAGE_ACTIVE_USER_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
    setAnalyzeNeedsBusiness(false);
    const fbUser = isFirebaseCloudEnabled() ? auth.currentUser : null;
    if (
      fbUser &&
      nextUser.isAdmin &&
      isMatchingFirebaseUser(fbUser, nextUser) &&
      !isFirestoreWriteQuotaExhausted()
    ) {
      ensureFirestoreUserProfile(fbUser, nextUser, userLocality)
        .then(() => {
          ensuredFirestoreUidRef.current = fbUser.uid;
          return updateFirestoreUserPlan(fbUser.uid, plan, 'active', stripeCustomerId);
        })
        .catch(() => {});
    }
  };

  const handleLogout = async () => {
    hydratedUidRef.current = null;
    ensuredFirestoreUidRef.current = null;
    syncedFirestoreCvSigsRef.current.clear();
    syncedFirestoreAppSigsRef.current.clear();
    try {
      localStorage.setItem(STORAGE_EXPLICIT_LOGOUT_KEY, '1');
      persistStoredSessionToken(null);
      localStorage.removeItem(STORAGE_ACTIVE_USER_KEY);
    } catch {
      // Ignore storage error
    }

    setActiveApiBearerToken(null);
    setCurrentUser(null);
    setGmailAccessToken(null);
    setOtpBearerToken(null);
    setAuthModalOpen(false);
    setProfileModalOpen(false);
    setHistory([]);
    setApplications([]);
    setCurrentAnalysis(null);
    setCurrentRecreated(null);
    setCurrentSessionId(null);
    setTargetRole('');
    setUserLocality("Côte d'Ivoire");
    setNotifications([]);
    setUnreadCount(0);
    setCvMismatchNotice(null);
    setAnalyzeError(null);
    setAnalyzeNeedsBusiness(false);
    setPaymentReturnNotice(null);
    setActiveView('import');
    deletedAppIdsRef.current.clear();
    deletedNotifIdsRef.current.clear();
    seenNotifIdsRef.current = new Set();

    await Promise.allSettled([
      logoutAccountRequest(),
      ...(isFirebaseCloudEnabled() ? [firebaseSignOut()] : []),
      signOutSupabase(),
    ]);
  };

  const saveSessionToHistory = (analysis: CvAnalysisResult, recreated?: RecreatedCvResult) => {
    const sessionId = `cv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const entry: SavedCvHistoryItem = {
      id: sessionId,
      fileName: analysis.fileName,
      candidateName: analysis.structuredCv.fullName || analysis.fileName,
      targetRole,
      formatScore: analysis.formatScore,
      contentScore: analysis.contentScore,
      analyzedAt: analysis.analyzedAt,
      analysis,
      recreated,
    };
    setCurrentSessionId(sessionId);
    setHistory((prev) =>
      [entry, ...prev.filter((h) => h.fileName !== analysis.fileName)].slice(0, 12)
    );
  };

  const applySmartAntiOverwriteProfileFill = async (result: CvAnalysisResult) => {
    if (!currentUser) return;
    setCvMismatchNotice(null);

    const accountTokens = `${currentUser.firstName} ${currentUser.lastName}`
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 2);
    const cvFullName = (result.structuredCv.fullName || '').trim();
    const cvLower = cvFullName.toLowerCase();
    const nameLooksDifferent =
      cvFullName.length >= 3 &&
      accountTokens.length > 0 &&
      !accountTokens.some((tok) => cvLower.includes(tok));

    if (currentUser.profileLocked || nameLooksDifferent) {
      if (nameLooksDifferent) {
        setCvMismatchNotice(
          isEn
            ? `Analyzed CV belongs to "${cvFullName}". Your personal profile (${currentUser.firstName} ${currentUser.lastName}) was kept intact.`
            : `Le CV analysé semble appartenir à « ${cvFullName} ». Votre profil personnel (${currentUser.firstName} ${currentUser.lastName}) n’a pas été écrasé.`
        );
      }
      return;
    }

    // Only fill genuinely empty secondary fields (never overwrite user identity/email/photo)
    const patch: { phone?: string; targetRole?: string; headline?: string } = {};
    if (!currentUser.phone && result.structuredCv.phone) {
      patch.phone = result.structuredCv.phone;
    }
    if (!currentUser.targetRole && (targetRole.trim() || result.structuredCv.headline)) {
      patch.targetRole = targetRole.trim() || result.structuredCv.headline;
    }
    if (!currentUser.headline && result.structuredCv.headline) {
      patch.headline = result.structuredCv.headline;
    }

    if (Object.keys(patch).length > 0) {
      try {
        const res = await updateProfileRequest(otpBearerToken, patch);
        handleProfileUpdated(res.user, res.token);
      } catch {
        // Non-blocking
      }
    }
  };

  const handleAnalyzeFile = async (file: File) => {
    setIsAnalyzing(true);
    setAnalyzeError(null);
    setAnalyzeNeedsBusiness(false);
    try {
      if (!file) {
        throw new Error('Aucun fichier sélectionné.');
      }
      if (file.size === 0) {
        throw new Error('Le fichier sélectionné est vide.');
      }
      if (file.size > 12 * 1024 * 1024) {
        throw new Error(
          'Le fichier dépasse 12 Mo. Veuillez le compresser ou copier-coller votre texte.'
        );
      }

      const lower = file.name.toLowerCase();
      const isPlainText =
        lower.endsWith('.txt') || lower.endsWith('.md') || file.type.startsWith('text/');

      let result: CvAnalysisResult;
      if (isPlainText) {
        const rawText = (await file.text()).trim();
        if (!rawText) {
          throw new Error('Ce fichier texte ne contient aucun caractère lisible.');
        }
        result = await analyzeCvRequest({
          fileName: file.name,
          mimeType: file.type || 'text/plain',
          rawText,
          targetRole: targetRole.trim(),
          language,
        });
      } else {
        const base64 = await readFileAsBase64(file);
        if (!base64) {
          throw new Error('Impossible de charger les données de ce fichier.');
        }
        result = await analyzeCvRequest({
          fileName: file.name,
          mimeType: file.type,
          fileBase64: base64,
          targetRole: targetRole.trim(),
          language,
        });
      }

      setCurrentAnalysis(result);
      setCurrentRecreated(null);
      saveSessionToHistory(result);
      void applySmartAntiOverwriteProfileFill(result);
      setActiveView('analysis');
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'ACCOUNT_BANNED') {
        setAccountStatusNotice(
          err instanceof Error ? err.message : 'Votre compte a été désactivé par l’administrateur.'
        );
        void handleLogout();
        return;
      }
      setAnalyzeNeedsBusiness(code === 'BUSINESS_PLAN_REQUIRED');
      setAnalyzeError(
        err instanceof Error
          ? err.message
          : 'Erreur lors de la lecture ou de l’analyse du fichier.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAnalyzeText = async (text: string, fileName: string) => {
    setIsAnalyzing(true);
    setAnalyzeError(null);
    setAnalyzeNeedsBusiness(false);
    try {
      const cleaned = text.trim();
      if (cleaned.length < 20) {
        throw new Error(
          'Le texte du CV est trop court. Veuillez coller un contenu complet avant d’analyser.'
        );
      }
      const result = await analyzeCvRequest({
        fileName,
        rawText: cleaned,
        targetRole: targetRole.trim(),
        language,
      });
      setCurrentAnalysis(result);
      setCurrentRecreated(null);
      saveSessionToHistory(result);
      void applySmartAntiOverwriteProfileFill(result);
      setActiveView('analysis');
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'ACCOUNT_BANNED') {
        setAccountStatusNotice(
          err instanceof Error ? err.message : 'Votre compte a été désactivé par l’administrateur.'
        );
        void handleLogout();
        return;
      }
      setAnalyzeNeedsBusiness(code === 'BUSINESS_PLAN_REQUIRED');
      setAnalyzeError(err instanceof Error ? err.message : 'Erreur lors de l’analyse du CV.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCreateCvFromScratch = async (payload: {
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
      experiences?: Array<{ role: string; company: string; period: string; achievements: string[] }>;
      education?: Array<{ degree: string; institution: string; period: string }>;
    };
    qaAnswers?: Record<string, string>;
  }) => {
    setIsAnalyzing(true);
    setAnalyzeError(null);
    setAnalyzeNeedsBusiness(false);
    try {
      const res = await createCvFromScratchRequest({
        ...payload,
        targetRole: targetRole.trim(),
        locality: userLocality,
        language,
      });
      setCurrentAnalysis(res.analysis);
      setCurrentRecreated(res.recreated);
      saveSessionToHistory(res.analysis, res.recreated);
      void applySmartAntiOverwriteProfileFill(res.analysis);
      setActiveView('analysis');
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'ACCOUNT_BANNED') {
        setAccountStatusNotice(
          err instanceof Error ? err.message : 'Votre compte a été désactivé par l’administrateur.'
        );
        void handleLogout();
        return;
      }
      setAnalyzeNeedsBusiness(code === 'BUSINESS_PLAN_REQUIRED');
      setAnalyzeError(
        err instanceof Error ? err.message : 'Impossible de générer ce nouveau CV.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCreateFromVoice = async (payload: { audioBase64: string; mimeType: string }) => {
    setIsAnalyzing(true);
    setAnalyzeError(null);
    setAnalyzeNeedsBusiness(false);
    try {
      const res = await createCvFromVoiceRequest({
        ...payload,
        targetRole: targetRole.trim(),
        locality: userLocality,
        language,
      });
      setLastVoiceTranscript(res.transcript || null);
      setCurrentAnalysis(res.analysis);
      setCurrentRecreated(res.recreated);
      saveSessionToHistory(res.analysis, res.recreated);
      void applySmartAntiOverwriteProfileFill(res.analysis);
      setActiveView('analysis');
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'ACCOUNT_BANNED') {
        setAccountStatusNotice(
          err instanceof Error ? err.message : 'Votre compte a été désactivé par l’administrateur.'
        );
        void handleLogout();
        return;
      }
      setAnalyzeNeedsBusiness(code === 'BUSINESS_PLAN_REQUIRED');
      setAnalyzeError(
        err instanceof Error ? err.message : 'Impossible de transcrire ou créer votre CV vocal.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleReanalyzeWithRole = async () => {
    if (!currentAnalysis) return;
    setIsAnalyzing(true);
    setAnalyzeError(null);
    setAnalyzeNeedsBusiness(false);
    try {
      const sourceText =
        (currentAnalysis.extractedText || '').trim() ||
        buildCvTextForTools(currentAnalysis, null);
      const result = await analyzeCvRequest({
        fileName: currentAnalysis.fileName,
        rawText: sourceText,
        targetRole: targetRole.trim(),
        language,
      });
      setCurrentAnalysis(result);
      saveSessionToHistory(result, currentRecreated || undefined);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'ACCOUNT_BANNED') {
        setAccountStatusNotice(
          err instanceof Error ? err.message : 'Votre compte a été désactivé par l’administrateur.'
        );
        void handleLogout();
        return;
      }
      setAnalyzeNeedsBusiness(code === 'BUSINESS_PLAN_REQUIRED');
      setAnalyzeError(err instanceof Error ? err.message : 'Erreur lors de l’actualisation.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleInsertKeywordToCv = (keyword: string) => {
    const cleanKeyword = keyword.trim();
    if (!cleanKeyword || !currentAnalysis) return;

    const existingRaw = (
      currentAnalysis.extractedText || buildCvTextForTools(currentAnalysis, null)
    ).trim();

    let nextExtractedText = existingRaw;
    const skillsHeadingRegex =
      /^((?:COMP[ÉE]TENCES(?:\s+CL[ÉE]S)?|SKILLS|SAVOIR-FAIRE)\s*:\s*)(.+)$/im;
    if (skillsHeadingRegex.test(existingRaw)) {
      nextExtractedText = existingRaw.replace(skillsHeadingRegex, (_m, prefix, rest) => {
        const already = rest.toLowerCase().includes(cleanKeyword.toLowerCase());
        return already ? `${prefix}${rest}` : `${prefix}${rest.trim()}, ${cleanKeyword}`;
      });
    } else {
      const headerLabel = language === 'en' ? 'KEY SKILLS' : 'COMPÉTENCES CLÉS';
      nextExtractedText = `${existingRaw}\n\n${headerLabel} : ${cleanKeyword}`;
    }

    const existingSkills = Array.isArray(currentAnalysis.structuredCv.skills)
      ? currentAnalysis.structuredCv.skills
      : [];
    const hasSkill = existingSkills.some(
      (s) => s.trim().toLowerCase() === cleanKeyword.toLowerCase()
    );
    const updatedSkills = hasSkill ? existingSkills : [...existingSkills, cleanKeyword];

    const updatedAnalysis: CvAnalysisResult = {
      ...currentAnalysis,
      extractedText: nextExtractedText,
      structuredCv: {
        ...currentAnalysis.structuredCv,
        skills: updatedSkills,
      },
      radarMetrics: currentAnalysis.radarMetrics
        ? {
            ...currentAnalysis.radarMetrics,
            skillRelevance: Math.min(98, currentAnalysis.radarMetrics.skillRelevance + 3),
          }
        : undefined,
    };

    setCurrentAnalysis(updatedAnalysis);

    if (currentSessionId) {
      setHistory((prev) =>
        prev.map((item) =>
          item.id === currentSessionId ? { ...item, analysis: updatedAnalysis } : item
        )
      );
    }
  };

  const handleRecreatedSaved = (res: RecreatedCvResult) => {
    setCurrentRecreated(res);
    if (currentSessionId) {
      setHistory((prev) =>
        prev.map((item) =>
          item.id === currentSessionId ? { ...item, recreated: res } : item
        )
      );
    }
  };

  const handleApplyTailoredCv = (res: RecreatedCvResult) => {
    handleRecreatedSaved(res);
    setRecreateTab('recreate');
    navigateToView('recreate');
  };

  const handleOpenTool = (tool: WorkspaceToolTarget) => {
    if (tool === 'line-feedback' || tool === 'recreate') {
      setRecreateTab(tool);
      navigateToView('recreate');
      return;
    }
    setOfferToolTab(tool);
    navigateToView('tools');
  };

  const handleSelectHistory = (item: SavedCvHistoryItem) => {
    setCurrentSessionId(item.id);
    setCurrentAnalysis(item.analysis);
    setCurrentRecreated(item.recreated || null);
    if (item.targetRole) setTargetRole(item.targetRole);
    navigateToView('analysis');
  };

  const openCvDependentView = (
    targetView: 'analysis' | 'recreate' | 'tools',
    options?: { recreateTab?: 'line-feedback' | 'recreate'; offerTab?: OfferToolTab }
  ) => {
    if (options?.recreateTab) setRecreateTab(options.recreateTab);
    if (options?.offerTab) setOfferToolTab(options.offerTab);

    if (currentAnalysis) {
      navigateToView(targetView);
      return;
    }

    if (history.length > 0) {
      const latest = history[0];
      setCurrentSessionId(latest.id);
      setCurrentAnalysis(latest.analysis);
      setCurrentRecreated(latest.recreated || null);
      if (latest.targetRole && !targetRole) setTargetRole(latest.targetRole);
      navigateToView(targetView);
      return;
    }

    navigateToView('import');
    setCvMismatchNotice(
      isEn
        ? 'Import a CV or test a sample below first to open ATS tools, PDF recreation, and local offers.'
        : 'Importez un CV ou testez un exemple ci-dessous pour ouvrir la recréation PDF et les offres locales.'
    );
  };

  const handleAddApplication = (appItem: Omit<CandidateApplication, 'id'>) => {
    const created: CandidateApplication = {
      ...appItem,
      id: `app_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    };
    setApplications((prev) => [created, ...prev]);
  };

  const handleUpdateApplicationStatus = (id: string, status: ApplicationStatus) => {
    setApplications((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status } : item))
    );
  };

  const handleDeleteApplication = (id: string) => {
    deletedAppIdsRef.current.add(id);
    const match = applications.find((item) => item.id === id);
    if (match?.relayId) deletedAppIdsRef.current.add(match.relayId);
    setApplications((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearLocalData = () => {
    setHistory([]);
    setApplications([]);
    setCurrentAnalysis(null);
    setCurrentRecreated(null);
    setCurrentSessionId(null);
    if (currentUser?.uid) {
      try {
        localStorage.removeItem(`${STORAGE_HISTORY_PREFIX}${currentUser.uid}`);
        localStorage.removeItem(`${STORAGE_APPS_PREFIX}${currentUser.uid}`);
      } catch {
        // Ignore storage error
      }
    }
  };

  const cvTextForTools = buildCvTextForTools(currentAnalysis, currentRecreated);
  const activeStructuredCv = currentRecreated?.cv || currentAnalysis?.structuredCv;

  const openAccountModal = (
    tab: 'account' | 'billing',
    planChoice: 'standard' | 'business' = 'standard'
  ) => {
    setAuthBillingPlanChoice(planChoice);
    setAuthModalTab(tab);
    setAuthModalOpen(true);
  };

  const openBillingForPlan = (planChoice: 'standard' | 'business') => {
    openAccountModal('billing', planChoice);
  };

  return (
    <div
      className={`relative isolate min-h-dvh w-full max-w-full overflow-x-clip flex flex-col bg-transparent text-[var(--text-primary)] ${
        currentUser ? 'pb-24 md:pb-0' : ''
      }`}
    >
      {showSplash && (
        <LogoSplashScreen
          language={language}
          seasonalEvent={activeSeasonalEvent}
          onFinish={() => setShowSplash(false)}
        />
      )}
      <SeasonalAmbientOverlay
        event={activeSeasonalEvent}
        burstTick={seasonalBurstTick}
      />
      {/* Subtle Telegram Blue Ambient Light Layer */}
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 pointer-events-none overflow-hidden bg-[var(--bg-canvas)]"
      >
        <div
          className="evolys-liquid-orb -top-28 -left-24 w-[380px] h-[380px] sm:w-[540px] sm:h-[540px] opacity-60 dark:opacity-75"
          style={{
            background:
              'radial-gradient(circle, rgba(0, 122, 255, 0.15) 0%, rgba(148, 163, 184, 0.08) 55%, transparent 76%)',
          }}
        />
        <div
          className="evolys-liquid-orb top-[22%] -right-28 w-[340px] h-[340px] sm:w-[480px] sm:h-[480px] opacity-55 dark:opacity-70"
          style={{
            background:
              'radial-gradient(circle, rgba(42, 171, 238, 0.14) 0%, rgba(0, 122, 255, 0.08) 55%, transparent 76%)',
          }}
        />
        <div
          className="evolys-liquid-orb -bottom-24 right-[12%] w-[360px] h-[360px] sm:w-[520px] sm:h-[520px] opacity-55 dark:opacity-70"
          style={{
            background:
              'radial-gradient(circle, rgba(10, 132, 255, 0.12) 0%, rgba(148, 163, 184, 0.06) 55%, transparent 76%)',
          }}
        />
      </div>

      {/* Frosted Liquid Glass Top Bar */}
      <header className="sticky top-0 z-30 w-full tg-glass border-b border-[var(--border-hairline)]">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 lg:px-8 h-14 flex items-center justify-between gap-2 sm:gap-4">
          {/* Zone 1: EVOLYS Brand Mark + Adaptive Seasonal Doodle */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (sharedReport || sharedError) {
                  setSharedReport(null);
                  setSharedError(null);
                  window.history.replaceState({}, document.title, window.location.pathname);
                }
                setActiveView(currentAnalysis ? 'analysis' : 'import');
              }}
              className="flex items-center whitespace-nowrap shrink-0 cursor-pointer rounded-xl px-1 py-1 hover:opacity-85 transition-opacity"
            >
              {!logoLoadError ? (
                <img
                  src="/assets/aistudio/image_74900d68.png"
                  alt="EVOLYS"
                  onError={() => setLogoLoadError(true)}
                  className="h-5 sm:h-6 w-auto object-contain dark:brightness-125"
                />
              ) : (
                <span className="font-display text-base sm:text-lg font-bold tracking-tight text-[var(--accent-text)]">
                  EVOLYS
                </span>
              )}
            </button>
            <SeasonalBrandDoodle
              event={activeSeasonalEvent}
              language={language}
              onCelebrate={() => setSeasonalBurstTick((n) => n + 1)}
              onReopenBanner={() => setSeasonalBannerForceTick((n) => n + 1)}
            />
          </div>

          {/* Zone 2: Clean Desktop Navigation (ani1 interactive animations + ani2 squircle menu rows) */}
          {currentUser && (
            <nav
              ref={navRef}
              aria-label={isEn ? 'Primary Navigation' : 'Navigation principale'}
              className="hidden md:flex flex-1 items-center justify-center gap-0.5 lg:gap-1 text-[12.5px] xl:text-[13px] font-medium text-[var(--text-secondary)] min-w-0"
            >
              {/* Pillar 1: Optimiser mon CV / Candidater */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    triggerNavIconAnim('cv');
                    setOpenNavDropdown((cur) => (cur === 'cv' ? null : 'cv'));
                  }}
                  aria-expanded={openNavDropdown === 'cv'}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full transition-all active:scale-[0.96] whitespace-nowrap shrink-0 cursor-pointer ${
                    activeView === 'import' ||
                    activeView === 'analysis' ||
                    activeView === 'recreate' ||
                    activeView === 'tools'
                      ? 'text-[var(--accent-text)] bg-[var(--accent-soft)] font-semibold shadow-2xs'
                      : 'hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/70'
                  }`}
                >
                  <span
                    key={`d-cv-${navAnimTick.cv || 0}`}
                    className={navAnimTick.cv ? 'inline-flex animate-ani1-pop' : 'inline-flex'}
                  >
                    <Ani1NavGlyph
                      kind="cv"
                      active={
                        activeView === 'import' ||
                        activeView === 'analysis' ||
                        activeView === 'recreate' ||
                        activeView === 'tools'
                      }
                      className="w-[17px] h-[17px]"
                    />
                  </span>
                  <span>{isEn ? 'CV & Apply' : 'CV & Offres'}</span>
                  <ChevronDown className="w-3.5 h-3.5 opacity-65 shrink-0" />
                </button>
                {openNavDropdown === 'cv' && (
                  <div className="absolute left-0 mt-2 w-72 rounded-2xl tg-glass-sheet border border-[var(--border-hairline)] p-1.5 z-50 space-y-0.5 animate-evolys-enter">
                    <button
                      type="button"
                      onClick={() => {
                        openCvDependentView('analysis');
                        setOpenNavDropdown(null);
                      }}
                      className="w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer transition-colors"
                    >
                      <EvolysSquircleIcon variant="gauge" tone="blue" size="xs" />
                      <span>{isEn ? 'ATS Audit & Score' : 'Analyse ATS & Diagnostic'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        openCvDependentView('recreate', { recreateTab: 'recreate' });
                        setOpenNavDropdown(null);
                      }}
                      className="w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer transition-colors"
                    >
                      <EvolysSquircleIcon variant="cv" tone="azure" size="xs" />
                      <span>{isEn ? 'Recreate CV & Export PDF' : 'Recréer CV & Export PDF'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        openCvDependentView('tools', { offerTab: 'job-feed' });
                        setOpenNavDropdown(null);
                      }}
                      className="w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer transition-colors"
                    >
                      <EvolysSquircleIcon variant="sliders" tone="green" size="xs" />
                      <span>{isEn ? 'Local Job Feed & Easy Apply' : 'Offres locales & Postuler 1-clic'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        openCvDependentView('tools', { offerTab: 'interview' });
                        setOpenNavDropdown(null);
                      }}
                      className="w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer transition-colors"
                    >
                      <EvolysSquircleIcon variant="mail" tone="amber" size="xs" />
                      <span>{isEn ? 'Cover Letter & Interview Prep' : 'Lettre, Gmail & Entretien'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateToView('import');
                        setOpenNavDropdown(null);
                      }}
                      className="w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer transition-colors"
                    >
                      <EvolysSquircleIcon variant="bookmark" tone="indigo" size="xs" />
                      <span>{isEn ? 'Import New CV' : 'Importer un nouveau CV'}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Pillar 2: Suivre mes résultats */}
              <button
                type="button"
                onClick={() => {
                  triggerNavIconAnim('results');
                  setOpenNavDropdown(null);
                  navigateToView('applications');
                }}
                className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full transition-all active:scale-[0.96] whitespace-nowrap shrink-0 cursor-pointer ${
                  activeView === 'applications'
                    ? 'text-[var(--accent-text)] bg-[var(--accent-soft)] font-semibold shadow-2xs'
                    : 'hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/70'
                }`}
              >
                <span
                  key={`d-res-${navAnimTick.results || 0}`}
                  className={navAnimTick.results ? 'inline-flex animate-ani1-wiggle' : 'inline-flex'}
                >
                  <Ani1NavGlyph
                    kind="results"
                    active={activeView === 'applications'}
                    className="w-[17px] h-[17px]"
                  />
                </span>
                <span>{isEn ? 'Results' : 'Résultats'}</span>
                {applications.length > 0 && (
                  <span className="font-mono-tabular text-[10px] font-bold px-1.5 py-0.5 rounded-full ani1-nav-badge leading-none">
                    {applications.length}
                  </span>
                )}
              </button>

              {/* Pillar 2b: Brouillons IA à valider (visible on lg+, in More on md) */}
              <button
                type="button"
                onClick={() => {
                  triggerNavIconAnim('drafts');
                  setOpenNavDropdown(null);
                  navigateToView('drafts');
                }}
                className={`hidden lg:inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-full transition-all active:scale-[0.96] whitespace-nowrap shrink-0 cursor-pointer ${
                  activeView === 'drafts'
                    ? 'text-[var(--accent-text)] bg-[var(--accent-soft)] font-semibold shadow-2xs'
                    : 'hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/70'
                }`}
              >
                <span
                  key={`d-draft-${navAnimTick.drafts || 0}`}
                  className={navAnimTick.drafts ? 'inline-flex animate-ani1-bounce' : 'inline-flex'}
                >
                  <Ani1NavGlyph
                    kind="drafts"
                    active={activeView === 'drafts'}
                    className="w-[17px] h-[17px]"
                  />
                </span>
                <span>{isEn ? 'AI Drafts' : 'Brouillons IA'}</span>
                {pendingDraftsCount > 0 && (
                  <span className="font-mono-tabular text-[10px] font-bold px-1.5 py-0.5 rounded-full ani1-nav-badge leading-none">
                    {pendingDraftsCount}
                  </span>
                )}
              </button>

              {/* Pillar 3: Me former en pratique (visible on lg+, in More on md) */}
              <button
                type="button"
                onClick={() => {
                  triggerNavIconAnim('academy');
                  setOpenNavDropdown(null);
                  navigateToView('academy');
                }}
                className={`hidden lg:inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-full transition-all active:scale-[0.96] whitespace-nowrap shrink-0 cursor-pointer ${
                  activeView === 'academy'
                    ? 'text-[var(--accent-text)] bg-[var(--accent-soft)] font-semibold shadow-2xs'
                    : 'hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/70'
                }`}
              >
                <span
                  key={`d-acad-${navAnimTick.academy || 0}`}
                  className={navAnimTick.academy ? 'inline-flex animate-ani1-bounce' : 'inline-flex'}
                >
                  <Ani1NavGlyph
                    kind="academy"
                    active={activeView === 'academy'}
                    className="w-[17px] h-[17px]"
                  />
                </span>
                <span>{isEn ? 'Training' : 'Formation'}</span>
              </button>

              {/* Pillar 4: Bourses d'études & Simulateur (visible on xl+, in More below xl) */}
              <button
                type="button"
                onClick={() => {
                  triggerNavIconAnim('scholarships');
                  setOpenNavDropdown(null);
                  navigateToView('scholarships');
                }}
                className={`hidden xl:inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-full transition-all active:scale-[0.96] whitespace-nowrap shrink-0 cursor-pointer ${
                  activeView === 'scholarships'
                    ? 'text-[var(--accent-text)] bg-[var(--accent-soft)] font-semibold shadow-2xs'
                    : 'hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/70'
                }`}
              >
                <span
                  key={`d-sch-${navAnimTick.scholarships || 0}`}
                  className={navAnimTick.scholarships ? 'inline-flex animate-ani1-pop' : 'inline-flex'}
                >
                  <Ani1NavGlyph
                    kind="scholarships"
                    active={activeView === 'scholarships'}
                    className="w-[17px] h-[17px]"
                  />
                </span>
                <span>{isEn ? 'Scholarships' : 'Bourses'}</span>
              </button>

              {/* Pillar 5: Freelance & Missions Courtes (visible on xl+, in More below xl) */}
              <button
                type="button"
                onClick={() => {
                  triggerNavIconAnim('freelance');
                  setOpenNavDropdown(null);
                  navigateToView('freelance');
                }}
                className={`hidden xl:inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-full transition-all active:scale-[0.96] whitespace-nowrap shrink-0 cursor-pointer ${
                  activeView === 'freelance'
                    ? 'text-[var(--accent-text)] bg-[var(--accent-soft)] font-semibold shadow-2xs'
                    : 'hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/70'
                }`}
              >
                <span
                  key={`d-free-${navAnimTick.freelance || 0}`}
                  className={navAnimTick.freelance ? 'inline-flex animate-ani1-pop' : 'inline-flex'}
                >
                  <Ani1NavGlyph
                    kind="freelance"
                    active={activeView === 'freelance'}
                    className="w-[17px] h-[17px]"
                  />
                </span>
                <span>Freelance</span>
              </button>

              {/* Discreet Secondary Tools & Overflow Nav Dropdown (Gear interaction matching ani1) */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    triggerNavIconAnim('menu');
                    setOpenNavDropdown((cur) => (cur === 'more' ? null : 'more'));
                  }}
                  aria-expanded={openNavDropdown === 'more'}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full transition-all active:scale-[0.96] whitespace-nowrap shrink-0 cursor-pointer ${
                    activeView === 'business' ||
                    activeView === 'boutique' ||
                    activeView === 'missions' ||
                    activeView === 'settings' ||
                    activeView === 'admin' ||
                    openNavDropdown === 'more'
                      ? 'text-[var(--accent-text)] bg-[var(--accent-soft)] font-semibold shadow-2xs'
                      : 'hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/70'
                  }`}
                >
                  <span
                    key={`d-menu-${navAnimTick.menu || 0}`}
                    className={navAnimTick.menu ? 'inline-flex animate-ani1-gear' : 'inline-flex'}
                  >
                    <Ani1NavGlyph
                      kind="menu"
                      active={
                        activeView === 'business' ||
                        activeView === 'boutique' ||
                        activeView === 'missions' ||
                        activeView === 'settings' ||
                        activeView === 'admin' ||
                        openNavDropdown === 'more'
                      }
                      className="w-[17px] h-[17px]"
                    />
                  </span>
                  <span className="hidden lg:inline">{isEn ? 'More' : 'Plus'}</span>
                </button>
                {openNavDropdown === 'more' && (
                  <div className="absolute right-0 mt-2 w-68 rounded-2xl tg-glass-sheet border border-[var(--border-hairline)] p-1.5 z-50 space-y-0.5 animate-evolys-enter">
                    <button
                      type="button"
                      onClick={() => {
                        navigateToView('drafts');
                        setOpenNavDropdown(null);
                      }}
                      className="lg:hidden w-full min-h-[42px] flex items-center justify-between gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <EvolysSquircleIcon variant="cv" tone="indigo" size="xs" />
                        {isEn ? 'AI Drafts' : 'Brouillons IA'}
                      </span>
                      {pendingDraftsCount > 0 && (
                        <span className="font-mono-tabular text-[10px] font-bold px-1.5 py-0.5 rounded-full ani1-nav-badge leading-none">
                          {pendingDraftsCount}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateToView('academy');
                        setOpenNavDropdown(null);
                      }}
                      className="lg:hidden w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer"
                    >
                      <EvolysSquircleIcon variant="graduation" tone="blue" size="xs" />
                      {isEn ? 'Training & Languages' : 'Formation & Langues'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateToView('scholarships');
                        setOpenNavDropdown(null);
                      }}
                      className="xl:hidden w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer"
                    >
                      <EvolysSquircleIcon variant="award" tone="azure" size="xs" />
                      {isEn ? 'Scholarships & Simulator' : 'Bourses & Simulateur'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateToView('freelance');
                        setOpenNavDropdown(null);
                      }}
                      className="xl:hidden w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer"
                    >
                      <EvolysSquircleIcon variant="laptop" tone="cyan" size="xs" />
                      {isEn ? 'Freelance & Missions' : 'Freelance & Missions'}
                    </button>
                    <div className="xl:hidden my-1 border-t border-[var(--border-hairline)]" />
                    <button
                      type="button"
                      onClick={() => {
                        openBillingForPlan(
                          currentUser.plan === 'business' || currentUser.plan === 'premium'
                            ? 'business'
                            : 'standard'
                        );
                        setOpenNavDropdown(null);
                      }}
                      className="w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer"
                    >
                      <EvolysSquircleIcon variant="check" tone="pink" size="xs" />
                      {isEn ? 'Plans & Subscription' : 'Forfaits & Abonnement'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateToView('business');
                        setOpenNavDropdown(null);
                      }}
                      className="w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer"
                    >
                      <EvolysSquircleIcon variant="building" tone="purple" size="xs" />
                      {isEn ? 'Business Workspace' : 'Espace Business (2,99 $)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateToView('boutique');
                        setOpenNavDropdown(null);
                      }}
                      className="w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer"
                    >
                      <EvolysSquircleIcon variant="shop" tone="azure" size="xs" />
                      {isEn ? 'EVOLYS Boutique' : 'Boutique EVOLYS'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateToView('missions');
                        setOpenNavDropdown(null);
                      }}
                      className="w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer"
                    >
                      <EvolysSquircleIcon variant="gift" tone="amber" size="xs" />
                      {isEn ? 'Promo Missions (+1 Free Mo.)' : 'Missions (+1 mois gratuit)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateToView('settings');
                        setOpenNavDropdown(null);
                      }}
                      className="w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-xl text-left text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer"
                    >
                      <EvolysSquircleIcon variant="settings" tone="slate" size="xs" />
                      {isEn ? 'Settings, Sounds & Reset' : 'Paramètres & Compte'}
                    </button>
                    {currentUser.isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          navigateToView('admin');
                          setOpenNavDropdown(null);
                        }}
                        className="w-full min-h-[42px] flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold rounded-xl text-left text-[var(--accent-text)] hover:bg-[var(--bg-elevated)]/80 cursor-pointer"
                      >
                        <EvolysSquircleIcon variant="shield" tone="blue" size="xs" />
                        Console Admin EVOLYS
                      </button>
                    )}
                  </div>
                )}
              </div>
            </nav>
          )}

          {/* Zone 3: Glass Controls + Profile + Primary Action */}
          <div className="flex items-center gap-1.5 shrink-0">
            {!currentUser && publicStats.registeredUsersCount > 0 && (
              <span
                title={
                  isEn
                    ? `${publicStats.registeredUsersCount} registered EVOLYS members`
                    : `${publicStats.registeredUsersCount} utilisateurs inscrits sur EVOLYS`
                }
                className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold font-mono-tabular text-[var(--text-secondary)] tg-glass-pill rounded-full whitespace-nowrap"
              >
                <Users className="w-3 h-3 text-[var(--accent-text)] shrink-0" />
                <span>
                  {publicStats.registeredUsersCount} {isEn ? 'users' : 'inscrits'}
                </span>
              </span>
            )}
            {!currentUser && (
              <button
                type="button"
                onClick={() => setLanguage(isEn ? 'fr' : 'en')}
                className="min-h-[34px] px-3 py-1 text-[11px] font-semibold text-[var(--text-primary)] tg-glass-pill hover:bg-[var(--bg-elevated)] active:scale-[0.97] rounded-full cursor-pointer transition-all"
              >
                {isEn ? 'FR' : 'EN'}
              </button>
            )}

            <div
              role="group"
              aria-label={isEn ? 'Theme appearance' : 'Thème d’affichage'}
              className="flex items-center gap-0.5 p-0.5 tg-glass-pill rounded-full shrink-0"
            >
              {(
                [
                  { id: 'light' as const, label: isEn ? 'Light' : 'Clair', icon: Sun },
                  { id: 'dark' as const, label: isEn ? 'Dark' : 'Sombre', icon: Moon },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = themeMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setThemeMode(m.id)}
                    title={m.label}
                    aria-label={m.label}
                    aria-pressed={active}
                    className={`min-h-[28px] min-w-[28px] inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-full transition-all whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden 2xl:inline">{m.label}</span>
                  </button>
                );
              })}
            </div>

            {currentUser && (
              <>
                <NotificationsCenter
                  language={language}
                  bearerToken={otpBearerToken}
                  notifications={notifications}
                  unreadCount={unreadCount}
                  onMarkRead={async (id, all) => {
                    const res = await markNotificationsReadRequest(otpBearerToken, { id, all });
                    if (typeof res?.unreadCount === 'number') {
                      setUnreadCount(res.unreadCount);
                    }
                    setNotifications((prev) =>
                      (Array.isArray(prev) ? prev : []).map((n) =>
                        all || n.id === id ? { ...n, read: true } : n
                      )
                    );
                  }}
                  onDeleteNotification={async (id) => {
                    deletedNotifIdsRef.current.add(id);
                    const res = await deleteNotificationRequest(otpBearerToken, id);
                    setNotifications((prev) =>
                      Array.isArray(res?.notifications)
                        ? res.notifications
                        : (Array.isArray(prev) ? prev : []).filter((n) => n.id !== id)
                    );
                    if (typeof res?.unreadCount === 'number') {
                      setUnreadCount(res.unreadCount);
                    }
                  }}
                  onClearAllNotifications={async () => {
                    for (const n of notifications) deletedNotifIdsRef.current.add(n.id);
                    const res = await clearNotificationsRequest(otpBearerToken);
                    setNotifications(Array.isArray(res?.notifications) ? res.notifications : []);
                    setUnreadCount(typeof res?.unreadCount === 'number' ? res.unreadCount : 0);
                  }}
                  onGenerateAiTip={async () => {
                    const res = await generateAiTipNotificationRequest(otpBearerToken, {
                      targetRole,
                      locality: userLocality,
                      language,
                    });
                    if (res?.notification?.id) {
                      setNotifications((prev) => [
                        res.notification,
                        ...(Array.isArray(prev) ? prev : []),
                      ]);
                      setUnreadCount((c) => c + 1);
                    }
                  }}
                  onNavigateView={(view) => {
                    if (view === 'admin' && !currentUser.isAdmin) return;
                    if (view === 'analysis' || view === 'recreate' || view === 'tools') {
                      openCvDependentView(view);
                      return;
                    }
                    navigateToView(view);
                  }}
                />

                <button
                  type="button"
                  onClick={() => setProfileModalOpen(true)}
                  title={isEn ? 'Edit Profile & Photo' : 'Modifier mon profil & photo'}
                  className="min-h-[34px] inline-flex items-center gap-1.5 p-1 2xl:pr-2.5 text-xs font-semibold text-[var(--text-primary)] tg-glass-pill hover:bg-[var(--bg-elevated)] active:scale-[0.97] rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {currentUser.photoDataUrl ? (
                    <img
                      src={currentUser.photoDataUrl}
                      alt={currentUser.firstName}
                      className="w-6 h-6 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-[var(--accent)] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                      {`${currentUser.firstName?.[0] || ''}${currentUser.lastName?.[0] || ''}`.toUpperCase() || 'EV'}
                    </span>
                  )}
                  <span className="hidden 2xl:inline">{currentUser.firstName}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    openBillingForPlan(
                      currentUser.plan === 'business' || currentUser.plan === 'premium'
                        ? 'business'
                        : 'standard'
                    )
                  }
                  title={
                    subscriptionExpired
                      ? isEn
                        ? 'Trial expired'
                        : 'Essai expiré'
                      : currentUser.plan === 'business' || currentUser.plan === 'premium'
                        ? 'Business'
                        : currentUser.plan === 'standard'
                          ? isEn
                            ? 'Personal'
                            : 'Personnel'
                          : isEn
                            ? '3d Trial'
                            : 'Essai 3j'
                  }
                  className={`hidden sm:inline-flex min-h-[34px] items-center gap-1.5 px-2.5 py-1 text-xs font-semibold tg-glass-pill active:scale-[0.97] rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    subscriptionExpired
                      ? 'text-[var(--status-err)]'
                      : 'text-[var(--accent-text)]'
                  }`}
                >
                  {subscriptionExpired ? (
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="hidden xl:inline">
                    {subscriptionExpired
                      ? isEn
                        ? 'Trial expired'
                        : 'Essai expiré'
                      : currentUser.plan === 'business' || currentUser.plan === 'premium'
                        ? 'Business'
                        : currentUser.plan === 'standard'
                          ? isEn
                            ? 'Personal'
                            : 'Personnel'
                          : isEn
                            ? '3d Trial'
                            : 'Essai 3j'}
                  </span>
                </button>

                <PWAInstallButton variant="header" language={language} />

                {currentUser.isAdmin && (
                  <button
                    type="button"
                    onClick={() => navigateToView('admin')}
                    title="Console Admin EVOLYS"
                    aria-label="Console Admin EVOLYS"
                    className={`md:hidden min-h-[34px] min-w-[34px] inline-flex items-center justify-center p-1.5 rounded-full tg-glass-pill active:scale-[0.97] transition-all shrink-0 cursor-pointer ${
                      activeView === 'admin'
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--accent-text)]'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => navigateToView('import')}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.97] rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">CV</span>
                  <span className="hidden sm:inline">{isEn ? 'Import CV' : 'Nouveau CV'}</span>
                </button>
              </>
            )}
          </div>
        </div>
        {activeSeasonalEvent && (
          <div
            aria-hidden="true"
            className="h-[2px] w-full opacity-90"
            style={{
              background: `linear-gradient(90deg, ${activeSeasonalEvent.accentFrom}, ${activeSeasonalEvent.accentTo}, ${activeSeasonalEvent.accentFrom})`,
            }}
          />
        )}
      </header>

      <OfflineIndicator language={language} />

      {/* Main Content Layer */}
      <main className="flex-1 w-full min-w-0">
        {currentUser && !recruiterFeedbackToken && !sharedReport && !sharedLoading && !sharedError && activeView !== 'import' && (
          <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-3 -mb-1 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={goBackView}
              className="min-h-[38px] inline-flex items-center gap-1.5 pl-2.5 pr-4 py-1.5 rounded-full tg-glass-pill text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] active:scale-[0.96] transition-all cursor-pointer shadow-2xs"
            >
              <ChevronLeft className="w-4 h-4 shrink-0 -ml-0.5" />
              <span>
                {(() => {
                  const prevView = viewHistory.filter((v) => v !== activeView).pop() || getFallbackParentView(activeView);
                  const prevNames: Record<MainView, string> = isEn
                    ? {
                        import: 'Home',
                        analysis: 'ATS Audit',
                        recreate: 'Recreate CV',
                        tools: 'Job Offers',
                        applications: 'Results',
                        drafts: 'AI Drafts',
                        academy: 'Training',
                        scholarships: 'Scholarships',
                        freelance: 'Freelance',
                        business: 'Business',
                        boutique: 'Boutique',
                        missions: 'Missions',
                        settings: 'Settings',
                        admin: 'Admin',
                      }
                    : {
                        import: 'Accueil',
                        analysis: 'Analyse ATS',
                        recreate: 'Recréer CV',
                        tools: 'Offres & Outils',
                        applications: 'Résultats',
                        drafts: 'Brouillons IA',
                        academy: 'Formation',
                        scholarships: 'Bourses',
                        freelance: 'Freelance',
                        business: 'Business',
                        boutique: 'Boutique',
                        missions: 'Missions',
                        settings: 'Paramètres',
                        admin: 'Admin',
                      };
                  return `${isEn ? 'Back' : 'Retour'} · ${prevNames[prevView] || (isEn ? 'Home' : 'Accueil')}`;
                })()}
              </span>
            </button>

            <span className="text-[12px] font-semibold text-[var(--text-secondary)] truncate">
              {(() => {
                const titles: Record<MainView, string> = isEn
                  ? {
                      import: 'Import CV',
                      analysis: 'ATS Diagnostic',
                      recreate: 'CV Recreator',
                      tools: 'Offers & Cover Letter',
                      applications: 'Results & Applications',
                      drafts: 'Auto-Apply AI Drafts',
                      academy: 'Training & Languages',
                      scholarships: 'Scholarships Directory',
                      freelance: 'Freelance & Missions',
                      business: 'Business Workspace',
                      boutique: 'EVOLYS Boutique',
                      missions: 'Promo Missions',
                      settings: 'Settings & Profile',
                      admin: 'EVOLYS Admin Console',
                    }
                  : {
                      import: 'Import CV',
                      analysis: 'Analyse ATS',
                      recreate: 'Recréer mon CV',
                      tools: 'Offres & Candidatures',
                      applications: 'Résultats & Suivi',
                      drafts: 'Brouillons IA',
                      academy: 'Formation & Langues',
                      scholarships: 'Bourses d’études',
                      freelance: 'Freelance & Missions',
                      business: 'Espace Business',
                      boutique: 'Boutique EVOLYS',
                      missions: 'Missions EVOLYS',
                      settings: 'Paramètres',
                      admin: 'Console Admin',
                    };
                return titles[activeView];
              })()}
            </span>
          </div>
        )}
        {recruiterFeedbackToken ? (
          <RecruiterFeedbackView
            token={recruiterFeedbackToken}
            onExitToApp={() => {
              setRecruiterFeedbackToken(null);
              window.history.replaceState({}, document.title, window.location.pathname);
            }}
          />
        ) : sharedLoading || sharedError || sharedReport ? (
          sharedLoading ? (
            <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-3">
              <p className="text-sm font-medium text-[var(--text-secondary)]">
                {isEn ? 'Loading shared ATS report...' : 'Chargement du rapport ATS partagé...'}
              </p>
            </div>
          ) : sharedError ? (
            <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
              <div
                className="p-5 rounded-2xl border text-sm font-medium"
                style={{
                  backgroundColor: 'var(--status-err-bg)',
                  color: 'var(--status-err)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                {sharedError}
              </div>
              <button
                type="button"
                onClick={() => {
                  setSharedError(null);
                  window.history.replaceState({}, document.title, window.location.pathname);
                  setActiveView('import');
                }}
                className="min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.98] rounded-xl transition-all cursor-pointer"
              >
                {isEn ? 'Analyze my CV' : 'Analyser mon CV'}
              </button>
            </div>
          ) : sharedReport ? (
            <SharedAtsView
              report={sharedReport.report}
              expiresAt={sharedReport.expiresAt}
              onStartOwnCv={() => {
                setSharedReport(null);
                window.history.replaceState({}, document.title, window.location.pathname);
                setActiveView('import');
              }}
            />
          ) : null
        ) : authChecking ? (
          <div className="max-w-md mx-auto px-4 py-20 flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-text)]" />
            <p className="text-xs font-semibold text-[var(--text-secondary)]">
              {isEn ? 'Restoring your EVOLYS session...' : 'Restauration de votre session EVOLYS...'}
            </p>
          </div>
        ) : !currentUser ? (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-12 space-y-6">
            <div className="text-center max-w-2xl mx-auto space-y-2.5">
              <div className="flex justify-center">
                <EvolysEmblem
                  size={52}
                  mood="happy"
                  seasonalEvent={activeSeasonalEvent}
                />
              </div>
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent-text)]">
                {isEn
                  ? 'EVOLYS · 3-Day Free Trial · Personal $0.99/mo · Business $2.99/mo'
                  : 'EVOLYS · 3 jours gratuits · Personnel 0,99 $/mois · Business 2,99 $/mois'}
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                {isEn
                  ? 'Sign in or create your account to access EVOLYS'
                  : 'Créez votre compte pour accéder à l’application EVOLYS'}
              </h1>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                {isEn
                  ? 'Your CVs, ATS audits, and tailored local applications stay saved safely on your device and account.'
                  : 'Vos CV, audits ATS, exports PDF et offres locales ciblées restent enregistrés sur votre compte même après fermeture de l’app.'}
              </p>
              {publicStats.registeredUsersCount > 0 && (
                <p className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs font-bold font-mono-tabular text-[var(--text-primary)]">
                  <Users className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  {isEn
                    ? `${publicStats.registeredUsersCount} registered members on EVOLYS`
                    : `${publicStats.registeredUsersCount} inscrits sur la plateforme EVOLYS`}
                </p>
              )}
            </div>

            {activeSeasonalEvent && (
              <SeasonalDoodleBanner
                event={activeSeasonalEvent}
                language={language}
                onCelebrate={() => setSeasonalBurstTick((n) => n + 1)}
                forceShowTick={seasonalBannerForceTick}
              />
            )}

            {accountStatusNotice && (
              <div
                role="alert"
                className="max-w-xl mx-auto p-4 rounded-2xl border text-xs sm:text-sm font-medium flex items-start gap-2.5"
                style={{
                  backgroundColor: 'var(--status-err-bg)',
                  color: 'var(--status-err)',
                  borderColor: 'var(--status-err)',
                }}
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{accountStatusNotice}</span>
              </div>
            )}

            <AuthBillingModal
              isOpen
              embedded
              initialTab="account"
              initialPlanChoice={authBillingPlanChoice}
              language={language}
              currentUser={null}
              defaultLocality={userLocality}
              onClose={() => {}}
              onOtpLoginSuccess={handleOtpLoginSuccess}
              onPlanActivated={handlePlanActivated}
              onLogout={handleLogout}
            />
          </div>
        ) : (
          <>
            {activeSeasonalEvent && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3">
                <SeasonalDoodleBanner
                  event={activeSeasonalEvent}
                  language={language}
                  onCelebrate={() => setSeasonalBurstTick((n) => n + 1)}
                  forceShowTick={seasonalBannerForceTick}
                />
              </div>
            )}
            {notifPermission === 'default' && !notifPromptDismissed && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3">
                <div className="p-3.5 tg-group flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
                    <Bell className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                    {isEn
                      ? 'Enable smart alerts to receive interview & application updates even outside EVOLYS and offline.'
                      : 'Activez les notifications pour recevoir vos alertes entretiens et suivis même hors de l’application et hors ligne.'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const perm = await requestBrowserNotificationPermission(otpBearerToken);
                        setNotifPermission(perm);
                        if (perm === 'granted') {
                          void showBrowserPushNotification(
                            isEn ? 'EVOLYS Alerts Enabled' : 'Alertes EVOLYS activées',
                            isEn
                              ? 'You will now receive job & interview alerts even outside the app and upon reconnection.'
                              : 'Vous recevrez désormais vos alertes offres et entretiens même hors de l’application et dès le retour du réseau.',
                            { tag: 'evolys_push_ready', actionView: 'applications' }
                          );
                        }
                      }}
                      className="min-h-[32px] px-3 py-1 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {isEn ? 'Enable Alerts' : 'Activer'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifPromptDismissed(true);
                        try {
                          localStorage.setItem(STORAGE_NOTIF_PROMPT_DISMISSED_KEY, '1');
                        } catch {
                          // Ignore storage error
                        }
                      }}
                      className="px-2 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer font-medium"
                    >
                      {isEn ? 'Later' : 'Plus tard'}
                    </button>
                  </div>
                </div>
              </div>
            )}
            {currentUser && !currentUser.totpEnabled && !twoFactorPromptDismissed && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3">
                <div className="p-3.5 tg-group flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
                    <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                    {isEn
                      ? 'Protect your account for free: link an Authenticator app (2FA) so you can reset your password anytime.'
                      : 'Sécurisez votre compte gratuitement : activez la 2FA (Google/Microsoft Authenticator) pour récupérer votre mot de passe en cas d’oubli.'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthModalTab('account');
                        setAuthModalOpen(true);
                      }}
                      className="min-h-[32px] px-3 py-1 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {isEn ? 'Enable 2FA' : 'Activer la 2FA'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTwoFactorPromptDismissed(true);
                        try {
                          localStorage.setItem('evolys_2fa_prompt_dismissed_v1', '1');
                        } catch {
                          // Ignore storage error
                        }
                      }}
                      className="px-2 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer font-medium"
                    >
                      {isEn ? 'Later' : 'Plus tard'}
                    </button>
                  </div>
                </div>
              </div>
            )}
            {currentUser.accountStatus === 'warned' && currentUser.lastWarningMessage && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
                <div
                  role="alert"
                  className="p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{
                    backgroundColor: 'var(--status-warn-bg)',
                    color: 'var(--status-warn)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <span className="inline-flex items-center gap-2 font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {currentUser.lastWarningMessage}
                  </span>
                  <button
                    type="button"
                    onClick={() => openBillingForPlan('business')}
                    className="min-h-[34px] px-3.5 py-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.98] text-white font-semibold cursor-pointer whitespace-nowrap transition-all"
                  >
                    {isEn ? 'Upgrade to Business ($2.99/mo)' : 'Passer au compte Business (2,99 $)'}
                  </button>
                </div>
              </div>
            )}
            {paymentReturnNotice && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
                <div
                  role="status"
                  className="p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{
                    backgroundColor: 'var(--status-ok-bg)',
                    color: 'var(--status-ok)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <span className="inline-flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {paymentReturnNotice}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPaymentReturnNotice(null)}
                    className="font-bold opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              </div>
            )}
            {cvMismatchNotice && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
                <div className="p-3.5 rounded-2xl bg-[var(--accent-soft)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
                    <Lock className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                    {cvMismatchNotice}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setProfileModalOpen(true)}
                      className="font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      {isEn ? 'Edit my profile' : 'Modifier mon profil'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCvMismatchNotice(null)}
                      className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                </div>
              </div>
            )}

            {subscriptionExpired && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
                <div
                  role="alert"
                  className="p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm"
                  style={{
                    backgroundColor: 'var(--status-err-bg)',
                    color: 'var(--status-err)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">
                        {isEn
                          ? 'Your 3-day free trial has expired'
                          : 'Votre essai gratuit de 3 jours est terminé'}
                      </p>
                      <p className="text-xs opacity-90 mt-0.5">
                        {isEn
                          ? 'Your CVs and applied/shortlisted offers remain safely saved. Activate Personal ($0.99/mo) or Business ($2.99/mo) to continue.'
                          : 'Vos CV et vos offres postulées/retenues restent enregistrés. Activez le forfait Personnel (0,99 $/mois) ou Business (2,99 $/mois) pour continuer.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {activeView !== 'boutique' && (
                      <button
                        type="button"
                        onClick={() => navigateToView('boutique')}
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-hairline)] font-semibold text-xs cursor-pointer"
                      >
                        <ShoppingBag className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                        <span>{isEn ? 'EVOLYS Boutique' : 'Boutique EVOLYS'}</span>
                      </button>
                    )}
                    {activeView !== 'applications' && (
                      <button
                        type="button"
                        onClick={() => navigateToView('applications')}
                        className="min-h-[34px] px-3 py-1.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-hairline)] font-semibold text-xs cursor-pointer"
                      >
                        {isEn ? 'My Applications' : 'Mes candidatures'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openBillingForPlan('standard')}
                      className="min-h-[34px] px-4 py-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold text-xs cursor-pointer"
                    >
                      {isEn ? 'Activate Plan' : 'Activer mon abonnement'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {subscriptionExpired &&
            !['applications', 'missions', 'settings', 'boutique', 'admin'].includes(activeView) ? (
              <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
                <div className="tg-group p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[var(--status-err)]">
                      {isEn ? 'Subscription Required' : 'Abonnement requis'}
                    </p>
                    <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
                      {isEn
                        ? 'Your 3-day free trial has ended'
                        : 'Votre période d’essai gratuit de 3 jours est terminée'}
                    </h1>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                      {isEn
                        ? 'Choose a plan below via Paystack (Card or Mobile Money) or complete a Promo Mission to unlock 1 free month.'
                        : 'Choisissez votre forfait ci-dessous via Paystack (Carte ou Mobile Money) ou complétez une Mission EVOLYS pour gagner +1 mois gratuit.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => navigateToView('boutique')}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                    >
                      <ShoppingBag className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      <span>{isEn ? 'EVOLYS Boutique' : 'Boutique EVOLYS'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToView('applications')}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                    >
                      {isEn ? 'Applied & Shortlisted' : 'Offres postulées & retenues'}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToView('missions')}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent-text)] cursor-pointer"
                    >
                      {isEn ? '+1 Free Month Mission' : '+1 mois gratuit (Missions)'}
                    </button>
                  </div>
                </div>

                <AuthBillingModal
                  isOpen
                  embedded
                  initialTab="billing"
                  initialPlanChoice={authBillingPlanChoice}
                  language={language}
                  currentUser={currentUser}
                  bearerToken={otpBearerToken}
                  defaultLocality={userLocality}
                  onClose={() => {}}
                  onOtpLoginSuccess={handleOtpLoginSuccess}
                  onProfileUpdated={handleProfileUpdated}
                  onPlanActivated={handlePlanActivated}
                  onLogout={handleLogout}
                />
              </div>
            ) : (
              <>
                {activeView === 'import' && (
                  <ImportLanding
                    key={`import-${currentUser.uid}`}
                    language={language}
                    targetRole={targetRole}
                    onTargetRoleChange={setTargetRole}
                    isAnalyzing={isAnalyzing}
                    error={analyzeError}
                    onAnalyzeFile={handleAnalyzeFile}
                    onAnalyzeText={handleAnalyzeText}
                    onCreateCvFromScratch={handleCreateCvFromScratch}
                    onCreateFromVoice={handleCreateFromVoice}
                    voiceTranscript={lastVoiceTranscript}
                    history={history}
                    onSelectHistory={handleSelectHistory}
                    currentUser={currentUser}
                    redeemedLinkedInProfile={linkedInRedirectProfile}
                    isBusinessUpgradeRequired={analyzeNeedsBusiness}
                    onOpenBusinessUpgrade={() => openBillingForPlan('business')}
                    applications={applications}
                    onOpenApplications={() => navigateToView('applications')}
                  />
                )}

                {activeView === 'analysis' && currentAnalysis && (
                  <AnalysisDashboard
                    key={`analysis-${currentUser.uid}`}
                    analysis={currentAnalysis}
                    targetRole={targetRole}
                    onUpdateTargetRole={setTargetRole}
                    onReanalyzeWithRole={handleReanalyzeWithRole}
                    onInsertKeywordToCv={handleInsertKeywordToCv}
                    onReplaceCv={() => navigateToView('import')}
                    onOpenTool={handleOpenTool}
                    language={language}
                    isReanalyzing={isAnalyzing}
                    applications={applications}
                    onOpenApplications={() => navigateToView('applications')}
                  />
                )}

                {activeView === 'recreate' && currentAnalysis && (
                  <CvRecreatorStudio
                    key={`recreate-${currentUser.uid}`}
                    analysis={currentAnalysis}
                    recreatedResult={currentRecreated}
                    onRecreatedSaved={handleRecreatedSaved}
                    targetRole={targetRole}
                    language={language}
                    initialTab={recreateTab}
                    onBackToAnalysis={() => goBackView()}
                    redeemedLinkedInProfile={linkedInRedirectProfile}
                    onOpenBusinessUpgrade={() => openBillingForPlan('business')}
                  />
                )}

                {activeView === 'tools' && currentAnalysis && (
                  <OfferAndToolsStudio
                    key={`tools-${currentUser.uid}`}
                    analysis={currentAnalysis}
                    activeStructuredCv={activeStructuredCv || currentAnalysis.structuredCv}
                    cvTextForTools={cvTextForTools}
                    targetRole={targetRole}
                    userLocality={userLocality}
                    onUserLocalityChange={setUserLocality}
                    language={language}
                    initialTab={offerToolTab}
                    gmailAccessToken={gmailAccessToken}
                    connectedEmail={currentUser?.email}
                    onConnectGmail={handleConnectGmail}
                    onApplyTailoredCv={handleApplyTailoredCv}
                    onBackToAnalysis={() => goBackView()}
                    applications={applications}
                    onSaveApplication={handleAddApplication}
                    onUpdateApplicationStatus={handleUpdateApplicationStatus}
                    onOpenApplications={() => navigateToView('applications')}
                    bearerToken={otpBearerToken}
                    onEasyApplySuccess={(createdApp, meta) => {
                      setApplications((prev) => mergeApplicationsMonotonic(prev, [createdApp]));
                      const notif = meta?.notification;
                      if (notif?.id) {
                        deletedNotifIdsRef.current.delete(notif.id);
                        setNotifications((prev) => [
                          notif,
                          ...prev.filter((n) => n.id !== notif.id),
                        ]);
                        if (!seenNotifIdsRef.current.has(notif.id)) {
                          seenNotifIdsRef.current.add(notif.id);
                          persistSeenNotifIds();
                          void showBrowserPushNotification(notif.title, notif.body, {
                            tag: `evolys-notif-${notif.id}`,
                            actionView: notif.actionView || 'applications',
                          });
                        }
                      }
                      void refreshNotifications(false);
                    }}
                    onOpenBusinessUpgrade={() => openBillingForPlan('business')}
                  />
                )}

                {activeView === 'academy' && (
                  <SkillAcademyView
                    key={`academy-${currentUser.uid}`}
                    language={language}
                    bearerToken={otpBearerToken}
                    analysis={currentAnalysis}
                    targetRole={targetRole}
                    learnerName={
                      `${currentUser.firstName} ${currentUser.lastName}`.trim() ||
                      currentAnalysis?.structuredCv.fullName ||
                      ''
                    }
                    userId={currentUser.uid}
                    isAdmin={Boolean(currentUser.isAdmin)}
                  />
                )}

                {activeView === 'scholarships' && (
                  <ScholarshipsView
                    key={`scholarships-${currentUser.uid}`}
                    language={language}
                    bearerToken={otpBearerToken}
                    cvText={cvTextForTools}
                    targetRole={targetRole}
                    userLocality={userLocality}
                    onOpenBilling={() => openBillingForPlan('standard')}
                  />
                )}

                {activeView === 'freelance' && (
                  <FreelanceHubView
                    key={`freelance-${currentUser.uid}`}
                    language={language}
                    bearerToken={otpBearerToken}
                    currentUser={currentUser}
                    activeStructuredCv={activeStructuredCv || null}
                    targetRole={targetRole}
                    userLocality={userLocality}
                    refreshTick={freelanceRefreshTick}
                    onOpenBilling={() => openBillingForPlan('standard')}
                  />
                )}

                {activeView === 'business' && (
                  <BusinessWorkspaceView
                    key={`business-${currentUser.uid}`}
                    language={language}
                    currentUser={currentUser}
                    bearerToken={otpBearerToken}
                    currentActiveCv={activeStructuredCv || null}
                    currentActiveAtsScore={currentAnalysis?.formatScore}
                    onOpenBusinessBilling={() => openBillingForPlan('business')}
                    onLoadClientIntoStudio={(client: BusinessClientRecord) => {
                      const textFromClient =
                        (client.extractedText || '').trim().length >= 20
                          ? client.extractedText!.trim()
                          : formatStructuredCvAsText(client.cvData);
                      if (client.targetRole) setTargetRole(client.targetRole);
                      void handleAnalyzeText(
                        textFromClient,
                        `${(client.clientName || 'Client').replace(/\s+/g, '_')}_CV.txt`
                      );
                    }}
                  />
                )}
              </>
            )}

            {activeView === 'applications' && (
              <ApplicationsTracker
                key={`apps-${currentUser.uid}`}
                applications={applications}
                onAddApplication={handleAddApplication}
                onUpdateStatus={handleUpdateApplicationStatus}
                onDeleteApplication={handleDeleteApplication}
                defaultCandidateName={currentAnalysis?.structuredCv.fullName || ''}
                defaultJobTitle={targetRole}
                defaultAtsScore={currentAnalysis?.formatScore || 0}
                language={language}
              />
            )}

            {activeView === 'drafts' && (
              <AutoDraftsView
                key={`drafts-${currentUser.uid}`}
                bearerToken={otpBearerToken}
                language={language}
                defaultCity={userLocality}
                defaultTargetRole={targetRole}
                hasOriginalCv={Boolean(currentAnalysis || history.length > 0)}
                onOpenImportCv={() => navigateToView('import')}
                onDraftApproved={({ createdCvCopy, createdApplication }) => {
                  if (createdCvCopy) {
                    setHistory((prev) => [
                      createdCvCopy,
                      ...prev.filter((item) => item.id !== createdCvCopy.id),
                    ]);
                  }
                  if (createdApplication) {
                    setApplications((prev) =>
                      mergeApplicationsMonotonic(prev, [createdApplication])
                    );
                  }
                  void fetchAutoDraftsRequest(otpBearerToken)
                    .then((res) => setPendingDraftsCount(res?.counts?.pending || 0))
                    .catch(() => {});
                  void refreshNotifications(true);
                }}
              />
            )}

            {activeView === 'missions' && (
              <PromoTasksHub
                key={`missions-${currentUser.uid}`}
                language={language}
                bearerToken={otpBearerToken}
                currentUser={currentUser}
                onAccountExtended={() => {
                  void getMeRequest(otpBearerToken)
                    .then((res) => {
                      if (res?.user) setCurrentUser(res.user);
                    })
                    .catch(() => {});
                }}
              />
            )}

            {activeView === 'boutique' && (
              <BoutiqueView
                key={`boutique-${currentUser.uid}`}
                language={language}
                bearerToken={otpBearerToken}
                isSubscriptionExpired={subscriptionExpired}
                pendingCheckoutSessionId={pendingBoutiqueSessionId}
                pendingTransactionId={pendingBoutiqueTxId}
                onClearPendingSession={() => {
                  setPendingBoutiqueSessionId(null);
                  setPendingBoutiqueTxId(null);
                }}
              />
            )}

            {activeView === 'settings' && (
              <SettingsView
                key={`settings-${currentUser.uid}`}
                language={language}
                onLanguageChange={setLanguage}
                themeMode={themeMode}
                onThemeModeChange={setThemeMode}
                seasonalMode={seasonalMode}
                onSeasonalModeChange={setSeasonalMode}
                seasonalPreviewId={seasonalPreviewId}
                onSeasonalPreviewChange={setSeasonalPreviewId}
                targetRole={targetRole}
                onTargetRoleChange={setTargetRole}
                userLocality={userLocality}
                onUserLocalityChange={setUserLocality}
                currentUser={currentUser}
                bearerToken={otpBearerToken}
                gmailConnected={Boolean(gmailAccessToken || currentUser.gmailAppConnected)}
                onProfileUpdated={(updated) => handleProfileUpdated(updated)}
                onOpenAccountModal={(tab) => openAccountModal(tab)}
                onOpenProfileModal={() => setProfileModalOpen(true)}
                onOpenBusiness={() => navigateToView('business')}
                onOpenBoutique={() => navigateToView('boutique')}
                onOpenMissions={() => navigateToView('missions')}
                onOpenAdmin={currentUser.isAdmin ? () => navigateToView('admin') : undefined}
                onOpenApplications={() => navigateToView('applications')}
                onOpenGuide={() => setOnboardingOpen(true)}
                applicationsCount={applications.length}
                historyCount={history.length}
                onClearLocalData={handleClearLocalData}
              />
            )}

            {activeView === 'admin' && currentUser.isAdmin && (
              <AdminDashboard
                key={`admin-${currentUser.uid}`}
                language={language}
                bearerToken={otpBearerToken}
                currentUser={currentUser}
                gmailAccessToken={gmailAccessToken}
                onConnectGmail={handleConnectGmail}
                onRefreshNotifications={() => void refreshNotifications(false)}
                refreshTick={adminRefreshTick}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Floating Liquid Glass Pill Dock (<768px) — exact ani1 sliding bubble & tactile icon animations */}
      {currentUser && !recruiterFeedbackToken && !sharedReport && !sharedLoading && !sharedError && (
        <>
          {(() => {
            const dockTabs = [
              {
                id: 'analysis' as const,
                kind: 'cv' as const,
                animClass: 'animate-ani1-pop',
                label: isEn ? 'CV' : 'CV & Offres',
                badge: 0,
                active:
                  !mobileDrawerOpen &&
                  (activeView === 'analysis' ||
                    activeView === 'import' ||
                    activeView === 'recreate' ||
                    activeView === 'tools'),
                onClick: () => {
                  triggerNavIconAnim('mob_cv');
                  setMobileDrawerOpen(false);
                  if (currentAnalysis || history.length > 0) {
                    openCvDependentView('analysis');
                  } else {
                    navigateToView('import');
                  }
                },
              },
              {
                id: 'applications' as const,
                kind: 'results' as const,
                animClass: 'animate-ani1-wiggle',
                label: isEn ? 'Results' : 'Résultats',
                badge: applications.length,
                active: !mobileDrawerOpen && activeView === 'applications',
                onClick: () => {
                  triggerNavIconAnim('mob_results');
                  setMobileDrawerOpen(false);
                  navigateToView('applications');
                },
              },
              {
                id: 'academy' as const,
                kind: 'academy' as const,
                animClass: 'animate-ani1-bounce',
                label: isEn ? 'Training' : 'Formation',
                badge: 0,
                active: !mobileDrawerOpen && activeView === 'academy',
                onClick: () => {
                  triggerNavIconAnim('mob_academy');
                  setMobileDrawerOpen(false);
                  navigateToView('academy');
                },
              },
              {
                id: 'menu' as const,
                kind: 'menu' as const,
                animClass: 'animate-ani1-gear',
                label: isEn ? 'Menu' : 'Menu',
                badge: pendingDraftsCount,
                active:
                  mobileDrawerOpen ||
                  activeView === 'scholarships' ||
                  activeView === 'freelance' ||
                  activeView === 'drafts' ||
                  activeView === 'missions' ||
                  activeView === 'boutique' ||
                  activeView === 'business' ||
                  activeView === 'settings' ||
                  activeView === 'admin',
                onClick: () => {
                  triggerNavIconAnim('mob_menu');
                  setMobileDrawerOpen((o) => !o);
                },
              },
            ];
            const activeIdx = Math.max(
              0,
              dockTabs.findIndex((t) => t.active)
            );
            return (
              <nav
                aria-label={isEn ? 'Mobile Tab Bar' : 'Barre d’onglets'}
                className="md:hidden fixed bottom-3 left-3 right-3 z-40 mx-auto max-w-md tg-dock rounded-full p-1 safe-bottom-nav"
              >
                <div className="relative grid grid-cols-4 items-center">
                  {/* Sliding Liquid Highlight Bubble (exact ani1 gliding pill) */}
                  <div
                    aria-hidden="true"
                    className="ani1-dock-pill absolute top-0 bottom-0 left-0 w-1/4 rounded-full pointer-events-none"
                    style={{
                      transform: `translate3d(${activeIdx * 100}%, 0, 0)`,
                    }}
                  />
                  {dockTabs.map((tab) => {
                    const tickKey = `mob_${tab.id === 'analysis' ? 'cv' : tab.id === 'applications' ? 'results' : tab.id}`;
                    const tick = navAnimTick[tickKey] || 0;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={tab.onClick}
                        className={`relative z-10 min-w-0 min-h-[50px] flex flex-col items-center justify-center gap-0.5 px-1.5 py-1 rounded-full text-[10px] font-semibold transition-all active:scale-[0.92] whitespace-nowrap cursor-pointer select-none ${
                          tab.active
                            ? 'text-[var(--accent-text)]'
                            : 'text-[var(--text-primary)]/85 hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="relative flex items-center justify-center">
                          <span
                            key={`${tab.id}-${tick}`}
                            className={tick > 0 ? `inline-flex ${tab.animClass}` : 'inline-flex'}
                          >
                            <Ani1NavGlyph
                              kind={tab.kind}
                              active={tab.active}
                              className="w-[21px] h-[21px]"
                            />
                          </span>
                          {tab.badge > 0 && (
                            <span className="ani1-nav-badge absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full text-[9.5px] font-bold font-mono-tabular flex items-center justify-center leading-none">
                              {tab.badge > 99 ? '99+' : tab.badge}
                            </span>
                          )}
                        </div>
                        <span className="truncate max-w-full tracking-tight">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </nav>
            );
          })()}

          {mobileDrawerOpen && (
            <div
              onClick={() => setMobileDrawerOpen(false)}
              className="md:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/50 backdrop-blur-xs"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="tg-glass-sheet border-t border-[var(--border-hairline)] rounded-t-[28px] px-4 pt-3 pb-8 space-y-4 max-h-[86dvh] overflow-y-auto safe-bottom-nav animate-evolys-enter"
              >
                <div className="w-10 h-1 rounded-full bg-[var(--text-tertiary)]/35 mx-auto" />
                <div className="flex items-center justify-between px-1">
                  <p className="text-base font-bold text-[var(--text-primary)]">
                    {isEn ? 'EVOLYS Menu' : 'Menu EVOLYS'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setMobileDrawerOpen(false)}
                    className="w-8 h-8 rounded-full bg-[var(--bg-elevated)] inline-flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {currentUser.isAdmin && (
                  <div className="tg-group overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        navigateToView('admin');
                        setMobileDrawerOpen(false);
                      }}
                      className="tg-row-btn"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <EvolysSquircleIcon variant="shield" tone="blue" size="sm" />
                        <div className="text-left min-w-0">
                          <span className="block text-sm font-bold text-[var(--accent-text)] truncate">
                            Console Admin EVOLYS
                          </span>
                          <span className="block text-[11px] text-[var(--text-secondary)] truncate">
                            {isEn
                              ? 'Users, SMTP, Vault, Push, Boutique & Academy'
                              : 'Utilisateurs, SMTP, Coffre, Push, Boutique & Academy'}
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                    </button>
                  </div>
                )}

                {/* Group 1: Outils CV & IA (exact ani2 squircle gradient badges) */}
                <div className="tg-group overflow-hidden divide-y divide-[var(--border-hairline)]">
                  {[
                    {
                      id: 'recreate' as const,
                      label: isEn ? 'Recreate CV & PDF Export' : 'Recréer CV & Export PDF',
                      variant: 'cv' as const,
                      tone: 'blue' as const,
                      run: () => openCvDependentView('recreate', { recreateTab: 'recreate' }),
                    },
                    {
                      id: 'tools' as const,
                      label: isEn ? 'Local Job Feed & Cover Letter' : 'Offres locales & Lettre',
                      variant: 'sliders' as const,
                      tone: 'green' as const,
                      run: () => openCvDependentView('tools', { offerTab: 'job-feed' }),
                    },
                    {
                      id: 'drafts' as const,
                      label: isEn ? 'Auto-Apply AI Drafts' : 'Mes Brouillons IA',
                      variant: 'bookmark' as const,
                      tone: 'indigo' as const,
                      badge: pendingDraftsCount > 0 ? String(pendingDraftsCount) : undefined,
                      run: () => navigateToView('drafts'),
                    },
                    {
                      id: 'scholarships' as const,
                      label: isEn ? 'Scholarships & Simulator' : 'Bourses & Simulateur',
                      variant: 'award' as const,
                      tone: 'azure' as const,
                      run: () => navigateToView('scholarships'),
                    },
                    {
                      id: 'freelance' as const,
                      label: isEn ? 'Freelance & Short Missions' : 'Freelance & Missions',
                      variant: 'laptop' as const,
                      tone: 'cyan' as const,
                      run: () => navigateToView('freelance'),
                    },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        item.run();
                        setMobileDrawerOpen(false);
                      }}
                      className="tg-row-btn"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <EvolysSquircleIcon variant={item.variant} tone={item.tone} size="sm" />
                        <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                          {item.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {'badge' in item && item.badge && (
                          <span className="px-2 py-0.5 rounded-full ani1-nav-badge text-[11px] font-bold font-mono-tabular">
                            {item.badge}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)]" />
                      </div>
                    </button>
                  ))}
                </div>

                {/* Group 2: Services, Forfaits & Réglages (exact ani2 squircle gradient badges) */}
                <div className="tg-group overflow-hidden divide-y divide-[var(--border-hairline)]">
                  {[
                    {
                      id: 'missions' as const,
                      label: isEn ? 'Promo Missions (+1 Free Month)' : 'Missions (+1 mois gratuit)',
                      variant: 'gift' as const,
                      tone: 'amber' as const,
                      run: () => navigateToView('missions'),
                    },
                    {
                      id: 'boutique' as const,
                      label: isEn ? 'EVOLYS Boutique' : 'Boutique EVOLYS',
                      variant: 'shop' as const,
                      tone: 'azure' as const,
                      run: () => navigateToView('boutique'),
                    },
                    {
                      id: 'business' as const,
                      label: isEn ? 'Business Agency ($2.99/mo)' : 'Espace Business (2,99 $)',
                      variant: 'building' as const,
                      tone: 'purple' as const,
                      run: () => navigateToView('business'),
                    },
                    {
                      id: 'billing' as const,
                      label: isEn ? 'Plans & Subscription' : 'Forfaits & Abonnement',
                      variant: 'check' as const,
                      tone: 'pink' as const,
                      run: () =>
                        openBillingForPlan(
                          currentUser.plan === 'business' || currentUser.plan === 'premium'
                            ? 'business'
                            : 'standard'
                        ),
                    },
                    {
                      id: 'settings' as const,
                      label: isEn ? 'Settings & Account' : 'Paramètres & Compte',
                      variant: 'settings' as const,
                      tone: 'slate' as const,
                      run: () => navigateToView('settings'),
                    },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        item.run();
                        setMobileDrawerOpen(false);
                      }}
                      className="tg-row-btn"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <EvolysSquircleIcon variant={item.variant} tone={item.tone} size="sm" />
                        <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                          {item.label}
                        </span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {currentUser && (
        <ProfileEditorModal
          key={`profile-${currentUser.uid}`}
          isOpen={profileModalOpen}
          language={language}
          currentUser={currentUser}
          bearerToken={otpBearerToken}
          latestCv={activeStructuredCv || null}
          onClose={() => setProfileModalOpen(false)}
          onProfileUpdated={handleProfileUpdated}
        />
      )}

      {/* Account, Trial & Payment Modal */}
      <AuthBillingModal
        key={`auth-${currentUser?.uid || 'guest'}`}
        isOpen={authModalOpen}
        initialTab={authModalTab}
        initialPlanChoice={authBillingPlanChoice}
        language={language}
        currentUser={currentUser}
        bearerToken={otpBearerToken}
        defaultLocality={userLocality}
        onClose={() => setAuthModalOpen(false)}
        onOtpLoginSuccess={handleOtpLoginSuccess}
        onProfileUpdated={handleProfileUpdated}
        onPlanActivated={handlePlanActivated}
        onLogout={handleLogout}
      />

      {/* Interactive Post-Signup Tutorial Modal */}
      <OnboardingGuideModal
        isOpen={onboardingOpen}
        language={language}
        userName={currentUser?.firstName}
        onClose={() => {
          setOnboardingOpen(false);
          if (currentUser) {
            try {
              localStorage.setItem(`evolys_onboarding_seen_${currentUser.uid}`, '1');
            } catch {
              // Ignore storage limits
            }
          }
        }}
      />

      {/* Desktop Footer (hidden on mobile app view) */}
      <footer className="hidden md:block border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] py-5 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
          <p>
            EVOLYS · {isEn ? 'Building Tomorrow’s Skills' : 'Construire les compétences de demain'} ·{' '}
            {isEn
              ? 'Training · Employability · Digital Solutions'
              : 'Formation · Employabilité · Solutions Numériques'}
          </p>
          <p>
            {isEn
              ? 'EVOLYS Employability Suite — 3-day free trial, Personal $0.99/mo & Business $2.99/mo'
              : 'EVOLYS Employabilité — 3j gratuits, Personnel 0,99 $/mois & Business 2,99 $/mois'}
          </p>
        </div>
      </footer>
    </div>
  );
}
