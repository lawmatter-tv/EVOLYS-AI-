import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { AppLanguage, SubscriptionPlan, UserAccountProfile } from '../types';
import {
  AuthProvidersStatus,
  BillingProviderStatus,
  bridgeSupabaseSessionRequest,
  confirmCheckoutSessionRequest,
  createCheckoutSessionRequest,
  getAuthProvidersStatusRequest,
  getBillingProviderStatusRequest,
  loginAccountRequest,
  registerAccountRequest,
  sanitizeHttpUrl,
  sendResendEmailOtpRequest,
  verifyResendEmailOtpRequest,
} from '../utils/api';
import {
  isSupabaseConfigured,
  sendSupabaseEmailOtp,
  verifySupabaseEmailOtp,
} from '../lib/supabaseAuth';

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
  const [authMode, setAuthMode] = useState<'register' | 'login' | 'email_otp'>('register');

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [locality, setLocality] = useState(defaultLocality || "Côte d'Ivoire");

  const [otpEmail, setOtpEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpToken, setOtpToken] = useState<string | null>(null);
  const [otpSent, setOtpSent] = useState(false);
  const [providersStatus, setProvidersStatus] = useState<AuthProvidersStatus | null>(null);

  const [providerStatus, setProviderStatus] = useState<BillingProviderStatus | null>(null);
  const [sandboxSession, setSandboxSession] = useState<{
    sessionId: string;
    plan: 'standard' | 'business' | 'premium';
    amountUsd: string;
    amountXof: number;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
      getBillingProviderStatusRequest()
        .then((status) => setProviderStatus(status))
        .catch(() => {});
      getAuthProvidersStatusRequest()
        .then((st) => setProvidersStatus(st))
        .catch(() => {});
    }
  }, [isOpen, embedded, initialTab, initialPlanChoice, currentUser?.plan, defaultLocality]);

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
      const res = await registerAccountRequest({
        firstName,
        lastName,
        identifier,
        password,
        locality,
      });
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
      const res = await loginAccountRequest({ identifier, password });
      await onOtpLoginSuccess(res.user, res.token, false);
      setNotice(isEn ? 'Welcome back!' : 'Connexion réussie !');
    } catch (err: unknown) {
      const eObj = err as Error;
      setError(eObj.message || 'Identifiants incorrects.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      if (isSupabaseConfigured()) {
        await sendSupabaseEmailOtp(otpEmail);
        setOtpToken('supabase');
        setOtpSent(true);
        setNotice(
          isEn
            ? `A 6-digit OTP code was sent to ${otpEmail} via Supabase.`
            : `Un code OTP à 6 chiffres vient d’être envoyé à ${otpEmail}.`
        );
      } else {
        const res = await sendResendEmailOtpRequest({ email: otpEmail, firstName });
        setOtpToken(res.otpToken);
        setOtpSent(true);
        setNotice(
          isEn
            ? `Verification code sent to ${res.maskedEmail}.`
            : `Code de vérification envoyé à ${res.maskedEmail}.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’envoyer le code OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (otpToken === 'supabase' && isSupabaseConfigured()) {
        const session = await verifySupabaseEmailOtp(otpEmail, otpCode);
        if (!session?.access_token) {
          throw new Error('Code OTP invalide ou expiré.');
        }
        const bridged = await bridgeSupabaseSessionRequest({
          accessToken: session.access_token,
          locality,
        });
        await onOtpLoginSuccess(bridged.user, bridged.token, true);
      } else if (otpToken) {
        const res = await verifyResendEmailOtpRequest({
          otpToken,
          otpCode,
          firstName,
          lastName,
          locality,
        });
        await onOtpLoginSuccess(res.user, res.token, true);
      }
      setOtpSent(false);
      setOtpCode('');
      setNotice(
        isEn
          ? 'Email verified! Your 3-day free trial is active.'
          : 'E-mail vérifié ! Votre essai gratuit de 3 jours est actif.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Code OTP invalide.');
    } finally {
      setLoading(false);
    }
  };

  const handleStartCheckout = async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const session = await createCheckoutSessionRequest({
        plan: selectedPlan,
        email: currentUser?.email || identifier,
        phone: currentUser?.phone,
        firstName: currentUser?.firstName || firstName,
        lastName: currentUser?.lastName || lastName,
        uid: currentUser?.uid,
        successUrl: window.location.href,
        cancelUrl: window.location.href,
      });

      if (
        (session.mode === 'fedapay_live' || session.mode === 'fedapay_sandbox') &&
        session.checkoutUrl
      ) {
        const safeUrl = sanitizeHttpUrl(session.checkoutUrl);
        if (!safeUrl || !safeUrl.startsWith('https://')) {
          throw new Error('Lien de redirection FedaPay invalide.');
        }
        window.location.assign(safeUrl);
        return;
      }

      setSandboxSession({
        sessionId: session.sessionId,
        plan: session.plan,
        amountUsd: session.amountUsd,
        amountXof: session.amountXof,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’initialisation FedaPay.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmSandboxPayment = async () => {
    if (!sandboxSession) return;
    setLoading(true);
    setError(null);
    try {
      const res = await confirmCheckoutSessionRequest({
        sessionId: sandboxSession.sessionId,
        uid: currentUser?.uid,
      });
      await onPlanActivated(res.plan, res.stripeCustomerId);
      setSandboxSession(null);
      setNotice(
        res.plan === 'business' || res.plan === 'premium'
          ? isEn
            ? 'EVOLYS Business Plan ($2.99/mo) activated! Multi-client workspace unlocked.'
            : 'Compte Business EVOLYS (2,99 $/mois) activé ! Espace multi-clients débloqué.'
          : isEn
            ? 'EVOLYS Personal Pass ($0.99/mo) activated successfully!'
            : 'Forfait Personnel EVOLYS (0,99 $/mois) activé avec succès !'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de confirmation.');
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
          ? 'w-full max-w-xl mx-auto bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-3xl shadow-xl overflow-hidden'
          : 'w-full sm:max-w-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden sm:my-auto'
      }
    >
      {/* Header */}
      <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 p-1 bg-[var(--bg-elevated)] rounded-xl">
          <button
            type="button"
            onClick={() => {
              setTab('account');
              setError(null);
            }}
            className={`min-h-[36px] px-3 sm:px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
              tab === 'account'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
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
            className={`min-h-[36px] px-3 sm:px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
              tab === 'billing'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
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
            className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] cursor-pointer shrink-0"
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
                <div className="p-4 sm:p-5 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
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
                    className="min-h-[40px] px-4 py-1.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl hover:bg-[var(--bg-elevated)] cursor-pointer shrink-0"
                  >
                    {isEn ? 'Sign out' : 'Se déconnecter'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl">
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
                  <div className="p-4 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl">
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
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" />
                  {isEn
                    ? 'Manage subscription ($0.99 Personal / $2.99 Business)'
                    : 'Gérer mon forfait (0,99 $ Personnel / 2,99 $ Business)'}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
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

                <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-elevated)] rounded-xl w-fit max-w-full">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setError(null);
                    }}
                    className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg cursor-pointer ${
                      authMode === 'register'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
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
                    className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg cursor-pointer ${
                      authMode === 'login'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {isEn ? 'Sign In' : 'Se connecter'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('email_otp');
                      setError(null);
                    }}
                    className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg cursor-pointer ${
                      authMode === 'email_otp'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {isEn ? 'Email OTP' : 'Code OTP E-mail'}
                  </button>
                </div>

                {authMode === 'register' && (
                  <form onSubmit={handleRegisterSubmit} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder={isEn ? 'First name *' : 'Prénom *'}
                        className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                      <input
                        type="text"
                        required
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder={isEn ? 'Last name *' : 'Nom *'}
                        className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder={
                          isEn ? 'Email or phone number *' : 'Numéro (+223/+225...) ou E-mail *'
                        }
                        className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                      <input
                        type="text"
                        value={locality}
                        onChange={(e) => setLocality(e.target.value)}
                        placeholder={isEn ? 'Country (e.g. Mali, Côte d’Ivoire)' : 'Pays (ex : Mali, Côte d’Ivoire)'}
                        className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                    </div>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={isEn ? 'Password (min. 6 chars) *' : 'Mot de passe (6 caractères min.) *'}
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer disabled:opacity-60"
                    >
                      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                      {isEn
                        ? 'Create account & start 3-day free trial'
                        : 'Créer mon compte & démarrer mes 3j gratuits'}
                    </button>
                  </form>
                )}

                {authMode === 'login' && (
                  <form onSubmit={handleLoginSubmit} className="space-y-3">
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={isEn ? 'Email or phone number' : 'Numéro ou E-mail'}
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                    />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={isEn ? 'Password' : 'Mot de passe'}
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer disabled:opacity-60"
                    >
                      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                      {isEn ? 'Sign In' : 'Se connecter'}
                    </button>
                  </form>
                )}

                {authMode === 'email_otp' && (
                  <div className="space-y-3">
                    {!isSupabaseConfigured() && !providersStatus?.emailOtpConfigured && (
                      <p className="text-[11px] text-[var(--text-secondary)] p-3 rounded-xl bg-[var(--bg-grouped)] border border-[var(--border-hairline)]">
                        {isEn
                          ? 'Email OTP uses Supabase Auth or Resend. Or use instant 1-click "Create Account" right now with zero wait.'
                          : 'Le code OTP e-mail utilise Supabase Auth ou Resend. Sinon, « Créer un compte » en 1 clic fonctionne immédiatement sans attente.'}
                      </p>
                    )}
                    {!otpSent ? (
                      <form onSubmit={handleSendEmailOtp} className="space-y-3">
                        <input
                          type="email"
                          required
                          value={otpEmail}
                          onChange={(e) => setOtpEmail(e.target.value)}
                          placeholder={isEn ? 'Your email address *' : 'Votre adresse e-mail *'}
                          className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                        />
                        <button
                          type="submit"
                          disabled={loading || !otpEmail.trim()}
                          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer disabled:opacity-60"
                        >
                          {loading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <KeyRound className="w-4 h-4" />
                          )}
                          {isEn ? 'Send 6-digit OTP code' : 'Envoyer le code OTP par e-mail'}
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleVerifyEmailOtp} className="space-y-3">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          required
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="000000"
                          className="w-full min-h-[46px] px-4 py-2 text-center text-lg tracking-[0.35em] font-mono-tabular font-bold bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setOtpSent(false)}
                            className="min-h-[40px] px-3 text-xs text-[var(--text-secondary)] cursor-pointer"
                          >
                            {isEn ? 'Change email' : 'Changer e-mail'}
                          </button>
                          <button
                            type="submit"
                            disabled={loading || otpCode.length !== 6}
                            className="flex-1 min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer disabled:opacity-60"
                          >
                            {isEn ? 'Verify & Sign In' : 'Valider le code OTP'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'billing' && (
          <div className="space-y-4">
            <div className="p-3.5 bg-[var(--accent-soft)] rounded-2xl flex items-center justify-between gap-3">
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
                  setSandboxSession(null);
                }}
                className={`p-4 rounded-2xl border text-left space-y-3 transition-all cursor-pointer ${
                  selectedPlan === 'standard'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/45 ring-1 ring-[var(--accent)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--border-strong)]'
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
                  setSandboxSession(null);
                }}
                className={`p-4 rounded-2xl border text-left space-y-3 transition-all cursor-pointer ${
                  selectedPlan === 'business'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/45 ring-1 ring-[var(--accent)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--border-strong)]'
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

            <div className="p-3 rounded-xl bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)]">
              {isEn
                ? 'Anti-abuse notice: Personal accounts ($0.99/mo) are monitored by AI. Modifying or creating CVs for other people without a Business account ($2.99/mo) triggers an automatic block and may lead to permanent account removal.'
                : 'Sécurité anti-abus IA : le forfait à 0,99 $/mois est réservé à votre seul CV. Modifier ou créer des CV pour d’autres personnes sans compte Business (2,99 $/mois) entraîne un blocage immédiat et la suppression définitive du compte.'}
            </div>

            {/* Direct FedaPay Redirect Checkout */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {isEn
                    ? 'FedaPay Redirect Checkout (pick your method on FedaPay)'
                    : 'Lien direct FedaPay (choisissez votre moyen de paiement sur FedaPay)'}
                </p>
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[var(--bg-elevated)] text-[var(--text-secondary)] shrink-0">
                  {providerStatus?.configured
                    ? providerStatus.environment === 'live'
                      ? 'FedaPay Live'
                      : 'FedaPay Sandbox'
                    : 'FedaPay'}
                </span>
              </div>

              {!sandboxSession ? (
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleStartCheckout}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer disabled:opacity-60"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ExternalLink className="w-4 h-4" />
                  )}
                  {selectedPlan === 'business'
                    ? isEn
                      ? 'Continue to FedaPay — Business $2.99 (1,800 FCFA/mo)'
                      : 'Continuer vers FedaPay — Business 2,99 $ (1 800 FCFA/mois)'
                    : isEn
                      ? 'Continue to FedaPay — Personal $0.99 (600 FCFA/mo)'
                      : 'Continuer vers FedaPay — Personnel 0,99 $ (600 FCFA/mois)'}
                </button>
              ) : (
                <div className="p-4 bg-[var(--bg-grouped)] border border-[var(--accent)] rounded-2xl space-y-3">
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    {isEn
                      ? `Confirm FedaPay checkout: ${sandboxSession.plan === 'business' ? 'Business' : 'Personal'} ($${sandboxSession.amountUsd} · ${sandboxSession.amountXof} FCFA/mo)`
                      : `Confirmation FedaPay : ${sandboxSession.plan === 'business' ? 'Compte Business' : 'Forfait Personnel'} (${sandboxSession.amountUsd} $ · ${sandboxSession.amountXof} FCFA/mois)`}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {isEn
                      ? 'FedaPay test session ready. Set FEDAPAY_SECRET_KEY on Vercel/server for live redirect checkout, or confirm test activation below.'
                      : 'Session test prête. Ajoutez FEDAPAY_SECRET_KEY sur votre serveur/Vercel pour la redirection FedaPay réelle, ou validez le test ci-dessous.'}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleConfirmSandboxPayment}
                      className="flex-1 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer"
                    >
                      {isEn ? 'Confirm & Activate Plan' : 'Confirmer et activer'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSandboxSession(null)}
                      className="min-h-[40px] px-3 py-2 text-xs text-[var(--text-secondary)] cursor-pointer"
                    >
                      {isEn ? 'Cancel' : 'Annuler'}
                    </button>
                  </div>
                </div>
              )}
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
