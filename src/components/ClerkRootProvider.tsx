import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ClerkFailed,
  ClerkProvider,
  HandleSSOCallback,
  useAuth,
  useClerk,
  useSignIn,
  useUser,
} from '@clerk/react';
import { fetchAuthProvidersStatusRequest } from '../utils/api';

export interface EvolysClerkContextValue {
  clerkEnabled: boolean;
  clerkLoaded: boolean;
  clerkFailed: boolean;
  clerkSignedIn: boolean;
  clerkUserId: string | null;
  clerkEmail: string | null;
  clerkFullName: string | null;
  isSsoCallbackRoute: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  openClerkSignInModal: () => void;
  signOutClerk: () => Promise<void>;
  getClerkSessionToken: () => Promise<string | null>;
}

const DEFAULT_CONTEXT: EvolysClerkContextValue = {
  clerkEnabled: false,
  clerkLoaded: true,
  clerkFailed: false,
  clerkSignedIn: false,
  clerkUserId: null,
  clerkEmail: null,
  clerkFullName: null,
  isSsoCallbackRoute: false,
  signInWithGoogle: async () => {
    throw new Error(
      'La connexion Google (Clerk) n’est pas encore active sur cet environnement. Vérifiez vos clés dans les paramètres d’hébergement puis redéployez.'
    );
  },
  signInWithApple: async () => {
    throw new Error(
      'La connexion Apple (Clerk) n’est pas encore active sur cet environnement. Vérifiez vos clés dans les paramètres d’hébergement puis redéployez.'
    );
  },
  openClerkSignInModal: () => {},
  signOutClerk: async () => {},
  getClerkSessionToken: async () => null,
};

const EvolysClerkContext = createContext<EvolysClerkContextValue>(DEFAULT_CONTEXT);

export function useEvolysClerkAuth(): EvolysClerkContextValue {
  return useContext(EvolysClerkContext);
}

function readEnvPublishableKey(): string {
  try {
    const raw = (import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || '').trim();
    if (raw && raw.startsWith('pk_') && !raw.startsWith('MY_')) {
      return raw;
    }
  } catch {
    // Ignore env read errors
  }
  return '';
}

function isSsoCallbackLocation(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.replace(/\/+$/, '') === '/sso-callback';
}

function formatClerkSsoError(
  rawMessage: string,
  strategy: 'oauth_google' | 'oauth_apple'
): string {
  const providerLabel = strategy === 'oauth_google' ? 'Google' : 'Apple';
  const msg = (rawMessage || '').trim();
  const lower = msg.toLowerCase();

  if (
    lower.includes('not enabled') ||
    lower.includes('strategy_not_enabled') ||
    lower.includes('unsupported') ||
    lower.includes('not allowed')
  ) {
    return `La connexion ${providerLabel} n’est pas encore activée ou autorisée dans votre tableau de bord Clerk (Configure > SSO connections > ${providerLabel}).`;
  }
  if (lower.includes('already signed in') || lower.includes('session already exists')) {
    return 'Une session Clerk est déjà active sur ce navigateur. Actualisez la page pour ouvrir votre compte EVOLYS.';
  }
  if (lower.includes('origin') || lower.includes('domain') || lower.includes('unauthorized')) {
    return `Ce domaine (${window.location.origin}) n’est pas encore autorisé dans votre instance Clerk. Vérifiez que votre clé correspond bien à l’environnement (Test vs Production).`;
  }
  return msg || `Impossible de démarrer la connexion ${providerLabel} via Clerk.`;
}

const ClerkSsoCallbackScreen: React.FC = () => {
  const finishNavigation = useCallback(() => {
    try {
      if (window.opener && window.opener !== window && !window.opener.closed) {
        window.opener.postMessage(
          { type: 'EVOLYS_CLERK_SSO_COMPLETE' },
          window.location.origin
        );
        window.close();
        return;
      }
    } catch {
      // Ignore cross-window errors
    }
    window.location.replace('/');
  }, []);

  return (
    <div className="min-h-[100dvh] flex items-center justify-center bg-[var(--bg-canvas)] p-6">
      <div className="w-full max-w-sm rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 text-center shadow-[var(--shadow-soft)] space-y-3">
        <div className="w-10 h-10 mx-auto rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          Finalisation de votre connexion sécurisée…
        </p>
        <p className="text-xs text-[var(--text-secondary)]">
          Synchronisation de votre compte EVOLYS avec MongoDB en cours.
        </p>
        <HandleSSOCallback
          navigateToApp={() => finishNavigation()}
          navigateToSignIn={() => {
            window.location.replace('/?clerk_auth=1');
          }}
          navigateToSignUp={() => {
            window.location.replace('/?clerk_auth=1');
          }}
        />
      </div>
    </div>
  );
};

const ClerkFailureFlag: React.FC<{ onFailed: () => void }> = ({ onFailed }) => {
  useEffect(() => {
    onFailed();
  }, [onFailed]);
  return null;
};

