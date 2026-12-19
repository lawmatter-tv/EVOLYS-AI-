import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  History,
  KeyRound,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AppLanguage,
  OrgAuditLogRecord,
  OrgMemberRecord,
  OrgMemberRole,
  OrgPermission,
  OrgVerificationStatus,
  UserAccountProfile,
} from '../../types';
import {
  acceptOrgInviteRequest,
  createOrganizationRequest,
  fetchMyOrgMemberships,
  fetchOrgAuditLogsRequest,
  fetchOrgDetailRequest,
  fetchOrgMembersRequest,
  inviteOrgMemberRequest,
  removeOrgMemberRequest,
  submitOrgVerificationRequest,
  updateOrgMemberRoleRequest,
  updateOrgRequest,
  type CreateOrgInput,
  type OrgDetailPayload,
  type OrgMembershipSummary,
} from '../../utils/orgApi';
import { JobPostingsManager } from './JobPostingsManager';
import { AtsPipelineView } from './AtsPipelineView';
import { OrgBillingView } from './OrgBillingView';
import { OrgIntegrationsView } from './OrgIntegrationsView';

interface CompanyWorkspaceViewProps {
  language: AppLanguage;
  currentUser: UserAccountProfile;
  bearerToken?: string | null;
  onBackToCandidate?: () => void;
}

type WorkspaceTab = 'profile' | 'team' | 'audit' | 'offers' | 'ats' | 'billing' | 'integrations';

const ROLE_LABELS: Record<OrgMemberRole, { fr: string; en: string }> = {
  owner: { fr: 'Propriétaire', en: 'Owner' },
  admin: { fr: 'Administrateur', en: 'Admin' },
  hr_manager: { fr: 'Responsable RH', en: 'HR Manager' },
  recruiter: { fr: 'Recruteur', en: 'Recruiter' },
  collaborator: { fr: 'Collaborateur', en: 'Collaborator' },
};

const VERIFICATION_LABELS: Record<OrgVerificationStatus, { fr: string; en: string; tone: string }> = {
  pending: { fr: 'En attente de soumission', en: 'Pending submission', tone: 'text-amber-700 dark:text-amber-300' },
  under_review: { fr: 'Vérification en cours', en: 'Under review', tone: 'text-blue-700 dark:text-blue-300' },
  verified: { fr: 'Entreprise vérifiée', en: 'Verified organization', tone: 'text-emerald-700 dark:text-emerald-300' },
  rejected: { fr: 'Informations complémentaires requises', en: 'Additional details required', tone: 'text-rose-700 dark:text-rose-300' },
  suspended: { fr: 'Espace suspendu', en: 'Suspended workspace', tone: 'text-rose-700 dark:text-rose-300' },
};

const EMPTY_FORM: CreateOrgInput = {
  legalName: '',
  tradeName: '',
  sector: '',
  description: '',
  address: '',
  country: '',
  website: '',
  businessEmail: '',
  businessPhone: '',
  representativeName: '',
  representativeTitle: '',
};

function assignableRolesFor(actorRole: OrgMemberRole): OrgMemberRole[] {
  if (actorRole === 'owner') return ['owner', 'admin', 'hr_manager', 'recruiter', 'collaborator'];
  if (actorRole === 'admin') return ['admin', 'hr_manager', 'recruiter', 'collaborator'];
  if (actorRole === 'hr_manager') return ['recruiter', 'collaborator'];
  return [];
}

