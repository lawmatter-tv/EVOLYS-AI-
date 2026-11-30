import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { AppLanguage, SubscriptionPlan, UserAccountProfile } from '../types';
import {
  BillingProviderStatus,
  bridgeFirebaseSessionRequest,
  confirmCheckoutSessionRequest,
  createCheckoutSessionRequest,
  getBillingProviderStatusRequest,
  loginAccountRequest,
  registerAccountRequest,
  sanitizeHttpUrl,
} from '../utils/api';
import {
  formatFirebaseAuthError,
  getOrCreateFirestoreUserProfile,
  signInWithGoogleAccount,
} from '../firebase';
import { EvolysEmblem } from './EvolysEmblem';

interface AuthBillingModalProps {
  isOpen: boolean;
  initialTab?: 'account' | 'billing';
  initialPlanChoice?: 'standard' | 'business';
  embedded?: boolean;
  language: AppLanguage;
  currentUser: UserAccountProfile | null;
  defaultLocality: string;
  onClose: () => void;
  onOtpLoginSuccess: (
    user: UserAccountProfile,
    token: string,
    isNewAccount?: boolean
  ) => void | Promise<void>;
  onPlanActivated: (plan: Exclude<SubscriptionPlan, 'trial'>, stripeCustomerId?: string) => Promise<void>;
  onLogout: () => Promise<void>;
}

const AUTH_HINT_STORAGE_KEY = 'evolys_auth_hint_v1';
const ACCOUNT_VAULT_STORAGE_KEY = 'evolys_account_vaults_v1';

function normalizeVaultLookupKey(identifier: string): string {
  const trimmed = identifier.trim();
  if (!trimmed) return '';
  if (trimmed.includes('@')) return trimmed.toLowerCase();
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 8 ? digits.slice(-8) : trimmed.toLowerCase();
}

