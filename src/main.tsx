import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ClerkRootProvider } from './components/ClerkRootProvider.tsx';
import './index.css';

// Register auto-updating Service Worker so desktop & mobile receive every new update automatically
let swRefreshing = false;
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swRefreshing) return;
    try {
      const lastReloadAt = Number(sessionStorage.getItem('evolys_sw_reload_at') || '0');
      if (Date.now() - lastReloadAt < 15000) return;
      sessionStorage.setItem('evolys_sw_reload_at', String(Date.now()));
    } catch {
      // Ignore sessionStorage restriction
    }
    swRefreshing = true;
    window.location.reload();
  });
}

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true);
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    // Trigger an immediate update check right after boot so stale desktop tabs catch up
    registration.update().catch(() => {});
    // Check for updates every 10 minutes and whenever the app returns to foreground
    setInterval(() => {
      registration.update().catch(() => {});
    }, 10 * 60 * 1000);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        registration.update().catch(() => {});
      }
    });
  },
});

if (import.meta.env.DEV && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistration().then((reg) => {
    if (!reg) {
      navigator.serviceWorker.register('/sw-notifications.js').catch(() => {});
    }
  }).catch(() => {});
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ClerkRootProvider>
      <App />
    </ClerkRootProvider>
  </ErrorBoundary>
);
