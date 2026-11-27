import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Laptop,
  Monitor,
  RefreshCw,
  Share,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';
import { AppLanguage } from '../types';
import { DeviceOsType } from '../hooks/usePWAInstall';

interface DeviceInstallModalProps {
  language: AppLanguage;
  detectedOs: DeviceOsType;
  hasNativePrompt: boolean;
  isInstalled: boolean;
  hasUpdateAvailable?: boolean;
  onPromptNativeInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  onApplyUpdate?: () => void;
  onClose: () => void;
}

const DISMISS_STORAGE_KEY = 'evolys_install_banner_dismissed_until';

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getSafeAppOrigin(): string | null {
  if (typeof window === 'undefined') return null;
  const origin = window.location.origin;
  if (!/^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(origin)) {
    return null;
  }
  return origin;
}

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const OS_ITEMS: {
  id: DeviceOsType;
  label: string;
  shortDescFr: string;
  shortDescEn: string;
}[] = [
  { id: 'android', label: 'Android', shortDescFr: 'Appli Chrome / WebAPK', shortDescEn: 'Chrome WebAPK App' },
  { id: 'ios', label: 'Apple iOS', shortDescFr: 'iPhone & iPad', shortDescEn: 'iPhone & iPad' },
  { id: 'mac', label: 'Mac', shortDescFr: 'macOS Dock / .command', shortDescEn: 'macOS Dock / .command' },
  { id: 'windows', label: 'Windows', shortDescFr: 'PC Windows / Edge', shortDescEn: 'Windows PC / Edge' },
  { id: 'linux', label: 'Linux', shortDescFr: 'Lanceur .desktop', shortDescEn: '.desktop Launcher' },
];