function saveAccountVaultToken(identifier: string, vaultToken?: string): void {
  if (!vaultToken) return;
  const key = normalizeVaultLookupKey(identifier);
  if (!key) return;
  try {
    const raw = localStorage.getItem(ACCOUNT_VAULT_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[key] = vaultToken;
    localStorage.setItem(ACCOUNT_VAULT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function readAccountVaultToken(identifier: string): string | undefined {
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

function readAuthHint(): { mode: 'register' | 'login'; lastIdentifier: string } {
  try {
    const raw = localStorage.getItem(AUTH_HINT_STORAGE_KEY);
    if (!raw) return { mode: 'register', lastIdentifier: '' };
    const parsed = JSON.parse(raw) as { mode?: string; lastIdentifier?: string };
    return {
      mode: parsed.mode === 'login' ? 'login' : 'register',
      lastIdentifier: typeof parsed.lastIdentifier === 'string' ? parsed.lastIdentifier : '',
    };
  } catch {
    return { mode: 'register', lastIdentifier: '' };
  }
}

function saveAuthHint(mode: 'register' | 'login', lastIdentifier: string): void {
  try {
    localStorage.setItem(
      AUTH_HINT_STORAGE_KEY,
      JSON.stringify({ mode, lastIdentifier: lastIdentifier.trim() })
    );
  } catch {
    // Ignore storage quota errors
  }
}

async function storeBrowserPasswordCredential(
  id: string,
  pwd: string,
  name: string
): Promise<void> {
  try {
    const nav = navigator as Navigator & {
      credentials?: { store?: (cred: unknown) => Promise<unknown> };
    };
    const PasswordCredCtor = (
      window as unknown as {
        PasswordCredential?: new (data: {
          id: string;
          password: string;
          name?: string;
        }) => unknown;
      }
    ).PasswordCredential;
    if (nav.credentials?.store && PasswordCredCtor && id && pwd) {
      await nav.credentials.store(new PasswordCredCtor({ id, password: pwd, name }));
    }
  } catch {
    // Ignore if browser restricts Credential Management API inside iframe
  }
}

export const AuthBillingModal: React.FC<AuthBillingModalProps> = ({
  isOpen,
  initialTab = 'account',
  initialPlanChoice = 'standard',
  embedded = false,
  language,
  currentUser,
  defaultLocality,
  onClose,
  onOtpLoginSuccess,
  onPlanActivated,
  onLogout,
}) => {
  const isEn = language === 'en';
  const [tab, setTab] = useState<'account' | 'billing'>(initialTab);
  const [selectedPlan, setSelectedPlan] = useState<'standard' | 'business'>(initialPlanChoice);
  const [authMode, setAuthMode] = useState<'register' | 'login'>(() => readAuthHint().mode);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [identifier, setIdentifier] = useState(() => readAuthHint().lastIdentifier);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [locality, setLocality] = useState(defaultLocality || "Côte d'Ivoire");

  const [providerStatus, setProviderStatus] = useState<BillingProviderStatus | null>(null);
  const [preparedCheckout, setPreparedCheckout] = useState<{
    plan: 'standard' | 'business';
    url: string;
    sessionId: string;
  } | null>(null);
  const [awaitingPaymentReturn, setAwaitingPaymentReturn] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const directPaystackUrl =
    selectedPlan === 'business'
      ? providerStatus?.plans?.business?.pageUrl || 'https://paystack.shop/pay/b02czkbb73'
      : providerStatus?.plans?.standard?.pageUrl || 'https://paystack.shop/pay/i1ym0xne1t';

  useEffect(() => {
    if (isOpen || embedded) {
      setTab(initialTab);
      setSelectedPlan(
        initialPlanChoice === 'business' || currentUser?.plan === 'business'
          ? 'business'
          : 'standard'
      );
      setError(null);
      if (defaultLocality) setLocality(defaultLocality);
      const hint = readAuthHint();
      if (hint.lastIdentifier && !identifier) {
        setIdentifier(hint.lastIdentifier);
      }
      if (hint.mode === 'login') {
        setAuthMode('login');
      }
    }
  }, [isOpen, embedded, initialTab, initialPlanChoice, currentUser?.plan, defaultLocality]);

  useEffect(() => {
    if ((isOpen || embedded) && tab === 'billing' && !providerStatus) {
      getBillingProviderStatusRequest()
        .then((status) => setProviderStatus(status))
        .catch(() => {});
    }
  }, [isOpen, embedded, tab, providerStatus]);

  useEffect(() => {
    if ((!isOpen && !embedded) || tab !== 'billing') {
      return;
    }
    let cancelled = false;
    setPreparedCheckout((prev) => (prev && prev.plan === selectedPlan ? prev : null));
    createCheckoutSessionRequest({
      plan: selectedPlan,
      email: currentUser?.email || identifier,
      phone: currentUser?.phone,
      firstName: currentUser?.firstName || firstName,
      lastName: currentUser?.lastName || lastName,
      uid: currentUser?.uid,
      successUrl: window.location.href,
      cancelUrl: window.location.href,
    })
      .then((session) => {
        if (cancelled) return;
        const rawUrl = session.checkoutUrl || session.paymentPageUrl || '';
        const safeUrl = sanitizeHttpUrl(rawUrl);
        if (!safeUrl || !safeUrl.startsWith('https://')) return;
        try {
          const parsedHost = new URL(safeUrl).hostname.toLowerCase();
          const isPaystackHost =
            parsedHost === 'paystack.com' ||
            parsedHost.endsWith('.paystack.com') ||
            parsedHost === 'paystack.shop' ||
            parsedHost.endsWith('.paystack.shop');
          if (isPaystackHost) {
            setPreparedCheckout({
              plan: selectedPlan,
              url: safeUrl,
              sessionId: session.sessionId,
            });
          }
        } catch {
          // Keep directPaystackUrl fallback
        }
      })
      .catch(() => {
        // Silently fall back to direct Paystack Shop redirect URL
      });

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    embedded,
    tab,
    selectedPlan,
    currentUser?.uid,
    currentUser?.email,
    currentUser?.phone,
    currentUser?.firstName,
    currentUser?.lastName,
  ]);

  if (!isOpen && !embedded) return null;

  const daysRemaining = currentUser
    ? Math.max(
        0,
        Math.ceil(
          (new Date(currentUser.trialEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
        )
      )
    : 3;

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const cleanId = identifier.trim();
      const res = await registerAccountRequest({
        firstName,
        lastName,
        identifier: cleanId,
        password,
        locality,
      });
      saveAuthHint('login', cleanId);
      saveAccountVaultToken(cleanId, res.accountVaultToken);
      void storeBrowserPasswordCredential(
        cleanId,
        password,
        `${firstName.trim()} ${lastName.trim()}`.trim()
      );
      await onOtpLoginSuccess(res.user, res.token, true);
      setNotice(
        isEn
          ? 'Account created! Your 3-day free trial is now active.'
          : 'Compte créé en 1 clic ! Votre essai gratuit de 3 jours est actif.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création du compte.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const cleanId = identifier.trim();
      const res = await loginAccountRequest({
        identifier: cleanId,
        password,
        accountVaultToken: readAccountVaultToken(cleanId),
      });
      saveAuthHint('login', cleanId);
      saveAccountVaultToken(cleanId, res.accountVaultToken);
      void storeBrowserPasswordCredential(
        cleanId,
        password,
        `${res.user.firstName} ${res.user.lastName}`.trim()
      );
      await onOtpLoginSuccess(res.user, res.token, false);
      setNotice(isEn ? 'Welcome back!' : 'Connexion réussie !');
    } catch (err: unknown) {
      const eObj = err as Error;
      setError(eObj.message || 'Identifiants incorrects.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const { user: fbUser } = await signInWithGoogleAccount();
      const idToken = await fbUser.getIdToken();
      await getOrCreateFirestoreUserProfile(fbUser, 'google', locality).catch(() => null);
      const bridged = await bridgeFirebaseSessionRequest({ idToken, locality });
      if (bridged.user.email) {
        saveAuthHint('login', bridged.user.email);
      }
      await onOtpLoginSuccess(bridged.user, bridged.token, false);
      setNotice(isEn ? 'Signed in with Google!' : 'Connecté avec Google !');
    } catch (err) {
      setError(formatFirebaseAuthError(err, language));
    } finally {
      setLoading(false);
    }
  };

  const resolvedPaystackUrl =
    preparedCheckout && preparedCheckout.plan === selectedPlan
      ? preparedCheckout.url
      : directPaystackUrl;

  const handleVerifyCompletedPayment = async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await confirmCheckoutSessionRequest({
        sessionId:
          preparedCheckout && preparedCheckout.plan === selectedPlan
            ? preparedCheckout.sessionId
            : undefined,
        verifyLatestByEmail: true,
        plan: selectedPlan,
        uid: currentUser?.uid,
      });
      await onPlanActivated(res.plan, res.stripeCustomerId);
      setAwaitingPaymentReturn(false);
      setNotice(
        res.plan === 'business' || res.plan === 'premium'
          ? isEn
            ? 'EVOLYS Business Plan ($2.99/mo · 1,800 FCFA) activated! Returning to your workspace.'
            : 'Compte Business EVOLYS (1 800 FCFA/mois) activé sur votre tableau de bord !'
          : isEn
            ? 'EVOLYS Essential Plan ($0.99/mo · 600 FCFA) activated!'
            : 'Forfait Essentiel EVOLYS (600 FCFA/mois) activé avec succès !'
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'No confirmed Paystack transaction found yet. Complete payment on Paystack first.'
            : 'Aucun paiement Paystack validé détecté pour l’instant. Finalisez le paiement sur la page Paystack.'
      );
    } finally {
      setLoading(false);
    }
  };

  const personalFeatures = isEn
    ? [
        'Strictly for your own personal CV (anti-commercial AI shield active)',
        'Unlimited cloud CV history, ATS audits & 6-axis role radar',
        'Classic, Modern & Minimalist PDF exports + LinkedIn autofill',
        'Local job feed, Easy Apply 3-piece relay & STAR Interview Coach',
      ]
    : [
        'Strictement réservé à votre CV personnel (protection anti-abus IA)',
        'Double score ATS, radar poste visé & sauvegarde cloud illimitée',
        'Modèles Classique / Moderne / Minimaliste & export PDF ATS',
        'Offres locales prioritaires, Candidature simple & coach entretien STAR',
      ];

  const businessFeatures = isEn
    ? [
        'Create, audit, recreate & export CVs for unlimited third-party clients',
        'Dedicated Business Agency Workspace with client dossiers & notes',
        'Full PDF ATS & tailored cover letter packs per client',
        'Authorized for freelance CV writers, cybercafés & recruitment agencies',
      ]
    : [
        'Créez, auditez, recréez et exportez les CV de multiples clients sans limite',
        'Espace Business & Agence dédié avec dossiers clients & suivi ATS',
        'Packs complets PDF ATS & lettres adaptées pour chaque client',
        'Autorisé pour prestataires CV, secrétariats, cybercafés & cabinets RH',
      ];

  const cardInner = (
    <div
      className={
        embedded
          ? 'w-full max-w-xl mx-auto bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl shadow-xl overflow-hidden'
          : 'w-full sm:max-w-2xl bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-t-3xl sm:rounded-3xl shadow-xl overflow-hidden sm:my-auto'
      }
    >
      {/* Header */}
      <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b-2 border-[var(--border-hairline)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 p-1 bg-[var(--bg-elevated)] border-2 border-[var(--border-strong)] rounded-xl">
          <button
            type="button"
            onClick={() => {
              setTab('account');
              setError(null);
            }}
            className={`min-h-[36px] px-3 sm:px-3.5 py-1.5 text-xs font-bold rounded-lg cursor-pointer whitespace-nowrap transition-all ${
              tab === 'account'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-b-2 border-[var(--border-strong)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {isEn ? 'My Account' : 'Mon Compte'}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('billing');
              setError(null);
            }}
            className={`min-h-[36px] px-3 sm:px-3.5 py-1.5 text-xs font-bold rounded-lg cursor-pointer whitespace-nowrap transition-all ${
              tab === 'billing'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-b-2 border-[var(--border-strong)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {isEn ? 'Plans · $0.99 / $2.99' : 'Forfaits · 0,99 $ / 2,99 $'}
          </button>
        </div>

        {!embedded && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="min-w-[36px] min-h-[36px] rounded-xl border-2 border-[var(--border-strong)] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div
        className={
          embedded
            ? 'p-5 sm:p-6 space-y-5'
            : 'p-4 sm:p-6 space-y-5 max-h-[82vh] sm:max-h-[84vh] overflow-y-auto'
        }
      >
        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl text-xs border space-y-2"
            style={{
              backgroundColor: 'var(--status-err-bg)',
              color: 'var(--status-err)',
              borderColor: 'var(--status-err)',
            }}
          >
            <p>{error}</p>
          </div>
        )}

        {notice && (
          <div
            className="p-3.5 rounded-xl text-xs font-medium flex items-center gap-2"
            style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {tab === 'account' && (
          <>
            {currentUser ? (
              <div className="space-y-4">
                <div className="p-4 sm:p-5 bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] border-2 border-[var(--accent)]/30 flex items-center justify-center shrink-0">
                      <UserCheck className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-base font-bold text-[var(--text-primary)] truncate">
                        {currentUser.firstName} {currentUser.lastName}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] truncate">
                        {currentUser.email || currentUser.phone} ·{' '}
                        {isEn ? 'Persistent EVOLYS Session' : 'Session EVOLYS persistante'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="min-h-[40px] px-4 py-1.5 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer shrink-0"
                  >
                    {isEn ? 'Sign out' : 'Se déconnecter'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-2xl">
                    <p className="text-xs text-[var(--text-secondary)]">
                      {isEn ? 'Active Plan' : 'Formule active'}
                    </p>
                    <p className="text-sm font-bold text-[var(--accent-text)] mt-1">
                      {currentUser.plan === 'business' || currentUser.plan === 'premium'
                        ? isEn
                          ? 'EVOLYS Business ($2.99/mo)'
                          : 'Compte Business (2,99 $/mois)'
                        : currentUser.plan === 'standard'
                          ? isEn
                            ? 'EVOLYS Personal ($0.99/mo)'
                            : 'Forfait Personnel (0,99 $/mois)'
                          : isEn
                            ? `3-Day Free Trial (${daysRemaining}d left)`
                            : `Essai gratuit 3 jours (${daysRemaining}j restants)`}
                    </p>
                  </div>
                  <div className="p-4 bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-2xl">
                    <p className="text-xs text-[var(--text-secondary)]">
                      {isEn ? 'Cloud Sync' : 'Sauvegarde Cloud'}
                    </p>
                    <p className="text-sm font-bold text-[var(--text-primary)] mt-1">
                      {isEn ? 'CVs & Applications Saved' : 'CV & Candidatures synchronisés'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setTab('billing')}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" />
                  {isEn
                    ? 'Manage subscription ($0.99 Personal / $2.99 Business)'
                    : 'Gérer mon forfait (0,99 $ Personnel / 2,99 $ Business)'}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <EvolysEmblem size={38} mood="guide" className="shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-lg font-bold text-[var(--text-primary)]">
                      {isEn
                        ? 'Create your EVOLYS account to get started'
                        : 'Créez votre compte EVOLYS pour commencer'}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] mt-1">
                      {isEn
                        ? 'Free 3-day full trial included, then $0.99/mo Personal or $2.99/mo Business (multi-client CVs).'
                        : 'Essai gratuit de 3 jours inclus, puis 0,99 $/mois (CV personnel) ou 2,99 $/mois (Business multi-clients).'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleGoogleSignIn}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-bold text-[var(--text-primary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer disabled:opacity-60"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>
                    {isEn
                      ? 'Continue with Google (Permanent Cloud Account)'
                      : 'Continuer avec Google (Compte Cloud permanent)'}
                  </span>
                </button>

                <div className="relative flex items-center py-0.5">
                  <div className="flex-grow border-t border-[var(--border-hairline)]" />
                  <span className="shrink mx-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    {isEn ? 'or with email / phone' : 'ou par e-mail / téléphone'}
                  </span>
                  <div className="flex-grow border-t border-[var(--border-hairline)]" />
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-elevated)] border-2 border-[var(--border-strong)] rounded-xl w-fit max-w-full">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setError(null);
                    }}
                    className={`min-h-[34px] px-3.5 py-1 text-xs font-bold rounded-lg cursor-pointer transition-all ${
                      authMode === 'register'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-b-2 border-[var(--border-strong)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {isEn ? 'Create Account' : 'Créer un compte'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setError(null);
                    }}
                    className={`min-h-[34px] px-3.5 py-1 text-xs font-bold rounded-lg cursor-pointer transition-all ${
                      authMode === 'login'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-b-2 border-[var(--border-strong)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {isEn ? 'Sign In' : 'Se connecter'}
                  </button>
                </div>

                {authMode === 'register' && (
                  <form onSubmit={handleRegisterSubmit} autoComplete="on" className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        name="given-name"
                        autoComplete="given-name"
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder={isEn ? 'First name *' : 'Prénom *'}
                        className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl"
                      />
                      <input
                        type="text"
                        name="family-name"
                        autoComplete="family-name"
                        required
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder={isEn ? 'Last name *' : 'Nom *'}
                        className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        name="username"
                        autoComplete="username"
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder={
                          isEn ? 'Email or phone number *' : 'Numéro (+223/+225...) ou E-mail *'
                        }
                        className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl"
                      />
                      <input
                        type="text"
                        name="country"
                        autoComplete="country-name"
                        value={locality}
                        onChange={(e) => setLocality(e.target.value)}
                        placeholder={isEn ? 'Country (e.g. Mali, Côte d’Ivoire)' : 'Pays (ex : Mali, Côte d’Ivoire)'}
                        className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl"
                      />
                    </div>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        name="new-password"
                        autoComplete="new-password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={isEn ? 'Password (min. 6 chars) *' : 'Mot de passe (6 caractères min.) *'}
                        className="w-full min-h-[44px] pl-3.5 pr-11 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer disabled:opacity-60"
                    >
                      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                      {isEn
                        ? 'Create account & start 3-day free trial'
                        : 'Créer mon compte & démarrer mes 3j gratuits'}
                    </button>
                  </form>
                )}

                {authMode === 'login' && (
                  <form onSubmit={handleLoginSubmit} autoComplete="on" className="space-y-3">
                    <input
                      type="text"
                      name="username"
                      autoComplete="username"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={isEn ? 'Email or phone number' : 'Numéro ou E-mail'}
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl"
                    />
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        name="password"
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={isEn ? 'Password' : 'Mot de passe'}
                        className="w-full min-h-[44px] pl-3.5 pr-11 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer disabled:opacity-60"
                    >
                      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                      {isEn ? 'Sign In' : 'Se connecter'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'billing' && (
          <div className="space-y-4">
            <div className="p-3.5 bg-[var(--accent-soft)] border-2 border-[var(--accent)]/35 rounded-2xl flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold text-[var(--accent-text)] uppercase tracking-wider">
                  {isEn ? 'Choose Your EVOLYS Plan' : 'Choisissez votre formule EVOLYS'}
                </p>
                <p className="text-xs text-[var(--text-primary)] mt-0.5">
                  {currentUser
                    ? currentUser.plan === 'business' || currentUser.plan === 'premium'
                      ? isEn
                        ? 'Current status: Business Agency Plan ($2.99/mo)'
                        : 'Statut actuel : Compte Business actif (2,99 $/mois)'
                      : currentUser.plan === 'standard'
                        ? isEn
                          ? 'Current status: Personal Plan ($0.99/mo)'
                          : 'Statut actuel : Forfait Personnel actif (0,99 $/mois)'
                        : isEn
                          ? `Current status: Free Trial (${daysRemaining}d left)`
                          : `Statut actuel : Essai gratuit (${daysRemaining} jours restants)`
                    : isEn
                      ? '3-day trial included, then $0.99/mo Personal or $2.99/mo Business.'
                      : 'Essai 3 jours inclus, puis 0,99 $/mois Personnel ou 2,99 $/mois Business.'}
                </p>
              </div>
              <ShieldCheck className="w-5 h-5 text-[var(--accent-text)] shrink-0" />
            </div>

            {/* Two-Tier Plan Selector: $0.99 Personal vs $2.99 Business */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedPlan('standard');
                  setAwaitingPaymentReturn(false);
                }}
                className={`p-4 rounded-2xl border-2 border-b-4 text-left space-y-3 transition-all cursor-pointer active:border-b-2 active:translate-y-[1px] ${
                  selectedPlan === 'standard'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                    : 'border-[var(--border-strong)] bg-[var(--bg-grouped)] hover:border-[var(--accent)]/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-sm font-bold text-[var(--text-primary)]">
                      {isEn ? 'Personal' : 'Personnel'}
                    </span>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {isEn ? 'Your own CV only' : 'Usage personnel unique'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono-tabular text-lg font-extrabold text-[var(--accent-text)]">
                      $0.99
                    </span>
                    <p className="font-mono-tabular text-[10px] text-[var(--text-secondary)]">
                      ≈ {providerStatus?.plans?.standard?.xof || 600} FCFA/m
                    </p>
                  </div>
                </div>
                <ul className="space-y-1.5 text-[11px] text-[var(--text-primary)]">
                  {personalFeatures.map((feat) => (
                    <li key={feat} className="flex items-start gap-1.5">
                      <Check className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedPlan('business');
                  setAwaitingPaymentReturn(false);
                }}
                className={`p-4 rounded-2xl border-2 border-b-4 text-left space-y-3 transition-all cursor-pointer active:border-b-2 active:translate-y-[1px] ${
                  selectedPlan === 'business'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                    : 'border-[var(--border-strong)] bg-[var(--bg-grouped)] hover:border-[var(--accent)]/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-[var(--text-primary)]">
                        {isEn ? 'Business Agency' : 'Business & Agence'}
                      </span>
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--accent)] text-white">
                        Pro
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {isEn ? 'Create & edit client CVs' : 'Service CV multi-clients'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono-tabular text-lg font-extrabold text-[var(--accent-text)]">
                      $2.99
                    </span>
                    <p className="font-mono-tabular text-[10px] text-[var(--text-secondary)]">
                      ≈ {providerStatus?.plans?.business?.xof || 1800} FCFA/m
                    </p>
                  </div>
                </div>
                <ul className="space-y-1.5 text-[11px] text-[var(--text-primary)]">
                  {businessFeatures.map((feat) => (
                    <li key={feat} className="flex items-start gap-1.5">
                      <Check className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] text-[11px] text-[var(--text-secondary)]">
              {isEn
                ? 'Anti-abuse notice: Personal accounts ($0.99/mo) are monitored by AI. Modifying or creating CVs for other people without a Business account ($2.99/mo) triggers an automatic block and may lead to permanent account removal.'
                : 'Sécurité anti-abus IA : le forfait à 0,99 $/mois est réservé à votre seul CV. Modifier ou créer des CV pour d’autres personnes sans compte Business (2,99 $/mois) entraîne un blocage immédiat et la suppression définitive du compte.'}
            </div>

            {/* Direct Paystack Redirect Checkout */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {isEn
                    ? 'Paystack Secure Checkout (Card or Mobile Money)'
                    : 'Paiement sécurisé Paystack (Carte bancaire ou Mobile Money)'}
                </p>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-secondary)] shrink-0">
                  {providerStatus?.configured
                    ? providerStatus.environment === 'live'
                      ? 'Paystack Live'
                      : 'Paystack Test'
                    : 'Paystack'}
                </span>
              </div>

              <div className="space-y-2">
                <a
                  href={resolvedPaystackUrl}
                  target={isInIframe ? '_blank' : '_self'}
                  rel={isInIframe ? 'noopener noreferrer' : undefined}
                  onClick={() => {
                    setError(null);
                    setAwaitingPaymentReturn(true);
                    setNotice(
                      isInIframe
                        ? isEn
                          ? 'Paystack checkout opened in a secure tab. After paying, click verify below or return via Paystack redirect.'
                          : 'Page Paystack ouverte dans un onglet sécurisé. Une fois le paiement validé, revenez automatiquement ou cliquez sur « Vérifier mon paiement ».'
                        : isEn
                          ? 'Redirecting to Paystack Live Checkout...'
                          : 'Redirection vers la page de paiement sécurisée Paystack...'
                    );
                  }}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
                >
                  <ExternalLink className="w-4 h-4" />
                  {selectedPlan === 'business'
                    ? isEn
                      ? 'Continue to Paystack — Business $2.99 (1,800 FCFA/mo)'
                      : 'Continuer vers Paystack — Business 2,99 $ (1 800 FCFA/mois)'
                    : isEn
                      ? 'Continue to Paystack — Essential $0.99 (600 FCFA/mo)'
                      : 'Continuer vers Paystack — Essentiel 0,99 $ (600 FCFA/mois)'}
                </a>

                {awaitingPaymentReturn && currentUser && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleVerifyCompletedPayment}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-[var(--accent-text)] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft)]/80 border-2 border-[var(--accent)]/40 rounded-xl transition-all cursor-pointer disabled:opacity-60"
                  >
                    {loading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    {isEn
                      ? 'I have completed payment · Verify & Activate'
                      : 'J’ai effectué le paiement · Vérifier et activer'}
                  </button>
                )}

                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)] px-1">
                  <span>
                    {isEn
                      ? 'Automatic return to your dashboard after payment.'
                      : 'Retour automatique vers votre tableau de bord après paiement.'}
                  </span>
                  <a
                    href={directPaystackUrl}
                    target={isInIframe ? '_blank' : '_self'}
                    rel={isInIframe ? 'noopener noreferrer' : undefined}
                    onClick={() => setAwaitingPaymentReturn(true)}
                    className="font-semibold text-[var(--accent-text)] hover:underline whitespace-nowrap"
                  >
                    {isEn ? 'Direct Paystack link' : 'Lien Paystack direct'}
                  </a>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (embedded) {
    return cardInner;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      {cardInner}
    </div>
  );
};