function formatDateTime(iso: string | undefined, isEn: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(isEn ? 'en-US' : 'fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const CompanyWorkspaceView: React.FC<CompanyWorkspaceViewProps> = ({
  language,
  currentUser,
  bearerToken,
  onBackToCandidate,
}) => {
  const isEn = language === 'en';
  const [loading, setLoading] = useState(true);
  const [storageConfigured, setStorageConfigured] = useState(true);
  const [memberships, setMemberships] = useState<OrgMembershipSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OrgDetailPayload | null>(null);
  const [members, setMembers] = useState<Array<Omit<OrgMemberRecord, 'inviteTokenHash'>>>([]);
  const [auditLogs, setAuditLogs] = useState<OrgAuditLogRecord[]>([]);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('profile');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Onboarding modes
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [onboardingTab, setOnboardingTab] = useState<'create' | 'join'>('create');
  const [createForm, setCreateForm] = useState<CreateOrgInput>(() => ({
    ...EMPTY_FORM,
    businessEmail: currentUser.email || '',
    country: currentUser.locality || '',
    representativeName: [currentUser.firstName, currentUser.lastName].filter(Boolean).join(' '),
  }));
  const [submitting, setSubmitting] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState('');

  // Profile edit state
  const [editingProfile, setEditingProfile] = useState(false);
  const [editForm, setEditForm] = useState<Partial<CreateOrgInput>>({});
  const [verificationNote, setVerificationNote] = useState('');

  // Team invite state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrgMemberRole>('recruiter');
  const [generatedToken, setGeneratedToken] = useState<{ email: string; token: string } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const permissionsSet = useMemo(() => {
    return new Set<OrgPermission>(detail?.permissions || []);
  }, [detail?.permissions]);

  const loadMemberships = useCallback(
    async (preferOrgId?: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchMyOrgMemberships(bearerToken);
        setStorageConfigured(res.storageConfigured);
        setMemberships(res.memberships);
        if (res.memberships.length > 0) {
          const nextId =
            preferOrgId && res.memberships.some((m) => m.orgId === preferOrgId)
              ? preferOrgId
              : selectedOrgId && res.memberships.some((m) => m.orgId === selectedOrgId)
                ? selectedOrgId
                : res.memberships[0].orgId;
          setSelectedOrgId(nextId);
          setShowCreateForm(false);
        } else {
          setSelectedOrgId(null);
          setDetail(null);
          setMembers([]);
          setAuditLogs([]);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur de chargement.');
      } finally {
        setLoading(false);
      }
    },
    [bearerToken, selectedOrgId]
  );

  const loadOrgWorkspace = useCallback(
    async (orgId: string) => {
      setError(null);
      try {
        const d = await fetchOrgDetailRequest(orgId, bearerToken);
        setDetail(d);
        setEditForm({
          legalName: d.organization.legalName,
          tradeName: d.organization.tradeName || '',
          sector: d.organization.sector,
          description: d.organization.description || '',
          address: d.organization.address || '',
          country: d.organization.country,
          website: d.organization.website || '',
          businessEmail: d.organization.businessEmail,
          businessPhone: d.organization.businessPhone || '',
          representativeName: d.organization.representativeName,
          representativeTitle: d.organization.representativeTitle || '',
        });
        const perms = new Set<OrgPermission>(d.permissions);
        if (perms.has('members:read')) {
          const m = await fetchOrgMembersRequest(orgId, bearerToken);
          setMembers(m.members);
        } else {
          setMembers([]);
        }
        if (perms.has('org:audit_read')) {
          const logs = await fetchOrgAuditLogsRequest(orgId, bearerToken);
          setAuditLogs(logs.logs);
        } else {
          setAuditLogs([]);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Impossible de charger cet espace.');
      }
    },
    [bearerToken]
  );

  useEffect(() => {
    void loadMemberships();
  }, [bearerToken]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (selectedOrgId && !showCreateForm) {
      void loadOrgWorkspace(selectedOrgId);
    }
  }, [selectedOrgId, showCreateForm, loadOrgWorkspace]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await createOrganizationRequest(createForm, bearerToken);
      setNotice(
        isEn
          ? 'Your company workspace has been created. You can now submit verification details and invite your team.'
          : 'Votre espace entreprise a été créé. Vous pouvez maintenant soumettre votre vérification et inviter votre équipe.'
      );
      await loadMemberships(res.organization.id);
      setActiveTab('profile');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Création impossible.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await acceptOrgInviteRequest(inviteCodeInput.trim(), bearerToken);
      setInviteCodeInput('');
      setNotice(
        isEn
          ? 'Invitation accepted. Welcome to the team workspace.'
          : 'Invitation acceptée. Bienvenue dans l’espace entreprise.'
      );
      await loadMemberships(res.organization?.id || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invitation invalide.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrgId) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await updateOrgRequest(selectedOrgId, editForm, bearerToken);
      setDetail((prev) => (prev ? { ...prev, organization: res.organization } : prev));
      setEditingProfile(false);
      setNotice(isEn ? 'Company details updated.' : 'Informations entreprise mises à jour.');
      await loadMemberships(selectedOrgId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mise à jour impossible.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrgId) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await submitOrgVerificationRequest(
        selectedOrgId,
        verificationNote.trim(),
        bearerToken
      );
      setDetail((prev) => (prev ? { ...prev, organization: res.organization } : prev));
      setVerificationNote('');
      setNotice(
        isEn
          ? 'Verification request submitted for review.'
          : 'Demande de vérification soumise pour examen.'
      );
      await loadOrgWorkspace(selectedOrgId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Soumission impossible.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrgId) return;
    setError(null);
    setNotice(null);
    setGeneratedToken(null);
    setCopiedToken(false);
    setSubmitting(true);
    try {
      const res = await inviteOrgMemberRequest(
        selectedOrgId,
        { email: inviteEmail.trim(), role: inviteRole },
        bearerToken
      );
      setGeneratedToken({ email: res.member.email || inviteEmail.trim(), token: res.inviteToken });
      setInviteEmail('');
      await loadOrgWorkspace(selectedOrgId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invitation impossible.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangeRole = async (memberId: string, role: OrgMemberRole) => {
    if (!selectedOrgId) return;
    setError(null);
    try {
      await updateOrgMemberRoleRequest(selectedOrgId, memberId, role, bearerToken);
      await loadOrgWorkspace(selectedOrgId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Modification impossible.');
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!selectedOrgId) return;
    setError(null);
    try {
      await removeOrgMemberRequest(selectedOrgId, memberId, bearerToken);
      await loadOrgWorkspace(selectedOrgId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const handleCopyToken = async () => {
    if (!generatedToken) return;
    try {
      await navigator.clipboard.writeText(generatedToken.token);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const inputClass =
    'w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-blue-500/40';
  const labelClass = 'block text-xs font-medium text-[var(--text-secondary)] mb-1.5';

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-10 space-y-4">
        <div className="h-8 w-56 rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
        <div className="h-44 w-full rounded-xl bg-[var(--bg-elevated)] animate-pulse" />
      </div>
    );
  }

  if (!storageConfigured) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-3">
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">
            {isEn ? 'Company Workspace' : 'Espace Entreprise'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            {isEn
              ? 'MongoDB is not configured in this environment. Company accounts, team roles, and verification records require an active MongoDB connection.'
              : 'La base MongoDB n’est pas configurée dans cet environnement. La création des comptes entreprise, la vérification et la gestion des rôles nécessitent une connexion MongoDB active.'}
          </p>
          {onBackToCandidate && (
            <button
              type="button"
              onClick={onBackToCandidate}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isEn ? 'Return to Candidate Workspace' : 'Retour à l’Espace Candidat'}
            </button>
          )}
        </div>
      </div>
    );
  }

  // Dual-account onboarding: user has no company yet OR explicitly clicked "New organization"
  if (memberships.length === 0 || showCreateForm) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
          <div className="space-y-1 max-w-2xl">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {isEn ? 'EVOLYS · Dual Account Architecture' : 'EVOLYS · Double environnement'}
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] text-balance">
              {isEn
                ? 'Create or join a Company Workspace'
                : 'Créer ou rejoindre un Espace Entreprise'}
            </h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {isEn
                ? 'Your personal Candidate account remains untouched. You can hold both profiles under the same sign-in and switch between them at any time.'
                : 'Votre espace Candidat personnel reste intact. Vous pouvez cumuler les deux environnements avec le même identifiant et collaborer avec votre équipe RH en toute sécurité.'}
            </p>
          </div>
          {memberships.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isEn ? 'Back to workspace' : 'Retour à mon entreprise'}
            </button>
          )}
        </div>

        {/* Side-by-side account comparison without card clutter */}
        <div className="grid sm:grid-cols-2 gap-6 py-2">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {isEn ? 'Candidate Account (kept active)' : 'Compte Utilisateur — Espace Candidat (actif)'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isEn
                ? 'CV creation & ATS tailoring, cover letters, local and international job search, scholarships, training, and application tracking.'
                : 'Gestion et adaptation de CV, lettres de motivation, recherche locale et internationale, bourses, formations et suivi des candidatures.'}
            </p>
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {isEn ? 'Company Account (recruiting & ATS)' : 'Compte Entreprise — Recrutement & ATS'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isEn
                ? 'Free job posting management, organization verification, multi-role team permissions, and upcoming explainable ATS powered by Paystack.'
                : 'Publication gratuite des offres, vérification de l’organisation, rôles d’équipe (RH, recruteur, collaborateur) et accès au futur ATS explicable via Paystack.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[var(--bg-elevated)] rounded-lg w-fit">
          <button
            type="button"
            onClick={() => {
              setOnboardingTab('create');
              setError(null);
            }}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              onboardingTab === 'create'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {isEn ? 'Create an organization' : 'Créer une entreprise'}
          </button>
          <button
            type="button"
            onClick={() => {
              setOnboardingTab('join');
              setError(null);
            }}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              onboardingTab === 'join'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {isEn ? 'Join with invite code' : 'Rejoindre avec un code'}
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

        {onboardingTab === 'create' ? (
          <form
            onSubmit={handleCreateOrg}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5"
          >
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass} htmlFor="org-legal-name">
                  {isEn ? 'Company legal name *' : 'Nom de l’entreprise *'}
                </label>
                <input
                  id="org-legal-name"
                  required
                  value={createForm.legalName}
                  onChange={(e) => setCreateForm((f) => ({ ...f, legalName: e.target.value }))}
                  className={inputClass}
                  placeholder={isEn ? 'e.g. Horizon Group SA' : 'ex. Groupe Horizon SA'}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="org-trade-name">
                  {isEn ? 'Trade name (optional)' : 'Nom commercial (optionnel)'}
                </label>
                <input
                  id="org-trade-name"
                  value={createForm.tradeName || ''}
                  onChange={(e) => setCreateForm((f) => ({ ...f, tradeName: e.target.value }))}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="org-sector">
                  {isEn ? 'Industry / Sector *' : 'Secteur d’activité *'}
                </label>
                <input
                  id="org-sector"
                  required
                  value={createForm.sector}
                  onChange={(e) => setCreateForm((f) => ({ ...f, sector: e.target.value }))}
                  className={inputClass}
                  placeholder={isEn ? 'e.g. Technology, NGO, Finance' : 'ex. Technologie, ONG, Finance'}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="org-country">
                  {isEn ? 'Country *' : 'Pays *'}
                </label>
                <input
                  id="org-country"
                  required
                  value={createForm.country}
                  onChange={(e) => setCreateForm((f) => ({ ...f, country: e.target.value }))}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="org-email">
                  {isEn ? 'Business email *' : 'E-mail professionnel *'}
                </label>
                <input
                  id="org-email"
                  type="email"
                  required
                  value={createForm.businessEmail}
                  onChange={(e) => setCreateForm((f) => ({ ...f, businessEmail: e.target.value }))}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="org-phone">
                  {isEn ? 'Business phone' : 'Téléphone professionnel'}
                </label>
                <input
                  id="org-phone"
                  value={createForm.businessPhone || ''}
                  onChange={(e) => setCreateForm((f) => ({ ...f, businessPhone: e.target.value }))}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="org-rep-name">
                  {isEn ? 'Representative full name *' : 'Nom du représentant *'}
                </label>
                <input
                  id="org-rep-name"
                  required
                  value={createForm.representativeName}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, representativeName: e.target.value }))
                  }
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="org-rep-title">
                  {isEn ? 'Representative title' : 'Fonction du représentant'}
                </label>
                <input
                  id="org-rep-title"
                  value={createForm.representativeTitle || ''}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, representativeTitle: e.target.value }))
                  }
                  className={inputClass}
                  placeholder={isEn ? 'e.g. HR Director' : 'ex. Directeur des Ressources Humaines'}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="org-website">
                  {isEn ? 'Website (optional)' : 'Site Internet (optionnel)'}
                </label>
                <input
                  id="org-website"
                  value={createForm.website || ''}
                  onChange={(e) => setCreateForm((f) => ({ ...f, website: e.target.value }))}
                  className={inputClass}
                  placeholder="https://"
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="org-address">
                  {isEn ? 'Location / Address' : 'Adresse ou localisation'}
                </label>
                <input
                  id="org-address"
                  value={createForm.address || ''}
                  onChange={(e) => setCreateForm((f) => ({ ...f, address: e.target.value }))}
                  className={inputClass}
                />
              </div>
            </div>
            <div>
              <label className={labelClass} htmlFor="org-desc">
                {isEn ? 'Organization description' : 'Présentation de l’organisation'}
              </label>
              <textarea
                id="org-desc"
                rows={3}
                value={createForm.description || ''}
                onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {isEn ? 'Create company account' : 'Créer le compte entreprise'}
              </button>
            </div>
          </form>
        ) : (
          <form
            onSubmit={handleAcceptInvite}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4 max-w-xl"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <KeyRound className="w-4 h-4 text-[var(--text-secondary)]" />
              {isEn ? 'Enter your team invitation code' : 'Saisissez votre code d’invitation'}
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isEn
                ? 'Paste the one-time code shared by your organization administrator or HR manager.'
                : 'Collez le code unique transmis par l’administrateur ou le responsable RH de votre entreprise.'}
            </p>
            <input
              required
              value={inviteCodeInput}
              onChange={(e) => setInviteCodeInput(e.target.value)}
              className={`${inputClass} font-mono`}
              placeholder={isEn ? 'Invitation code' : 'Code d’invitation'}
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {isEn ? 'Join workspace' : 'Rejoindre l’espace'}
            </button>
          </form>
        )}
      </div>
    );
  }

  const currentOrg = detail?.organization;
  const currentRole = detail?.membership.role;
  const verificationMeta = currentOrg
    ? VERIFICATION_LABELS[currentOrg.verificationStatus]
    : VERIFICATION_LABELS.pending;
  const allowedInviteRoles = currentRole ? assignableRolesFor(currentRole) : [];

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      {/* Header row with organization switcher */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span>{currentOrg?.sector || '—'}</span>
            <span aria-hidden="true">·</span>
            <span>{currentOrg?.country || '—'}</span>
            <span aria-hidden="true">·</span>
            <span className={`font-medium ${verificationMeta.tone}`}>
              {isEn ? verificationMeta.en : verificationMeta.fr}
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] truncate">
            {currentOrg?.tradeName || currentOrg?.legalName || (isEn ? 'Company Workspace' : 'Espace Entreprise')}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {isEn ? 'Your role:' : 'Votre rôle :'}{' '}
            <span className="font-medium text-[var(--text-primary)]">
              {currentRole ? (isEn ? ROLE_LABELS[currentRole].en : ROLE_LABELS[currentRole].fr) : '—'}
            </span>
            <span aria-hidden="true" className="mx-2">·</span>
            {isEn ? 'Job posting:' : 'Publication d’offres :'}{' '}
            <span className="font-medium text-emerald-700 dark:text-emerald-300">
              {isEn ? 'Free' : 'Gratuite'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {memberships.length > 1 && (
            <select
              aria-label={isEn ? 'Switch organization' : 'Changer d’entreprise'}
              value={selectedOrgId || ''}
              onChange={(e) => setSelectedOrgId(e.target.value)}
              className="min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
            >
              {memberships.map((m) => (
                <option key={m.orgId} value={m.orgId}>
                  {m.organization?.tradeName || m.organization?.legalName || m.orgId}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => {
              setShowCreateForm(true);
              setOnboardingTab('create');
            }}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {isEn ? 'New organization' : 'Nouvelle entreprise'}
          </button>
        </div>
      </div>

      {/* Navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-elevated)] rounded-lg w-fit">
        {(
          [
            { id: 'profile', label: isEn ? 'Profile & Verification' : 'Profil & Vérification', show: true },
            { id: 'team', label: isEn ? 'Team & Roles' : 'Équipe & Rôles', show: permissionsSet.has('members:read') },
            { id: 'offers', label: isEn ? 'Free Jobs' : 'Offres gratuites', show: true },
            { id: 'ats', label: 'ATS', show: permissionsSet.has('applications:read_full') || permissionsSet.has('applications:read_basic') },
            { id: 'billing', label: isEn ? 'ATS Billing' : 'Abonnement ATS', show: permissionsSet.has('org:billing_read') },
            { id: 'integrations', label: isEn ? 'HR API & Webhooks' : 'Intégrations RH', show: permissionsSet.has('integrations:manage') },
            { id: 'audit', label: isEn ? 'Activity Log' : 'Journal d’activité', show: permissionsSet.has('org:audit_read') },
          ] as Array<{ id: WorkspaceTab; label: string; show: boolean }>
        )
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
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

      {/* TAB: PROFILE & VERIFICATION */}
      {activeTab === 'profile' && currentOrg && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[var(--text-secondary)]" />
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Organization profile' : 'Informations de l’entreprise'}
                </h2>
              </div>
              {permissionsSet.has('org:update') && !editingProfile && (
                <button
                  type="button"
                  onClick={() => setEditingProfile(true)}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isEn ? 'Edit details' : 'Modifier'}
                </button>
              )}
            </div>

            {editingProfile ? (
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelClass}>{isEn ? 'Legal name' : 'Nom légal'}</label>
                    <input
                      required
                      value={editForm.legalName || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, legalName: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>{isEn ? 'Trade name' : 'Nom commercial'}</label>
                    <input
                      value={editForm.tradeName || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, tradeName: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>{isEn ? 'Sector' : 'Secteur'}</label>
                    <input
                      required
                      value={editForm.sector || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, sector: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>{isEn ? 'Country' : 'Pays'}</label>
                    <input
                      required
                      value={editForm.country || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, country: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>{isEn ? 'Business email' : 'E-mail pro'}</label>
                    <input
                      type="email"
                      required
                      value={editForm.businessEmail || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, businessEmail: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>{isEn ? 'Business phone' : 'Téléphone pro'}</label>
                    <input
                      value={editForm.businessPhone || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, businessPhone: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>{isEn ? 'Website' : 'Site Internet'}</label>
                    <input
                      value={editForm.website || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, website: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>{isEn ? 'Address' : 'Adresse'}</label>
                    <input
                      value={editForm.address || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>{isEn ? 'Representative' : 'Représentant'}</label>
                    <input
                      required
                      value={editForm.representativeName || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, representativeName: e.target.value }))
                      }
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>{isEn ? 'Title' : 'Fonction'}</label>
                    <input
                      value={editForm.representativeTitle || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, representativeTitle: e.target.value }))
                      }
                      className={inputClass}
                    />
                  </div>
                </div>
                <div>
                  <label className={labelClass}>{isEn ? 'Description' : 'Présentation'}</label>
                  <textarea
                    rows={3}
                    value={editForm.description || ''}
                    onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingProfile(false)}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                  >
                    {isEn ? 'Cancel' : 'Annuler'}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {isEn ? 'Save' : 'Enregistrer'}
                  </button>
                </div>
              </form>
            ) : (
              <dl className="grid sm:grid-cols-2 gap-x-8 gap-y-4 text-sm">
                <div>
                  <dt className="text-xs text-[var(--text-secondary)]">{isEn ? 'Legal name' : 'Nom légal'}</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5">{currentOrg.legalName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-secondary)]">{isEn ? 'Business email' : 'E-mail professionnel'}</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5">{currentOrg.businessEmail}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-secondary)]">{isEn ? 'Representative' : 'Représentant'}</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5">
                    {currentOrg.representativeName}
                    {currentOrg.representativeTitle ? ` · ${currentOrg.representativeTitle}` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-secondary)]">{isEn ? 'Phone' : 'Téléphone'}</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5 tabular-nums">
                    {currentOrg.businessPhone || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-secondary)]">{isEn ? 'Website' : 'Site Internet'}</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5 truncate">
                    {currentOrg.website || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-secondary)]">{isEn ? 'Address' : 'Localisation'}</dt>
                  <dd className="font-medium text-[var(--text-primary)] mt-0.5">
                    {currentOrg.address ? `${currentOrg.address}, ${currentOrg.country}` : currentOrg.country}
                  </dd>
                </div>
                {currentOrg.description && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-[var(--text-secondary)]">{isEn ? 'About' : 'Présentation'}</dt>
                    <dd className="text-[var(--text-primary)] mt-0.5 leading-relaxed">{currentOrg.description}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>

          {/* Verification block */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--text-secondary)]" />
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Organization verification' : 'Vérification de l’entreprise'}
                </h2>
              </div>
              <span className={`text-xs font-medium ${verificationMeta.tone}`}>
                {isEn ? verificationMeta.en : verificationMeta.fr}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isEn
                ? 'Verification helps protect candidates from fraudulent postings and increases trust in your published opportunities.'
                : 'La vérification protège les candidats contre les fausses annonces et renforce la confiance accordée à vos offres publiées.'}
            </p>
            {currentOrg.verificationNote && (
              <p className="text-xs text-[var(--text-primary)] border-t border-[var(--border-hairline)] pt-3">
                {isEn ? 'Submitted note:' : 'Dernière note enregistrée :'} {currentOrg.verificationNote}
              </p>
            )}
            {permissionsSet.has('org:verify_submit') && currentOrg.verificationStatus !== 'verified' && (
              <form onSubmit={handleSubmitVerification} className="space-y-3 pt-1">
                <textarea
                  rows={2}
                  value={verificationNote}
                  onChange={(e) => setVerificationNote(e.target.value)}
                  className={inputClass}
                  placeholder={
                    isEn
                      ? 'Optional reference (registration number, official domain, institutional email…)'
                      : 'Référence utile (numéro RCCM / immatriculation, domaine officiel, institution…)'
                  }
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] hover:opacity-90 text-[var(--text-primary)] cursor-pointer"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {isEn ? 'Submit for verification' : 'Soumettre pour vérification'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* TAB: TEAM & RBAC */}
      {activeTab === 'team' && (
        <div className="space-y-6">
          {permissionsSet.has('members:invite') && allowedInviteRoles.length > 0 && (
            <form
              onSubmit={handleInviteMember}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
            >
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[var(--text-secondary)]" />
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Invite a collaborator' : 'Inviter un collaborateur'}
                </h2>
              </div>
              <div className="grid sm:grid-cols-[1fr_200px_auto] gap-3 items-end">
                <div>
                  <label className={labelClass}>{isEn ? 'Work email' : 'E-mail professionnel'}</label>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className={inputClass}
                    placeholder="collaborateur@entreprise.com"
                  />
                </div>
                <div>
                  <label className={labelClass}>{isEn ? 'Role' : 'Rôle'}</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as OrgMemberRole)}
                    className={inputClass}
                  >
                    {allowedInviteRoles.map((r) => (
                      <option key={r} value={r}>
                        {isEn ? ROLE_LABELS[r].en : ROLE_LABELS[r].fr}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {isEn ? 'Generate invite' : 'Créer l’invitation'}
                </button>
              </div>
              {generatedToken && (
                <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 p-4 space-y-2">
                  <p className="text-xs font-medium text-[var(--text-primary)]">
                    {isEn
                      ? `One-time invite code for ${generatedToken.email} (shown once):`
                      : `Code d’invitation unique pour ${generatedToken.email} (affiché une seule fois) :`}
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs font-mono bg-[var(--bg-surface)] px-3 py-2 rounded border border-[var(--border-hairline)] overflow-x-auto">
                      {generatedToken.token}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyToken}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                    >
                      {copiedToken ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedToken ? (isEn ? 'Copied' : 'Copié') : isEn ? 'Copy' : 'Copier'}
                    </button>
                  </div>
                </div>
              )}
            </form>
          )}

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[var(--text-secondary)]" />
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  {isEn ? 'Team members' : 'Membres de l’équipe'}
                </h2>
              </div>
              <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                {members.length}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
                    <th className="px-6 py-3 font-medium">{isEn ? 'Member' : 'Membre'}</th>
                    <th className="px-4 py-3 font-medium">{isEn ? 'Role' : 'Rôle'}</th>
                    <th className="px-4 py-3 font-medium">{isEn ? 'Status' : 'Statut'}</th>
                    <th className="px-4 py-3 font-medium">{isEn ? 'Added' : 'Ajouté le'}</th>
                    <th className="px-6 py-3 font-medium text-right">{isEn ? 'Actions' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {members.map((m) => {
                    const canManageTarget =
                      currentRole &&
                      permissionsSet.has('members:manage_roles') &&
                      assignableRolesFor(currentRole).includes(m.role);
                    const canRemoveTarget =
                      currentRole &&
                      permissionsSet.has('members:remove') &&
                      assignableRolesFor(currentRole).includes(m.role);
                    return (
                      <tr key={m.id} className="hover:bg-[var(--bg-elevated)]/40 transition-colors">
                        <td className="px-6 py-3 font-medium text-[var(--text-primary)]">
                          {m.email || m.uid || '—'}
                        </td>
                        <td className="px-4 py-3">
                          {canManageTarget ? (
                            <select
                              aria-label={isEn ? 'Change member role' : 'Modifier le rôle'}
                              value={m.role}
                              onChange={(e) =>
                                void handleChangeRole(m.id, e.target.value as OrgMemberRole)
                              }
                              className="px-2 py-1 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                            >
                              {assignableRolesFor(currentRole!).map((r) => (
                                <option key={r} value={r}>
                                  {isEn ? ROLE_LABELS[r].en : ROLE_LABELS[r].fr}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs text-[var(--text-primary)]">
                              {isEn ? ROLE_LABELS[m.role].en : ROLE_LABELS[m.role].fr}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                          {m.status === 'active'
                            ? isEn ? 'Active' : 'Actif'
                            : m.status === 'invited'
                              ? isEn ? 'Invited' : 'Invité'
                              : isEn ? 'Suspended' : 'Suspendu'}
                        </td>
                        <td className="px-4 py-3 text-xs text-[var(--text-secondary)] tabular-nums">
                          {formatDateTime(m.joinedAt || m.createdAt, isEn)}
                        </td>
                        <td className="px-6 py-3 text-right">
                          {canRemoveTarget ? (
                            <button
                              type="button"
                              onClick={() => void handleRemoveMember(m.id)}
                              className="inline-flex items-center justify-center p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                              aria-label={isEn ? 'Remove member' : 'Retirer le membre'}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          ) : (
                            <span className="text-xs text-[var(--text-tertiary)]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: AUDIT LOG */}
      {activeTab === 'audit' && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center gap-2">
            <History className="w-4 h-4 text-[var(--text-secondary)]" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {isEn ? 'Organization activity log' : 'Journal d’activité de l’entreprise'}
            </h2>
          </div>
          {auditLogs.length === 0 ? (
            <p className="px-6 py-8 text-sm text-[var(--text-secondary)]">
              {isEn ? 'No activity recorded yet.' : 'Aucune action enregistrée pour le moment.'}
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {auditLogs.map((log) => (
                <div key={log.id} className="px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <p className="font-medium text-[var(--text-primary)]">{log.action}</p>
                    <p className="text-[var(--text-secondary)]">
                      {log.resourceType}
                      {log.resourceId ? ` · ${log.resourceId}` : ''}
                    </p>
                  </div>
                  <span className="text-[var(--text-secondary)] tabular-nums">
                    {formatDateTime(log.createdAt, isEn)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: FREE JOB POSTINGS */}
      {activeTab === 'offers' && currentOrg && (
        <JobPostingsManager
          orgId={currentOrg.id}
          defaultCountry={currentOrg.country}
          defaultSector={currentOrg.sector}
          permissions={permissionsSet}
          language={language}
          bearerToken={bearerToken}
        />
      )}

      {/* TAB: NATIVE ATS */}
      {activeTab === 'ats' && currentOrg && (
        <AtsPipelineView
          orgId={currentOrg.id}
          permissions={permissionsSet}
          language={language}
          bearerToken={bearerToken}
        />
      )}

      {/* TAB: ATS BILLING (PAYSTACK) */}
      {activeTab === 'billing' && currentOrg && (
        <OrgBillingView
          orgId={currentOrg.id}
          businessEmail={currentOrg.businessEmail}
          permissions={permissionsSet}
          language={language}
          bearerToken={bearerToken}
        />
      )}

      {/* TAB: EXTERNAL HR INTEGRATIONS */}
      {activeTab === 'integrations' && currentOrg && (
        <OrgIntegrationsView
          orgId={currentOrg.id}
          language={language}
          bearerToken={bearerToken}
        />
      )}
    </div>
  );
};
