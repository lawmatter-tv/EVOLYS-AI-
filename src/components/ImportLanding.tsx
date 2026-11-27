import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  FileText,
  FileUp,
  Globe,
  Linkedin,
  Loader2,
  Lock,
  Target,
  Upload,
} from 'lucide-react';
import { AppLanguage, SavedCvHistoryItem, UserAccountProfile } from '../types';
import { SAMPLE_CVS } from '../data/sampleCv';
import {
  connectLinkedInViaOAuthPopup,
  getLinkedInStatusRequest,
  importLinkedInUrlRequest,
  LinkedInProfilePayload,
} from '../utils/api';
import { CollapsibleSection } from './CollapsibleSection';

interface ImportLandingProps {
  language: AppLanguage;
  targetRole: string;
  onTargetRoleChange: (val: string) => void;
  isAnalyzing: boolean;
  error: string | null;
  onAnalyzeFile: (file: File) => void;
  onAnalyzeText: (text: string, fileName: string) => void;
  history: SavedCvHistoryItem[];
  onSelectHistory: (item: SavedCvHistoryItem) => void;
  currentUser?: UserAccountProfile | null;
  redeemedLinkedInProfile?: LinkedInProfilePayload | null;
  isBusinessUpgradeRequired?: boolean;
  onOpenBusinessUpgrade?: () => void;
}