export const DeviceInstallModal: React.FC<DeviceInstallModalProps> = ({
  language,
  detectedOs,
  hasNativePrompt,
  isInstalled,
  hasUpdateAvailable,
  onPromptNativeInstall,
  onApplyUpdate,
  onClose,
}) => {
  const isEn = language === 'en';
  const [selectedOs, setSelectedOs] = useState<DeviceOsType>(detectedOs);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const appOrigin = getSafeAppOrigin();

  const handleInstallAction = async () => {
    setStatusFeedback(null);

    if ((selectedOs === 'android' || selectedOs === 'windows' || selectedOs === 'mac' || selectedOs === 'linux') && hasNativePrompt) {
      const outcome = await onPromptNativeInstall();
      if (outcome === 'accepted') {
        setStatusFeedback(
          isEn
            ? 'EVOLYS installation started with automatic background updates.'
            : 'Installation d’EVOLYS lancée avec mises à jour automatiques activées.'
        );
        return;
      }
    }

    if (!appOrigin) {
      setStatusFeedback(
        isEn
          ? 'Open EVOLYS over HTTPS/HTTP to generate a device launcher.'
          : 'Ouvrez EVOLYS via une adresse https:// valide pour générer le lanceur.'
      );
      return;
    }

    if (selectedOs === 'ios') {
      const safeUrl = escapeXml(appOrigin);
      const mobileConfig = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>FullScreen</key>
      <true/>
      <key>IsRemovable</key>
      <true/>
      <key>Label</key>
      <string>EVOLYS</string>
      <key>PayloadDescription</key>
      <string>EVOLYS Application Carriere &amp; CV IA</string>
      <key>PayloadDisplayName</key>
      <string>EVOLYS</string>
      <key>PayloadIdentifier</key>
      <string>com.evolys.app.webclip</string>
      <key>PayloadType</key>
      <string>com.apple.webClip.managed</string>
      <key>PayloadUUID</key>
      <string>F1C9E2A0-4B1D-4D6A-9E3B-82F9C01E2905</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>Precomposed</key>
      <true/>
      <key>URL</key>
      <string>${safeUrl}</string>
    </dict>
  </array>
  <key>PayloadDisplayName</key>
  <string>Installer EVOLYS sur iPhone / iPad</string>
  <key>PayloadIdentifier</key>
  <string>com.evolys.app.profile</string>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>C2A0B111-94F4-489D-81A2-2905EVOLYS01</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>`;
      triggerFileDownload('EVOLYS_iOS.mobileconfig', mobileConfig, 'application/x-apple-aspen-config');
      setStatusFeedback(
        isEn
          ? 'Profile EVOLYS_iOS.mobileconfig downloaded. You can also tap Share -> Add to Home Screen in Safari.'
          : 'Profil EVOLYS_iOS.mobileconfig téléchargé (Réglages -> Profil téléchargé), ou utilisez Partager -> Sur l’écran d’accueil dans Safari.'
      );
      return;
    }

    if (selectedOs === 'mac') {
      const macScript = `#!/bin/bash
URL="${appOrigin}"
if [ -d "/Applications/Google Chrome.app" ]; then
  open -a "Google Chrome" --args --app="$URL"
elif [ -d "/Applications/Microsoft Edge.app" ]; then
  open -a "Microsoft Edge" --args --app="$URL"
else
  open "$URL"
fi
`;
      triggerFileDownload('Installer_EVOLYS_Mac.command', macScript, 'application/x-sh');
      setStatusFeedback(
        isEn
          ? 'Installer_EVOLYS_Mac.command downloaded. In Safari, you can also click File -> Add to Dock.'
          : 'Fichier Installer_EVOLYS_Mac.command téléchargé. Dans Safari macOS, vous pouvez aussi cliquer Fichier -> Ajouter au Dock.'
      );
      return;
    }

    if (selectedOs === 'windows') {
      const winBat = `@echo off
set EVOLYS_URL=${appOrigin}
where msedge >nul 2>nul
if %errorlevel%==0 (
  start "" msedge --app=%EVOLYS_URL%
  exit /b
)
where chrome >nul 2>nul
if %errorlevel%==0 (
  start "" chrome --app=%EVOLYS_URL%
  exit /b
)
start "" "%EVOLYS_URL%"
`;
      triggerFileDownload('EVOLYS_App_Windows.bat', winBat, 'application/bat');
      setStatusFeedback(
        isEn
          ? 'EVOLYS_App_Windows.bat downloaded! Or click the Install icon in Chrome/Edge address bar.'
          : 'Lanceur EVOLYS_App_Windows.bat téléchargé ! Vous pouvez aussi cliquer l’icône Installer dans Chrome/Edge.'
      );
      return;
    }

    if (selectedOs === 'linux') {
      const desktopEntry = `[Desktop Entry]
Version=1.0
Type=Application
Name=EVOLYS
Comment=Application Carriere & CV ATS EVOLYS
Exec=xdg-open ${appOrigin}
Terminal=false
Categories=Office;Utility;
`;
      triggerFileDownload('evolys.desktop', desktopEntry, 'application/x-desktop');
      setStatusFeedback(
        isEn
          ? 'evolys.desktop launcher downloaded. Place it in ~/.local/share/applications/ or Desktop.'
          : 'Fichier evolys.desktop téléchargé. Placez-le sur votre Bureau ou dans ~/.local/share/applications/.'
      );
      return;
    }

    setStatusFeedback(
      isEn
        ? 'Tap the Chrome menu (⋮) and choose "Install app" or "Add to Home screen" for instant Android WebAPK installation.'
        : 'Appuyez sur le menu Chrome (⋮) en haut à droite puis « Installer l’application » pour installer EVOLYS directement sur Android.'
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl shadow-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="EVOLYS"
              className="w-11 h-11 rounded-2xl border-2 border-[var(--border-strong)] object-contain bg-white shrink-0"
            />
            <div>
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                {isEn ? 'Install EVOLYS on your device' : 'Installer l’application EVOLYS'}
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                {isEn
                  ? 'Select your platform · Real-time auto-updates included'
                  : 'Choisissez votre appareil · Mises à jour automatiques incluses'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="min-w-[38px] min-h-[38px] rounded-xl border-2 border-[var(--border-strong)] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 5-Device OS Selector */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {OS_ITEMS.map((item) => {
            const active = selectedOs === item.id;
            const Icon =
              item.id === 'ios' || item.id === 'android'
                ? Smartphone
                : item.id === 'mac'
                  ? Laptop
                  : item.id === 'linux'
                    ? Terminal
                    : Monitor;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedOs(item.id);
                  setStatusFeedback(null);
                }}
                className={`min-h-[56px] p-3 rounded-2xl border-2 border-b-4 text-left transition-all cursor-pointer active:border-b-2 active:translate-y-[1px] flex items-center gap-2.5 ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-grouped)] text-[var(--text-primary)] hover:border-[var(--accent)]/50'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold leading-tight">
                    {item.label}
                    {detectedOs === item.id && (
                      <span className="ml-1 text-[10px] font-semibold opacity-80">•</span>
                    )}
                  </p>
                  <p className="text-[10px] text-[var(--text-secondary)] truncate">
                    {isEn ? item.shortDescEn : item.shortDescFr}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* OS-Specific Guide */}
        <div className="p-4 rounded-2xl bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] space-y-2.5 text-xs text-[var(--text-primary)]">
          {selectedOs === 'ios' && (
            <>
              <p className="font-bold flex items-center gap-1.5">
                <Share className="w-4 h-4 text-[var(--accent-text)]" />
                {isEn ? 'Apple iOS (iPhone / iPad)' : 'Apple iOS (iPhone / iPad)'}
              </p>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                {isEn
                  ? 'Download the Apple WebClip (.mobileconfig) or open Safari -> tap Share -> "Add to Home Screen". EVOLYS runs full-screen and updates automatically.'
                  : 'Téléchargez le profil Apple WebClip (.mobileconfig) ci-dessous, ou dans Safari appuyez sur Partager -> « Sur l’écran d’accueil » pour profiter d’EVOLYS en plein écran.'}
              </p>
            </>
          )}
          {selectedOs === 'android' && (
            <>
              <p className="font-bold flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-[var(--accent-text)]" />
                Android (WebAPK Chrome)
              </p>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                {hasNativePrompt
                  ? isEn
                    ? 'Tap "Install Now" below to install EVOLYS directly into your Android app drawer with automatic updates.'
                    : 'Appuyez sur « Installer maintenant » ci-dessous pour installer EVOLYS sur votre écran d’accueil Android avec mises à jour automatiques.'
                  : isEn
                    ? 'Open Chrome menu (⋮) -> "Install app" or "Add to Home screen". Updates download silently in the background.'
                    : 'Ouvrez le menu Chrome (⋮) -> « Installer l’application » pour obtenir l’icône EVOLYS native sur Android avec mises à jour automatiques.'}
              </p>
            </>
          )}
          {selectedOs === 'mac' && (
            <>
              <p className="font-bold flex items-center gap-1.5">
                <Laptop className="w-4 h-4 text-[var(--accent-text)]" />
                Mac (macOS)
              </p>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                {isEn
                  ? 'Install directly from Chrome/Safari ("File -> Add to Dock") or download the EVOLYS macOS launcher (.command).'
                  : 'Installez en 1 clic via Chrome / Safari (« Fichier -> Ajouter au Dock ») ou téléchargez le lanceur macOS dédié (.command).'}
              </p>
            </>
          )}
          {selectedOs === 'windows' && (
            <>
              <p className="font-bold flex items-center gap-1.5">
                <Monitor className="w-4 h-4 text-[var(--accent-text)]" />
                Windows (10 / 11)
              </p>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                {isEn
                  ? 'Click Install from Chrome/Edge address bar or download the EVOLYS_App_Windows.bat standalone app launcher.'
                  : 'Cliquez sur « Installer » dans la barre Edge/Chrome ou téléchargez le lanceur autonome EVOLYS_App_Windows.bat.'}
              </p>
            </>
          )}
          {selectedOs === 'linux' && (
            <>
              <p className="font-bold flex items-center gap-1.5">
                <Terminal className="w-4 h-4 text-[var(--accent-text)]" />
                Linux (Ubuntu / Fedora / Debian)
              </p>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                {isEn
                  ? 'Install via Chromium/Chrome or download the evolys.desktop shortcut for your applications menu.'
                  : 'Installez via Chrome/Chromium ou téléchargez le raccourci evolys.desktop pour l’intégrer à votre menu d’applications.'}
              </p>
            </>
          )}
        </div>

        {statusFeedback && (
          <div className="p-3 rounded-xl bg-[var(--status-ok-bg)] text-[var(--status-ok)] text-xs font-medium flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusFeedback}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          {!isInstalled && (
            <button
              type="button"
              onClick={handleInstallAction}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              <Download className="w-4 h-4 shrink-0" />
              {selectedOs === 'android'
                ? isEn
                  ? 'Install on Android'
                  : 'Installer sur Android'
                : selectedOs === 'ios'
                  ? isEn
                    ? 'Download iOS WebClip'
                    : 'Télécharger profil Apple iOS'
                  : selectedOs === 'mac'
                    ? isEn
                      ? 'Install / Download for Mac'
                      : 'Installer / Télécharger pour Mac'
                    : selectedOs === 'windows'
                      ? isEn
                        ? 'Install / Download for Windows'
                        : 'Installer / Télécharger pour Windows'
                      : isEn
                        ? 'Install / Download for Linux'
                        : 'Installer / Télécharger pour Linux'}
            </button>
          )}

          {hasUpdateAvailable && onApplyUpdate && (
            <button
              type="button"
              onClick={onApplyUpdate}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-[var(--accent-text)] bg-[var(--accent-soft)] border-2 border-b-4 border-[var(--accent)]/40 active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {isEn ? 'Update Now' : 'Mettre à jour'}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2.5 text-xs font-bold text-[var(--text-secondary)] bg-[var(--bg-grouped)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
          >
            {isEn ? 'Close' : 'Fermer'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface StartupInstallPromptBannerProps {
  language: AppLanguage;
  isInstalled: boolean;
  detectedOs: DeviceOsType;
  hasUpdateAvailable: boolean;
  onOpenInstallModal: () => void;
  onApplyUpdate: () => void;
}

export const StartupInstallPromptBanner: React.FC<StartupInstallPromptBannerProps> = ({
  language,
  isInstalled,
  detectedOs,
  hasUpdateAvailable,
  onOpenInstallModal,
  onApplyUpdate,
}) => {
  const isEn = language === 'en';
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(DISMISS_STORAGE_KEY);
      if (raw && Number(raw) > Date.now()) {
        setDismissed(true);
      } else {
        setDismissed(false);
      }
    } catch {
      setDismissed(false);
    }
  }, []);

  const handleDismiss = () => {
    setDismissed(true);
    try {
      const sevenDays = Date.now() + 7 * 24 * 60 * 60 * 1000;
      localStorage.setItem(DISMISS_STORAGE_KEY, String(sevenDays));
    } catch {
      // Ignore storage failures
    }
  };

  if (hasUpdateAvailable) {
    return (
      <div className="mb-4 p-3.5 sm:px-5 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <RefreshCw className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            {isEn
              ? 'A new version of EVOLYS is ready with automatic updates.'
              : 'Une nouvelle mise à jour d’EVOLYS est disponible.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onApplyUpdate}
          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[var(--accent)] text-white text-xs font-bold hover:bg-[var(--accent-hover)] cursor-pointer shrink-0"
        >
          {isEn ? 'Apply Update' : 'Actualiser EVOLYS'}
        </button>
      </div>
    );
  }

  if (isInstalled || dismissed) return null;

  const osLabel = OS_ITEMS.find((o) => o.id === detectedOs)?.label || 'Mobile / PC';

  return (
    <div className="mb-4 p-3.5 sm:px-5 rounded-2xl bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <img
          src="/pwa-192x192.png"
          alt="EVOLYS"
          className="w-9 h-9 rounded-xl border-2 border-[var(--border-strong)] object-contain bg-white shrink-0"
        />
        <div className="min-w-0">
          <p className="text-xs font-bold text-[var(--text-primary)]">
            {isEn
              ? `Install EVOLYS App (${osLabel})`
              : `Installez l’application EVOLYS (${osLabel})`}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {isEn
              ? 'Compatible Mac · Apple iOS · Android · Windows · Linux with auto-updates'
              : 'Compatible Mac · Apple iOS · Android · Windows · Linux · Mises à jour auto'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenInstallModal}
          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-bold hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] transition-all cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          {isEn ? 'Install' : 'Installer'}
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Ignorer"
          className="min-w-[38px] min-h-[38px] rounded-xl border-2 border-[var(--border-strong)] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
