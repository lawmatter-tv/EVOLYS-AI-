import React, { useState } from 'react';
import {
  BellRing,
  Building2,
  Camera,
  Check,
  ChevronRight,
  Cloud,
  Copy,
  CreditCard,
  ExternalLink,
  Gift,
  Globe,
  HelpCircle,
  Mail,
  MapPin,
  Moon,
  Palette,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Target,
  Trash2,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AppLanguage, AppThemeMode, UserAccountProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { requestBrowserNotificationPermission } from '../utils/notifications';
import { isAcademySoundMuted, playTapSound, setAcademySoundMuted } from '../utils/soundFx';
import { isUserSubscriptionExpired } from '../utils/api';
import { FIREBASE_CONSOLE_PROVIDERS_URL } from '../firebase';
import { GmailAppConnectCard } from './GmailAppConnectCard';
import { EvolysSquircleIcon } from './EvolysSquircleIcon';
import { EvolysEmblem } from './EvolysEmblem';
import {
  ALL_SEASONAL_EVENTS,
  getCalendarSeasonalEvent,
  SeasonalEventId,
  SeasonalMode,
} from '../utils/seasonalEvents';

interface SettingsViewProps {
  language: AppLanguage;
  onLanguageChange: (lang: AppLanguage) => void;
  themeMode: AppThemeMode;
  onThemeModeChange: (mode: AppThemeMode) => void;
  seasonalMode: SeasonalMode;
  onSeasonalModeChange: (mode: SeasonalMode) => void;
  seasonalPreviewId: SeasonalEventId | null;
  onSeasonalPreviewChange: (id: SeasonalEventId | null) => void;
  targetRole: string;
  onTargetRoleChange: (role: string) => void;
  userLocality: string;
  onUserLocalityChange: (loc: string) => void;
  currentUser: UserAccountProfile | null;
  bearerToken?: string | null;
  onProfileUpdated?: (user: UserAccountProfile) => void;
  gmailConnected: boolean;
  onOpenAccountModal: (tab: 'account' | 'billing') => void;
  onOpenProfileModal?: () => void;
  onOpenBusiness?: () => void;
  onOpenBoutique?: () => void;
  onOpenMissions?: () => void;
  onOpenAdmin?: () => void;
  onOpenApplications: () => void;
  onOpenGuide?: () => void;
  applicationsCount: number;
  historyCount: number;
  onClearLocalData: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  language,
  onLanguageChange,
  themeMode,
  onThemeModeChange,
  seasonalMode,
  onSeasonalModeChange,
  seasonalPreviewId,
  onSeasonalPreviewChange,
  targetRole,
  onTargetRoleChange,
  userLocality,
  onUserLocalityChange,
  currentUser,
  bearerToken,
  onProfileUpdated,
  onOpenAccountModal,
  onOpenProfileModal,
  onOpenBusiness,
  onOpenBoutique,
  onOpenMissions,
  onOpenAdmin,
  onOpenApplications,
  onOpenGuide,
  applicationsCount,
  historyCount,
  onClearLocalData,
}) => {
  const isEn = language === 'en';
  const calendarEvent = getCalendarSeasonalEvent();
  const [confirmClear, setConfirmClear] = useState(false);
  const [showLegalModal, setShowLegalModal] = useState<'privacy' | 'terms' | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [soundMuted, setSoundMuted] = useState<boolean>(() => isAcademySoundMuted());
  const [cloudProviderDisabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('evolys_cloud_provider_disabled') === '1';
    } catch {
      return false;
    }
  });
  const [pushPerm, setPushPerm] = useState<NotificationPermission>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'default'
  );

  const handleCopyEmail = (addr: string) => {
    try {
      void navigator.clipboard.writeText(addr);
      setCopiedEmail(addr);
      setTimeout(() => setCopiedEmail(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const planLabel = currentUser
    ? isUserSubscriptionExpired(currentUser)
      ? isEn
        ? '3-Day Trial Expired'
        : 'Essai expiré'
      : currentUser.plan === 'business' || currentUser.plan === 'premium'
        ? isEn
          ? 'EVOLYS Business ($2.99/mo)'
          : 'Compte Business (2,99 $/m)'
        : currentUser.plan === 'standard'
          ? isEn
            ? 'EVOLYS Personal ($0.99/mo)'
            : 'Forfait Personnel (0,99 $/m)'
          : isEn
            ? '3-Day Free Trial'
            : 'Essai gratuit 3 jours'
    : isEn
      ? 'Guest Mode'
      : 'Session invitée';

  const initials = currentUser
    ? `${currentUser.firstName?.[0] || ''}${currentUser.lastName?.[0] || ''}`.toUpperCase() || 'EV'
    : 'EV';

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Telegram-style Centered Profile Header */}
      <div className="flex flex-col items-center text-center space-y-3 pt-2">
        <div className="relative">
          {currentUser?.photoDataUrl ? (
            <img
              src={currentUser.photoDataUrl}
              alt={currentUser.firstName}
              className="w-20 h-20 rounded-full object-cover shadow-md border border-[var(--border-hairline)]"
            />
          ) : (
            <div className="w-20 h-20 rounded-full bg-gradient-to-br from-[#2AABEE] to-[#007AFF] text-white text-2xl font-bold flex items-center justify-center shadow-md">
              {currentUser ? initials : <UserCheck className="w-8 h-8" />}
            </div>
          )}
          {currentUser && onOpenProfileModal && (
            <button
              type="button"
              onClick={onOpenProfileModal}
              aria-label={isEn ? 'Edit profile photo' : 'Modifier la photo'}
              className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-sm flex items-center justify-center text-[var(--accent-text)] hover:scale-105 transition-transform cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="space-y-0.5">
          <h1 className="text-[22px] font-bold tracking-tight text-[var(--text-primary)]">
            {currentUser
              ? `${currentUser.firstName} ${currentUser.lastName}`.trim()
              : isEn
                ? 'EVOLYS Workspace'
                : 'Compte EVOLYS'}
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)]">
            {currentUser
              ? `${currentUser.email || currentUser.phone} · ${planLabel}`
              : isEn
                ? 'Sign in to sync CVs, drafts & applications'
                : 'Connectez-vous pour synchroniser vos CV et candidatures'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {currentUser && onOpenProfileModal && (
            <button
              type="button"
              onClick={onOpenProfileModal}
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:bg-[var(--bg-elevated)] active:scale-[0.985] rounded-full transition-all cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              {isEn ? 'Edit Profile' : 'Profil & Photo'}
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenAccountModal('account')}
            className="min-h-[34px] px-4 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] hover:opacity-90 active:scale-[0.985] rounded-full transition-all cursor-pointer"
          >
            {currentUser ? (isEn ? 'Manage Account' : 'Gérer le compte') : isEn ? 'Sign In' : 'Créer / Connexion'}
          </button>
          <button
            type="button"
            onClick={() => onOpenAccountModal('billing')}
            className="min-h-[34px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-full transition-all cursor-pointer shadow-xs"
          >
            <CreditCard className="w-3.5 h-3.5" />
            {isEn ? 'Plans' : 'Forfaits'}
          </button>
        </div>
      </div>

      {/* Group 1: Account, Workspace & Cloud */}
      <div className="space-y-1.5">
        <p className="px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
          {isEn ? 'Account & Features' : 'Compte & Services'}
        </p>
        <section className="tg-group divide-y divide-[var(--border-hairline)]">
          {currentUser && (
            <div className="px-4 py-3 min-h-[54px] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <EvolysSquircleIcon variant="cloud" tone="green" size="sm" />
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                    {isEn ? 'Multi-Device Cloud Sync' : 'Synchronisation Cloud'}
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)] truncate">
                    {currentUser.authMethod === 'google'
                      ? isEn
                        ? `Google Cloud · ${currentUser.email || currentUser.phone}`
                        : `Google Cloud · ${currentUser.email || currentUser.phone}`
                      : cloudProviderDisabled && currentUser.isAdmin
                        ? isEn
                          ? 'Enable Email/Password in Firebase Console'
                          : 'Activez E-mail/Mot de passe dans Firebase'
                        : cloudProviderDisabled
                          ? isEn
                            ? 'Connect Google to sync across devices'
                            : 'Connectez Google pour synchroniser'
                          : `${currentUser.email || currentUser.phone}`}
                  </p>
                </div>
              </div>
              {cloudProviderDisabled && currentUser.isAdmin && currentUser.authMethod !== 'google' ? (
                <a
                  href={FIREBASE_CONSOLE_PROVIDERS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-text)] hover:underline shrink-0"
                >
                  <span>{isEn ? 'Firebase' : 'Activer'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : currentUser.authMethod === 'google' || !cloudProviderDisabled ? (
                <span className="text-[13px] font-medium text-[#34C759] dark:text-[#30D158] shrink-0">
                  {isEn ? 'Active' : 'Actif'}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenAccountModal('account')}
                  className="text-xs font-semibold text-[var(--accent-text)] hover:underline shrink-0 cursor-pointer"
                >
                  {isEn ? 'Connect Google' : 'Google'}
                </button>
              )}
            </div>
          )}

          {currentUser && onOpenBusiness && (
            <button type="button" onClick={onOpenBusiness} className="tg-row-btn">
              <div className="flex items-center gap-3.5 min-w-0">
                <EvolysSquircleIcon variant="building" tone="indigo" size="sm" />
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                    {isEn ? 'EVOLYS Business' : 'Espace Business & Agence'}
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)] truncate">
                    {currentUser.plan === 'business' || currentUser.plan === 'premium' || currentUser.isAdmin
                      ? isEn
                        ? 'Multi-client dossiers unlocked'
                        : 'Dossiers multi-clients débloqués'
                      : isEn
                        ? 'Manage client CVs ($2.99/mo)'
                        : 'Service CV multi-clients (2,99 $/m)'}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
            </button>
          )}

          {currentUser && onOpenBoutique && (
            <button type="button" onClick={onOpenBoutique} className="tg-row-btn">
              <div className="flex items-center gap-3.5 min-w-0">
                <EvolysSquircleIcon variant="shop" tone="amber" size="sm" />
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                    {isEn ? 'EVOLYS Boutique' : 'Boutique EVOLYS'}
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)] truncate">
                    {isEn
                      ? 'Templates & digital career packs'
                      : 'Modèles premium et packs carrière'}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
            </button>
          )}

          {currentUser && onOpenMissions && (
            <button type="button" onClick={onOpenMissions} className="tg-row-btn">
              <div className="flex items-center gap-3.5 min-w-0">
                <EvolysSquircleIcon variant="gift" tone="pink" size="sm" />
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                    {isEn ? 'Promo Missions' : 'Missions EVOLYS'}
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)] truncate">
                    {isEn ? '+1 free month available' : '+1 mois offert disponible'}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
            </button>
          )}

          {currentUser?.isAdmin && onOpenAdmin && (
            <button type="button" onClick={onOpenAdmin} className="tg-row-btn">
              <div className="flex items-center gap-3.5 min-w-0">
                <EvolysSquircleIcon variant="shield" tone="blue" size="sm" />
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                    {isEn ? 'Admin Console' : 'Console Administrateur'}
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)] truncate">
                    {isEn ? 'Users, applications & newsletters' : 'Utilisateurs, audits & newsletters'}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
            </button>
          )}

          <button type="button" onClick={onOpenApplications} className="tg-row-btn">
            <div className="flex items-center gap-3.5 min-w-0">
              <EvolysSquircleIcon variant="bookmark" tone="teal" size="sm" />
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                  {isEn ? 'Saved CVs & Applications' : 'Historique CV & Candidatures'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[13px] font-mono-tabular text-[var(--text-secondary)]">
                {historyCount} CV · {applicationsCount}
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)]" />
            </div>
          </button>

          {onOpenGuide && (
            <button type="button" onClick={onOpenGuide} className="tg-row-btn">
              <div className="flex items-center gap-3.5 min-w-0">
                <EvolysSquircleIcon variant="help" tone="purple" size="sm" />
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                    {isEn ? 'EVOLYS Interactive Guide' : 'Tutoriel / Guide EVOLYS'}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
            </button>
          )}
        </section>
      </div>

      {/* Group 2: Notifications & Sounds */}
      <div className="space-y-1.5">
        <p className="px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
          {isEn ? 'Notifications & Audio' : 'Notifications & Sons'}
        </p>
        <section className="tg-group divide-y divide-[var(--border-hairline)]">
          <div className="px-4 py-3 min-h-[54px] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <EvolysSquircleIcon variant="bell" tone="red" size="sm" />
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                  {isEn ? 'Push Notifications' : 'Notifications Push'}
                </p>
                <p className="text-[12px] text-[var(--text-secondary)] truncate">
                  {pushPerm === 'granted'
                    ? isEn
                      ? 'Enabled outside app & offline'
                      : 'Actives hors app & hors ligne'
                    : isEn
                      ? 'Alerts outside app & offline'
                      : 'Alertes même hors app & hors ligne'}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={pushPerm === 'granted'}
              onClick={async () => {
                const res = await requestBrowserNotificationPermission(bearerToken);
                setPushPerm(res);
              }}
              className={`min-h-[32px] px-3.5 py-1 text-xs font-semibold rounded-full transition-all cursor-pointer shrink-0 ${
                pushPerm === 'granted'
                  ? 'bg-[#34C759]/15 text-[#34C759] dark:text-[#30D158]'
                  : 'bg-[var(--accent-soft)] text-[var(--accent-text)] hover:opacity-90 active:scale-[0.98]'
              }`}
            >
              {pushPerm === 'granted' ? (isEn ? 'Active' : 'Activé') : isEn ? 'Enable' : 'Activer'}
            </button>
          </div>

          <div className="px-4 py-3 min-h-[54px] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <EvolysSquircleIcon variant={soundMuted ? 'sound-off' : 'sound'} tone="amber" size="sm" />
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                  {isEn ? 'Interactive Sound Effects' : 'Effets sonores (Formation)'}
                </p>
                <p className="text-[12px] text-[var(--text-secondary)] truncate">
                  {soundMuted
                    ? isEn
                      ? 'Muted'
                      : 'Coupés'
                    : isEn
                      ? 'Audio chimes enabled'
                      : 'Signaux sonores activés'}
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!soundMuted}
              onClick={() => {
                const nextMuted = !soundMuted;
                setSoundMuted(nextMuted);
                setAcademySoundMuted(nextMuted);
                if (!nextMuted) playTapSound();
              }}
              className={`relative w-[48px] h-[28px] rounded-full transition-colors cursor-pointer shrink-0 ${
                !soundMuted ? 'bg-[#34C759] dark:bg-[#30D158]' : 'bg-[var(--border-strong)]'
              }`}
            >
              <span
                className={`block w-[24px] h-[24px] rounded-full bg-white shadow-sm transition-transform duration-150 ${
                  !soundMuted ? 'translate-x-[22px]' : 'translate-x-[2px]'
                }`}
              />
            </button>
          </div>

          <PWAInstallButton variant="card" language={language} />
        </section>
      </div>

      {/* Gmail Connect Card */}
      {currentUser && (
        <div className="space-y-1.5">
          <p className="px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
            {isEn ? 'Gmail Automation' : 'Connexion Gmail'}
          </p>
          <GmailAppConnectCard
            compact
            bearerToken={bearerToken}
            defaultEmail={
              currentUser.gmailAppEmail ||
              (currentUser.email.endsWith('@gmail.com') ? currentUser.email : '')
            }
            onStatusChange={(_conn, _em, updated) => {
              if (updated) onProfileUpdated?.(updated);
            }}
          />
        </div>
      )}

      {/* Group 3: Preferences & Appearance */}
      <div className="space-y-1.5">
        <p className="px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
          {isEn ? 'Preferences & Appearance' : 'Préférences & Apparence'}
        </p>
        <section className="tg-group divide-y divide-[var(--border-hairline)]">
          <div className="px-4 py-3.5 space-y-2">
            <div className="flex items-center gap-2.5">
              <EvolysSquircleIcon variant="target" tone="blue" size="sm" />
              <label
                htmlFor="settings-role"
                className="text-[14px] font-medium text-[var(--text-primary)]"
              >
                {isEn ? 'Target Position' : 'Poste visé'}
              </label>
            </div>
            <input
              id="settings-role"
              type="text"
              value={targetRole}
              onChange={(e) => onTargetRoleChange(e.target.value)}
              placeholder={
                isEn
                  ? 'e.g., Project Manager, Nurse, Accountant...'
                  : 'Ex : Chef de projet, Infirmière, Développeur...'
              }
              className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
            />
          </div>

          <div className="px-4 py-3.5 space-y-2">
            <div className="flex items-center gap-2.5">
              <EvolysSquircleIcon variant="pin" tone="green" size="sm" />
              <label
                htmlFor="settings-locality"
                className="text-[14px] font-medium text-[var(--text-primary)]"
              >
                {isEn ? 'Job Feed Locality' : 'Localité du flux d’offres'}
              </label>
            </div>
            <input
              id="settings-locality"
              type="text"
              value={userLocality}
              onChange={(e) => onUserLocalityChange(e.target.value)}
              placeholder="Mali, Côte d'Ivoire, Sénégal, Burkina Faso, France..."
              className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
            />
            <p className="text-[11px] text-[var(--text-secondary)]">
              {isEn
                ? 'Prioritizes local job portals in your country alongside global offers.'
                : 'Priorise d’abord les sites d’emploi de votre pays selon votre profil.'}
            </p>
          </div>

          <div className="px-4 py-3 min-h-[54px] flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <EvolysSquircleIcon variant="globe" tone="purple" size="sm" />
              <span className="text-[14px] font-medium text-[var(--text-primary)]">
                {isEn ? 'Language' : 'Langue'}
              </span>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-full">
              <button
                type="button"
                onClick={() => onLanguageChange('fr')}
                className={`min-h-[30px] px-3 py-1 text-xs rounded-full transition-all cursor-pointer ${
                  language === 'fr'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs'
                    : 'font-medium text-[var(--text-secondary)]'
                }`}
              >
                Français
              </button>
              <button
                type="button"
                onClick={() => onLanguageChange('en')}
                className={`min-h-[30px] px-3 py-1 text-xs rounded-full transition-all cursor-pointer ${
                  language === 'en'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs'
                    : 'font-medium text-[var(--text-secondary)]'
                }`}
              >
                English
              </button>
            </div>
          </div>

          <div className="px-4 py-3.5 space-y-3">
            <div className="flex items-center gap-3.5">
              <EvolysSquircleIcon variant="appearance" tone="azure" size="sm" />
              <span className="text-[14px] font-medium text-[var(--text-primary)]">
                {isEn ? 'Appearance' : 'Apparence'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  {
                    id: 'light' as const,
                    title: isEn ? 'Day Light' : 'Clair',
                    swatch: '#F2F2F7',
                    icon: Sun,
                  },
                  {
                    id: 'dark' as const,
                    title: isEn ? 'OLED Dark' : 'Sombre OLED',
                    swatch: '#000000',
                    icon: Moon,
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = themeMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onThemeModeChange(opt.id)}
                    className={`min-h-[46px] px-3.5 py-2.5 rounded-[14px] border text-left flex items-center justify-between gap-2 transition-all active:scale-[0.985] cursor-pointer ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-primary)] hover:border-[var(--accent)]/40'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-semibold whitespace-nowrap">
                      <Icon className="w-4 h-4 shrink-0" />
                      {opt.title}
                    </span>
                    <span
                      className="w-4 h-4 rounded-full border border-[var(--border-strong)] shrink-0"
                      style={{ backgroundColor: opt.swatch }}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="px-4 py-3.5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-8 h-8 rounded-[10px] bg-gradient-to-br from-[#F59E0B] to-[#EC4899] flex items-center justify-center text-white shrink-0 shadow-2xs">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="block text-[14px] font-medium text-[var(--text-primary)] truncate">
                    {isEn ? 'Seasonal Icon & Animations' : 'Icône & Animations événementielles'}
                  </span>
                  <span className="block text-[11.5px] text-[var(--text-secondary)]">
                    {seasonalMode === 'off'
                      ? isEn
                        ? 'Disabled — classic EVOLYS icon active'
                        : 'Désactivé — icône EVOLYS classique'
                      : seasonalPreviewId
                        ? isEn
                          ? 'Previewing selected seasonal theme'
                          : 'Aperçu manuel d’un événement activé'
                        : calendarEvent
                          ? isEn
                            ? `Active period: ${calendarEvent.titleEn}`
                            : `Période active : ${calendarEvent.titleFr}`
                          : isEn
                            ? 'Automatic calendar activation during holidays'
                            : 'Activation automatique selon le calendrier des fêtes'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 p-1 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-full shrink-0">
                <button
                  type="button"
                  onClick={() => onSeasonalModeChange('auto')}
                  className={`min-h-[30px] px-3 py-1 text-xs rounded-full transition-all cursor-pointer ${
                    seasonalMode === 'auto'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs'
                      : 'font-medium text-[var(--text-secondary)]'
                  }`}
                >
                  Auto
                </button>
                <button
                  type="button"
                  onClick={() => onSeasonalModeChange('off')}
                  className={`min-h-[30px] px-3 py-1 text-xs rounded-full transition-all cursor-pointer ${
                    seasonalMode === 'off'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs'
                      : 'font-medium text-[var(--text-secondary)]'
                  }`}
                >
                  {isEn ? 'Off' : 'Non'}
                </button>
              </div>
            </div>

            {seasonalMode === 'auto' && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-medium text-[var(--text-tertiary)]">
                    {isEn
                      ? 'Test any seasonal icon & animation right now:'
                      : 'Prévisualiser un événement et son icône :'}
                  </span>
                  {seasonalPreviewId && (
                    <button
                      type="button"
                      onClick={() => onSeasonalPreviewChange(null)}
                      className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {isEn ? 'Back to Auto' : 'Revenir à Auto'}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ALL_SEASONAL_EVENTS.map((ev) => {
                    const isSelected =
                      seasonalPreviewId === ev.id ||
                      (!seasonalPreviewId && calendarEvent?.id === ev.id);
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => {
                          onSeasonalPreviewChange(
                            seasonalPreviewId === ev.id ? null : ev.id
                          );
                        }}
                        className={`min-h-[44px] px-2.5 py-2 rounded-[13px] border text-left flex items-center gap-2 transition-all active:scale-[0.98] cursor-pointer ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-primary)] hover:border-[var(--accent)]/40'
                        }`}
                      >
                        <EvolysEmblem size={24} mood="happy" seasonalEvent={ev} />
                        <span className="min-w-0">
                          <span className="block text-[11.5px] font-semibold leading-tight truncate">
                            {isEn ? ev.shortTagEn : ev.shortTagFr}
                          </span>
                          <span className="block text-[10px] text-[var(--text-tertiary)] truncate">
                            {isEn ? ev.periodLabelEn : ev.periodLabelFr}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Group 4: Support & Legal */}
      <div className="space-y-1.5">
        <p className="px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
          {isEn ? 'Support & Legal' : 'Support & Mentions'}
        </p>
        <section className="tg-group divide-y divide-[var(--border-hairline)]">
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-3.5">
              <EvolysSquircleIcon variant="mail" tone="cyan" size="sm" />
              <div>
                <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                  {isEn ? 'EVOLYS Client Support' : 'Support Client EVOLYS'}
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  evolys.support@icloud.com · artifexoption@gmail.com
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href="mailto:evolys.support@icloud.com?subject=Support%20Client%20EVOLYS"
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold active:scale-[0.985] transition-all"
              >
                <Mail className="w-3.5 h-3.5" />
                {isEn ? 'Contact Support' : 'Écrire au support'}
              </a>
              <button
                type="button"
                onClick={() => handleCopyEmail('evolys.support@icloud.com')}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] active:scale-[0.985] transition-all cursor-pointer"
              >
                {copiedEmail === 'evolys.support@icloud.com' ? (
                  <Check className="w-3.5 h-3.5 text-[#34C759]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedEmail === 'evolys.support@icloud.com'
                  ? isEn
                    ? 'Copied'
                    : 'Copié'
                  : isEn
                    ? 'Copy Email'
                    : 'Copier e-mail'}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowLegalModal('privacy')}
            className="tg-row-btn"
          >
            <span className="text-[14px] font-medium text-[var(--text-primary)]">
              {isEn ? 'Privacy Policy' : 'Politique de confidentialité'}
            </span>
            <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)]" />
          </button>
          <button
            type="button"
            onClick={() => setShowLegalModal('terms')}
            className="tg-row-btn"
          >
            <span className="text-[14px] font-medium text-[var(--text-primary)]">
              {isEn
                ? 'Terms of Use & Anti-Fabrication Charter'
                : 'Conditions d’utilisation & Charte « Rien d’inventé »'}
            </span>
            <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)]" />
          </button>
        </section>
      </div>

      {showLegalModal && (
        <div className="tg-group p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[var(--accent-text)]">
              <ShieldCheck className="w-4 h-4" />
              <h3 className="text-sm font-semibold">
                {showLegalModal === 'privacy'
                  ? isEn
                    ? 'Privacy Policy'
                    : 'Politique de confidentialité'
                  : isEn
                    ? 'EVOLYS Anti-Fabrication Charter'
                    : 'Charte EVOLYS « Rien d’inventé »'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowLegalModal(null)}
              className="min-h-[30px] px-3 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full transition-all cursor-pointer"
            >
              {isEn ? 'Close' : 'Fermer'}
            </button>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {showLegalModal === 'privacy'
              ? isEn
                ? 'Your CV is sent to the AI analysis engine solely to generate your ATS score, line-by-line suggestions, recreated PDF, cover letter, and interview prep. Nothing is published or sold.'
                : 'Votre CV est transmis au moteur d’analyse uniquement pour générer votre score ATS, vos corrections, votre CV recréé, vos lettres et votre préparation d’entretien. Il n’est jamais vendu ni partagé publiquement.'
              : isEn
                ? 'EVOLYS never invents degrees, employers, dates, or fake metrics. All rewritten sentences and cover letters remain strictly faithful to your verified background.'
                : 'EVOLYS s’engage à ne jamais inventer de faux diplômes, d’entreprises fictives, ni de chiffres statistiques imaginaires. Toute reformulation ou recréation reste strictement fidèle au parcours réel du candidat.'}
          </p>
        </div>
      )}

      {/* Group 5: Destructive Clear Action (Telegram iOS centered red row) */}
      <section className="tg-group overflow-hidden">
        {!confirmClear ? (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="w-full min-h-[50px] px-4 py-3 flex items-center justify-center gap-2 text-[14px] font-medium text-[var(--status-err)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            {isEn
              ? 'Reset local history & applications'
              : 'Effacer l’historique local et les candidatures'}
          </button>
        ) : (
          <div
            className="p-4 flex flex-wrap items-center justify-between gap-3"
            style={{ backgroundColor: 'var(--status-err-bg)' }}
          >
            <span className="text-xs font-medium text-[var(--status-err)]">
              {isEn
                ? 'Confirm clearing saved CVs and tracked applications?'
                : 'Confirmer la suppression de l’historique local et des candidatures ?'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearLocalData();
                  setConfirmClear(false);
                }}
                className="min-h-[34px] inline-flex items-center gap-1 px-3.5 py-1 text-xs font-semibold text-white bg-[var(--status-err)] rounded-full transition-all cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                {isEn ? 'Confirm' : 'Confirmer'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[34px] px-3.5 py-1 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] rounded-full transition-all cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Annuler'}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
