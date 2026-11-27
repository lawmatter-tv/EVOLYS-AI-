import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAppVersionRequest } from '../utils/api';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type DeviceOsType = 'mac' | 'ios' | 'android' | 'windows' | 'linux';

export function detectDeviceOs(): DeviceOsType {
  if (typeof window === 'undefined') return 'android';
  const ua = window.navigator.userAgent || '';
  const platform = window.navigator.platform || '';
  if (
    /iPad|iPhone|iPod/.test(ua) ||
    (platform === 'MacIntel' && (window.navigator.maxTouchPoints || 0) > 1)
  ) {
    return 'ios';
  }
  if (/Android/i.test(ua)) return 'android';
  if (/Mac/i.test(platform) || /Macintosh/i.test(ua)) return 'mac';
  if (/Win/i.test(platform) || /Windows/i.test(ua)) return 'windows';
  if (/Linux|X11/i.test(platform) || /Linux/i.test(ua)) return 'linux';
  return 'android';
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [detectedOs, setDetectedOs] = useState<DeviceOsType>('android');
  const [hasUpdateAvailable, setHasUpdateAvailable] = useState(false);
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const initialVersionRef = useRef<string | null>(null);

  useEffect(() => {
    const standaloneMatch = window.matchMedia('(display-mode: standalone)').matches;
    const iosStandalone = Boolean((window.navigator as { standalone?: boolean }).standalone);
    setIsInstalled(standaloneMatch || iosStandalone);

    const os = detectDeviceOs();
    setDetectedOs(os);
    setIsIOS(os === 'ios');

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    const handleSwControllerChange = () => {
      setHasUpdateAvailable(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', handleSwControllerChange);
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (!reg) return;
        reg.update().catch(() => {});
        if (reg.waiting) setHasUpdateAvailable(true);
      }).catch(() => {});
    }

    const checkVersion = async () => {
      try {
        const res = await fetchAppVersionRequest();
        if (res?.version) {
          setLatestVersion(res.version);
          if (!initialVersionRef.current) {
            initialVersionRef.current = res.version;
          } else if (initialVersionRef.current !== res.version) {
            setHasUpdateAvailable(true);
          }
        }
      } catch {
        // Silent background version check
      }
    };

    void checkVersion();
    const versionTimer = window.setInterval(() => {
      void checkVersion();
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistration().then((reg) => reg?.update().catch(() => {})).catch(() => {});
      }
    }, 15 * 60 * 1000);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.clearInterval(versionTimer);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleSwControllerChange);
      }
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setDeferredPrompt(null);
      }
      return outcome;
    } catch {
      return 'unavailable';
    }
  }, [deferredPrompt]);

  const applyAppUpdate = useCallback(async () => {
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update();
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        }
      }
    } catch {
      // Fallback to direct reload
    }
    window.location.reload();
  }, []);

  return {
    isInstalled,
    isIOS,
    detectedOs,
    hasNativePrompt: Boolean(deferredPrompt),
    canShowInstallButton: !isInstalled,
    hasUpdateAvailable,
    latestVersion,
    promptInstall,
    applyAppUpdate,
  };
}
