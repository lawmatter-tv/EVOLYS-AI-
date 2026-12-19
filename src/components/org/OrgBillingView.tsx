import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  AppLanguage,
  OrgAtsFeature,
  OrgPermission,
  OrgSubscriptionStatus,
} from '../../types';
import {
  cancelOrgAtsSubscription,
  fetchOrgBillingStatus,
  initiateOrgAtsCheckout,
  verifyOrgAtsPayment,
  type OrgBillingStatusPayload,
  type OrgCheckoutInitPayload,
  type PublicPaystackAtsPlan,
} from '../../utils/orgBillingApi';

interface OrgBillingViewProps {
  orgId: string;
  businessEmail?: string;
  permissions: Set<OrgPermission>;
  language: AppLanguage;
  bearerToken?: string | null;
}

const STATUS_META: Record<OrgSubscriptionStatus, { fr: string; en: string; tone: string }> = {
  none: {
    fr: 'Aucun abonnement mensuel actif',
    en: 'No active monthly subscription',
    tone: 'text-[var(--text-secondary)]',
  },
  active: {
    fr: 'Actif',
    en: 'Active',
    tone: 'text-emerald-700 dark:text-emerald-300',
  },
  past_due: {
    fr: 'Renouvellement en attente',
    en: 'Payment past due',
    tone: 'text-amber-700 dark:text-amber-300',
  },
  grace: {
    fr: 'Période de grâce active',
    en: 'Grace period active',
    tone: 'text-amber-700 dark:text-amber-300',
  },
  expired: {
    fr: 'Expiré',
    en: 'Expired',
    tone: 'text-rose-700 dark:text-rose-300',
  },
  canceled: {
    fr: 'Annulé',
    en: 'Canceled',
    tone: 'text-[var(--text-secondary)]',
  },
};

const FEATURE_LABELS: Record<OrgAtsFeature, { fr: string; en: string }> = {
  'job:create': { fr: 'Publication d’offres', en: 'Job posting creation' },
  'job:edit': { fr: 'Modification des offres', en: 'Edit job postings' },
  'job:suspend': { fr: 'Suspension des offres', en: 'Suspend job postings' },
  'job:close': { fr: 'Clôture des offres', en: 'Close job postings' },
  'job:duplicate': { fr: 'Duplication des offres', en: 'Duplicate job postings' },
  'application:receive': { fr: 'Réception des candidatures', en: 'Receive applications' },
  'application:list_basic': { fr: 'Liste des candidatures reçues', en: 'List received applications' },
  'application:view_basic': { fr: 'Consultation essentielle des candidats', en: 'Basic candidate readout' },
  'ats:cv_parsing': { fr: 'Analyse structurée des CV', en: 'Structured CV parsing' },
  'ats:explainable_matching': { fr: 'Score explicable sans biais', en: 'Explainable unbiased scoring' },
  'ats:ranking': { fr: 'Classement multi-critères', en: 'Multi-criteria ranking' },
  'ats:custom_pipeline': { fr: 'Pipeline de recrutement complet', en: 'Full recruitment pipeline' },
  'ats:team_collaboration': { fr: 'Collaboration d’équipe RH', en: 'HR team collaboration' },
  'ats:internal_notes': { fr: 'Notes internes d’évaluation', en: 'Internal evaluation notes' },
  'ats:interviews': { fr: 'Planification des entretiens', en: 'Interview scheduling' },
  'ats:analytics': { fr: 'Statistiques réelles ATS', en: 'Real ATS analytics' },
  'ats:exports': { fr: 'Export CSV sécurisé', en: 'Safe CSV export' },
  'integrations:api': { fr: 'Clés API RH externes', en: 'External HR API keys' },
  'integrations:webhooks': { fr: 'Webhooks sortants', en: 'Outbound webhooks' },
};

function formatPrice(plan: PublicPaystackAtsPlan, isEn: boolean): string {
  if (!plan.amountMinor || !plan.currency) {
    return isEn ? 'Monthly billing via Paystack' : 'Facturation mensuelle via Paystack';
  }
  const zeroDecimal = plan.currency === 'XOF' || plan.currency === 'XAF' || plan.currency === 'JPY';
  const value = zeroDecimal ? plan.amountMinor : plan.amountMinor / 100;
  try {
    const formatted = new Intl.NumberFormat(isEn ? 'en-US' : 'fr-FR', {
      style: 'currency',
      currency: plan.currency,
      maximumFractionDigits: zeroDecimal ? 0 : 2,
    }).format(value);
    return isEn ? `${formatted} / month` : `${formatted} / mois`;
  } catch {
    return `${value} ${plan.currency} / ${isEn ? 'mo' : 'mois'}`;
  }
}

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

function isSafePaystackUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'checkout.paystack.com' ||
      host.endsWith('.paystack.com') ||
      host === 'paystack.shop'
    );
  } catch {
    return false;
  }
}

export const OrgBillingView: React.FC<OrgBillingViewProps> = ({
  orgId,
  businessEmail,
  permissions,
  language,
  bearerToken,
}) => {
  const isEn = language === 'en';
  const canManage = permissions.has('org:billing_manage');

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<OrgBillingStatusPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [pendingCheckout, setPendingCheckout] = useState<OrgCheckoutInitPayload | null>(null);
  const [verifyRef, setVerifyRef] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [canceling, setCanceling] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchOrgBillingStatus(orgId, bearerToken);
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement.');
    } finally {
      setLoading(false);
    }
  }, [orgId, bearerToken]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleCheckout = async (planCode: string) => {
    setError(null);
    setNotice(null);
    setPendingCheckout(null);
    setBusyPlan(planCode);
    try {
      const init = await initiateOrgAtsCheckout(
        orgId,
        { planCode, email: businessEmail },
        bearerToken
      );
      if (!isSafePaystackUrl(init.authorizationUrl)) {
        throw new Error(
          isEn ? 'Invalid checkout URL returned by server.' : 'URL de paiement Paystack invalide.'
        );
      }
      setPendingCheckout(init);
      setVerifyRef(init.reference);
      setNotice(
        isEn
          ? 'Checkout session initialized. Open the secure Paystack link below to complete payment, then verify if needed.'
          : 'Session de paiement prête. Ouvrez le lien sécurisé Paystack ci-dessous pour régler, puis vérifiez la référence si nécessaire.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Initialisation impossible.');
    } finally {
      setBusyPlan(null);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const ref = verifyRef.trim();
    if (!ref) return;
    setError(null);
    setNotice(null);
    setVerifying(true);
    try {
      await verifyOrgAtsPayment(orgId, ref, bearerToken);
      setPendingCheckout(null);
      setVerifyRef('');
      setNotice(
        isEn
          ? 'Payment confirmed via Paystack. Your EVOLYS ATS subscription is active.'
          : 'Paiement confirmé par Paystack. Votre abonnement EVOLYS ATS est actif.'
      );
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vérification impossible.');
    } finally {
      setVerifying(false);
    }
  };

  const handleCancel = async () => {
    setError(null);
    setNotice(null);
    setCanceling(true);
    try {
      await cancelOrgAtsSubscription(orgId, bearerToken);
      setConfirmCancel(false);
      setNotice(
        isEn
          ? 'Subscription canceled. Free job postings and all already-received applications remain accessible.'
          : 'Abonnement annulé. Vos offres gratuites et toutes les candidatures déjà reçues restent accessibles.'
      );
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Annulation impossible.');
    } finally {
      setCanceling(false);
    }
  };

  const inputClass =
    'w-full min-h-[40px] px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-blue-500/40';

  if (loading && !status) {
    return (
      <div className="space-y-4">
        <div className="h-28 rounded-xl bg-[var(--bg-elevated)] animate-pulse" />
        <div className="h-44 rounded-xl bg-[var(--bg-elevated)] animate-pulse" />
      </div>
    );
  }

  const effectiveStatus = status?.effectiveStatus || 'none';
  const statusMeta = STATUS_META[effectiveStatus];
  const sub = status?.subscription;
  const freeItems = (status?.entitlementsPreview || []).filter((i) => i.isFree);
  const paidItems = (status?.entitlementsPreview || []).filter((i) => !i.isFree);
  const canCancel =
    canManage &&
    sub &&
    (effectiveStatus === 'active' || effectiveStatus === 'grace' || effectiveStatus === 'past_due');

  return (
    <div className="space-y-6">
      {/* Permanent guarantee */}
      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            {isEn
              ? 'Free job posting & protected candidate records'
              : 'Publication d’offres gratuite et données candidats protégées'}
          </div>
          <p className="text-xs text-emerald-800/90 dark:text-emerald-200/80 leading-relaxed">
            {isEn
              ? 'Posting, editing, suspending, and closing offers is always free. Already-received applications remain readable even if an ATS subscription expires or is canceled.'
              : 'Publier, modifier, suspendre ou clôturer des offres reste toujours gratuit. Les candidatures déjà reçues restent consultables même après expiration ou annulation de l’abonnement ATS.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-300 dark:border-emerald-800 bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {isEn ? 'Refresh' : 'Actualiser'}
        </button>
      </div>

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

      {/* Current subscription summary */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[var(--text-secondary)]" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {isEn ? 'EVOLYS ATS Subscription' : 'Abonnement EVOLYS ATS'}
            </h2>
          </div>
          <span className={`text-xs font-semibold ${statusMeta.tone}`}>
            {isEn ? statusMeta.en : statusMeta.fr}
          </span>
        </div>

        <dl className="grid sm:grid-cols-4 gap-4 text-sm pt-2 border-t border-[var(--border-hairline)]">
          <div>
            <dt className="text-xs text-[var(--text-secondary)]">
              {isEn ? 'Provider' : 'Prestataire'}
            </dt>
            <dd className="font-medium text-[var(--text-primary)] mt-0.5">Paystack</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--text-secondary)]">
              {isEn ? 'Current plan' : 'Formule actuelle'}
            </dt>
            <dd className="font-medium text-[var(--text-primary)] mt-0.5">
              {sub?.planLabel || sub?.planCode || (isEn ? 'Free job posting' : 'Offres gratuites')}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--text-secondary)]">
              {isEn ? 'Period end' : 'Fin de période'}
            </dt>
            <dd className="font-medium text-[var(--text-primary)] mt-0.5 tabular-nums">
              {formatDate(sub?.currentPeriodEnd, isEn)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--text-secondary)]">
              {isEn ? 'ATS access' : 'Accès ATS'}
            </dt>
            <dd className="font-medium text-[var(--text-primary)] mt-0.5">
              {status?.atsAccessAllowed
                ? isEn
                  ? 'Enabled'
                  : 'Activé'
                : isEn
                  ? 'Subscription required'
                  : 'Abonnement requis'}
            </dd>
          </div>
        </dl>

        {canCancel && !confirmCancel && (
          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
            >
              {isEn ? 'Cancel ATS subscription' : 'Annuler l’abonnement ATS'}
            </button>
          </div>
        )}

        {confirmCancel && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-4 space-y-3">
            <p className="text-xs text-[var(--text-primary)] leading-relaxed">
              {isEn
                ? 'Canceling disables advanced ATS workflows. Your published offers and all previously received applications will stay accessible.'
                : 'L’annulation désactive uniquement les outils ATS avancés. Vos offres publiées et toutes les candidatures déjà reçues resteront accessibles.'}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmCancel(false)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer"
              >
                {isEn ? 'Keep subscription' : 'Conserver'}
              </button>
              <button
                type="button"
                disabled={canceling}
                onClick={() => void handleCancel()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white cursor-pointer"
              >
                {canceling && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isEn ? 'Confirm cancellation' : 'Confirmer l’annulation'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Plans configuration / selection */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {isEn ? 'Monthly ATS plans' : 'Formules mensuelles ATS'}
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            {isEn
              ? 'Plans and pricing are configured dynamically on the server via Paystack. No hardcoded pricing is enforced.'
              : 'Les formules et tarifs mensuels sont définis côté serveur via Paystack, sans tarification figée dans l’application.'}
          </p>
        </div>

        {!status?.plansConfigured || !status?.paystackConfigured ? (
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/50 p-4 space-y-2 text-xs text-[var(--text-secondary)] leading-relaxed">
            <p className="font-medium text-[var(--text-primary)]">
              {isEn
                ? 'Monthly ATS pricing is not finalized yet.'
                : 'La tarification mensuelle ATS n’est pas encore activée.'}
            </p>
            <p>
              {isEn
                ? 'Once the Paystack secret key and monthly plan codes are added to the server configuration, selectable subscription plans will appear here automatically. In the meantime, free job posting works normally.'
                : 'Dès que la clé Paystack et les codes de plans mensuels seront renseignés côté serveur, les formules s’afficheront ici automatiquement. D’ici là, la publication gratuite d’offres fonctionne normalement.'}
            </p>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            {status.availablePlans.map((plan) => {
              const isCurrent =
                sub?.planCode === plan.planCode &&
                (effectiveStatus === 'active' || effectiveStatus === 'grace');
              return (
                <div
                  key={plan.planCode}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                      {plan.label}
                    </h4>
                    <p className="text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                      {formatPrice(plan, isEn)}
                    </p>
                    {plan.description && (
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {plan.description}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                    <span className="text-xs font-mono text-[var(--text-tertiary)] truncate">
                      {plan.planCode}
                    </span>
                    {isCurrent ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {isEn ? 'Current' : 'Actif'}
                      </span>
                    ) : canManage ? (
                      <button
                        type="button"
                        disabled={busyPlan !== null}
                        onClick={() => void handleCheckout(plan.planCode)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {busyPlan === plan.planCode && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        )}
                        {isEn ? 'Subscribe via Paystack' : 'Activer via Paystack'}
                      </button>
                    ) : (
                      <span className="text-xs text-[var(--text-tertiary)] shrink-0">
                        {isEn ? 'Owner only' : 'Propriétaire requis'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {pendingCheckout && isSafePaystackUrl(pendingCheckout.authorizationUrl) && (
          <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <p className="font-semibold text-[var(--text-primary)]">
                {pendingCheckout.planLabel}
              </p>
              <p className="text-[var(--text-secondary)] font-mono">
                {isEn ? 'Reference:' : 'Référence :'} {pendingCheckout.reference}
              </p>
            </div>
            <a
              href={pendingCheckout.authorizationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
            >
              {isEn ? 'Open Paystack checkout' : 'Ouvrir Paystack'}
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {canManage && status?.paystackConfigured && (
          <form
            onSubmit={handleVerify}
            className="pt-4 border-t border-[var(--border-hairline)] flex flex-wrap items-end gap-3"
          >
            <div className="flex-1 min-w-[220px]">
              <label
                htmlFor="paystack-verify-ref"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
              >
                {isEn
                  ? 'Verify a completed Paystack reference'
                  : 'Vérifier une référence de paiement Paystack'}
              </label>
              <input
                id="paystack-verify-ref"
                value={verifyRef}
                onChange={(e) => setVerifyRef(e.target.value)}
                placeholder="ev_ats_..."
                className={`${inputClass} font-mono`}
              />
            </div>
            <button
              type="submit"
              disabled={verifying || !verifyRef.trim()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] hover:opacity-90 disabled:opacity-50 text-[var(--text-primary)] cursor-pointer whitespace-nowrap shrink-0"
            >
              {verifying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isEn ? 'Verify payment' : 'Vérifier le paiement'}
            </button>
          </form>
        )}
      </div>

      {/* Entitlement matrix */}
      <div className="grid md:grid-cols-2 gap-6">
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {isEn ? 'Always free' : 'Toujours gratuit'}
            </h3>
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
              {isEn ? 'Included' : 'Inclus'}
            </span>
          </div>
          <ul className="divide-y divide-[var(--border-hairline)] text-xs">
            {freeItems.map((item) => (
              <li
                key={item.feature}
                className="px-5 py-2.5 flex items-center justify-between gap-2"
              >
                <span className="text-[var(--text-primary)]">
                  {FEATURE_LABELS[item.feature]?.[isEn ? 'en' : 'fr'] || item.feature}
                </span>
                <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                  {isEn ? 'Active' : 'Actif'}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {isEn ? 'EVOLYS ATS features' : 'Fonctionnalités EVOLYS ATS'}
            </h3>
            <span className="text-xs text-[var(--text-secondary)]">
              {status?.billingEnforced
                ? isEn
                  ? 'Monthly plan'
                  : 'Abonnement mensuel'
                : isEn
                  ? 'Open before billing launch'
                  : 'Ouvert avant activation tarifaire'}
            </span>
          </div>
          <ul className="divide-y divide-[var(--border-hairline)] text-xs">
            {paidItems.map((item) => (
              <li
                key={item.feature}
                className="px-5 py-2.5 flex items-center justify-between gap-2"
              >
                <span className="text-[var(--text-primary)]">
                  {FEATURE_LABELS[item.feature]?.[isEn ? 'en' : 'fr'] || item.feature}
                </span>
                <span
                  className={
                    item.allowed
                      ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                      : 'text-[var(--text-tertiary)]'
                  }
                >
                  {item.allowed ? (isEn ? 'Active' : 'Actif') : isEn ? 'Locked' : 'Verrouillé'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
