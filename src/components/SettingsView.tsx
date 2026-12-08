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
  ShieldCheck,
  ShoppingBag,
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

interface SettingsViewProps {
  language: AppLanguage;
  onLanguageChange: (lang: AppLanguage) => void;
  themeMode: AppThemeMode;
  onThemeModeChange: (mode: AppThemeMode) => void;
  targetRole: string;
  onTargetRoleChange: (role: string) => void;
  userLocality: string;
  onUserLocalityChange: (loc: string) => void;
  currentUser: UserAccountProfile | null;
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
  targetRole,
  onTargetRoleChange,
  userLocality,
  onUserLocalityChange,
  currentUser,
  gmailConnected,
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
        ? '3-Day Trial Expired (Subscribe to continue)'
        : 'Essai gratuit expiré (Abonnement requis)'
      : currentUser.plan === 'business' || currentUser.plan === 'premium'
        ? isEn
          ? 'EVOLYS Business ($2.99/mo)'
          : 'Compte Business (2,99 $/mois)'
        : currentUser.plan === 'standard'
          ? isEn
            ? 'EVOLYS Personal ($0.99/mo)'
            : 'Forfait Personnel (0,99 $/mois)'
          : isEn
            ? '3-Day Free Trial'
            : 'Essai gratuit 3 jours'
    : isEn
      ? 'Guest (Sign in to save)'
      : 'Invité (Connectez-vous pour sauvegarder)';

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--text-primary)]">
          {isEn ? 'Settings' : 'Réglages'}
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          EVOLYS · {isEn ? 'Employability & CV Studio' : 'Employabilité & Atelier CV'}
        </p>
      </div>

      {/* Account, Plan & Cloud Sync */}
      <section className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl divide-y divide-[var(--border-hairline)] overflow-hidden">
        <div className="p-4 sm:px-6 min-h-[64px] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {currentUser?.photoDataUrl ? (
              <img
                src={currentUser.photoDataUrl}
                alt={currentUser.firstName}
                className="w-11 h-11 rounded-2xl object-cover border-2 border-[var(--border-strong)] shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                <UserCheck className="w-5 h-5" />
              </div>
            )}
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {currentUser
                  ? `${currentUser.firstName} ${currentUser.lastName}`
                  : isEn
                    ? 'EVOLYS Client Account'
                    : 'Compte client EVOLYS'}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {currentUser
                  ? `${currentUser.email || currentUser.phone} · ${planLabel}`
                  : planLabel}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {currentUser && onOpenProfileModal && (
              <button
                type="button"
                onClick={onOpenProfileModal}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-grouped)] border-2 border-b-4 border-[var(--border-strong)] hover:border-[var(--accent)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                {isEn ? 'Edit Profile & Photo' : 'Profil & Photo'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenAccountModal('account')}
              className="min-h-[38px] px-3.5 py-1.5 text-xs font-bold text-[var(--accent-text)] bg-[var(--accent-soft)] border-2 border-b-4 border-[var(--accent)]/40 hover:border-[var(--accent)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              {currentUser ? (isEn ? 'Account' : 'Gérer le compte') : isEn ? 'Sign In' : 'Créer / Connexion'}
            </button>
            <button
              type="button"
              onClick={() => onOpenAccountModal('billing')}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" />
              {isEn ? 'Plans' : 'Forfaits'}
            </button>
          </div>
        </div>

        {currentUser && (
          <div className="p-4 sm:px-6 min-h-[56px] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                <Cloud className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Multi-Device Cloud Sync' : 'Synchronisation Cloud multi-appareils'}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {cloudProviderDisabled
                    ? isEn
                      ? 'Enable Email/Password sign-in in Firebase Console to sync seamlessly across all devices.'
                      : 'Activez « E-mail / Mot de passe » dans Firebase Console pour synchroniser vos comptes sur tous vos appareils.'
                    : isEn
                      ? `Synced for ${currentUser.email || currentUser.phone} (CVs, Applications, Academy & Plan)`
                      : `Synchronisé sur ${currentUser.email || currentUser.phone} (CV, Candidatures, Formation & Forfait)`}
                </p>
              </div>
            </div>
            {cloudProviderDisabled ? (
              <a
                href={FIREBASE_CONSOLE_PROVIDERS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-bold hover:underline shrink-0"
              >
                <span>{isEn ? 'Firebase Providers' : 'Activer sur Firebase'}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              <span className="text-xs font-bold text-[var(--accent-text)]">
                {isEn ? 'Active' : 'Actif'}
              </span>
            )}
          </div>
        )}

        {currentUser && onOpenBusiness && (
          <button
            type="button"
            onClick={onOpenBusiness}
            className="w-full p-4 sm:px-6 min-h-[56px] flex items-center justify-between gap-4 text-left hover:bg-[var(--bg-grouped)] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Business & Agency Workspace ($2.99/mo)' : 'Espace Business & Agence (2,99 $/mois)'}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {currentUser.plan === 'business' || currentUser.plan === 'premium' || currentUser.isAdmin
                    ? isEn
                      ? 'Multi-client CV dossiers, recreation & PDF exports unlocked'
                      : 'Dossiers CV multi-clients, recréation & exports PDF débloqués'
                    : isEn
                      ? 'Upgrade to create and manage CVs for multiple clients'
                      : 'Activez le compte Business pour créer des CV pour vos clients'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
          </button>
        )}

        {currentUser && onOpenBoutique && (
          <button
            type="button"
            onClick={onOpenBoutique}
            className="w-full p-4 sm:px-6 min-h-[56px] flex items-center justify-between gap-4 text-left hover:bg-[var(--bg-grouped)] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                <ShoppingBag className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {isEn ? 'EVOLYS Boutique' : 'Boutique EVOLYS'}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {isEn
                    ? 'Templates, career packs & digital resources'
                    : 'Modèles premium, packs carrière et ressources numériques'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
          </button>
        )}

        {currentUser && onOpenMissions && (
          <button
            type="button"
            onClick={onOpenMissions}
            className="w-full p-4 sm:px-6 min-h-[56px] flex items-center justify-between gap-4 text-left hover:bg-[var(--bg-grouped)] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                <Gift className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Promo Missions (+1 Free Month)' : 'Missions EVOLYS (+1 mois gratuit)'}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {isEn
                    ? 'Earn free subscription months by completing community actions'
                    : 'Gagnez des mois d’abonnement offerts via nos missions rapides'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
          </button>
        )}

        {currentUser?.isAdmin && onOpenAdmin && (
          <button
            type="button"
            onClick={onOpenAdmin}
            className="w-full p-4 sm:px-6 min-h-[56px] flex items-center justify-between gap-4 text-left hover:bg-[var(--bg-grouped)] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {isEn ? 'EVOLYS Admin Console' : 'Console Administrateur EVOLYS'}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {isEn
                    ? 'Users, real-time applications & newsletters'
                    : 'Mes utilisateurs, candidatures temps réel & newsletters'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
          </button>
        )}

        <div className="p-4 sm:px-6 min-h-[56px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
              <BellRing className="w-4 h-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {isEn ? 'Push Notifications' : 'Notifications Push (Alertes entretien & IA)'}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {pushPerm === 'granted'
                  ? isEn
                    ? 'Enabled on this device'
                    : 'Activées sur cet appareil'
                  : isEn
                    ? 'Receive instant interview & application alerts'
                    : 'Recevez vos alertes d’entretien et conseils carrière'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={pushPerm === 'granted'}
            onClick={async () => {
              const res = await requestBrowserNotificationPermission();
              setPushPerm(res);
            }}
            className="min-h-[36px] px-3 py-1.5 text-xs font-bold rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] border-2 border-b-4 border-[var(--accent)]/40 hover:border-[var(--accent)] active:border-b-2 active:translate-y-[1px] transition-all disabled:opacity-60 cursor-pointer"
          >
            {pushPerm === 'granted' ? (isEn ? 'Active' : 'Actif') : isEn ? 'Enable' : 'Activer'}
          </button>
        </div>

        <div className="p-4 sm:px-6 min-h-[56px] flex items-center justify-between gap-4">
          <div>
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn ? 'Gmail Application Sending' : 'Envoi direct Gmail'}
            </p>
            <p className="text-sm font-semibold text-[var(--text-primary)] mt-0.5">
              {gmailConnected
                ? isEn
                  ? 'Connected in session'
                  : 'Connecté pour cette session'
                : isEn
                  ? 'Not connected'
                  : 'Non connecté'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenAccountModal('account')}
            className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
          >
            {gmailConnected ? (isEn ? 'Active' : 'Actif') : isEn ? 'Connect' : 'Connecter'}
          </button>
        </div>

        <div className="p-4 sm:px-6 min-h-[56px] flex items-center justify-between gap-4">
          <div>
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn ? 'Saved CV Audits' : 'CV analysés en mémoire'}
            </p>
            <p className="text-sm font-mono-tabular font-semibold text-[var(--text-primary)] mt-0.5">
              {historyCount}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenApplications}
            className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
          >
            {isEn ? `Applications (${applicationsCount})` : `Candidatures (${applicationsCount})`}
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <PWAInstallButton variant="card" language={language} />

        {onOpenGuide && (
          <button
            type="button"
            onClick={onOpenGuide}
            className="w-full p-4 sm:px-6 min-h-[56px] flex items-center justify-between gap-4 text-left hover:bg-[var(--bg-grouped)] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                <HelpCircle className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {isEn ? 'EVOLYS Interactive Guide' : 'Tutoriel / Guide EVOLYS'}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {isEn
                    ? 'Review how to audit, recreate & apply step by step'
                    : 'Revoir pas à pas comment analyser, recréer et postuler'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
          </button>
        )}
      </section>

      {/* Role, Locality & Language */}
      <section className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl divide-y divide-[var(--border-hairline)] overflow-hidden">
        <div className="p-4 sm:px-6 space-y-2">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-[var(--accent-text)]" />
            <label
              htmlFor="settings-role"
              className="text-sm font-semibold text-[var(--text-primary)]"
            >
              {isEn ? 'Target position' : 'Quel poste visez-vous ?'}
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
            className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
          />
        </div>

        <div className="p-4 sm:px-6 space-y-2">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[var(--accent-text)]" />
            <label
              htmlFor="settings-locality"
              className="text-sm font-semibold text-[var(--text-primary)]"
            >
              {isEn ? 'Job Feed Locality' : 'Localité du flux d’offres d’emploi'}
            </label>
          </div>
          <input
            id="settings-locality"
            type="text"
            value={userLocality}
            onChange={(e) => onUserLocalityChange(e.target.value)}
            placeholder="Mali, Côte d'Ivoire, Sénégal, Burkina Faso, France..."
            className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
          />
          <p className="text-[11px] text-[var(--text-secondary)]">
            {isEn
              ? 'Prioritizes local job portals in your country first (e.g. MaliPages, ANPE Mali, Jobivoire, Educarriere, Emploi.sn) alongside global offers.'
              : 'Priorise d’abord les sites d’emploi de votre pays (ex. Mali : MaliPages, ANPE Mali, Emploi.ml ; CI : Jobivoire, Educarriere) selon votre profil.'}
          </p>
        </div>

        <div className="p-4 sm:px-6 min-h-[60px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[var(--accent-text)]" />
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              {isEn ? 'Language' : 'Langue'}
            </span>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[var(--bg-elevated)] border-2 border-[var(--border-strong)] rounded-xl">
            <button
              type="button"
              onClick={() => onLanguageChange('fr')}
              className={`min-h-[36px] px-3 py-1 text-xs rounded-lg transition-all cursor-pointer ${
                language === 'fr'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-bold border border-b-2 border-[var(--border-strong)]'
                  : 'font-semibold text-[var(--text-secondary)]'
              }`}
            >
              Français
            </button>
            <button
              type="button"
              onClick={() => onLanguageChange('en')}
              className={`min-h-[36px] px-3 py-1 text-xs rounded-lg transition-all cursor-pointer ${
                language === 'en'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-bold border border-b-2 border-[var(--border-strong)]'
                  : 'font-semibold text-[var(--text-secondary)]'
              }`}
            >
              English
            </button>
          </div>
        </div>

        {/* 2-Mode Appearance Selector: Clair / Sombre */}
        <div className="p-4 sm:px-6 space-y-3">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[var(--accent-text)]" />
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              {isEn ? 'Display Theme' : 'Mode d’affichage'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                {
                  id: 'light' as const,
                  title: isEn ? 'Light Mode' : 'Mode Clair',
                  swatch: '#f5f7f6',
                  icon: Sun,
                },
                {
                  id: 'dark' as const,
                  title: isEn ? 'Dark Mode' : 'Mode Sombre',
                  swatch: '#0d110f',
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
                  className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border-2 border-b-4 text-left flex items-center justify-between gap-2.5 transition-all active:border-b-2 active:translate-y-[1px] cursor-pointer ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50 text-[var(--accent-text)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-grouped)] text-[var(--text-primary)] hover:border-[var(--accent)]/60'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 text-xs font-bold whitespace-nowrap">
                    <Icon className="w-4 h-4 shrink-0" />
                    {opt.title}
                  </span>
                  <span
                    className="w-4 h-4 rounded-full border-2 border-[var(--border-strong)] shrink-0"
                    style={{ backgroundColor: opt.swatch }}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Sound Effects Toggle */}
        <div className="p-4 sm:px-6 min-h-[60px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
              {soundMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </div>
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {isEn ? 'Interactive Sound Effects' : 'Effets sonores (Formation & Défis)'}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {soundMuted
                  ? isEn
                    ? 'Sounds are currently muted'
                    : 'Les sons d’interaction sont coupés'
                  : isEn
                    ? 'Chimes and audio feedback enabled during lessons'
                    : 'Signaux sonores activés pendant les leçons et quiz'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const nextMuted = !soundMuted;
              setSoundMuted(nextMuted);
              setAcademySoundMuted(nextMuted);
              if (!nextMuted) playTapSound();
            }}
            className={`min-h-[36px] px-3.5 py-1.5 text-xs font-bold rounded-xl border-2 border-b-4 active:border-b-2 active:translate-y-[1px] transition-all cursor-pointer ${
              soundMuted
                ? 'bg-[var(--bg-grouped)] border-[var(--border-strong)] text-[var(--text-secondary)]'
                : 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent-text)]'
            }`}
          >
            {soundMuted ? (isEn ? 'Muted' : 'Désactivé') : isEn ? 'Active' : 'Activé'}
          </button>
        </div>
      </section>

      {/* Support Client EVOLYS & Contacts Officiels */}
      <section className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-4 sm:px-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              {isEn ? 'EVOLYS Client Support' : 'Support Client EVOLYS'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn
                ? 'Need help with your account, billing or applications?'
                : 'Une question sur votre compte, un paiement Paystack ou une candidature ?'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-2xl bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
              {isEn ? 'Official Support' : 'Support Client Officiel'}
            </p>
            <p className="text-xs font-mono-tabular font-semibold text-[var(--text-primary)] break-all">
              evolys.support@icloud.com
            </p>
            <div className="flex items-center gap-2 pt-1">
              <a
                href="mailto:evolys.support@icloud.com?subject=Support%20Client%20EVOLYS"
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[var(--accent)] text-white text-xs font-bold hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] transition-all"
              >
                <Mail className="w-3.5 h-3.5" />
                {isEn ? 'Contact' : 'Écrire au support'}
              </a>
              <button
                type="button"
                onClick={() => handleCopyEmail('evolys.support@icloud.com')}
                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] text-xs font-bold text-[var(--text-primary)] transition-all cursor-pointer"
              >
                {copiedEmail === 'evolys.support@icloud.com' ? (
                  <Check className="w-3.5 h-3.5 text-[var(--status-ok)]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedEmail === 'evolys.support@icloud.com' ? (isEn ? 'Copied' : 'Copié') : isEn ? 'Copy' : 'Copier'}
              </button>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              {isEn ? 'Application Dispatch Address' : 'Adresse d’envoi des candidatures'}
            </p>
            <p className="text-xs font-mono-tabular font-semibold text-[var(--text-primary)] break-all">
              artifexoption@gmail.com
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {isEn
                ? 'Used by EVOLYS when forwarding your official candidate dossier to employers.'
                : 'Utilisée par EVOLYS pour transmettre votre dossier officiel aux recruteurs.'}
            </p>
          </div>
        </div>
      </section>

      {/* Legal & Charter */}
      <section className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl divide-y divide-[var(--border-hairline)] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowLegalModal('privacy')}
          className="w-full min-h-[52px] p-4 sm:px-6 flex items-center justify-between text-left hover:bg-[var(--bg-grouped)] transition-colors cursor-pointer"
        >
          <span className="text-sm font-medium text-[var(--text-primary)]">
            {isEn ? 'Privacy Policy' : 'Politique de confidentialité'}
          </span>
          <ChevronRight className="w-4 h-4 text-[var(--text-secondary)]" />
        </button>
        <button
          type="button"
          onClick={() => setShowLegalModal('terms')}
          className="w-full min-h-[52px] p-4 sm:px-6 flex items-center justify-between text-left hover:bg-[var(--bg-grouped)] transition-colors cursor-pointer"
        >
          <span className="text-sm font-medium text-[var(--text-primary)]">
            {isEn
              ? 'Terms of Use & Anti-Fabrication Charter'
              : 'Conditions d’utilisation & Charte « Rien d’inventé »'}
          </span>
          <ChevronRight className="w-4 h-4 text-[var(--text-secondary)]" />
        </button>
      </section>

      {showLegalModal && (
        <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-6 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[var(--accent-text)]">
              <ShieldCheck className="w-4 h-4" />
              <h3 className="text-sm font-bold">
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
              className="min-h-[36px] px-3 text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-grouped)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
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

      {/* Clear Local Data */}
      <div className="pt-2">
        {!confirmClear ? (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold bg-[var(--bg-surface)] border-2 border-b-4 rounded-xl transition-all active:border-b-2 active:translate-y-[1px] cursor-pointer"
            style={{ color: 'var(--status-err)', borderColor: 'var(--status-err)' }}
          >
            <Trash2 className="w-3.5 h-3.5" />
            {isEn
              ? 'Reset local history & applications'
              : 'Effacer l’historique local et les candidatures'}
          </button>
        ) : (
          <div
            className="p-4 border-2 border-b-4 rounded-2xl flex flex-wrap items-center justify-between gap-3"
            style={{
              backgroundColor: 'var(--status-err-bg)',
              borderColor: 'var(--status-err)',
            }}
          >
            <span className="text-xs font-medium" style={{ color: 'var(--status-err)' }}>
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
                className="min-h-[38px] inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-bold text-white border-2 border-b-4 active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
                style={{ backgroundColor: 'var(--status-err)', borderColor: 'var(--status-err)' }}
              >
                <Check className="w-3.5 h-3.5" />
                {isEn ? 'Confirm' : 'Confirmer'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[38px] px-3 py-1.5 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Annuler'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
