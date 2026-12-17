import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  QrCode,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  UserCheck,
  X,
} from 'lucide-react';
import { AppLanguage, SubscriptionPlan, UserAccountProfile } from '../types';
import {
  BillingProviderStatus,
  cloudRestoreSessionRequest,
  confirmCheckoutSessionRequest,
  createCheckoutSessionRequest,
  disableTwoFactorRequest,
  exchangeOAuthTicketRequest,
  fetchAuthProvidersStatusRequest,
  forgotPasswordRequest,
  getBillingProviderStatusRequest,
  isAllowedPopupMessageOrigin,
  isUserSubscriptionExpired,
  loginAccountRequest,
  readAccountVaultToken,
  readAllAccountVaultTokens,
  registerAccountRequest,
  resetPasswordRequest,
  resolveApiUrl,
  sanitizeHttpUrl,
  saveAccountVaultTokens,
  setupTwoFactorRequest,
  verifyTwoFactorSetupRequest,
} from '../utils/api';
import {
  isSupabaseConfigured,
  signInWithSupabaseApple,
  signInWithSupabaseGoogle,
} from '../lib/supabaseAuth';
import {
  ensureFirestoreUserProfile,
  formatFirebaseAuthError,
  getAcademyStateFromFirestore,
  isFirebaseCloudEnabled,
  listApplicationsFromFirestore,
  listCvsFromFirestore,
  signInWithGoogleAccount,
  syncFirebaseCloudLogin,
  syncFirebaseCloudRegister,
  syncFirebasePasswordUpdate,
} from '../firebase';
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
  initialPlanChoice = 'standard',
  embedded = false,
  language,
  currentUser,
  bearerToken,
  defaultLocality,
  onClose,
  onOtpLoginSuccess,
  onProfileUpdated,
  onPlanActivated,
  onLogout,
}) => {
  const isEn = language === 'en';
  const [tab, setTab] = useState<'account' | 'billing'>(initialTab);
  const [selectedPlan, setSelectedPlan] = useState<'standard' | 'business'>(initialPlanChoice);
  const [authMode, setAuthMode] = useState<'register' | 'login' | 'forgot'>(() => readAuthHint().mode);
  const [forgotStep, setForgotStep] = useState<'identify' | 'verify'>('identify');
  const [forgotMethod, setForgotMethod] = useState<'totp' | 'email' | 'recovery_code' | null>(null);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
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

  const [providerStatus, setProviderStatus] = useState<BillingProviderStatus | null>(null);
  const [authProviders, setAuthProviders] = useState<{
    googleOAuthConfigured: boolean;
    appleOAuthConfigured: boolean;
    supabaseConfigured: boolean;
    passwordResetEmailConfigured: boolean;
  }>({
    googleOAuthConfigured: false,
    appleOAuthConfigured: false,
    supabaseConfigured: false,
    passwordResetEmailConfigured: false,
  });
  const [preparedCheckout, setPreparedCheckout] = useState<{
    plan: 'standard' | 'business';
    url: string;
    sessionId: string;
  } | null>(null);
  const [awaitingPaymentReturn, setAwaitingPaymentReturn] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loginFallbackAction, setLoginFallbackAction] = useState<'none' | 'not_found' | 'password_not_set'>('none');

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const directPaystackUrl =
    sanitizeHttpUrl(
      selectedPlan === 'business'
        ? providerStatus?.plans?.business?.pageUrl || 'https://paystack.shop/pay/b02czkbb73'
        : providerStatus?.plans?.standard?.pageUrl || 'https://paystack.shop/pay/i1ym0xne1t'
    ) || 'https://paystack.shop';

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
      fetchAuthProvidersStatusRequest()
        .then((res) =>
          setAuthProviders({
            googleOAuthConfigured: Boolean(res.googleOAuthConfigured),
            appleOAuthConfigured: Boolean(res.appleOAuthConfigured),
            supabaseConfigured: Boolean(res.supabaseConfigured),
            passwordResetEmailConfigured: Boolean(res.passwordResetEmailConfigured),
          })
        )
        .catch(() => {});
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

  const trialExpired = isUserSubscriptionExpired(currentUser);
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
      saveAccountVaultTokens([cleanId, res.user.email, res.user.phone], res.accountVaultToken);
      void storeBrowserPasswordCredential(
        cleanId,
        password,
        `${firstName.trim()} ${lastName.trim()}`.trim()
      );
      if (isFirebaseCloudEnabled()) {
        void syncFirebaseCloudRegister({
          identifier: cleanId,
          password,
          user: res.user,
        }).then((cloud) => {
          try {
            if (cloud.providerDisabled) {
              localStorage.setItem('evolys_cloud_provider_disabled', '1');
            } else if (cloud.ok) {
              localStorage.removeItem('evolys_cloud_provider_disabled');
            }
          } catch {
            // Ignore storage error
          }
        });
      }
      await onOtpLoginSuccess(res.user, res.token, true);
      setNotice(
        isEn
          ? 'Account created! Your 3-day free trial is now active.'
          : 'Compte créé ! Votre essai gratuit de 3 jours est actif.'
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
      if (isFirebaseCloudEnabled()) {
        void syncFirebaseCloudLogin({
          identifier: cleanId,
          password,
          seedProfile: res.user,
        }).then((cloud) => {
          try {
            if (cloud.providerDisabled) {
              localStorage.setItem('evolys_cloud_provider_disabled', '1');
            } else if (cloud.ok) {
              localStorage.removeItem('evolys_cloud_provider_disabled');
            }
          } catch {
            // Ignore storage error
          }
        });
      }
      await onOtpLoginSuccess(res.user, res.token, false);
      setNotice(isEn ? 'Welcome back!' : 'Connexion réussie !');
    } catch (err: unknown) {
      const eObj = err as Error & { code?: string; status?: number };
      if (eObj.code === 'ACCOUNT_NOT_FOUND' || eObj.status === 404) {
        if (isFirebaseCloudEnabled()) {
          const cloud = await syncFirebaseCloudLogin({
            identifier: cleanId,
            password,
          }).catch(() => ({ ok: false as const }));

          if (cloud.ok && cloud.idToken) {
            try {
              const restored = await cloudRestoreSessionRequest({
                idToken: cloud.idToken,
                identifier: cleanId,
                password,
                profile: cloud.profile,
                cvs: cloud.cvs,
                applications: cloud.applications,
                academy: cloud.academy,
              });
              saveAuthHint('login', cleanId);
              saveAccountVaultTokens(
                [cleanId, restored.user.email, restored.user.phone],
                restored.accountVaultToken
              );
              void storeBrowserPasswordCredential(
                cleanId,
                password,
                `${restored.user.firstName} ${restored.user.lastName}`.trim()
              );
              await onOtpLoginSuccess(restored.user, restored.token, false);
              setNotice(
                isEn
                  ? 'Cloud account restored on this device!'
                  : 'Compte restauré depuis le Cloud sur cet appareil !'
              );
              return;
            } catch (restoreErr) {
              setError(
                restoreErr instanceof Error
                  ? restoreErr.message
                  : isEn
                    ? 'Could not restore cloud session.'
                    : 'Impossible de restaurer votre session Cloud.'
              );
              return;
            }
          }
        }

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
      if (isFirebaseCloudEnabled()) {
        void syncFirebasePasswordUpdate(newPassword);
      }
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
    const popupUrl = resolveApiUrl(
      `/api/auth/${provider}/start?origin=${encodeURIComponent(origin)}&locality=${encodeURIComponent(targetLocality)}&mode=popup`
    );
    const redirectUrl = resolveApiUrl(
      `/api/auth/${provider}/start?origin=${encodeURIComponent(origin)}&locality=${encodeURIComponent(targetLocality)}&mode=redirect`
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
        const cleanup = () => {
          window.removeEventListener('message', onMessage);
          clearInterval(closeTimer);
          clearTimeout(timeoutTimer);
        };

        const onMessage = (event: MessageEvent) => {
          if (!isAllowedPopupMessageOrigin(event.origin)) {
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
    setError(null);
    setNotice(null);
    const targetLocality = locality.trim() || defaultLocality || "Côte d'Ivoire";

    try {
      const hasDirectOAuth =
        (provider === 'google' && authProviders.googleOAuthConfigured) ||
        (provider === 'apple' && authProviders.appleOAuthConfigured);

      if (hasDirectOAuth) {
        await openDirectOAuthFlow(provider, targetLocality);
        return;
      }

      if (authProviders.supabaseConfigured && isSupabaseConfigured()) {
        if (provider === 'google') {
          await signInWithSupabaseGoogle();
        } else {
          await signInWithSupabaseApple();
        }
        return;
      }

      if (provider === 'google' && isFirebaseCloudEnabled()) {
        const { user: fbUser } = await signInWithGoogleAccount();
        const [profile, cloudCvs, cloudApps, cloudAcademy, idToken] = await Promise.all([
          ensureFirestoreUserProfile(
            fbUser,
            { authMethod: 'google', locality: targetLocality },
            targetLocality
          ).catch(() => undefined),
          listCvsFromFirestore(fbUser.uid).catch(() => []),
          listApplicationsFromFirestore(fbUser.uid).catch(() => []),
          getAcademyStateFromFirestore(fbUser.uid).catch(() => null),
          fbUser.getIdToken(),
        ]);
        const restored = await cloudRestoreSessionRequest({
          idToken,
          identifier: profile?.email || fbUser.email || undefined,
          profile,
          cvs: cloudCvs,
          applications: cloudApps,
          academy: cloudAcademy,
        });
        const idHint = restored.user.email || fbUser.email || '';
        if (idHint) saveAuthHint('login', idHint);
        saveAccountVaultTokens(
          [idHint, restored.user.email, restored.user.phone],
          restored.accountVaultToken
        );
        await onOtpLoginSuccess(restored.user, restored.token, authMode === 'register');
        setNotice(
          isEn
            ? 'Signed in with Google and saved!'
            : 'Compte connecté avec Google et sauvegardé !'
        );
        return;
      }

      // Honest, zero-Firebase setup guidance when direct OAuth keys are not yet on Vercel
      const missingVars =
        provider === 'google'
          ? 'GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET'
          : 'APPLE_CLIENT_ID, APPLE_TEAM_ID, APPLE_KEY_ID & APPLE_PRIVATE_KEY';
      setError(
        isEn
          ? `${provider === 'google' ? 'Google' : 'Apple'} direct sign-in is ready once ${missingVars} (or Supabase) are added in Vercel. Use your email or phone below to create/open your account right away — your data is saved directly on our server.`
          : `La connexion ${provider === 'google' ? 'Google' : 'Apple'} directe (sans Firebase) s’active dès que ${missingVars} (ou Supabase) sont ajoutés sur Vercel. Connectez-vous ou créez votre compte par e-mail / téléphone juste en dessous : vos données sont sauvegardées directement sur le serveur.`
      );
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      setError(
        code.startsWith('auth/')
          ? formatFirebaseAuthError(err, isEn ? 'en' : 'fr')
          : err instanceof Error
            ? err.message
            : isEn
              ? `Unable to sign in with ${provider === 'google' ? 'Google' : 'Apple'}.`
              : `Impossible de se connecter avec ${provider === 'google' ? 'Google' : 'Apple'}.`
      );
    } finally {
      setLoading(false);
    }
  };

  const resolvedPaystackUrl =
    sanitizeHttpUrl(
      preparedCheckout && preparedCheckout.plan === selectedPlan
        ? preparedCheckout.url
        : directPaystackUrl
    ) || directPaystackUrl;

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

  const businessFeatures = isEn
    ? [
        'Unlimited client profiles, audits & tailored CV creations',
        'Dedicated multi-client workspace with dossiers & notes',
        'Full PDF & custom cover letter packs per candidate',
        'Built for HR agencies, career coaches & typing centers',
      ]
    : [
        'Création, audit et refonte illimitée de CV multi-clients',
        'Espace professionnel dédié avec dossiers clients & suivi',
        'Exports PDF & lettres de motivation sur mesure par client',
        'Conçu pour prestataires CV, cabinets RH & centres pro',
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
            <span className="sm:hidden">{isEn ? 'Plans' : 'Forfaits'}</span>
            <span className="hidden sm:inline">{isEn ? 'Plans · $0.99 / $2.99' : 'Forfaits · 0,99 $ / 2,99 $'}</span>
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
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setLoginFallbackAction('none');
                    void handleSocialAuthSubmit('google');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-semibold cursor-pointer hover:opacity-90 transition-opacity"
                >
                  {isEn ? 'Continue with Google' : 'Continuer avec Google'}
                </button>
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
                  {isEn ? 'Create a new account with this identifier' : 'Créer un compte avec cet identifiant'}
                </button>
              </div>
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
                      <p className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
                        {currentUser.firstName} {currentUser.lastName}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] truncate">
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
                      {isEn ? 'Active Plan' : 'Formule active'}
                    </p>
                    <p className={`text-sm font-semibold mt-1 ${trialExpired ? 'text-[var(--status-err)]' : 'text-[var(--accent-text)]'}`}>
                      {trialExpired
                        ? isEn
                          ? '3-Day Trial Expired — Subscription Required'
                          : 'Essai gratuit expiré — Abonnement requis'
                        : currentUser.plan === 'business' || currentUser.plan === 'premium'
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
                  {isEn
                    ? 'Manage subscription ($0.99 Personal / $2.99 Business)'
                    : 'Gérer mon forfait (0,99 $ Personnel / 2,99 $ Business)'}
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

                {/* Connexion sociale Google / Apple volontairement masquée : inscription et connexion directes par e-mail ou téléphone */}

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
            <div className="p-3.5 bg-[var(--accent-soft)] rounded-[16px] flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold text-[var(--accent-text)] uppercase tracking-wider">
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
                        : trialExpired
                          ? isEn
                            ? 'Current status: 3-day free trial expired — Activate a plan to continue'
                            : 'Statut actuel : Essai gratuit de 3 jours expiré — Activez un forfait pour continuer'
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
                className={`p-4 rounded-[18px] border text-left space-y-3 transition-all cursor-pointer active:scale-[0.99] ${
                  selectedPlan === 'standard'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50 ring-1 ring-[var(--accent)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--accent)]/40'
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
                    <span className="font-mono-tabular text-lg font-bold text-[var(--accent-text)]">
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
                className={`p-4 rounded-[18px] border text-left space-y-3 transition-all cursor-pointer active:scale-[0.99] ${
                  selectedPlan === 'business'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50 ring-1 ring-[var(--accent)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--accent)]/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-[var(--text-primary)]">
                        {isEn ? 'Business Agency' : 'Business & Agence'}
                      </span>
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-[var(--accent)] text-white">
                        Pro
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {isEn ? 'Create & edit client CVs' : 'Service CV multi-clients'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono-tabular text-lg font-bold text-[var(--accent-text)]">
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

            <div className="p-3 rounded-[14px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)]">
              {isEn
                ? 'Personal Plan ($0.99/mo) covers your individual career. Choose Business ($2.99/mo) to manage multiple candidates or clients.'
                : 'Le forfait Personnel (0,99 $/mois) accompagne votre parcours individuel. Pour gérer plusieurs candidats ou clients, optez pour EVOLYS Business (2,99 $/mois).'}
            </div>

            {/* Direct Paystack Redirect Checkout */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {isEn
                    ? 'Secure Checkout via Paystack (Card or Mobile Money)'
                    : 'Paiement sécurisé Paystack (Carte bancaire ou Mobile Money)'}
                </p>
                <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[var(--bg-grouped)] text-[var(--text-secondary)] shrink-0">
                  {isEn ? 'Encrypted' : 'Sécurisé'}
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
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-[14px] transition-all cursor-pointer"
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
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] hover:opacity-90 rounded-[14px] transition-all cursor-pointer disabled:opacity-60"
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
