import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  OAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  disableNetwork,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  AcademyState,
  ApplicationStatus,
  CandidateApplication,
  CompanyContact,
  ContactUserInteraction,
  CvAnalysisResult,
  RecreatedCvResult,
  RelayApplicationRecord,
  SavedCvHistoryItem,
  SubscriptionPlan,
  SubscriptionStatus,
  UserAccountProfile,
} from './types';

export const GMAIL_COMPOSE_SCOPE = 'https://www.googleapis.com/auth/gmail.compose';
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

const app = initializeApp(firebaseConfig);
const resolvedDbId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-evolyscvstudio-e13bd49e-82e5-41bd-b60d-b1ce89be232b';

const isBrowserEnv = typeof window !== 'undefined';

export const db = initializeFirestore(
  app,
  isBrowserEnv
    ? {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 20 },
        ignoreUndefinedProperties: true,
      }
    : {
        ignoreUndefinedProperties: true,
      },
  resolvedDbId
);
export const auth = getAuth(app);

export const FIREBASE_CONSOLE_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;
export const FIREBASE_AUTH_SETTINGS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;
export const FIRESTORE_QUOTA_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${resolvedDbId}/data?openUpgradeDialog=true`;
export const FIRESTORE_PRICING_URL = 'https://firebase.google.com/pricing#cloud-firestore';

const QUOTA_COOLDOWN_STORAGE_KEY = `evolys_fs_write_quota_until_${resolvedDbId}`;
let firestoreQuotaCircuitTripped = false;
const writtenDocFingerprints = new Map<string, string>();
const ensuredProfileCache = new Map<
  string,
  { profile: UserAccountProfile; seedSig: string }
>();

function computeWriteFingerprint(value: unknown): string {
  let raw = '';
  try {
    raw = JSON.stringify(value) || '';
  } catch {
    raw = String(value || '');
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${raw.length}:${(hash >>> 0).toString(16)}`;
}

function shouldSkipFirestoreWrite(path: string, fingerprint: string): boolean {
  return writtenDocFingerprints.get(path) === fingerprint;
}

function rememberFirestoreWrite(path: string, fingerprint: string): void {
  if (writtenDocFingerprints.size > 500) {
    const firstKey = writtenDocFingerprints.keys().next().value;
    if (firstKey) writtenDocFingerprints.delete(firstKey);
  }
  writtenDocFingerprints.set(path, fingerprint);
}

function computeNextPacificMidnightMs(): number {
  const now = Date.now();
  try {
    const ptNow = new Date(
      new Date(now).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })
    );
    const msIntoPtDay =
      ((ptNow.getHours() * 60 + ptNow.getMinutes()) * 60 + ptNow.getSeconds()) * 1000 +
      ptNow.getMilliseconds();
    const remaining = 24 * 60 * 60 * 1000 - msIntoPtDay;
    if (Number.isFinite(remaining) && remaining > 60_000 && remaining <= 25 * 60 * 60 * 1000) {
      return now + remaining + 60_000;
    }
  } catch {
    // Fallback if ICU timezone data is unavailable
  }
  return now + 12 * 60 * 60 * 1000;
}

export function isFirestoreQuotaExhaustedError(error: unknown): boolean {
  const code = String((error as { code?: string })?.code || '').toLowerCase();
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily write units')
  );
}

export function markFirestoreQuotaExhausted(error?: unknown): void {
  if (error !== undefined && !isFirestoreQuotaExhaustedError(error)) return;
  firestoreQuotaCircuitTripped = true;
  if (isBrowserEnv) {
    try {
      const resetAt = computeNextPacificMidnightMs();
      localStorage.setItem(QUOTA_COOLDOWN_STORAGE_KEY, String(resetAt));
    } catch {
      // Ignore storage error
    }
  }
  try {
    void disableNetwork(db).catch(() => {});
  } catch {
    // Ignore disableNetwork error
  }
}

export function isFirestoreWriteQuotaExhausted(): boolean {
  if (firestoreQuotaCircuitTripped) return true;
  if (!isBrowserEnv) return false;
  try {
    const raw = localStorage.getItem(QUOTA_COOLDOWN_STORAGE_KEY);
    if (!raw) return false;
    const resetAt = Number(raw);
    if (Number.isFinite(resetAt) && Date.now() < resetAt) {
      firestoreQuotaCircuitTripped = true;
      return true;
    }
    localStorage.removeItem(QUOTA_COOLDOWN_STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
  return false;
}

export function isFirebaseCloudEnabled(): boolean {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_ENABLE_FIREBASE === 'false') {
      return false;
    }
  } catch {
    // Ignore env check error
  }
  const pid = String((firebaseConfig as { projectId?: string })?.projectId || '').trim();
  return Boolean(pid && pid !== 'remixed-project-id');
}

// Validate connection to Firestore on startup only when Firebase Cloud is explicitly enabled
async function testConnection() {
  if (!isBrowserEnv || !isFirebaseCloudEnabled()) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    if (typeof (auth as { authStateReady?: () => Promise<void> }).authStateReady === 'function') {
      await (auth as { authStateReady: () => Promise<void> }).authStateReady();
    }
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (isFirestoreQuotaExhaustedError(error)) {
      markFirestoreQuotaExhausted(error);
      return;
    }
    const code = (error as { code?: string })?.code || '';
    const msg = error instanceof Error ? error.message : String(error || '');
    if (
      code === 'unavailable' ||
      code === 'deadline-exceeded' ||
      msg.includes('the client is offline')
    ) {
      console.warn('[EVOLYS Firestore] Backend unreachable right now; operating with local cache fallback.');
    }
  }
}
if (isFirebaseCloudEnabled()) {
  void testConnection();
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isFirestoreQuotaExhaustedError(error)) {
    markFirestoreQuotaExhausted(error);
  }
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Strict in-memory Gmail OAuth access token cache (never written to localStorage/sessionStorage)
let cachedGmailAccessToken: string | null = null;
let isSigningIn = false;

export function getCachedGmailAccessToken(): string | null {
  return cachedGmailAccessToken;
}

export function clearCachedGmailAccessToken(): void {
  cachedGmailAccessToken = null;
}

export function subscribeFirebaseAuth(
  onUserChanged: (user: User | null, gmailToken: string | null) => void
) {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedGmailAccessToken = null;
      onUserChanged(null, null);
    } else if (!isSigningIn) {
      onUserChanged(user, cachedGmailAccessToken);
    }
  });
}

export function formatFirebaseAuthError(err: unknown, language: 'fr' | 'en' = 'fr'): string {
  const isEn = language === 'en';
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err || '');
  const host = typeof window !== 'undefined' ? window.location.hostname : 'votre-domaine.app';

  if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
    return isEn
      ? `Domain "${host}" must be authorized in Firebase Console → Authentication → Settings.`
      : `Le domaine « ${host} » doit être autorisé dans Firebase Console → Authentication → Settings.`;
  }

  if (
    code === 'auth/operation-not-allowed' ||
    code === 'auth/configuration-not-found' ||
    msg.includes('operation-not-allowed') ||
    msg.includes('configuration-not-found')
  ) {
    return isEn
      ? 'Email/Password sign-in provider is not enabled yet in Firebase Console.'
      : 'La connexion E-mail/Mot de passe n’est pas encore activée dans Firebase Console.';
  }

  if (code === 'auth/network-request-failed' || msg.includes('network-request-failed')) {
    return isEn
      ? 'Network error while contacting Firebase. Please check your connection.'
      : 'Erreur réseau lors de la connexion au cloud. Vérifiez votre connexion internet.';
  }

  return msg || (isEn ? 'Cloud authentication failed.' : 'Échec de l’authentification cloud.');
}

