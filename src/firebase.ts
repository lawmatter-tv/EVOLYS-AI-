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
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  initializeFirestore,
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
  CvAnalysisResult,
  RecreatedCvResult,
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

export const db = initializeFirestore(
  app,
  {
    experimentalForceLongPolling: true,
  },
  resolvedDbId
);
export const auth = getAuth(app);

export const FIREBASE_CONSOLE_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;
export const FIREBASE_AUTH_SETTINGS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;

// Validate connection to Firestore on startup without false offline errors
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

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

export async function ensureFirestoreUserProfile(
  fbUser: User,
  seed?: Partial<UserAccountProfile>,
  defaultLocality = "Côte d'Ivoire"
): Promise<UserAccountProfile> {
  const path = `users/${fbUser.uid}`;
  const ref = doc(db, 'users', fbUser.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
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
    }

    const displayName = (fbUser.displayName || '').trim();
    const parts = displayName.split(/\s+/).filter(Boolean);
    const firstName = clampStr(seed?.firstName || parts[0] || 'Membre', 100);
    const lastName = clampStr(seed?.lastName || parts.slice(1).join(' ') || 'EVOLYS', 100);
    const now = new Date();
    const trialEnds = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    const rawEmail = seed?.email || fbUser.email || `${fbUser.uid}@evolys.local`;
    const isSyntheticPhoneEmail = rawEmail.endsWith('@phone.evolys.app');

    // Create rule requires initial plan='trial' & subscriptionStatus='trialing'
    const profilePayload = {
      uid: fbUser.uid,
      firstName,
      lastName,
      email: clampStr(isSyntheticPhoneEmail ? '' : rawEmail, 200) || `${fbUser.uid}@evolys.local`,
      phone: clampStr(seed?.phone || fbUser.phoneNumber || '', 40),
      authMethod: (seed?.authMethod || 'password') as 'password' | 'google' | 'apple' | 'email_otp',
      locality: clampStr(seed?.locality || defaultLocality, 120),
      plan: 'trial' as const,
      subscriptionStatus: 'trialing' as const,
      trialStartedAt: seed?.trialStartedAt || now.toISOString(),
      trialEndsAt: seed?.trialEndsAt || trialEnds.toISOString(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, profilePayload);

    // If caller already had an active paid plan on backend, sync plan via allowed transition update
    if (seed?.plan && seed.plan !== 'trial' && seed.subscriptionStatus) {
      await updateDoc(ref, {
        plan: seed.plan,
        subscriptionStatus: seed.subscriptionStatus,
        ...(seed.stripeCustomerId
          ? { stripeCustomerId: clampStr(seed.stripeCustomerId, 120) }
          : {}),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      uid: fbUser.uid,
      firstName,
      lastName,
      email: profilePayload.email,
      phone: profilePayload.phone,
      authMethod: profilePayload.authMethod,
      locality: profilePayload.locality,
      plan: seed?.plan || 'trial',
      subscriptionStatus: seed?.subscriptionStatus || 'trialing',
      trialStartedAt: profilePayload.trialStartedAt,
      trialEndsAt: profilePayload.trialEndsAt,
      stripeCustomerId: seed?.stripeCustomerId,
    };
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
  const path = `users/${uid}`;
  try {
    const updateData: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (details.firstName !== undefined) updateData.firstName = clampStr(details.firstName, 100);
    if (details.lastName !== undefined) updateData.lastName = clampStr(details.lastName, 100);
    if (details.phone !== undefined) updateData.phone = clampStr(details.phone, 40);
    if (details.locality !== undefined) updateData.locality = clampStr(details.locality, 120);
    await updateDoc(doc(db, 'users', uid), updateData);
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
  const path = `users/${uid}`;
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
  const cvId = sanitizeDocId(item.id);
  const path = `users/${uid}/cvs/${cvId}`;
  try {
    const ref = doc(db, 'users', uid, 'cvs', cvId);
    const existingSnap = await getDoc(ref);
    const sanitizedAnalysis = sanitizeForFirestore<CvAnalysisResult>(item.analysis);
    const sanitizedRecreated = item.recreated
      ? sanitizeForFirestore<RecreatedCvResult>(item.recreated)
      : undefined;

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
      orderBy('analyzedAt', 'desc')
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
  const appId = sanitizeDocId(appItem.id);
  const path = `users/${uid}/applications/${appId}`;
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
  const cleanId = sanitizeDocId(appId);
  const path = `users/${uid}/applications/${cleanId}`;
  try {
    const updatePayload: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (notes !== undefined) {
      updatePayload.notes = clampStr(notes, 1000);
    }
    await updateDoc(doc(db, 'users', uid, 'applications', cleanId), updatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteApplicationFromFirestore(uid: string, appId: string): Promise<void> {
  const cleanId = sanitizeDocId(appId);
  const path = `users/${uid}/applications/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'applications', cleanId));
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
      orderBy('appliedDate', 'desc')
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
  const stateId = 'state';
  const path = `users/${uid}/academy/${stateId}`;
  try {
    const ref = doc(db, 'users', uid, 'academy', stateId);
    const snap = await getDoc(ref);
    const boundedCourses = sanitizeForFirestore((academyState.courses || []).slice(0, 15));
    const xpTotal = Math.max(0, Math.min(1000000, Math.round(academyState.xpTotal || 0)));
    const streakDays = Math.max(0, Math.min(36500, Math.round(academyState.streakDays || 0)));
    const lastCompletedDate = academyState.lastCompletedDate
      ? clampStr(academyState.lastCompletedDate, 40)
      : undefined;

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

export async function syncAdminCloudBackupToFirestore(params: {
  payloadJson: string;
  usersCount: number;
  contactsCount: number;
  applicationsCount: number;
}): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) return false;
  if (!params.payloadJson || params.payloadJson.length > 895000) return false;

  try {
    const ref = doc(db, 'admin_backups', ADMIN_BACKUP_DOC_ID);
    const existingSnap = await getDoc(ref).catch(() => null);
    const ownerEmail = clampStr(currentUser.email, 200);

    if (existingSnap && existingSnap.exists()) {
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
    return true;
  } catch {
    return false;
  }
}

export async function loadAdminCloudBackupFromFirestore(): Promise<AdminCloudBackupSnapshot | null> {
  if (!auth.currentUser) return null;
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
  if (!auth.currentUser) return [];
  try {
    const snap = await getDocs(collection(db, 'users'));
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
