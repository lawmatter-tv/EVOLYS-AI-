import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, LogOut, Mail, Send, FileText } from 'lucide-react';
import type { AppLanguage } from '../types';
import { createDraftViaGmail, sendApplicationViaGmail } from '../utils/gmail';
import {
  createOutlookDraft,
  disconnectOutlookAccount,
  fetchOutlookAuthUrl,
  fetchOutlookStatus,
  sendOutlookEmail,
  type OutlookOAuthStatus,
} from '../utils/outlookApi';

interface EmailOAuthConnectionsCardProps {
  language: AppLanguage;
  gmailAccessToken: string | null;
  gmailEmail?: string;
  onConnectGmail: () => Promise<void>;
  onDisconnectGmail: () => void;
}

interface ComposeDraftState {
  provider: 'gmail' | 'outlook';
  to: string;
  subject: string;
  body: string;
}

export const EmailOAuthConnectionsCard: React.FC<EmailOAuthConnectionsCardProps> = ({
  language,
  gmailAccessToken,
  gmailEmail,
  onConnectGmail,
  onDisconnectGmail,
}) => {
  const isEn = language === 'en';
  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [outlookStatus, setOutlookStatus] = useState<OutlookOAuthStatus | null>(null);
  const [outlookLoading, setOutlookLoading] = useState(true);
  const [outlookConnecting, setOutlookConnecting] = useState(false);
  const [outlookError, setOutlookError] = useState<string | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  // Quick compose modal / inline confirmation for drafts & explicitly confirmed sends
  const [compose, setCompose] = useState<ComposeDraftState | null>(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const refreshOutlookStatus = useCallback(async () => {
    setOutlookLoading(true);
    try {
      const data = await fetchOutlookStatus();
      setOutlookStatus(data);
    } catch {
      setOutlookStatus(null);
    } finally {
      setOutlookLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshOutlookStatus();
  }, [refreshOutlookStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.provider !== 'microsoft') return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setOutlookConnecting(false);
        setOutlookError(null);
        setNotice(isEn ? 'Outlook connected successfully.' : 'Compte Outlook connecté.');
        void refreshOutlookStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setOutlookConnecting(false);
        setOutlookError(
          typeof event.data?.error === 'string' && event.data.error
            ? event.data.error
            : isEn
              ? 'Outlook connection failed.'
              : 'Échec de la connexion Outlook.'
        );
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [isEn, refreshOutlookStatus, stopPolling]);

  const handleGmailConnect = async () => {
    setGmailBusy(true);
    setGmailError(null);
    setNotice(null);
    try {
      await onConnectGmail();
      setNotice(isEn ? 'Gmail connected for this session.' : 'Gmail connecté pour cette session.');
    } catch (err) {
      setGmailError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Gmail sign-in was canceled or blocked.'
            : 'Connexion Gmail annulée ou bloquée.'
      );
    } finally {
      setGmailBusy(false);
    }
  };

  const handleOutlookConnect = async () => {
    setOutlookError(null);
    setNotice(null);
    setOutlookConnecting(true);
    try {
      const { url } = await fetchOutlookAuthUrl();
      const popup = window.open(url, 'evolys_outlook_oauth', 'width=600,height=700');
      if (!popup) {
        setOutlookConnecting(false);
        setOutlookError(
          isEn
            ? 'Please allow popups for this site to connect Outlook.'
            : 'Autorisez les fenêtres contextuelles pour connecter Outlook.'
        );
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setOutlookConnecting(false);
        // Re-check status in case a COOP header severed window.opener
        try {
          const st = await fetchOutlookStatus();
          setOutlookStatus(st);
          if (st.connected) {
            setNotice(isEn ? 'Outlook connected successfully.' : 'Compte Outlook connecté.');
          }
        } catch {
          // Ignore transient status polling error
        }
      }, 500);
    } catch (err) {
      setOutlookConnecting(false);
      setOutlookError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Unable to start Outlook connection.'
            : 'Impossible de démarrer la connexion Outlook.'
      );
    }
  };

  const handleOutlookDisconnect = async () => {
    setOutlookError(null);
    setNotice(null);
    try {
      await disconnectOutlookAccount();
      setCompose((prev) => (prev?.provider === 'outlook' ? null : prev));
      setNotice(isEn ? 'Outlook disconnected.' : 'Compte Outlook déconnecté.');
      await refreshOutlookStatus();
    } catch (err) {
      setOutlookError(err instanceof Error ? err.message : 'Déconnexion impossible.');
    }
  };

  const handleCreateDraft = async () => {
    if (!compose) return;
    setActionBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      if (compose.provider === 'gmail') {
        if (!gmailAccessToken) {
          throw new Error(isEn ? 'Reconnect Gmail first.' : 'Veuillez reconnecter Gmail.');
        }
        await createDraftViaGmail({
          accessToken: gmailAccessToken,
          to: compose.to.trim(),
          subject: compose.subject.trim(),
          body: compose.body,
        });
        setNotice(isEn ? 'Draft saved in Gmail.' : 'Brouillon enregistré dans Gmail.');
      } else {
        await createOutlookDraft({
          to: compose.to.trim() || undefined,
          subject: compose.subject.trim(),
          body: compose.body,
        });
        setNotice(isEn ? 'Draft saved in Outlook.' : 'Brouillon enregistré dans Outlook.');
      }
      setCompose(null);
      setConfirmSend(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erreur lors de la création du brouillon.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmedSend = async () => {
    if (!compose) return;
    setActionBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      if (compose.provider === 'gmail') {
        if (!gmailAccessToken) {
          throw new Error(isEn ? 'Reconnect Gmail first.' : 'Veuillez reconnecter Gmail.');
        }
        await sendApplicationViaGmail({
          accessToken: gmailAccessToken,
          to: compose.to.trim(),
          subject: compose.subject.trim(),
          body: compose.body,
        });
        setNotice(isEn ? 'Email sent via Gmail.' : 'E-mail envoyé via Gmail.');
      } else {
        await sendOutlookEmail({
          to: compose.to.trim(),
          subject: compose.subject.trim(),
          body: compose.body,
          confirmed: true,
        });
        setNotice(isEn ? 'Email sent via Outlook.' : 'E-mail envoyé via Outlook.');
      }
      setCompose(null);
      setConfirmSend(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erreur lors de l’envoi.');
    } finally {
      setActionBusy(false);
    }
  };

  const inputClass =
    'w-full min-h-[38px] px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-blue-500/40';
  const runtimeCallbackUri =
    typeof window !== 'undefined' ? `${window.location.origin}/auth/microsoft/callback` : '';

  return (
    <section className="tg-group p-4 sm:p-5 space-y-5">
      <div className="space-y-1">
        <h2 className="text-[14px] sm:text-[15px] font-semibold text-[var(--text-primary)]">
          {isEn ? 'Direct Messaging (Gmail & Outlook)' : 'Messagerie connectée (Gmail & Outlook)'}
        </h2>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          {isEn
            ? 'Prepare drafts or send applications directly from your mailbox. Every email send requires your explicit confirmation.'
            : 'Préparez vos brouillons ou envoyez vos candidatures depuis votre messagerie. Chaque envoi exige votre confirmation explicite.'}
        </p>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/35 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {/* Gmail OAuth Card */}
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[var(--text-secondary)]" />
                <span className="text-sm font-semibold text-[var(--text-primary)]">Gmail</span>
              </div>
              {gmailAccessToken ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {isEn ? 'Connected' : 'Connecté'}
                </span>
              ) : (
                <span className="text-[11px] text-[var(--text-tertiary)]">
                  {isEn ? 'Not connected' : 'Non connecté'}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {gmailAccessToken
                ? gmailEmail || (isEn ? 'Active in-memory session' : 'Session active en mémoire')
                : isEn
                  ? 'Draft and send job emails with your Google account permission. Token stays strictly in memory.'
                  : 'Créez des brouillons et envoyez vos candidatures avec votre autorisation Google. Le jeton reste uniquement en mémoire.'}
            </p>
            {gmailError && (
              <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
                {gmailError}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {gmailAccessToken ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setActionError(null);
                    setConfirmSend(false);
                    setCompose({ provider: 'gmail', to: '', subject: '', body: '' });
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {isEn ? 'Compose' : 'Rédiger'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCompose((prev) => (prev?.provider === 'gmail' ? null : prev));
                    onDisconnectGmail();
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg text-[var(--text-secondary)] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {isEn ? 'Disconnect' : 'Déconnecter'}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={gmailBusy}
                onClick={() => void handleGmailConnect()}
                className="inline-flex items-center gap-2.5 min-h-[40px] px-4 py-2 rounded-lg border border-[#dadce0] dark:border-[var(--border-strong)] bg-white dark:bg-[var(--bg-surface)] text-[#3c4043] dark:text-[var(--text-primary)] hover:bg-[#f8f9fa] dark:hover:bg-[var(--bg-elevated)] text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
              >
                {gmailBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                )}
                <span>{isEn ? 'Sign in with Google' : 'Connecter Gmail (Google)'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Outlook (Microsoft 365) Card */}
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[var(--text-secondary)]" />
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  Outlook / Microsoft 365
                </span>
              </div>
              {outlookLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--text-tertiary)]" />
              ) : outlookStatus?.connected ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {isEn ? 'Connected' : 'Connecté'}
                </span>
              ) : (
                <span className="text-[11px] text-[var(--text-tertiary)]">
                  {outlookStatus?.configured === false
                    ? isEn
                      ? 'Pending server config'
                      : 'Configuration requise'
                    : isEn
                      ? 'Not connected'
                      : 'Non connecté'}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {outlookStatus?.connected
                ? outlookStatus.email || outlookStatus.displayName || (isEn ? 'Connected account' : 'Compte connecté')
                : outlookStatus?.configured === false
                  ? isEn
                    ? 'Add MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET on the server to activate Outlook sign-in.'
                    : 'Renseignez MICROSOFT_CLIENT_ID et MICROSOFT_CLIENT_SECRET côté serveur pour activer Outlook.'
                  : isEn
                    ? 'Connect your Microsoft account to create Outlook drafts and send confirmed applications.'
                    : 'Connectez votre compte Microsoft pour créer des brouillons et envoyer vos candidatures après confirmation.'}
            </p>
            {outlookStatus?.configured === false && runtimeCallbackUri && (
              <p className="text-[11px] text-[var(--text-tertiary)] font-mono break-all">
                Callback : {runtimeCallbackUri}
              </p>
            )}
            {outlookError && (
              <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
                {outlookError}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {outlookStatus?.connected ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setActionError(null);
                    setConfirmSend(false);
                    setCompose({ provider: 'outlook', to: '', subject: '', body: '' });
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {isEn ? 'Compose' : 'Rédiger'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleOutlookDisconnect()}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg text-[var(--text-secondary)] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {isEn ? 'Disconnect' : 'Déconnecter'}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={outlookConnecting || outlookLoading || outlookStatus?.configured === false}
                onClick={() => void handleOutlookConnect()}
                className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-[#0078D4] hover:bg-[#106EBE] disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
              >
                {outlookConnecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {outlookConnecting
                    ? isEn
                      ? 'Connecting...'
                      : 'Connexion...'
                    : isEn
                      ? 'Connect Outlook'
                      : 'Connecter Outlook'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Inline Compose + Explicit Send Confirmation */}
      {compose && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-grouped)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              {compose.provider === 'gmail' ? 'Gmail' : 'Outlook'} ·{' '}
              {isEn ? 'New draft or message' : 'Nouveau brouillon ou message'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setCompose(null);
                setConfirmSend(false);
                setActionError(null);
              }}
              className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {isEn ? 'Close' : 'Fermer'}
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <input
              type="email"
              value={compose.to}
              onChange={(e) => setCompose((c) => (c ? { ...c, to: e.target.value } : c))}
              placeholder={isEn ? 'Recipient email' : 'Adresse du destinataire'}
              className={inputClass}
            />
            <input
              value={compose.subject}
              onChange={(e) => setCompose((c) => (c ? { ...c, subject: e.target.value } : c))}
              placeholder={isEn ? 'Subject' : 'Objet'}
              className={inputClass}
            />
          </div>
          <textarea
            rows={4}
            value={compose.body}
            onChange={(e) => setCompose((c) => (c ? { ...c, body: e.target.value } : c))}
            placeholder={isEn ? 'Message body...' : 'Corps du message...'}
            className={inputClass}
          />

          {actionError && (
            <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
              {actionError}
            </p>
          )}

          {!confirmSend ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={actionBusy || !compose.subject.trim()}
                onClick={() => void handleCreateDraft()}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-50 cursor-pointer"
              >
                {actionBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isEn ? 'Save draft' : 'Enregistrer brouillon'}
              </button>
              <button
                type="button"
                disabled={actionBusy || !compose.to.trim() || !compose.subject.trim()}
                onClick={() => setConfirmSend(true)}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {isEn ? 'Review & Send' : 'Vérifier et envoyer'}
              </button>
            </div>
          ) : (
            <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-3 space-y-2.5">
              <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                {isEn
                  ? `Confirm sending "${compose.subject}" to ${compose.to} via ${compose.provider === 'gmail' ? 'Gmail' : 'Outlook'}?`
                  : `Confirmer l’envoi de « ${compose.subject} » à ${compose.to} via ${compose.provider === 'gmail' ? 'Gmail' : 'Outlook'} ?`}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmSend(false)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Annuler'}
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleConfirmedSend()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white cursor-pointer"
                >
                  {actionBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {isEn ? 'Confirm send' : 'Confirmer l’envoi'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