export async function consumeFirebaseRedirectResult(): Promise<{
  user: User;
  gmailAccessToken: string | null;
} | null> {
  if (!isFirebaseCloudEnabled()) return null;
  try {
    const result = await getRedirectResult(auth);
    if (!result) return null;
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedGmailAccessToken = credential.accessToken;
    }
    return {
      user: result.user,
      gmailAccessToken: cachedGmailAccessToken,
    };
  } catch (err) {
    console.warn('[EVOLYS Firebase Redirect]', err);
    return null;
  }
}

export async function signInWithGoogleAccount(): Promise<{ user: User }> {
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });

  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    return { user: result.user };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, provider);
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export async function connectGmailComposeAccount(): Promise<{
  user: User;
  gmailAccessToken: string | null;
}> {
  const provider = new GoogleAuthProvider();
  provider.addScope(GMAIL_COMPOSE_SCOPE);
  provider.addScope(GMAIL_SEND_SCOPE);
  provider.setCustomParameters({ prompt: 'consent select_account' });

  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedGmailAccessToken = credential.accessToken;
    }
    return {
      user: result.user,
      gmailAccessToken: cachedGmailAccessToken,
    };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-blocked') {
      await signInWithRedirect(auth, provider);
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export async function signInWithAppleAccount(): Promise<{ user: User }> {
  const provider = new OAuthProvider('apple.com');
  provider.addScope('email');
  provider.addScope('name');
  provider.setCustomParameters({ locale: 'fr' });
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    return { user: result.user };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-blocked') {
      await signInWithRedirect(auth, provider);
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export async function firebaseSignOut(): Promise<void> {
  cachedGmailAccessToken = null;
  await signOut(auth);
}

// --- Helpers for Cloud Identity & Volumetric Safety ---

export function toFirebaseAuthEmail(identifier: string): string | null {
  const clean = String(identifier || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .toLowerCase();
  if (!clean) return null;
  if (clean.includes('@')) return clean;
  const digits = clean.replace(/\D/g, '');
  if (digits.length >= 6) {
    return `p_${digits}@phone.evolys.app`;
  }
  return null;
}

// Strip undefined properties recursively for Firestore Maps
function sanitizeForFirestore<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (val !== null && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out as T;
  }
  return val;
}

function clampStr(val: string | undefined, max: number): string {
  return (val || '').trim().slice(0, max);
}

function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `id_${Date.now()}`;
}

function buildLocalFallbackProfile(
  fbUser: User,
  seed?: Partial<UserAccountProfile>,
  defaultLocality = "Côte d'Ivoire"
): UserAccountProfile {
  const displayName = (fbUser.displayName || '').trim();
  const parts = displayName.split(/\s+/).filter(Boolean);
  const firstName = clampStr(seed?.firstName || parts[0] || 'Membre', 100);
  const lastName = clampStr(seed?.lastName || parts.slice(1).join(' ') || 'EVOLYS', 100);
  const now = new Date();
  const trialEnds = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
  const rawEmail = seed?.email || fbUser.email || `${fbUser.uid}@evolys.local`;
  const isSyntheticPhoneEmail = rawEmail.endsWith('@phone.evolys.app');
  return {
    uid: fbUser.uid,
    firstName,
    lastName,
    email: clampStr(isSyntheticPhoneEmail ? '' : rawEmail, 200) || `${fbUser.uid}@evolys.local`,
    phone: clampStr(seed?.phone || fbUser.phoneNumber || '', 40),
    authMethod: (seed?.authMethod || 'password') as 'password' | 'google' | 'apple' | 'email_otp',
    locality: clampStr(seed?.locality || defaultLocality, 120),
    plan: seed?.plan || 'trial',
    subscriptionStatus: seed?.subscriptionStatus || 'trialing',
    trialStartedAt: seed?.trialStartedAt || now.toISOString(),
    trialEndsAt: seed?.trialEndsAt || trialEnds.toISOString(),
    stripeCustomerId: seed?.stripeCustomerId,
  };
}