const ClerkContextBridge: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isLoaded, isSignedIn, userId, getToken, signOut } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();
  const { signIn } = useSignIn();
  const isSsoCallbackRoute = isSsoCallbackLocation();
  const [clerkFailed, setClerkFailed] = useState(false);

  const clerkRef = useRef(clerk);
  clerkRef.current = clerk;
  const signInRef = useRef(signIn);
  signInRef.current = signIn;
  const clerkFailedRef = useRef(clerkFailed);
  clerkFailedRef.current = clerkFailed;

  const markClerkFailed = useCallback(() => {
    setClerkFailed(true);
  }, []);

  useEffect(() => {
    if (isLoaded) return;
    const statusTimer = window.setTimeout(() => {
      const currentStatus = (clerkRef.current as unknown as { status?: string })?.status;
      if (currentStatus === 'error') {
        setClerkFailed(true);
      }
    }, 3500);
    return () => window.clearTimeout(statusTimer);
  }, [isLoaded]);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const data = ev.data as { type?: string } | undefined;
      if (data?.type === 'EVOLYS_CLERK_SSO_COMPLETE') {
        void getToken({ skipCache: true }).catch(() => {});
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [getToken]);

  const waitForClerkReady = useCallback(async (timeoutMs = 5000): Promise<boolean> => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (clerkFailedRef.current) return false;
      const c = clerkRef.current;
      const status = (c as unknown as { status?: string })?.status;
      if (status === 'error') {
        setClerkFailed(true);
        return false;
      }
      if (c?.loaded) return true;
      await new Promise((r) => window.setTimeout(r, 120));
    }
    return Boolean(clerkRef.current?.loaded);
  }, []);

  const startSsoStrategy = useCallback(
    async (strategy: 'oauth_google' | 'oauth_apple') => {
      const providerLabel = strategy === 'oauth_google' ? 'Google' : 'Apple';
      try {
        localStorage.removeItem('evolys_explicit_logout_v1');
      } catch {
        // Ignore storage error
      }

      if (clerkFailedRef.current) {
        throw new Error(
          `Impossible de charger la connexion ${providerLabel} sur ce domaine (${window.location.origin}). Vérifiez que ce domaine est bien autorisé dans Clerk et qu’aucun bloqueur de scripts n’est actif.`
        );
      }

      const ready = clerkRef.current?.loaded ? true : await waitForClerkReady(6500);
      if (!ready) {
        throw new Error(
          `La connexion ${providerLabel} met trop de temps à démarrer sur ${window.location.origin}. Vérifiez votre clé publique Clerk (Test vs Production) puis rechargez la page.`
        );
      }

      const activeClerk = clerkRef.current;
      const activeSignIn = signInRef.current;
      const origin = window.location.origin;
      const redirectUrl = `${origin}/`;
      const redirectCallbackUrl = `${origin}/sso-callback`;
      const inIframe = window.self !== window.top;

      // Check if user already has an active Clerk session — avoid silent SSO rejection
      if (activeClerk.user?.id || activeClerk.session?.id) {
        await getToken({ skipCache: true }).catch(() => {});
        return;
      }

      let popup: Window | undefined;
      if (inIframe) {
        const opened = window.open(
          'about:blank',
          `evolys_clerk_${strategy}`,
          'width=520,height=680,menubar=no,toolbar=no'
        );
        if (!opened) {
          throw new Error(
            `La fenêtre pop-up ${providerLabel} a été bloquée par le navigateur. Autorisez les pop-ups ou ouvrez l’application directement dans un onglet navigateur.`
          );
        }
        popup = opened;
      }

      const closePopupSafely = () => {
        if (popup && !popup.closed) {
          try {
            popup.close();
          } catch {
            // Ignore close error
          }
        }
      };

      // Primary path: @clerk/react v6 signIn.sso()
      if (activeSignIn && typeof activeSignIn.sso === 'function') {
        try {
          const res = await activeSignIn.sso({
            strategy,
            redirectUrl,
            redirectCallbackUrl,
            ...(popup ? { popup } : {}),
          });

          if (res?.error) {
            closePopupSafely();
            throw new Error(
              formatClerkSsoError(
                res.error.longMessage || res.error.message || '',
                strategy
              )
            );
          }
          // When not inside an iframe, let Clerk finish the OAuth redirect naturally without aborting it.
          return;
        } catch (err) {
          closePopupSafely();
          const msg = err instanceof Error ? err.message : String(err || '');
          // If it's a clearly diagnosed Clerk config error, show it immediately
          if (
            msg.includes('n’est pas encore activée') ||
            msg.includes('n’est pas encore autorisé') ||
            msg.includes('session Clerk est déjà active')
          ) {
            throw err;
          }
          // Otherwise fallback cleanly to Clerk's built-in SignIn modal (handles Google/Apple directly)
          try {
            activeClerk.openSignIn({ forceRedirectUrl: redirectUrl });
            return;
          } catch {
            throw new Error(formatClerkSsoError(msg, strategy));
          }
        }
      }

      // Secondary fallback: legacy authenticateWithRedirect if present on clerk.client.signIn
      const legacySignIn = (
        activeClerk as unknown as {
          client?: {
            signIn?: {
              authenticateWithRedirect?: (params: {
                strategy: 'oauth_google' | 'oauth_apple';
                redirectUrl: string;
                redirectUrlComplete: string;
              }) => Promise<void>;
            };
          };
        }
      )?.client?.signIn;

      if (legacySignIn && typeof legacySignIn.authenticateWithRedirect === 'function') {
        closePopupSafely();
        await legacySignIn.authenticateWithRedirect({
          strategy,
          redirectUrl: redirectCallbackUrl,
          redirectUrlComplete: redirectUrl,
        });
        return;
      }

      closePopupSafely();
      // Final fallback: open Clerk's native prebuilt Sign-In modal (never silently no-op!)
      activeClerk.openSignIn({ forceRedirectUrl: redirectUrl });
    },
    [getToken, waitForClerkReady]
  );

  const signInWithGoogle = useCallback(async () => {
    await startSsoStrategy('oauth_google');
  }, [startSsoStrategy]);

  const signInWithApple = useCallback(async () => {
    await startSsoStrategy('oauth_apple');
  }, [startSsoStrategy]);

  const openClerkSignInModal = useCallback(() => {
    try {
      localStorage.removeItem('evolys_explicit_logout_v1');
    } catch {
      // Ignore storage error
    }
    if (clerkRef.current?.loaded) {
      clerkRef.current.openSignIn({ forceRedirectUrl: `${window.location.origin}/` });
    }
  }, []);

  const signOutClerk = useCallback(async () => {
    if (isSignedIn) {
      await signOut({ redirectUrl: '/' }).catch(async () => {
        await signOut().catch(() => {});
      });
    }
  }, [isSignedIn, signOut]);

  const getClerkSessionToken = useCallback(async (): Promise<string | null> => {
    if (!isLoaded || !isSignedIn) return null;
    try {
      return await getToken();
    } catch {
      return null;
    }
  }, [getToken, isLoaded, isSignedIn]);

  const value = useMemo<EvolysClerkContextValue>(() => {
    const primaryEmail =
      user?.primaryEmailAddress?.emailAddress ||
      user?.emailAddresses?.[0]?.emailAddress ||
      null;
    const fullName =
      [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() ||
      user?.fullName ||
      null;
    return {
      clerkEnabled: true,
      clerkLoaded: Boolean(isLoaded),
      clerkFailed,
      clerkSignedIn: Boolean(isSignedIn),
      clerkUserId: userId || null,
      clerkEmail: primaryEmail,
      clerkFullName: fullName,
      isSsoCallbackRoute,
      signInWithGoogle,
      signInWithApple,
      openClerkSignInModal,
      signOutClerk,
      getClerkSessionToken,
    };
  }, [
    clerkFailed,
    getClerkSessionToken,
    isLoaded,
    isSignedIn,
    isSsoCallbackRoute,
    openClerkSignInModal,
    signInWithApple,
    signInWithGoogle,
    signOutClerk,
    user?.emailAddresses,
    user?.firstName,
    user?.fullName,
    user?.lastName,
    user?.primaryEmailAddress?.emailAddress,
    userId,
  ]);

  if (isSsoCallbackRoute) {
    return (
      <EvolysClerkContext.Provider value={value}>
        <ClerkSsoCallbackScreen />
      </EvolysClerkContext.Provider>
    );
  }

  return (
    <EvolysClerkContext.Provider value={value}>
      <ClerkFailed>
        <ClerkFailureFlag onFailed={markClerkFailed} />
      </ClerkFailed>
      {children}
    </EvolysClerkContext.Provider>
  );
};

