import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCheck2,
  FileCode2,
  FileText,
  Linkedin,
  Loader2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  AppLanguage,
  CvAccentColor,
  CvAnalysisResult,
  CvTemplateStyle,
  RecreatedCvResult,
  StructuredCvData,
} from '../types';
import {
  connectLinkedInViaOAuthPopup,
  getLinkedInStatusRequest,
  importLinkedInUrlRequest,
  LinkedInProfilePayload,
  recreateCvRequest,
} from '../utils/api';
import { buildLinkedInProfileJson, buildLinkedInProfileText } from '../utils/cvFormat';
import { exportCvToPdf, resolveCvColorPreset } from '../utils/pdfExport';
import { TemplateSelection } from './TemplateSelection';

interface CvRecreatorStudioProps {
  analysis: CvAnalysisResult;
  recreatedResult: RecreatedCvResult | null;
  onRecreatedSaved: (res: RecreatedCvResult) => void;
  targetRole: string;
  language: AppLanguage;
  initialTab?: 'line-feedback' | 'recreate';
  onBackToAnalysis: () => void;
  redeemedLinkedInProfile?: LinkedInProfilePayload | null;
  onOpenBusinessUpgrade?: () => void;
}

type EditorSectionKey = 'identity' | 'summary' | 'experiences' | 'education' | 'skills';

