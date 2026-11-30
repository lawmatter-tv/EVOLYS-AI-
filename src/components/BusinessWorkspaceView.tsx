import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Download,
  FileEdit,
  FileText,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  BusinessClientRecord,
  StructuredCvData,
  UserAccountProfile,
} from '../types';
import {
  deleteBusinessClientRequest,
  fetchBusinessClientsRequest,
  saveBusinessClientRequest,
} from '../utils/api';
import { exportCvToPdf } from '../utils/pdfExport';

interface BusinessWorkspaceViewProps {
  language: AppLanguage;
  currentUser: UserAccountProfile;
  bearerToken: string | null;
  currentActiveCv?: StructuredCvData | null;
  currentActiveAtsScore?: number;
  onOpenBusinessBilling: () => void;
  onLoadClientIntoStudio: (client: BusinessClientRecord) => void;
}

const EMPTY_CLIENT_CV: StructuredCvData = {
  fullName: '',
  headline: '',
  email: '',
  phone: '',
  location: '',
  links: [],
  summary: '',
  experiences: [],
  education: [],
  skills: [],
  languages: [],
  certifications: [],
};

export const BusinessWorkspaceView: React.FC<BusinessWorkspaceViewProps> = ({
  language,
  currentUser,
  bearerToken,
  currentActiveCv,
  currentActiveAtsScore = 78,
  onOpenBusinessBilling,
  onLoadClientIntoStudio,
}) => {
  const isEn = language === 'en';
  const isBusiness =
    Boolean(currentUser.isAdmin) ||
    ((currentUser.plan === 'business' || currentUser.plan === 'premium') &&
      (currentUser.subscriptionStatus === 'active' ||
        currentUser.subscriptionStatus === 'trialing'));

  const [clients, setClients] = useState<BusinessClientRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [targetRole, setTargetRole] = useState('');
  const [location, setLocation] = useState('');
  const [summary, setSummary] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [experienceText, setExperienceText] = useState('');
  const [educationText, setEducationText] = useState('');
  const [notes, setNotes] = useState('');

  const loadClients = async () => {
    if (!isBusiness) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchBusinessClientsRequest(bearerToken);
      setClients(res.clients || []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger les dossiers clients Business.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadClients();
  }, [isBusiness, bearerToken]);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.clientName.toLowerCase().includes(q) ||
        (c.targetRole || '').toLowerCase().includes(q) ||
        (c.clientEmail || '').toLowerCase().includes(q) ||
        (c.notes || '').toLowerCase().includes(q)
    );
  }, [clients, search]);

  const avgAts = useMemo(() => {
    if (clients.length === 0) return 0;
    const sum = clients.reduce((acc, c) => acc + (c.atsScore || 0), 0);
    return Math.round(sum / clients.length);
  }, [clients]);

  const openNewForm = (prefillFromActive = false) => {
    setError(null);
    setNotice(null);
    if (prefillFromActive && currentActiveCv) {
      setEditingId(undefined);
      setClientName(currentActiveCv.fullName || '');
      setClientEmail(currentActiveCv.email || '');
      setClientPhone(currentActiveCv.phone || '');
      setTargetRole(currentActiveCv.headline || '');
      setLocation(currentActiveCv.location || '');
      setSummary(currentActiveCv.summary || '');
      setSkillsText((currentActiveCv.skills || []).join(', '));
      setExperienceText(
        (currentActiveCv.experiences || [])
          .map((e) => `${e.role} | ${e.company} | ${e.period}\n${(e.bullets || []).join('\n')}`)
          .join('\n\n')
      );
      setEducationText(
        (currentActiveCv.education || [])
          .map((ed) => `${ed.degree} | ${ed.school} | ${ed.period}`)
          .join('\n')
      );
      setNotes('');
    } else {
      setEditingId(undefined);
      setClientName('');
      setClientEmail('');
      setClientPhone('');
      setTargetRole('');
      setLocation(currentUser.locality || '');
      setSummary('');
      setSkillsText('');
      setExperienceText('');
      setEducationText('');
      setNotes('');
    }
    setFormOpen(true);
  };

  const openEditForm = (client: BusinessClientRecord) => {
    setError(null);
    setNotice(null);
    setEditingId(client.id);
    setClientName(client.clientName);
    setClientEmail(client.clientEmail || client.cvData.email || '');
    setClientPhone(client.clientPhone || client.cvData.phone || '');
    setTargetRole(client.targetRole || client.cvData.headline || '');
    setLocation(client.cvData.location || '');
    setSummary(client.cvData.summary || '');
    setSkillsText((client.cvData.skills || []).join(', '));
    setExperienceText(
      (client.cvData.experiences || [])
        .map((e) => `${e.role} | ${e.company} | ${e.period}\n${(e.bullets || []).join('\n')}`)
        .join('\n\n')
    );
    setEducationText(
      (client.cvData.education || [])
        .map((ed) => `${ed.degree} | ${ed.school} | ${ed.period}`)
        .join('\n')
    );
    setNotes(client.notes || '');
    setFormOpen(true);
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim()) {
      setError(isEn ? 'Client name is required.' : 'Le nom complet du client est requis.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const existingClient = editingId ? clients.find((c) => c.id === editingId) : undefined;
      const baseCv: StructuredCvData = existingClient?.cvData
        ? { ...existingClient.cvData }
        : { ...EMPTY_CLIENT_CV };

      const parsedExperiences = experienceText
        .split(/\n{2,}/)
        .map((block) => block.trim())
        .filter(Boolean)
        .map((block) => {
          const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
          const headerParts = (lines[0] || '').split('|').map((s) => s.trim());
          return {
            role: headerParts[0] || targetRole || 'Poste',
            company: headerParts[1] || 'Entreprise',
            period: headerParts[2] || '',
            location: '',
            bullets: lines.slice(1).map((b) => b.replace(/^[•\-*]\s*/, '')),
          };
        });

      const parsedEducation = educationText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const parts = line.split('|').map((s) => s.trim());
          return {
            degree: parts[0] || line,
            school: parts[1] || '',
            period: parts[2] || '',
            details: '',
          };
        });

      const nextCv: StructuredCvData = {
        ...baseCv,
        fullName: clientName.trim(),
        headline: targetRole.trim(),
        email: clientEmail.trim(),
        phone: clientPhone.trim(),
        location: location.trim(),
        summary: summary.trim(),
        skills: skillsText
          .split(/[,;\n]/)
          .map((s) => s.trim())
          .filter(Boolean),
        experiences: parsedExperiences.length > 0 ? parsedExperiences : baseCv.experiences,
        education: parsedEducation.length > 0 ? parsedEducation : baseCv.education,
      };

      const res = await saveBusinessClientRequest(bearerToken, {
        id: editingId,
        clientName: clientName.trim(),
        clientEmail: clientEmail.trim() || undefined,
        clientPhone: clientPhone.trim() || undefined,
        targetRole: targetRole.trim() || undefined,
        atsScore: existingClient?.atsScore || currentActiveAtsScore || 78,
        notes: notes.trim() || undefined,
        cvData: nextCv,
      });

      setClients(res.clients);
      setFormOpen(false);
      setNotice(
        isEn
          ? `Client dossier saved for ${res.client.clientName}.`
          : `Dossier client enregistré pour ${res.client.clientName}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde du client.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClient = async (client: BusinessClientRecord) => {
    setError(null);
    setNotice(null);
    try {
      await deleteBusinessClientRequest(bearerToken, client.id);
      setClients((prev) => prev.filter((c) => c.id !== client.id));
      setNotice(
        isEn
          ? `Deleted dossier for ${client.clientName}.`
          : `Dossier supprimé pour ${client.clientName}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer ce dossier.');
    }
  };

  if (!isBusiness) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
        <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-6 sm:p-10 space-y-6">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent-text)]">
            <Building2 className="w-4 h-4" />
            {isEn ? 'EVOLYS Business & Agency · $2.99/mo' : 'EVOLYS Business & Agence · 2,99 $/mois'}
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
              {isEn
                ? 'Manage & recreate CVs for your clients professionally'
                : 'Créez et gérez les CV de vos clients en toute légalité'}
            </h1>
            <p className="text-sm text-[var(--text-secondary)] max-w-2xl leading-relaxed">
              {isEn
                ? 'The $0.99/mo Personal plan is strictly limited to your own CV. If you edit, format, or recreate CVs for other people as a service, upgrade to the EVOLYS Business Account ($2.99/mo · 1,800 FCFA).'
                : 'Le forfait Personnel à 0,99 $/mois est strictement réservé à votre propre CV. Si vous modifiez ou créez des CV pour d’autres personnes (prestation, secrétariat, cybercafé, cabinet RH), activez le compte Business à 2,99 $/mois (1 800 FCFA).'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              {
                title: isEn ? 'Unlimited Client CVs' : 'CV clients illimités',
                desc: isEn
                  ? 'Analyze, rebuild, tailor and export CVs for dozens of different people without AI anti-abuse blocks.'
                  : 'Analysez, recréez, adaptez et exportez les CV de vos clients sans blocage de sécurité.',
              },
              {
                title: isEn ? 'Dedicated Client Dossiers' : 'Portefeuille dossiers clients',
                desc: isEn
                  ? 'Store each client’s CV, contact details, target role, ATS score and private agency notes.'
                  : 'Conservez chaque dossier client (coordonnées, poste visé, score ATS, notes) dans votre espace.',
              },
              {
                title: isEn ? '1-Click Client PDF Pack' : 'Export PDF ATS par client',
                desc: isEn
                  ? 'Generate clean ATS-ready PDFs and tailored cover letters per client in seconds.'
                  : 'Générez des PDF ATS et lettres de motivation sur mesure pour chaque client en 1 clic.',
              },
              {
                title: isEn ? 'Protected Account Standing' : 'Conformité & Protection du compte',
                desc: isEn
                  ? 'Avoid automatic warnings and permanent account suspension triggered by multi-CV activity on $0.99 plans.'
                  : 'Évitez les avertissements IA et la suppression définitive appliqués aux comptes 0,99 $ utilisés commercialement.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="p-4 rounded-2xl bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] space-y-1.5"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--accent-text)]">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{item.title}</span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>

          <div className="pt-4 flex flex-wrap items-center justify-between gap-4 border-t-2 border-[var(--border-hairline)]">
            <div>
              <p className="text-lg font-extrabold font-mono-tabular text-[var(--text-primary)]">
                2,99 $ / mois{' '}
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  (≈ 1 800 FCFA via Paystack)
                </span>
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {isEn
                  ? 'Instant activation after Paystack checkout'
                  : 'Activation immédiate après paiement Paystack'}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenBusinessBilling}
              className="min-h-[46px] inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              {isEn ? 'Upgrade to Business ($2.99/mo)' : 'Passer au compte Business (2,99 $/mois)'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6">
      {/* Business Header */}
      <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
            <Building2 className="w-4 h-4" />
            {isEn ? 'EVOLYS Business Agency Portal' : 'Espace Business & Agence EVOLYS'}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            {isEn ? 'Client CV Portfolio & Multi-Profile Studio' : 'Portefeuille CV Clients & Studio Agence'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {isEn
              ? 'Manage third-party client CVs, reload any dossier into the ATS analyzer/recreator, and export PDFs.'
              : 'Enregistrez les CV de vos clients, rechargez-les dans l’éditeur ATS et exportez leurs dossiers PDF.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentActiveCv && (
            <button
              type="button"
              onClick={() => openNewForm(true)}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[var(--accent-text)] bg-[var(--accent-soft)] border-2 border-b-4 border-[var(--accent)]/40 hover:border-[var(--accent)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              {isEn ? 'Save Current CV as Client' : 'Enregistrer le CV actif comme client'}
            </button>
          )}
          <button
            type="button"
            onClick={() => openNewForm(false)}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            {isEn ? 'New Client Dossier' : 'Nouveau dossier client'}
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-2xl p-4 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {isEn ? 'Active Client Dossiers' : 'Dossiers clients enregistrés'}
          </p>
          <p className="text-2xl font-extrabold font-mono-tabular text-[var(--text-primary)]">
            {clients.length}
          </p>
        </div>
        <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-2xl p-4 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {isEn ? 'Average Client ATS' : 'Score ATS moyen clients'}
          </p>
          <p className="text-2xl font-extrabold font-mono-tabular text-[var(--accent-text)]">
            {avgAts > 0 ? `${avgAts}/100` : '—'}
          </p>
        </div>
        <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-2xl p-4 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {isEn ? 'Agency License' : 'Licence Business'}
          </p>
          <p className="text-sm font-bold text-[var(--accent-text)] pt-1">
            {currentUser.isAdmin ? 'Admin Illimité' : 'Business Actif · 2,99 $/mois'}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl border text-xs font-medium"
          style={{
            backgroundColor: 'var(--status-err-bg)',
            color: 'var(--status-err)',
            borderColor: 'var(--status-err)',
          }}
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          className="p-4 rounded-2xl border text-xs font-medium flex items-center gap-2"
          style={{
            backgroundColor: 'var(--status-ok-bg)',
            color: 'var(--status-ok)',
            borderColor: 'var(--status-ok)',
          }}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Client Create/Edit Drawer Form */}
      {formOpen && (
        <form
          onSubmit={handleSaveClient}
          className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--accent)] rounded-3xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              {editingId
                ? isEn
                  ? 'Edit Client Dossier'
                  : 'Modifier le dossier client'
                : isEn
                  ? 'Create New Client CV Dossier'
                  : 'Créer un nouveau dossier CV client'}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder={isEn ? 'Client Full Name *' : 'Nom complet du client *'}
              className="min-h-[42px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
            />
            <input
              type="text"
              value={targetRole}
              onChange={(e) => setTargetRole(e.target.value)}
              placeholder={isEn ? 'Target Job Title' : 'Poste / Titre visé'}
              className="min-h-[42px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
            />
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={isEn ? 'City / Country' : 'Ville / Pays'}
              className="min-h-[42px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
            />
            <input
              type="email"
              value={clientEmail}
              onChange={(e) => setClientEmail(e.target.value)}
              placeholder={isEn ? 'Client Email' : 'E-mail du client'}
              className="min-h-[42px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
            />
            <input
              type="text"
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
              placeholder={isEn ? 'Client Phone' : 'Téléphone du client'}
              className="min-h-[42px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
            />
            <input
              type="text"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder={isEn ? 'Skills (comma separated)' : 'Compétences (séparées par des virgules)'}
              className="min-h-[42px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
            />
          </div>

          <textarea
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={isEn ? 'Professional summary...' : 'Résumé professionnel du client...'}
            className="w-full p-3 text-xs bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <textarea
              rows={4}
              value={experienceText}
              onChange={(e) => setExperienceText(e.target.value)}
              placeholder={
                isEn
                  ? 'Experiences (format: Role | Company | Period, then bullets on next lines)'
                  : 'Expériences (ex : Poste | Entreprise | 2021-2024, puis missions à la ligne)'
              }
              className="w-full p-3 text-xs bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
            />
            <div className="space-y-3">
              <textarea
                rows={2}
                value={educationText}
                onChange={(e) => setEducationText(e.target.value)}
                placeholder={
                  isEn
                    ? 'Education (Degree | School | Year)'
                    : 'Formations (ex : Licence | Université | 2020)'
                }
                className="w-full p-3 text-xs bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
              />
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={isEn ? 'Private agency notes...' : 'Notes privées agence (tarif, livraison...)...'}
                className="w-full min-h-[40px] px-3 py-2 text-xs bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="min-h-[42px] px-4 py-2 text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              {isEn ? 'Cancel' : 'Annuler'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              {isEn ? 'Save Client Dossier' : 'Enregistrer le dossier client'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Client List */}
      <div className="space-y-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              isEn
                ? 'Search client by name, role, email...'
                : 'Rechercher un client par nom, poste, e-mail...'
            }
            className="w-full min-h-[42px] pl-10 pr-4 py-2 text-xs bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
          />
        </div>

        {loading ? (
          <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-10 text-center space-y-2">
            <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-text)] mx-auto" />
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn ? 'Loading client dossiers...' : 'Chargement des dossiers clients...'}
            </p>
          </div>
        ) : filteredClients.length === 0 ? (
          <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-10 text-center space-y-3">
            <Users className="w-8 h-8 text-[var(--accent-text)] mx-auto opacity-80" />
            <p className="text-sm font-bold text-[var(--text-primary)]">
              {isEn ? 'No client dossiers yet' : 'Aucun dossier client enregistré pour le moment'}
            </p>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
              {isEn
                ? 'Create a new client dossier or import any client CV from the Audit tab — all multi-client operations are unlocked on your Business account.'
                : 'Créez votre premier dossier client ci-dessus ou importez un CV client depuis l’onglet Analyse : votre compte Business vous autorise un nombre illimité de clients.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredClients.map((client) => (
              <article
                key={client.id}
                className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-[var(--text-primary)] truncate">
                        {client.clientName}
                      </h3>
                      <p className="text-xs text-[var(--accent-text)] font-semibold truncate">
                        {client.targetRole || client.cvData.headline || 'Profil client'}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono-tabular font-bold px-2.5 py-0.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] shrink-0">
                      ATS {client.atsScore}/100
                    </span>
                  </div>

                  <p className="text-xs text-[var(--text-secondary)] truncate">
                    {client.clientEmail || 'Sans e-mail'}
                    {client.clientPhone ? ` · ${client.clientPhone}` : ''}
                    {client.cvData.location ? ` · ${client.cvData.location}` : ''}
                  </p>

                  {client.notes && (
                    <p className="text-[11px] text-[var(--text-secondary)] italic">
                      Note : {client.notes}
                    </p>
                  )}

                  <p className="text-[10px] text-[var(--text-tertiary)] font-mono-tabular">
                    Mis à jour le {new Date(client.updatedAt).toLocaleString('fr-FR')}
                  </p>
                </div>

                <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onLoadClientIntoStudio(client)}
                    className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
                  >
                    <Briefcase className="w-3.5 h-3.5" />
                    {isEn ? 'Open in Studio' : 'Ouvrir & Recréer'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        exportCvToPdf(client.cvData, 'evolys-modern', language);
                      } catch (err) {
                        setError(
                          err instanceof Error ? err.message : 'Erreur lors de l’export PDF.'
                        );
                      }
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-grouped)] border-2 border-b-4 border-[var(--border-strong)] hover:border-[var(--accent)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(client)}
                    className="min-h-[40px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-grouped)] border-2 border-b-4 border-[var(--border-strong)] hover:border-[var(--accent)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
                  >
                    <FileEdit className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteClient(client)}
                    aria-label="Supprimer dossier"
                    className="min-h-[40px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-[var(--bg-grouped)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
                    style={{ color: 'var(--status-err)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