export async function ensureFirestoreUserProfile(
  fbUser: User,
  seed?: Partial<UserAccountProfile>,
  defaultLocality = "Côte d'Ivoire"
): Promise<UserAccountProfile> {
  const seedSig = computeWriteFingerprint({
    plan: seed?.plan || '',
    subscriptionStatus: seed?.subscriptionStatus || '',
    locality: seed?.locality || defaultLocality,
    firstName: seed?.firstName || '',
    lastName: seed?.lastName || '',
    phone: seed?.phone || '',
  });
  const cached = ensuredProfileCache.get(fbUser.uid);
  if (cached && cached.seedSig === seedSig) {
    return cached.profile;
  }
  if (!isFirebaseCloudEnabled() || isFirestoreWriteQuotaExhausted()) {
    const fallback = cached?.profile || buildLocalFallbackProfile(fbUser, seed, defaultLocality);
    ensuredProfileCache.set(fbUser.uid, { profile: fallback, seedSig });
    return fallback;
  }

  const path = `users/${fbUser.uid}`;
  const ref = doc(db, 'users', fbUser.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      const existingProfile: UserAccountProfile = {
        uid: String(data.uid || fbUser.uid),
        firstName: String(data.firstName || seed?.firstName || ''),
        lastName: String(data.lastName || seed?.lastName || ''),
        email: String(data.email || fbUser.email || seed?.email || ''),
        phone: String(data.phone || seed?.phone || ''),
        authMethod: (data.authMethod as UserAccountProfile['authMethod']) || 'password',
        locality: String(data.locality || seed?.locality || defaultLocality),
        plan: (data.plan as SubscriptionPlan) || 'trial',
        subscriptionStatus: (data.subscriptionStatus as SubscriptionStatus) || 'trialing',
        trialStartedAt: String(data.trialStartedAt || new Date().toISOString()),
        trialEndsAt: String(data.trialEndsAt || new Date(Date.now() + 3 * 86400000).toISOString()),
        stripeCustomerId: data.stripeCustomerId ? String(data.stripeCustomerId) : undefined,
      };
      ensuredProfileCache.set(fbUser.uid, { profile: existingProfile, seedSig });
      return existingProfile;
    }

    const fallback = buildLocalFallbackProfile(fbUser, seed, defaultLocality);
    const now = new Date();
    const trialEnds = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

    // Create rule requires initial plan='trial' & subscriptionStatus='trialing'
    const profilePayload = {
      uid: fbUser.uid,
      firstName: fallback.firstName,
      lastName: fallback.lastName,
      email: fallback.email,
      phone: fallback.phone,
      authMethod: fallback.authMethod,
      locality: fallback.locality,
      plan: 'trial' as const,
      subscriptionStatus: 'trialing' as const,
      trialStartedAt: seed?.trialStartedAt || now.toISOString(),
      trialEndsAt: seed?.trialEndsAt || trialEnds.toISOString(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, profilePayload);

    // Non-admin subscription plans are synced strictly server-side; only verified Admins may sync plan overrides client-side
    if (
      canRunAdminFirestoreRealtime() &&
      seed?.plan &&
      seed.plan !== 'trial' &&
      seed.subscriptionStatus
    ) {
      await updateDoc(ref, {
        plan: seed.plan,
        subscriptionStatus: seed.subscriptionStatus,
        ...(seed.stripeCustomerId
          ? { stripeCustomerId: clampStr(seed.stripeCustomerId, 120) }
          : {}),
        updatedAt: serverTimestamp(),
      });
    }

    ensuredProfileCache.set(fbUser.uid, { profile: fallback, seedSig });
    return fallback;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function getOrCreateFirestoreUserProfile(
  user: User,
  authMethod: 'password' | 'google' | 'apple' = 'password',
  defaultLocality = "Côte d'Ivoire"
): Promise<UserAccountProfile> {
  return ensureFirestoreUserProfile(user, { authMethod }, defaultLocality);
}

export async function updateFirestoreUserProfileDetails(
  uid: string,
  details: { firstName?: string; lastName?: string; phone?: string; locality?: string }
): Promise<void> {
  if (!isFirebaseCloudEnabled() || isFirestoreWriteQuotaExhausted()) return;
  const path = `users/${uid}`;
  const fp = computeWriteFingerprint({ op: 'profile_details', details });
  if (shouldSkipFirestoreWrite(`${path}#details`, fp)) return;
  try {
    const updateData: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (details.firstName !== undefined) updateData.firstName = clampStr(details.firstName, 100);
    if (details.lastName !== undefined) updateData.lastName = clampStr(details.lastName, 100);
    if (details.phone !== undefined) updateData.phone = clampStr(details.phone, 40);
    if (details.locality !== undefined) updateData.locality = clampStr(details.locality, 120);
    await updateDoc(doc(db, 'users', uid), updateData);
    rememberFirestoreWrite(`${path}#details`, fp);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateFirestoreUserPlan(
  uid: string,
  plan: SubscriptionPlan,
  subscriptionStatus: SubscriptionStatus,
  stripeCustomerId?: string
): Promise<void> {
  if (!isFirebaseCloudEnabled() || isFirestoreWriteQuotaExhausted()) return;
  const path = `users/${uid}`;
  const fp = computeWriteFingerprint({ op: 'plan', plan, subscriptionStatus, stripeCustomerId });
  if (shouldSkipFirestoreWrite(`${path}#plan`, fp)) return;
  try {
    const updateData: Record<string, unknown> = {
      plan,
      subscriptionStatus,
      updatedAt: serverTimestamp(),
    };
    if (stripeCustomerId) {
      updateData.stripeCustomerId = clampStr(stripeCustomerId, 120);
    }
    await updateDoc(doc(db, 'users', uid), updateData);
    rememberFirestoreWrite(`${path}#plan`, fp);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateFirestoreUserLocality(uid: string, locality: string): Promise<void> {
  return updateFirestoreUserProfileDetails(uid, { locality });
}

export async function saveCvToFirestore(
  uid: string,
  item: SavedCvHistoryItem
): Promise<void> {
  if (!isFirebaseCloudEnabled() || isFirestoreWriteQuotaExhausted()) return;
  const cvId = sanitizeDocId(item.id);
  const path = `users/${uid}/cvs/${cvId}`;
  const sanitizedAnalysis = sanitizeForFirestore<CvAnalysisResult>(item.analysis);
  const sanitizedRecreated = item.recreated
    ? sanitizeForFirestore<RecreatedCvResult>(item.recreated)
    : undefined;
  const fp = computeWriteFingerprint({
    targetRole: clampStr(item.targetRole, 160),
    formatScore: Math.max(0, Math.min(100, Math.round(item.formatScore))),
    contentScore: Math.max(0, Math.min(100, Math.round(item.contentScore))),
    analyzedAt: clampStr(item.analyzedAt, 50),
    analysis: sanitizedAnalysis,
    recreated: sanitizedRecreated,
  });
  if (shouldSkipFirestoreWrite(path, fp)) return;
  try {
    const ref = doc(db, 'users', uid, 'cvs', cvId);
    const existingSnap = await getDoc(ref);

    if (existingSnap.exists()) {
      const updatePayload: Record<string, unknown> = {
        targetRole: clampStr(item.targetRole, 160),
        formatScore: Math.max(0, Math.min(100, Math.round(item.formatScore))),
        contentScore: Math.max(0, Math.min(100, Math.round(item.contentScore))),
        analyzedAt: clampStr(item.analyzedAt, 50),
        analysis: sanitizedAnalysis,
        updatedAt: serverTimestamp(),
      };
      if (sanitizedRecreated) {
        updatePayload.recreated = sanitizedRecreated;
      }
      await updateDoc(ref, updatePayload);
    } else {
      const createPayload: Record<string, unknown> = {
        id: cvId,
        ownerUid: uid,
        fileName: clampStr(item.fileName || 'CV.pdf', 200),
        candidateName: clampStr(item.candidateName || '', 160),
        targetRole: clampStr(item.targetRole || '', 160),
        formatScore: Math.max(0, Math.min(100, Math.round(item.formatScore))),
        contentScore: Math.max(0, Math.min(100, Math.round(item.contentScore))),
        analyzedAt: clampStr(item.analyzedAt, 50),
        analysis: sanitizedAnalysis,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (sanitizedRecreated) {
        createPayload.recreated = sanitizedRecreated;
      }
      await setDoc(ref, createPayload);
    }
    rememberFirestoreWrite(path, fp);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listCvsFromFirestore(uid: string): Promise<SavedCvHistoryItem[]> {
  const path = `users/${uid}/cvs`;
  try {
    const q = query(
      collection(db, 'users', uid, 'cvs'),
      where('ownerUid', '==', uid),
      orderBy('analyzedAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        fileName: String(data.fileName || ''),
        candidateName: String(data.candidateName || ''),
        targetRole: String(data.targetRole || ''),
        formatScore: Number(data.formatScore || 0),
        contentScore: Number(data.contentScore || 0),
        analyzedAt: String(data.analyzedAt || ''),
        analysis: data.analysis as CvAnalysisResult,
        recreated: data.recreated as RecreatedCvResult | undefined,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveApplicationToFirestore(
  uid: string,
  appItem: CandidateApplication
): Promise<void> {
  if (!isFirebaseCloudEnabled() || isFirestoreWriteQuotaExhausted()) return;
  const appId = sanitizeDocId(appItem.id);
  const path = `users/${uid}/applications/${appId}`;
  const fp = computeWriteFingerprint({
    status: appItem.status,
    notes: clampStr(appItem.notes || '', 1000),
    recipientEmail: clampStr(appItem.recipientEmail, 200),
    coverLetterSnapshot: clampStr(appItem.coverLetterSnapshot, 15000),
    gmailMessageId: clampStr(appItem.gmailMessageId, 160),
  });
  if (shouldSkipFirestoreWrite(path, fp)) return;
  try {
    const ref = doc(db, 'users', uid, 'applications', appId);
    const existingSnap = await getDoc(ref);

    if (existingSnap.exists()) {
      const updatePayload: Record<string, unknown> = {
        status: appItem.status,
        notes: clampStr(appItem.notes || '', 1000),
        updatedAt: serverTimestamp(),
      };
      if (appItem.recipientEmail) {
        updatePayload.recipientEmail = clampStr(appItem.recipientEmail, 200);
      }
      if (appItem.coverLetterSnapshot) {
        updatePayload.coverLetterSnapshot = clampStr(appItem.coverLetterSnapshot, 15000);
      }
      if (appItem.gmailMessageId) {
        updatePayload.gmailMessageId = clampStr(appItem.gmailMessageId, 160);
      }
      await updateDoc(ref, updatePayload);
    } else {
      const payload: Record<string, unknown> = {
        id: appId,
        ownerUid: uid,
        candidateName: clampStr(appItem.candidateName || 'Candidat', 160),
        company: clampStr(appItem.company || 'Entreprise', 160),
        jobTitle: clampStr(appItem.jobTitle || 'Poste', 200),
        status: appItem.status,
        appliedDate: clampStr(appItem.appliedDate || new Date().toISOString().slice(0, 10), 40),
        atsScoreSnapshot: Math.max(0, Math.min(100, Math.round(appItem.atsScoreSnapshot || 0))),
        notes: clampStr(appItem.notes || '', 1000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (appItem.recipientEmail) {
        payload.recipientEmail = clampStr(appItem.recipientEmail, 200);
      }
      if (appItem.coverLetterSnapshot) {
        payload.coverLetterSnapshot = clampStr(appItem.coverLetterSnapshot, 15000);
      }
      if (appItem.gmailMessageId) {
        payload.gmailMessageId = clampStr(appItem.gmailMessageId, 160);
      }
      await setDoc(ref, payload);
    }
    rememberFirestoreWrite(path, fp);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateApplicationStatusInFirestore(
  uid: string,
  appId: string,
  status: ApplicationStatus,
  notes?: string
): Promise<void> {
  if (!isFirebaseCloudEnabled() || isFirestoreWriteQuotaExhausted()) return;
  const cleanId = sanitizeDocId(appId);
  const path = `users/${uid}/applications/${cleanId}`;
  const fp = computeWriteFingerprint({ status, notes: notes !== undefined ? clampStr(notes, 1000) : undefined });
  if (shouldSkipFirestoreWrite(`${path}#status`, fp)) return;
  try {
    const updatePayload: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (notes !== undefined) {
      updatePayload.notes = clampStr(notes, 1000);
    }
    await updateDoc(doc(db, 'users', uid, 'applications', cleanId), updatePayload);
    rememberFirestoreWrite(`${path}#status`, fp);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteApplicationFromFirestore(uid: string, appId: string): Promise<void> {
  if (!isFirebaseCloudEnabled() || isFirestoreWriteQuotaExhausted()) return;
  const cleanId = sanitizeDocId(appId);
  const path = `users/${uid}/applications/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'applications', cleanId));
    writtenDocFingerprints.delete(path);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listApplicationsFromFirestore(uid: string): Promise<CandidateApplication[]> {
  const path = `users/${uid}/applications`;
  try {
    const q = query(
      collection(db, 'users', uid, 'applications'),
      where('ownerUid', '==', uid),
      orderBy('appliedDate', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        candidateName: String(data.candidateName || ''),
        company: String(data.company || ''),
        jobTitle: String(data.jobTitle || ''),
        recipientEmail: data.recipientEmail ? String(data.recipientEmail) : undefined,
        status: data.status as ApplicationStatus,
        appliedDate: String(data.appliedDate || ''),
        atsScoreSnapshot: Number(data.atsScoreSnapshot || 0),
        notes: String(data.notes || ''),
        coverLetterSnapshot: data.coverLetterSnapshot
          ? String(data.coverLetterSnapshot)
          : undefined,
        gmailMessageId: data.gmailMessageId ? String(data.gmailMessageId) : undefined,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveAcademyStateToFirestore(
  uid: string,
  academyState: AcademyState
): Promise<void> {
  if (!isFirebaseCloudEnabled() || isFirestoreWriteQuotaExhausted()) return;
  const stateId = 'state';
  const path = `users/${uid}/academy/${stateId}`;
  const boundedCourses = sanitizeForFirestore((academyState.courses || []).slice(0, 15));
  const xpTotal = Math.max(0, Math.min(1000000, Math.round(academyState.xpTotal || 0)));
  const streakDays = Math.max(0, Math.min(36500, Math.round(academyState.streakDays || 0)));
  const lastCompletedDate = academyState.lastCompletedDate
    ? clampStr(academyState.lastCompletedDate, 40)
    : undefined;
  const fp = computeWriteFingerprint({ xpTotal, streakDays, lastCompletedDate, courses: boundedCourses });
  if (shouldSkipFirestoreWrite(path, fp)) return;
  try {
    const ref = doc(db, 'users', uid, 'academy', stateId);
    const snap = await getDoc(ref);

    if (snap.exists()) {
      const updatePayload: Record<string, unknown> = {
        xpTotal,
        streakDays,
        courses: boundedCourses,
        updatedAt: serverTimestamp(),
      };
      if (lastCompletedDate) {
        updatePayload.lastCompletedDate = lastCompletedDate;
      }
      await updateDoc(ref, updatePayload);
    } else {
      const createPayload: Record<string, unknown> = {
        id: stateId,
        ownerUid: uid,
        xpTotal,
        streakDays,
        courses: boundedCourses,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (lastCompletedDate) {
        createPayload.lastCompletedDate = lastCompletedDate;
      }
      await setDoc(ref, createPayload);
    }
    rememberFirestoreWrite(path, fp);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function getAcademyStateFromFirestore(uid: string): Promise<AcademyState | null> {
  const path = `users/${uid}/academy/state`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'academy', 'state'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      xpTotal: Number(data.xpTotal || 0),
      streakDays: Number(data.streakDays || 0),
      lastCompletedDate: data.lastCompletedDate ? String(data.lastCompletedDate) : undefined,
      courses: Array.isArray(data.courses) ? (data.courses as AcademyState['courses']) : [],
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

// --- High-Level Cloud Sync Wrappers (Never Block Local Auth if Firebase Email/Password isn't toggled yet) ---

export async function syncFirebaseCloudRegister(params: {
  identifier: string;
  password: string;
  user: UserAccountProfile;
}): Promise<{ ok: boolean; idToken?: string; providerDisabled?: boolean }> {
  if (!isFirebaseCloudEnabled()) return { ok: false, providerDisabled: true };
  const fbEmail = toFirebaseAuthEmail(params.identifier);
  if (!fbEmail || !params.password) return { ok: false };

  isSigningIn = true;
  try {
    let fbUser: User | null = null;
    try {
      const cred = await createUserWithEmailAndPassword(auth, fbEmail, params.password);
      fbUser = cred.user;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        const signed = await signInWithEmailAndPassword(auth, fbEmail, params.password).catch(
          () => null
        );
        fbUser = signed?.user || null;
      } else if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        return { ok: false, providerDisabled: true };
      } else {
        throw err;
      }
    }

    if (!fbUser) return { ok: false };

    const fullName = `${params.user.firstName} ${params.user.lastName}`.trim();
    if (fullName && fbUser.displayName !== fullName) {
      await updateProfile(fbUser, { displayName: fullName }).catch(() => {});
    }

    await ensureFirestoreUserProfile(fbUser, { ...params.user, authMethod: 'password' });
    const idToken = await fbUser.getIdToken();
    return { ok: true, idToken };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
      return { ok: false, providerDisabled: true };
    }
    console.warn('[EVOLYS Cloud Register Sync]', err);
    return { ok: false };
  } finally {
    isSigningIn = false;
  }
}

export async function syncFirebaseCloudLogin(params: {
  identifier: string;
  password: string;
  seedProfile?: UserAccountProfile;
}): Promise<{
  ok: boolean;
  providerDisabled?: boolean;
  idToken?: string;
  profile?: UserAccountProfile;
  cvs?: SavedCvHistoryItem[];
  applications?: CandidateApplication[];
  academy?: AcademyState | null;
}> {
  if (!isFirebaseCloudEnabled()) return { ok: false, providerDisabled: true };
  const fbEmail = toFirebaseAuthEmail(params.identifier);
  if (!fbEmail || !params.password) return { ok: false };

  isSigningIn = true;
  try {
    let fbUser: User | null = null;
    try {
      const cred = await signInWithEmailAndPassword(auth, fbEmail, params.password);
      fbUser = cred.user;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        return { ok: false, providerDisabled: true };
      }
      // If user already authenticated locally via backend, backfill Firebase Auth record seamlessly
      if (
        params.seedProfile &&
        (code === 'auth/user-not-found' || code === 'auth/invalid-credential')
      ) {
        try {
          const created = await createUserWithEmailAndPassword(auth, fbEmail, params.password);
          fbUser = created.user;
        } catch {
          return { ok: false };
        }
      } else {
        return { ok: false };
      }
    }

    if (!fbUser) return { ok: false };

    const profile = await ensureFirestoreUserProfile(
      fbUser,
      params.seedProfile ? { ...params.seedProfile, authMethod: 'password' } : { authMethod: 'password' }
    );
    const [cvs, applications, academy, idToken] = await Promise.all([
      listCvsFromFirestore(fbUser.uid).catch(() => []),
      listApplicationsFromFirestore(fbUser.uid).catch(() => []),
      getAcademyStateFromFirestore(fbUser.uid).catch(() => null),
      fbUser.getIdToken(),
    ]);

    return {
      ok: true,
      idToken,
      profile,
      cvs,
      applications,
      academy,
    };
  } catch (err) {
    console.warn('[EVOLYS Cloud Login Sync]', err);
    return { ok: false };
  } finally {
    isSigningIn = false;
  }
}

export async function syncFirebasePasswordUpdate(newPassword: string): Promise<void> {
  if (!isFirebaseCloudEnabled()) return;
  try {
    if (auth.currentUser && newPassword.trim().length >= 6) {
      await updatePassword(auth.currentUser, newPassword.trim());
    }
  } catch {
    // Ignore if recent-login is required on Firebase Auth client
  }
}

export interface AdminCloudBackupSnapshot {
  id: string;
  ownerEmail: string;
  payloadJson: string;
  usersCount: number;
  contactsCount: number;
  applicationsCount: number;
}

const ADMIN_BACKUP_DOC_ID = 'evolys_store_v1';

export const ADMIN_CLOUD_EMAILS = ['artifexoption@gmail.com', 'evolys.support@icloud.com'];

export function isAdminEmailClient(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  return Boolean(clean && ADMIN_CLOUD_EMAILS.includes(clean));
}

export function canRunAdminFirestoreRealtime(): boolean {
  if (!isFirebaseCloudEnabled()) return false;
  const u = auth.currentUser;
  return Boolean(u && u.emailVerified && isAdminEmailClient(u.email));
}

export async function connectAdminGoogleSync(): Promise<User | null> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  isSigningIn = true;
  try {
    const res = await signInWithPopup(auth, provider);
    return res.user;
  } finally {
    isSigningIn = false;
  }
}

export async function syncAdminCloudBackupToFirestore(params: {
  payloadJson: string;
  usersCount: number;
  contactsCount: number;
  applicationsCount: number;
  allowShrink?: boolean;
}): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (
    !currentUser ||
    !currentUser.email ||
    !canRunAdminFirestoreRealtime() ||
    isFirestoreWriteQuotaExhausted()
  ) {
    return false;
  }
  if (!params.payloadJson || params.payloadJson.length > 895000) return false;

  const backupPath = `admin_backups/${ADMIN_BACKUP_DOC_ID}`;
  const fp = computeWriteFingerprint({
    payloadJson: params.payloadJson,
    usersCount: Math.max(0, Math.round(params.usersCount)),
    contactsCount: Math.max(0, Math.round(params.contactsCount)),
    applicationsCount: Math.max(0, Math.round(params.applicationsCount)),
  });
  if (shouldSkipFirestoreWrite(backupPath, fp)) return true;

  try {
    const ref = doc(db, 'admin_backups', ADMIN_BACKUP_DOC_ID);
    const existingSnap = await getDoc(ref).catch(() => null);
    const ownerEmail = clampStr(currentUser.email, 200);

    if (existingSnap && existingSnap.exists()) {
      const existingData = existingSnap.data();
      const prevUsers = Number(existingData.usersCount || 0);
      const prevContacts = Number(existingData.contactsCount || 0);
      const prevApps = Number(existingData.applicationsCount || 0);

      // Protect cloud vault against being overwritten by a cold/stale Vercel lambda
      if (
        !params.allowShrink &&
        (prevUsers > params.usersCount ||
          prevContacts > params.contactsCount ||
          prevApps > params.applicationsCount)
      ) {
        return false;
      }

      if (String(existingData.payloadJson || '') === params.payloadJson) {
        rememberFirestoreWrite(backupPath, fp);
        return true;
      }

      await updateDoc(ref, {
        ownerEmail,
        payloadJson: params.payloadJson,
        usersCount: Math.max(0, Math.round(params.usersCount)),
        contactsCount: Math.max(0, Math.round(params.contactsCount)),
        applicationsCount: Math.max(0, Math.round(params.applicationsCount)),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: ADMIN_BACKUP_DOC_ID,
        ownerEmail,
        payloadJson: params.payloadJson,
        usersCount: Math.max(0, Math.round(params.usersCount)),
        contactsCount: Math.max(0, Math.round(params.contactsCount)),
        applicationsCount: Math.max(0, Math.round(params.applicationsCount)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    rememberFirestoreWrite(backupPath, fp);
    return true;
  } catch (err) {
    if (isFirestoreQuotaExhaustedError(err)) {
      markFirestoreQuotaExhausted(err);
    }
    return false;
  }
}

export async function loadAdminCloudBackupFromFirestore(): Promise<AdminCloudBackupSnapshot | null> {
  if (!canRunAdminFirestoreRealtime()) return null;
  try {
    const ref = doc(db, 'admin_backups', ADMIN_BACKUP_DOC_ID);
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: String(data.id || ADMIN_BACKUP_DOC_ID),
      ownerEmail: String(data.ownerEmail || ''),
      payloadJson: String(data.payloadJson || ''),
      usersCount: Number(data.usersCount || 0),
      contactsCount: Number(data.contactsCount || 0),
      applicationsCount: Number(data.applicationsCount || 0),
    };
  } catch {
    return null;
  }
}

export async function listAllFirestoreUsersForAdmin(): Promise<UserAccountProfile[]> {
  if (!canRunAdminFirestoreRealtime()) return [];
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(500)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        firstName: String(data.firstName || 'Membre'),
        lastName: String(data.lastName || 'EVOLYS'),
        email: String(data.email || ''),
        phone: String(data.phone || ''),
        authMethod: (data.authMethod as UserAccountProfile['authMethod']) || 'password',
        locality: String(data.locality || "Côte d'Ivoire"),
        plan: (data.plan as SubscriptionPlan) || 'trial',
        subscriptionStatus: (data.subscriptionStatus as SubscriptionStatus) || 'trialing',
        trialStartedAt: String(data.trialStartedAt || new Date().toISOString()),
        trialEndsAt: String(data.trialEndsAt || new Date(Date.now() + 3 * 86400000).toISOString()),
        stripeCustomerId: data.stripeCustomerId ? String(data.stripeCustomerId) : undefined,
      };
    });
  } catch {
    return [];
  }
}

export async function deleteFirestoreUserByAdmin(uid: string): Promise<void> {
  if (!canRunAdminFirestoreRealtime() || isFirestoreWriteQuotaExhausted()) return;
  const cleanUid = sanitizeDocId(uid);
  const path = `users/${cleanUid}`;
  try {
    await deleteDoc(doc(db, 'users', cleanUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

function buildLiveContactDocId(email?: string, companyName?: string, jobUrl?: string): string {
  const seed = (email || `${companyName || 'org'}_${jobUrl || ''}`)
    .toLowerCase()
    .trim();
  return sanitizeDocId(`c_${seed}`);
}

export async function saveLiveContactToFirestore(params: {
  id?: string;
  email?: string;
  phone?: string;
  contactInfo?: string;
  companyName: string;
  lastJobTitle?: string;
  jobUrl?: string;
  locality?: string;
  portalSource?: string;
  source: CompanyContact['source'];
  discoveredByName?: string;
  discoveredByEmail?: string;
  interaction?: ContactUserInteraction;
}): Promise<void> {
  if (!isFirebaseCloudEnabled() || isFirestoreWriteQuotaExhausted()) return;
  const fbUser = auth.currentUser;
  if (!fbUser) return;
  const docId = params.id
    ? sanitizeDocId(params.id)
    : buildLiveContactDocId(params.email, params.companyName, params.jobUrl);
  const path = `live_contacts/${docId}`;
  const cleanEmail = clampStr((params.email || '').toLowerCase(), 200);
  const cleanCompany = clampStr(params.companyName || 'Entreprise', 160) || 'Entreprise';
  const fp = computeWriteFingerprint({
    docId,
    cleanEmail,
    cleanCompany,
    phone: clampStr(params.phone, 60),
    lastJobTitle: clampStr(params.lastJobTitle, 160),
    action: params.interaction?.action || 'none',
    actor: params.interaction?.uid || fbUser.uid,
  });
  if (shouldSkipFirestoreWrite(path, fp)) return;

  try {
    const ref = doc(db, 'live_contacts', docId);
    const snap = await getDoc(ref).catch(() => null);

    if (snap && snap.exists()) {
      const existing = snap.data();
      const prevViewed = Array.isArray(existing.viewedByUsers)
        ? (existing.viewedByUsers as ContactUserInteraction[])
        : [];
      const prevApplied = Array.isArray(existing.appliedByUsers)
        ? (existing.appliedByUsers as ContactUserInteraction[])
        : [];

      let nextViewed = prevViewed;
      let nextApplied = prevApplied;
      if (params.interaction) {
        const cleanInt = sanitizeForFirestore({
          uid: clampStr(params.interaction.uid || fbUser.uid, 120),
          userName: clampStr(params.interaction.userName || 'Candidat', 140),
          userEmail: clampStr(params.interaction.userEmail || '', 180),
          jobTitle: params.interaction.jobTitle ? clampStr(params.interaction.jobTitle, 140) : undefined,
          action: params.interaction.action,
          at: clampStr(params.interaction.at || new Date().toISOString(), 40),
        });
        if (params.interaction.action === 'applied') {
          const filtered = prevApplied.filter(
            (i) => !(i.uid === cleanInt.uid && i.jobTitle === cleanInt.jobTitle)
          );
          nextApplied = [cleanInt, ...filtered].slice(0, 50);
        } else {
          const filtered = prevViewed.filter(
            (i) => !(i.uid === cleanInt.uid && i.jobTitle === cleanInt.jobTitle)
          );
          nextViewed = [cleanInt, ...filtered].slice(0, 50);
        }
      }

      const updatePayload: Record<string, unknown> = {
        email: cleanEmail || String(existing.email || ''),
        viewedByUsers: nextViewed,
        appliedByUsers: nextApplied,
        updatedAt: serverTimestamp(),
      };
      if (params.phone) updatePayload.phone = clampStr(params.phone, 60);
      if (params.contactInfo) updatePayload.contactInfo = clampStr(params.contactInfo, 240);
      if (params.lastJobTitle) updatePayload.lastJobTitle = clampStr(params.lastJobTitle, 160);
      if (params.jobUrl) updatePayload.jobUrl = clampStr(params.jobUrl, 500);
      if (params.locality) updatePayload.locality = clampStr(params.locality, 120);
      if (params.portalSource) updatePayload.portalSource = clampStr(params.portalSource, 100);
      await updateDoc(ref, updatePayload);
    } else {
      const cleanInt = params.interaction
        ? sanitizeForFirestore({
            uid: clampStr(params.interaction.uid || fbUser.uid, 120),
            userName: clampStr(params.interaction.userName || 'Candidat', 140),
            userEmail: clampStr(params.interaction.userEmail || '', 180),
            jobTitle: params.interaction.jobTitle ? clampStr(params.interaction.jobTitle, 140) : undefined,
            action: params.interaction.action,
            at: clampStr(params.interaction.at || new Date().toISOString(), 40),
          })
        : null;

      const createPayload: Record<string, unknown> = {
        id: docId,
        reporterUid: fbUser.uid,
        email: cleanEmail,
        companyName: cleanCompany,
        source: params.source,
        addedAt: new Date().toISOString(),
        viewedByUsers: cleanInt && cleanInt.action === 'viewed' ? [cleanInt] : [],
        appliedByUsers: cleanInt && cleanInt.action === 'applied' ? [cleanInt] : [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.phone) createPayload.phone = clampStr(params.phone, 60);
      if (params.contactInfo) createPayload.contactInfo = clampStr(params.contactInfo, 240);
      if (params.lastJobTitle) createPayload.lastJobTitle = clampStr(params.lastJobTitle, 160);
      if (params.jobUrl) createPayload.jobUrl = clampStr(params.jobUrl, 500);
      if (params.locality) createPayload.locality = clampStr(params.locality, 120);
      if (params.portalSource) createPayload.portalSource = clampStr(params.portalSource, 100);
      if (params.discoveredByName) {
        createPayload.discoveredByName = clampStr(params.discoveredByName, 160);
      }
      if (params.discoveredByEmail) {
        createPayload.discoveredByEmail = clampStr(params.discoveredByEmail, 200);
      }
      await setDoc(ref, createPayload);
    }
    rememberFirestoreWrite(path, fp);
  } catch (err) {
    if (isFirestoreQuotaExhaustedError(err)) {
      markFirestoreQuotaExhausted(err);
    }
    // Non-blocking cloud mirror when user token is backend-only
  }
}

export async function deleteLiveContactFromFirestore(contactId: string): Promise<void> {
  if (!canRunAdminFirestoreRealtime() || isFirestoreWriteQuotaExhausted()) return;
  const cleanId = sanitizeDocId(contactId);
  const path = `live_contacts/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'live_contacts', cleanId));
    writtenDocFingerprints.delete(path);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveLiveRelayToFirestore(relay: RelayApplicationRecord): Promise<void> {
  if (!isFirebaseCloudEnabled() || isFirestoreWriteQuotaExhausted()) return;
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.uid !== relay.ownerUid) return;
  const relayId = sanitizeDocId(relay.id);
  const path = `live_relays/${relayId}`;
  try {
    await ensureFirestoreUserProfile(fbUser);
    const ref = doc(db, 'live_relays', relayId);
    const payload: Record<string, unknown> = {
      id: relayId,
      ownerUid: fbUser.uid,
      candidateName: clampStr(relay.candidateName || 'Candidat', 160),
      candidateEmail: clampStr(relay.candidateEmail || fbUser.email || '', 200),
      candidatePhone: clampStr(relay.candidatePhone || '', 40),
      company: clampStr(relay.company || 'Entreprise', 160),
      jobTitle: clampStr(relay.jobTitle || 'Poste', 200),
      jobDescription: clampStr(relay.jobDescription || '', 15000),
      atsScore: Math.max(0, Math.min(100, Math.round(relay.atsScore || 0))),
      matchScore: Math.max(0, Math.min(100, Math.round(relay.matchScore || 0))),
      cvData: sanitizeForFirestore(relay.cvData),
      coverLetterText: clampStr(relay.coverLetterText || '', 15000),
      adminDossier: sanitizeForFirestore(relay.adminDossier),
      status: 'queued_10m',
      autoSendEnabled: Boolean(relay.autoSendEnabled),
      queuedAt: clampStr(relay.queuedAt || new Date().toISOString(), 50),
      scheduledSendAt: clampStr(relay.scheduledSendAt || new Date().toISOString(), 50),
      recruiterToken: clampStr(relay.recruiterToken || relayId, 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (relay.companyEmail) payload.companyEmail = clampStr(relay.companyEmail, 200);
    if (relay.jobLocation) payload.jobLocation = clampStr(relay.jobLocation, 140);
    if (relay.jobUrl) payload.jobUrl = clampStr(relay.jobUrl, 500);
    if (relay.candidateNote) payload.candidateNote = clampStr(relay.candidateNote, 1000);
    if (relay.aiCandidateMessage) {
      payload.aiCandidateMessage = clampStr(relay.aiCandidateMessage, 2000);
    }
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateLiveRelayInFirestore(
  relayId: string,
  patch: Partial<RelayApplicationRecord>
): Promise<void> {
  if (!canRunAdminFirestoreRealtime() || isFirestoreWriteQuotaExhausted()) return;
  const cleanId = sanitizeDocId(relayId);
  try {
    const updatePayload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.companyEmail !== undefined) {
      updatePayload.companyEmail = clampStr(patch.companyEmail, 200);
    }
    if (patch.status !== undefined) updatePayload.status = patch.status;
    if (patch.autoSendEnabled !== undefined) {
      updatePayload.autoSendEnabled = Boolean(patch.autoSendEnabled);
    }
    if (patch.sentToCompanyAt !== undefined) {
      updatePayload.sentToCompanyAt = clampStr(patch.sentToCompanyAt, 50);
    }
    if (patch.emailDeliveryMode !== undefined) {
      updatePayload.emailDeliveryMode = patch.emailDeliveryMode;
    }
    if (patch.recruiterFeedback !== undefined) {
      updatePayload.recruiterFeedback = sanitizeForFirestore(patch.recruiterFeedback);
    }
    if (patch.aiCandidateMessage !== undefined) {
      updatePayload.aiCandidateMessage = clampStr(patch.aiCandidateMessage, 2000);
    }
    await updateDoc(doc(db, 'live_relays', cleanId), updatePayload);
  } catch (err) {
    if (isFirestoreQuotaExhaustedError(err)) {
      markFirestoreQuotaExhausted(err);
    }
    // Doc may have been created on backend-only session
  }
}

export async function deleteLiveRelayFromFirestore(relayId: string): Promise<void> {
  if (!canRunAdminFirestoreRealtime() || isFirestoreWriteQuotaExhausted()) return;
  const cleanId = sanitizeDocId(relayId);
  try {
    await deleteDoc(doc(db, 'live_relays', cleanId));
  } catch (err) {
    if (isFirestoreQuotaExhaustedError(err)) {
      markFirestoreQuotaExhausted(err);
    }
    // Ignore if relay wasn't in Firestore
  }
}

export function subscribeAdminCloudBackup(
  onSnapshotData: (snapshot: AdminCloudBackupSnapshot) => void
): () => void {
  if (!canRunAdminFirestoreRealtime()) return () => {};
  const path = `admin_backups/${ADMIN_BACKUP_DOC_ID}`;
  const ref = doc(db, 'admin_backups', ADMIN_BACKUP_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      onSnapshotData({
        id: String(data.id || ADMIN_BACKUP_DOC_ID),
        ownerEmail: String(data.ownerEmail || ''),
        payloadJson: String(data.payloadJson || ''),
        usersCount: Number(data.usersCount || 0),
        contactsCount: Number(data.contactsCount || 0),
        applicationsCount: Number(data.applicationsCount || 0),
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, path);
    }
  );
}

export function subscribeFirestoreUsersForAdmin(
  onUsers: (users: UserAccountProfile[]) => void
): () => void {
  if (!canRunAdminFirestoreRealtime()) return () => {};
  const path = 'users';
  return onSnapshot(
    query(collection(db, path), limit(500)),
    (snap) => {
      const users: UserAccountProfile[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          uid: String(data.uid || d.id),
          firstName: String(data.firstName || 'Membre'),
          lastName: String(data.lastName || 'EVOLYS'),
          email: String(data.email || ''),
          phone: String(data.phone || ''),
          authMethod: (data.authMethod as UserAccountProfile['authMethod']) || 'password',
          locality: String(data.locality || "Côte d'Ivoire"),
          plan: (data.plan as SubscriptionPlan) || 'trial',
          subscriptionStatus: (data.subscriptionStatus as SubscriptionStatus) || 'trialing',
          trialStartedAt: String(data.trialStartedAt || new Date().toISOString()),
          trialEndsAt: String(data.trialEndsAt || new Date(Date.now() + 3 * 86400000).toISOString()),
          stripeCustomerId: data.stripeCustomerId ? String(data.stripeCustomerId) : undefined,
        };
      });
      onUsers(users);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export function subscribeLiveContactsForAdmin(
  onContacts: (contacts: CompanyContact[]) => void
): () => void {
  if (!canRunAdminFirestoreRealtime()) return () => {};
  const path = 'live_contacts';
  return onSnapshot(
    query(collection(db, path), limit(300)),
    (snap) => {
      const contacts: CompanyContact[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          email: String(data.email || ''),
          phone: data.phone ? String(data.phone) : undefined,
          contactInfo: data.contactInfo ? String(data.contactInfo) : undefined,
          companyName: String(data.companyName || 'Entreprise'),
          lastJobTitle: data.lastJobTitle ? String(data.lastJobTitle) : undefined,
          jobUrl: data.jobUrl ? String(data.jobUrl) : undefined,
          locality: data.locality ? String(data.locality) : undefined,
          portalSource: data.portalSource ? String(data.portalSource) : undefined,
          source: (data.source as CompanyContact['source']) || 'ai_job_search',
          discoveredByName: data.discoveredByName ? String(data.discoveredByName) : undefined,
          discoveredByEmail: data.discoveredByEmail ? String(data.discoveredByEmail) : undefined,
          viewedByUsers: Array.isArray(data.viewedByUsers)
            ? (data.viewedByUsers as ContactUserInteraction[])
            : [],
          appliedByUsers: Array.isArray(data.appliedByUsers)
            ? (data.appliedByUsers as ContactUserInteraction[])
            : [],
          addedAt: String(data.addedAt || new Date().toISOString()),
        };
      });
      onContacts(contacts);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export function subscribeLiveRelaysForAdmin(
  onRelays: (relays: RelayApplicationRecord[]) => void
): () => void {
  if (!canRunAdminFirestoreRealtime()) return () => {};
  const path = 'live_relays';
  return onSnapshot(
    query(collection(db, path), limit(200)),
    (snap) => {
      const relays: RelayApplicationRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          ownerUid: String(data.ownerUid || ''),
          candidateName: String(data.candidateName || ''),
          candidateEmail: String(data.candidateEmail || ''),
          candidatePhone: String(data.candidatePhone || ''),
          company: String(data.company || ''),
          companyEmail: data.companyEmail ? String(data.companyEmail) : undefined,
          jobTitle: String(data.jobTitle || ''),
          jobLocation: data.jobLocation ? String(data.jobLocation) : undefined,
          jobUrl: data.jobUrl ? String(data.jobUrl) : undefined,
          jobDescription: String(data.jobDescription || ''),
          atsScore: Number(data.atsScore || 0),
          matchScore: Number(data.matchScore || 0),
          cvData: data.cvData as RelayApplicationRecord['cvData'],
          coverLetterText: String(data.coverLetterText || ''),
          adminDossier: data.adminDossier as RelayApplicationRecord['adminDossier'],
          status: (data.status as RelayApplicationRecord['status']) || 'queued_10m',
          autoSendEnabled: Boolean(data.autoSendEnabled),
          queuedAt: String(data.queuedAt || ''),
          scheduledSendAt: String(data.scheduledSendAt || ''),
          sentToCompanyAt: data.sentToCompanyAt ? String(data.sentToCompanyAt) : undefined,
          emailDeliveryMode: data.emailDeliveryMode
            ? (String(data.emailDeliveryMode) as RelayApplicationRecord['emailDeliveryMode'])
            : undefined,
          recruiterToken: String(data.recruiterToken || ''),
          recruiterFeedback: data.recruiterFeedback
            ? (data.recruiterFeedback as RelayApplicationRecord['recruiterFeedback'])
            : undefined,
          aiCandidateMessage: data.aiCandidateMessage ? String(data.aiCandidateMessage) : undefined,
          candidateNote: data.candidateNote ? String(data.candidateNote) : undefined,
          createdAt: String(data.queuedAt || new Date().toISOString()),
          updatedAt: String(data.sentToCompanyAt || data.queuedAt || new Date().toISOString()),
        };
      });
      onRelays(relays);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export function subscribeUserRelaysLive(
  uid: string,
  onRelays: (relays: RelayApplicationRecord[]) => void
): () => void {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return () => {};
  const path = 'live_relays';
  const q = query(collection(db, path), where('ownerUid', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const relays: RelayApplicationRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          ownerUid: String(data.ownerUid || uid),
          candidateName: String(data.candidateName || ''),
          candidateEmail: String(data.candidateEmail || ''),
          candidatePhone: String(data.candidatePhone || ''),
          company: String(data.company || ''),
          companyEmail: data.companyEmail ? String(data.companyEmail) : undefined,
          jobTitle: String(data.jobTitle || ''),
          jobLocation: data.jobLocation ? String(data.jobLocation) : undefined,
          jobUrl: data.jobUrl ? String(data.jobUrl) : undefined,
          jobDescription: String(data.jobDescription || ''),
          atsScore: Number(data.atsScore || 0),
          matchScore: Number(data.matchScore || 0),
          cvData: data.cvData as RelayApplicationRecord['cvData'],
          coverLetterText: String(data.coverLetterText || ''),
          adminDossier: data.adminDossier as RelayApplicationRecord['adminDossier'],
          status: (data.status as RelayApplicationRecord['status']) || 'queued_10m',
          autoSendEnabled: Boolean(data.autoSendEnabled),
          queuedAt: String(data.queuedAt || ''),
          scheduledSendAt: String(data.scheduledSendAt || ''),
          sentToCompanyAt: data.sentToCompanyAt ? String(data.sentToCompanyAt) : undefined,
          emailDeliveryMode: data.emailDeliveryMode
            ? (String(data.emailDeliveryMode) as RelayApplicationRecord['emailDeliveryMode'])
            : undefined,
          recruiterToken: String(data.recruiterToken || ''),
          recruiterFeedback: data.recruiterFeedback
            ? (data.recruiterFeedback as RelayApplicationRecord['recruiterFeedback'])
            : undefined,
          aiCandidateMessage: data.aiCandidateMessage ? String(data.aiCandidateMessage) : undefined,
          candidateNote: data.candidateNote ? String(data.candidateNote) : undefined,
          createdAt: String(data.queuedAt || new Date().toISOString()),
          updatedAt: String(data.sentToCompanyAt || data.queuedAt || new Date().toISOString()),
        };
      });
      onRelays(relays);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}
