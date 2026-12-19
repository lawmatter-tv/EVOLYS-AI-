import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  Send,
  Trash2,
  Webhook,
} from 'lucide-react';
import type { AppLanguage } from '../../types';
import {
  createOrgApiKey,
  createOrgWebhook,
  deleteOrgWebhook,
  listOrgApiKeys,
  listOrgWebhooks,
  revokeOrgApiKey,
  testOrgWebhook,
  updateOrgWebhook,
  type ApiKeyScope,
  type PublicApiKey,
  type PublicWebhook,
  type WebhookEventName,
} from '../../utils/integrationsApi';

interface OrgIntegrationsViewProps {
  orgId: string;
  language: AppLanguage;
  bearerToken?: string | null;
}

const SCOPE_LABELS: Record<ApiKeyScope, { fr: string; en: string }> = {
  'jobs:read': { fr: 'Lecture des offres', en: 'Read jobs' },
  'applications:read': { fr: 'Lecture des candidatures', en: 'Read applications' },
  'ats:analytics_read': { fr: 'Statistiques ATS', en: 'ATS analytics' },
};

const EVENT_LABELS: Record<WebhookEventName, { fr: string; en: string }> = {
  'job.published': { fr: 'Offre publiée', en: 'Job published' },
  'application.created': { fr: 'Nouvelle candidature', en: 'Application created' },
  'application.stage_changed': { fr: 'Changement d’étape', en: 'Stage changed' },
  'interview.scheduled': { fr: 'Entretien planifié', en: 'Interview scheduled' },
};

const ALL_SCOPES: ApiKeyScope[] = ['jobs:read', 'applications:read', 'ats:analytics_read'];
const ALL_EVENTS: WebhookEventName[] = [
  'job.published',
  'application.created',
  'application.stage_changed',
  'interview.scheduled',
];

