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
  language: AppLanguage;
  currentUser: UserAccountProfile | null;
  defaultLocality: string;
  onClose: () => void;
  onOtpLoginSuccess: (user: UserAccountProfile, token: string) => void;
  onPlanActivated: (plan: Exclude<SubscriptionPlan, 'trial'>, stripeCustomerId?: string) => Promise<void>;
  onLogout: () => Promise<void>;
}

export const AuthBillingModal: React.FC<AuthBillingModalProps> = ({
  isOpen,
  initialTab = 'account',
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

  const [selectedPlan, setSelectedPlan] = useState<'standard' | 'premium'>('standard');
  const [providerStatus, setProviderStatus] = useState<BillingProviderStatus | null>(null);
  const [sandboxSession, setSandboxSession] = useState<{
    sessionId: string;
    plan: 'standard' | 'premium';
    amountUsd: string;
    amountXof: number;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setError(null);
      if (defaultLocality) setLocality(defaultLocality);
      getBillingProviderStatusRequest()
        .then((status) => setProviderStatus(status))
        .catch(() => {});
      getAuthProvidersStatusRequest()
        .then((st) => setProvidersStatus(st))
        .catch(() => {});
    }
  }, [isOpen, initialTab, defaultLocality]);

  if (!isOpen) return null;

  const daysRemaining = currentUser
    ? Math.max(
        0,
        Math.ceil(
          (new Date(currentUser.trialEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
        )
      )
    : 7;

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
      await onOtpLoginSuccess(res.user, res.token);
      setNotice(
        isEn
          ? 'Account created! Your 7-day free trial is now active.'
          : 'Compte créé en 1 clic ! Votre essai gratuit de 7 jours est actif.'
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
      await onOtpLoginSuccess(res.user, res.token);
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
        await onOtpLoginSuccess(bridged.user, bridged.token);
      } else if (otpToken) {
        const res = await verifyResendEmailOtpRequest({
          otpToken,
          otpCode,
          firstName,
          lastName,
          locality,
        });
        await onOtpLoginSuccess(res.user, res.token);
      }
      setOtpSent(false);
      setOtpCode('');
      setNotice(
        isEn
          ? 'Email verified! Your 7-day free trial is active.'
          : 'E-mail vérifié ! Votre essai gratuit de 7 jours est actif.'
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
        window.location.assign(session.checkoutUrl);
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
        isEn
          ? `Subscription ${res.plan.toUpperCase()} activated successfully!`
          : `Abonnement ${res.plan === 'premium' ? 'Premium ($2.99/mois)' : 'Standard ($0.99/mois)'} activé avec succès !`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de confirmation.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl shadow-xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 p-1 bg-[var(--bg-elevated)] rounded-xl">
            <button
              type="button"
              onClick={() => {
                setTab('account');
                setError(null);
              }}
              className={`min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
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
              className={`min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                tab === 'billing'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {isEn ? '7-Day Trial & Plans' : 'Essai 7j & Abonnement'}
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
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
                  <div className="p-5 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                        <UserCheck className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-base font-bold text-[var(--text-primary)]">
                          {currentUser.firstName} {currentUser.lastName}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {currentUser.email || currentUser.phone} ·{' '}
                          {currentUser.authMethod === 'google'
                            ? 'Google'
                            : currentUser.authMethod === 'apple'
                              ? 'Apple'
                              : isEn
                                ? 'EVOLYS Account'
                                : 'Compte EVOLYS actif'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onLogout}
                      className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl hover:bg-[var(--bg-elevated)] cursor-pointer"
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
                        {currentUser.plan === 'premium'
                          ? 'Premium ($2.99/mois)'
                          : currentUser.plan === 'standard'
                            ? 'Standard ($0.99/mois)'
                            : isEn
                              ? `7-Day Free Trial (${daysRemaining}d left)`
                              : `Essai gratuit 7 jours (${daysRemaining}j restants)`}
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
                    {isEn ? 'Manage subscription ($0.99 / $2.99)' : 'Gérer mon abonnement ($0.99 / $2.99)'}
                  </button>
                </div>
              ) : (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-lg font-bold text-[var(--text-primary)]">
                      {isEn
                        ? 'Save your CVs, recreated PDFs & applications'
                        : 'Créez votre compte pour sauvegarder vos CV'}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] mt-1">
                      {isEn
                        ? 'Instant 1-click access — 7-day free trial included, then $0.99/mo (Standard) or $2.99/mo (Premium).'
                        : 'Accès immédiat en 1 clic — 7 jours d’essai gratuit sans engagement, puis 0,99 $/mois (Standard) ou 2,99 $/mois (Premium).'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-elevated)] rounded-xl w-fit">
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
                          className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                        />
                        <input
                          type="text"
                          required
                          value={lastName}
                          onChange={(e) => setLastName(e.target.value)}
                          placeholder={isEn ? 'Last name *' : 'Nom *'}
                          className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          required
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder={
                            isEn ? 'Email or phone number *' : 'Numéro (+225...) ou E-mail *'
                          }
                          className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                        />
                        <input
                          type="text"
                          value={locality}
                          onChange={(e) => setLocality(e.target.value)}
                          placeholder={isEn ? 'Locality (e.g. Côte d’Ivoire)' : 'Pays / Ville (ex: Côte d’Ivoire)'}
                          className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                        />
                      </div>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={isEn ? 'Password (min. 6 chars) *' : 'Mot de passe (6 caractères min.) *'}
                        className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer disabled:opacity-60"
                      >
                        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                        {isEn
                          ? 'Create account & start 7-day trial (1 click)'
                          : 'Créer mon compte en 1 clic (sans code OTP)'}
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
                        className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                      <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={isEn ? 'Password' : 'Mot de passe'}
                        className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer disabled:opacity-60"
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
                            ? 'Email OTP uses Supabase Auth (VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY) or Resend (RESEND_API_KEY) — zero Google Firebase needed. You can also use instant 1-click "Create Account" right now.'
                            : 'Le code OTP par e-mail passe par Supabase Auth (VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY) ou Resend (RESEND_API_KEY), sans passer par Firebase. Sinon, « Créer un compte » en 1 clic fonctionne immédiatement.'}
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
                            className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                          />
                          <button
                            type="submit"
                            disabled={loading || !otpEmail.trim()}
                            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer disabled:opacity-60"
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
            <div className="space-y-5">
              <div className="p-4 bg-[var(--accent-soft)] rounded-2xl flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-[var(--accent-text)] uppercase tracking-wider">
                    {isEn ? '7-Day Free Trial Included' : '7 Jours d’essai gratuit inclus'}
                  </p>
                  <p className="text-xs text-[var(--text-primary)] mt-0.5">
                    {currentUser
                      ? isEn
                        ? `Current status: ${currentUser.plan.toUpperCase()} (${daysRemaining} trial days remaining)`
                        : `Statut actuel : ${currentUser.plan === 'trial' ? `Essai gratuit (${daysRemaining} jours restants)` : currentUser.plan.toUpperCase()}`
                      : isEn
                        ? 'Try EVOLYS free for 7 days, then pick $0.99/mo or $2.99/mo.'
                        : 'Testez EVOLYS gratuitement pendant 7 jours, puis passez à 0,99 $/mois ou 2,99 $/mois.'}
                  </p>
                </div>
                <ShieldCheck className="w-5 h-5 text-[var(--accent-text)] shrink-0" />
              </div>

              {/* 2 Paid Plans: $0.99 (600 FCFA) & $2.99 (1800 FCFA) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  {
                    id: 'standard' as const,
                    name: 'Standard',
                    price: '$0.99',
                    xof: '600 FCFA',
                    period: isEn ? '/ month' : '/ mois',
                    subtitle: isEn ? 'Essential employability tools' : 'L’essentiel pour décrocher un poste',
                    features: isEn
                      ? [
                          'Cloud history & applications saved',
                          'Localized job feed (CI, LinkedIn, Indeed)',
                          'CV tailoring to external job offers',
                          'ATS Audit & PDF export',
                        ]
                      : [
                          'Sauvegarde cloud illimitée (CV & suivi)',
                          'Flux d’offres locales (CI, LinkedIn, Indeed)',
                          'Réadaptation du CV selon chaque offre',
                          'Audit ATS complet & export PDF',
                        ],
                  },
                  {
                    id: 'premium' as const,
                    name: 'Premium',
                    price: '$2.99',
                    xof: '1 800 FCFA',
                    period: isEn ? '/ month' : '/ mois',
                    subtitle: isEn ? 'Full acceleration + Gmail & STAR' : 'Accélération complète + Gmail & Coach',
                    features: isEn
                      ? [
                          'Everything in Standard',
                          'Direct Gmail job application sending',
                          'Personalized Interview Prep (STAR)',
                          '5-Giants benchmark & priority templates',
                        ]
                      : [
                          'Tout le forfait Standard inclus',
                          'Envoi direct de candidatures via Gmail',
                          'Préparation entretien personnalisée STAR',
                          'Benchmark 5 géants & tous modèles PDF',
                        ],
                  },
                ].map((plan) => {
                  const active = selectedPlan === plan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setSelectedPlan(plan.id)}
                      className={`text-left p-5 rounded-2xl border transition-all cursor-pointer space-y-3 ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/40 ring-2 ring-[var(--accent)]/20'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-base font-bold text-[var(--text-primary)]">
                          {plan.name}
                        </span>
                        <div className="text-right">
                          <span className="font-mono-tabular text-xl font-extrabold text-[var(--accent-text)]">
                            {plan.price}
                            <span className="text-xs font-normal text-[var(--text-secondary)]">
                              {plan.period}
                            </span>
                          </span>
                          <p className="font-mono-tabular text-[11px] font-semibold text-[var(--text-secondary)]">
                            ≈ {plan.xof}
                          </p>
                        </div>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">{plan.subtitle}</p>
                      <ul className="space-y-1.5 text-xs text-[var(--text-primary)]">
                        {plan.features.map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </button>
                  );
                })}
              </div>

              {/* Direct FedaPay Redirect Checkout (user selects payment method directly on FedaPay) */}
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    {isEn
                      ? 'Secure FedaPay Checkout (choose your payment method on FedaPay)'
                      : 'Paiement sécurisé FedaPay (choisissez votre moyen de paiement sur FedaPay)'}
                  </p>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                    {providerStatus?.configured
                      ? providerStatus.environment === 'live'
                        ? 'FedaPay Live'
                        : 'FedaPay Sandbox'
                      : isEn
                        ? 'FedaPay Preview'
                        : 'FedaPay Aperçu'}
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
                    {selectedPlan === 'premium'
                      ? isEn
                        ? 'Proceed to FedaPay — Premium ($2.99 · 1,800 FCFA/mo)'
                        : 'Continuer vers FedaPay — Premium (2,99 $ · 1 800 FCFA/mois)'
                      : isEn
                        ? 'Proceed to FedaPay — Standard ($0.99 · 600 FCFA/mo)'
                        : 'Continuer vers FedaPay — Standard (0,99 $ · 600 FCFA/mois)'}
                  </button>
                ) : (
                  <div className="p-4 bg-[var(--bg-grouped)] border border-[var(--accent)] rounded-2xl space-y-3">
                    <p className="text-xs font-bold text-[var(--text-primary)]">
                      {isEn
                        ? `Confirm FedaPay checkout: ${sandboxSession.plan.toUpperCase()} ($${sandboxSession.amountUsd} · ${sandboxSession.amountXof} FCFA/mo)`
                        : `Confirmation FedaPay : ${sandboxSession.plan === 'premium' ? 'Premium' : 'Standard'} (${sandboxSession.amountUsd} $ · ${sandboxSession.amountXof} FCFA/mois)`}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {isEn
                        ? 'FedaPay test session ready. Configure FEDAPAY_SECRET_KEY in your server environment variables for live FedaPay redirect checkout, or confirm test activation below.'
                        : 'Session FedaPay prête. Ajoutez FEDAPAY_SECRET_KEY dans vos variables d’environnement serveur pour ouvrir la page de paiement FedaPay, ou validez l’activation test ci-dessous.'}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleConfirmSandboxPayment}
                        className="flex-1 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer"
                      >
                        {isEn ? 'Confirm & Activate Plan' : 'Confirmer et activer le forfait'}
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
    </div>
  );
};
