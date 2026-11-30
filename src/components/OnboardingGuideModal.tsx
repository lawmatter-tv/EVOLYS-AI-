import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileText,
  FileUp,
  Gauge,
  Globe,
  X,
  Zap,
} from 'lucide-react';
import { AppLanguage } from '../types';

interface OnboardingGuideModalProps {
  isOpen: boolean;
  language: AppLanguage;
  userName?: string;
  onClose: () => void;
  onFinish?: () => void;
}

export const OnboardingGuideModal: React.FC<OnboardingGuideModalProps> = ({
  isOpen,
  language,
  userName,
  onClose,
  onFinish,
}) => {
  const isEn = language === 'en';
  const [step, setStep] = useState(0);

  if (!isOpen) return null;

  const steps = isEn
    ? [
        {
          icon: FileUp,
          tag: 'Step 1 · Import CV & Target Role',
          title: 'Import your CV in 1 click',
          summary:
            'Upload a PDF, Word file, paste your CV text, or import your LinkedIn profile (URL or PDF). Enter your target job title so EVOLYS tailors every check.',
          tips: [
            'Supports PDF, DOCX, TXT, clear images, or pasted text',
            'Never fabricates degrees, employers, or fake numbers',
            'Automatically links your target role & country',
          ],
        },
        {
          icon: Gauge,
          tag: 'Step 2 · ATS Audit & Radar',
          title: 'Inspect your Dual ATS Score',
          summary:
            'View your Format ATS score, Content score, and 6-axis Target Role radar chart. Click any missing industry keyword to insert it directly into your CV.',
          tips: [
            '10 technical ATS checks + writing impact diagnostics',
            '1-click keyword insertion into your raw CV text',
            'Generate a 7-day temporary share link anytime',
          ],
        },
        {
          icon: FileText,
          tag: 'Step 3 · Recreate & Export PDF',
          title: 'Pick a layout & download your PDF',
          summary:
            'Choose between Classic, Modern, or Minimalist templates, select an ATS-safe color (Black default, Sky Blue, Navy...), edit any section live, and download your PDF.',
          tips: [
            'Dynamic page-break protection keeps sections intact',
            'Export structured JSON or text formatted for LinkedIn',
            'Save unlimited CV versions to your account',
          ],
        },
        {
          icon: Globe,
          tag: 'Step 4 · Local Jobs & Interview Prep',
          title: 'Apply to matching local offers',
          summary:
            'Browse live job offers matched to your CV profile with local country portals prioritized first, tailor your CV per offer, write cover letters, and train with STAR interview questions.',
          tips: [
            'Local country portals prioritized before remote/global offers',
            'Direct offer URL links + external URL/text tailoring',
            '3-day free trial active — $0.99/mo (600 FCFA) full access via Paystack',
          ],
        },
      ]
    : [
        {
          icon: FileUp,
          tag: 'Étape 1 · Importer votre CV',
          title: 'Importez votre CV et votre poste visé',
          summary:
            'Déposez votre CV (PDF, Word), collez directement le texte ou importez votre profil LinkedIn (lien ou PDF). Indiquez le poste visé pour personnaliser tout l’audit.',
          tips: [
            'Compatible PDF, DOCX, TXT, image nette ou texte collé',
            'Charte stricte « Rien d’inventé » : 100 % fidèle à votre parcours',
            'Prise en compte immédiate de votre pays et de votre métier',
          ],
        },
        {
          icon: Gauge,
          tag: 'Étape 2 · Audit ATS & Radar',
          title: 'Analysez votre double score et mots-clés',
          summary:
            'Visualisez votre score Format ATS, votre score Contenu et le radar comparatif face aux exigences du poste visé. Ajoutez les mots-clés manquants en 1 clic.',
          tips: [
            '10 contrôles techniques ATS + pistes d’amélioration rédactionnelles',
            'Insertion en 1 clic des mots-clés manquants dans votre CV brut',
            'Bouton Partager pour générer un lien temporaire de votre rapport',
          ],
        },
        {
          icon: FileText,
          tag: 'Étape 3 · Recréer & Exporter PDF',
          title: 'Choisissez votre modèle et téléchargez en PDF',
          summary:
            'Sélectionnez un style (Classique, Moderne ou Minimaliste), personnalisez la couleur ATS (Noir par défaut, Bleu ciel...), modifiez vos rubriques et exportez le fichier PDF.',
          tips: [
            'Sauts de page intelligents : aucune rubrique coupée en deux',
            'Export JSON et texte structuré prêt pour LinkedIn',
            'Sauvegarde automatique dans votre espace EVOLYS',
          ],
        },
        {
          icon: Globe,
          tag: 'Étape 4 · Offres locales & Entretien',
          title: 'Ciblez les offres locales adaptées à votre profil',
          summary:
            'Découvrez des offres en rapport exact avec votre profil en priorisant d’abord les sites d’emploi de votre pays, adaptez votre CV à chaque offre et préparez vos entretiens STAR.',
          tips: [
            'Sites locaux prioritaires avant les offres internationales',
            'Liens directs vers chaque annonce + suivi de candidatures',
            'Essai gratuit de 3 jours inclus — puis 0,99 $/mois (600 FCFA) via Paystack',
          ],
        },
      ];

  const current = steps[step];
  const StepIcon = current.icon;
  const isLast = step === steps.length - 1;

  const handleComplete = () => {
    setStep(0);
    if (onFinish) onFinish();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'EVOLYS Quick Start Guide' : 'Guide de démarrage EVOLYS'}
    >
      <div className="w-full sm:max-w-xl bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Top bar */}
        <div className="px-5 sm:px-6 py-4 border-b-2 border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent-text)] truncate">
                {userName
                  ? isEn
                    ? `Welcome ${userName} · Quick Tour`
                    : `Bienvenue ${userName} · Guide EVOLYS`
                  : isEn
                    ? 'EVOLYS Quick Tour'
                    : 'Guide de prise en main EVOLYS'}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                {step + 1} / {steps.length}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleComplete}
            aria-label={isEn ? 'Close guide' : 'Fermer le guide'}
            className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Progress Strip */}
        <div className="px-5 sm:px-6 pt-4 flex items-center gap-1.5">
          {steps.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setStep(idx)}
              aria-label={`${isEn ? 'Step' : 'Étape'} ${idx + 1}`}
              className={`h-1.5 flex-1 rounded-full transition-all cursor-pointer ${
                idx <= step ? 'bg-[var(--accent)]' : 'bg-[var(--bg-elevated)]'
              }`}
            />
          ))}
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
              <StepIcon className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                {current.tag}
              </p>
              <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] mt-0.5 leading-snug">
                {current.title}
              </h2>
            </div>
          </div>

          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            {current.summary}
          </p>

          <div className="p-4 rounded-2xl bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] space-y-2.5">
            {current.tips.map((tip) => (
              <div key={tip} className="flex items-start gap-2.5 text-xs text-[var(--text-primary)]">
                <CheckCircle2
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{ color: 'var(--status-ok)' }}
                />
                <span>{tip}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Footer Controls */}
        <div className="px-5 sm:px-6 py-4 border-t-2 border-[var(--border-hairline)] bg-[var(--bg-grouped)]/60 flex items-center justify-between gap-3">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {isEn ? 'Back' : 'Précédent'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleComplete}
              className="min-h-[42px] px-3.5 py-2 text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              {isEn ? 'Skip tour' : 'Passer le guide'}
            </button>
          )}

          {!isLast ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              {isEn ? 'Next step' : 'Suivant'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleComplete}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {isEn ? 'Start using EVOLYS' : 'Commencer sur EVOLYS'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
