import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Loader2,
  Mail,
  Trash2,
} from 'lucide-react';
import {
  disconnectUserGmailConfigRequest,
  fetchUserGmailConfigRequest,
  saveUserGmailConfigRequest,
} from '../utils/api';
import { UserAccountProfile } from '../types';

interface GmailAppConnectCardProps {
  bearerToken: string | null | undefined;
  defaultEmail?: string;
  onStatusChange?: (connected: boolean, email: string, updatedUser?: UserAccountProfile) => void;
  compact?: boolean;
}

export const GmailAppConnectCard: React.FC<GmailAppConnectCardProps> = ({
  bearerToken,
  defaultEmail = '',
  onStatusChange,
  compact = false,
}) => {
  const [connected, setConnected] = useState(false);
  const [gmailEmail, setGmailEmail] = useState(defaultEmail);
  const [appPassword, setAppPassword] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [guideOpen, setGuideOpen] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!bearerToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    fetchUserGmailConfigRequest(bearerToken)
      .then((res) => {
        setConnected(Boolean(res.connected));
        if (res.gmailEmail) {
          setGmailEmail(res.gmailEmail);
        } else if (defaultEmail && !gmailEmail) {
          setGmailEmail(defaultEmail);
        }
        onStatusChange?.(Boolean(res.connected), res.gmailEmail || '');
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [bearerToken]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await saveUserGmailConfigRequest(bearerToken, {
        gmailEmail: gmailEmail.trim(),
        appPassword: appPassword.trim(),
      });
      setConnected(true);
      setGmailEmail(res.gmailEmail);
      setAppPassword('');
      setGuideOpen(false);
      setSuccessMsg(
        `Gmail connecté (${res.gmailEmail}) ! L’IA peut maintenant préparer vos brouillons directement dans votre boîte Gmail.`
      );
      onStatusChange?.(true, res.gmailEmail, res.user);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible de vérifier cette clé d’application Google.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDisconnect = async () => {
    setRemoving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await disconnectUserGmailConfigRequest(bearerToken);
      setConnected(false);
      setSuccessMsg('Connexion Gmail déconnectée.');
      onStatusChange?.(false, '');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Échec de déconnexion.');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div
      className={`bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl ${
        compact ? 'p-4' : 'p-4 sm:p-6'
      } space-y-4`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                Connecter mon Gmail (Clé d’application Google)
              </h2>
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--text-secondary)]" />
              ) : connected ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[11px] font-bold text-[var(--accent-text)]">
                  <CheckCircle2 className="w-3 h-3" />
                  Connecté ({gmailEmail})
                </span>
              ) : (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-xl bg-[var(--bg-grouped)] border border-[var(--border-strong)] text-[11px] font-semibold text-[var(--text-secondary)]">
                  Non connecté
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Renseignez votre adresse Gmail et votre clé d’application à 16 lettres pour que l’IA prépare vos brouillons de candidature directement dans votre dossier <strong>Gmail &rarr; Brouillons</strong> (sans jamais envoyer sans votre accord).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setGuideOpen((v) => !v)}
          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-grouped)] border border-[var(--border-strong)] text-xs font-bold text-[var(--text-primary)] shrink-0 cursor-pointer"
        >
          <HelpCircle className="w-3.5 h-3.5 text-[var(--accent-text)]" />
          <span>Guide étape par étape</span>
          {guideOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {guideOpen && (
        <div className="rounded-2xl bg-[var(--bg-grouped)] border border-[var(--border-strong)] p-4 space-y-3 text-xs">
          <p className="font-bold text-[var(--text-primary)]">
            Comment obtenir votre clé d’application Google en 2 minutes :
          </p>
          <ol className="space-y-2.5 text-[var(--text-secondary)]">
            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <div className="space-y-1">
                <p className="text-[var(--text-primary)] font-semibold">
                  Activez la « Validation en 2 étapes » sur votre compte Google
                </p>
                <p>
                  Si ce n’est pas encore activé, Google n’affiche pas le menu des clés d’application.
                </p>
                <a
                  href="https://myaccount.google.com/security"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--accent-text)] font-bold hover:underline"
                >
                  Ouvrir Sécurité Google
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </li>

            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <div className="space-y-1">
                <p className="text-[var(--text-primary)] font-semibold">
                  Ouvrez la page « Mots de passe des applications »
                </p>
                <p>
                  Connectez-vous à votre compte Gmail, donnez un nom (ex : <code className="font-bold">EVOLYS</code>) et cliquez sur <strong>Créer</strong>.
                </p>
                <a
                  href="https://myaccount.google.com/apppasswords"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent-text)] font-bold"
                >
                  Créer ma clé d’application Google
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </li>

            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                3
              </span>
              <div>
                <p className="text-[var(--text-primary)] font-semibold">
                  Copiez le code à 16 lettres et collez-le ci-dessous
                </p>
                <p>
                  Exemple : <code className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] font-mono">abcd efgh ijkl mnop</code>. Votre clé est chiffrée sur le serveur et jamais réaffichée.
                </p>
              </div>
            </li>
          </ol>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl bg-[var(--status-err)]/10 border border-[var(--status-err)]/40 px-3.5 py-2.5 text-xs font-semibold text-[var(--status-err)]">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 px-3.5 py-2.5 text-xs font-semibold text-[var(--accent-text)]">
          {successMsg}
        </div>
      )}

      <form onSubmit={(e) => void handleSave(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
        <div className="sm:col-span-5">
          <label className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1">
            Votre adresse Gmail
          </label>
          <input
            type="email"
            required
            value={gmailEmail}
            onChange={(e) => setGmailEmail(e.target.value)}
            placeholder="prenom.nom@gmail.com"
            className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--bg-grouped)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
          />
        </div>

        <div className="sm:col-span-4">
          <label className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1">
            Clé d’application Google (16 lettres)
          </label>
          <div className="relative">
            <input
              type={showKey ? 'text' : 'password'}
              required={!connected}
              value={appPassword}
              onChange={(e) => setAppPassword(e.target.value)}
              placeholder={connected ? '•••••••••••• (connecté)' : 'abcd efgh ijkl mnop'}
              className="w-full min-h-[42px] pl-3 pr-9 rounded-xl bg-[var(--bg-grouped)] border border-[var(--border-strong)] text-xs font-mono text-[var(--text-primary)]"
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Afficher ou masquer la clé"
            >
              {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="sm:col-span-3 flex items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] text-white text-xs font-bold active:border-b-2 active:translate-y-[1px] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
            <span>{saving ? 'Vérification...' : connected ? 'Mettre à jour' : 'Connecter Gmail'}</span>
          </button>

          {connected && (
            <button
              type="button"
              disabled={removing}
              onClick={() => void handleDisconnect()}
              title="Déconnecter Gmail"
              className="min-h-[42px] px-3 rounded-xl bg-[var(--bg-grouped)] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--status-err)] cursor-pointer"
            >
              {removing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
