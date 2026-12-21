import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  QrCode,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import { AccountType, AppLanguage, SubscriptionPlan, UserAccountProfile } from '../types';
import {
  bridgeClerkSessionRequest,
  clearPendingAccountType,
  disableTwoFactorRequest,
  exchangeOAuthTicketRequest,
  fetchAuthProvidersStatusRequest,
  forgotPasswordRequest,
  getApiBaseUrl,
  loginAccountRequest,
  readAccountVaultToken,
  readAllAccountVaultTokens,
  registerAccountRequest,
  resetPasswordRequest,
  resolveApiUrl,
  saveAccountVaultTokens,
  savePendingAccountType,
  setupTwoFactorRequest,
  verifyTwoFactorSetupRequest,
} from '../utils/api';
import {
  isSupabaseConfigured,
  signInWithSupabaseApple,
  signInWithSupabaseGoogle,
} from '../lib/supabaseAuth';
import { useEvolysClerkAuth } from './ClerkRootProvider';
import { EvolysEmblem } from './EvolysEmblem';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AuthBillingModalProps {
  isOpen: boolean;
  initialTab?: 'account' | 'billing';
  initialPlanChoice?: 'standard' | 'business';
  embedded?: boolean;
  language: AppLanguage;
  currentUser: UserAccountProfile | null;
  bearerToken?: string | null;
  defaultLocality: string;
  onClose: () => void;
  onOtpLoginSuccess: (
    user: UserAccountProfile,
    token: string,
    isNewAccount?: boolean
  ) => void | Promise<void>;
  onProfileUpdated?: (user: UserAccountProfile, newToken?: string) => void;
  onPlanActivated: (plan: Exclude<SubscriptionPlan, 'trial'>, stripeCustomerId?: string) => Promise<void>;
  onLogout: () => Promise<void>;
}