export const ImportLanding: React.FC<ImportLandingProps> = ({
  language,
  targetRole,
  onTargetRoleChange,
  isAnalyzing,
  error,
  onAnalyzeFile,
  onAnalyzeText,
  history,
  onSelectHistory,
  currentUser,
  redeemedLinkedInProfile,
  isBusinessUpgradeRequired,
  onOpenBusinessUpgrade,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const liUrlInputRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<'file' | 'paste' | 'linkedin'>('file');
  const [pastedText, setPastedText] = useState('');
  const [pastedTitle, setPastedTitle] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [analysisStep, setAnalysisStep] = useState(0);

  const [liStatus, setLiStatus] = useState<{
    configured: boolean;
    redirectUri: string;
  } | null>(null);
  const [liLoading, setLiLoading] = useState(false);
  const [liUrl, setLiUrl] = useState('');
  const [liUrlLoading, setLiUrlLoading] = useState(false);
  const [liNotice, setLiNotice] = useState<string | null>(null);
  const [liError, setLiError] = useState<string | null>(null);
  const [liProfile, setLiProfile] = useState<LinkedInProfilePayload | null>(null);
  const [liName, setLiName] = useState('');
  const [liEmail, setLiEmail] = useState('');
  const [liHeadline, setLiHeadline] = useState('');
  const [liLocation, setLiLocation] = useState('');
  const [liBodyText, setLiBodyText] = useState('');

  const isEn = language === 'en';

  useEffect(() => {
    if (!isAnalyzing) {
      setAnalysisStep(0);
      return;
    }
    setAnalysisStep(1);
    const t1 = setTimeout(() => setAnalysisStep(2), 1800);
    const t2 = setTimeout(() => setAnalysisStep(3), 4000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [isAnalyzing]);

  const analysisSteps = isEn
    ? [
        'Extracting readable text and sections...',
        'Running 10 ATS formatting & structure checks...',
        'Auditing content impact without inventing facts...',
      ]
    : [
        'Extraction fidèle du texte et des sections...',
        'Audit technique ATS sur 10 critères de structure...',
        'Analyse rédactionnelle et pistes sans rien inventer...',
      ];

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onAnalyzeFile(files[0]);
  };

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pastedText.trim()) return;
    const title = pastedTitle.trim() || 'CV_Saisie_Manuelle.txt';
    onAnalyzeText(pastedText.trim(), title);
  };

  useEffect(() => {
    getLinkedInStatusRequest()
      .then((res) => setLiStatus({ configured: res.configured, redirectUri: res.redirectUri }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (redeemedLinkedInProfile) {
      setInputMode('linkedin');
      setLiProfile(redeemedLinkedInProfile);
      setLiName((prev) => prev || redeemedLinkedInProfile.fullName || '');
      setLiEmail((prev) => prev || redeemedLinkedInProfile.email || '');
      if (redeemedLinkedInProfile.locale) {
        setLiLocation((prev) => prev || redeemedLinkedInProfile.locale || '');
      }
      if (targetRole.trim()) {
        setLiHeadline((prev) => prev || targetRole.trim());
      }
      setLiNotice(
        isEn
          ? `LinkedIn profile connected for ${redeemedLinkedInProfile.fullName}. Add your experiences or import your LinkedIn PDF below to analyze.`
          : `Profil LinkedIn récupéré pour ${redeemedLinkedInProfile.fullName}. Complétez ou importez votre PDF LinkedIn ci-dessous puis analysez.`
      );
    }
  }, [redeemedLinkedInProfile, isEn, targetRole]);

  useEffect(() => {
    if (!currentUser) return;
    const full = `${currentUser.firstName} ${currentUser.lastName}`.trim();
    if (full) setLiName((prev) => prev || full);
    if (currentUser.email) setLiEmail((prev) => prev || currentUser.email);
    if (currentUser.locality) setLiLocation((prev) => prev || currentUser.locality);
  }, [currentUser]);

  const handleConnectLinkedIn = async () => {
    setInputMode('linkedin');
    setLiError(null);
    setLiNotice(null);

    if (!liStatus?.configured) {
      setTimeout(() => liUrlInputRef.current?.focus(), 80);
      setLiNotice(
        isEn
          ? 'Direct 1-click import: paste your LinkedIn profile link below (e.g. linkedin.com/in/your-name) or upload your LinkedIn PDF (More → Save to PDF).'
          : 'Import direct en 1 clic : collez votre lien LinkedIn ci-dessous (ex : linkedin.com/in/votre-nom) ou importez votre PDF LinkedIn (Plus → Enregistrer au format PDF).'
      );
      return;
    }

    setLiLoading(true);
    try {
      const profile = await connectLinkedInViaOAuthPopup();
      if (!profile) {
        // Mobile redirect flow initiated cleanly
        return;
      }
      setLiProfile(profile);
      setLiName(profile.fullName || '');
      setLiEmail(profile.email || '');
      if (!liLocation && profile.locale) {
        setLiLocation(profile.locale);
      }
      if (!liHeadline && targetRole.trim()) {
        setLiHeadline(targetRole.trim());
      }
      setLiNotice(
        isEn
          ? `LinkedIn identity retrieved for ${profile.fullName}. Complete with your profile URL or LinkedIn PDF.`
          : `Compte LinkedIn récupéré pour ${profile.fullName}. Vous pouvez aussi extraire votre URL LinkedIn ci-dessous.`
      );
    } catch (err) {
      setLiError(err instanceof Error ? err.message : 'Erreur de connexion LinkedIn.');
    } finally {
      setLiLoading(false);
    }
  };

  const handleImportLinkedInUrl = async () => {
    if (!liUrl.trim()) {
      setLiError(
        isEn
          ? 'Please enter a valid LinkedIn profile URL (e.g. https://www.linkedin.com/in/...).'
          : 'Saisissez le lien de votre profil LinkedIn (ex : https://www.linkedin.com/in/...).'
      );
      return;
    }
    setLiUrlLoading(true);
    setLiError(null);
    setLiNotice(null);
    try {
      const res = await importLinkedInUrlRequest({
        profileUrl: liUrl.trim(),
        language,
      });
      if (res.fullName) setLiName(res.fullName);
      if (res.headline) {
        setLiHeadline(res.headline);
        if (!targetRole.trim()) onTargetRoleChange(res.headline);
      }
      if (res.location) setLiLocation(res.location);
      const combinedBody = [
        res.summary,
        res.experiencesText,
        res.skills.length > 0 ? `Compétences : ${res.skills.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n')
        .trim();
      if (combinedBody) {
        setLiBodyText(combinedBody);
      }
      setLiNotice(
        res.found
          ? isEn
            ? `LinkedIn profile data imported for ${res.fullName || 'your account'}. Review or complete before analyzing.`
            : `Données LinkedIn importées pour ${res.fullName || 'votre profil'}. Vérifiez ou complétez ci-dessous avant d’analyser.`
          : isEn
            ? 'LinkedIn limits automated reading on private profiles — name pre-filled! Upload your LinkedIn PDF in 1 click or paste your summary below.'
            : 'LinkedIn protège ce profil privé : nom pré-rempli ! Importez votre PDF LinkedIn en 1 clic ou collez votre résumé ci-dessous.'
      );
    } catch (err) {
      setLiError(err instanceof Error ? err.message : 'Impossible de lire ce lien LinkedIn.');
    } finally {
      setLiUrlLoading(false);
    }
  };

  const handleLinkedInAnalyzeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedName = (liName || liProfile?.fullName || '').trim();
    const resolvedHeadline = (liHeadline || targetRole || '').trim();
    const sections = [
      resolvedName || (isEn ? 'LinkedIn Candidate' : 'Candidat LinkedIn'),
      resolvedHeadline,
      [liEmail || liProfile?.email, liLocation].filter(Boolean).join(' · '),
      '',
      liBodyText.trim(),
    ]
      .filter((line, idx) => idx < 3 ? Boolean(line) : true)
      .join('\n')
      .trim();

    if (sections.length < 20) {
      setLiError(
        isEn
          ? 'Please connect LinkedIn or add your headline/experience summary before analyzing.'
          : 'Connectez votre compte LinkedIn ou ajoutez votre titre et résumé d’expérience avant de lancer l’analyse.'
      );
      return;
    }

    const safeFileName = `LinkedIn_${(resolvedName || 'Profil').replace(/\s+/g, '_')}.txt`;
    onAnalyzeText(sections, safeFileName);
  };

  const capabilities = isEn
    ? [
        'ATS Format Score & 10 technical checks',
        'Line-by-line AI rewrites (nothing fabricated)',
        'One-click CV recreation & vector ATS PDF',
        'Job offer keyword match, 5 Giants & Cover letter',
      ]
    : [
        'Score ATS & 10 vérifications de lisibilité',
        'Retour IA ligne par ligne (rien d’inventé)',
        'Recréation complète du CV + export PDF ATS',
        'Comparaison d’offres, 5 géants, lettre & entretien',
      ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 lg:py-12 space-y-6 sm:space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Primary Action Column */}
        <section className="lg:col-span-7 bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-4 sm:p-8 space-y-5 sm:space-y-6">
          <div className="space-y-2.5">
            <p className="text-xs font-semibold tracking-wider text-[var(--accent-text)] uppercase">
              {isEn
                ? 'EVOLYS · Training · Employability · Digital Solutions'
                : 'EVOLYS · Formation · Employabilité · Solutions Numériques'}
            </p>
            <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)] text-balance leading-[1.15]">
              {isEn
                ? 'See your CV through the eyes of an ATS'
                : 'Voyez votre CV avec les yeux d’un ATS'}
            </h1>
            <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-2xl leading-relaxed">
              {isEn
                ? 'Inspect how recruiter software reads your CV, fix weak phrasing without fabricating facts, and recreate a clean ATS-ready PDF.'
                : 'Découvrez comment les logiciels de recrutement lisent votre CV, corrigez-le sans rien inventer et recréez un PDF propre prêt pour l’ATS.'}
            </p>
          </div>

          {/* Target Role */}
          <div>
            <label
              htmlFor="target-role-input"
              className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5"
            >
              {isEn
                ? 'Target job title (optional)'
                : 'Poste visé (optionnel — affine les mots-clés et la recréation)'}
            </label>
            <div className="relative">
              <Target className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="target-role-input"
                type="text"
                value={targetRole}
                onChange={(e) => onTargetRoleChange(e.target.value)}
                placeholder={
                  isEn
                    ? 'e.g., Digital Project Manager, Nurse, Accountant...'
                    : 'Ex : Chef de projet numérique, Infirmière auxiliaire, Comptable...'
                }
                className="w-full min-h-[44px] pl-10 pr-4 py-2.5 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-xl text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)]"
              />
            </div>
            {currentUser?.profileLocked && (
              <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--accent-text)]">
                <Lock className="w-3 h-3 shrink-0" />
                {isEn
                  ? `Personal profile (${currentUser.firstName} ${currentUser.lastName}) stays protected even when analyzing another person's CV.`
                  : `Votre profil personnel (${currentUser.firstName} ${currentUser.lastName}) reste protégé même si vous analysez le CV d’un tiers.`}
              </p>
            )}
          </div>

          {/* Segmented Input Mode + Direct Fetch LinkedIn Profile CTA */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-[var(--bg-elevated)] border-2 border-[var(--border-strong)] rounded-xl w-fit max-w-full overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setInputMode('file')}
                className={`min-h-[38px] px-3.5 sm:px-4 py-1.5 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  inputMode === 'file'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-b-2 border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {isEn ? 'Import File' : 'Importer un fichier'}
              </button>
              <button
                type="button"
                onClick={() => setInputMode('paste')}
                className={`min-h-[38px] px-3.5 sm:px-4 py-1.5 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  inputMode === 'paste'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-b-2 border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {isEn ? 'Paste Text' : 'Coller le texte'}
              </button>
              <button
                type="button"
                onClick={() => setInputMode('linkedin')}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-1.5 text-xs font-bold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  inputMode === 'linkedin'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] border border-b-2 border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Linkedin className="w-3.5 h-3.5" />
                LinkedIn
              </button>
            </div>

            <button
              type="button"
              disabled={liLoading}
              onClick={handleConnectLinkedIn}
              aria-label="Fetch LinkedIn Profile"
              className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#0A66C2] hover:bg-[#004182] border-2 border-[#0A66C2] border-b-4 border-b-[#004182] active:border-b-2 active:translate-y-[1px] disabled:opacity-60 rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              {liLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Linkedin className="w-3.5 h-3.5" />
              )}
              {isEn ? 'Fetch LinkedIn Profile' : 'Récupérer profil LinkedIn'}
            </button>
          </div>

          {/* Shared hidden file input so File tab & LinkedIn PDF 1-click button both work */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.doc,.txt,.md,.png,.jpg,.jpeg"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {inputMode === 'file' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFiles(e.dataTransfer.files);
              }}
              className={`border-2 border-dashed rounded-2xl p-7 text-center transition-colors ${
                isDragging
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-strong)] bg-[var(--bg-grouped)] hover:border-[var(--accent)]'
              }`}
            >
              <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center mx-auto">
                {isAnalyzing ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : (
                  <FileUp className="w-6 h-6" />
                )}
              </div>

              {isAnalyzing ? (
                <div className="mt-4 max-w-sm mx-auto space-y-2.5">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {analysisSteps[Math.max(0, analysisStep - 1)]}
                  </p>
                  <div className="h-1.5 w-full bg-[var(--bg-elevated)] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-500 rounded-full"
                      style={{ width: `${Math.min(92, analysisStep * 32)}%` }}
                    />
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                    {isEn ? `Step ${analysisStep}/3` : `Étape ${analysisStep}/3`}
                  </p>
                </div>
              ) : (
                <>
                  <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
                    {isEn
                      ? 'Drop your CV here or choose a file'
                      : 'Déposez votre CV ici ou sélectionnez un fichier'}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {isEn
                      ? 'PDF, DOCX, DOC, TXT or clear image · ATS score in seconds'
                      : 'PDF, DOCX, DOC, TXT ou image · Score ATS en quelques secondes'}
                  </p>
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-5 min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] disabled:opacity-60 rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    {isEn ? 'Import CV' : 'Importer votre CV'}
                  </button>
                </>
              )}
            </div>
          ) : inputMode === 'paste' ? (
            <form onSubmit={handlePasteSubmit} className="space-y-3">
              <input
                type="text"
                value={pastedTitle}
                onChange={(e) => setPastedTitle(e.target.value)}
                placeholder={
                  isEn ? 'Candidate or file label (optional)' : 'Nom du candidat ou libellé (optionnel)'
                }
                className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
              />
              <textarea
                rows={7}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder={
                  isEn
                    ? 'Paste the full CV text here...'
                    : 'Collez ici le texte intégral du CV à analyser et recréer...'
                }
                className="w-full p-3.5 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] resize-y"
              />
              <div className="flex items-center justify-between gap-4">
                <button
                  type="submit"
                  disabled={isAnalyzing || !pastedText.trim()}
                  className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] disabled:opacity-60 rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isAnalyzing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ArrowRight className="w-4 h-4" />
                  )}
                  {isAnalyzing
                    ? analysisSteps[Math.max(0, analysisStep - 1)]
                    : isEn
                      ? 'Analyze CV'
                      : 'Analyser ce CV'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleLinkedInAnalyzeSubmit} className="space-y-4">
              <div className="p-4 rounded-2xl bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <p className="text-sm font-bold text-[var(--text-primary)]">
                      {isEn
                        ? 'Import from LinkedIn (URL, PDF or OAuth)'
                        : 'Importer depuis LinkedIn (Lien, PDF ou Connexion)'}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {isEn
                        ? 'Paste your LinkedIn profile URL or upload the PDF exported from LinkedIn (More → Save to PDF).'
                        : 'Collez votre lien LinkedIn ou importez directement le PDF LinkedIn (Plus → Enregistrer au format PDF).'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isAnalyzing}
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap cursor-pointer"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                      {isEn ? 'Upload LinkedIn PDF' : 'Importer PDF LinkedIn'}
                    </button>
                    {liStatus?.configured && (
                      <button
                        type="button"
                        disabled={liLoading}
                        onClick={handleConnectLinkedIn}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-[#0A66C2] hover:bg-[#004182] border-2 border-[#0A66C2] border-b-4 border-b-[#004182] active:border-b-2 active:translate-y-[1px] disabled:opacity-60 rounded-xl transition-all whitespace-nowrap cursor-pointer"
                      >
                        {liLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Linkedin className="w-3.5 h-3.5" />
                        )}
                        {liProfile
                          ? isEn
                            ? 'Reconnect'
                            : 'Reconnecter'
                          : 'OAuth LinkedIn'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Zero-config LinkedIn URL Extraction */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Globe className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      ref={liUrlInputRef}
                      type="url"
                      value={liUrl}
                      onChange={(e) => setLiUrl(e.target.value)}
                      placeholder="https://www.linkedin.com/in/votre-profil"
                      className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={liUrlLoading}
                    onClick={handleImportLinkedInUrl}
                    className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#0A66C2] hover:bg-[#004182] border-2 border-[#0A66C2] border-b-4 border-b-[#004182] active:border-b-2 active:translate-y-[1px] disabled:opacity-60 rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {liUrlLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Linkedin className="w-3.5 h-3.5" />
                    )}
                    {isEn ? 'Fetch Profile URL' : 'Extraire ce profil'}
                  </button>
                </div>

                {liProfile && (
                  <div
                    className="flex items-center gap-3 p-3 rounded-xl border border-[var(--border-hairline)]"
                    style={{ backgroundColor: 'var(--status-ok-bg)' }}
                  >
                    {liProfile.picture ? (
                      <img
                        src={liProfile.picture}
                        alt={liProfile.fullName}
                        className="w-10 h-10 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#0A66C2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                        <Linkedin className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                        {liProfile.fullName}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] truncate">
                        {liProfile.email || (isEn ? 'LinkedIn verified account' : 'Compte LinkedIn vérifié')}
                      </p>
                    </div>
                  </div>
                )}

                {liNotice && (
                  <p className="text-xs font-medium" style={{ color: 'var(--status-ok)' }}>
                    {liNotice}
                  </p>
                )}

                {liError && (
                  <p className="text-xs font-medium" style={{ color: 'var(--status-err)' }}>
                    {liError}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={liName}
                  onChange={(e) => setLiName(e.target.value)}
                  placeholder={isEn ? 'Full Name (LinkedIn)' : 'Nom complet (LinkedIn)'}
                  className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl text-[var(--text-primary)]"
                />
                <input
                  type="email"
                  value={liEmail}
                  onChange={(e) => setLiEmail(e.target.value)}
                  placeholder="E-mail"
                  className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl text-[var(--text-primary)]"
                />
                <input
                  type="text"
                  value={liHeadline}
                  onChange={(e) => setLiHeadline(e.target.value)}
                  placeholder={
                    isEn ? 'LinkedIn Headline / Current Role' : 'Titre du profil LinkedIn / Poste'
                  }
                  className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl text-[var(--text-primary)]"
                />
                <input
                  type="text"
                  value={liLocation}
                  onChange={(e) => setLiLocation(e.target.value)}
                  placeholder={isEn ? 'City / Country' : 'Ville / Pays'}
                  className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl text-[var(--text-primary)]"
                />
              </div>

              <textarea
                rows={5}
                value={liBodyText}
                onChange={(e) => setLiBodyText(e.target.value)}
                placeholder={
                  isEn
                    ? 'Paste your LinkedIn About, Experiences, Education & Skills (or leave brief notes to build your CV)...'
                    : 'Collez ici vos rubriques LinkedIn (À propos, Expériences, Formation, Compétences) pour pré-remplir la recréation de votre CV...'
                }
                className="w-full p-3.5 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-xl text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] resize-y"
              />

              <button
                type="submit"
                disabled={isAnalyzing}
                className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] disabled:opacity-60 rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAnalyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowRight className="w-4 h-4" />
                )}
                {isEn ? 'Build & Analyze CV from LinkedIn' : 'Créer & Analyser le CV LinkedIn'}
              </button>
            </form>
          )}

          {error && (
            <div
              role="alert"
              className="p-4 rounded-2xl text-sm border-2 border-b-4 space-y-3"
              style={{
                backgroundColor: 'var(--status-err-bg)',
                color: 'var(--status-err)',
                borderColor: 'var(--status-err)',
              }}
            >
              <p>{error}</p>
              {isBusinessUpgradeRequired && onOpenBusinessUpgrade && (
                <button
                  type="button"
                  onClick={onOpenBusinessUpgrade}
                  className="min-h-[38px] inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
                >
                  {isEn
                    ? 'Upgrade to Business Plan ($2.99/mo)'
                    : 'Passer au compte Business (2,99 $/mois)'}
                </button>
              )}
            </div>
          )}

          {/* Quick-Test Samples */}
          <div className="pt-4 border-t-2 border-[var(--border-hairline)]">
            <p className="text-xs font-semibold text-[var(--text-secondary)] mb-2.5">
              {isEn ? 'Test with a sample CV:' : 'Tester avec un CV exemple :'}
            </p>
            <div className="flex flex-wrap gap-2">
              {SAMPLE_CVS.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => {
                    onTargetRoleChange(sample.targetRole);
                    onAnalyzeText(sample.text, sample.fileName);
                  }}
                  className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  {sample.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Secondary Column: Collapsible How it works & Recent Sessions */}
        <aside className="lg:col-span-5 space-y-5">
          <CollapsibleSection
            title={isEn ? 'How it works' : 'Comment ça marche'}
            metaText="3 étapes"
            defaultOpen={false}
            hideLabel={isEn ? 'Hide' : 'Masquer'}
            showLabel={isEn ? 'Show' : 'Afficher'}
          >
            <ol className="mt-3 divide-y divide-[var(--border-hairline)]">
              {[
                {
                  step: '1',
                  title: isEn ? 'Import your CV (PDF, DOCX or DOC)' : 'Importez votre CV (PDF, DOCX ou DOC)',
                  detail: isEn
                    ? 'Upload any file or paste text directly.'
                    : 'Importez un fichier ou collez le texte brut.',
                },
                {
                  step: '2',
                  title: isEn ? 'Get Format & Content ATS scores' : 'Obtenez le double score Format & Contenu',
                  detail: isEn
                    ? '10 technical checks plus writing impact diagnostics.'
                    : '10 critères ATS techniques et analyse rédactionnelle.',
                },
                {
                  step: '3',
                  title: isEn
                    ? 'Fix, recreate PDF, match offers & prep'
                    : 'Corrigez, recréez en PDF et préparez l’entretien',
                  detail: isEn
                    ? 'Everything stays strictly faithful to your real background.'
                    : 'Rien n’est inventé : 100 % fidèle au parcours réel.',
                },
              ].map((item) => (
                <li key={item.step} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3.5">
                  <span className="w-7 h-7 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-mono-tabular text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    {item.step}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">{item.title}</p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">{item.detail}</p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-4 pt-3 border-t border-[var(--border-hairline)] space-y-2">
              {capabilities.map((cap) => (
                <div key={cap} className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)]">
                  <CheckCircle2 className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>{cap}</span>
                </div>
              ))}
            </div>
          </CollapsibleSection>

          {/* Saved Sessions */}
          {history.length > 0 && (
            <CollapsibleSection
              title={isEn ? 'Recent CV Sessions' : 'CV récents'}
              metaText={`${history.length}`}
              defaultOpen
              hideLabel={isEn ? 'Hide' : 'Masquer'}
              showLabel={isEn ? 'Show' : 'Afficher'}
            >
              <div className="divide-y divide-[var(--border-hairline)] pt-2">
                {history.slice(0, 4).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectHistory(item)}
                    className="w-full min-h-[52px] py-3 flex items-center justify-between gap-3 text-left hover:opacity-80 transition-opacity cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {item.candidateName}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] font-mono-tabular mt-0.5">
                        Format {item.formatScore} · Contenu {item.contentScore}
                        {item.recreated ? (isEn ? ' · Recreated' : ' · Recréé') : ''}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                  </button>
                ))}
              </div>
            </CollapsibleSection>
          )}
        </aside>
      </div>
    </div>
  );
};
