import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  CalendarPlus,
  CheckCheck,
  Loader2,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { AppLanguage, SmartNotification } from '../types';
import {
  downloadInterviewIcs,
  requestBrowserNotificationPermission,
} from '../utils/notifications';

interface NotificationsCenterProps {
  language: AppLanguage;
  bearerToken?: string | null;
  notifications: SmartNotification[];
  unreadCount: number;
  onMarkRead: (id?: string, all?: boolean) => Promise<void>;
  onDeleteNotification: (id: string) => Promise<void>;
  onClearAllNotifications: () => Promise<void>;
  onGenerateAiTip: () => Promise<void>;
  onNavigateView: (
    view:
      | 'analysis'
      | 'recreate'
      | 'tools'
      | 'applications'
      | 'drafts'
      | 'academy'
      | 'scholarships'
      | 'freelance'
      | 'missions'
      | 'boutique'
      | 'business'
      | 'settings'
      | 'admin'
  ) => void;
}

export const NotificationsCenter: React.FC<NotificationsCenterProps> = ({
  language,
  bearerToken,
  notifications,
  unreadCount,
  onMarkRead,
  onDeleteNotification,
  onClearAllNotifications,
  onGenerateAiTip,
  onNavigateView,
}) => {
  const isEn = language === 'en';
  const [open, setOpen] = useState(false);
  const [generatingTip, setGeneratingTip] = useState(false);
  const [pushPerm, setPushPerm] = useState<NotificationPermission>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'default'
  );
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPushPerm(Notification.permission);
    }
    const handleOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const handleEnablePush = async () => {
    const perm = await requestBrowserNotificationPermission(bearerToken);
    setPushPerm(perm);
  };

  const handleAiTip = async () => {
    setGeneratingTip(true);
    try {
      await onGenerateAiTip();
    } finally {
      setGeneratingTip(false);
    }
  };

  const categoryBadge = (cat: SmartNotification['category']) => {
    switch (cat) {
      case 'interview':
        return { label: isEn ? 'Interview' : 'Entretien', bg: 'var(--status-ok-bg)', color: 'var(--status-ok)' };
      case 'refusal':
        return { label: isEn ? 'Update' : 'Réponse', bg: 'var(--status-warn-bg)', color: 'var(--status-warn)' };
      case 'newsletter':
        return { label: 'EVOLYS', bg: 'var(--accent-soft)', color: 'var(--accent-text)' };
      case 'coach':
        return { label: isEn ? 'AI Coach' : 'Coach IA', bg: 'var(--accent-soft)', color: 'var(--accent-text)' };
      case 'scholarship':
        return { label: isEn ? 'Scholarship' : 'Bourses', bg: 'var(--accent-soft)', color: 'var(--accent-text)' };
      case 'freelance':
        return { label: 'Freelance', bg: 'var(--status-ok-bg)', color: 'var(--status-ok)' };
      case 'warning':
        return { label: isEn ? 'Account Alert' : 'Avertissement', bg: 'var(--status-err-bg)', color: 'var(--status-err)' };
      default:
        return { label: isEn ? 'Application' : 'Candidature', bg: 'var(--bg-elevated)', color: 'var(--text-primary)' };
    }
  };

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={isEn ? 'Notifications' : 'Notifications intelligentes'}
        className="relative w-9 h-9 inline-flex items-center justify-center rounded-full tg-glass-pill text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-[0.96] transition-all cursor-pointer"
      >
        {unreadCount > 0 ? (
          <BellRing className="w-4 h-4 text-[var(--accent-text)]" />
        ) : (
          <Bell className="w-4 h-4" />
        )}
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[var(--accent)] text-white text-[10px] font-bold font-mono-tabular flex items-center justify-center leading-none">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute right-2 left-2 sm:left-auto sm:right-0 top-16 sm:top-11 sm:w-[400px] max-h-[78vh] flex flex-col tg-glass-sheet border border-[var(--border-hairline)] rounded-[22px] z-50 overflow-hidden animate-evolys-enter">
          <div className="px-4 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 bg-[var(--bg-grouped)]">
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {isEn ? 'Smart AI Alerts' : 'Notifications'}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {unreadCount > 0
                  ? `${unreadCount} ${isEn ? 'unread' : 'non lue(s)'}`
                  : isEn
                    ? 'All caught up · Auto-cleaned every 30d'
                    : 'À jour · Nettoyage auto 30 j'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void onMarkRead(undefined, true)}
                  className="min-h-[30px] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full inline-flex items-center gap-1 cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  {isEn ? 'Read all' : 'Tout lire'}
                </button>
              )}
              {notifications.length > 0 && (
                <button
                  type="button"
                  onClick={() => void onClearAllNotifications()}
                  title={isEn ? 'Delete all notifications' : 'Supprimer toutes les notifications'}
                  className="min-h-[30px] px-2.5 py-1 text-[11px] font-semibold rounded-full inline-flex items-center gap-1 cursor-pointer"
                  style={{ backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {isEn ? 'Clear all' : 'Effacer'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-7 h-7 rounded-full bg-[var(--bg-elevated)] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 bg-transparent">
            <button
              type="button"
              disabled={generatingTip}
              onClick={handleAiTip}
              className="min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.98] rounded-full transition-all disabled:opacity-60 cursor-pointer"
            >
              {generatingTip ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5" />
              )}
              {isEn ? 'Smart AI Tip' : 'Conseil carrière IA'}
            </button>

            {pushPerm === 'default' && (
              <button
                type="button"
                onClick={handleEnablePush}
                className="min-h-[32px] inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] hover:opacity-85 rounded-full transition-all cursor-pointer"
              >
                <BellRing className="w-3 h-3" />
                {isEn ? 'Enable OS Push' : 'Activer alertes Push'}
              </button>
            )}
            {pushPerm === 'granted' && (
              <span
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-full"
                style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }}
              >
                <BellRing className="w-3 h-3" />
                {isEn ? 'Background Push Active' : 'Push hors app actif'}
              </span>
            )}
            {pushPerm === 'denied' && (
              <span
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-medium rounded-full"
                style={{ backgroundColor: 'var(--status-warn-bg)', color: 'var(--status-warn)' }}
                title={
                  isEn
                    ? 'Allow notifications in browser site settings'
                    : 'Autorisez les notifications dans les réglages du navigateur (icône cadenas)'
                }
              >
                {isEn ? 'Blocked in browser settings' : 'Bloquées dans le navigateur'}
              </span>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-secondary)]">
                {isEn
                  ? 'No notifications yet. Apply to jobs or request an AI tip above.'
                  : 'Aucune notification pour le moment. Postulez en 1 clic ou demandez un conseil IA.'}
              </div>
            ) : (
              notifications.map((item) => {
                const badge = categoryBadge(item.category);
                return (
                  <div
                    key={item.id}
                    className={`p-3.5 space-y-1.5 transition-colors ${
                      !item.read ? 'bg-[var(--accent-soft)]/45' : 'bg-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md"
                        style={{ backgroundColor: badge.bg, color: badge.color }}
                      >
                        {badge.label}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono-tabular text-[var(--text-tertiary)]">
                          {new Date(item.createdAt).toLocaleString(isEn ? 'en-US' : 'fr-FR', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onDeleteNotification(item.id);
                          }}
                          title={isEn ? 'Delete notification' : 'Supprimer cette notification'}
                          aria-label={isEn ? 'Delete notification' : 'Supprimer cette notification'}
                          className="min-w-[26px] min-h-[26px] inline-flex items-center justify-center rounded-md text-[var(--text-tertiary)] hover:text-[var(--status-err)] hover:bg-[var(--status-err-bg)] cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (!item.read) void onMarkRead(item.id);
                        if (item.actionView) {
                          onNavigateView(item.actionView);
                          setOpen(false);
                        }
                      }}
                      className="w-full text-left cursor-pointer space-y-1"
                    >
                      <p className="text-xs font-bold text-[var(--text-primary)] leading-snug">
                        {item.title}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-line">
                        {item.body}
                      </p>
                    </button>

                    {item.category === 'interview' && item.meta?.company && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            downloadInterviewIcs({
                              company: item.meta?.company || 'Entreprise',
                              jobTitle: item.meta?.jobTitle || 'Entretien EVOLYS',
                              interviewDate: item.meta?.interviewDate,
                              interviewTime: item.meta?.interviewTime,
                              interviewLocation: item.meta?.interviewLocation,
                              interviewLink: item.meta?.interviewLink,
                              notes: item.body,
                            })
                          }
                          className="min-h-[30px] inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-lg cursor-pointer"
                        >
                          <CalendarPlus className="w-3.5 h-3.5" />
                          {isEn ? 'Add to Calendar (.ics)' : 'Ajouter au calendrier (.ics)'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
