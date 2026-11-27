import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { AppLanguage } from '../types';

export const OfflineIndicator: React.FC<{ language: AppLanguage }> = ({ language }) => {
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const isEn = language === 'en';

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="status"
      className="sticky top-14 sm:top-16 z-20 px-4 py-2 text-xs font-semibold flex items-center justify-center gap-2 border-b-2 border-[var(--border-strong)]"
      style={{
        backgroundColor: 'var(--status-warn-bg)',
        color: 'var(--status-warn)',
      }}
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>
        {isEn
          ? 'Offline mode — your saved CVs remain readable; AI analysis resumes when online.'
          : 'Mode hors ligne — vos CV sauvegardés restent accessibles ; l’analyse IA reprendra dès le retour du réseau.'}
      </span>
    </div>
  );
};