function formatDate(iso: string | undefined, isEn: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const OrgIntegrationsView: React.FC<OrgIntegrationsViewProps> = ({
  orgId,
  language,
  bearerToken,
}) => {
  const isEn = language === 'en';
  const [loading, setLoading] = useState(true);
  const [apiKeys, setApiKeys] = useState<PublicApiKey[]>([]);
  const [webhooks, setWebhooks] = useState<PublicWebhook[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // API key form
  const [keyLabel, setKeyLabel] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<ApiKeyScope[]>(['jobs:read']);
  const [creatingKey, setCreatingKey] = useState(false);
  const [newPlaintextKey, setNewPlaintextKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Webhook form
  const [hookLabel, setHookLabel] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<WebhookEventName[]>(['application.created']);
  const [creatingHook, setCreatingHook] = useState(false);
  const [newSigningSecret, setNewSigningSecret] = useState<string | null>(null);
  const [testingHookId, setTestingHookId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [kRes, wRes] = await Promise.all([
        listOrgApiKeys(orgId, bearerToken),
        listOrgWebhooks(orgId, bearerToken),
      ]);
      setApiKeys(kRes.apiKeys);
      setWebhooks(wRes.webhooks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement.');
    } finally {
      setLoading(false);
    }
  }, [orgId, bearerToken]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const toggleScope = (scope: ApiKeyScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope)
        ? prev.length > 1
          ? prev.filter((s) => s !== scope)
          : prev
        : [...prev, scope]
    );
  };

  const toggleEvent = (ev: WebhookEventName) => {
    setSelectedEvents((prev) =>
      prev.includes(ev)
        ? prev.length > 1
          ? prev.filter((e) => e !== ev)
          : prev
        : [...prev, ev]
    );
  };

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyLabel.trim()) return;
    setError(null);
    setNotice(null);
    setNewPlaintextKey(null);
    setCreatingKey(true);
    try {
      const res = await createOrgApiKey(
        orgId,
        { label: keyLabel.trim(), scopes: selectedScopes },
        bearerToken
      );
      setNewPlaintextKey(res.plaintextKey);
      setKeyLabel('');
      setApiKeys((prev) => [res.apiKey, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Création impossible.');
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    setError(null);
    try {
      await revokeOrgApiKey(orgId, keyId, bearerToken);
      setApiKeys((prev) =>
        prev.map((k) => (k.id === keyId ? { ...k, status: 'revoked' } : k))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Révocation impossible.');
    }
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hookLabel.trim() || !hookUrl.trim()) return;
    setError(null);
    setNotice(null);
    setNewSigningSecret(null);
    setCreatingHook(true);
    try {
      const res = await createOrgWebhook(
        orgId,
        { label: hookLabel.trim(), url: hookUrl.trim(), events: selectedEvents },
        bearerToken
      );
      setNewSigningSecret(res.signingSecret);
      setHookLabel('');
      setHookUrl('');
      setWebhooks((prev) => [res.webhook, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Création impossible.');
    } finally {
      setCreatingHook(false);
    }
  };

  const handleToggleWebhook = async (hook: PublicWebhook) => {
    setError(null);
    try {
      const res = await updateOrgWebhook(
        orgId,
        hook.id,
        { active: !hook.active },
        bearerToken
      );
      setWebhooks((prev) => prev.map((w) => (w.id === hook.id ? res.webhook : w)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mise à jour impossible.');
    }
  };

  const handleTestWebhook = async (hookId: string) => {
    setError(null);
    setNotice(null);
    setTestingHookId(hookId);
    try {
      const res = await testOrgWebhook(orgId, hookId, bearerToken);
      setNotice(
        res.ok
          ? isEn
            ? `Test webhook delivered (HTTP ${res.statusCode} · ${res.latencyMs} ms).`
            : `Test webhook livré (HTTP ${res.statusCode} · ${res.latencyMs} ms).`
          : isEn
            ? `Test delivery did not succeed (HTTP ${res.statusCode || 'network error'}).`
            : `Le test webhook a échoué (HTTP ${res.statusCode || 'erreur réseau'}).`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test impossible.');
    } finally {
      setTestingHookId(null);
    }
  };

  const handleDeleteWebhook = async (hookId: string) => {
    setError(null);
    try {
      await deleteOrgWebhook(orgId, hookId, bearerToken);
      setWebhooks((prev) => prev.filter((w) => w.id !== hookId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const inputClass =
    'w-full min-h-[40px] px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-blue-500/40';
  const labelClass = 'block text-xs font-medium text-[var(--text-secondary)] mb-1.5';

  if (loading && apiKeys.length === 0 && webhooks.length === 0) {
    return (
      <div className="space-y-4">
        <div className="h-36 rounded-xl bg-[var(--bg-elevated)] animate-pulse" />
        <div className="h-36 rounded-xl bg-[var(--bg-elevated)] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {/* API KEYS SECTION */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[var(--text-secondary)]" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {isEn ? 'External HR API Keys' : 'Clés API RH externes'}
            </h2>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {isEn
              ? 'Connect your SIRH or internal HR tools using header X-Evolys-API-Key. Keys are stored hashed and displayed only once.'
              : 'Connectez votre SIRH ou vos outils RH via l’en-tête X-Evolys-API-Key. Les clés sont stockées hachées et affichées une seule fois.'}
          </p>
        </div>

        <form onSubmit={handleCreateKey} className="space-y-3">
          <div className="grid sm:grid-cols-[1fr_auto] gap-3 items-end">
            <div>
              <label className={labelClass} htmlFor="api-key-label">
                {isEn ? 'Key label' : 'Nom de la clé'}
              </label>
              <input
                id="api-key-label"
                required
                value={keyLabel}
                onChange={(e) => setKeyLabel(e.target.value)}
                placeholder={isEn ? 'e.g. SIRH Sync Production' : 'ex. Synchronisation SIRH'}
                className={inputClass}
              />
            </div>
            <button
              type="submit"
              disabled={creatingKey}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              {creatingKey && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isEn ? 'Generate key' : 'Générer une clé'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {ALL_SCOPES.map((scope) => {
              const active = selectedScopes.includes(scope);
              return (
                <button
                  key={scope}
                  type="button"
                  onClick={() => toggleScope(scope)}
                  className={`px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
                    active
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {SCOPE_LABELS[scope][isEn ? 'en' : 'fr']}
                </button>
              );
            })}
          </div>
        </form>

        {newPlaintextKey && (
          <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 p-4 space-y-2">
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              {isEn
                ? 'Copy your API key now (it will never be shown again):'
                : 'Copiez votre clé API maintenant (elle ne sera plus jamais affichée) :'}
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-[var(--bg-surface)] px-3 py-2 rounded border border-[var(--border-hairline)] overflow-x-auto">
                {newPlaintextKey}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy(newPlaintextKey, 'key')}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                {copiedId === 'key' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedId === 'key' ? (isEn ? 'Copied' : 'Copié') : isEn ? 'Copy' : 'Copier'}
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto border-t border-[var(--border-hairline)] pt-3">
          {apiKeys.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] py-3">
              {isEn ? 'No API keys created yet.' : 'Aucune clé API créée pour le moment.'}
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[var(--text-secondary)]">
                  <th className="py-2 pr-4 font-medium">{isEn ? 'Label' : 'Nom'}</th>
                  <th className="py-2 px-3 font-medium">{isEn ? 'Prefix' : 'Préfixe'}</th>
                  <th className="py-2 px-3 font-medium">{isEn ? 'Scopes' : 'Permissions'}</th>
                  <th className="py-2 px-3 font-medium">{isEn ? 'Status' : 'Statut'}</th>
                  <th className="py-2 px-3 font-medium">{isEn ? 'Created' : 'Créée le'}</th>
                  <th className="py-2 pl-3 font-medium text-right">{isEn ? 'Action' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {apiKeys.map((k) => (
                  <tr key={k.id}>
                    <td className="py-2.5 pr-4 font-medium text-[var(--text-primary)]">{k.label}</td>
                    <td className="py-2.5 px-3 font-mono text-[var(--text-secondary)]">{k.prefix}…</td>
                    <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                      {k.scopes.map((s) => SCOPE_LABELS[s][isEn ? 'en' : 'fr']).join(', ')}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={
                          k.status === 'active'
                            ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                            : 'text-[var(--text-tertiary)]'
                        }
                      >
                        {k.status === 'active' ? (isEn ? 'Active' : 'Active') : isEn ? 'Revoked' : 'Révoquée'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-[var(--text-secondary)]">
                      {formatDate(k.createdAt, isEn)}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      {k.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => void handleRevokeKey(k.id)}
                          className="text-rose-600 hover:underline font-medium cursor-pointer"
                        >
                          {isEn ? 'Revoke' : 'Révoquer'}
                        </button>
                      ) : (
                        <span className="text-[var(--text-tertiary)]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* WEBHOOKS SECTION */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Webhook className="w-4 h-4 text-[var(--text-secondary)]" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {isEn ? 'Outbound Webhooks' : 'Webhooks sortants'}
            </h2>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {isEn
              ? 'Receive signed HTTPS notifications (X-Evolys-Signature-256) whenever recruitment events happen in real time.'
              : 'Recevez des notifications HTTPS signées (X-Evolys-Signature-256) en temps réel lors des événements de recrutement.'}
          </p>
        </div>

        <form onSubmit={handleCreateWebhook} className="space-y-3">
          <div className="grid sm:grid-cols-[200px_1fr_auto] gap-3 items-end">
            <div>
              <label className={labelClass} htmlFor="wh-label">
                {isEn ? 'Label' : 'Nom'}
              </label>
              <input
                id="wh-label"
                required
                value={hookLabel}
                onChange={(e) => setHookLabel(e.target.value)}
                placeholder={isEn ? 'e.g. Workday Relay' : 'ex. Relais SIRH'}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="wh-url">
                {isEn ? 'HTTPS Endpoint URL' : 'URL HTTPS de destination'}
              </label>
              <input
                id="wh-url"
                type="url"
                required
                value={hookUrl}
                onChange={(e) => setHookUrl(e.target.value)}
                placeholder="https://votre-sirh.com/webhooks/evolys"
                className={inputClass}
              />
            </div>
            <button
              type="submit"
              disabled={creatingHook}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              {creatingHook && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isEn ? 'Add webhook' : 'Ajouter'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {ALL_EVENTS.map((ev) => {
              const active = selectedEvents.includes(ev);
              return (
                <button
                  key={ev}
                  type="button"
                  onClick={() => toggleEvent(ev)}
                  className={`px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
                    active
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {EVENT_LABELS[ev][isEn ? 'en' : 'fr']}
                </button>
              );
            })}
          </div>
        </form>

        {newSigningSecret && (
          <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 p-4 space-y-2">
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              {isEn
                ? 'Copy your webhook signing secret now (shown once):'
                : 'Copiez votre secret de signature webhook (affiché une seule fois) :'}
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-[var(--bg-surface)] px-3 py-2 rounded border border-[var(--border-hairline)] overflow-x-auto">
                {newSigningSecret}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy(newSigningSecret, 'wh')}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                {copiedId === 'wh' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedId === 'wh' ? (isEn ? 'Copied' : 'Copié') : isEn ? 'Copy' : 'Copier'}
              </button>
            </div>
          </div>
        )}

        <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
          {webhooks.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] py-4">
              {isEn ? 'No webhook endpoints configured.' : 'Aucun webhook configuré pour le moment.'}
            </p>
          ) : (
            webhooks.map((hook) => (
              <div
                key={hook.id}
                className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">{hook.label}</span>
                    <span
                      className={
                        hook.active
                          ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                          : 'text-[var(--text-tertiary)]'
                      }
                    >
                      {hook.active ? (isEn ? 'Active' : 'Actif') : isEn ? 'Paused' : 'En pause'}
                    </span>
                  </div>
                  <p className="font-mono text-[var(--text-secondary)] truncate max-w-lg">
                    {hook.url}
                  </p>
                  <p className="text-[var(--text-tertiary)]">
                    {hook.events.map((ev) => EVENT_LABELS[ev][isEn ? 'en' : 'fr']).join(' · ')}
                    {hook.lastDeliveryStatus
                      ? ` · HTTP ${hook.lastDeliveryStatus}`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={testingHookId === hook.id}
                    onClick={() => void handleTestWebhook(hook.id)}
                    className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-md border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                  >
                    {testingHookId === hook.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    {isEn ? 'Ping' : 'Tester'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleWebhook(hook)}
                    className="min-h-[32px] px-2.5 py-1 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {hook.active ? (isEn ? 'Pause' : 'Pause') : isEn ? 'Resume' : 'Activer'}
                  </button>
                  <button
                    type="button"
                    aria-label={isEn ? 'Delete webhook' : 'Supprimer le webhook'}
                    onClick={() => void handleDeleteWebhook(hook.id)}
                    className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Concise Partner API Endpoints Reference */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-2 text-xs">
        <h3 className="font-semibold text-[var(--text-primary)]">
          {isEn ? 'Partner API endpoints (v1)' : 'Points d’accès API partenaire (v1)'}
        </h3>
        <div className="font-mono text-[var(--text-secondary)] space-y-1">
          <p>GET /api/partner/v1/jobs · Header: X-Evolys-API-Key</p>
          <p>GET /api/partner/v1/applications · Header: X-Evolys-API-Key</p>
          <p>GET /api/partner/v1/analytics · Header: X-Evolys-API-Key</p>
        </div>
      </div>
    </div>
  );
};
