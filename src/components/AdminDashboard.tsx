import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Bell,
  BookOpen,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileBarChart2,
  FileText,
  Gift,
  Globe,
  GraduationCap,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MapPin,
  PauseCircle,
  PenLine,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { EvolysSquircleIcon } from './EvolysSquircleIcon';
import {
  AdminActivityLogEntry,
  AdminMailProvider,
  AdminOverviewPayload,
  AdminUserOverview,
  AppLanguage,
  BoutiqueProductCategory,
  BoutiqueProductImageKey,
  CompanyContact,
  ContactUserInteraction,
  NotificationCategory,
  RelayApplicationRecord,
  RelayApplicationStatus,
  SmartNotification,
  UserAccountProfile,
} from '../types';
import {
  adminAddBoutiqueProductRequest,
  adminAddCompanyContactRequest,
  adminCloudExportStoreRequest,
  adminCloudRestoreStoreRequest,
  adminCreateNotificationRequest,
  adminDeleteBoutiqueProductRequest,
  adminDeleteMailConfigRequest,
  adminDeleteUserPermanentlyRequest,
  adminDismissAbuseIncidentRequest,
  adminDispatchApplicationRequest,
  adminDraftNewsletterAiRequest,
  adminFindRelayEmailRequest,
  adminGenerateRecoveryCodeRequest,
  adminLogCompanyNewsletterRequest,
  adminNotifyCandidateRequest,
  adminReviewPromoTaskRequest,
  adminSaveMailConfigRequest,
  adminSendUserNewsletterRequest,
  adminTestMailConfigRequest,
  adminToggleAutoDispatchRequest,
  adminUpdateUserPlanRequest,
  adminWarnUserRequest,
  deleteAcademyDocumentRequest,
  deleteCommunityCourseRequest,
  fetchAdminOverviewRequest,
  generateAcademyCourseRequest,
  sanitizeHttpUrl,
  triggerDailyAutoApplyCronRequest,
  uploadAcademyDocumentRequest,
} from '../utils/api';
import {
  auth,
  canRunAdminFirestoreRealtime,
  connectAdminGoogleSync,
  deleteFirestoreUserByAdmin,
  FIRESTORE_PRICING_URL,
  FIRESTORE_QUOTA_UPGRADE_URL,
  isFirebaseCloudEnabled,
  isFirestoreWriteQuotaExhausted,
  listAllFirestoreUsersForAdmin,
  loadAdminCloudBackupFromFirestore,
  saveLiveContactToFirestore,
  subscribeAdminCloudBackup,
  subscribeFirestoreUsersForAdmin,
  subscribeLiveContactsForAdmin,
  subscribeLiveRelaysForAdmin,
  syncAdminCloudBackupToFirestore,
  updateLiveRelayInFirestore,
} from '../firebase';
import {
  buildThreeRelayPdfAttachments,
  exportAdminDossierToPdf,
  exportCoverLetterToPdf,
  exportCvToPdf,
} from '../utils/pdfExport';
import { sendApplicationViaGmail } from '../utils/gmail';

interface AdminDashboardProps {
  language: AppLanguage;
  bearerToken: string | null;
  currentUser: UserAccountProfile;
  gmailAccessToken: string | null;
  onConnectGmail: () => Promise<void>;
  onRefreshNotifications?: () => void;
  refreshTick?: number;
}

type AdminSectionTab =
  | 'applications'
  | 'users'
  | 'contacts'
  | 'notifications'
  | 'moderation'
  | 'newsletter'
  | 'missions'
  | 'boutique'
  | 'academy';

