import React, { useState } from 'react';
import { CheckCircle2, Download, RefreshCw, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AppLanguage } from '../types';
import { DeviceInstallModal } from './DeviceInstallModal';

interface PWAInstallButtonProps {
  language: AppLanguage;
  variant?: 'header' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  language,
  variant = 'header',
}) => {
  const isEn = language === 'en';
  const {
    isInstalled,
    detectedOs,
    hasNativePrompt,
    canShowInstallButton,
    hasUpdateAvailable,
    promptInstall,
    applyAppUpdate,
  } = usePWAInstall();
  const [showModal, setShowModal] = useState(false);

  if (variant === 'header') {
    if (!canShowInstallButton && !hasUpdateAvailable) return null;
    return (
      <>
        {hasUpdateAvailable ? (
          <button
            type="button"
            onClick={applyAppUpdate}
            title={isEn ? 'Update EVOLYS' : 'Mettre à jour EVOLYS'}
            className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">{isEn ? 'Update' : 'Mise à jour'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowModal(true)}
            title={
              isEn
                ? 'Install EVOLYS (Mac, iOS, Android, Windows, Linux)'
                : 'Installer l’application EVOLYS (Mac, iOS, Android, Windows, Linux)'
            }
            className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-[var(--accent-text)] bg-[var(--accent-soft)] border-2 border-b-4 border-[var(--accent)]/40 hover:border-[var(--accent)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">
              {isEn ? 'Install App' : 'Installer l’app'}
            </span>
          </button>
        )}

        {showModal && (
          <DeviceInstallModal
            language={language}
            detectedOs={detectedOs}
            hasNativePrompt={hasNativePrompt}
            isInstalled={isInstalled}
            hasUpdateAvailable={hasUpdateAvailable}
            onPromptNativeInstall={promptInstall}
            onApplyUpdate={applyAppUpdate}
            onClose={() => setShowModal(false)}
          />
        )}
      </>
    );
  }

  return (
    <>
      <div className="p-4 sm:px-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {isEn
                ? 'EVOLYS App (Mac · iOS · Android · Windows · Linux)'
                : 'Application EVOLYS (Mac · iOS · Android · Windows · Linux)'}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {isInstalled
                ? isEn
                  ? 'Installed as standalone app · Auto-updates enabled'
                  : 'Installée en application autonome · Mises à jour automatiques actives'
                : isEn
                  ? 'Install on phone or computer with automatic updates'
                  : 'Installez sur téléphone ou ordinateur avec mises à jour automatiques'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasUpdateAvailable && (
            <button
              type="button"
              onClick={applyAppUpdate}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-[var(--accent-text)] bg-[var(--accent-soft)] border-2 border-b-4 border-[var(--accent)]/40 active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {isEn ? 'Update' : 'Mettre à jour'}
            </button>
          )}
          {isInstalled ? (
            <span
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl border-2"
              style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)', borderColor: 'var(--status-ok)' }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {isEn ? 'Installed' : 'Installée'}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setShowModal(true)}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {isEn ? 'Choose Device & Install' : 'Installer sur mon appareil'}
            </button>
          )}
        </div>
      </div>

      {showModal && (
        <DeviceInstallModal
          language={language}
          detectedOs={detectedOs}
          hasNativePrompt={hasNativePrompt}
          isInstalled={isInstalled}
          hasUpdateAvailable={hasUpdateAvailable}
          onPromptNativeInstall={promptInstall}
          onApplyUpdate={applyAppUpdate}
          onClose={() => setShowModal(false)}
        />
      )}
    </>
  );
};