export const CvRecreatorStudio: React.FC<CvRecreatorStudioProps> = ({
  analysis,
  recreatedResult,
  onRecreatedSaved,
  targetRole,
  language,
  initialTab = 'recreate',
  onBackToAnalysis,
  redeemedLinkedInProfile,
  onOpenBusinessUpgrade,
}) => {
  const isEn = language === 'en';
  const [activeTab, setActiveTab] = useState<'line-feedback' | 'recreate'>(initialTab);
  const [acceptedIds, setAcceptedIds] = useState<string[]>(() =>
    analysis.lineByLineFeedback.map((f) => f.id)
  );
  const [templateStyle, setTemplateStyle] = useState<CvTemplateStyle>('evolys-modern');
  const [accentColorId, setAccentColorId] = useState<CvAccentColor>('black');
  const [customInstructions, setCustomInstructions] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [genStep, setGenStep] = useState(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [businessUpgradeRequired, setBusinessUpgradeRequired] = useState(false);

  const [openSection, setOpenSection] = useState<EditorSectionKey>('experiences');
  const [linkedInPreviewMode, setLinkedInPreviewMode] = useState<'none' | 'text' | 'json'>('none');
  const [copiedKind, setCopiedKind] = useState<'text' | 'json' | null>(null);
  const [isFetchingLinkedIn, setIsFetchingLinkedIn] = useState(false);
  const [linkedInQuickUrl, setLinkedInQuickUrl] = useState('');
  const [editableCv, setEditableCv] = useState<StructuredCvData>(
    recreatedResult?.cv || analysis.structuredCv
  );

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (recreatedResult?.cv) {
      setEditableCv(recreatedResult.cv);
    } else {
      setEditableCv(analysis.structuredCv);
    }
  }, [recreatedResult, analysis]);

  useEffect(() => {
    if (redeemedLinkedInProfile) {
      setEditableCv((prev) => ({
        ...prev,
        fullName: redeemedLinkedInProfile.fullName || prev.fullName,
        email: redeemedLinkedInProfile.email || prev.email,
        location: prev.location || redeemedLinkedInProfile.locale || '',
      }));
    }
  }, [redeemedLinkedInProfile]);

  useEffect(() => {
    if (!isGenerating) {
      setGenStep(0);
      return;
    }
    setGenStep(1);
    const t1 = setTimeout(() => setGenStep(2), 1600);
    const t2 = setTimeout(() => setGenStep(3), 3600);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [isGenerating]);

  const toggleFeedbackAccept = (id: string) => {
    setAcceptedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleRecreateCv = async () => {
    setIsGenerating(true);
    setError(null);
    setBusinessUpgradeRequired(false);
    setStatusNotice(null);
    try {
      const acceptedRewrites = analysis.lineByLineFeedback.filter((item) =>
        acceptedIds.includes(item.id)
      );
      const result = await recreateCvRequest({
        extractedText: analysis.extractedText,
        structuredCv: analysis.structuredCv,
        acceptedLineRewrites: acceptedRewrites,
        targetRole,
        tone: templateStyle,
        customInstructions,
        language,
      });
      setEditableCv(result.cv);
      onRecreatedSaved(result);
      setStatusNotice(
        isEn
          ? 'CV recreated cleanly from your real profile. Review or edit sections below.'
          : 'CV recréé avec succès à partir de votre parcours réel. Modifiez ou exportez en PDF.'
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      setBusinessUpgradeRequired(code === 'BUSINESS_PLAN_REQUIRED');
      setError(err instanceof Error ? err.message : 'Erreur lors de la recréation du CV.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRevertToOriginal = () => {
    setEditableCv(analysis.structuredCv);
    setStatusNotice(
      isEn
        ? 'Reverted editor to original parsed CV content.'
        : 'Contenu rétabli à la version d’origine extraite du CV.'
    );
  };

  const updateCvField = <K extends keyof StructuredCvData>(
    key: K,
    value: StructuredCvData[K]
  ) => {
    setEditableCv((prev) => ({ ...prev, [key]: value }));
  };

  const updateExperience = (
    idx: number,
    patch: Partial<StructuredCvData['experiences'][number]>
  ) => {
    const next = [...editableCv.experiences];
    next[idx] = { ...next[idx], ...patch };
    updateCvField('experiences', next);
  };

  const addExperience = () => {
    updateCvField('experiences', [
      ...editableCv.experiences,
      {
        role: isEn ? 'Position Title' : 'Intitulé du poste',
        company: isEn ? 'Organization' : 'Entreprise / Organisation',
        period: '2024 - 2025',
        location: '',
        bullets: [
          isEn
            ? 'Key achievement with measurable outcome'
            : 'Réalisation clé avec résultat concret',
        ],
      },
    ]);
  };

  const removeExperience = (idx: number) => {
    updateCvField(
      'experiences',
      editableCv.experiences.filter((_, i) => i !== idx)
    );
  };

  const updateEducation = (
    idx: number,
    patch: Partial<StructuredCvData['education'][number]>
  ) => {
    const next = [...editableCv.education];
    next[idx] = { ...next[idx], ...patch };
    updateCvField('education', next);
  };

  const addEducation = () => {
    updateCvField('education', [
      ...editableCv.education,
      {
        degree: isEn ? 'Degree / Diploma' : 'Diplôme / Certification',
        school: isEn ? 'Institution' : 'Établissement',
        period: '2020 - 2023',
        details: '',
      },
    ]);
  };

  const removeEducation = (idx: number) => {
    updateCvField(
      'education',
      editableCv.education.filter((_, i) => i !== idx)
    );
  };

  const handleDownloadPdf = () => {
    try {
      exportCvToPdf(editableCv, templateStyle, language, { accentColor: accentColorId });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur lors de la génération du fichier PDF.'
      );
    }
  };

  const handleImportLinkedInIdentity = async () => {
    setIsFetchingLinkedIn(true);
    setError(null);
    setStatusNotice(null);
    try {
      if (linkedInQuickUrl.trim()) {
        const res = await importLinkedInUrlRequest({
          profileUrl: linkedInQuickUrl.trim(),
          language,
        });
        setEditableCv((prev) => ({
          ...prev,
          fullName: res.fullName || prev.fullName,
          headline: res.headline || prev.headline,
          location: res.location || prev.location,
          summary: res.summary || prev.summary,
        }));
        setStatusNotice(
          isEn
            ? `LinkedIn profile imported for ${res.fullName || 'your URL'}.`
            : `Profil LinkedIn importé pour ${res.fullName || 'votre lien'}.`
        );
        return;
      }

      const status = await getLinkedInStatusRequest().catch(() => ({
        configured: false,
        scopes: [],
        redirectUri: '',
      }));
      if (!status.configured) {
        setStatusNotice(
          isEn
            ? 'Paste your LinkedIn profile URL above and click Import LinkedIn.'
            : 'Collez votre lien LinkedIn (linkedin.com/in/...) dans le champ puis cliquez sur Importer LinkedIn.'
        );
        return;
      }

      const profile = await connectLinkedInViaOAuthPopup();
      if (!profile) {
        return;
      }
      setEditableCv((prev) => ({
        ...prev,
        fullName: profile.fullName || prev.fullName,
        email: profile.email || prev.email,
        location: prev.location || profile.locale || '',
      }));
      setStatusNotice(
        isEn
          ? `LinkedIn identity imported for ${profile.fullName}.`
          : `Identité LinkedIn importée pour ${profile.fullName}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’import LinkedIn.');
    } finally {
      setIsFetchingLinkedIn(false);
    }
  };

  const handleCopyLinkedIn = async (mode: 'text' | 'json') => {
    try {
      const content =
        mode === 'json'
          ? buildLinkedInProfileJson(editableCv)
          : buildLinkedInProfileText(editableCv, language);
      await navigator.clipboard.writeText(content);
      setCopiedKind(mode);
      setTimeout(() => setCopiedKind(null), 2000);
    } catch {
      setError(
        isEn
          ? 'Clipboard access blocked. Open the preview below to copy manually.'
          : 'Copie automatique bloquée. Ouvrez l’aperçu ci-dessous pour copier manuellement.'
      );
      setLinkedInPreviewMode(mode);
    }
  };

  const handleDownloadLinkedInFile = (mode: 'text' | 'json') => {
    const content =
      mode === 'json'
        ? buildLinkedInProfileJson(editableCv)
        : buildLinkedInProfileText(editableCv, language);
    const blob = new Blob([content], {
      type: mode === 'json' ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = (editableCv.fullName || 'Candidat').replace(/\s+/g, '_');
    a.href = url;
    a.download = mode === 'json' ? `LinkedIn_${safeName}.json` : `LinkedIn_${safeName}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const activeColorPreset = resolveCvColorPreset(accentColorId);
  const accentHex = activeColorPreset.hex;

  const sectionBorderHex =
    templateStyle === 'evolys-modern'
      ? activeColorPreset.hex
      : templateStyle === 'minimalist'
        ? '#E2E8F0'
        : '#CBD5E1';

  const genLabels = isEn
    ? [
        'Structuring ATS headings...',
        'Strengthening action verbs without inventing facts...',
        'Composing final A4 layout...',
      ]
    : [
        'Structuration des rubriques ATS...',
        'Renforcement des verbes d’action sans rien inventer...',
        'Mise en page A4 finale...',
      ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-5 sm:space-y-6">
      {/* Functional Workspace Toolbar */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToAnalysis}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {isEn ? 'Audit' : 'Diagnostic'}
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-[var(--text-primary)] truncate">
              {isEn ? 'CV Correction & Recreation' : 'Correction & Recréation de CV'}
            </h1>
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {analysis.fileName} ·{' '}
              {isEn ? 'Nothing fabricated' : 'Rien d’inventé — 100 % fidèle'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-[var(--bg-elevated)] rounded-xl overflow-x-auto no-scrollbar max-w-full">
            <button
              type="button"
              onClick={() => setActiveTab('line-feedback')}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'line-feedback'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isEn
                ? `Line-by-Line (${analysis.lineByLineFeedback.length})`
                : `Ligne par ligne (${analysis.lineByLineFeedback.length})`}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('recreate')}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'recreate'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isEn ? 'Templates, Rebuild & Export' : 'Modèles, Recréation & Export'}
            </button>
          </div>

          <button
            type="button"
            onClick={handleDownloadPdf}
            aria-label="Export as PDF"
            className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {isEn ? 'Export as PDF' : 'Exporter en PDF'}
          </button>
        </div>
      </div>

      {activeTab === 'line-feedback' ? (
        <div className="space-y-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                {isEn
                  ? 'Line-by-Line AI Feedback (Nothing Fabricated)'
                  : 'Retour IA ligne par ligne (rien d’inventé)'}
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                {isEn
                  ? 'Select the rewrites to merge when recreating your CV.'
                  : 'Sélectionnez les reformulations à intégrer dans le CV recréé.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTab('recreate');
                handleRecreateCv();
              }}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {isEn
                ? `Recreate CV (${acceptedIds.length})`
                : `Recréer le CV (${acceptedIds.length} choix)`}
            </button>
          </div>

          <div className="space-y-4">
            {analysis.lineByLineFeedback.map((item) => {
              const isSelected = acceptedIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
                    <div className="text-xs text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">{item.section}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{item.issue}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleFeedbackAccept(item.id)}
                      className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : 'bg-[var(--bg-grouped)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      {isSelected
                        ? isEn
                          ? 'Included'
                          : 'Sélectionné'
                        : isEn
                          ? 'Include'
                          : 'Inclure'}
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div
                      className="p-4 rounded-xl border border-[var(--border-hairline)]"
                      style={{ backgroundColor: 'var(--status-err-bg)' }}
                    >
                      <p
                        className="text-xs font-semibold uppercase tracking-wider"
                        style={{ color: 'var(--status-err)' }}
                      >
                        {isEn ? 'Current CV Line' : 'Texte actuel'}
                      </p>
                      <p className="mt-1.5 text-sm text-[var(--text-primary)] leading-relaxed">
                        {item.originalLine}
                      </p>
                    </div>
                    <div
                      className="p-4 rounded-xl border border-[var(--border-hairline)]"
                      style={{ backgroundColor: 'var(--accent-soft)' }}
                    >
                      <p className="text-xs font-semibold text-[var(--accent-text)] uppercase tracking-wider">
                        {isEn ? 'Recommended Rewrite' : 'Reformulation recommandée'}
                      </p>
                      <p className="mt-1.5 text-sm font-medium text-[var(--text-primary)] leading-relaxed">
                        {item.improvedLine}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-[var(--text-secondary)]">{item.rationale}</p>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Step 1: TemplateSelection (Classic / Modern / Minimalist) + Recreation Controls */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-6 space-y-5">
            <TemplateSelection
              selectedTemplate={templateStyle}
              onSelectTemplate={setTemplateStyle}
              selectedColor={accentColorId}
              onSelectColor={setAccentColorId}
              language={language}
            />

            <div className="pt-4 border-t border-[var(--border-hairline)] grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
              <div className="lg:col-span-7">
                <label
                  htmlFor="recreate-instructions"
                  className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5"
                >
                  {isEn
                    ? 'Custom guidance for AI recreation (optional)'
                    : 'Consigne pour la recréation IA (optionnel)'}
                </label>
                <input
                  id="recreate-instructions"
                  type="text"
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                  placeholder={
                    isEn
                      ? 'e.g., Emphasize patient care & team coordination'
                      : 'Ex : Mettre en avant la gestion d’équipe et la rigueur'
                  }
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                />
              </div>

              <div className="lg:col-span-5 flex flex-wrap sm:flex-nowrap gap-2 justify-end">
                <button
                  type="button"
                  onClick={handleRevertToOriginal}
                  title={isEn ? 'Revert to original CV' : 'Rétablir le CV d’origine'}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {isEn ? 'Revert' : 'Rétablir'}
                </button>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={handleRecreateCv}
                  className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                >
                  {isGenerating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileCheck2 className="w-4 h-4" />
                  )}
                  {isGenerating
                    ? genLabels[Math.max(0, genStep - 1)]
                    : recreatedResult
                      ? isEn
                        ? 'Regenerate CV'
                        : 'Régénérer le CV'
                      : isEn
                        ? 'Recreate CV with AI'
                        : 'Recréer mon CV avec l’IA'}
                </button>
              </div>
            </div>

            {statusNotice && (
              <div
                className="p-3 rounded-xl text-xs font-medium flex items-center gap-2"
                style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{statusNotice}</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-xl text-xs border space-y-2.5"
                style={{
                  backgroundColor: 'var(--status-err-bg)',
                  color: 'var(--status-err)',
                  borderColor: 'var(--status-err)',
                }}
              >
                <p>{error}</p>
                {businessUpgradeRequired && onOpenBusinessUpgrade && (
                  <button
                    type="button"
                    onClick={onOpenBusinessUpgrade}
                    className="min-h-[36px] inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl transition-colors cursor-pointer"
                  >
                    {isEn
                      ? 'Upgrade to Business Plan ($2.99/mo)'
                      : 'Passer au compte Business (2,99 $/mois)'}
                  </button>
                )}
              </div>
            )}

            {recreatedResult && (
              <div className="pt-4 border-t border-[var(--border-hairline)] space-y-2">
                {recreatedResult.tailoredFor && (
                  <p className="text-xs font-semibold text-[var(--accent-text)]">
                    {isEn
                      ? `Tailored specifically for: ${recreatedResult.tailoredFor.jobTitle} (${recreatedResult.tailoredFor.company})${
                          recreatedResult.tailoredFor.matchScoreAfterTailoring
                            ? ` · Match ${recreatedResult.tailoredFor.matchScoreAfterTailoring}%`
                            : ''
                        }`
                      : `CV réadapté sur mesure pour : ${recreatedResult.tailoredFor.jobTitle} (${recreatedResult.tailoredFor.company})${
                          recreatedResult.tailoredFor.matchScoreAfterTailoring
                            ? ` · Adéquation ${recreatedResult.tailoredFor.matchScoreAfterTailoring}%`
                            : ''
                        }`}
                  </p>
                )}
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div className="flex items-center gap-4 text-xs font-mono-tabular">
                    <span
                      className="inline-flex items-center gap-1.5 font-semibold"
                      style={{ color: 'var(--status-ok)' }}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Format {analysis.formatScore} → {recreatedResult.projectedFormatScore}/100
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--accent-text)] font-semibold">
                      Contenu {analysis.contentScore} → {recreatedResult.projectedContentScore}/100
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                    {recreatedResult.improvementsSummary.slice(0, 3).map((summary, i) => (
                      <span key={i}>• {summary}</span>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {/* LinkedIn Auto-Fill Export & Print-Ready PDF Actions */}
            <div className="pt-4 border-t border-[var(--border-hairline)] space-y-3">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    {isEn
                      ? 'Export for LinkedIn Autofill & ATS Print'
                      : 'Exporter pour remplissage LinkedIn & Impression PDF'}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {isEn
                      ? 'Download structured JSON or optimized LinkedIn text, or export an ATS-friendly PDF.'
                      : 'Copiez ou téléchargez votre profil structuré en JSON / texte LinkedIn, ou exportez en PDF ATS.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyLinkedIn('text')}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-xl cursor-pointer"
                  >
                    {copiedKind === 'text' ? (
                      <Check className="w-3.5 h-3.5" style={{ color: 'var(--status-ok)' }} />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    )}
                    {copiedKind === 'text'
                      ? isEn
                        ? 'Copied Text'
                        : 'Texte copié'
                      : isEn
                        ? 'Copy LinkedIn Text'
                        : 'Copier texte LinkedIn'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyLinkedIn('json')}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-xl cursor-pointer"
                  >
                    {copiedKind === 'json' ? (
                      <Check className="w-3.5 h-3.5" style={{ color: 'var(--status-ok)' }} />
                    ) : (
                      <FileCode2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    )}
                    {copiedKind === 'json'
                      ? isEn
                        ? 'Copied JSON'
                        : 'JSON copié'
                      : isEn
                        ? 'Copy LinkedIn JSON'
                        : 'Copier JSON LinkedIn'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadLinkedInFile('json')}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-xl cursor-pointer hover:opacity-85"
                  >
                    <Download className="w-3.5 h-3.5" />
                    .JSON
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLinkedInPreviewMode((prev) =>
                        prev === 'none' ? 'text' : prev === 'text' ? 'json' : 'none'
                      )
                    }
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    {linkedInPreviewMode === 'none'
                      ? isEn
                        ? 'Preview Export'
                        : 'Aperçu LinkedIn'
                      : linkedInPreviewMode === 'text'
                        ? isEn
                          ? 'View JSON'
                          : 'Voir JSON'
                        : isEn
                          ? 'Hide'
                          : 'Masquer'}
                  </button>
                </div>
              </div>

              {linkedInPreviewMode !== 'none' && (
                <div className="p-4 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                      {linkedInPreviewMode === 'json'
                        ? 'LinkedIn Autofill JSON'
                        : isEn
                          ? 'LinkedIn Optimized Text'
                          : 'Texte structuré optimisé pour LinkedIn'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDownloadLinkedInFile(linkedInPreviewMode)}
                      className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      {isEn ? `Download .${linkedInPreviewMode}` : `Télécharger .${linkedInPreviewMode === 'json' ? 'json' : 'txt'}`}
                    </button>
                  </div>
                  <pre className="max-h-56 overflow-auto p-3 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl text-[11px] font-mono-tabular text-[var(--text-primary)] whitespace-pre-wrap break-words">
                    {linkedInPreviewMode === 'json'
                      ? buildLinkedInProfileJson(editableCv)
                      : buildLinkedInProfileText(editableCv, language)}
                  </pre>
                </div>
              )}
            </div>
          </div>

          {/* Split Workspace: Collapsible Inspector (Left) + Paper Mat A4 Sheet (Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Inspector */}
            <div className="lg:col-span-6 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] overflow-hidden divide-y divide-[var(--border-hairline)]">
              {/* Identity Accordion */}
              <div>
                <button
                  type="button"
                  onClick={() =>
                    setOpenSection(openSection === 'identity' ? 'experiences' : 'identity')
                  }
                  className="w-full min-h-[52px] px-6 py-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-[var(--bg-grouped)]"
                >
                  <span className="text-sm font-bold text-[var(--text-primary)]">
                    {isEn ? '01. Contact & Headline' : '01. Identité & Coordonnées'}
                  </span>
                  {openSection === 'identity' ? (
                    <ChevronUp className="w-4 h-4 text-[var(--text-secondary)]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[var(--text-secondary)]" />
                  )}
                </button>
                {openSection === 'identity' && (
                  <div className="px-6 pb-5 pt-2 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 pb-2 border-b border-[var(--border-hairline)]">
                      <input
                        type="url"
                        value={linkedInQuickUrl}
                        onChange={(e) => setLinkedInQuickUrl(e.target.value)}
                        placeholder="https://www.linkedin.com/in/votre-profil"
                        className="flex-1 min-h-[36px] px-3 py-1 text-xs bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-lg"
                      />
                      <button
                        type="button"
                        disabled={isFetchingLinkedIn}
                        onClick={handleImportLinkedInIdentity}
                        className="min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-full cursor-pointer shrink-0"
                      >
                        {isFetchingLinkedIn ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Linkedin className="w-3.5 h-3.5" />
                        )}
                        {isEn ? 'Import LinkedIn' : 'Importer LinkedIn'}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                          {isEn ? 'Full Name' : 'Nom complet'}
                        </label>
                        <input
                          type="text"
                          value={editableCv.fullName}
                          onChange={(e) => updateCvField('fullName', e.target.value)}
                          className="w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                          {isEn ? 'Headline' : 'Titre professionnel'}
                        </label>
                        <input
                          type="text"
                          value={editableCv.headline}
                          onChange={(e) => updateCvField('headline', e.target.value)}
                          className="w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                          E-mail
                        </label>
                        <input
                          type="text"
                          value={editableCv.email}
                          onChange={(e) => updateCvField('email', e.target.value)}
                          className="w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                          {isEn ? 'Phone' : 'Téléphone'}
                        </label>
                        <input
                          type="text"
                          value={editableCv.phone}
                          onChange={(e) => updateCvField('phone', e.target.value)}
                          className="w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                          {isEn ? 'Location' : 'Ville / Pays'}
                        </label>
                        <input
                          type="text"
                          value={editableCv.location}
                          onChange={(e) => updateCvField('location', e.target.value)}
                          className="w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Summary Accordion */}
              <div>
                <button
                  type="button"
                  onClick={() =>
                    setOpenSection(openSection === 'summary' ? 'experiences' : 'summary')
                  }
                  className="w-full min-h-[52px] px-6 py-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-[var(--bg-grouped)]"
                >
                  <span className="text-sm font-bold text-[var(--text-primary)]">
                    {isEn ? '02. Professional Summary' : '02. Profil professionnel'}
                  </span>
                  {openSection === 'summary' ? (
                    <ChevronUp className="w-4 h-4 text-[var(--text-secondary)]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[var(--text-secondary)]" />
                  )}
                </button>
                {openSection === 'summary' && (
                  <div className="px-6 pb-5 pt-2">
                    <textarea
                      rows={4}
                      value={editableCv.summary}
                      onChange={(e) => updateCvField('summary', e.target.value)}
                      className="w-full p-3 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl leading-relaxed"
                    />
                  </div>
                )}
              </div>

              {/* Experiences Accordion */}
              <div>
                <button
                  type="button"
                  onClick={() =>
                    setOpenSection(openSection === 'experiences' ? 'education' : 'experiences')
                  }
                  className="w-full min-h-[52px] px-6 py-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-[var(--bg-grouped)]"
                >
                  <span className="text-sm font-bold text-[var(--text-primary)]">
                    {isEn
                      ? `03. Work Experience (${editableCv.experiences.length})`
                      : `03. Expériences (${editableCv.experiences.length})`}
                  </span>
                  {openSection === 'experiences' ? (
                    <ChevronUp className="w-4 h-4 text-[var(--text-secondary)]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[var(--text-secondary)]" />
                  )}
                </button>
                {openSection === 'experiences' && (
                  <div className="px-6 pb-5 pt-2 space-y-3">
                    {editableCv.experiences.map((exp, idx) => (
                      <div
                        key={idx}
                        className="p-4 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            value={exp.role}
                            onChange={(e) => updateExperience(idx, { role: e.target.value })}
                            placeholder={isEn ? 'Job title' : 'Poste'}
                            className="flex-1 min-h-[38px] px-2.5 py-1.5 text-sm font-semibold bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg"
                          />
                          <button
                            type="button"
                            onClick={() => removeExperience(idx)}
                            aria-label="Supprimer cette expérience"
                            className="min-w-[36px] min-h-[36px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--status-err)] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={exp.company}
                            onChange={(e) => updateExperience(idx, { company: e.target.value })}
                            placeholder={isEn ? 'Company' : 'Entreprise'}
                            className="min-h-[36px] px-2.5 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg"
                          />
                          <input
                            type="text"
                            value={exp.period}
                            onChange={(e) => updateExperience(idx, { period: e.target.value })}
                            placeholder="2022 - 2025"
                            className="min-h-[36px] px-2.5 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg"
                          />
                        </div>
                        <textarea
                          rows={Math.max(2, exp.bullets.length)}
                          value={exp.bullets.join('\n')}
                          onChange={(e) =>
                            updateExperience(idx, {
                              bullets: e.target.value.split('\n'),
                            })
                          }
                          placeholder={
                            isEn ? 'One achievement per line...' : 'Une réalisation par ligne...'
                          }
                          className="w-full p-2.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg leading-relaxed"
                        />
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={addExperience}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {isEn ? 'Add position' : 'Ajouter une expérience'}
                    </button>
                  </div>
                )}
              </div>

              {/* Education Accordion */}
              <div>
                <button
                  type="button"
                  onClick={() =>
                    setOpenSection(openSection === 'education' ? 'skills' : 'education')
                  }
                  className="w-full min-h-[52px] px-6 py-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-[var(--bg-grouped)]"
                >
                  <span className="text-sm font-bold text-[var(--text-primary)]">
                    {isEn
                      ? `04. Education (${editableCv.education.length})`
                      : `04. Formations (${editableCv.education.length})`}
                  </span>
                  {openSection === 'education' ? (
                    <ChevronUp className="w-4 h-4 text-[var(--text-secondary)]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[var(--text-secondary)]" />
                  )}
                </button>
                {openSection === 'education' && (
                  <div className="px-6 pb-5 pt-2 space-y-3">
                    {editableCv.education.map((edu, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={edu.degree}
                            onChange={(e) => updateEducation(idx, { degree: e.target.value })}
                            placeholder={isEn ? 'Degree' : 'Diplôme'}
                            className="flex-1 min-h-[36px] px-2.5 py-1.5 text-xs font-semibold bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg"
                          />
                          <button
                            type="button"
                            onClick={() => removeEducation(idx)}
                            aria-label="Supprimer cette formation"
                            className="min-w-[34px] min-h-[34px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--status-err)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={edu.school}
                            onChange={(e) => updateEducation(idx, { school: e.target.value })}
                            placeholder={isEn ? 'Institution' : 'Établissement'}
                            className="min-h-[36px] px-2.5 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg"
                          />
                          <input
                            type="text"
                            value={edu.period}
                            onChange={(e) => updateEducation(idx, { period: e.target.value })}
                            placeholder="2019 - 2021"
                            className="min-h-[36px] px-2.5 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg"
                          />
                        </div>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={addEducation}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {isEn ? 'Add degree' : 'Ajouter une formation'}
                    </button>
                  </div>
                )}
              </div>

              {/* Skills & Languages Accordion */}
              <div>
                <button
                  type="button"
                  onClick={() =>
                    setOpenSection(openSection === 'skills' ? 'identity' : 'skills')
                  }
                  className="w-full min-h-[52px] px-6 py-3.5 flex items-center justify-between text-left cursor-pointer hover:bg-[var(--bg-grouped)]"
                >
                  <span className="text-sm font-bold text-[var(--text-primary)]">
                    {isEn ? '05. Skills & Languages' : '05. Compétences & Langues'}
                  </span>
                  {openSection === 'skills' ? (
                    <ChevronUp className="w-4 h-4 text-[var(--text-secondary)]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[var(--text-secondary)]" />
                  )}
                </button>
                {openSection === 'skills' && (
                  <div className="px-6 pb-5 pt-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                        {isEn ? 'Skills (comma separated)' : 'Compétences (virgules)'}
                      </label>
                      <textarea
                        rows={3}
                        value={editableCv.skills.join(', ')}
                        onChange={(e) =>
                          updateCvField(
                            'skills',
                            e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean)
                          )
                        }
                        className="w-full p-2.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                        {isEn ? 'Languages (comma separated)' : 'Langues (virgules)'}
                      </label>
                      <textarea
                        rows={3}
                        value={editableCv.languages.join(', ')}
                        onChange={(e) =>
                          updateCvField(
                            'languages',
                            e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean)
                          )
                        }
                        className="w-full p-2.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                        {isEn ? 'Interests (comma separated)' : "Centres d'intérêt (virgules)"}
                      </label>
                      <textarea
                        rows={2}
                        value={(editableCv.interests || []).join(', ')}
                        onChange={(e) =>
                          updateCvField(
                            'interests',
                            e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean)
                          )
                        }
                        placeholder={
                          isEn ? 'Reading, Volunteering, Tech watch...' : 'Lecture, Sport, Bénévolat...'
                        }
                        className="w-full p-2.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                        {isEn ? 'Additional Information' : 'Informations supplémentaires'}
                      </label>
                      <textarea
                        rows={2}
                        value={editableCv.additionalInfo || ''}
                        onChange={(e) => updateCvField('additionalInfo', e.target.value)}
                        placeholder={
                          isEn
                            ? 'Driver license, immediate availability, mobility...'
                            : 'Permis B, disponibilité immédiate, mobilité...'
                        }
                        className="w-full p-2.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Tactile A4 Paper Mat Preview */}
            <div className="lg:col-span-6 bg-[var(--bg-paper-mat)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-4 sm:p-6 space-y-3">
              <div className="flex items-center justify-between px-1">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                  <FileCheck2 className="w-4 h-4 text-[var(--accent-text)]" />
                  {isEn ? 'A4 ATS Print Sheet' : 'Feuille A4 prête pour l’ATS'}
                </span>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  {isEn ? 'Export as PDF' : 'Exporter en PDF'}
                </button>
              </div>

              {/* Paper sheet remains crisp white ink-on-paper reflecting selected Classic/Modern/Minimalist layout */}
              <div
                className={`bg-white border border-[#D4DBD7] rounded-xl text-[#141C18] shadow-sm ${
                  templateStyle === 'minimalist'
                    ? 'p-4 sm:p-10 space-y-5 sm:space-y-6 font-sans'
                    : templateStyle === 'ats-classic'
                      ? 'p-4 sm:p-9 space-y-4 sm:space-y-5 font-serif'
                      : 'p-4 sm:p-9 space-y-4 sm:space-y-5 font-sans'
                }`}
              >
                {templateStyle === 'evolys-modern' && (
                  <div className="h-1.5 w-full rounded-full" style={{ backgroundColor: accentHex }} />
                )}

                <div className={templateStyle === 'minimalist' ? 'pb-2 border-b border-[#E2E8F0]' : ''}>
                  <h2
                    className={`font-bold tracking-tight ${
                      templateStyle === 'minimalist' ? 'text-2xl tracking-normal' : 'text-2xl'
                    }`}
                    style={{ color: accentHex }}
                  >
                    {editableCv.fullName || 'Nom du Candidat'}
                  </h2>
                  {editableCv.headline && (
                    <p className="text-sm font-medium text-[#2A352F] mt-0.5">
                      {editableCv.headline}
                    </p>
                  )}
                  <p className="text-xs text-[#48544D] mt-1.5">
                    {[
                      editableCv.email,
                      editableCv.phone,
                      editableCv.location,
                      ...(editableCv.links || []),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>

                {editableCv.summary?.trim() && (
                  <section>
                    <h3
                      className="text-xs font-bold tracking-wider uppercase pb-1 border-b"
                      style={{
                        color: accentHex,
                        borderColor: sectionBorderHex,
                      }}
                    >
                      {isEn ? 'Professional Summary' : 'Profil Professionnel'}
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-[#242E29]">
                      {editableCv.summary}
                    </p>
                  </section>
                )}

                {editableCv.experiences.length > 0 && (
                  <section>
                    <h3
                      className="text-xs font-bold tracking-wider uppercase pb-1 border-b"
                      style={{
                        color: accentHex,
                        borderColor: sectionBorderHex,
                      }}
                    >
                      {isEn ? 'Work Experience' : 'Expérience Professionnelle'}
                    </h3>
                    <div className="mt-2.5 space-y-3.5">
                      {editableCv.experiences.map((exp, idx) => (
                        <div key={idx}>
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="text-xs font-bold text-[#141C18]">{exp.role}</p>
                            <span className="text-xs font-mono-tabular text-[#48544D] shrink-0">
                              {exp.period}
                            </span>
                          </div>
                          <p className="text-xs font-semibold" style={{ color: accentHex }}>
                            {[exp.company, exp.location].filter(Boolean).join(' — ')}
                          </p>
                          <ul className="mt-1 space-y-1 text-xs text-[#242E29] list-disc pl-4">
                            {exp.bullets
                              .filter((b) => b.trim())
                              .map((bullet, bIdx) => (
                                <li key={bIdx} className="leading-relaxed">
                                  {bullet}
                                </li>
                              ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {editableCv.education.length > 0 && (
                  <section>
                    <h3
                      className="text-xs font-bold tracking-wider uppercase pb-1 border-b"
                      style={{
                        color: accentHex,
                        borderColor: sectionBorderHex,
                      }}
                    >
                      {isEn ? 'Education' : 'Formation'}
                    </h3>
                    <div className="mt-2 space-y-2">
                      {editableCv.education.map((edu, idx) => (
                        <div key={idx} className="flex items-baseline justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-[#141C18]">{edu.degree}</p>
                            <p className="text-xs text-[#48544D]">{edu.school}</p>
                          </div>
                          <span className="text-xs font-mono-tabular text-[#48544D] shrink-0">
                            {edu.period}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {editableCv.skills.length > 0 && (
                  <section>
                    <h3
                      className="text-xs font-bold tracking-wider uppercase pb-1 border-b"
                      style={{
                        color: accentHex,
                        borderColor: sectionBorderHex,
                      }}
                    >
                      {isEn ? 'Skills' : 'Compétences'}
                    </h3>
                    <p className="mt-2 text-xs text-[#242E29] leading-relaxed">
                      {editableCv.skills.join(' · ')}
                    </p>
                  </section>
                )}

                {editableCv.languages.length > 0 && (
                  <section>
                    <h3
                      className="text-xs font-bold tracking-wider uppercase pb-1 border-b"
                      style={{
                        color: accentHex,
                        borderColor: sectionBorderHex,
                      }}
                    >
                      {isEn ? 'Languages' : 'Langues'}
                    </h3>
                    <p className="mt-2 text-xs text-[#242E29]">
                      {editableCv.languages.join(' · ')}
                    </p>
                  </section>
                )}

                {editableCv.interests && editableCv.interests.length > 0 && (
                  <section>
                    <h3
                      className="text-xs font-bold tracking-wider uppercase pb-1 border-b"
                      style={{
                        color: accentHex,
                        borderColor: sectionBorderHex,
                      }}
                    >
                      {isEn ? 'Interests' : "Centres d'intérêt"}
                    </h3>
                    <p className="mt-2 text-xs text-[#242E29]">
                      {editableCv.interests.join(' · ')}
                    </p>
                  </section>
                )}

                {editableCv.additionalInfo && editableCv.additionalInfo.trim() && (
                  <section>
                    <h3
                      className="text-xs font-bold tracking-wider uppercase pb-1 border-b"
                      style={{
                        color: accentHex,
                        borderColor: sectionBorderHex,
                      }}
                    >
                      {isEn ? 'Additional Information' : 'Informations supplémentaires'}
                    </h3>
                    <p className="mt-2 text-xs text-[#242E29] leading-relaxed whitespace-pre-line">
                      {editableCv.additionalInfo}
                    </p>
                  </section>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