function formatCountdown(scheduledSendAt: string, nowMs: number): string {
  const diff = new Date(scheduledSendAt).getTime() - nowMs;
  if (diff <= 0) return 'En attente d’e-mail RH ou SMTP actif';
  const totalSec = Math.floor(diff / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins} min ${String(secs).padStart(2, '0')} s`;
}

const ADMIN_OVERVIEW_CACHE_PREFIX = 'evolys_admin_overview_cache_v2_';

function readCachedAdminOverview(uid?: string): AdminOverviewPayload | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(`${ADMIN_OVERVIEW_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdminOverviewPayload;
    if (!parsed || !Array.isArray(parsed.users) || !Array.isArray(parsed.relayApplications)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedAdminOverview(uid: string | undefined, ov: AdminOverviewPayload): void {
  if (!uid) return;
  try {
    localStorage.setItem(`${ADMIN_OVERVIEW_CACHE_PREFIX}${uid}`, JSON.stringify(ov));
  } catch {
    // Ignore storage quota issues
  }
}

const PLAN_PRIORITY: Record<string, number> = {
  trial: 0,
  standard: 1,
  business: 2,
  premium: 3,
};

const SUB_PRIORITY: Record<string, number> = {
  expired: 0,
  trialing: 1,
  canceled: 1,
  active: 2,
};

const RELAY_STATUS_PRIORITY: Record<RelayApplicationStatus, number> = {
  queued_10m: 0,
  sent_to_company: 1,
  declined: 2,
  interview_invited: 3,
};

function mergeInteractionsList(
  a?: ContactUserInteraction[],
  b?: ContactUserInteraction[]
): ContactUserInteraction[] {
  const map = new Map<string, ContactUserInteraction>();
  for (const list of [a || [], b || []]) {
    for (const item of list) {
      if (!item || !item.uid) continue;
      const key = `${item.uid}::${item.jobTitle || ''}`;
      const prev = map.get(key);
      if (!prev || String(item.at || '').localeCompare(String(prev.at || '')) >= 0) {
        map.set(key, item);
      }
    }
  }
  return Array.from(map.values())
    .sort((x, y) => String(y.at || '').localeCompare(String(x.at || '')))
    .slice(0, 60);
}

function getContactMatchKey(c: CompanyContact): string {
  const cleanEmail = (c.email || '').trim().toLowerCase();
  if (cleanEmail && cleanEmail.includes('@')) return `email:${cleanEmail}`;
  if (c.jobUrl && c.jobUrl.trim()) return `url:${c.jobUrl.trim().toLowerCase()}`;
  const compSlug = (c.companyName || 'entreprise').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const titleSlug = (c.lastJobTitle || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 36);
  return titleSlug ? `comp:${compSlug}:${titleSlug}` : `id:${c.id}`;
}

function mergeTwoContacts(existing: CompanyContact, incoming: CompanyContact): CompanyContact {
  return {
    ...existing,
    email: incoming.email && incoming.email.includes('@') ? incoming.email : existing.email,
    phone: incoming.phone || existing.phone,
    contactInfo: incoming.contactInfo || existing.contactInfo,
    companyName:
      existing.companyName && existing.companyName !== 'Entreprise'
        ? existing.companyName
        : incoming.companyName,
    lastJobTitle: incoming.lastJobTitle || existing.lastJobTitle,
    jobUrl: incoming.jobUrl || existing.jobUrl,
    locality: incoming.locality || existing.locality,
    portalSource: incoming.portalSource || existing.portalSource,
    source:
      existing.source === 'application' || incoming.source === 'application'
        ? 'application'
        : existing.source || incoming.source,
    discoveredByName: existing.discoveredByName || incoming.discoveredByName,
    discoveredByEmail: existing.discoveredByEmail || incoming.discoveredByEmail,
    viewedByUsers: mergeInteractionsList(existing.viewedByUsers, incoming.viewedByUsers),
    appliedByUsers: mergeInteractionsList(existing.appliedByUsers, incoming.appliedByUsers),
    addedAt: existing.addedAt || incoming.addedAt,
    updatedAt:
      String(incoming.updatedAt || '').localeCompare(String(existing.updatedAt || '')) >= 0
        ? incoming.updatedAt || existing.updatedAt
        : existing.updatedAt,
  };
}

function recomputeAdminStats(
  baseStats: AdminOverviewPayload['stats'],
  data: Pick<
    AdminOverviewPayload,
    | 'users'
    | 'relayApplications'
    | 'companyContacts'
    | 'abuseIncidents'
    | 'promoTasks'
    | 'boutiqueOrders'
    | 'academyDocuments'
    | 'academyCommunityCourses'
  >
): AdminOverviewPayload['stats'] {
  const totalUsers = data.users.length;
  const standardUsers = data.users.filter(
    (u) => u.plan === 'standard' && u.subscriptionStatus === 'active'
  ).length;
  const businessUsers = data.users.filter(
    (u) => (u.plan === 'business' || u.plan === 'premium') && u.subscriptionStatus === 'active'
  ).length;
  const subscribedUsers = standardUsers + businessUsers;
  const trialUsers = data.users.filter((u) => u.plan === 'trial').length;
  const nonSubscribedUsers = Math.max(0, totalUsers - subscribedUsers);
  const totalApplications = data.relayApplications.length;
  const pending10mCount = data.relayApplications.filter((r) => r.status === 'queued_10m').length;
  const sentCount = data.relayApplications.filter((r) => r.status === 'sent_to_company').length;
  const interviewCount = data.relayApplications.filter((r) => r.status === 'interview_invited').length;
  const declinedCount = data.relayApplications.filter((r) => r.status === 'declined').length;
  const companyContactsCount = data.companyContacts.length;
  const contactsWithEmailCount = data.companyContacts.filter((c) => Boolean(c.email && c.email.includes('@'))).length;
  const contactsViewedCount = data.companyContacts.filter((c) => (c.viewedByUsers?.length || 0) > 0).length;
  const contactsAppliedCount = data.companyContacts.filter((c) => (c.appliedByUsers?.length || 0) > 0).length;
  const abuseIncidentCount = (data.abuseIncidents || []).filter((i) => !i.resolved).length;
  const warnedUsersCount = data.users.filter(
    (u) => u.accountStatus === 'warned' || (u.warningCount || 0) > 0
  ).length;

  return {
    ...baseStats,
    totalUsers,
    subscribedUsers,
    standardUsers,
    businessUsers,
    trialUsers,
    nonSubscribedUsers,
    totalApplications,
    pending10mCount,
    sentCount,
    interviewCount,
    declinedCount,
    companyContactsCount,
    contactsWithEmailCount,
    contactsViewedCount,
    contactsAppliedCount,
    abuseIncidentCount,
    warnedUsersCount,
    pendingPromoTasksCount: (data.promoTasks || []).filter((p) => p.status === 'pending').length,
    boutiqueOrdersCount: (data.boutiqueOrders || []).length,
    academyDocumentsCount: (data.academyDocuments || []).length,
    academyCommunityCount: (data.academyCommunityCourses || []).length,
    estimatedMrrUsd: (standardUsers * 0.99 + businessUsers * 2.99).toFixed(2),
  };
}

function mergeById<T extends { id: string }>(baseList: T[] | undefined, incList: T[] | undefined): T[] {
  const map = new Map<string, T>();
  for (const item of baseList || []) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of incList || []) {
    if (item?.id) map.set(item.id, item);
  }
  return Array.from(map.values());
}

function isAutomatedTestUserAccount(u: { email?: string; firstName?: string; lastName?: string }): boolean {
  const em = String(u?.email || '').trim().toLowerCase();
  const fn = String(u?.firstName || '').trim().toLowerCase();
  const ln = String(u?.lastName || '').trim().toLowerCase();
  return (
    em.endsWith('@evolys.test') ||
    em.startsWith('test_compaction_') ||
    (fn === 'test' && ln === 'user' && (!em || em.includes('test')))
  );
}

function mergeAdminOverviews(
  base: AdminOverviewPayload | null,
  incoming: AdminOverviewPayload,
  guards: {
    deletedUserIds: Set<string>;
    deletedRelayIds: Set<string>;
    deletedContactKeys: Set<string>;
  }
): AdminOverviewPayload {
  if (!base) {
    const cleanUsers = incoming.users.filter(
      (u) => !guards.deletedUserIds.has(u.uid) && !isAutomatedTestUserAccount(u)
    );
    const cleanRelays = incoming.relayApplications.filter((r) => !guards.deletedRelayIds.has(r.id));
    const cleanContacts = incoming.companyContacts.filter(
      (c) => !guards.deletedContactKeys.has(getContactMatchKey(c))
    );
    return {
      ...incoming,
      users: cleanUsers,
      relayApplications: cleanRelays,
      companyContacts: cleanContacts,
      auditInfo: incoming.auditInfo
        ? {
            ...incoming.auditInfo,
            totalRegisteredExact: cleanUsers.length,
          }
        : undefined,
      stats: recomputeAdminStats(incoming.stats, {
        users: cleanUsers,
        relayApplications: cleanRelays,
        companyContacts: cleanContacts,
        abuseIncidents: incoming.abuseIncidents,
        promoTasks: incoming.promoTasks,
        boutiqueOrders: incoming.boutiqueOrders,
        academyDocuments: incoming.academyDocuments,
        academyCommunityCourses: incoming.academyCommunityCourses,
      }),
    };
  }

  // Merge Users monotonically with clean UID / email / phone deduplication
  const userMap = new Map<string, AdminUserOverview>();
  const findExistingKey = (u: AdminUserOverview): string | undefined => {
    if (userMap.has(u.uid)) return u.uid;
    const cleanEmail = String(u.email || '').trim().toLowerCase();
    const cleanPhone = String(u.phone || '').replace(/\D+/g, '');
    for (const [k, existing] of userMap.entries()) {
      const exEmail = String(existing.email || '').trim().toLowerCase();
      const exPhone = String(existing.phone || '').replace(/\D+/g, '');
      if (cleanEmail && exEmail && cleanEmail === exEmail) return k;
      if (cleanPhone.length >= 8 && exPhone.length >= 8 && cleanPhone === exPhone) return k;
    }
    return undefined;
  };
  for (const u of base.users) {
    if (!guards.deletedUserIds.has(u.uid) && !isAutomatedTestUserAccount(u)) userMap.set(u.uid, u);
  }
  for (const u of incoming.users) {
    if (guards.deletedUserIds.has(u.uid) || isAutomatedTestUserAccount(u)) continue;
    const matchKey = findExistingKey(u);
    const prev = matchKey ? userMap.get(matchKey) : undefined;
    if (!prev || !matchKey) {
      userMap.set(u.uid, u);
    } else {
      const nextPlan =
        (PLAN_PRIORITY[u.plan] ?? 0) >= (PLAN_PRIORITY[prev.plan] ?? 0) ? u.plan : prev.plan;
      const nextSub =
        (SUB_PRIORITY[u.subscriptionStatus] ?? 0) >= (SUB_PRIORITY[prev.subscriptionStatus] ?? 0)
          ? u.subscriptionStatus
          : prev.subscriptionStatus;
      userMap.set(matchKey, {
        ...prev,
        ...u,
        uid: matchKey,
        firstName: u.firstName || prev.firstName,
        lastName: u.lastName || prev.lastName,
        email: u.email || prev.email,
        phone: u.phone || prev.phone,
        photoDataUrl: u.photoDataUrl || prev.photoDataUrl,
        locality: u.locality || prev.locality,
        targetRole: u.targetRole || prev.targetRole,
        headline: u.headline || prev.headline,
        authSource: u.authSource || prev.authSource,
        lastSeenAt:
          String(u.lastSeenAt || '').localeCompare(String(prev.lastSeenAt || '')) >= 0
            ? u.lastSeenAt
            : prev.lastSeenAt,
        lastActionLabel:
          String(u.lastActionAt || '').localeCompare(String(prev.lastActionAt || '')) >= 0
            ? u.lastActionLabel || prev.lastActionLabel
            : prev.lastActionLabel || u.lastActionLabel,
        lastActionAt:
          String(u.lastActionAt || '').localeCompare(String(prev.lastActionAt || '')) >= 0
            ? u.lastActionAt
            : prev.lastActionAt,
        plan: nextPlan,
        subscriptionStatus: nextSub,
        cvCount: Math.max(prev.cvCount || 0, u.cvCount || 0),
        applicationsCount: Math.max(prev.applicationsCount || 0, u.applicationsCount || 0),
        academyCoursesCount: Math.max(prev.academyCoursesCount || 0, u.academyCoursesCount || 0),
        academyXp: Math.max(prev.academyXp || 0, u.academyXp || 0),
        draftsCount: Math.max(prev.draftsCount || 0, u.draftsCount || 0),
        cvTitles:
          Array.isArray(u.cvTitles) && u.cvTitles.length > 0 ? u.cvTitles : prev.cvTitles,
        warningCount: Math.max(prev.warningCount || 0, u.warningCount || 0),
        abuseRiskScore: Math.max(prev.abuseRiskScore || 0, u.abuseRiskScore || 0),
        distinctCvProfilesCount: Math.max(
          prev.distinctCvProfilesCount || 0,
          u.distinctCvProfilesCount || 0
        ),
        lastWarningMessage: u.lastWarningMessage || prev.lastWarningMessage,
      });
    }
  }
  const mergedUsers = Array.from(userMap.values()).sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );

  // Merge Relays monotonically
  const relayMap = new Map<string, RelayApplicationRecord>();
  for (const r of base.relayApplications) {
    if (!guards.deletedRelayIds.has(r.id)) relayMap.set(r.id, r);
  }
  for (const r of incoming.relayApplications) {
    if (guards.deletedRelayIds.has(r.id)) continue;
    const prev = relayMap.get(r.id);
    if (!prev) {
      relayMap.set(r.id, r);
    } else {
      const incP = RELAY_STATUS_PRIORITY[r.status] ?? 0;
      const prevP = RELAY_STATUS_PRIORITY[prev.status] ?? 0;
      const nextStatus = incP >= prevP ? r.status : prev.status;
      const incUpd = String(r.updatedAt || r.sentToCompanyAt || r.queuedAt || '');
      const prevUpd = String(prev.updatedAt || prev.sentToCompanyAt || prev.queuedAt || '');
      relayMap.set(r.id, {
        ...prev,
        ...r,
        companyEmail: r.companyEmail || prev.companyEmail,
        status: nextStatus,
        autoSendEnabled: incUpd.localeCompare(prevUpd) >= 0 ? r.autoSendEnabled : prev.autoSendEnabled,
        sentToCompanyAt: r.sentToCompanyAt || prev.sentToCompanyAt,
        emailDeliveryMode: r.emailDeliveryMode || prev.emailDeliveryMode,
        recruiterFeedback: r.recruiterFeedback || prev.recruiterFeedback,
        aiCandidateMessage: r.aiCandidateMessage || prev.aiCandidateMessage,
        updatedAt: incUpd.localeCompare(prevUpd) >= 0 ? incUpd : prevUpd,
      });
    }
  }
  const mergedRelays = Array.from(relayMap.values()).sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );

  // Merge Company Contacts monotonically
  const contactMap = new Map<string, CompanyContact>();
  for (const c of [...base.companyContacts, ...incoming.companyContacts]) {
    const key = getContactMatchKey(c);
    if (guards.deletedContactKeys.has(key)) continue;
    const prev = contactMap.get(key);
    contactMap.set(key, prev ? mergeTwoContacts(prev, c) : c);
  }
  const mergedContacts = Array.from(contactMap.values()).sort((a, b) =>
    String(b.addedAt || '').localeCompare(String(a.addedAt || ''))
  );

  const mergedNewsletters = mergeById(base.newsletters, incoming.newsletters).sort((a, b) =>
    String(b.sentAt || '').localeCompare(String(a.sentAt || ''))
  );
  const mergedAdminNotifications = mergeById(base.adminNotifications, incoming.adminNotifications).sort(
    (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  const mergedIncidents = mergeById(base.abuseIncidents, incoming.abuseIncidents).sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  const mergedPromo = mergeById(base.promoTasks, incoming.promoTasks).sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  const mergedOrders = mergeById(base.boutiqueOrders, incoming.boutiqueOrders).sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  const mergedDocs = mergeById(base.academyDocuments, incoming.academyDocuments);
  const mergedCommunity = mergeById(base.academyCommunityCourses, incoming.academyCommunityCourses);
  const mergedActivityLogs = mergeById<AdminActivityLogEntry>(
    base.activityLogs,
    incoming.activityLogs
  )
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 150);

  return {
    ...base,
    ...incoming,
    users: mergedUsers,
    relayApplications: mergedRelays,
    companyContacts: mergedContacts,
    newsletters: mergedNewsletters,
    adminNotifications: mergedAdminNotifications,
    abuseIncidents: mergedIncidents,
    promoTasks: mergedPromo,
    boutiqueProducts:
      incoming.boutiqueProducts && incoming.boutiqueProducts.length > 0
        ? incoming.boutiqueProducts
        : base.boutiqueProducts,
    boutiqueOrders: mergedOrders,
    academyDocuments: mergedDocs,
    academyCommunityCourses: mergedCommunity,
    activityLogs: mergedActivityLogs,
    adminMailConfig:
      incoming.adminMailConfig?.configured ? incoming.adminMailConfig : base.adminMailConfig || incoming.adminMailConfig,
    auditInfo:
      base.auditInfo || incoming.auditInfo
        ? {
            ...(base.auditInfo || {}),
            ...(incoming.auditInfo || {}),
            totalRegisteredExact: mergedUsers.length,
            serverUsersCount:
              incoming.auditInfo?.serverUsersCount ?? base.auditInfo?.serverUsersCount ?? mergedUsers.length,
            firestoreUsersCount:
              incoming.auditInfo?.firestoreUsersCount ?? base.auditInfo?.firestoreUsersCount,
            supabaseAuthUsersCount:
              incoming.auditInfo?.supabaseAuthUsersCount ?? base.auditInfo?.supabaseAuthUsersCount ?? 0,
            cloudStoreDriver:
              incoming.auditInfo?.cloudStoreDriver ?? base.auditInfo?.cloudStoreDriver ?? 'disk_only',
            isEphemeralVercelTmp:
              incoming.auditInfo?.isEphemeralVercelTmp ?? base.auditInfo?.isEphemeralVercelTmp ?? false,
            cloudSyncError: incoming.auditInfo?.cloudSyncError,
          }
        : undefined,
    stats: {
      ...recomputeAdminStats(
        { ...base.stats, ...incoming.stats },
        {
          users: mergedUsers,
          relayApplications: mergedRelays,
          companyContacts: mergedContacts,
          abuseIncidents: mergedIncidents,
          promoTasks: mergedPromo,
          boutiqueOrders: mergedOrders,
          academyDocuments: mergedDocs,
          academyCommunityCourses: mergedCommunity,
        }
      ),
      adminNotificationsCount: mergedAdminNotifications.length,
    },
  };
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  language,
  bearerToken,
  currentUser,
  gmailAccessToken,
  onConnectGmail,
  onRefreshNotifications,
  refreshTick = 0,
}) => {
  const isEn = language === 'en';
  const [section, setSection] = useState<AdminSectionTab>('applications');
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(() =>
    readCachedAdminOverview(currentUser.uid)
  );
  const overviewRef = React.useRef<AdminOverviewPayload | null>(overview);
  const [loading, setLoading] = useState(() => !readCachedAdminOverview(currentUser.uid));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Applications tab state
  const [appFilter, setAppFilter] = useState<'all' | RelayApplicationStatus>('all');
  const [companyEmails, setCompanyEmails] = useState<Record<string, string>>({});
  const [candidateMsgs, setCandidateMsgs] = useState<Record<string, string>>({});
  const [busyRelayId, setBusyRelayId] = useState<string | null>(null);
  const [findingEmailRelayId, setFindingEmailRelayId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Users & Moderation tab state
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'subscribed' | 'business' | 'warned' | 'non_subscribed'>('all');
  const [busyUserUid, setBusyUserUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [customWarnInputs, setCustomWarnInputs] = useState<Record<string, string>>({});
  const [generatedRecovery, setGeneratedRecovery] = useState<{
    uid: string;
    label: string;
    code: string;
    expiresMinutes: number;
  } | null>(null);

  // Newsletter users state
  const [userNewsletterFilter, setUserNewsletterFilter] = useState<'all' | 'subscribed' | 'trial'>('all');
  const [userNlTone, setUserNlTone] = useState('warm_motivating');
  const [userNlObjective, setUserNlObjective] = useState('reengage');
  const [userNlTopic, setUserNlTopic] = useState('');
  const [userNlSubject, setUserNlSubject] = useState('');
  const [userNlBody, setUserNlBody] = useState('');
  const [userNlSendEmail, setUserNlSendEmail] = useState(true);
  const [userNlDrafting, setUserNlDrafting] = useState(false);
  const [userNlSending, setUserNlSending] = useState(false);

  // Admin custom notification creator state
  const [notifTargetMode, setNotifTargetMode] = useState<'all' | 'subscribed' | 'trial' | 'expired' | 'single'>('all');
  const [notifTargetUid, setNotifTargetUid] = useState('');
  const [notifCategory, setNotifCategory] = useState<NotificationCategory>('coach');
  const [notifActionView, setNotifActionView] = useState<NonNullable<SmartNotification['actionView']>>('tools');
  const [notifTone, setNotifTone] = useState('bold_punchy');
  const [notifObjective, setNotifObjective] = useState('job_push');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');
  const [notifSendEmail, setNotifSendEmail] = useState(false);
  const [notifDrafting, setNotifDrafting] = useState(false);
  const [notifSending, setNotifSending] = useState(false);

  // Newsletter companies state
  const [selectedCompanyEmails, setSelectedCompanyEmails] = useState<string[]>([]);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newCompanyEmail, setNewCompanyEmail] = useState('');
  const [newCompanyPhone, setNewCompanyPhone] = useState('');
  const [newCompanyJobTitle, setNewCompanyJobTitle] = useState('');
  const [addingContact, setAddingContact] = useState(false);
  const [compNlTone, setCompNlTone] = useState('executive_formal');
  const [compNlObjective, setCompNlObjective] = useState('partnership');
  const [compNlTopic, setCompNlTopic] = useState('');
  const [compNlSubject, setCompNlSubject] = useState('');
  const [compNlBody, setCompNlBody] = useState('');
  const [compNlDrafting, setCompNlDrafting] = useState(false);
  const [compNlSending, setCompNlSending] = useState(false);

  // Contacts IA tab state
  const [contactFilter, setContactFilter] = useState<'all' | 'with_email' | 'applied' | 'viewed'>('all');
  const [contactSearch, setContactSearch] = useState('');

  // Admin Mail (Gmail / iCloud) & Cloud Vault state
  const [mailPanelOpen, setMailPanelOpen] = useState(false);
  const [mailProvider, setMailProvider] = useState<Exclude<AdminMailProvider, 'none'>>('gmail');
  const [mailSenderEmail, setMailSenderEmail] = useState('artifexoption@gmail.com');
  const [mailSenderName, setMailSenderName] = useState('EVOLYS Candidatures');
  const [mailAppPassword, setMailAppPassword] = useState('');
  const [mailSmtpHost, setMailSmtpHost] = useState('');
  const [mailSmtpPort, setMailSmtpPort] = useState('587');
  const [savingMail, setSavingMail] = useState(false);
  const [testingMail, setTestingMail] = useState(false);
  const [syncingVault, setSyncingVault] = useState(false);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<string | null>(null);
  const cloudRestoreDoneRef = React.useRef(false);
  const prevRefreshTickRef = React.useRef(refreshTick);
  const deletedUserIdsRef = React.useRef<Set<string>>(new Set());
  const deletedRelayIdsRef = React.useRef<Set<string>>(new Set());
  const deletedContactKeysRef = React.useRef<Set<string>>(new Set());
  const lastHydrateAttemptRef = React.useRef<number>(0);
  const latestCloudBackupRef = React.useRef<{
    payloadJson?: string;
    usersCount: number;
    contactsCount: number;
    applicationsCount: number;
  } | null>(null);
  const firestoreUsersSnapshotRef = React.useRef<UserAccountProfile[]>([]);

  // Promo Missions review state
  const [missionFeedbacks, setMissionFeedbacks] = useState<Record<string, string>>({});
  const [busyMissionId, setBusyMissionId] = useState<string | null>(null);

  // Boutique catalog & orders management state
  const [prodTitle, setProdTitle] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodCategory, setProdCategory] = useState<BoutiqueProductCategory>('cv_pack');
  const [prodPriceXof, setProdPriceXof] = useState('2500');
  const [prodPriceUsd, setProdPriceUsd] = useState('4.00');
  const [prodImageKey, setProdImageKey] = useState<BoutiqueProductImageKey>('cv_pack');
  const [prodFreeAccess, setProdFreeAccess] = useState(false);
  const [prodDeliveryContent, setProdDeliveryContent] = useState('');
  const [prodDeliveryUrl, setProdDeliveryUrl] = useState('');
  const [addingProduct, setAddingProduct] = useState(false);
  const [deletingProdId, setDeletingProdId] = useState<string | null>(null);

  // Formation / Academy official documents & community catalog state
  const [academyDocTitle, setAcademyDocTitle] = useState('');
  const [academyDocNotes, setAcademyDocNotes] = useState('');
  const [academyDocFileName, setAcademyDocFileName] = useState('');
  const [academyDocMime, setAcademyDocMime] = useState('');
  const [academyDocBase64, setAcademyDocBase64] = useState('');
  const [academyUploading, setAcademyUploading] = useState(false);
  const [busyAcademyId, setBusyAcademyId] = useState<string | null>(null);

  const syncMailFormFromConfig = (cfg?: AdminOverviewPayload['adminMailConfig']) => {
    if (!cfg) return;
    if (cfg.provider && cfg.provider !== 'none') {
      setMailProvider(cfg.provider);
    }
    if (cfg.senderEmail) setMailSenderEmail(cfg.senderEmail);
    if (cfg.senderName) setMailSenderName(cfg.senderName);
    if (cfg.smtpHost) setMailSmtpHost(cfg.smtpHost);
    if (cfg.smtpPort) setMailSmtpPort(String(cfg.smtpPort));
  };

  const commitMergedOverview = (next: AdminOverviewPayload) => {
    overviewRef.current = next;
    setOverview(next);
    writeCachedAdminOverview(currentUser.uid, next);
    try {
      localStorage.setItem(
        'evolys_public_stats_cache_v1',
        JSON.stringify({
          registeredUsersCount: next.stats.totalUsers,
          activeApplicationsCount: next.stats.totalApplications,
        })
      );
    } catch {
      // Ignore storage error
    }
  };

  const syncAuxiliaryStatesFromOverview = (data: AdminOverviewPayload) => {
    setCompanyEmails((prev) => {
      const next = { ...prev };
      for (const r of data.relayApplications) {
        let suggested = r.companyEmail || '';
        if (!suggested) {
          const rUrl = (r.jobUrl || '').trim().toLowerCase();
          const rComp = (r.company || '').trim().toLowerCase();
          const matchedContact = data.companyContacts.find(
            (c) =>
              c.email &&
              c.email.includes('@') &&
              ((rUrl && c.jobUrl && c.jobUrl.trim().toLowerCase() === rUrl) ||
                (rComp.length >= 3 &&
                  (c.companyName || '').trim().toLowerCase() === rComp))
          );
          if (matchedContact?.email) suggested = matchedContact.email;
        }
        if (next[r.id] === undefined || (!next[r.id] && suggested)) {
          next[r.id] = suggested;
        }
      }
      return next;
    });
    setCandidateMsgs((prev) => {
      const next = { ...prev };
      for (const r of data.relayApplications) {
        if (next[r.id] === undefined && r.aiCandidateMessage) {
          next[r.id] = r.aiCandidateMessage;
        }
      }
      return next;
    });
    setSelectedCompanyEmails((prev) => {
      if (prev.length > 0) return prev;
      return data.companyContacts.map((c) => c.email).filter(Boolean);
    });
  };

  const hydrateStaleServerLambda = async (merged: AdminOverviewPayload) => {
    const now = Date.now();
    if (now - lastHydrateAttemptRef.current < 6000) return;
    lastHydrateAttemptRef.current = now;
    try {
      const cleanCachedUsers = merged.users
        .filter((u) => !isAutomatedTestUserAccount(u))
        .slice(0, 500)
        .map((u) => ({
          ...u,
          authMethod: (
            u.authSource === 'google' || u.authSource === 'apple' || u.authSource === 'otp'
              ? u.authSource
              : 'password'
          ) as UserAccountProfile['authMethod'],
        }));
      await adminCloudRestoreStoreRequest(bearerToken, {
        payloadJson: latestCloudBackupRef.current?.payloadJson,
        firestoreUsers:
          firestoreUsersSnapshotRef.current.length > 0
            ? firestoreUsersSnapshotRef.current
            : undefined,
        cachedUsers: cleanCachedUsers.length > 0 ? cleanCachedUsers : undefined,
        liveContacts: merged.companyContacts.slice(0, 200),
        liveRelays: merged.relayApplications.slice(0, 120),
      });
    } catch {
      // Non-blocking lambda hydration
    }
  };

  const [runningAudit, setRunningAudit] = useState(false);
  const [runningBatchCron, setRunningBatchCron] = useState(false);
  const [busyBackup, setBusyBackup] = useState(false);

  const loadOverview = async (silent = false, forceAudit = false) => {
    if (!silent && !overviewRef.current) setLoading(true);
    if (!silent) setError(null);
    if (forceAudit) setRunningAudit(true);
    try {
      const data = await fetchAdminOverviewRequest(bearerToken, forceAudit);
      const merged = mergeAdminOverviews(overviewRef.current, data, {
        deletedUserIds: deletedUserIdsRef.current,
        deletedRelayIds: deletedRelayIdsRef.current,
        deletedContactKeys: deletedContactKeysRef.current,
      });
      commitMergedOverview(merged);
      if (!silent || !mailSenderEmail) {
        syncMailFormFromConfig(merged.adminMailConfig);
      }
      syncAuxiliaryStatesFromOverview(merged);

      // If this serverless instance returned fewer items than our monotonic merged view, re-hydrate it silently
      const serverBehind =
        data.users.length < merged.users.length ||
        data.companyContacts.length < merged.companyContacts.length ||
        data.relayApplications.length < merged.relayApplications.length;
      if (serverBehind) {
        void hydrateStaleServerLambda(merged);
      }

      // One-time cloud vault recovery after app updates/redeploys (only when Firebase is explicitly opted in)
      if (!cloudRestoreDoneRef.current && isFirebaseCloudEnabled()) {
        cloudRestoreDoneRef.current = true;
        void (async () => {
          try {
            if (typeof (auth as { authStateReady?: () => Promise<void> }).authStateReady === 'function') {
              await (auth as { authStateReady: () => Promise<void> }).authStateReady();
            }
            if (!canRunAdminFirestoreRealtime()) return;
            const [cloudBackup, rawFirestoreUsers] = await Promise.all([
              loadAdminCloudBackupFromFirestore().catch(() => null),
              listAllFirestoreUsersForAdmin().catch(() => []),
            ]);
            const testFsUsers = rawFirestoreUsers.filter((u) => isAutomatedTestUserAccount(u));
            for (const tu of testFsUsers) {
              deletedUserIdsRef.current.add(tu.uid);
              void deleteFirestoreUserByAdmin(tu.uid).catch(() => {});
            }
            const firestoreUsers = rawFirestoreUsers.filter((u) => !isAutomatedTestUserAccount(u));
            if (cloudBackup) {
              latestCloudBackupRef.current = {
                payloadJson: cloudBackup.payloadJson,
                usersCount: cloudBackup.usersCount,
                contactsCount: cloudBackup.contactsCount,
                applicationsCount: cloudBackup.applicationsCount,
              };
            }
            if (firestoreUsers.length > 0) {
              firestoreUsersSnapshotRef.current = firestoreUsers;
            }
            const cur = overviewRef.current || merged;
            const shouldRestore =
              (cloudBackup &&
                (cloudBackup.usersCount > data.users.length ||
                  cloudBackup.contactsCount > data.companyContacts.length ||
                  cloudBackup.applicationsCount > data.relayApplications.length)) ||
              firestoreUsers.length > data.users.length ||
              cur.users.length > data.users.length;
            if (shouldRestore) {
              const restored = await adminCloudRestoreStoreRequest(bearerToken, {
                payloadJson: cloudBackup?.payloadJson,
                firestoreUsers,
                liveContacts: cur.companyContacts.slice(0, 200),
                liveRelays: cur.relayApplications.slice(0, 120),
              });
              if (
                restored.restoredUsersCount > 0 ||
                restored.contactsCount > data.companyContacts.length ||
                restored.applicationsCount > data.relayApplications.length
              ) {
                const refreshed = await fetchAdminOverviewRequest(bearerToken);
                const nextMerged = mergeAdminOverviews(overviewRef.current, refreshed, {
                  deletedUserIds: deletedUserIdsRef.current,
                  deletedRelayIds: deletedRelayIdsRef.current,
                  deletedContactKeys: deletedContactKeysRef.current,
                });
                commitMergedOverview(nextMerged);
                syncMailFormFromConfig(nextMerged.adminMailConfig);
                syncAuxiliaryStatesFromOverview(nextMerged);
                setNotice(
                  `Sauvegarde cloud restaurée : ${nextMerged.users.length} compte(s) et ${nextMerged.companyContacts.length} contact(s) synchronisés.`
                );
              }
            }
          } catch {
            // Non-blocking cloud vault check
          }
        })();
      }
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Erreur lors du chargement de l’espace admin.');
      }
    } finally {
      if (!silent) setLoading(false);
      if (forceAudit) setRunningAudit(false);
    }
  };

  const handleConnectGoogleAdminAudit = async () => {
    setError(null);
    setRunningAudit(true);
    try {
      const u = await connectAdminGoogleSync();
      if (u) {
        cloudRestoreDoneRef.current = false;
        await loadOverview(false, true);
        setNotice(`Cloud Firebase synchronisé avec ${u.email || 'votre compte Admin'}.`);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Impossible de connecter le compte Google Admin.'
      );
    } finally {
      setRunningAudit(false);
    }
  };

  const handleDownloadJsonBackup = async () => {
    setBusyBackup(true);
    setError(null);
    try {
      const exp = await adminCloudExportStoreRequest(bearerToken);
      const blob = new Blob(
        [
          JSON.stringify(
            {
              version: 'evolys-backup-v2',
              exportedAt: new Date().toISOString(),
              usersCount: exp.usersCount,
              contactsCount: exp.contactsCount,
              applicationsCount: exp.applicationsCount,
              payloadJson: exp.payloadJson,
            },
            null,
            2
          ),
        ],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `evolys-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(
        `Sauvegarde téléchargée (${exp.usersCount} compte(s), ${exp.contactsCount} contact(s), ${exp.applicationsCount} candidature(s)).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’export de sauvegarde.');
    } finally {
      setBusyBackup(false);
    }
  };

  const handleImportJsonBackup = async (file: File) => {
    setBusyBackup(true);
    setError(null);
    try {
      const text = await file.text();
      let payloadJson = text.trim();
      if (payloadJson.startsWith('{')) {
        const parsed = JSON.parse(payloadJson) as { payloadJson?: string };
        payloadJson = String(parsed.payloadJson || '').trim();
      }
      if (!payloadJson) {
        throw new Error('Fichier de sauvegarde EVOLYS invalide.');
      }
      const res = await adminCloudRestoreStoreRequest(bearerToken, { payloadJson });
      await loadOverview(false, true);
      setNotice(
        `Sauvegarde importée avec succès : ${res.usersCount} compte(s) et ${res.contactsCount} contact(s) actifs dans la base.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’importer cette sauvegarde.');
    } finally {
      setBusyBackup(false);
    }
  };

  const handleRunDailyBatchNow = async () => {
    setRunningBatchCron(true);
    setError(null);
    try {
      const res = await triggerDailyAutoApplyCronRequest(bearerToken, true);
      setNotice(
        `Batch IA exécuté : ${res.usersProcessed} utilisateur(s) analysé(s), ${res.totalDraftsCreated} brouillon(s) généré(s).`
      );
      await loadOverview(true, false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur lors du lancement du batch IA.'
      );
    } finally {
      setRunningBatchCron(false);
    }
  };

  useEffect(() => {
    const isRealtimeTickOnly = prevRefreshTickRef.current !== refreshTick && overview !== null;
    prevRefreshTickRef.current = refreshTick;
    void loadOverview(isRealtimeTickOnly);
  }, [bearerToken, refreshTick]);

  // Real-time visibility/focus-aware polling (5s) + 10s countdown tick
  useEffect(() => {
    const countdownId = setInterval(() => {
      setNowMs(Date.now());
    }, 10000);
    const livePollId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void loadOverview(true);
      }
    }, 5000);
    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void loadOverview(true);
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      clearInterval(countdownId);
      clearInterval(livePollId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [bearerToken]);

  // Firestore real-time onSnapshot listeners (users, live_contacts, live_relays, admin_backups)
  useEffect(() => {
    let active = true;
    const unsubs: Array<() => void> = [];

    const setupRealtimeListeners = async () => {
      try {
        if (typeof (auth as { authStateReady?: () => Promise<void> }).authStateReady === 'function') {
          await (auth as { authStateReady: () => Promise<void> }).authStateReady();
        }
      } catch {
        // Ignore auth wait error
      }
      if (!active || !canRunAdminFirestoreRealtime()) return;

      unsubs.push(
        subscribeFirestoreUsersForAdmin((fbUsers) => {
          const cleanFbUsers = fbUsers.filter((u) => !isAutomatedTestUserAccount(u));
          firestoreUsersSnapshotRef.current = cleanFbUsers;
          const cur = overviewRef.current;
          if (!cur) return;
          const existingMap = new Map(cur.users.map((u) => [u.uid, u]));
          const mappedUsers: AdminUserOverview[] = cleanFbUsers
            .filter((u) => !deletedUserIdsRef.current.has(u.uid))
            .map((u) => {
              const prev = existingMap.get(u.uid);
              return {
                uid: u.uid,
                firstName: u.firstName || prev?.firstName || 'Membre',
                lastName: u.lastName || prev?.lastName || 'EVOLYS',
                email: u.email || prev?.email || '',
                phone: u.phone || prev?.phone || '',
                photoDataUrl: prev?.photoDataUrl,
                locality: u.locality || prev?.locality || "Côte d'Ivoire",
                targetRole: u.targetRole || prev?.targetRole,
                headline: u.headline || prev?.headline,
                authSource: u.authMethod || prev?.authSource,
                plan: u.plan,
                subscriptionStatus: u.subscriptionStatus,
                accountStatus: prev?.accountStatus || 'active',
                warningCount: prev?.warningCount || 0,
                abuseRiskScore: prev?.abuseRiskScore || 0,
                distinctCvProfilesCount: prev?.distinctCvProfilesCount || 0,
                lastWarningMessage: prev?.lastWarningMessage,
                trialStartedAt: u.trialStartedAt || prev?.trialStartedAt || new Date().toISOString(),
                trialEndsAt: u.trialEndsAt || prev?.trialEndsAt || new Date().toISOString(),
                createdAt: prev?.createdAt || u.trialStartedAt || new Date().toISOString(),
                cvCount: prev?.cvCount || 0,
                applicationsCount: prev?.applicationsCount || 0,
                isAdmin: prev?.isAdmin || false,
              };
            });
          const merged = mergeAdminOverviews(
            cur,
            {
              ...cur,
              users: mappedUsers,
              auditInfo: {
                totalRegisteredExact: cur.auditInfo?.totalRegisteredExact ?? cur.users.length,
                serverUsersCount: cur.auditInfo?.serverUsersCount ?? cur.users.length,
                firestoreUsersCount: cleanFbUsers.length,
                supabaseAuthUsersCount: cur.auditInfo?.supabaseAuthUsersCount ?? 0,
                cloudStoreDriver: cur.auditInfo?.cloudStoreDriver ?? 'disk_only',
                isEphemeralVercelTmp: cur.auditInfo?.isEphemeralVercelTmp ?? false,
                lastHydratedAt: cur.auditInfo?.lastHydratedAt,
                lastFlushedAt: cur.auditInfo?.lastFlushedAt,
                lastAutoApplyCronDate: cur.auditInfo?.lastAutoApplyCronDate,
                autoApplyDraftsCount: cur.auditInfo?.autoApplyDraftsCount,
              },
            },
            {
              deletedUserIds: deletedUserIdsRef.current,
              deletedRelayIds: deletedRelayIdsRef.current,
              deletedContactKeys: deletedContactKeysRef.current,
            }
          );
          commitMergedOverview(merged);
          if (merged.users.length > cur.users.length) {
            void hydrateStaleServerLambda(merged);
          }
        })
      );

      unsubs.push(
        subscribeLiveContactsForAdmin((contacts) => {
          const cur = overviewRef.current;
          if (!cur || contacts.length === 0) return;
          const merged = mergeAdminOverviews(
            cur,
            { ...cur, companyContacts: contacts },
            {
              deletedUserIds: deletedUserIdsRef.current,
              deletedRelayIds: deletedRelayIdsRef.current,
              deletedContactKeys: deletedContactKeysRef.current,
            }
          );
          commitMergedOverview(merged);
          syncAuxiliaryStatesFromOverview(merged);
          if (merged.companyContacts.length > cur.companyContacts.length) {
            void hydrateStaleServerLambda(merged);
          }
        })
      );

      unsubs.push(
        subscribeLiveRelaysForAdmin((relays) => {
          const cur = overviewRef.current;
          if (!cur || relays.length === 0) return;
          const merged = mergeAdminOverviews(
            cur,
            { ...cur, relayApplications: relays },
            {
              deletedUserIds: deletedUserIdsRef.current,
              deletedRelayIds: deletedRelayIdsRef.current,
              deletedContactKeys: deletedContactKeysRef.current,
            }
          );
          commitMergedOverview(merged);
          syncAuxiliaryStatesFromOverview(merged);
          if (merged.relayApplications.length > cur.relayApplications.length) {
            void hydrateStaleServerLambda(merged);
          }
        })
      );

      unsubs.push(
        subscribeAdminCloudBackup((snap) => {
          latestCloudBackupRef.current = {
            payloadJson: snap.payloadJson,
            usersCount: snap.usersCount,
            contactsCount: snap.contactsCount,
            applicationsCount: snap.applicationsCount,
          };
          const cur = overviewRef.current;
          if (
            cur &&
            (snap.usersCount > cur.users.length ||
              snap.contactsCount > cur.companyContacts.length ||
              snap.applicationsCount > cur.relayApplications.length)
          ) {
            void adminCloudRestoreStoreRequest(bearerToken, {
              payloadJson: snap.payloadJson,
              firestoreUsers:
                firestoreUsersSnapshotRef.current.length > 0
                  ? firestoreUsersSnapshotRef.current
                  : undefined,
            })
              .then(() => loadOverview(true))
              .catch(() => {});
          }
        })
      );
    };

    void setupRealtimeListeners();
    return () => {
      active = false;
      for (const unsub of unsubs) {
        try {
          unsub();
        } catch {
          // Ignore unsubscribe cleanup
        }
      }
    };
  }, [bearerToken, currentUser.uid]);

  // MongoDB is already durable primary storage; manual Firestore snapshot backup remains available via button click only.

  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const queuedRelays = useMemo(() => {
    if (!overview) return [];
    return overview.relayApplications.filter((r) => r.status === 'queued_10m');
  }, [overview]);

  const filteredRelays = useMemo(() => {
    if (!overview) return [];
    return overview.relayApplications.filter(
      (r) => appFilter === 'all' || r.status === appFilter
    );
  }, [overview, appFilter]);

  const filteredUsers = useMemo(() => {
    if (!overview) return [];
    const q = userSearch.trim().toLowerCase();
    return overview.users.filter((u) => {
      const isSub =
        (u.plan === 'standard' || u.plan === 'business' || u.plan === 'premium') &&
        u.subscriptionStatus === 'active';
      const isBiz = (u.plan === 'business' || u.plan === 'premium') && u.subscriptionStatus === 'active';
      const isWarned = u.accountStatus === 'warned' || (u.warningCount || 0) > 0;
      if (userFilter === 'subscribed' && !isSub) return false;
      if (userFilter === 'business' && !isBiz) return false;
      if (userFilter === 'warned' && !isWarned) return false;
      if (userFilter === 'non_subscribed' && isSub) return false;
      if (!q) return true;
      return (
        u.firstName.toLowerCase().includes(q) ||
        u.lastName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q) ||
        u.locality.toLowerCase().includes(q) ||
        (u.targetRole || '').toLowerCase().includes(q)
      );
    });
  }, [overview, userFilter, userSearch]);

  const segmentUserEmails = useMemo(() => {
    if (!overview) return [];
    return overview.users
      .filter((u) => {
        if (!u.email) return false;
        const isSub =
          (u.plan === 'standard' || u.plan === 'business' || u.plan === 'premium') &&
          u.subscriptionStatus === 'active';
        if (userNewsletterFilter === 'subscribed') return isSub;
        if (userNewsletterFilter === 'trial') return !isSub;
        return true;
      })
      .map((u) => u.email);
  }, [overview, userNewsletterFilter]);

  const contactsWithEmail = useMemo(() => {
    if (!overview) return [];
    return overview.companyContacts.filter((c) => Boolean(c.email && c.email.includes('@')));
  }, [overview]);

  const filteredCompanyContacts = useMemo(() => {
    if (!overview) return [];
    const q = contactSearch.trim().toLowerCase();
    return overview.companyContacts.filter((c) => {
      const hasEmail = Boolean(c.email && c.email.includes('@'));
      const appliedCount = c.appliedByUsers?.length || 0;
      const viewedCount = c.viewedByUsers?.length || 0;
      if (contactFilter === 'with_email' && !hasEmail) return false;
      if (contactFilter === 'applied' && appliedCount === 0) return false;
      if (contactFilter === 'viewed' && viewedCount === 0) return false;
      if (!q) return true;
      const userMatches = [...(c.viewedByUsers || []), ...(c.appliedByUsers || [])].some(
        (u) =>
          u.userName.toLowerCase().includes(q) ||
          u.userEmail.toLowerCase().includes(q) ||
          (u.jobTitle || '').toLowerCase().includes(q)
      );
      return (
        c.companyName.toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.contactInfo || '').toLowerCase().includes(q) ||
        (c.lastJobTitle || '').toLowerCase().includes(q) ||
        (c.locality || '').toLowerCase().includes(q) ||
        (c.portalSource || '').toLowerCase().includes(q) ||
        (c.discoveredByName || '').toLowerCase().includes(q) ||
        userMatches
      );
    });
  }, [overview, contactFilter, contactSearch]);

  const handleCopyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setError('Copie bloquée par le navigateur.');
    }
  };

  const buildRelayEmailContent = (relay: RelayApplicationRecord) => {
    const feedbackUrl = `${originUrl}/?recruiter_feedback=${encodeURIComponent(relay.recruiterToken)}`;
    const subject = `Candidature EVOLYS : ${relay.candidateName} — ${relay.jobTitle} (${relay.company})`;
    const body = [
      `Bonjour l’équipe recrutement de ${relay.company},`,
      '',
      `EVOLYS (evolys.support@icloud.com) vous transmet en pièces jointes le dossier complet en 3 fichiers PDF de ${relay.candidateName} pour le poste « ${relay.jobTitle} » :`,
      '  1. CV ATS structuré (PDF)',
      '  2. Lettre de motivation personnalisée (PDF)',
      '  3. Fiche d’analyse & statistiques IA (PDF)',
      '',
      `• Score ATS du CV : ${relay.atsScore}/100 | Compatibilité offre : ${relay.matchScore}%`,
      `• Contact candidat : ${relay.candidateEmail || 'Non renseigné'} · ${relay.candidatePhone || 'Non renseigné'}`,
      '',
      '--- FICHE D’ANALYSE IA EVOLYS ---',
      relay.adminDossier.executiveSummary,
      `Points forts : ${relay.adminDossier.keyStrengths.join(' | ')}`,
      '',
      '--- LETTRE DE MOTIVATION ---',
      relay.coverLetterText,
      '',
      '--- RÉPONSE RAPIDE RECRUTEUR (OUI / NON + PLANIFICATION ENTRETIEN) ---',
      `Cliquez sur ce lien sécurisé pour donner votre avis en 30 secondes :`,
      feedbackUrl,
      '',
      'Cordialement,',
      'L’équipe EVOLYS · evolys.support@icloud.com',
    ].join('\n');
    return { subject, body, feedbackUrl };
  };

  const handleDispatchNow = async (relay: RelayApplicationRecord) => {
    const targetEmail = (companyEmails[relay.id] || relay.companyEmail || '').trim();
    if (!targetEmail) {
      setError('Renseignez d’abord l’adresse e-mail de l’entreprise destinataire.');
      return;
    }

    // If server SMTP/iCloud isn't configured yet but Gmail OAuth is connected, send via Gmail with all 3 PDFs attached
    if (!overview?.adminMailConfig?.configured && gmailAccessToken) {
      await handleDispatchViaGmailAdmin(relay);
      return;
    }

    setBusyRelayId(relay.id);
    setError(null);
    setNotice(null);
    try {
      const res = await adminDispatchApplicationRequest(bearerToken, relay.id, {
        companyEmail: targetEmail,
      });
      if (res.deliveredViaResend) {
        const viaLabel =
          res.deliveryMode === 'admin_icloud'
            ? 'iCloud'
            : res.deliveryMode === 'admin_gmail'
              ? 'Gmail SMTP'
              : res.deliveryMode === 'admin_smtp'
                ? 'SMTP Admin'
                : 'EVOLYS';
        setNotice(
          `Candidature de ${relay.candidateName} envoyée à ${targetEmail} via ${viaLabel} avec les 3 fichiers PDF joints, et candidat notifié.`
        );
        if (canRunAdminFirestoreRealtime()) {
          void updateLiveRelayInFirestore(relay.id, {
            status: 'sent_to_company',
            companyEmail: targetEmail,
            sentToCompanyAt: new Date().toISOString(),
          }).catch(() => {});
        }
      } else {
        setError(
          res.emailError ||
            'Aucun expéditeur actif : connectez votre boîte iCloud/Gmail dans « E-mail Admin » ou cliquez sur « Via Gmail » pour envoyer avec les 3 PDF joints.'
        );
      }
      await loadOverview(true);
      onRefreshNotifications?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de l’envoi.');
    } finally {
      setBusyRelayId(null);
    }
  };

  const handleDispatchViaGmailAdmin = async (relay: RelayApplicationRecord) => {
    const targetEmail = (companyEmails[relay.id] || relay.companyEmail || '').trim();
    if (!targetEmail) {
      setError('Renseignez d’abord l’e-mail de l’entreprise pour envoyer via Gmail.');
      return;
    }
    if (!gmailAccessToken) {
      await onConnectGmail();
      return;
    }
    setBusyRelayId(relay.id);
    setError(null);
    setNotice(null);
    try {
      const { subject, body } = buildRelayEmailContent(relay);
      const pdfAttachments = buildThreeRelayPdfAttachments(relay, language);
      await sendApplicationViaGmail({
        accessToken: gmailAccessToken,
        to: targetEmail,
        subject,
        body,
        replyTo: relay.candidateEmail || undefined,
        attachments: pdfAttachments,
      });
      await adminDispatchApplicationRequest(bearerToken, relay.id, {
        companyEmail: targetEmail,
        alreadySentViaGmail: true,
      });
      if (canRunAdminFirestoreRealtime()) {
        void updateLiveRelayInFirestore(relay.id, {
          status: 'sent_to_company',
          companyEmail: targetEmail,
          sentToCompanyAt: new Date().toISOString(),
          emailDeliveryMode: 'gmail_ready',
        }).catch(() => {});
      }
      setNotice(
        `Candidature envoyée via Gmail à ${targetEmail} avec les ${pdfAttachments.length} fichiers PDF joints (${pdfAttachments.map((a) => a.filename).join(', ')}).`
      );
      await loadOverview(true);
      onRefreshNotifications?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur Gmail lors de l’envoi.');
    } finally {
      setBusyRelayId(null);
    }
  };

  const handleFindCompanyEmail = async (relay: RelayApplicationRecord) => {
    setFindingEmailRelayId(relay.id);
    setError(null);
    setNotice(null);
    try {
      const res = await adminFindRelayEmailRequest(bearerToken, relay.id);
      if (res.email) {
        setCompanyEmails((prev) => ({ ...prev, [relay.id]: res.email }));
        setNotice(
          `E-mail RH trouvé pour ${relay.company} : ${res.email}${
            res.sourceNote ? ` (${res.sourceNote})` : ''
          }`
        );
      } else {
        setNotice(
          res.sourceNote ||
            `Aucun e-mail RH public trouvé pour ${relay.company}. Utilisez le lien de l’offre ou le numéro ci-dessous.`
        );
      }
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recherche d’e-mail impossible.');
    } finally {
      setFindingEmailRelayId(null);
    }
  };

  const handleToggleAuto = async (relay: RelayApplicationRecord) => {
    setBusyRelayId(relay.id);
    setError(null);
    try {
      await adminToggleAutoDispatchRequest(bearerToken, relay.id, !relay.autoSendEnabled);
      if (canRunAdminFirestoreRealtime()) {
        void updateLiveRelayInFirestore(relay.id, {
          autoSendEnabled: !relay.autoSendEnabled,
        }).catch(() => {});
      }
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de modifier l’auto-envoi.');
    } finally {
      setBusyRelayId(null);
    }
  };

  const handleNotifyCandidate = async (relay: RelayApplicationRecord) => {
    const message = (
      candidateMsgs[relay.id] ||
      relay.aiCandidateMessage ||
      `Bonjour ${relay.candidateName}, nous avons une mise à jour EVOLYS concernant votre candidature chez ${relay.company}.`
    ).trim();
    setBusyRelayId(relay.id);
    setError(null);
    setNotice(null);
    try {
      await adminNotifyCandidateRequest(bearerToken, relay.id, {
        title: `Mise à jour candidature — ${relay.company}`,
        message,
      });
      if (canRunAdminFirestoreRealtime()) {
        void updateLiveRelayInFirestore(relay.id, {
          aiCandidateMessage: message,
        }).catch(() => {});
      }
      setNotice(`Notification envoyée en temps réel à ${relay.candidateName}.`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’envoi au candidat.');
    } finally {
      setBusyRelayId(null);
    }
  };

  const handleSetUserPlan = async (
    uid: string,
    plan: 'trial' | 'standard' | 'business'
  ) => {
    setBusyUserUid(uid);
    setError(null);
    setNotice(null);
    try {
      await adminUpdateUserPlanRequest(
        bearerToken,
        uid,
        plan === 'trial'
          ? { plan: 'trial', subscriptionStatus: 'trialing' }
          : { plan, subscriptionStatus: 'active', accountStatus: 'active' }
      );
      setNotice(
        plan === 'trial'
          ? 'Compte repassé en essai 3 jours.'
          : plan === 'business'
            ? 'Compte activé sur l’offre Business (2,99 $/mois).'
            : 'Compte activé sur le forfait Personnel (0,99 $/mois).'
      );
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la modification du forfait.');
    } finally {
      setBusyUserUid(null);
    }
  };

  const handleWarnUser = async (uid: string, label: string, customMsg?: string) => {
    setBusyUserUid(uid);
    setError(null);
    setNotice(null);
    try {
      await adminWarnUserRequest(bearerToken, uid, customMsg?.trim() || undefined);
      setNotice(`Avertissement officiel envoyé à ${label} (notification push + e-mail).`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’envoyer l’avertissement.');
    } finally {
      setBusyUserUid(null);
    }
  };

  const handleGenerateRecoveryCode = async (uid: string, label: string) => {
    setBusyUserUid(uid);
    setError(null);
    setNotice(null);
    try {
      const res = await adminGenerateRecoveryCodeRequest(bearerToken, uid);
      setGeneratedRecovery({
        uid,
        label: res.targetLabel || label,
        code: res.code,
        expiresMinutes: res.expiresMinutes,
      });
      setNotice(`Code de secours généré pour ${label} (valable ${res.expiresMinutes} min).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de générer le code de secours.');
    } finally {
      setBusyUserUid(null);
    }
  };

  const handleDeleteUserPermanently = async (uid: string, label: string) => {
    setBusyUserUid(uid);
    setError(null);
    setNotice(null);
    try {
      await adminDeleteUserPermanentlyRequest(bearerToken, uid);
      deletedUserIdsRef.current.add(uid);
      if (overviewRef.current) {
        const nextUsers = overviewRef.current.users.filter((u) => u.uid !== uid);
        const pruned: AdminOverviewPayload = {
          ...overviewRef.current,
          users: nextUsers,
          stats: recomputeAdminStats(overviewRef.current.stats, {
            ...overviewRef.current,
            users: nextUsers,
          }),
        };
        commitMergedOverview(pruned);
      }
      if (canRunAdminFirestoreRealtime() && !isFirestoreWriteQuotaExhausted()) {
        await deleteFirestoreUserByAdmin(uid).catch(() => {});
      }
      setConfirmDeleteUid(null);
      setNotice(`Compte de ${label} supprimé définitivement et identifiants bannis.`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer ce compte.');
    } finally {
      setBusyUserUid(null);
    }
  };

  const handleDismissIncident = async (incidentId: string) => {
    setError(null);
    try {
      await adminDismissAbuseIncidentRequest(bearerToken, incidentId);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la résolution de l’alerte.');
    }
  };

  const handleDraftUserNewsletter = async () => {
    setUserNlDrafting(true);
    setError(null);
    try {
      const draft = await adminDraftNewsletterAiRequest(bearerToken, {
        audience: 'users',
        topic: userNlTopic.trim() || undefined,
        segmentFilter: userNewsletterFilter,
        tone: userNlTone,
        objective: userNlObjective,
        alsoSendEmail: userNlSendEmail,
        previousSubject: userNlSubject.trim() || undefined,
        variationSeed: Date.now(),
      });
      setUserNlSubject(draft.subject);
      setUserNlBody(draft.body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur génération brouillon IA.');
    } finally {
      setUserNlDrafting(false);
    }
  };

  const handleSendUserNewsletter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userNlSubject.trim() || !userNlBody.trim()) return;
    setUserNlSending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adminSendUserNewsletterRequest(bearerToken, {
        subject: userNlSubject.trim(),
        body: userNlBody.trim(),
        filter: userNewsletterFilter,
        alsoSendEmail: userNlSendEmail,
      });
      const pushNote =
        typeof res.pushTargetedCount === 'number' && res.pushTargetedCount > 0
          ? ` · ${res.pushDeliveredCount ?? 0}/${res.pushTargetedCount} push hors-app`
          : '';
      setNotice(
        `Newsletter diffusée à ${res.pushedCount} utilisateur(s) (Notifications in-app${pushNote}${
          res.emailSentCount > 0 ? ` + ${res.emailSentCount} e-mail(s)` : ''
        }).`
      );
      setUserNlSubject('');
      setUserNlBody('');
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la diffusion.');
    } finally {
      setUserNlSending(false);
    }
  };

  const handleDraftCustomNotificationAi = async () => {
    setNotifDrafting(true);
    setError(null);
    try {
      const draft = await adminDraftNewsletterAiRequest(bearerToken, {
        audience: 'notification',
        topic: notifTitle.trim() || undefined,
        segmentFilter: notifTargetMode,
        category: notifCategory,
        actionView: notifActionView,
        tone: notifTone,
        objective: notifObjective,
        alsoSendEmail: notifSendEmail,
        previousSubject: notifTitle.trim() || undefined,
        variationSeed: Date.now(),
      });
      setNotifTitle(draft.subject.slice(0, 120));
      setNotifBody(draft.body.slice(0, 500));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur génération brouillon IA.');
    } finally {
      setNotifDrafting(false);
    }
  };

  const handleSendCustomNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifBody.trim()) return;
    if (notifTargetMode === 'single' && !notifTargetUid) {
      setError('Veuillez choisir un utilisateur destinataire.');
      return;
    }
    setNotifSending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adminCreateNotificationRequest(bearerToken, {
        title: notifTitle.trim(),
        body: notifBody.trim(),
        category: notifCategory,
        actionView: notifActionView,
        targetMode: notifTargetMode,
        targetUid: notifTargetMode === 'single' ? notifTargetUid : undefined,
        alsoSendEmail: notifSendEmail,
      });
      const pushNote =
        typeof res.pushTargetedCount === 'number' && res.pushTargetedCount > 0
          ? ` (${res.pushDeliveredCount ?? 0}/${res.pushTargetedCount} appareil(s) push hors-app)`
          : '';
      setNotice(
        `Notification envoyée instantanément à ${res.pushedCount} utilisateur(s)${pushNote}${
          res.emailSentCount > 0 ? ` + ${res.emailSentCount} e-mail(s)` : ''
        }.`
      );
      setNotifTitle('');
      setNotifBody('');
      onRefreshNotifications?.();
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création de la notification.');
    } finally {
      setNotifSending(false);
    }
  };

  const handleConnectAndRestoreFirestore = async () => {
    setSyncingVault(true);
    setError(null);
    setNotice(null);
    try {
      if (!canRunAdminFirestoreRealtime()) {
        const fbUser = await connectAdminGoogleSync();
        if (!fbUser || !canRunAdminFirestoreRealtime()) {
          throw new Error(
            isEn
              ? 'Please sign in with the verified Admin Google account (artifexoption@gmail.com or evolys.support@icloud.com).'
              : 'Connectez-vous avec le compte Google Administrateur vérifié (artifexoption@gmail.com ou evolys.support@icloud.com).'
          );
        }
      }

      const [fbUsers, cloudSnap] = await Promise.all([
        listAllFirestoreUsersForAdmin().catch(() => []),
        loadAdminCloudBackupFromFirestore().catch(() => null),
      ]);

      const restoreRes = await adminCloudRestoreStoreRequest(bearerToken, {
        payloadJson: cloudSnap?.payloadJson || '',
        firestoreUsers: fbUsers.length > 0 ? fbUsers : undefined,
      });

      await loadOverview(false, true);
      setLastCloudSyncAt(new Date().toLocaleTimeString('fr-FR'));
      const warnSuffix = (restoreRes as { warning?: string }).warning
        ? ` (${(restoreRes as { warning?: string }).warning})`
        : '';
      setNotice(
        (isEn
          ? `Firestore synced: ${restoreRes.usersCount} user(s) and ${restoreRes.contactsCount} contact(s) active.`
          : `Synchronisation Firestore terminée : ${restoreRes.usersCount} compte(s) et ${restoreRes.contactsCount} contact(s) restaurés dans la base.`) +
          warnSuffix
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Could not restore accounts from Firestore.'
            : 'Impossible de restaurer les comptes depuis Firestore.'
      );
    } finally {
      setSyncingVault(false);
    }
  };

  const handleManualCloudBackup = async () => {
    if (!auth.currentUser) {
      await handleConnectAndRestoreFirestore();
      return;
    }
    if (isFirestoreWriteQuotaExhausted()) {
      setError(
        `Quota d’écriture gratuit Firestore atteint pour aujourd’hui (réinitialisation à minuit heure Pacifique). Vos données restent sauvegardées sur MongoDB. Console Firebase : ${FIRESTORE_QUOTA_UPGRADE_URL} · Tarifs : ${FIRESTORE_PRICING_URL}`
      );
      return;
    }
    setSyncingVault(true);
    setError(null);
    try {
      const exp = await adminCloudExportStoreRequest(bearerToken);
      const ok = await syncAdminCloudBackupToFirestore({
        payloadJson: exp.payloadJson,
        usersCount: exp.usersCount,
        contactsCount: exp.contactsCount,
        applicationsCount: exp.applicationsCount,
      });
      if (!ok) {
        if (isFirestoreWriteQuotaExhausted()) {
          throw new Error(
            `Quota d’écriture gratuit Firestore atteint pour aujourd’hui (réinitialisation à minuit heure Pacifique). MongoDB reste actif. Console Firebase : ${FIRESTORE_QUOTA_UPGRADE_URL}`
          );
        }
        throw new Error('Sauvegarde cloud refusée par les règles Firestore ou taille limite atteinte.');
      }
      setLastCloudSyncAt(new Date().toLocaleTimeString('fr-FR'));
      setNotice(
        `Coffre cloud synchronisé : ${exp.usersCount} compte(s), ${exp.contactsCount} contact(s), ${exp.applicationsCount} candidature(s) préservés.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde cloud.');
    } finally {
      setSyncingVault(false);
    }
  };

  const handleSaveMailConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMail(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adminSaveMailConfigRequest(bearerToken, {
        provider: mailProvider,
        senderEmail: mailSenderEmail.trim(),
        senderName: mailSenderName.trim() || 'EVOLYS Candidatures',
        appPassword: mailAppPassword.trim() || undefined,
        smtpHost: mailProvider === 'custom' ? mailSmtpHost.trim() : undefined,
        smtpPort: mailProvider === 'custom' ? Number(mailSmtpPort) || 587 : undefined,
      });
      setMailAppPassword('');
      syncMailFormFromConfig(res.config);
      setNotice(
        `Boîte ${res.config.provider.toUpperCase()} (${res.config.senderEmail}) connectée et vérifiée ! L'envoi automatique est actif.`
      );
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion SMTP impossible.');
    } finally {
      setSavingMail(false);
    }
  };

  const handleTestMailConfig = async () => {
    setTestingMail(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adminTestMailConfigRequest(bearerToken, mailSenderEmail.trim() || undefined);
      setNotice(`E-mail de test envoyé avec succès à ${res.deliveredTo} via ${res.mode}.`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du test d’envoi.');
    } finally {
      setTestingMail(false);
    }
  };

  const handleDeleteMailConfig = async () => {
    setSavingMail(true);
    setError(null);
    try {
      await adminDeleteMailConfigRequest(bearerToken);
      setNotice('Connexion SMTP automatique déconnectée.');
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la déconnexion.');
    } finally {
      setSavingMail(false);
    }
  };

  const handleAddCompanyContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompanyEmail.trim() || !newCompanyName.trim()) return;
    setAddingContact(true);
    setError(null);
    try {
      const res = await adminAddCompanyContactRequest(bearerToken, {
        email: newCompanyEmail.trim(),
        companyName: newCompanyName.trim(),
        phone: newCompanyPhone.trim() || undefined,
        lastJobTitle: newCompanyJobTitle.trim() || undefined,
      });
      if (canRunAdminFirestoreRealtime()) {
        void saveLiveContactToFirestore({
          companyName: res.contact.companyName,
          email: res.contact.email,
          phone: res.contact.phone,
          lastJobTitle: res.contact.lastJobTitle,
          source: 'manual',
          discoveredByName: `${currentUser.firstName} ${currentUser.lastName}`.trim() || 'Admin EVOLYS',
          discoveredByEmail: currentUser.email,
        }).catch(() => {});
      }
      setSelectedCompanyEmails((prev) =>
        prev.includes(res.contact.email) ? prev : [...prev, res.contact.email]
      );
      setNewCompanyName('');
      setNewCompanyEmail('');
      setNewCompanyPhone('');
      setNewCompanyJobTitle('');
      setNotice(`Contact ${res.contact.companyName} ajouté.`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’ajouter le contact.');
    } finally {
      setAddingContact(false);
    }
  };

  const handleDraftCompanyNewsletter = async () => {
    setCompNlDrafting(true);
    setError(null);
    try {
      const companyNames = (overview?.companyContacts || [])
        .filter((c) => selectedCompanyEmails.includes(c.email))
        .map((c) => c.companyName)
        .filter(Boolean);
      const draft = await adminDraftNewsletterAiRequest(bearerToken, {
        audience: 'companies',
        topic: compNlTopic.trim() || undefined,
        tone: compNlTone,
        objective: compNlObjective,
        companyNames,
        previousSubject: compNlSubject.trim() || undefined,
        variationSeed: Date.now(),
      });
      setCompNlSubject(draft.subject);
      setCompNlBody(draft.body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur génération brouillon B2B.');
    } finally {
      setCompNlDrafting(false);
    }
  };

  const handleSendCompanyNewsletterViaAutoMailer = async () => {
    const validTargets = selectedCompanyEmails.filter((e) => e.includes('@'));
    if (!compNlSubject.trim() || !compNlBody.trim() || validTargets.length === 0) {
      setError('Sélectionnez au moins un contact entreprise avec e-mail et renseignez objet + message.');
      return;
    }
    setCompNlSending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adminLogCompanyNewsletterRequest(bearerToken, {
        subject: compNlSubject.trim(),
        body: compNlBody.trim(),
        recipients: validTargets,
        sendViaServerMailer: true,
      });
      setNotice(
        `Newsletter B2B expédiée automatiquement à ${res.emailSentCount || validTargets.length} entreprise(s) via votre boîte connectée !`
      );
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’envoi automatique B2B.');
    } finally {
      setCompNlSending(false);
    }
  };

  const handleSendCompanyNewsletterViaGmail = async () => {
    if (!compNlSubject.trim() || !compNlBody.trim() || selectedCompanyEmails.length === 0) {
      setError('Sélectionnez au moins un contact entreprise et renseignez objet + message.');
      return;
    }
    if (!gmailAccessToken) {
      await onConnectGmail();
      return;
    }
    setCompNlSending(true);
    setError(null);
    setNotice(null);
    try {
      let sentOk = 0;
      for (const to of selectedCompanyEmails.slice(0, 25)) {
        await sendApplicationViaGmail({
          accessToken: gmailAccessToken,
          to,
          subject: compNlSubject.trim(),
          body: compNlBody.trim(),
        });
        sentOk += 1;
      }
      await adminLogCompanyNewsletterRequest(bearerToken, {
        subject: compNlSubject.trim(),
        body: compNlBody.trim(),
        recipients: selectedCompanyEmails,
      });
      setNotice(`Newsletter B2B envoyée via Gmail à ${sentOk} entreprise(s) et archivée.`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur envoi Gmail B2B.');
    } finally {
      setCompNlSending(false);
    }
  };

  const gmailWebComposeHref = useMemo(() => {
    const bcc = selectedCompanyEmails.join(',');
    const su = encodeURIComponent(compNlSubject || 'Partenariat Recrutement EVOLYS');
    const body = encodeURIComponent(compNlBody || '');
    return `https://mail.google.com/mail/?view=cm&bcc=${encodeURIComponent(bcc)}&su=${su}&body=${body}`;
  }, [selectedCompanyEmails, compNlSubject, compNlBody]);

  const relayStatusBadge = (status: RelayApplicationStatus) => {
    switch (status) {
      case 'queued_10m':
        return {
          label: isEn ? 'Pending Direct Send' : 'En attente d’envoi direct',
          bg: 'var(--status-warn-bg)',
          color: 'var(--status-warn)',
        };
      case 'sent_to_company':
        return {
          label: isEn ? 'Sent by EVOLYS' : 'Envoyée entreprise',
          bg: 'var(--accent-soft)',
          color: 'var(--accent-text)',
        };
      case 'interview_invited':
        return {
          label: isEn ? 'Interview Invited' : 'Entretien demandé',
          bg: 'var(--status-ok-bg)',
          color: 'var(--status-ok)',
        };
      case 'declined':
        return {
          label: isEn ? 'Declined' : 'Refus entreprise',
          bg: 'var(--status-err-bg)',
          color: 'var(--status-err)',
        };
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6">
      {/* Header Banner */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-2.5 text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
              <EvolysSquircleIcon variant="shield" tone="blue" size="sm" />
              <span>{isEn ? 'EVOLYS Administration Console' : 'Console Administrateur EVOLYS'}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
              {isEn ? 'Operations, Applications & Newsletters' : 'Pilotage Utilisateurs, Candidatures & Newsletters'}
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              {currentUser.email} · Expéditeur officiel : <span className="font-semibold">evolys.support@icloud.com</span>
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
            <button
              type="button"
              onClick={() => void handleManualCloudBackup()}
              disabled={syncingVault}
              title={
                lastCloudSyncAt
                  ? `Dernière sauvegarde cloud à ${lastCloudSyncAt}`
                  : 'Sauvegarder comptes, contacts et candidatures dans le coffre cloud'
              }
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl sm:rounded-full hover:border-[var(--accent)] whitespace-nowrap cursor-pointer transition-colors"
            >
              {syncingVault ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Cloud className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />}
              <span className="truncate">{isEn ? 'Cloud Vault' : 'Coffre Cloud'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMailPanelOpen((o) => !o)}
              className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl sm:rounded-full border whitespace-nowrap cursor-pointer transition-colors ${
                overview?.adminMailConfig?.configured
                  ? 'bg-[var(--status-ok-bg)] border-[var(--status-ok)]/50 text-[var(--status-ok)]'
                  : 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent-text)]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {overview?.adminMailConfig?.configured
                  ? `${overview.adminMailConfig.provider.toUpperCase()} Auto`
                  : 'Gmail / iCloud'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSection('users')}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl sm:rounded-full hover:border-[var(--accent)] whitespace-nowrap cursor-pointer transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
              <span className="truncate">{isEn ? 'Audit & Batch' : 'Audit & Batch'}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadOverview(false)}
              disabled={loading}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl sm:rounded-full hover:border-[var(--accent)] whitespace-nowrap cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
              <span className="truncate">{isEn ? 'Refresh' : 'Actualiser'}</span>
            </button>
          </div>
        </div>

        {isFirebaseCloudEnabled() && !canRunAdminFirestoreRealtime() && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/30">
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-bold text-[var(--accent-text)]">
                {isEn
                  ? 'Firestore Cloud Sync Disconnected'
                  : 'Synchronisation Cloud Firestore en attente'}
              </p>
              <p className="text-[11.5px] text-[var(--text-secondary)]">
                {isEn
                  ? 'Connect your verified Admin Google account to pull saved users and backups from Firestore into the server.'
                  : 'Connectez votre compte Google Admin pour restaurer les utilisateurs et sauvegardes enregistrés dans Firestore.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleConnectAndRestoreFirestore()}
              disabled={syncingVault}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-full bg-[var(--accent)] text-white text-xs font-semibold shadow-xs hover:opacity-90 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              {syncingVault ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Cloud className="w-3.5 h-3.5" />
              )}
              {isEn ? 'Connect & Restore Accounts' : 'Restaurer les comptes Firestore'}
            </button>
          </div>
        )}

        <div className="pt-2 border-t border-[var(--border-hairline)]">
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5 p-1.5 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl w-full">
            {(
              [
                {
                  id: 'applications' as const,
                  label: isEn ? 'Applications' : 'Candidatures',
                  icon: Send,
                  count: overview?.stats.totalApplications ?? 0,
                  alert: (overview?.stats.pending10mCount ?? 0) > 0,
                },
                {
                  id: 'users' as const,
                  label: isEn ? 'Users' : 'Mes utilisateurs',
                  icon: Users,
                  count: overview?.stats.totalUsers ?? 0,
                  alert: false,
                },
                {
                  id: 'contacts' as const,
                  label: isEn ? 'AI Contacts' : 'Contacts IA',
                  icon: Building2,
                  count:
                    overview?.stats.companyContactsCount ?? overview?.companyContacts?.length ?? 0,
                  alert: false,
                },
                {
                  id: 'notifications' as const,
                  label: isEn ? 'Notifications' : 'Notifications',
                  icon: Bell,
                  count:
                    overview?.stats.adminNotificationsCount ??
                    overview?.adminNotifications?.length ??
                    0,
                  alert: false,
                },
                {
                  id: 'moderation' as const,
                  label: isEn ? 'AI Anti-Abuse' : 'Anti-Abus IA',
                  icon: AlertTriangle,
                  count: overview?.stats.abuseIncidentCount ?? 0,
                  alert: (overview?.stats.abuseIncidentCount ?? 0) > 0,
                },
                {
                  id: 'newsletter' as const,
                  label: 'Newsletter',
                  icon: Mail,
                  count: overview?.newsletters.length ?? 0,
                  alert: false,
                },
                {
                  id: 'missions' as const,
                  label: isEn ? 'Promo Missions' : 'Missions & Contenus',
                  icon: Gift,
                  count: overview?.stats.pendingPromoTasksCount ?? overview?.promoTasks?.length ?? 0,
                  alert: (overview?.stats.pendingPromoTasksCount ?? 0) > 0,
                },
                {
                  id: 'boutique' as const,
                  label: isEn ? 'Boutique' : 'Boutique',
                  icon: ShoppingBag,
                  count: overview?.stats.boutiqueOrdersCount ?? overview?.boutiqueOrders?.length ?? 0,
                  alert: false,
                },
                {
                  id: 'academy' as const,
                  label: isEn ? 'Academy & Docs' : 'Formation & Docs',
                  icon: GraduationCap,
                  count:
                    (overview?.stats.academyDocumentsCount ?? overview?.academyDocuments?.length ?? 0) +
                    (overview?.stats.academyCommunityCount ?? overview?.academyCommunityCourses?.length ?? 0),
                  alert: false,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSection(tab.id)}
                  className={`min-h-[38px] w-full sm:w-auto inline-flex items-center justify-between sm:justify-start gap-1.5 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold rounded-xl sm:rounded-full cursor-pointer transition-colors ${
                    section === tab.id
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-surface)] sm:bg-transparent'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <Icon
                      className="w-3.5 h-3.5 shrink-0"
                      style={
                        section === tab.id
                          ? { color: '#ffffff' }
                          : tab.id === 'moderation' && tab.alert
                            ? { color: 'var(--status-err)' }
                            : { color: 'var(--accent-text)' }
                      }
                    />
                    <span className="truncate">{tab.label}</span>
                  </span>
                  <span
                    className={`font-mono-tabular text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${
                      section === tab.id ? 'bg-white/20 text-white' : 'bg-[var(--bg-elevated)]'
                    }`}
                    style={
                      section !== tab.id && tab.id === 'moderation' && tab.alert
                        ? { backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }
                        : undefined
                    }
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-[18px] border text-xs font-medium flex items-center gap-2"
          style={{
            backgroundColor: 'var(--status-err-bg)',
            color: 'var(--status-err)',
            borderColor: 'var(--status-err)',
          }}
        >
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          className="p-4 rounded-[18px] border text-xs font-medium flex items-center gap-2"
          style={{
            backgroundColor: 'var(--status-ok-bg)',
            color: 'var(--status-ok)',
            borderColor: 'var(--status-ok)',
          }}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Top KPI Cards */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-4 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {isEn ? 'Total Users' : 'Utilisateurs inscrits'}
            </p>
            <p className="text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
              {overview.stats.totalUsers}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--accent-text)]">
                {overview.stats.standardUsers ?? overview.stats.subscribedUsers} perso ·{' '}
                {overview.stats.businessUsers ?? 0} business
              </span>{' '}
              · {overview.stats.nonSubscribedUsers} essai
            </p>
          </div>

          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-4 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {isEn ? 'Est. MRR ($0.99 & $2.99)' : 'Revenu mensuel estimé'}
            </p>
            <p className="text-2xl font-bold font-mono-tabular text-[var(--accent-text)]">
              {overview.stats.estimatedMrrUsd} $
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              0,99 $ Perso & 2,99 $ Business · Paystack
            </p>
          </div>

          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-4 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {isEn ? 'Pending Direct Send' : 'En attente d’envoi direct'}
            </p>
            <p className="text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
              {overview.stats.pending10mCount}{' '}
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                à relancer
              </span>
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {overview.stats.sentCount} envoyée(s) · {overview.stats.interviewCount} entretien(s)
            </p>
          </div>

          <div
            onClick={() => setSection('moderation')}
            className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] hover:border-[var(--accent)] rounded-[20px] p-4 space-y-1 cursor-pointer transition-colors"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {isEn ? 'AI Anti-Abuse Alerts' : 'Alertes Anti-Abus IA'}
            </p>
            <p
              className="text-2xl font-bold font-mono-tabular"
              style={{
                color:
                  (overview.stats.abuseIncidentCount ?? 0) > 0
                    ? 'var(--status-err)'
                    : 'var(--text-primary)',
              }}
            >
              {overview.stats.abuseIncidentCount ?? 0}{' '}
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                active(s)
              </span>
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {overview.stats.warnedUsersCount ?? 0} averti(s) · {overview.stats.bannedCount ?? 0} banni(s)
            </p>
          </div>
        </div>
      )}

      {/* Automated Admin Mailer Panel (Gmail & iCloud SMTP + Gmail 1-Click OAuth) */}
      {overview && (mailPanelOpen || section === 'newsletter') && (
        <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-[14px] bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                  Messagerie Automatique Admin (Gmail & iCloud sécurisé)
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {overview.adminMailConfig?.configured
                    ? `Active (${overview.adminMailConfig.provider.toUpperCase()}) : ${overview.adminMailConfig.senderEmail} — utilisée automatiquement pour l’envoi direct immédiat (3 PDF) et les newsletters B2B.`
                    : 'Connectez votre adresse Gmail ou iCloud (mot de passe d’application) ou définissez les variables SMTP serveur pour l’envoi direct immédiat.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void onConnectGmail()}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--accent)] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Mail className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                {gmailAccessToken ? 'OAuth Gmail prêt' : 'Autoriser Gmail OAuth'}
              </button>
              {mailPanelOpen && section !== 'newsletter' && (
                <button
                  type="button"
                  onClick={() => setMailPanelOpen(false)}
                  className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Fermer
                </button>
              )}
            </div>
          </div>

          <form onSubmit={handleSaveMailConfig} className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'gmail' as const, label: 'Gmail (artifexoption@gmail.com)' },
                  { id: 'icloud' as const, label: 'iCloud Mail (evolys.support@icloud.com)' },
                  { id: 'custom' as const, label: 'Autre SMTP' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setMailProvider(p.id);
                    if (p.id === 'icloud' && (!mailSenderEmail || mailSenderEmail.endsWith('@gmail.com'))) {
                      setMailSenderEmail('evolys.support@icloud.com');
                    } else if (p.id === 'gmail' && (!mailSenderEmail || mailSenderEmail.endsWith('@icloud.com'))) {
                      setMailSenderEmail('artifexoption@gmail.com');
                    }
                  }}
                  className={`min-h-[34px] px-3.5 py-1 text-xs font-semibold rounded-full border cursor-pointer whitespace-nowrap transition-colors ${
                    mailProvider === p.id
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                      : 'bg-[var(--bg-grouped)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-4">
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                  E-mail expéditeur *
                </label>
                <input
                  type="email"
                  required
                  value={mailSenderEmail}
                  onChange={(e) => setMailSenderEmail(e.target.value)}
                  placeholder={mailProvider === 'icloud' ? 'evolys.support@icloud.com' : 'artifexoption@gmail.com'}
                  className="w-full min-h-[40px] px-3 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                />
              </div>
              <div className="md:col-span-4">
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                  Mot de passe d’application {overview.adminMailConfig?.hasPassword ? '(enregistré)' : '*'}
                </label>
                <input
                  type="password"
                  value={mailAppPassword}
                  onChange={(e) => setMailAppPassword(e.target.value)}
                  placeholder={
                    overview.adminMailConfig?.hasPassword
                      ? '•••••••••••• (laisser vide pour conserver)'
                      : '16 caractères (App Password)'
                  }
                  className="w-full min-h-[40px] px-3 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                />
              </div>
              <div className="md:col-span-4">
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                  Nom affiché aux entreprises
                </label>
                <input
                  type="text"
                  value={mailSenderName}
                  onChange={(e) => setMailSenderName(e.target.value)}
                  placeholder="EVOLYS Candidatures"
                  className="w-full min-h-[40px] px-3 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                />
              </div>
            </div>

            {mailProvider === 'custom' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={mailSmtpHost}
                  onChange={(e) => setMailSmtpHost(e.target.value)}
                  placeholder="Hôte SMTP (ex : smtp.mail.me.com)"
                  className="min-h-[40px] px-3 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                />
                <input
                  type="number"
                  value={mailSmtpPort}
                  onChange={(e) => setMailSmtpPort(e.target.value)}
                  placeholder="Port (587 ou 465)"
                  className="min-h-[40px] px-3 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                />
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[var(--text-secondary)]">
                {mailProvider === 'icloud'
                  ? 'Apple iCloud (smtp.mail.me.com:587) : générez un mot de passe d’application sur account.apple.com → Connexion et sécurité.'
                  : mailProvider === 'gmail'
                    ? 'Google Gmail (smtp.gmail.com:465) : activez la validation en 2 étapes → Mots de passe des applications sur myaccount.google.com.'
                    : 'Vos identifiants sont chiffrés en AES-256-GCM et sauvegardés dans le coffre cloud.'}
              </p>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="submit"
                  disabled={savingMail}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-full active:scale-[0.985] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {savingMail ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  Enregistrer & Vérifier SMTP
                </button>
                {overview.adminMailConfig?.configured && (
                  <>
                    <button
                      type="button"
                      disabled={testingMail}
                      onClick={() => void handleTestMailConfig()}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {testingMail ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      Tester l’envoi
                    </button>
                    <button
                      type="button"
                      disabled={savingMail}
                      onClick={() => void handleDeleteMailConfig()}
                      className="min-h-[38px] inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] whitespace-nowrap shrink-0 cursor-pointer"
                      style={{ color: 'var(--status-err)' }}
                    >
                      Déconnecter
                    </button>
                  </>
                )}
              </div>
            </div>
          </form>
        </section>
      )}

      {loading && !overview ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-12 text-center space-y-3">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-text)] mx-auto" />
          <p className="text-xs font-semibold text-[var(--text-secondary)]">
            Chargement des données en temps réel EVOLYS...
          </p>
        </div>
      ) : null}

      {/* SECTION 1: REAL-TIME APPLICATIONS RELAY */}
      {overview && section === 'applications' && (
        <div className="space-y-4">
          {/* Dedicated Queued 10m Manual Override Console */}
          <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[var(--accent-text)]" />
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  {isEn
                    ? `Direct Dispatch Fallbacks (${queuedRelays.length})`
                    : `Relances / Envois directs en attente (${queuedRelays.length})`}
                </h2>
              </div>
              <span className="text-[11px] text-[var(--text-secondary)]">
                {isEn
                  ? 'Only applications missing an HR email or active SMTP appear here for manual retry'
                  : 'Seuls les dossiers sans e-mail RH ou SMTP actif apparaissent ici pour relance'}
              </span>
            </div>

            {queuedRelays.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                {isEn
                  ? 'All applications have been dispatched directly with no pending fallback.'
                  : 'Toutes les candidatures ont été envoyées directement ; aucune relance en attente.'}
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {queuedRelays.map((qr) => {
                  const busy = busyRelayId === qr.id;
                  return (
                    <div
                      key={qr.id}
                      className="py-3 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {qr.candidateName} → {qr.jobTitle} ({qr.company})
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                          {qr.autoSendEnabled
                            ? formatCountdown(qr.scheduledSendAt, nowMs)
                            : 'Envoi automatique en pause'}
                          {qr.companyEmail ? ` · Destinataire : ${qr.companyEmail}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDispatchNow(qr)}
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-full cursor-pointer"
                        >
                          {busy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          {isEn ? 'Dispatch Now' : 'Envoyer maintenant'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleAuto(qr)}
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--accent)] cursor-pointer"
                        >
                          <PauseCircle className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                          {qr.autoSendEnabled
                            ? isEn
                              ? 'Disable Auto-Send'
                              : 'Désactiver l’envoi auto'
                            : isEn
                              ? 'Enable Auto-Send'
                              : 'Réactiver l’envoi auto'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl sm:rounded-full w-full sm:w-fit">
              {(
                [
                  { id: 'all', label: 'Toutes' },
                  { id: 'queued_10m', label: 'En attente RH/SMTP' },
                  { id: 'sent_to_company', label: 'Envoyées entreprise' },
                  { id: 'interview_invited', label: 'Entretien (Oui)' },
                  { id: 'declined', label: 'Refus (Non)' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAppFilter(f.id)}
                  className={`min-h-[34px] px-3.5 py-1 text-xs font-semibold rounded-full cursor-pointer transition-colors ${
                    appFilter === f.id
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Envoi direct immédiat des 3 PDF au clic du candidat (avec recherche d’e-mail RH auto)
            </p>
          </div>

          {filteredRelays.length === 0 ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-10 text-center space-y-2">
              <Send className="w-8 h-8 text-[var(--accent-text)] mx-auto opacity-80" />
              <p className="text-sm font-bold text-[var(--text-primary)]">
                Aucune candidature dans cette file pour le moment
              </p>
              <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                Dès qu’un candidat clique sur « Candidature simple EVOLYS » sur une offre, son dossier complet (3 PDF + fiche IA) apparaît ici en temps réel.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredRelays.map((relay) => {
                const badge = relayStatusBadge(relay.status);
                const isBusy = busyRelayId === relay.id;
                const { subject, body, feedbackUrl } = buildRelayEmailContent(relay);
                const recipientVal = companyEmails[relay.id] ?? relay.companyEmail ?? '';
                const gmailComposeLink = `https://mail.google.com/mail/?view=cm&to=${encodeURIComponent(
                  recipientVal
                )}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

                return (
                  <article
                    key={relay.id}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-6 space-y-4"
                  >
                    {/* Card Header */}
                    <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="text-[11px] font-bold px-2.5 py-0.5 rounded-full"
                            style={{ backgroundColor: badge.bg, color: badge.color }}
                          >
                            {badge.label}
                          </span>
                          <span className="text-[11px] font-mono-tabular font-semibold px-2.5 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                            ATS {relay.atsScore}/100 · Match {relay.matchScore}%
                          </span>
                          {relay.status === 'queued_10m' && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-text)]">
                              <Clock className="w-3.5 h-3.5" />
                              {relay.autoSendEnabled
                                ? formatCountdown(relay.scheduledSendAt, nowMs)
                                : 'Envoi auto mis en pause'}
                            </span>
                          )}
                        </div>
                        <h3 className="text-base font-bold text-[var(--text-primary)]">
                          {relay.candidateName} → {relay.jobTitle} ({relay.company})
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {relay.candidateEmail || 'Sans e-mail'} · {relay.candidatePhone || 'Sans tél'}
                          {relay.jobLocation ? ` · ${relay.jobLocation}` : ''} · Reçue le{' '}
                          {new Date(relay.createdAt).toLocaleString('fr-FR')}
                        </p>
                        {(relay.companyPhone || relay.contactInfo || sanitizeHttpUrl(relay.jobUrl)) && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px] pt-0.5">
                            {(relay.companyPhone || relay.contactInfo) && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold">
                                <Phone className="w-3 h-3 shrink-0" />
                                {relay.contactInfo || relay.companyPhone}
                              </span>
                            )}
                            {sanitizeHttpUrl(relay.jobUrl) && (
                              <a
                                href={sanitizeHttpUrl(relay.jobUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-[var(--accent-text)] hover:underline"
                              >
                                <ExternalLink className="w-3 h-3" />
                                Source de l’offre
                              </a>
                            )}
                          </div>
                        )}
                        {relay.candidateNote && (
                          <p className="text-xs text-[var(--text-secondary)] italic">
                            Note candidat : « {relay.candidateNote} »
                          </p>
                        )}
                      </div>

                      {relay.status === 'queued_10m' && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDispatchNow(relay)}
                            className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-full cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            {isEn ? 'Dispatch Now' : 'Envoyer maintenant'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleAuto(relay)}
                            className="min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--accent)] cursor-pointer"
                          >
                            {relay.autoSendEnabled
                              ? isEn
                                ? 'Disable Auto-Send'
                                : 'Désactiver l’envoi auto'
                              : isEn
                                ? 'Enable Auto-Send'
                                : 'Réactiver l’envoi auto'}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* 3 AI Deliverables PDF + Recruiter Link */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                      <div className="lg:col-span-7 space-y-3">
                        <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                          3 fichiers prêts pour l’entreprise :
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                exportCvToPdf(relay.cvData, 'evolys-modern', language);
                              } catch (err) {
                                setError(
                                  err instanceof Error ? err.message : 'Erreur lors de l’export PDF du CV.'
                                );
                              }
                            }}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[var(--bg-grouped)] border border-[var(--border-hairline)] hover:border-[var(--accent)] rounded-full cursor-pointer transition-colors"
                          >
                            <Download className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                            1. CV ATS (PDF)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                exportCoverLetterToPdf(
                                  relay.coverLetterText,
                                  relay.candidateName,
                                  relay.company
                                );
                              } catch (err) {
                                setError(
                                  err instanceof Error
                                    ? err.message
                                    : 'Erreur lors de l’export PDF de la lettre.'
                                );
                              }
                            }}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[var(--bg-grouped)] border border-[var(--border-hairline)] hover:border-[var(--accent)] rounded-full cursor-pointer transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                            2. Lettre (PDF)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                exportAdminDossierToPdf(relay, language);
                              } catch (err) {
                                setError(
                                  err instanceof Error
                                    ? err.message
                                    : 'Erreur lors de l’export PDF de la fiche IA.'
                                );
                              }
                            }}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[var(--bg-grouped)] border border-[var(--border-hairline)] hover:border-[var(--accent)] rounded-full cursor-pointer transition-colors"
                          >
                            <FileBarChart2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                            3. Fiche Analyse & Stats IA (PDF)
                          </button>
                        </div>

                        {/* Recruiter Public Feedback Form Link */}
                        <div className="p-3 rounded-[16px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold text-[var(--text-primary)]">
                              Formulaire rattaché au recruteur (Oui / Non + Entretien)
                            </p>
                            <p className="text-[11px] font-mono-tabular text-[var(--text-secondary)] truncate">
                              {feedbackUrl}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleCopyText(feedbackUrl, `fb_${relay.id}`)}
                              className="min-h-[32px] inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-full cursor-pointer"
                            >
                              {copiedId === `fb_${relay.id}` ? (
                                <Check className="w-3 h-3" style={{ color: 'var(--status-ok)' }} />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              {copiedId === `fb_${relay.id}` ? 'Copié' : 'Copier'}
                            </button>
                            {sanitizeHttpUrl(feedbackUrl) && (
                              <a
                                href={sanitizeHttpUrl(feedbackUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[32px] inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full"
                              >
                                Ouvrir
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Dispatch Controls */}
                      <div className="lg:col-span-5 space-y-2.5 p-4 rounded-[18px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)]">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-[11px] font-bold text-[var(--text-secondary)]">
                            E-mail de l’entreprise destinataire
                          </label>
                          <button
                            type="button"
                            disabled={findingEmailRelayId === relay.id}
                            onClick={() => void handleFindCompanyEmail(relay)}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full hover:opacity-85 disabled:opacity-50 cursor-pointer"
                          >
                            {findingEmailRelayId === relay.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Search className="w-3 h-3" />
                            )}
                            Chercher e-mail RH (IA)
                          </button>
                        </div>
                        <input
                          type="email"
                          value={recipientVal}
                          onChange={(e) =>
                            setCompanyEmails((prev) => ({ ...prev, [relay.id]: e.target.value }))
                          }
                          placeholder="recrutement@entreprise.com"
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                        />
                        {!recipientVal && (
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            Aucun e-mail RH détecté sur ce portail — cliquez « Chercher e-mail RH (IA) » ou saisissez-le ci-dessus.
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDispatchNow(relay)}
                            className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-full cursor-pointer"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Send className="w-3.5 h-3.5" />
                            )}
                            {relay.status === 'queued_10m'
                              ? 'Envoyer à l’entreprise (EVOLYS)'
                              : 'Renvoyer & Notifier candidat'}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDispatchViaGmailAdmin(relay)}
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full cursor-pointer"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            {gmailAccessToken ? 'Via Gmail' : 'Connecter Gmail'}
                          </button>

                          <a
                            href={sanitizeHttpUrl(gmailComposeLink)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[40px] inline-flex items-center justify-center gap-1 px-3.5 py-2 text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-full hover:border-[var(--accent)]"
                          >
                            Gmail Web
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                    </div>

                    {/* Recruiter Response & AI Candidate Notification */}
                    {(relay.recruiterFeedback || relay.aiCandidateMessage) && (
                      <div className="p-4 rounded-[18px] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] space-y-3">
                        {relay.recruiterFeedback && (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs font-bold">
                              {relay.recruiterFeedback.decision === 'yes' ? (
                                <>
                                  <Calendar className="w-4 h-4" style={{ color: 'var(--status-ok)' }} />
                                  <span style={{ color: 'var(--status-ok)' }}>
                                    Réponse Recruteur : OUI (Entretien{' '}
                                    {relay.recruiterFeedback.interviewDate || 'à confirmer'}{' '}
                                    {relay.recruiterFeedback.interviewTime || ''})
                                  </span>
                                </>
                              ) : (
                                <>
                                  <XCircle className="w-4 h-4" style={{ color: 'var(--status-err)' }} />
                                  <span style={{ color: 'var(--status-err)' }}>
                                    Réponse Recruteur : NON (Refus)
                                  </span>
                                </>
                              )}
                            </div>
                            <span className="text-[11px] text-[var(--text-secondary)]">
                              {relay.recruiterFeedback.recruiterName || 'Recruteur'} ·{' '}
                              {new Date(relay.recruiterFeedback.respondedAt).toLocaleString('fr-FR')}
                            </span>
                          </div>
                        )}

                        <div className="space-y-2">
                          <label className="block text-[11px] font-bold text-[var(--text-secondary)]">
                            Message rédigé par EVOLYS IA pour le candidat :
                          </label>
                          <textarea
                            rows={4}
                            value={candidateMsgs[relay.id] ?? relay.aiCandidateMessage ?? ''}
                            onChange={(e) =>
                              setCandidateMsgs((prev) => ({ ...prev, [relay.id]: e.target.value }))
                            }
                            className="w-full p-3 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px] leading-relaxed"
                          />
                          <div className="flex justify-end">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleNotifyCandidate(relay)}
                              className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-full cursor-pointer"
                            >
                              <Bell className="w-3.5 h-3.5" />
                              Envoyer / Relancer la notification au candidat
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: MES UTILISATEURS & AUDIT INSCRITS */}
      {overview && section === 'users' && (
        <div className="space-y-4">
          {/* Exact Registration Audit Diagnostic Card */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-4 sm:p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent-text)]">
                  Audit exact des comptes inscrits
                </p>
                <p className="text-sm font-bold text-[var(--text-primary)]">
                  {overview.users.length} compte(s) inscrit(s) répertorié(s) (en ligne et hors-ligne)
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                  Serveur actuel : {overview.auditInfo?.serverUsersCount ?? overview.users.length}
                  {typeof overview.auditInfo?.supabaseAuthUsersCount === 'number' &&
                  overview.auditInfo.supabaseAuthUsersCount > 0
                    ? ` · Supabase Auth : ${overview.auditInfo.supabaseAuthUsersCount}`
                    : ''}
                  {` · Stockage : ${
                    overview.auditInfo?.cloudStoreDriver === 'mongodb'
                      ? 'MongoDB Atlas (Persistant · 0 config SQL)'
                      : overview.auditInfo?.cloudStoreDriver === 'mongodb+kv'
                        ? 'MongoDB Atlas + Upstash Redis (Persistant)'
                        : overview.auditInfo?.cloudStoreDriver === 'mongodb+supabase'
                          ? 'MongoDB Atlas + Supabase (Double persistance active)'
                          : overview.auditInfo?.cloudStoreDriver === 'mongodb+supabase+kv'
                            ? 'MongoDB Atlas + Supabase + Upstash (Triple persistance)'
                            : overview.auditInfo?.cloudStoreDriver === 'supabase+kv'
                              ? 'Supabase + Upstash Redis (Double persistance active)'
                              : overview.auditInfo?.cloudStoreDriver === 'supabase'
                                ? 'Supabase PostgreSQL (Persistant)'
                                : overview.auditInfo?.cloudStoreDriver === 'kv'
                                  ? 'Upstash Redis / KV (Persistant)'
                                  : overview.auditInfo?.isEphemeralVercelTmp
                                    ? 'Serveur /tmp (Ajoutez MongoDB Atlas pour rendre permanent)'
                                    : 'Disque local serveur'
                  }`}
                  {overview.auditInfo?.lastAutoApplyCronDate
                    ? ` · Dernier batch auto : ${overview.auditInfo.lastAutoApplyCronDate}`
                    : ''}
                </p>
              </div>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                {isFirebaseCloudEnabled() && !canRunAdminFirestoreRealtime() && (
                  <button
                    type="button"
                    disabled={runningAudit}
                    onClick={() => void handleConnectGoogleAdminAudit()}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-xs font-semibold text-[var(--accent-text)] cursor-pointer"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    <span>Synchroniser Google Cloud</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={runningAudit}
                  onClick={() => void loadOverview(false, true)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer hover:border-[var(--accent)] transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${runningAudit ? 'animate-spin' : ''}`} />
                  <span>{runningAudit ? 'Audit en cours...' : 'Actualiser l’audit'}</span>
                </button>
                <button
                  type="button"
                  disabled={busyBackup}
                  onClick={() => void handleDownloadJsonBackup()}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer hover:border-[var(--accent)] transition-colors disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Sauvegarde (.json)</span>
                </button>
                <label className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer hover:border-[var(--accent)] transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Importer (.json)</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImportJsonBackup(f);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  disabled={runningBatchCron}
                  onClick={() => void handleRunDailyBatchNow()}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {runningBatchCron ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Clock className="w-3.5 h-3.5" />
                  )}
                  <span>Exécuter le batch IA</span>
                </button>
              </div>
            </div>

            {overview.auditInfo?.cloudSyncError && (
              <div
                className="rounded-[16px] p-3 text-xs leading-relaxed border border-red-300/60"
                style={{ backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }}
              >
                <strong>Erreur de synchronisation base de données :</strong>{' '}
                {overview.auditInfo.cloudSyncError}. Exécutez le script SQL propre{' '}
                <code className="px-1 py-0.5 rounded bg-[var(--bg-surface)]">
                  supabase/migrations/20261214_clean_database_v2.sql
                </code>{' '}
                dans Supabase → SQL Editor.
              </div>
            )}

            {overview.auditInfo?.isEphemeralVercelTmp && (
              <div className="rounded-[16px] bg-[var(--accent-soft)] border border-[var(--accent)]/30 p-3 text-xs text-[var(--text-primary)] leading-relaxed space-y-1">
                <p>
                  <strong>Configuration Base de données permanente sur Vercel (evolys-ai) :</strong>{' '}
                  actuellement ce serveur utilise <code className="px-1 py-0.5 rounded bg-[var(--bg-surface)]">/tmp</code> (temporaire entre redéploiements).
                </p>
                <p>
                  1) Dans Vercel → <strong>Settings → Integrations</strong>, supprimez les anciennes intégrations Marketplace bloquées puis ajoutez soit <strong>Upstash Redis</strong> (onglet Storage), soit un projet <strong>Supabase</strong> propre avec <code className="px-1 py-0.5 rounded bg-[var(--bg-surface)]">SUPABASE_URL</code> + <code className="px-1 py-0.5 rounded bg-[var(--bg-surface)]">SUPABASE_SERVICE_ROLE_KEY</code> et le script <code className="px-1 py-0.5 rounded bg-[var(--bg-surface)]">20261214_clean_database_v2.sql</code>.
                </p>
                <p className="text-[var(--text-secondary)]">
                  Tous les utilisateurs déjà inscrits ces 3 dernières semaines qui ouvrent l’application sont automatiquement audités, récupérés avec leurs CV et sauvegardés dans la nouvelle base dès leur visite sans recréer de compte.
                </p>
              </div>
            )}
          </div>

          {/* Live User Activity Audit Feed */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Activité en temps réel dans l’application
                </h3>
              </div>
              <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                {(overview.activityLogs || []).length} événement(s) récent(s)
              </span>
            </div>

            {!overview.activityLogs || overview.activityLogs.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                Aucune activité enregistrée pour l’instant. Dès qu’un utilisateur s’inscrit, se connecte, analyse un CV, génère une lettre, postule ou suit un module Academy, l’action apparaît ici en direct.
              </p>
            ) : (
              <div className="max-h-64 overflow-y-auto divide-y divide-[var(--border-hairline)] pr-1">
                {overview.activityLogs.slice(0, 40).map((act) => (
                  <div
                    key={act.id}
                    className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--accent-soft)] text-[var(--accent-text)] shrink-0">
                        {act.actionType === 'account_audit_recovered'
                          ? 'Audit récupéré'
                          : act.actionType === 'register'
                            ? 'Inscription'
                            : act.actionType === 'login'
                              ? 'Connexion'
                              : act.actionType === 'easy_apply'
                                ? 'Candidature'
                                : act.actionType === 'cv_photo'
                                  ? 'Photo CV'
                                  : act.actionType === 'cv_voice'
                                    ? 'Note vocale'
                                    : act.actionType === 'cv_analyze' || act.actionType === 'cv_recreate' || act.actionType === 'cv_create' || act.actionType === 'cv_tailor'
                                      ? 'CV / IA'
                                      : act.actionType === 'academy_course' || act.actionType === 'academy_lesson'
                                        ? 'Academy'
                                        : act.actionType === 'scholarship_search' || act.actionType === 'scholarship_sim'
                                          ? 'Bourses'
                                          : act.actionType === 'freelance_post' || act.actionType === 'freelance_connect' || act.actionType === 'freelance_search'
                                            ? 'Freelance'
                                            : act.actionType === 'job_search'
                                              ? 'Offres'
                                              : 'Action'}
                      </span>
                      <span className="font-semibold text-[var(--text-primary)] truncate">
                        {act.userName || act.userEmail || act.uid}
                      </span>
                      <span className="text-[var(--text-secondary)] truncate">
                        — {act.label}
                        {act.detail ? ` (${act.detail})` : ''}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)] shrink-0">
                      {new Date(act.createdAt).toLocaleString('fr-FR', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl sm:rounded-full w-full sm:w-fit">
              {(
                [
                  { id: 'all', label: `Tous (${overview.stats.totalUsers})` },
                  { id: 'subscribed', label: `Abonnés (${overview.stats.subscribedUsers})` },
                  { id: 'business', label: `Business 2,99 $ (${overview.stats.businessUsers ?? 0})` },
                  { id: 'warned', label: `Avertis (${overview.stats.warnedUsersCount ?? 0})` },
                  {
                    id: 'non_subscribed',
                    label: `Essai (${overview.stats.nonSubscribedUsers})`,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setUserFilter(f.id)}
                  className={`min-h-[34px] px-3.5 py-1 text-xs font-semibold rounded-full cursor-pointer transition-colors ${
                    userFilter === f.id
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Rechercher nom, e-mail, pays, métier..."
                className="w-full min-h-[40px] pl-10 pr-4 py-2 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] focus:border-[var(--accent)] outline-none rounded-full"
              />
            </div>
          </div>

          {generatedRecovery && (
            <div className="p-4 rounded-[18px] bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-[var(--accent-text)]">
                  Code de secours unique pour {generatedRecovery.label} (valable {generatedRecovery.expiresMinutes} min)
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Communiquez ce code à 6 chiffres à l’utilisateur pour qu’il réinitialise son mot de passe via « Mot de passe oublié ? ».
                </p>
              </div>
              <div className="flex items-center gap-2">
                <code className="px-3.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] font-mono text-base font-extrabold tracking-[0.25em] text-[var(--text-primary)] select-all">
                  {generatedRecovery.code}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(generatedRecovery.code).catch(() => {});
                    setCopiedId(`recovery-${generatedRecovery.uid}`);
                    setTimeout(() => setCopiedId(null), 2000);
                  }}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === `recovery-${generatedRecovery.uid}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedId === `recovery-${generatedRecovery.uid}` ? 'Copié' : 'Copier'}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredUsers.map((u) => {
              const isBiz =
                (u.plan === 'business' || u.plan === 'premium') &&
                u.subscriptionStatus === 'active';
              const isPerso = u.plan === 'standard' && u.subscriptionStatus === 'active';
              const isWarned = u.accountStatus === 'warned' || (u.warningCount || 0) > 0;
              const initials = `${u.firstName?.[0] || ''}${u.lastName?.[0] || ''}`.toUpperCase() || 'EV';
              const fullName = `${u.firstName} ${u.lastName}`.trim();

              return (
                <div
                  key={u.uid}
                  className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-4 sm:p-5 space-y-3"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    {u.photoDataUrl ? (
                      <img
                        src={u.photoDataUrl}
                        alt={fullName}
                        className="w-12 h-12 rounded-full object-cover border border-[var(--border-hairline)] shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-bold text-sm flex items-center justify-center shrink-0">
                        {initials}
                      </div>
                    )}
                    <div className="min-w-0 space-y-1 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                          {fullName}
                        </p>
                        {u.isAdmin && (
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--accent)] text-white">
                            Admin
                          </span>
                        )}
                        <span
                          className="text-[10px] font-bold px-2.5 py-0.5 rounded-full"
                          style={
                            isBiz || isPerso
                              ? { backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }
                              : {
                                  backgroundColor: 'var(--status-warn-bg)',
                                  color: 'var(--status-warn)',
                                }
                          }
                        >
                          {isBiz
                            ? 'Business · 2,99 $/mois'
                            : isPerso
                              ? 'Personnel · 0,99 $/mois'
                              : 'Essai 3j / Gratuit'}
                        </span>
                        {isWarned && (
                          <span
                            className="text-[10px] font-bold px-2.5 py-0.5 rounded-full"
                            style={{ backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }}
                          >
                            Averti ({u.warningCount || 1}) · Risque {u.abuseRiskScore || 0}%
                          </span>
                        )}
                        <span
                          className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                          style={
                            u.totpEnabled
                              ? { backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }
                              : { backgroundColor: 'var(--bg-grouped)', color: 'var(--text-secondary)' }
                          }
                        >
                          {u.totpEnabled ? '2FA Active' : 'Sans 2FA'}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] truncate">
                        {u.email || 'Sans e-mail'} {u.phone ? `· ${u.phone}` : ''}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {u.locality}
                        {u.targetRole ? ` · Poste : ${u.targetRole}` : ''}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-[var(--text-secondary)] pt-0.5">
                        {u.cvCount} CV · {u.applicationsCount} candidature(s) ·{' '}
                        {u.distinctCvProfilesCount || 0} profil(s) CV
                        {(u.academyCoursesCount || 0) > 0 || (u.academyXp || 0) > 0
                          ? ` · Academy: ${u.academyCoursesCount || 0} cours (${u.academyXp || 0} XP)`
                          : ''}
                        {(u.draftsCount || 0) > 0 ? ` · ${u.draftsCount} brouillon(s)` : ''}
                      </p>
                      {u.cvTitles && u.cvTitles.length > 0 && (
                        <p className="text-[11px] text-[var(--text-secondary)] truncate">
                          CV : {u.cvTitles.join(' · ')}
                        </p>
                      )}
                      {u.lastActionLabel && (
                        <p className="text-[11px] text-[var(--accent-text)] truncate">
                          Dernière action : {u.lastActionLabel}
                          {u.lastActionAt
                            ? ` (${new Date(u.lastActionAt).toLocaleString('fr-FR', {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })})`
                            : ''}
                        </p>
                      )}
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Inscrit le {new Date(u.createdAt).toLocaleDateString('fr-FR')}
                        {u.authSource ? ` (${u.authSource})` : ''}
                        {u.lastSeenAt
                          ? ` · Vu le : ${new Date(u.lastSeenAt).toLocaleString('fr-FR', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}`
                          : ' · Hors-ligne / Inactif'}
                      </p>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-1.5">
                    {!isPerso && (
                      <button
                        type="button"
                        disabled={busyUserUid === u.uid}
                        onClick={() => void handleSetUserPlan(u.uid, 'standard')}
                        className="min-h-[32px] px-3 py-1 text-[11px] font-semibold rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--accent)] cursor-pointer"
                      >
                        Activer 0,99 $
                      </button>
                    )}
                    {!isBiz && (
                      <button
                        type="button"
                        disabled={busyUserUid === u.uid}
                        onClick={() => void handleSetUserPlan(u.uid, 'business')}
                        className="min-h-[32px] px-3 py-1 text-[11px] font-semibold rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] cursor-pointer"
                      >
                        Business 2,99 $
                      </button>
                    )}
                    {(isPerso || isBiz) && !u.isAdmin && (
                      <button
                        type="button"
                        disabled={busyUserUid === u.uid}
                        onClick={() => void handleSetUserPlan(u.uid, 'trial')}
                        className="min-h-[32px] px-3 py-1 text-[11px] font-medium rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] cursor-pointer"
                      >
                        Essai 3j
                      </button>
                    )}
                    {!u.isAdmin && (
                      <>
                        <button
                          type="button"
                          disabled={busyUserUid === u.uid}
                          onClick={() => void handleGenerateRecoveryCode(u.uid, fullName)}
                          className="min-h-[32px] inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3 text-[var(--accent-text)]" />
                          Code MDP
                        </button>
                        <button
                          type="button"
                          disabled={busyUserUid === u.uid}
                          onClick={() => void handleWarnUser(u.uid, fullName)}
                          className="min-h-[32px] inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] cursor-pointer"
                          style={{ color: 'var(--status-warn)' }}
                        >
                          <AlertTriangle className="w-3 h-3" />
                          Avertir
                        </button>
                        {confirmDeleteUid === u.uid ? (
                          <div className="flex items-center gap-1 ml-auto">
                            <button
                              type="button"
                              disabled={busyUserUid === u.uid}
                              onClick={() => void handleDeleteUserPermanently(u.uid, fullName)}
                              className="min-h-[32px] px-3 py-1 text-[11px] font-semibold text-white rounded-full cursor-pointer"
                              style={{ backgroundColor: 'var(--status-err)' }}
                            >
                              Confirmer Ban
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUid(null)}
                              className="min-h-[32px] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] cursor-pointer"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busyUserUid === u.uid}
                            onClick={() => setConfirmDeleteUid(u.uid)}
                            className="min-h-[32px] inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] cursor-pointer ml-auto"
                            style={{ color: 'var(--status-err)' }}
                          >
                            <Trash2 className="w-3 h-3" />
                            Supprimer
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 2C: REAL-TIME AI JOB CONTACTS & USER VIEW/APPLY TRACKING */}
      {overview && section === 'contacts' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Contacts IA sauvegardés
              </p>
              <p className="text-2xl font-extrabold font-mono-tabular text-[var(--text-primary)] mt-1">
                {overview.companyContacts.length}
              </p>
            </div>
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Avec e-mail B2B
              </p>
              <p className="text-2xl font-extrabold font-mono-tabular text-[var(--accent-text)] mt-1">
                {overview.stats.contactsWithEmailCount ?? contactsWithEmail.length}
              </p>
            </div>
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Offres vues (utilisateurs)
              </p>
              <p className="text-2xl font-extrabold font-mono-tabular text-[var(--text-primary)] mt-1">
                {overview.stats.contactsViewedCount ??
                  overview.companyContacts.filter((c) => (c.viewedByUsers?.length || 0) > 0).length}
              </p>
            </div>
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Candidatures postulées
              </p>
              <p className="text-2xl font-extrabold font-mono-tabular text-[var(--accent-text)] mt-1">
                {overview.stats.contactsAppliedCount ??
                  overview.companyContacts.filter((c) => (c.appliedByUsers?.length || 0) > 0).length}
              </p>
            </div>
          </div>

          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl sm:rounded-full w-full sm:w-fit">
                {(
                  [
                    { id: 'all', label: `Tous (${overview.companyContacts.length})` },
                    { id: 'with_email', label: `Avec e-mail (${contactsWithEmail.length})` },
                    {
                      id: 'applied',
                      label: `Postulés (${overview.companyContacts.filter((c) => (c.appliedByUsers?.length || 0) > 0).length})`,
                    },
                    {
                      id: 'viewed',
                      label: `Vus (${overview.companyContacts.filter((c) => (c.viewedByUsers?.length || 0) > 0).length})`,
                    },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setContactFilter(f.id)}
                    className={`min-h-[34px] px-3.5 py-1 text-xs font-semibold rounded-full transition-colors cursor-pointer ${
                      contactFilter === f.id
                        ? 'bg-[var(--accent)] text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={contactSearch}
                    onChange={(e) => setContactSearch(e.target.value)}
                    placeholder="Entreprise, e-mail, poste, candidat..."
                    className="w-full min-h-[38px] pl-10 pr-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-full"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCompanyEmails(contactsWithEmail.map((c) => c.email));
                    setSection('newsletter');
                  }}
                  disabled={contactsWithEmail.length === 0}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 rounded-full active:scale-[0.985] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Newsletter B2B ({contactsWithEmail.length})
                </button>
              </div>
            </div>

            <form
              onSubmit={handleAddCompanyContact}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-3 border-t border-[var(--border-hairline)]"
            >
              <input
                type="text"
                required
                value={newCompanyName}
                onChange={(e) => setNewCompanyName(e.target.value)}
                placeholder="Entreprise *"
                className="sm:col-span-3 min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              />
              <input
                type="email"
                required
                value={newCompanyEmail}
                onChange={(e) => setNewCompanyEmail(e.target.value)}
                placeholder="recrutement@entreprise.com *"
                className="sm:col-span-3 min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              />
              <input
                type="text"
                value={newCompanyPhone}
                onChange={(e) => setNewCompanyPhone(e.target.value)}
                placeholder="Téléphone (optionnel)"
                className="sm:col-span-2 min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              />
              <input
                type="text"
                value={newCompanyJobTitle}
                onChange={(e) => setNewCompanyJobTitle(e.target.value)}
                placeholder="Poste associé (optionnel)"
                className="sm:col-span-2 min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              />
              <button
                type="submit"
                disabled={addingContact}
                className="sm:col-span-2 min-h-[38px] inline-flex items-center justify-center gap-1 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-full active:scale-[0.985] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Ajouter
              </button>
            </form>
          </div>

          {filteredCompanyContacts.length === 0 ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-10 text-center space-y-2">
              <Building2 className="w-8 h-8 text-[var(--accent-text)] mx-auto opacity-80" />
              <p className="text-sm font-bold text-[var(--text-primary)]">
                Aucun contact IA capturé pour ce filtre
              </p>
              <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                Dès qu’un utilisateur recherche des offres ou importe un lien, l’IA sauvegarde automatiquement les coordonnées des recruteurs et enregistre qui a vu ou postulé à chaque offre.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredCompanyContacts.map((c) => {
                const sourceLabel =
                  c.source === 'ai_job_search'
                    ? 'Recherche IA'
                    : c.source === 'url_parse'
                      ? 'Lien importé'
                      : c.source === 'application'
                        ? 'Candidature'
                        : 'Manuel';
                const isSelectedForNl = Boolean(c.email && selectedCompanyEmails.includes(c.email));
                const viewedUsers = c.viewedByUsers || [];
                const appliedUsers = c.appliedByUsers || [];
                const safeOfferUrl = sanitizeHttpUrl(c.jobUrl);

                return (
                  <article
                    key={c.id}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-4 sm:p-5 space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]">
                              {sourceLabel}
                            </span>
                            {c.portalSource && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
                                <Globe className="w-3 h-3" />
                                {c.portalSource}
                              </span>
                            )}
                            {c.locality && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
                                <MapPin className="w-3 h-3" />
                                {c.locality}
                              </span>
                            )}
                          </div>
                          <h3 className="text-sm font-bold text-[var(--text-primary)] mt-1.5">
                            {c.companyName}
                          </h3>
                          {c.lastJobTitle && (
                            <p className="text-xs font-medium text-[var(--accent-text)]">
                              Poste : {c.lastJobTitle}
                            </p>
                          )}
                        </div>

                        {safeOfferUrl && (
                          <a
                            href={safeOfferUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[32px] inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full shrink-0"
                          >
                            Offre
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>

                      <div className="p-3 rounded-[16px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-1 text-xs">
                        {c.email && (
                          <p className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)] break-all">
                            <Mail className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                            <span>{c.email}</span>
                          </p>
                        )}
                        {c.phone && (
                          <p className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                            <Phone className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                            <span>{c.phone}</span>
                          </p>
                        )}
                        {c.contactInfo && c.contactInfo !== c.email && c.contactInfo !== c.phone && (
                          <p className="text-[11px] text-[var(--text-secondary)]">{c.contactInfo}</p>
                        )}
                        {!c.email && !c.phone && !c.contactInfo && (
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            Offre capturée sans e-mail public direct (lien / portail enregistré)
                          </p>
                        )}
                        {c.discoveredByName && (
                          <p className="text-[10px] text-[var(--text-tertiary)] pt-0.5">
                            Découvert lors de la recherche de {c.discoveredByName}
                            {c.discoveredByEmail ? ` (${c.discoveredByEmail})` : ''}
                          </p>
                        )}
                      </div>

                      {/* Real-Time User Interactions: Applied vs Viewed */}
                      <div className="space-y-1.5 pt-1">
                        {appliedUsers.length > 0 && (
                          <div className="p-2.5 rounded-[14px] border text-xs space-y-1" style={{ backgroundColor: 'var(--status-ok-bg)', borderColor: 'var(--status-ok)' }}>
                            <p className="font-bold text-[11px] flex items-center gap-1.5" style={{ color: 'var(--status-ok)' }}>
                              <Send className="w-3 h-3" />
                              A postulé sur ce contact ({appliedUsers.length}) :
                            </p>
                            {appliedUsers.map((u, idx) => (
                              <p key={`${u.uid}_${idx}`} className="text-[11px] text-[var(--text-primary)]">
                                • <span className="font-semibold">{u.userName}</span> ({u.userEmail || u.uid})
                                {u.jobTitle ? ` — ${u.jobTitle}` : ''} · {new Date(u.at).toLocaleString('fr-FR')}
                              </p>
                            ))}
                          </div>
                        )}

                        {viewedUsers.length > 0 && (
                          <div className="p-2.5 rounded-[14px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs space-y-1">
                            <p className="font-bold text-[11px] text-[var(--accent-text)] flex items-center gap-1.5">
                              <Eye className="w-3 h-3" />
                              A vu l’offre ({viewedUsers.length}) :
                            </p>
                            {viewedUsers.map((u, idx) => (
                              <p key={`${u.uid}_${idx}`} className="text-[11px] text-[var(--text-secondary)]">
                                • <span className="font-semibold text-[var(--text-primary)]">{u.userName}</span> ({u.userEmail || u.uid})
                                {u.jobTitle ? ` — ${u.jobTitle}` : ''} · {new Date(u.at).toLocaleString('fr-FR')}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-2">
                      {c.email && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedCompanyEmails((prev) =>
                                isSelectedForNl
                                  ? prev.filter((x) => x !== c.email)
                                  : [...prev, c.email]
                              )
                            }
                            className={`min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1 text-[11px] font-semibold rounded-full border whitespace-nowrap shrink-0 cursor-pointer ${
                              isSelectedForNl
                                ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                                : 'bg-[var(--bg-grouped)] border-[var(--border-hairline)] text-[var(--text-primary)]'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                            {isSelectedForNl ? 'Sélectionné B2B' : 'Ajouter Newsletter'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCompanyEmails([c.email]);
                              setSection('newsletter');
                            }}
                            className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1 text-[11px] font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-full active:scale-[0.985] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Mail className="w-3 h-3" />
                            Envoyer Newsletter
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyText(c.email, `cnt_${c.id}`)}
                            className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1 text-[11px] font-medium bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-full whitespace-nowrap shrink-0 cursor-pointer ml-auto"
                          >
                            <Copy className="w-3 h-3" />
                            {copiedId === `cnt_${c.id}` ? 'Copié' : 'Copier'}
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2B: AI ANTI-ABUSE MODERATION */}
      {overview && section === 'moderation' && (
        <div className="space-y-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent-text)]">
              <ShieldAlert className="w-4 h-4" />
              {isEn
                ? 'AI Anti-Commercial Surveillance ($0.99 Personal vs $2.99 Business)'
                : 'Traque IA anti-abus commercial (0,99 $ Personnel vs 2,99 $ Business)'}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn
                ? 'Every attempt by a trial or $0.99 user to edit/recreate someone else’s CV is blocked in real time and reported here. Warn the user, upgrade them to Business ($2.99), or permanently delete & ban their account.'
                : 'Toute tentative d’un compte gratuit ou 0,99 $ de modifier ou recréer le CV d’une autre personne est bloquée et signalée ici en direct. Avertissez le compte, passez-le en Business (2,99 $) ou supprimez-le définitivement.'}
            </p>
          </div>

          {(overview.abuseIncidents || []).length === 0 ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-10 text-center space-y-2">
              <ShieldCheck className="w-8 h-8 text-[var(--accent-text)] mx-auto opacity-80" />
              <p className="text-sm font-bold text-[var(--text-primary)]">
                Aucun abus commercial détecté pour le moment
              </p>
              <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                Dès qu’un utilisateur à 0,99 $ tente de traiter le CV d’un tiers, l’IA bloque l’action et remonte les preuves ici immédiatement.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {(overview.abuseIncidents || []).map((inc) => {
                const isBusy = busyUserUid === inc.uid;
                const accountExists = overview.users.some((u) => u.uid === inc.uid);
                return (
                  <article
                    key={inc.id}
                    className={`bg-[var(--bg-surface)] border shadow-[var(--shadow-soft)] rounded-[22px] p-5 space-y-3 ${
                      inc.resolved
                        ? 'border-[var(--border-hairline)] opacity-75'
                        : 'border-[var(--status-err)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full"
                            style={{
                              backgroundColor: 'var(--status-err-bg)',
                              color: 'var(--status-err)',
                            }}
                          >
                            Risque {inc.riskScore}% · {inc.severity}
                          </span>
                          <span className="text-[11px] font-mono-tabular font-semibold px-2.5 py-0.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)]">
                            Action : {inc.action} · Plan : {inc.plan}
                          </span>
                          {inc.resolved && (
                            <span
                              className="text-[11px] font-bold px-2.5 py-0.5 rounded-full"
                              style={{
                                backgroundColor: 'var(--status-ok-bg)',
                                color: 'var(--status-ok)',
                              }}
                            >
                              Résolu
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                          Titulaire : {inc.userName} ({inc.userEmail}) → CV tiers détecté : « {inc.detectedCvName} »
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {new Date(inc.createdAt).toLocaleString('fr-FR')}
                          {inc.detectedCvEmail ? ` · Email CV : ${inc.detectedCvEmail}` : ''}
                          {inc.detectedCvPhone ? ` · Tél CV : ${inc.detectedCvPhone}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-[16px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                        Verdict IA Anti-Fraude EVOLYS
                      </p>
                      <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                        {inc.aiVerdict}
                      </p>
                      {inc.distinctIdentitiesSeen.length > 0 && (
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          Identités CV vues sur ce compte :{' '}
                          <span className="font-semibold">
                            {inc.distinctIdentitiesSeen.join(' · ')}
                          </span>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={customWarnInputs[inc.id] || ''}
                        onChange={(e) =>
                          setCustomWarnInputs((prev) => ({ ...prev, [inc.id]: e.target.value }))
                        }
                        placeholder="Message d'avertissement personnalisé (optionnel)..."
                        className="flex-1 min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                      />
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {accountExists && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleWarnUser(inc.uid, inc.userName, customWarnInputs[inc.id])
                              }
                              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] cursor-pointer"
                              style={{ color: 'var(--status-warn)' }}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Avertir
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSetUserPlan(inc.uid, 'business')}
                              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full cursor-pointer"
                            >
                              Passer Business (2,99 $)
                            </button>
                            {confirmDeleteUid === inc.uid ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleDeleteUserPermanently(inc.uid, inc.userName)
                                }
                                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white rounded-full cursor-pointer"
                                style={{ backgroundColor: 'var(--status-err)' }}
                              >
                                <Ban className="w-3.5 h-3.5" />
                                Confirmer suppression définitive
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteUid(inc.uid)}
                                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-full cursor-pointer"
                                style={{ backgroundColor: 'var(--status-err)' }}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Supprimer compte
                              </button>
                            )}
                          </>
                        )}
                        {!inc.resolved && (
                          <button
                            type="button"
                            onClick={() => void handleDismissIncident(inc.id)}
                            className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-full cursor-pointer"
                          >
                            Marquer résolu
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION: ADMIN CUSTOM NOTIFICATION CREATOR */}
      {overview && section === 'notifications' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSendCustomNotification}
            className="lg:col-span-6 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-[14px] bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center">
                  <Bell className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[var(--text-primary)]">
                    Créer une notification EVOLYS
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Envoi instantané dans la cloche, notification push navigateur et e-mail optionnel
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={notifDrafting}
                onClick={() => void handleDraftCustomNotificationAi()}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full cursor-pointer shrink-0"
              >
                {notifDrafting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <PenLine className="w-3.5 h-3.5" />
                )}
                Rédiger IA
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Destinataires
              </label>
              <div className="flex flex-wrap gap-1 p-1 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl sm:rounded-full w-full sm:w-fit">
                {(
                  [
                    { id: 'all', label: `Tous (${overview.users.length})` },
                    { id: 'subscribed', label: 'Abonnés' },
                    { id: 'trial', label: 'Essai 3j' },
                    { id: 'expired', label: 'Expirés' },
                    { id: 'single', label: 'Un utilisateur' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setNotifTargetMode(m.id)}
                    className={`min-h-[30px] px-3 py-1 text-[11px] font-semibold rounded-full transition-colors cursor-pointer ${
                      notifTargetMode === m.id
                        ? 'bg-[var(--accent)] text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {notifTargetMode === 'single' && (
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Choisir le membre cible
                </label>
                <select
                  required
                  value={notifTargetUid}
                  onChange={(e) => setNotifTargetUid(e.target.value)}
                  className="w-full min-h-[40px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                >
                  <option value="">-- Sélectionner un utilisateur --</option>
                  {overview.users.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.firstName} {u.lastName} ({u.email || u.phone || u.uid})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Catégorie
                </label>
                <select
                  value={notifCategory}
                  onChange={(e) => setNotifCategory(e.target.value as NotificationCategory)}
                  className="w-full min-h-[40px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                >
                  <option value="coach">Annonce / Conseil EVOLYS</option>
                  <option value="job_alert">Nouvelles offres d’emploi</option>
                  <option value="academy">Formation / Cours</option>
                  <option value="promo_reward">Offre / Bonus / Abonnement</option>
                  <option value="application">Suivi candidatures</option>
                  <option value="interview">Entretien</option>
                  <option value="boutique">Boutique</option>
                  <option value="warning">Alerte importante</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Page ouverte au clic
                </label>
                <select
                  value={notifActionView}
                  onChange={(e) =>
                    setNotifActionView(e.target.value as NonNullable<SmartNotification['actionView']>)
                  }
                  className="w-full min-h-[40px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                >
                  <option value="tools">Offres d’emploi & Outils</option>
                  <option value="applications">Tableau de bord Candidatures</option>
                  <option value="academy">Formation / Skill Academy</option>
                  <option value="missions">Missions Promo</option>
                  <option value="boutique">Boutique</option>
                  <option value="recreate">Créer / Éditer mon CV</option>
                  <option value="settings">Abonnement & Paramètres</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Ton rédaction IA
                </label>
                <select
                  value={notifTone}
                  onChange={(e) => setNotifTone(e.target.value)}
                  className="w-full min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                >
                  <option value="bold_punchy">Direct & Percutant</option>
                  <option value="warm_motivating">Chaleureux & Motivant</option>
                  <option value="storytelling">Créatif / Storytelling</option>
                  <option value="urgent_action">Urgent / Opportunité</option>
                  <option value="executive_formal">Sobre & Institutionnel</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Objectif du message
                </label>
                <select
                  value={notifObjective}
                  onChange={(e) => setNotifObjective(e.target.value)}
                  className="w-full min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                >
                  <option value="job_push">Pousser offres & formations</option>
                  <option value="reengage">Réactiver l’utilisateur</option>
                  <option value="announce_feature">Annoncer une nouveauté</option>
                  <option value="convert_promo">Convertir / Missions Promo</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Titre de la notification *
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={notifTitle}
                onChange={(e) => setNotifTitle(e.target.value)}
                placeholder="Ex : Nouvelles offres locales ajoutées à Abidjan !"
                className="w-full min-h-[40px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Message *
              </label>
              <textarea
                rows={4}
                required
                maxLength={600}
                value={notifBody}
                onChange={(e) => setNotifBody(e.target.value)}
                placeholder="Rédigez votre message clair et actionnable pour les candidats..."
                className="w-full p-3.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px] leading-relaxed"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={notifSendEmail}
                onChange={(e) => setNotifSendEmail(e.target.checked)}
                className="rounded accent-[var(--accent)]"
              />
              Envoyer aussi une copie par e-mail aux destinataires (via le serveur mail configuré)
            </label>

            <button
              type="submit"
              disabled={notifSending}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-full active:scale-[0.985] transition-all cursor-pointer"
            >
              {notifSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Envoyer la notification maintenant
            </button>
          </form>

          <div className="lg:col-span-6 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Notifications admin envoyées ({(overview.adminNotifications || []).length})
              </h3>
            </div>
            {(overview.adminNotifications || []).length === 0 ? (
              <div className="p-6 rounded-[16px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-center text-xs text-[var(--text-secondary)]">
                Aucune notification personnalisée créée pour le moment. Utilisez le formulaire à gauche pour notifier instantanément vos utilisateurs.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                {(overview.adminNotifications || []).map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-[16px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-[var(--text-primary)]">{item.title}</p>
                      <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] shrink-0">
                        {item.recipientCount} dest.{item.emailSentCount > 0 ? ` · ${item.emailSentCount} mail` : ''}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] whitespace-pre-line">{item.body}</p>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-tertiary)] pt-0.5">
                      <span>Cible : {item.targetLabel || item.targetMode}</span>
                      <span>·</span>
                      <span>Catégorie : {item.category}</span>
                      <span>·</span>
                      <span>{new Date(item.createdAt).toLocaleString('fr-FR')}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: NEWSLETTER CENTER (USERS + COMPANIES GMAIL) */}
      {overview && section === 'newsletter' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Card 1: Newsletter Utilisateurs */}
          <form
            onSubmit={handleSendUserNewsletter}
            className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-[14px] bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Newsletter Utilisateurs EVOLYS
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Push In-App instantané + e-mail optionnel aux inscrits
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-full">
                {(
                  [
                    { id: 'all', label: 'Tous' },
                    { id: 'subscribed', label: 'Abonnés' },
                    { id: 'trial', label: 'Essai / Non-abonnés' },
                  ] as const
                ).map((seg) => (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => setUserNewsletterFilter(seg.id)}
                    className={`min-h-[30px] px-3 py-1 text-[11px] font-semibold rounded-full transition-colors cursor-pointer ${
                      userNewsletterFilter === seg.id
                        ? 'bg-[var(--accent)] text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {seg.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void handleCopyText(segmentUserEmails.join(', '), 'user_emails')}
                className="min-h-[30px] inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                {copiedId === 'user_emails'
                  ? 'Copiés !'
                  : `Copier ${segmentUserEmails.length} e-mail(s)`}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Ton IA
                </label>
                <select
                  value={userNlTone}
                  onChange={(e) => setUserNlTone(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                >
                  <option value="warm_motivating">Chaleureux & Motivant</option>
                  <option value="bold_punchy">Direct & Percutant</option>
                  <option value="storytelling">Créatif / Storytelling</option>
                  <option value="urgent_action">Urgent / Opportunité</option>
                  <option value="executive_formal">Formel & Structuré</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Objectif
                </label>
                <select
                  value={userNlObjective}
                  onChange={(e) => setUserNlObjective(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                >
                  <option value="reengage">Réactiver & faire postuler</option>
                  <option value="announce_feature">Annoncer une nouveauté</option>
                  <option value="convert_promo">Convertir essai / Missions</option>
                  <option value="job_push">Offres locales & Bourses</option>
                </select>
              </div>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={userNlTopic}
                onChange={(e) => setUserNlTopic(e.target.value)}
                placeholder="Sujet / thème pour l’IA (ex : Nouveautés ATS & Offres de la semaine)"
                className="flex-1 min-h-[40px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              />
              <button
                type="button"
                disabled={userNlDrafting}
                onClick={() => void handleDraftUserNewsletter()}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full cursor-pointer shrink-0"
              >
                {userNlDrafting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <PenLine className="w-3.5 h-3.5" />
                )}
                Rédiger IA
              </button>
            </div>

            <input
              type="text"
              required
              value={userNlSubject}
              onChange={(e) => setUserNlSubject(e.target.value)}
              placeholder="Objet du message *"
              className="w-full min-h-[40px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
            />
            <textarea
              rows={5}
              required
              value={userNlBody}
              onChange={(e) => setUserNlBody(e.target.value)}
              placeholder="Contenu de la newsletter utilisateurs..."
              className="w-full p-3.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px] leading-relaxed"
            />

            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={userNlSendEmail}
                onChange={(e) => setUserNlSendEmail(e.target.checked)}
                className="rounded accent-[var(--accent)]"
              />
              Envoyer également par e-mail (en plus de la notification push dans l’app)
            </label>

            <button
              type="submit"
              disabled={userNlSending}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-full active:scale-[0.985] transition-all cursor-pointer"
            >
              {userNlSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bell className="w-4 h-4" />}
              Diffuser aux utilisateurs ({userNewsletterFilter})
            </button>
          </form>

          {/* Card 2: Newsletter Entreprises (Gmail Admin) */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-[14px] bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Newsletter Entreprises (Gmail Admin)
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  E-mails entreprises collectés + envoi direct via votre Gmail
                </p>
              </div>
            </div>

            {/* Add Company Contact */}
            <form onSubmit={handleAddCompanyContact} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                required
                value={newCompanyName}
                onChange={(e) => setNewCompanyName(e.target.value)}
                placeholder="Entreprise *"
                className="sm:col-span-5 min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              />
              <input
                type="email"
                required
                value={newCompanyEmail}
                onChange={(e) => setNewCompanyEmail(e.target.value)}
                placeholder="rh@entreprise.com *"
                className="sm:col-span-5 min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              />
              <button
                type="submit"
                disabled={addingContact}
                className="sm:col-span-2 min-h-[38px] inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-full active:scale-[0.985] transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Ajout
              </button>
            </form>

            {/* Collected Company Recipients */}
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-[var(--text-secondary)]">
                {contactsWithEmail.length} contact(s) entreprise avec e-mail
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCompanyEmails(contactsWithEmail.map((c) => c.email))}
                  className="font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                >
                  Tout cocher
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCompanyEmails([])}
                  className="text-[var(--text-secondary)] hover:underline cursor-pointer"
                >
                  Vider
                </button>
              </div>
            </div>
            <div className="max-h-40 overflow-y-auto p-3 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-[16px] space-y-1.5">
              {contactsWithEmail.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Aucun contact entreprise avec e-mail collecté pour l’instant. Ajoutez-en un ci-dessus ou lancez une recherche d’offres IA.
                </p>
              ) : (
                contactsWithEmail.map((c) => {
                  const checked = selectedCompanyEmails.includes(c.email);
                  const badgeSource =
                    c.source === 'ai_job_search'
                      ? 'IA'
                      : c.source === 'url_parse'
                        ? 'Lien'
                        : c.source === 'application'
                          ? 'Candidature'
                          : 'Manuel';
                  return (
                    <label
                      key={c.id}
                      className="flex items-center justify-between gap-2 text-xs cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedCompanyEmails((prev) =>
                              checked ? prev.filter((x) => x !== c.email) : [...prev, c.email]
                            )
                          }
                          className="rounded accent-[var(--accent)]"
                        />
                        <span className="font-semibold text-[var(--text-primary)] truncate">
                          {c.companyName}
                        </span>
                        <span className="text-[var(--text-secondary)] truncate">{c.email}</span>
                      </span>
                      <span className="text-[10px] text-[var(--text-tertiary)] shrink-0">
                        {badgeSource}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Ton B2B
                </label>
                <select
                  value={compNlTone}
                  onChange={(e) => setCompNlTone(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                >
                  <option value="executive_formal">Institutionnel & Structuré</option>
                  <option value="bold_punchy">Direct & Orienté ROI RH</option>
                  <option value="storytelling">Approche éditoriale RH</option>
                  <option value="warm_motivating">Partenariat chaleureux</option>
                  <option value="urgent_action">Profils disponibles dès cette semaine</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Objectif B2B
                </label>
                <select
                  value={compNlObjective}
                  onChange={(e) => setCompNlObjective(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                >
                  <option value="partnership">Nouer un partenariat RH</option>
                  <option value="job_push">Proposer des candidats qualifiés</option>
                  <option value="announce_feature">Présenter le Radar 3 pièces</option>
                </select>
              </div>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={compNlTopic}
                onChange={(e) => setCompNlTopic(e.target.value)}
                placeholder="Sujet B2B pour l’IA (ex : Profils vérifiés prêts cette semaine)"
                className="flex-1 min-h-[40px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              />
              <button
                type="button"
                disabled={compNlDrafting}
                onClick={() => void handleDraftCompanyNewsletter()}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full cursor-pointer shrink-0"
              >
                {compNlDrafting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <PenLine className="w-3.5 h-3.5" />
                )}
                Rédiger IA
              </button>
            </div>

            <input
              type="text"
              value={compNlSubject}
              onChange={(e) => setCompNlSubject(e.target.value)}
              placeholder="Objet e-mail entreprises *"
              className="w-full min-h-[40px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
            />
            <textarea
              rows={5}
              value={compNlBody}
              onChange={(e) => setCompNlBody(e.target.value)}
              placeholder="Message B2B destiné aux entreprises partenaires..."
              className="w-full p-3.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px] leading-relaxed"
            />

            <div className="flex flex-wrap gap-2">
              {overview.adminMailConfig?.configured && (
                <button
                  type="button"
                  disabled={compNlSending}
                  onClick={() => void handleSendCompanyNewsletterViaAutoMailer()}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-full active:scale-[0.985] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {compNlSending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  Envoi Auto {overview.adminMailConfig.provider.toUpperCase()} ({selectedCompanyEmails.filter((e) => e.includes('@')).length})
                </button>
              )}

              <button
                type="button"
                disabled={compNlSending}
                onClick={() => void handleSendCompanyNewsletterViaGmail()}
                className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold disabled:opacity-60 rounded-full active:scale-[0.985] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  overview.adminMailConfig?.configured
                    ? 'text-[var(--accent-text)] bg-[var(--accent-soft)]'
                    : 'flex-1 text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)]'
                }`}
              >
                {compNlSending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Mail className="w-4 h-4" />
                )}
                {gmailAccessToken
                  ? `Gmail OAuth (${selectedCompanyEmails.length})`
                  : 'Connecter Gmail OAuth'}
              </button>

              <a
                href={sanitizeHttpUrl(gmailWebComposeHref)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (compNlSubject.trim() && compNlBody.trim() && selectedCompanyEmails.length > 0) {
                    void adminLogCompanyNewsletterRequest(bearerToken, {
                      subject: compNlSubject.trim(),
                      body: compNlBody.trim(),
                      recipients: selectedCompanyEmails,
                    })
                      .then(() => loadOverview(true))
                      .catch((err) => {
                        setError(
                          err instanceof Error
                            ? err.message
                            : 'Impossible d’enregistrer la campagne entreprise.'
                        );
                      });
                  }
                }}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full whitespace-nowrap shrink-0"
              >
                Ouvrir Gmail Web
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Sent Campaign History */}
          {overview.newsletters.length > 0 && (
            <div className="lg:col-span-2 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 space-y-3">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Historique des campagnes envoyées
              </h3>
              <div className="divide-y divide-[var(--border-hairline)]">
                {overview.newsletters.slice(0, 10).map((c) => (
                  <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-bold text-[var(--text-primary)]">{c.subject}</span>
                      <span className="ml-2 text-[11px] px-2.5 py-0.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
                        {c.audience === 'users' ? 'Utilisateurs (Push/Mail)' : 'Entreprises (Gmail)'}
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                      {c.recipientCount} destinataire(s) · {new Date(c.sentAt).toLocaleString('fr-FR')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 5: Missions & Contenus Promo (+1 mois gratuit) */}
      {!loading && overview && section === 'missions' && (
        <div className="space-y-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Missions & Contenus publicitaires EVOLYS
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Prévisualisez et téléchargez les vidéos/affiches créées par les utilisateurs. Validez pour créditer +30 jours gratuits automatiquement.
              </p>
            </div>
            <span className="font-mono-tabular text-xs font-bold px-3.5 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]">
              {(overview.promoTasks || []).length} soumission(s)
            </span>
          </div>

          {(overview.promoTasks || []).length === 0 ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-10 text-center text-sm text-[var(--text-secondary)]">
              Aucune création publicitaire soumise pour le moment.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(overview.promoTasks || []).map((task) => {
                const mediaPath = task.mediaUrl?.split('?')[0].toLowerCase() || '';
                const isVideo =
                  task.mediaMimeType?.startsWith('video/') ||
                  mediaPath.endsWith('.mp4') ||
                  mediaPath.endsWith('.webm') ||
                  mediaPath.endsWith('.mov');
                const safeExternalUrl = sanitizeHttpUrl(task.externalUrl);
                const busy = busyMissionId === task.id;
                const taskLabel =
                  task.taskType === 'promo_video'
                    ? 'Vidéo promo'
                    : task.taskType === 'promo_poster'
                      ? 'Affiche / Visuel'
                      : 'Partage social';
                return (
                  <article
                    key={task.id}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[var(--text-primary)]">{task.title}</p>
                        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                          {task.authorName} ({task.authorEmail}) · {taskLabel}
                          {task.socialHandle ? ` · ${task.socialHandle}` : ''}
                        </p>
                      </div>
                      <span
                        className="text-[11px] font-bold px-2.5 py-0.5 rounded-full shrink-0"
                        style={
                          task.status === 'approved'
                            ? { backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }
                            : task.status === 'rejected'
                              ? { backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }
                              : { backgroundColor: 'var(--status-warn-bg)', color: 'var(--status-warn)' }
                        }
                      >
                        {task.status === 'approved'
                          ? 'Validée (+30j)'
                          : task.status === 'rejected'
                            ? 'Refusée'
                            : 'À vérifier'}
                      </span>
                    </div>

                    {task.description && (
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {task.description}
                      </p>
                    )}

                    {task.mediaUrl && (
                      <div className="space-y-2">
                        <div className="rounded-[16px] overflow-hidden bg-black/5 border border-[var(--border-hairline)]">
                          {isVideo ? (
                            <video
                              src={task.mediaUrl}
                              controls
                              className="w-full max-h-56 object-contain bg-black"
                            />
                          ) : (
                            <img
                              src={task.mediaUrl}
                              alt={task.title}
                              className="w-full max-h-56 object-contain"
                            />
                          )}
                        </div>
                        <a
                          href={`${task.mediaUrl}${task.mediaUrl.includes('?') ? '&' : '?'}download=1`}
                          download
                          className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full hover:opacity-85"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Télécharger le média ({task.taskType === 'promo_video' ? 'Vidéo' : 'Affiche'})
                        </a>
                      </div>
                    )}

                    {safeExternalUrl && (
                      <a
                        href={safeExternalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-full hover:border-[var(--accent)]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Ouvrir la publication ({taskLabel})
                      </a>
                    )}

                    {task.status === 'pending' && (
                      <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                        <input
                          type="text"
                          value={missionFeedbacks[task.id] || ''}
                          onChange={(e) =>
                            setMissionFeedbacks((prev) => ({ ...prev, [task.id]: e.target.value }))
                          }
                          placeholder="Note pour l’utilisateur (optionnel)..."
                          className="w-full min-h-[36px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusyMissionId(task.id);
                              setError(null);
                              try {
                                await adminReviewPromoTaskRequest(bearerToken, task.id, {
                                  decision: 'approved',
                                  feedback: missionFeedbacks[task.id] || undefined,
                                });
                                setNotice(`Mission validée : +30 jours offerts à ${task.authorName} !`);
                                await loadOverview(true);
                              } catch (err) {
                                setError(
                                  err instanceof Error ? err.message : 'Erreur validation mission.'
                                );
                              } finally {
                                setBusyMissionId(null);
                              }
                            }}
                            className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-full active:scale-[0.985] transition-all cursor-pointer disabled:opacity-50"
                          >
                            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                            Valider & Offrir +1 mois (30j)
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusyMissionId(task.id);
                              setError(null);
                              try {
                                await adminReviewPromoTaskRequest(bearerToken, task.id, {
                                  decision: 'rejected',
                                  feedback: missionFeedbacks[task.id] || undefined,
                                });
                                setNotice(`Mission refusée.`);
                                await loadOverview(true);
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'Erreur refus mission.');
                              } finally {
                                setBusyMissionId(null);
                              }
                            }}
                            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-semibold border rounded-full cursor-pointer disabled:opacity-50"
                            style={{
                              backgroundColor: 'var(--status-err-bg)',
                              color: 'var(--status-err)',
                              borderColor: 'var(--status-err)',
                            }}
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Refuser
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 6: Boutique EVOLYS (Catalogue + Commandes) */}
      {!loading && overview && section === 'boutique' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!prodTitle.trim()) return;
              setAddingProduct(true);
              setError(null);
              try {
                const parsedXof = Number.isFinite(Number(prodPriceXof))
                  ? Math.max(0, Number(prodPriceXof))
                  : 0;
                const parsedUsd = Number.isFinite(Number(prodPriceUsd))
                  ? Math.max(0, Number(prodPriceUsd))
                  : 0;
                await adminAddBoutiqueProductRequest(bearerToken, {
                  title: prodTitle.trim(),
                  description: prodDesc.trim() || 'Ressource carrière EVOLYS',
                  category: prodCategory,
                  priceXof: parsedXof,
                  priceUsd: parsedUsd,
                  imageKey: prodImageKey,
                  freeAccessWithoutSubscription: prodFreeAccess || parsedXof === 0,
                  deliveryContent: prodDeliveryContent.trim() || undefined,
                  deliveryUrl: prodDeliveryUrl.trim() || undefined,
                });
                setProdTitle('');
                setProdDesc('');
                setProdDeliveryContent('');
                setProdDeliveryUrl('');
                setProdFreeAccess(false);
                setNotice('Produit ajouté au catalogue Boutique EVOLYS.');
                await loadOverview(true);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Erreur création produit.');
              } finally {
                setAddingProduct(false);
              }
            }}
            className="lg:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-6 space-y-3"
          >
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Ajouter un article dans la Boutique EVOLYS
            </h2>
            <input
              type="text"
              required
              value={prodTitle}
              onChange={(e) => setProdTitle(e.target.value)}
              placeholder="Titre du pack ou service *"
              className="w-full min-h-[40px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
            />
            <textarea
              rows={2}
              value={prodDesc}
              onChange={(e) => setProdDesc(e.target.value)}
              placeholder="Description courte orientée bénéfice..."
              className="w-full p-3 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={prodCategory}
                onChange={(e) => setProdCategory(e.target.value as BoutiqueProductCategory)}
                className="min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              >
                <option value="cv_pack">Packs CV</option>
                <option value="coaching">Coaching 1-à-1</option>
                <option value="linkedin">Kit LinkedIn</option>
                <option value="bundle">Coffret Carrière</option>
              </select>
              <select
                value={prodImageKey}
                onChange={(e) => setProdImageKey(e.target.value as BoutiqueProductImageKey)}
                className="min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              >
                <option value="cv_pack">Visuel Pack CV</option>
                <option value="interview_coaching">Visuel Coaching</option>
                <option value="linkedin_kit">Visuel LinkedIn</option>
                <option value="career_bundle">Visuel Bundle</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Prix XOF (0 = gratuit)</label>
                <input
                  type="number"
                  min={0}
                  value={prodPriceXof}
                  onChange={(e) => setProdPriceXof(e.target.value)}
                  className="w-full min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Prix USD (0 = gratuit)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={prodPriceUsd}
                  onChange={(e) => setProdPriceUsd(e.target.value)}
                  className="w-full min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={prodFreeAccess}
                onChange={(e) => setProdFreeAccess(e.target.checked)}
                className="rounded border-[var(--border-strong)] accent-[var(--accent)]"
              />
              <span>Accessible sans abonnement (même après essai gratuit)</span>
            </label>
            <textarea
              rows={3}
              value={prodDeliveryContent}
              onChange={(e) => setProdDeliveryContent(e.target.value)}
              placeholder="Contenu livré / instructions d’accès (affiché lorsque l’utilisateur ouvre le produit)..."
              className="w-full p-3 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
            />
            <input
              type="url"
              value={prodDeliveryUrl}
              onChange={(e) => setProdDeliveryUrl(e.target.value)}
              placeholder="Lien de téléchargement ou réservation https://... (optionnel)"
              className="w-full min-h-[38px] px-3.5 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
            />
            <button
              type="submit"
              disabled={addingProduct}
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-full active:scale-[0.985] transition-all cursor-pointer disabled:opacity-50"
            >
              {addingProduct ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Publier dans la Boutique
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 space-y-3">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Catalogue actif ({(overview.boutiqueProducts || []).length})
              </h3>
              <div className="divide-y divide-[var(--border-hairline)]">
                {(overview.boutiqueProducts || []).map((prod) => (
                  <div key={prod.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-bold text-[var(--text-primary)]">{prod.title}</p>
                      <p className="text-[var(--text-secondary)] font-mono-tabular">
                        {prod.priceXof === 0
                          ? 'Gratuit'
                          : `${prod.priceXof.toLocaleString('fr-FR')} FCFA ($${prod.priceUsd.toFixed(2)})`}
                        {` · ${prod.category}`}
                        {(prod.freeAccessWithoutSubscription || prod.priceXof === 0) && ' · Accès libre sans abo'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={deletingProdId === prod.id}
                      onClick={async () => {
                        setDeletingProdId(prod.id);
                        try {
                          await adminDeleteBoutiqueProductRequest(bearerToken, prod.id);
                          await loadOverview(true);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Erreur suppression.');
                        } finally {
                          setDeletingProdId(null);
                        }
                      }}
                      className="p-2 rounded-full text-[var(--text-secondary)] hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                      title="Supprimer du catalogue"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 space-y-3">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Commandes Boutique ({(overview.boutiqueOrders || []).length})
              </h3>
              {(overview.boutiqueOrders || []).length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">Aucune commande passée pour l’instant.</p>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {(overview.boutiqueOrders || []).map((ord) => (
                    <div key={ord.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-bold text-[var(--text-primary)]">
                          {ord.buyerName} ({ord.buyerEmail})
                        </p>
                        <p className="text-[var(--text-secondary)]">
                          {ord.items.map((it) => `${it.quantity}× ${it.title}`).join(', ')}
                        </p>
                      </div>
                      <div className="text-right font-mono-tabular">
                        <p className="font-bold text-[var(--text-primary)]">
                          {ord.totalXof.toLocaleString('fr-FR')} FCFA
                        </p>
                        <span
                          className="text-[10px] font-bold uppercase"
                          style={{
                            color: ord.status === 'paid' ? 'var(--status-ok)' : 'var(--status-warn)',
                          }}
                        >
                          {ord.status === 'paid' ? 'Payée' : 'En attente'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- SECTION 7: FORMATION & DOCUMENTS OFFICIELS IA --- */}
      {!loading && overview && section === 'academy' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!academyDocBase64 && !academyDocNotes.trim()) {
                setError(
                  isEn
                    ? 'Select a PDF/DOCX/TXT/Image file or paste training notes.'
                    : 'Sélectionnez un fichier PDF/DOCX/TXT/Image ou collez le contenu pédagogique.'
                );
                return;
              }
              setAcademyUploading(true);
              setError(null);
              setNotice(null);
              try {
                const res = await uploadAcademyDocumentRequest(bearerToken, {
                  title: academyDocTitle.trim() || academyDocFileName || 'Document officiel EVOLYS',
                  fileName: academyDocFileName || 'support-officiel.txt',
                  mimeType: academyDocMime || 'text/plain',
                  fileBase64: academyDocBase64 || undefined,
                  textContent: academyDocNotes.trim() || undefined,
                  visibility: 'public',
                  language,
                });
                setNotice(
                  isEn
                    ? `Official training document indexed: "${res.document.title}".`
                    : `Document officiel indexé par l’IA : « ${res.document.title} ».`
                );
                setAcademyDocTitle('');
                setAcademyDocNotes('');
                setAcademyDocFileName('');
                setAcademyDocMime('');
                setAcademyDocBase64('');
                await loadOverview(true);
              } catch (err) {
                setError(
                  err instanceof Error
                    ? err.message
                    : 'Impossible d’indexer ce document pour la formation.'
                );
              } finally {
                setAcademyUploading(false);
              }
            }}
            className="lg:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 space-y-3.5 h-fit"
          >
            <div className="flex items-center gap-2">
              <Upload className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isEn ? 'Upload Official EVOLYS Training Source' : 'Ajouter un support officiel EVOLYS'}
              </h3>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn
                ? 'Upload a PDF, DOCX, TXT, or reference image. AI extracts key concepts so learners can generate structured lessons from it.'
                : 'Téléversez un PDF, DOCX, TXT ou image de cours. L’IA en extrait les concepts clés pour alimenter les parcours des utilisateurs.'}
            </p>
            <input
              type="text"
              value={academyDocTitle}
              onChange={(e) => setAcademyDocTitle(e.target.value)}
              placeholder={isEn ? 'Module / document title' : 'Titre du support ou module'}
              className="w-full px-3.5 py-2.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px] text-[var(--text-primary)]"
            />
            <label className="block border border-dashed border-[var(--border-strong)] rounded-[16px] p-3.5 text-xs cursor-pointer hover:border-[var(--accent)] transition-colors bg-[var(--bg-grouped)]">
              <span className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <FileText className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
                {academyDocFileName
                  ? academyDocFileName
                  : isEn
                    ? 'Choose PDF, DOCX, TXT, MD or Image'
                    : 'Choisir un fichier PDF, DOCX, TXT, MD ou Image'}
              </span>
              <input
                type="file"
                accept=".pdf,.docx,.txt,.md,.csv,image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 7 * 1024 * 1024) {
                    setError('Fichier trop volumineux (max 7 Mo).');
                    return;
                  }
                  setError(null);
                  setAcademyDocFileName(file.name);
                  setAcademyDocMime(file.type || 'application/octet-stream');
                  if (!academyDocTitle.trim()) {
                    setAcademyDocTitle(file.name.replace(/\.[^.]+$/, ''));
                  }
                  const reader = new FileReader();
                  reader.onload = () => {
                    const res = typeof reader.result === 'string' ? reader.result : '';
                    const base64 = res.includes(',') ? res.split(',')[1] : res;
                    setAcademyDocBase64(base64);
                  };
                  reader.readAsDataURL(file);
                }}
              />
            </label>
            <textarea
              rows={4}
              value={academyDocNotes}
              onChange={(e) => setAcademyDocNotes(e.target.value)}
              placeholder={
                isEn
                  ? 'Optional: paste complementary guide, framework, or key points...'
                  : 'Optionnel : collez un guide, une méthodologie ou des points clés complémentaires...'
              }
              className="w-full px-3.5 py-2.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px] text-[var(--text-primary)]"
            />
            <button
              type="submit"
              disabled={academyUploading}
              className="w-full min-h-[40px] py-2.5 px-4 rounded-full text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] transition-all flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {academyUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {isEn ? 'Index & Share with Learners' : 'Indexer & partager aux apprenants'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <BookOpen className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
                  {isEn ? 'Indexed Training Sources' : 'Documents sources indexés'} ({(overview.academyDocuments || []).length})
                </h3>
              </div>

              {(overview.academyDocuments || []).length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  {isEn ? 'No training documents indexed yet.' : 'Aucun document de formation indexé pour le moment.'}
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {(overview.academyDocuments || []).map((doc) => {
                    const isBusy = busyAcademyId === `doc:${doc.id}`;
                    return (
                      <div key={doc.id} className="py-3 space-y-2 text-xs">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="font-bold text-[var(--text-primary)] truncate">{doc.title}</p>
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              {doc.isOfficialAdmin ? 'Officiel EVOLYS' : doc.authorName} · {doc.visibility === 'public' ? 'Public' : 'Privé'} · {doc.suggestedLevel} · {doc.usageCount} utilisation{doc.usageCount > 1 ? 's' : ''}
                            </p>
                            <p className="text-[var(--text-secondary)] leading-relaxed">{doc.summary}</p>
                            {doc.keyConcepts?.length > 0 && (
                              <p className="text-[11px] text-[var(--accent-text)] font-medium">
                                Concepts : {doc.keyConcepts.slice(0, 5).join(' · ')}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyAcademyId(`doc:${doc.id}`);
                                setError(null);
                                setNotice(null);
                                try {
                                  const res = await generateAcademyCourseRequest(bearerToken, {
                                    skillTopic: doc.suggestedTopic || doc.title,
                                    level: doc.suggestedLevel || 'intermediate',
                                    sourceDocumentId: doc.id,
                                    generationMode: 'from_document',
                                    shareWithCommunity: true,
                                    language,
                                  });
                                  setNotice(
                                    isEn
                                      ? `Course generated and published to Community Library: "${res.course.skillTopic}".`
                                      : `Parcours généré et publié dans la bibliothèque partagée : « ${res.course.skillTopic} ».`
                                  );
                                  await loadOverview(true);
                                } catch (err) {
                                  setError(
                                    err instanceof Error ? err.message : 'Erreur lors de la génération.'
                                  );
                                } finally {
                                  setBusyAcademyId(null);
                                }
                              }}
                              className="px-3.5 py-1.5 rounded-full text-[11px] font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <GraduationCap className="w-3.5 h-3.5" />
                              )}
                              {isEn ? 'Generate & Publish' : 'Générer & Publier'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyAcademyId(`doc:${doc.id}`);
                                setError(null);
                                try {
                                  await deleteAcademyDocumentRequest(bearerToken, doc.id);
                                  await loadOverview(true);
                                } catch (err) {
                                  setError(
                                    err instanceof Error ? err.message : 'Erreur lors de la suppression.'
                                  );
                                } finally {
                                  setBusyAcademyId(null);
                                }
                              }}
                              className="p-2 rounded-full text-[var(--text-secondary)] hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                              title={isEn ? 'Delete document' : 'Supprimer le document'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 space-y-3">
              <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                <GraduationCap className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
                {isEn ? 'Community & Official Courses' : 'Parcours partagés & officiels'} ({(overview.academyCommunityCourses || []).length})
              </h3>
              {(overview.academyCommunityCourses || []).length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  {isEn ? 'No shared courses published yet.' : 'Aucun parcours partagé publié pour le moment.'}
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {(overview.academyCommunityCourses || []).map((course) => {
                    const isBusy = busyAcademyId === `course:${course.id}`;
                    return (
                      <div key={course.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-[var(--text-primary)] truncate">{course.skillTopic}</p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {course.isOfficialAdmin ? 'Officiel EVOLYS' : course.authorName} · {course.lessonsCount} leçons · {course.enrollCount} inscrit{course.enrollCount > 1 ? 's' : ''}
                            {course.sourceDocumentTitle ? ` · Source : ${course.sourceDocumentTitle}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyAcademyId(`course:${course.id}`);
                            setError(null);
                            try {
                              await deleteCommunityCourseRequest(bearerToken, course.id);
                              await loadOverview(true);
                            } catch (err) {
                              setError(
                                err instanceof Error ? err.message : 'Erreur lors de la suppression.'
                              );
                            } finally {
                              setBusyAcademyId(null);
                            }
                          }}
                          className="p-2 rounded-full text-[var(--text-secondary)] hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                          title={isEn ? 'Remove from community library' : 'Retirer du catalogue'}
                        >
                          {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
