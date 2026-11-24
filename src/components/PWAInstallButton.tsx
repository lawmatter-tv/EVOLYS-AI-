import React, { useState } from 'react';
import { CheckCircle2, Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AppLanguage } from '../types';

interface PWAInstallButtonProps {
  language: AppLanguage;
  variant?: 'header' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  language,
  variant = 'header',
}) => {
  const isEn = language === 'en';
  const { isInstalled, isIOS, hasNativePrompt, canShowInstallButton, promptInstall } =
    usePWAInstall();
  const [showHelpModal, setShowHelpModal] = useState(false);

  const handleClick = async () => {
    if (hasNativePrompt) {
      const outcome = await promptInstall();
      if (outcome === 'unavailable') {
        setShowHelpModal(true);
      }
      return;
    }
    setShowHelpModal(true);
  };

  if (variant === 'header') {
    if (!canShowInstallButton) return null;
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          title={isEn ? 'Install EVOLYS App' : 'Installer l’application EVOLYS'}
          className="min-h-[38px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] border border-[var(--accent)]/25 hover:opacity-85 rounded-lg transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden lg:inline">
            {isEn ? 'Install App' : 'Installer l’app'}
          </span>
        </button>

        {showHelpModal && (
          <InstallGuideModal
            isEn={isEn}
            isIOS={isIOS}
            onClose={() => setShowHelpModal(false)}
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
              {isEn ? 'EVOLYS Standalone App' : 'Application installable EVOLYS'}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {isInstalled
                ? isEn
                  ? 'Installed as standalone app · Auto-updates enabled'
                  : 'Installée en application autonome · Mises à jour automatiques actives'
                : isEn
                  ? 'Install on your phone or desktop with automatic updates'
                  : 'Installez sur votre téléphone ou PC avec mises à jour automatiques'}
            </p>
          </div>
        </div>

        {isInstalled ? (
          <span
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl"
            style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {isEn ? 'Installed' : 'Installée'}
          </span>
        ) : (
          <button
            type="button"
            onClick={handleClick}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {isEn ? 'Install EVOLYS' : 'Installer l’application'}
          </button>
        )}
      </div>

      {showHelpModal && (
        <InstallGuideModal
          isEn={isEn}
          isIOS={isIOS}
          onClose={() => setShowHelpModal(false)}
        />
      )}
    </>
  );
};

const InstallGuideModal: React.FC<{
  isEn: boolean;
  isIOS: boolean;
  onClose: () => void;
}> = ({ isEn, isIOS, onClose }) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
    role="dialog"
    aria-modal="true"
  >
    <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl shadow-xl p-6 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <img
            src="/pwa-192x192.png"
            alt="EVOLYS"
            className="w-9 h-9 rounded-xl border border-[var(--border-hairline)] object-contain bg-white"
          />
          <div>
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isEn ? 'Install EVOLYS App' : 'Installer l’application EVOLYS'}
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {isEn ? 'Standalone mode · Auto-updating' : 'Mode autonome · Mises à jour automatiques'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {isIOS ? (
        <ol className="space-y-3 text-xs text-[var(--text-primary)]">
          <li className="flex items-start gap-2.5 p-3 rounded-xl bg-[var(--bg-grouped)]">
            <Share className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
            <span>
              {isEn
                ? '1. Tap the Share button in Safari’s toolbar.'
                : '1. Appuyez sur le bouton Partager dans la barre de Safari.'}
            </span>
          </li>
          <li className="flex items-start gap-2.5 p-3 rounded-xl bg-[var(--bg-grouped)]">
            <PlusSquare className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
            <span>
              {isEn
                ? '2. Select "Add to Home Screen", then tap "Add".'
                : '2. Sélectionnez « Sur l’écran d’accueil », puis appuyez sur « Ajouter ».'}
            </span>
          </li>
        </ol>
      ) : (
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed p-3 rounded-xl bg-[var(--bg-grouped)]">
          {isEn
            ? 'Open your browser menu (⋮ or address bar icon) and select "Install EVOLYS" or "Add to Home screen" to launch EVOLYS as a standalone app with automatic updates.'
            : 'Ouvrez le menu de votre navigateur (⋮ ou icône dans la barre d’adresse) puis choisissez « Installer EVOLYS » ou « Ajouter à l’écran d’accueil » pour l’utiliser comme une application autonome.'}
        </p>
      )}

      <button
        type="button"
        onClick={onClose}
        className="w-full min-h-[42px] text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer"
      >
        {isEn ? 'Got it' : 'Compris'}
      </button>
    </div>
  </div>
);
