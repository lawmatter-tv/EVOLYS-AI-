import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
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
  clerkSignedIn: false,
  clerkUserId: null,
  clerkEmail: null,
  clerkFullName: null,
  isSsoCallbackRoute: false,
  signInWithGoogle: async () => {
    throw new Error(
      'Clerk n’est pas encore activé (VITE_CLERK_PUBLISHABLE_KEY manquant).'
    );
  },
  signInWithApple: async () => {
    throw new Error(
      'Clerk n’est pas encore activé (VITE_CLERK_PUBLISHABLE_KEY manquant).'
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

const ClerkSsoCallbackScreen: React.FC = () => {
  const finishNavigation = useCallback(() => {
    try {
      if (window.opener && window.opener !== window && !window.opener.closed) {
        window.opener.postMessage(
          { type: 'EVOLYS_CLERK_SSO_COMPLETE' },
          window.location.origin
        );
        window.close();
      }
    } catch {
      // Ignore cross-window errors
    }
    window.location.replace('/');
  }, []);

  return (
    <div className="min-h-[100dvh] flex items-center justify-center bg-[var(--bg-app)] p-6">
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

const ClerkContextBridge: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isLoaded, isSignedIn, userId, getToken, signOut } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();
  const { signIn } = useSignIn();
  const isSsoCallbackRoute = isSsoCallbackLocation();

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

  const startSsoStrategy = useCallback(
    async (strategy: 'oauth_google' | 'oauth_apple') => {
      try {
        localStorage.removeItem('evolys_explicit_logout_v1');
      } catch {
        // Ignore storage error
      }
      if (!clerk.loaded || !signIn) {
        clerk.openSignIn();
        return;
      }

      const origin = window.location.origin;
      const redirectUrl = `${origin}/`;
      const redirectCallbackUrl = `${origin}/sso-callback`;
      const inIframe = window.self !== window.top;

      let popup: Window | undefined;
      if (inIframe) {
        const opened = window.open(
          'about:blank',
          `evolys_clerk_${strategy}`,
          'width=520,height=680,menubar=no,toolbar=no'
        );
        if (!opened) {
          throw new Error(
            'Fenêtre pop-up bloquée par le navigateur. Autorisez les pop-ups pour vous connecter avec Google ou Apple, ou utilisez votre e-mail / téléphone ci-dessous.'
          );
        }
        popup = opened;
      }

      const res = await signIn.sso({
        strategy,
        redirectUrl,
        redirectCallbackUrl,
        ...(popup ? { popup } : {}),
      });

      if (res?.error) {
        if (popup && !popup.closed) {
          try {
            popup.close();
          } catch {
            // Ignore close error
          }
        }
        throw new Error(
          res.error.longMessage ||
            res.error.message ||
            'Impossible de démarrer la connexion sociale Clerk.'
        );
      }
    },
    [clerk, signIn]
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
    if (clerk.loaded) {
      clerk.openSignIn();
    }
  }, [clerk]);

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

  return <EvolysClerkContext.Provider value={value}>{children}</EvolysClerkContext.Provider>;
};

export const ClerkRootProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [publishableKey, setPublishableKey] = useState<string>(() => readEnvPublishableKey());

  useEffect(() => {
    if (publishableKey) return;
    let cancelled = false;
    fetchAuthProvidersStatusRequest()
      .then((res) => {
        if (cancelled) return;
        const serverPk = String(res?.clerkPublishableKey || '').trim();
        if (serverPk && serverPk.startsWith('pk_') && !serverPk.startsWith('MY_')) {
          setPublishableKey(serverPk);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [publishableKey]);

  if (!publishableKey) {
    return (
      <EvolysClerkContext.Provider value={DEFAULT_CONTEXT}>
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