export const ClerkRootProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [publishableKey, setPublishableKey] = useState<string>(() => readEnvPublishableKey());
  const [modeMismatchError, setModeMismatchError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchAuthProvidersStatusRequest()
      .then((res) => {
        if (cancelled) return;
        if (res?.clerkModeMismatch) {
          setModeMismatchError(
            'Les clés Clerk ne correspondent pas au même mode (Test vs Production mélangées).'
          );
        } else {
          setModeMismatchError(null);
        }
        if (!publishableKey) {
          const serverPk = String(res?.clerkPublishableKey || '').trim();
          if (serverPk && serverPk.startsWith('pk_') && !serverPk.startsWith('MY_')) {
            setPublishableKey(serverPk);
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [publishableKey]);

  const missingContext = useMemo<EvolysClerkContextValue>(() => {
    if (!modeMismatchError) return DEFAULT_CONTEXT;
    return {
      ...DEFAULT_CONTEXT,
      clerkFailed: true,
      signInWithGoogle: async () => {
        throw new Error(modeMismatchError);
      },
      signInWithApple: async () => {
        throw new Error(modeMismatchError);
      },
    };
  }, [modeMismatchError]);

  if (!publishableKey || modeMismatchError) {
    return (
      <EvolysClerkContext.Provider value={missingContext}>
        {children}
      </EvolysClerkContext.Provider>
    );
  }

  return (
    <ClerkProvider
      publishableKey={publishableKey}
      afterSignOutUrl="/"
      signInForceRedirectUrl="/"
      signUpForceRedirectUrl="/"
    >
      <ClerkContextBridge>{children}</ClerkContextBridge>
    </ClerkProvider>
  );
};