const AUTH_HINT_STORAGE_KEY = 'evolys_auth_hint_v1';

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
  initialPlanChoice: _initialPlanChoice = 'standard',
  embedded = false,
  language,
  currentUser,
  bearerToken,
  defaultLocality,
  onClose,
  onOtpLoginSuccess,
  onProfileUpdated,
  onPlanActivated: _onPlanActivated,
  onLogout,
}) => {
  const isEn = language === 'en';
  const [tab, setTab] = useState<'account' | 'billing'>(initialTab);
  const [authMode, setAuthMode] = useState<'register' | 'login' | 'forgot'>(() => readAuthHint().mode);
  const [forgotStep, setForgotStep] = useState<'identify' | 'verify'>('identify');
  const [forgotMethod, setForgotMethod] = useState<'totp' | 'email' | 'recovery_code' | null>(null);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('personal');
  const [companyName, setCompanyName] = useState('');
  const [identifier, setIdentifier] = useState(() => readAuthHint().lastIdentifier);
  const [password, setPassword] = useState('');
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [locality, setLocality] = useState(defaultLocality || "Côte d'Ivoire");

  const [twoFactorSetup, setTwoFactorSetup] = useState<{
    secret: string;
    otpauthUri: string;
    qrDataUrl: string;
    accountLabel: string;
  } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const [twoFactorSecretCopied, setTwoFactorSecretCopied] = useState(false);
  const [showDisable2faForm, setShowDisable2faForm] = useState(false);
  const [disable2faSecretInput, setDisable2faSecretInput] = useState('');

  const {
    clerkEnabled,
    clerkSignedIn,
    signInWithGoogle: clerkSignInGoogle,
    signInWithApple: clerkSignInApple,
    getClerkSessionToken,
  } = useEvolysClerkAuth();

  const [authProviders, setAuthProviders] = useState<{
    clerkConfigured: boolean;
    clerkSecretConfigured: boolean;
    googleOAuthConfigured: boolean;
    appleOAuthConfigured: boolean;
    supabaseConfigured: boolean;
    persistentStorageReady: boolean;
    passwordResetEmailConfigured: boolean;
  }>({
    clerkConfigured: false,
    clerkSecretConfigured: false,
    googleOAuthConfigured: false,
    appleOAuthConfigured: false,
    supabaseConfigured: false,
    persistentStorageReady: true,
    passwordResetEmailConfigured: false,
  });

  const [loading, setLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState<'google' | 'apple' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loginFallbackAction, setLoginFallbackAction] = useState<'none' | 'not_found' | 'password_not_set'>('none');

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  useEffect(() => {
    if (isOpen || embedded) {
      setTab(initialTab);
      setError(null);
      if (defaultLocality) setLocality(defaultLocality);
      const hint = readAuthHint();
      if (hint.lastIdentifier && !identifier) {
        setIdentifier(hint.lastIdentifier);
      }
      if (hint.mode === 'login') {
        setAuthMode('login');
      }
      fetchAuthProvidersStatusRequest()
        .then((res) =>
          setAuthProviders({
            clerkConfigured: Boolean(res.clerkConfigured),
            clerkSecretConfigured: Boolean(res.clerkSecretConfigured),
            googleOAuthConfigured: Boolean(res.googleOAuthConfigured),
            appleOAuthConfigured: Boolean(res.appleOAuthConfigured),
            supabaseConfigured: Boolean(res.supabaseConfigured),
            persistentStorageReady: res.persistentStorageReady !== false,
            passwordResetEmailConfigured: Boolean(res.passwordResetEmailConfigured),
          })
        )
        .catch(() => {});
    }
  }, [isOpen, embedded, initialTab, defaultLocality]);

  if (!isOpen && !embedded) return null;

  const hasLegacyPaidPlan =
    currentUser?.plan === 'business' ||
    currentUser?.plan === 'premium' ||
    currentUser?.plan === 'standard';

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const cleanId = identifier.trim();
      const cleanCompany = accountType === 'company' ? companyName.trim() : '';
      if (accountType === 'company' && cleanCompany.length < 2) {
        setError(
          isEn
            ? 'Please enter your company name (at least 2 characters).'
            : 'Veuillez indiquer le nom de votre entreprise (2 caractères min.).'
        );
        setLoading(false);
        return;
      }
      const res = await registerAccountRequest({
        firstName,
        lastName,
        identifier: cleanId,
        password,
        locality,
        accountType,
        companyName: cleanCompany || undefined,
      });
      clearPendingAccountType();
      saveAuthHint('login', cleanId);
      saveAccountVaultTokens([cleanId, res.user.email, res.user.phone], res.accountVaultToken);
      void storeBrowserPasswordCredential(
        cleanId,
        password,
        `${firstName.trim()} ${lastName.trim()}`.trim()
      );
      await onOtpLoginSuccess(res.user, res.token, true);
      setNotice(
        res.storageWarning
          ? res.storageWarning
          : isEn
            ? accountType === 'company'
              ? 'Company account created! Your EVOLYS recruiter space is active.'
              : 'Personal account created! Your EVOLYS access is active.'
            : accountType === 'company'
              ? 'Compte entreprise créé ! Votre espace EVOLYS recruteur est actif.'
              : 'Compte personnel créé ! Votre accès EVOLYS est actif.'
      );
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 409) {
        setAuthMode('login');
        setError(
          isEn
            ? 'An account already exists with this email/phone. Enter your password below to sign in.'
            : 'Un compte existe déjà avec cet identifiant. Saisissez votre mot de passe ci-dessous pour vous connecter.'
        );
      } else {
        setError(err instanceof Error ? err.message : 'Erreur lors de la création du compte.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    setLoginFallbackAction('none');
    const cleanId = identifier.trim();
    try {
      const res = await loginAccountRequest({
        identifier: cleanId,
        password,
        accountVaultToken: readAccountVaultToken(cleanId),
        accountVaultTokens: readAllAccountVaultTokens(),
      });
      saveAuthHint('login', cleanId);
      saveAccountVaultTokens([cleanId, res.user.email, res.user.phone], res.accountVaultToken);
      void storeBrowserPasswordCredential(
        cleanId,
        password,
        `${res.user.firstName} ${res.user.lastName}`.trim()
      );
      await onOtpLoginSuccess(res.user, res.token, false);
      setNotice(isEn ? 'Welcome back!' : 'Connexion réussie !');
    } catch (err: unknown) {
      const eObj = err as Error & { code?: string; status?: number };
      if (eObj.code === 'ACCOUNT_NOT_FOUND' || eObj.status === 404) {
        setLoginFallbackAction('not_found');
        setError(
          isEn
            ? `No account found with "${cleanId}". Check your email or phone number (with country code), or create a new account below.`
            : `Aucun compte trouvé avec « ${cleanId} ». Vérifiez l’orthographe, l’indicatif pays (+225, +223...) ou créez un nouveau compte.`
        );
      } else if (eObj.code === 'PASSWORD_NOT_SET') {
        setLoginFallbackAction('password_not_set');
        setError(
          eObj.message ||
            (isEn
              ? 'No local password is set on this account yet. Use "Forgot password?" to set one.'
              : 'Aucun mot de passe local défini sur ce compte. Utilisez « Mot de passe oublié ? » avec votre e-mail.')
        );
      } else {
        setError(eObj.message || (isEn ? 'Incorrect password.' : 'Mot de passe incorrect.'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const targetId = (resetIdentifier || identifier).trim();
      const res = await forgotPasswordRequest({ identifier: targetId });
      setResetIdentifier(targetId);
      const method = res.method || (res.totpEnabled ? 'totp' : 'email');
      setForgotMethod(method);
      setForgotStep('verify');
      const masked = res.maskedIdentifier || res.maskedEmail || targetId;
      if (method === 'totp') {
        setNotice(
          isEn
            ? `2FA Authenticator detected for ${masked}. Copy the current 6-digit code from your Authenticator app below.`
            : `Double authentification 2FA active pour ${masked}. Copiez le code à 6 chiffres depuis votre application Authenticator ci-dessous.`
        );
      } else if (method === 'recovery_code') {
        setNotice(
          isEn
            ? `Recovery code ready for ${masked} (valid ${res.expiresMinutes || 15} min). Enter the 6-digit code below.`
            : `Code de secours prêt pour ${masked} (valable ${res.expiresMinutes || 15} min). Saisissez le code à 6 chiffres ci-dessous.`
        );
      } else {
        setNotice(
          isEn
            ? `A 6-digit reset code was sent to ${masked} (valid ${res.expiresMinutes || 15} min).`
            : `Un code de réinitialisation à 6 chiffres vient d’être envoyé à ${masked} (valable ${res.expiresMinutes || 15} min).`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Could not verify reset method.'
            : 'Impossible de vérifier ce compte.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const targetId = (resetIdentifier || identifier).trim();
      const res = await resetPasswordRequest({
        identifier: targetId,
        code: resetCode.trim(),
        newPassword,
      });
      saveAuthHint('login', targetId);
      saveAccountVaultTokens([targetId, res.user.email, res.user.phone], res.accountVaultToken);
      void storeBrowserPasswordCredential(
        targetId,
        newPassword,
        `${res.user.firstName} ${res.user.lastName}`.trim()
      );
      await onOtpLoginSuccess(res.user, res.token, false);
      setForgotStep('identify');
      setForgotMethod(null);
      setResetCode('');
      setNewPassword('');
      setAuthMode('login');
      setNotice(
        isEn
          ? 'Password updated in MongoDB! You are now signed in.'
          : 'Mot de passe réinitialisé dans MongoDB ! Vous êtes connecté.'
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Invalid or expired verification code.'
            : 'Code de vérification incorrect ou expiré.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleStartTwoFactorSetup = async () => {
    setTwoFactorBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await setupTwoFactorRequest(bearerToken);
      setTwoFactorSetup({
        secret: res.secret,
        otpauthUri: res.otpauthUri,
        qrDataUrl: res.qrDataUrl,
        accountLabel: res.accountLabel,
      });
      setTwoFactorCode('');
      setTwoFactorSecretCopied(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Unable to initialize 2FA Authenticator.'
            : 'Impossible d’initialiser la clé 2FA.'
      );
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleCopyTwoFactorSecret = async () => {
    if (!twoFactorSetup?.secret) return;
    try {
      await navigator.clipboard.writeText(twoFactorSetup.secret);
      setTwoFactorSecretCopied(true);
      setTimeout(() => setTwoFactorSecretCopied(false), 2500);
    } catch {
      // Fallback handled by manual copy
    }
  };

  const handleVerifyTwoFactorSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFactorBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await verifyTwoFactorSetupRequest(twoFactorCode.trim(), bearerToken);
      onProfileUpdated?.(res.user);
      setTwoFactorSetup(null);
      setTwoFactorCode('');
      setShowDisable2faForm(false);
      setNotice(
        isEn
          ? '2FA Authenticator enabled and saved in MongoDB! You can now reset your password anytime for free.'
          : 'Double authentification 2FA activée et enregistrée dans MongoDB ! Vous pourrez réinitialiser votre mot de passe gratuitement en cas d’oubli.'
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Invalid 6-digit Authenticator code.'
            : 'Code Authenticator à 6 chiffres incorrect.'
      );
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleDisableTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFactorBusy(true);
    setError(null);
    setNotice(null);
    try {
      const cleanVal = disable2faSecretInput.trim();
      const payload = /^\d{6}$/.test(cleanVal) ? { code: cleanVal } : { password: cleanVal };
      const res = await disableTwoFactorRequest(payload, bearerToken);
      onProfileUpdated?.(res.user);
      setShowDisable2faForm(false);
      setDisable2faSecretInput('');
      setNotice(
        isEn
          ? '2FA Authenticator disabled.'
          : 'Double authentification 2FA désactivée sur votre compte.'
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Unable to disable 2FA.'
            : 'Impossible de désactiver la 2FA.'
      );
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const openDirectOAuthFlow = async (provider: 'google' | 'apple', targetLocality: string) => {
    const origin = window.location.origin;
    const typeParams =
      authMode === 'register'
        ? `&accountType=${encodeURIComponent(accountType)}${
            accountType === 'company' && companyName.trim()
              ? `&companyName=${encodeURIComponent(companyName.trim())}`
              : ''
          }`
        : '';
    const popupUrl = resolveApiUrl(
      `/api/auth/${provider}/start?origin=${encodeURIComponent(origin)}&locality=${encodeURIComponent(targetLocality)}&mode=popup${typeParams}`
    );
    const redirectUrl = resolveApiUrl(
      `/api/auth/${provider}/start?origin=${encodeURIComponent(origin)}&locality=${encodeURIComponent(targetLocality)}&mode=redirect${typeParams}`
    );

    const popup = window.open(
      popupUrl,
      `evolys_${provider}_oauth`,
      'width=520,height=660,menubar=no,toolbar=no'
    );

    if (!popup) {
      if (isInIframe) {
        throw new Error(
          isEn
            ? `Pop-up blocked by browser. Allow pop-ups to sign in with ${provider === 'google' ? 'Google' : 'Apple'}, or use your email/phone below.`
            : `Fenêtre pop-up bloquée par le navigateur. Autorisez les pop-ups pour vous connecter avec ${provider === 'google' ? 'Google' : 'Apple'}, ou utilisez votre e-mail / téléphone ci-dessous.`
        );
      }
      window.location.assign(redirectUrl);
      return;
    }

    const ticketResult = await new Promise<{ ticket: string; isNewUser: boolean }>(
      (resolve, reject) => {
        let settled = false;
        const apiOrigin = getApiBaseUrl();
        const cleanup = () => {
          window.removeEventListener('message', onMessage);
          clearInterval(closeTimer);
          clearTimeout(timeoutTimer);
        };

        const onMessage = (event: MessageEvent) => {
          if (event.source !== popup) return;
          if (
            event.origin !== window.location.origin &&
            (!apiOrigin || event.origin !== apiOrigin)
          ) {
            return;
          }
          const data = event.data as
            | { type?: string; ticket?: string; provider?: string; isNewUser?: boolean; error?: string }
            | undefined;
          if (!data || typeof data.type !== 'string') return;

          if (data.type === 'EVOLYS_OAUTH_TICKET' && data.ticket) {
            settled = true;
            cleanup();
            resolve({ ticket: data.ticket, isNewUser: Boolean(data.isNewUser) });
          } else if (data.type === 'EVOLYS_OAUTH_ERROR') {
            settled = true;
            cleanup();
            reject(
              new Error(
                data.error ||
                  (isEn
                    ? `${provider === 'google' ? 'Google' : 'Apple'} sign-in cancelled.`
                    : `Connexion ${provider === 'google' ? 'Google' : 'Apple'} annulée ou échouée.`)
              )
            );
          }
        };

        const closeTimer = window.setInterval(() => {
          if (popup.closed && !settled) {
            settled = true;
            cleanup();
            reject(
              new Error(
                isEn
                  ? 'Sign-in window closed before completing authentication.'
                  : 'Fenêtre fermée avant la fin de la connexion.'
              )
            );
          }
        }, 450);

        const timeoutTimer = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            cleanup();
            reject(
              new Error(
                isEn ? 'Authentication timed out.' : 'Délai de connexion dépassé.'
              )
            );
          }
        }, 120000);

        window.addEventListener('message', onMessage);
      }
    );

    const exchanged = await exchangeOAuthTicketRequest(ticketResult.ticket);
    const idHint = exchanged.user.email || exchanged.user.phone || '';
    if (idHint) saveAuthHint('login', idHint);
    saveAccountVaultTokens(
      [idHint, exchanged.user.email, exchanged.user.phone],
      exchanged.accountVaultToken
    );
    await onOtpLoginSuccess(
      exchanged.user,
      exchanged.token,
      ticketResult.isNewUser || Boolean(exchanged.isNewUser)
    );
    setNotice(
      isEn
        ? `Signed in with ${provider === 'google' ? 'Google' : 'Apple'} and saved on EVOLYS server!`
        : `Connecté avec ${provider === 'google' ? 'Google' : 'Apple'} et enregistré sur le serveur EVOLYS !`
    );
  };

  const handleSocialAuthSubmit = async (provider: 'google' | 'apple') => {
    setLoading(true);
    setSocialLoading(provider);
    setError(null);
    setNotice(null);
    const targetLocality = locality.trim() || defaultLocality || "Côte d'Ivoire";
    const pendingCompany = accountType === 'company' ? companyName.trim() : '';
    if (authMode === 'register') {
      savePendingAccountType(accountType, pendingCompany || undefined);
    }

    try {
      // Priority 1: Clerk Authentication (Google & Apple) linked to MongoDB
      if (clerkEnabled) {
        if (clerkSignedIn) {
          const clerkToken = await getClerkSessionToken();
          if (clerkToken) {
            const bridged = await bridgeClerkSessionRequest({
              clerkToken,
              locality: targetLocality,
              ...(authMode === 'register'
                ? { accountType, companyName: pendingCompany || undefined }
                : {}),
            });
            clearPendingAccountType();
            const idHint = bridged.user.email || bridged.user.phone || '';
            if (idHint) saveAuthHint('login', idHint);
            saveAccountVaultTokens(
              [idHint, bridged.user.email, bridged.user.phone],
              bridged.accountVaultToken
            );
            await onOtpLoginSuccess(
              bridged.user,
              bridged.token,
              Boolean(bridged.isNewUser)
            );
            setNotice(
              isEn
                ? `Signed in with ${provider === 'google' ? 'Google' : 'Apple'} via Clerk and synced with MongoDB!`
                : `Connecté avec ${provider === 'google' ? 'Google' : 'Apple'} via Clerk et synchronisé dans MongoDB !`
            );
            return;
          }
        }

        if (provider === 'google') {
          await clerkSignInGoogle();
        } else {
          await clerkSignInApple();
        }
        return;
      }

      // Priority 2: Direct Google / Apple OAuth server flow (if configured)
      const hasDirectOAuth =
        (provider === 'google' && authProviders.googleOAuthConfigured) ||
        (provider === 'apple' && authProviders.appleOAuthConfigured);

      if (hasDirectOAuth) {
        await openDirectOAuthFlow(provider, targetLocality);
        return;
      }

      // Priority 3: Supabase OAuth fallback (if configured)
      if (authProviders.supabaseConfigured && isSupabaseConfigured()) {
        if (provider === 'google') {
          await signInWithSupabaseGoogle();
        } else {
          await signInWithSupabaseApple();
        }
        return;
      }

      // Friendly message when social sign-in is not yet activated in this environment
      setError(
        isEn
          ? `${provider === 'google' ? 'Google' : 'Apple'} sign-in is not yet activated here. You can sign in right now with your email or phone below — all your data is saved.`
          : `La connexion ${provider === 'google' ? 'Google' : 'Apple'} sera activée très bientôt. En attendant, connectez-vous par e-mail ou téléphone ci-dessous : toutes vos données sont conservées.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? `Unable to sign in with ${provider === 'google' ? 'Google' : 'Apple'}.`
            : `Impossible de se connecter avec ${provider === 'google' ? 'Google' : 'Apple'}.`
      );
    } finally {
      setLoading(false);
      setSocialLoading(null);
    }
  };

  // Mode 100% gratuit : aucun paiement Paystack requis

  const personalFeatures = isEn
    ? [
        'Unlimited personal CV optimization & ATS audits',
        '6-axis target role match & tailored PDF exports',
        'Classic, Modern & Minimalist layouts + LinkedIn import',
        'Local opportunities, 1-click apply & interview coach',
      ]
    : [
        'Optimisation illimitée de votre CV & audit ATS complet',
        'Radar d’adéquation poste visé & historique sauvegardé',
        'Modèles Classique / Moderne / Minimaliste & export PDF',
        'Offres ciblées, candidature en 1 clic & coach entretien',
      ];

  const companyFeatures = isEn
    ? [
        'Create and manage your company profile & team',
        'Publish job offers and receive candidate applications',
        'Track applicants in a dedicated recruitment pipeline',
        'Monitor hiring activity and manage recruiter roles',
      ]
    : [
        'Créer et gérer la fiche de votre entreprise et votre équipe',
        'Publier des offres d’emploi et recevoir des candidatures',
        'Suivre chaque candidat dans un pipeline de recrutement dédié',
        'Piloter l’activité de recrutement et les rôles collaborateurs',
      ];

  const cardInner = (
    <div
      className={
        embedded
          ? 'w-full max-w-xl mx-auto bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[24px] shadow-[var(--shadow-soft)] overflow-hidden'
          : 'w-full sm:max-w-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-t-[24px] sm:rounded-[24px] shadow-2xl overflow-hidden sm:my-auto animate-[tgModalIn_180ms_cubic-bezier(0.16,1,0.3,1)]'
      }
    >
      {/* Header */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-full min-w-0 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => {
              setTab('account');
              setError(null);
            }}
            className={`min-h-[32px] px-3.5 py-1 text-xs font-semibold rounded-full cursor-pointer whitespace-nowrap shrink-0 transition-all ${
              tab === 'account'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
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
            className={`min-h-[32px] px-3.5 py-1 text-xs font-semibold rounded-full cursor-pointer whitespace-nowrap shrink-0 transition-all ${
              tab === 'billing'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="sm:hidden">{isEn ? 'Tools' : 'Outils'}</span>
            <span className="hidden sm:inline">{isEn ? 'Included Tools' : 'Outils inclus'}</span>
          </button>
        </div>

        {!embedded && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="w-8 h-8 rounded-full bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div
        className={
          embedded
            ? 'p-4 sm:p-6 space-y-5'
            : 'p-4 sm:p-6 space-y-5 max-h-[82dvh] sm:max-h-[84dvh] overflow-y-auto'
        }
      >
        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-[14px] text-xs font-medium space-y-2.5"
            style={{
              backgroundColor: 'var(--status-err-bg)',
              color: 'var(--status-err)',
            }}
          >
            <p>{error}</p>
            {loginFallbackAction === 'not_found' && authMode === 'login' && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setLoginFallbackAction('none');
                  setAuthMode('register');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] text-[11px] font-semibold cursor-pointer hover:bg-[var(--bg-grouped)] transition-colors"
              >
                {isEn ? 'Create a new account with this identifier' : 'Créer un nouveau compte avec cet identifiant'}
              </button>
            )}
            {loginFallbackAction === 'password_not_set' && authMode === 'login' && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setLoginFallbackAction('none');
                  setForgotStep('identify');
                  setForgotMethod(null);
                  if (identifier.trim()) setResetIdentifier(identifier.trim());
                  setAuthMode('forgot');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] text-[11px] font-semibold cursor-pointer hover:bg-[var(--bg-grouped)] transition-colors"
              >
                {isEn ? 'Set or reset my password' : 'Définir / Réinitialiser mon mot de passe'}
              </button>
            )}
          </div>
        )}

        {notice && (
          <div
            className="p-3.5 rounded-[14px] text-xs font-medium flex items-center gap-2"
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
                <div className="p-4 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-[18px] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#2AABEE] to-[#007AFF] text-white flex items-center justify-center shrink-0">
                      <UserCheck className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
                          {currentUser.firstName} {currentUser.lastName}
                        </p>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-[var(--accent-soft)] text-[var(--accent-text)]">
                          {currentUser.accountType === 'company' ? (
                            <>
                              <Building2 className="w-3 h-3" />
                              {isEn ? 'Company' : 'Entreprise'}
                            </>
                          ) : (
                            <>
                              <User className="w-3 h-3" />
                              {isEn ? 'Personal' : 'Personnel'}
                            </>
                          )}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] truncate">
                        {currentUser.accountType === 'company' && currentUser.companyName
                          ? `${currentUser.companyName} · `
                          : ''}
                        {currentUser.email || currentUser.phone} ·{' '}
                        {isEn ? 'Verified Account' : 'Compte vérifié'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="min-h-[36px] px-4 py-1.5 text-xs font-semibold text-[var(--status-err)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:bg-[var(--bg-elevated)] active:scale-[0.985] rounded-full transition-all cursor-pointer shrink-0"
                  >
                    {isEn ? 'Sign out' : 'Se déconnecter'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-[16px]">
                    <p className="text-xs text-[var(--text-secondary)]">
                      {isEn ? 'Active Access' : 'Statut d’accès'}
                    </p>
                    <p className="text-sm font-semibold mt-1 text-[var(--accent-text)]">
                      {currentUser.accountType === 'company'
                        ? isEn
                          ? 'Company Account Active'
                          : 'Compte Entreprise actif'
                        : isEn
                          ? 'Personal Account Active'
                          : 'Compte Personnel actif'}
                    </p>
                  </div>
                  <div className="p-4 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-[16px]">
                    <p className="text-xs text-[var(--text-secondary)]">
                      {isEn ? 'Cloud Sync' : 'Sauvegarde Cloud'}
                    </p>
                    <p className="text-sm font-semibold text-[var(--text-primary)] mt-1">
                      {isEn ? 'CVs & Applications Saved' : 'CV & Candidatures synchronisés'}
                    </p>
                  </div>
                </div>

                {/* Carte Double Authentification 2FA (Authenticator TOTP — Gratuit · MongoDB) */}
                <div className="p-4 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-[18px] space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                        style={
                          currentUser.totpEnabled
                            ? { backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }
                            : { backgroundColor: 'var(--status-warn-bg)', color: 'var(--status-warn)' }
                        }
                      >
                        <Smartphone className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                          {isEn
                            ? '2FA Authenticator Protection (Free)'
                            : 'Sécurité 2FA & Mot de passe oublié (Gratuit)'}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                          {currentUser.totpEnabled
                            ? isEn
                              ? 'Enabled and backed up in MongoDB. Copy the 6-digit code from your Authenticator app whenever you reset your password.'
                              : 'Activée et sauvegardée dans MongoDB. En cas d’oubli de mot de passe, copiez le code à 6 chiffres depuis votre application d’authentification.'
                            : isEn
                              ? 'Link Google Authenticator, Microsoft Authenticator, or Authy to reset a forgotten password without paid email or domain.'
                              : 'Associez Google Authenticator, Microsoft Authenticator ou Authy pour réinitialiser votre mot de passe gratuitement sans e-mail ni domaine.'}
                        </p>
                      </div>
                    </div>
                    <span
                      className="text-[10px] font-bold uppercase px-2.5 py-1 rounded-full shrink-0"
                      style={
                        currentUser.totpEnabled
                          ? { backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }
                          : { backgroundColor: 'var(--status-warn-bg)', color: 'var(--status-warn)' }
                      }
                    >
                      {currentUser.totpEnabled
                        ? isEn
                          ? '2FA Active'
                          : '2FA Activée'
                        : isEn
                          ? 'Not Enabled'
                          : 'Non activée'}
                    </span>
                  </div>

                  {!currentUser.totpEnabled && !twoFactorSetup && (
                    <button
                      type="button"
                      disabled={twoFactorBusy}
                      onClick={() => void handleStartTwoFactorSetup()}
                      className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-[var(--text-primary)] transition-all cursor-pointer disabled:opacity-60"
                    >
                      {twoFactorBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4 text-[var(--accent-text)]" />}
                      {isEn
                        ? 'Configure 2FA Authenticator App'
                        : 'Activer la 2FA (Google / Microsoft Authenticator)'}
                    </button>
                  )}

                  {twoFactorSetup && (
                    <form onSubmit={handleVerifyTwoFactorSetup} className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
                      <p className="text-[11px] font-semibold text-[var(--text-primary)]">
                        {isEn
                          ? '1. Scan this QR code OR copy the secret key into your Authenticator app:'
                          : '1. Scannez ce QR code OU copiez la clé secrète dans votre app Authenticator :'}
                      </p>
                      <div className="flex flex-col sm:flex-row items-center gap-3.5 p-3 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                        <img
                          src={twoFactorSetup.qrDataUrl}
                          alt="QR Code 2FA EVOLYS"
                          className="w-32 h-32 rounded-xl border border-[var(--border-hairline)] bg-white p-1 shrink-0"
                        />
                        <div className="flex-1 min-w-0 w-full space-y-2">
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {isEn ? 'Manual setup key (TOTP):' : 'Clé secrète à copier manuellement :'}
                          </p>
                          <div className="flex items-center gap-1.5">
                            <code className="flex-1 min-w-0 truncate px-2.5 py-2 rounded-lg bg-[var(--bg-grouped)] border border-[var(--border-hairline)] font-mono text-[11px] font-bold text-[var(--text-primary)] select-all">
                              {twoFactorSetup.secret}
                            </code>
                            <button
                              type="button"
                              onClick={() => void handleCopyTwoFactorSecret()}
                              className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              {twoFactorSecretCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              {twoFactorSecretCopied ? (isEn ? 'Copied' : 'Copiée') : (isEn ? 'Copy' : 'Copier')}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold text-[var(--text-primary)]">
                          {isEn
                            ? '2. Copy the 6-digit code generated by your app and paste it below:'
                            : '2. Copiez le code à 6 chiffres généré par l’app et collez-le ci-dessous :'}
                        </p>
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="\d{6}"
                            maxLength={6}
                            required
                            value={twoFactorCode}
                            onChange={(e) => setTwoFactorCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="123456"
                            className="flex-1 min-h-[42px] px-3.5 py-2 text-sm font-mono tracking-[0.35em] text-center bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                          />
                          <button
                            type="submit"
                            disabled={twoFactorBusy || twoFactorCode.length !== 6}
                            className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-[12px] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            {twoFactorBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                            {isEn ? 'Verify & Activate' : 'Valider la 2FA'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTwoFactorSetup(null);
                              setTwoFactorCode('');
                            }}
                            className="min-h-[42px] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            {isEn ? 'Cancel' : 'Annuler'}
                          </button>
                        </div>
                      </div>
                    </form>
                  )}

                  {currentUser.totpEnabled && (
                    <div className="pt-1 space-y-2">
                      {!showDisable2faForm ? (
                        <button
                          type="button"
                          onClick={() => {
                            setShowDisable2faForm(true);
                            setError(null);
                          }}
                          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--status-err)] cursor-pointer"
                        >
                          <ShieldOff className="w-3.5 h-3.5" />
                          {isEn ? 'Disable or reset 2FA key' : 'Désactiver ou réinitialiser ma clé 2FA'}
                        </button>
                      ) : (
                        <form onSubmit={handleDisableTwoFactor} className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[var(--border-hairline)]">
                          <input
                            type="password"
                            required
                            value={disable2faSecretInput}
                            onChange={(e) => setDisable2faSecretInput(e.target.value)}
                            placeholder={
                              isEn
                                ? 'Current password OR 6-digit 2FA code'
                                : 'Mot de passe actuel OU code 2FA (6 chiffres)'
                            }
                            className="flex-1 min-h-[38px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[10px] outline-none"
                          />
                          <button
                            type="submit"
                            disabled={twoFactorBusy}
                            className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white rounded-[10px] cursor-pointer disabled:opacity-60"
                            style={{ backgroundColor: 'var(--status-err)' }}
                          >
                            {twoFactorBusy ? '...' : isEn ? 'Confirm disable' : 'Désactiver'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowDisable2faForm(false);
                              setDisable2faSecretInput('');
                            }}
                            className="min-h-[38px] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] cursor-pointer"
                          >
                            {isEn ? 'Cancel' : 'Annuler'}
                          </button>
                        </form>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setTab('billing')}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-[14px] transition-all cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" />
                  {isEn ? 'View Included EVOLYS Tools' : 'Voir tous mes outils inclus'}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <EvolysEmblem size={40} mood="guide" className="shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">
                      {isEn
                        ? 'Access your EVOLYS workspace'
                        : 'Accédez à votre espace EVOLYS'}
                    </h2>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
                      {isEn
                        ? 'Sign up or sign in with your email/phone and password — you stay signed in automatically.'
                        : 'Inscrivez-vous ou connectez-vous par e-mail / téléphone : votre session reste active automatiquement.'}
                    </p>
                  </div>
                </div>

                {!authProviders.persistentStorageReady && (
                  <div
                    role="status"
                    className="rounded-xl border border-amber-300/70 bg-amber-50/90 dark:border-amber-700/60 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed"
                  >
                    {isEn
                      ? 'Temporary preview storage: the permanent database is not yet connected here, so accounts created in this preview may be cleared after a restart or reinstall.'
                      : 'Stockage temporaire : la base de données permanente n’est pas encore connectée ici. Les comptes créés sur cet aperçu peuvent être effacés après redémarrage ou réinstallation.'}
                  </div>
                )}

                {authMode === 'register' && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {isEn ? 'Choose your account type' : 'Quel type de compte souhaitez-vous créer ?'}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAccountType('personal');
                          setError(null);
                        }}
                        aria-pressed={accountType === 'personal'}
                        className={`text-left p-3.5 rounded-[16px] border transition-all cursor-pointer flex items-start gap-3 ${
                          accountType === 'personal'
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50 ring-1 ring-[var(--accent)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            accountType === 'personal'
                              ? 'bg-[var(--accent)] text-white'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-hairline)]'
                          }`}
                        >
                          <User className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                            {isEn ? 'Personal Account' : 'Compte Personnel'}
                          </p>
                          <p className="text-[11px] text-[var(--text-secondary)] leading-snug mt-0.5">
                            {isEn
                              ? 'Create CVs, apply to jobs, and track your career.'
                              : 'Créer mon CV, postuler et suivre mes candidatures.'}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setAccountType('company');
                          setError(null);
                        }}
                        aria-pressed={accountType === 'company'}
                        className={`text-left p-3.5 rounded-[16px] border transition-all cursor-pointer flex items-start gap-3 ${
                          accountType === 'company'
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50 ring-1 ring-[var(--accent)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            accountType === 'company'
                              ? 'bg-[var(--accent)] text-white'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-hairline)]'
                          }`}
                        >
                          <Building2 className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                            {isEn ? 'Company Account' : 'Compte Entreprise'}
                          </p>
                          <p className="text-[11px] text-[var(--text-secondary)] leading-snug mt-0.5">
                            {isEn
                              ? 'Publish jobs, review applicants, and manage hiring.'
                              : 'Publier des offres, gérer les candidats et recruter.'}
                          </p>
                        </div>
                      </button>
                    </div>
                  </div>
                )}

                {/* Connexion rapide Google & Apple via Clerk (synchronisée avec MongoDB) */}
                {authMode !== 'forgot' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <GoogleSignInButton
                        onClick={() => void handleSocialAuthSubmit('google')}
                        disabled={loading}
                        loading={socialLoading === 'google'}
                        fullWidth
                        label={
                          socialLoading === 'google'
                            ? isEn
                              ? 'Connecting to Google…'
                              : 'Connexion Google…'
                            : isEn
                              ? 'Continue with Google'
                              : 'Continuer avec Google'
                        }
                      />
                      <button
                        type="button"
                        onClick={() => void handleSocialAuthSubmit('apple')}
                        disabled={loading}
                        className="w-full min-h-[46px] inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border border-[var(--border-strong)] active:scale-[0.985] rounded-xl transition-all cursor-pointer disabled:opacity-60"
                      >
                        {socialLoading === 'apple' ? (
                          <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-text)] shrink-0" />
                        ) : (
                          <svg
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                            className="w-4 h-4 fill-current shrink-0"
                          >
                            <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
                          </svg>
                        )}
                        <span>
                          {socialLoading === 'apple'
                            ? isEn
                              ? 'Connecting to Apple…'
                              : 'Connexion Apple…'
                            : isEn
                              ? 'Continue with Apple'
                              : 'Continuer avec Apple'}
                        </span>
                      </button>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-[var(--text-tertiary)]">
                      <span className="h-px flex-1 bg-[var(--border-hairline)]" />
                      <span>
                        {isEn ? 'or with email / phone' : 'ou par e-mail / téléphone'}
                      </span>
                      <span className="h-px flex-1 bg-[var(--border-hairline)]" />
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-1 p-1 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-full w-fit max-w-full">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setError(null);
                      setLoginFallbackAction('none');
                    }}
                    className={`min-h-[32px] px-4 py-1 text-xs font-semibold rounded-full cursor-pointer transition-all ${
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
                      setLoginFallbackAction('none');
                    }}
                    className={`min-h-[32px] px-4 py-1 text-xs font-semibold rounded-full cursor-pointer transition-all ${
                      authMode === 'login'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {isEn ? 'Sign In' : 'Se connecter'}
                  </button>
                </div>

                {authMode === 'register' && (
                  <form onSubmit={handleRegisterSubmit} autoComplete="on" className="space-y-3">
                    {accountType === 'company' && (
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-[var(--text-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          name="organization"
                          autoComplete="organization"
                          required
                          minLength={2}
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          placeholder={isEn ? 'Company name *' : 'Nom de l’entreprise *'}
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                        />
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        name="given-name"
                        autoComplete="given-name"
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder={isEn ? 'First name *' : 'Prénom *'}
                        className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                      />
                      <input
                        type="text"
                        name="family-name"
                        autoComplete="family-name"
                        required
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder={isEn ? 'Last name *' : 'Nom *'}
                        className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
                        className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                      />
                      <input
                        type="text"
                        name="country"
                        autoComplete="country-name"
                        value={locality}
                        onChange={(e) => setLocality(e.target.value)}
                        placeholder={isEn ? 'Country (e.g. Mali, Côte d’Ivoire)' : 'Pays (ex : Mali, Côte d’Ivoire)'}
                        className="min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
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
                        className="w-full min-h-[44px] pl-3.5 pr-11 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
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
                      className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-[14px] transition-all cursor-pointer disabled:opacity-60"
                    >
                      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                      {isEn
                        ? accountType === 'company'
                          ? 'Create my company account'
                          : 'Create my personal account'
                        : accountType === 'company'
                          ? 'Créer mon compte entreprise'
                          : 'Créer mon compte personnel'}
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
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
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
                        className="w-full min-h-[44px] pl-3.5 pr-11 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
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
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setNotice(null);
                          setForgotStep('identify');
                          setForgotMethod(null);
                          if (identifier.trim()) setResetIdentifier(identifier.trim());
                          setAuthMode('forgot');
                        }}
                        className="text-xs font-medium text-[var(--accent-text)] hover:underline cursor-pointer"
                      >
                        {isEn ? 'Forgot password? (2FA / Code)' : 'Mot de passe oublié ?'}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-[14px] transition-all cursor-pointer disabled:opacity-60"
                    >
                      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                      {isEn ? 'Sign In' : 'Se connecter'}
                    </button>
                  </form>
                )}

                {authMode === 'forgot' && (
                  <div className="space-y-3 p-4 rounded-[16px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)]">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                        {isEn ? 'Reset password via 2FA (MongoDB)' : 'Réinitialiser mon mot de passe (2FA · MongoDB)'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setNotice(null);
                          setAuthMode('login');
                        }}
                        className="text-xs font-medium text-[var(--accent-text)] hover:underline cursor-pointer"
                      >
                        {isEn ? 'Back to sign in' : 'Retour'}
                      </button>
                    </div>

                    {forgotStep === 'identify' ? (
                      <form onSubmit={handleForgotSendCode} className="space-y-3">
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                          {isEn
                            ? 'Enter your account email or phone number. EVOLYS will verify your 2FA Authenticator (or recovery code) directly with MongoDB.'
                            : 'Saisissez votre e-mail ou numéro de téléphone. EVOLYS vérifiera votre double authentification 2FA (Authenticator) directement avec MongoDB.'}
                        </p>
                        <input
                          type="text"
                          required
                          value={resetIdentifier}
                          onChange={(e) => setResetIdentifier(e.target.value)}
                          placeholder={isEn ? 'Email or phone number' : 'E-mail ou numéro (+225 / +223...)'}
                          className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                        />
                        <button
                          type="submit"
                          disabled={loading}
                          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-[14px] transition-all cursor-pointer disabled:opacity-60"
                        >
                          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                          {isEn ? 'Continue with 2FA Verification' : 'Vérifier mon compte (2FA)'}
                        </button>
                        {resetIdentifier.trim().length >= 4 && (
                          <button
                            type="button"
                            onClick={() => {
                              setError(null);
                              setNotice(null);
                              setForgotMethod('totp');
                              setForgotStep('verify');
                            }}
                            className="w-full text-center text-[11px] font-medium text-[var(--accent-text)] hover:underline cursor-pointer"
                          >
                            {isEn
                              ? 'I already copied my 6-digit Authenticator / recovery code'
                              : 'J’ai déjà copié mon code à 6 chiffres (Authenticator ou secours)'}
                          </button>
                        )}
                      </form>
                    ) : (
                      <form onSubmit={handleResetPasswordSubmit} className="space-y-3">
                        <div className="p-3 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-start gap-2.5">
                          <Smartphone className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
                          <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                            {forgotMethod === 'email'
                              ? isEn
                                ? 'Paste the 6-digit code received by email, then choose your new password.'
                                : 'Collez le code à 6 chiffres reçu par e-mail puis saisissez votre nouveau mot de passe.'
                              : forgotMethod === 'recovery_code'
                                ? isEn
                                  ? 'Paste the 6-digit recovery code provided by EVOLYS support, then set your new password.'
                                  : 'Collez le code de secours à 6 chiffres remis par l’administrateur EVOLYS puis choisissez votre nouveau mot de passe.'
                                : isEn
                                  ? 'Open your Authenticator app (Google Authenticator, Microsoft Authenticator, Authy…), copy the 6-digit code, paste it below and set your new password.'
                                  : 'Ouvrez votre application d’authentification (Google Authenticator, Microsoft Authenticator, Authy…), copiez le code à 6 chiffres généré, collez-le ci-dessous et créez votre nouveau mot de passe.'}
                          </p>
                        </div>

                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="\d{6}"
                          maxLength={6}
                          required
                          value={resetCode}
                          onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder={
                            forgotMethod === 'email'
                              ? isEn
                                ? '6-digit code from email'
                                : 'Code à 6 chiffres reçu par e-mail'
                              : isEn
                                ? '6-digit code from Authenticator app'
                                : 'Coller le code à 6 chiffres (Authenticator)'
                          }
                          className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono tracking-[0.35em] text-center bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                        />
                        <div className="relative">
                          <input
                            type={showPassword ? 'text' : 'password'}
                            name="new-password"
                            autoComplete="new-password"
                            required
                            minLength={6}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder={isEn ? 'New password (min. 6 chars)' : 'Nouveau mot de passe (6 caractères min.)'}
                            className="w-full min-h-[44px] pl-3.5 pr-11 py-2 text-sm bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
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
                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            disabled={loading}
                            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-[14px] transition-all cursor-pointer disabled:opacity-60"
                          >
                            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                            {isEn ? 'Update Password & Sign In' : 'Valider le nouveau mot de passe'}
                          </button>
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => {
                              setForgotStep('identify');
                              setError(null);
                              setNotice(null);
                            }}
                            className="min-h-[44px] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] border border-[var(--border-hairline)] rounded-[14px] hover:bg-[var(--bg-surface)] cursor-pointer"
                          >
                            {isEn ? 'Change ID' : 'Changer'}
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
            <div className="p-4 bg-[var(--accent-soft)] rounded-[18px] flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold text-[var(--accent-text)] uppercase tracking-wider">
                  {isEn ? 'All EVOLYS Workspaces Included' : 'Tous les espaces EVOLYS inclus'}
                </p>
                <p className="text-xs text-[var(--text-primary)] mt-1 leading-relaxed">
                  {isEn
                    ? 'EVOLYS offers two dedicated experiences tailored to your profile: Personal (candidates) and Company (recruiters).'
                    : 'EVOLYS propose deux espaces dédiés selon votre profil : Compte Personnel (candidats) et Compte Entreprise (recruteurs).'}
                </p>
              </div>
              <ShieldCheck className="w-6 h-6 text-[var(--accent-text)] shrink-0" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-4 rounded-[18px] border border-[var(--accent)] bg-[var(--accent-soft)]/35 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-sm font-bold text-[var(--text-primary)]">
                      {isEn ? 'Personal Account' : 'Compte Personnel'}
                    </span>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {isEn ? 'Full candidate career suite' : 'Parcours candidat complet'}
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
              </div>

              <div className="p-4 rounded-[18px] border border-[var(--accent)] bg-[var(--accent-soft)]/35 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-[var(--text-primary)]">
                        {isEn ? 'Company Account' : 'Compte Entreprise'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {isEn ? 'Recruitment & applicant tracking' : 'Recrutement & suivi des candidats'}
                    </p>
                  </div>
                </div>
                <ul className="space-y-1.5 text-[11px] text-[var(--text-primary)]">
                  {companyFeatures.map((feat) => (
                    <li key={feat} className="flex items-start gap-1.5">
                      <Check className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {!embedded && (
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-[14px] transition-all cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                {isEn ? 'Continue to EVOLYS' : 'Continuer sur EVOLYS'}
              </button>
            )}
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
