import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Crown,
  Download,
  Dumbbell,
  ExternalLink,
  FileText,
  Flame,
  Globe,
  GraduationCap,
  Heart,
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  Lock,
  Menu,
  Pause,
  PenTool,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  Star,
  Target,
  Trash2,
  Trophy,
  Upload,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  AcademyAnimatedDiagram,
  AcademyCourse,
  AcademyCvRecommendationPayload,
  AcademyDayModule,
  AcademyInteractiveStep,
  AcademyQuizQuestion,
  AcademySourceDocument,
  AcademyState,
  AcademyWebMediaItem,
  AppLanguage,
  CommunityAcademyCourse,
  CvAnalysisResult,
} from '../types';
import {
  completeAcademyDayRequest,
  deleteAcademyCourseRequest,
  deleteAcademyDocumentRequest,
  deleteCommunityCourseRequest,
  enrollCommunityCourseRequest,
  fetchAcademyDocumentsRequest,
  fetchAcademyRecommendationsRequest,
  fetchAcademyStateRequest,
  fetchCommunityCoursesRequest,
  generateAcademyCourseRequest,
  openExternalUrl,
  publishAcademyCourseRequest,
  refreshAcademyMediaRequest,
  resetAcademyStateRequest,
  sanitizeHttpUrl,
  syncAcademyStateRequest,
  uploadAcademyDocumentRequest,
} from '../utils/api';
import { exportAcademyCertificateToPdf } from '../utils/pdfExport';
import {
  auth,
  ensureFirestoreUserProfile,
  getAcademyStateFromFirestore,
  saveAcademyStateToFirestore,
} from '../firebase';
import {
  isAcademySoundMuted,
  playErrorTone,
  playFanfare,
  playRevealSound,
  playSuccessChime,
  playTapSound,
  setAcademySoundMuted,
} from '../utils/soundFx';
import { EvolysEmblem } from './EvolysEmblem';
import imgExcel from '../assets/images/academy_excel_data_1796079797113.jpg';
import imgDesign from '../assets/images/academy_design_ui_1796079797698.jpg';
import imgSpeaking from '../assets/images/academy_speaking_pitch_1796079797282.jpg';
import imgVideo from '../assets/images/academy_video_media_1796079796773.jpg';
import imgCode from '../assets/images/academy_code_auto_1796079797857.jpg';
import imgMarketing from '../assets/images/academy_marketing_sales_1796079796834.jpg';

interface SkillAcademyViewProps {
  language: AppLanguage;
  bearerToken: string | null;
  analysis?: CvAnalysisResult | null;
  targetRole?: string;
  learnerName?: string;
  userId?: string;
  isAdmin?: boolean;
}

type QuizCheckStatus = 'none' | 'correct' | 'wrong';
type ArenaPhase = 'teaching' | 'quiz' | 'completed';
type AcademySection = 'learn' | 'courses' | 'community' | 'practice' | 'progress';

const MAX_HEARTS = 5;
const GUEST_STORAGE_KEY = 'evolys_academy_guest_v1';

const PRESET_COMPETENCIES = [
  {
    id: 'excel',
    labelFr: 'Excel & Analyse de données',
    labelEn: 'Excel & Data Analysis',
    catFr: 'Bureautique & Pilotage',
    catEn: 'Spreadsheets & Analytics',
    color: '#0a4d30',
  },
  {
    id: 'design',
    labelFr: 'Design graphique & UI',
    labelEn: 'Graphic & UI Design',
    catFr: 'Création visuelle',
    catEn: 'Visual Design',
    color: '#0f766e',
  },
  {
    id: 'speaking',
    labelFr: 'Prise de parole & Pitch',
    labelEn: 'Public Speaking & Pitch',
    catFr: 'Communication',
    catEn: 'Communication',
    color: '#b45309',
  },
  {
    id: 'video',
    labelFr: 'Montage vidéo & Contenu',
    labelEn: 'Video Editing & Content',
    catFr: 'Média & Storytelling',
    catEn: 'Media & Storytelling',
    color: '#15803d',
  },
  {
    id: 'code',
    labelFr: 'Programmation & Automatisation',
    labelEn: 'Programming & Automation',
    catFr: 'Tech & Développement',
    catEn: 'Tech & Engineering',
    color: '#0369a1',
  },
  {
    id: 'marketing',
    labelFr: 'Marketing digital & Vente',
    labelEn: 'Digital Marketing & Sales',
    catFr: 'Croissance & Business',
    catEn: 'Growth & Business',
    color: '#168050',
  },
];

function readGuestAcademyState(): AcademyState {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return { xpTotal: 0, streakDays: 0, courses: [] };
    const parsed = JSON.parse(raw) as Partial<AcademyState>;
    return {
      xpTotal: Number(parsed.xpTotal || 0),
      streakDays: Number(parsed.streakDays || 0),
      lastCompletedDate: parsed.lastCompletedDate,
      courses: Array.isArray(parsed.courses) ? parsed.courses : [],
    };
  } catch {
    return { xpTotal: 0, streakDays: 0, courses: [] };
  }
}

function writeGuestAcademyState(nextState: AcademyState): void {
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(nextState));
  } catch {
    // Ignore storage quota issues
  }
}

type SkillDomainKind = 'excel' | 'design' | 'code' | 'speaking' | 'video' | 'marketing' | 'general';

function detectSkillDomain(topic: string): SkillDomainKind {
  const t = String(topic || '').toLowerCase();
  if (/excel|tableur|calc|sheets|donn[eé]es|bi|comptabilit/.test(t)) return 'excel';
  if (/design|graph|ui|ux|figma|canva|photoshop|visuel/.test(t)) return 'design';
  if (/prog|code|python|javascript|react|web|html|sql|dev|automat/.test(t)) return 'code';
  if (/parole|pitch|pr[eé]sentation|oral|entretien|leadership/.test(t)) return 'speaking';
  if (/vid[eé]o|montage|capcut|premiere|reels|storytelling|m[eé]dia/.test(t)) return 'video';
  if (/marketing|vente|r[eé]seaux|croissance|tunnel|conversion|pub/.test(t)) return 'marketing';
  return 'general';
}

function getDomainIllustration(topic: string): string {
  const d = detectSkillDomain(topic);
  if (d === 'excel') return imgExcel;
  if (d === 'design') return imgDesign;
  if (d === 'code') return imgCode;
  if (d === 'speaking') return imgSpeaking;
  if (d === 'video') return imgVideo;
  if (d === 'marketing') return imgMarketing;
  return imgExcel;
}

function getDeterministicShuffledSteps(question: AcademyQuizQuestion): string[] {
  const items = Array.isArray(question.orderedItems) && question.orderedItems.length >= 2
    ? [...question.orderedItems]
    : [...(question.options || [])];
  if (items.length <= 1) return items;
  // Deterministic permutation ensuring order differs from sorted answer
  const seed = String(question.id || question.question || '')
    .split('')
    .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const rotated = items.map((_, i) => items[(i + 1 + (seed % Math.max(1, items.length - 1))) % items.length]);
  // Ensure rotated isn't accidentally identical to items
  if (rotated.every((val, idx) => val === items[idx]) && rotated.length >= 2) {
    const tmp = rotated[0];
    rotated[0] = rotated[rotated.length - 1];
    rotated[rotated.length - 1] = tmp;
  }
  return rotated;
}

const ConcreteLessonVisual: React.FC<{
  visualType: AcademyInteractiveStep['visualType'];
  topic: string;
  exampleText?: string;
  takeaways?: string[];
  isEn: boolean;
}> = ({ visualType, topic, exampleText, takeaways = [], isEn }) => {
  const domain = detectSkillDomain(topic);
  const [afterMode, setAfterMode] = useState<boolean>(true);
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({ 0: true });

  // Interactive domain sandbox states
  const [excelFormulaKey, setExcelFormulaKey] = useState<'somme' | 'moyenne' | 'si' | 'abs'>('somme');
  const [designGridOn, setDesignGridOn] = useState<boolean>(true);
  const [codeQte, setCodeQte] = useState<number>(2);
  const [pitchPhase, setPitchPhase] = useState<0 | 1 | 2>(0);
  const [videoZone, setVideoZone] = useState<0 | 1 | 2>(0);
  const [marketingCtr, setMarketingCtr] = useState<1 | 3 | 5>(5);

  const toggleItem = (idx: number) => {
    playTapSound();
    setCheckedItems((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  // Interactive Checklist / Workflow Board
  if (visualType === 'checklist' || visualType === 'workflow') {
    const items = takeaways.length > 0
      ? takeaways.slice(0, 3)
      : isEn
        ? ['Prepare clean structured inputs', 'Apply core rule step-by-step', 'Verify final output accuracy']
        : ['Préparer une base propre et structurée', 'Appliquer la méthode pas à pas', 'Contrôler le résultat final'];
    const doneCount = items.filter((_, i) => checkedItems[i]).length;

    return (
      <div className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--bg-grouped)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
            {isEn ? 'Interactive Visual Checklist' : 'Schéma d’action interactif'}
          </span>
          <span className="font-mono-tabular text-[11px] font-bold text-[var(--accent-text)]">
            {doneCount}/{items.length}
          </span>
        </div>

        <div className="h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-all duration-150"
            style={{ width: `${Math.round((doneCount / Math.max(1, items.length)) * 100)}%` }}
          />
        </div>

        <div className="space-y-2">
          {items.map((item, idx) => {
            const checked = Boolean(checkedItems[idx]);
            return (
              <button
                key={idx}
                type="button"
                onClick={() => toggleItem(idx)}
                className={`w-full text-left p-2.5 rounded-xl border-2 flex items-start gap-2.5 transition-all duration-150 cursor-pointer ${
                  checked
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold ${
                    checked
                      ? 'bg-[var(--accent)] text-white'
                      : 'border-2 border-[var(--border-strong)] bg-[var(--bg-grouped)]'
                  }`}
                >
                  {checked ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : idx + 1}
                </span>
                <span className="text-xs font-medium leading-snug">{item}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // Domain-Rich Interactive Mini-Sandbox + Before/After Simulator
  if (visualType === 'example' || visualType === 'comparison') {
    const excelFormulaMap = {
      somme: {
        fx: '=SOMME(B2:B4)',
        result: '65 000 FCFA',
        noteFr: 'Additionne toute la plage B2 à B4 en ignorant le texte.',
        noteEn: 'Sums entire B2:B4 range cleanly.',
      },
      moyenne: {
        fx: '=MOYENNE(B2:B4)',
        result: '21 667 FCFA',
        noteFr: 'Calcule la moyenne des 3 ventes sans divisé à la main.',
        noteEn: 'Computes average across 3 entries automatically.',
      },
      si: {
        fx: '=SI(B3>=20000;"Top";"Standard")',
        result: 'Top (30 000 >= 20 000)',
        noteFr: 'Renvoie "Top" dès que le montant atteint 20 000.',
        noteEn: 'Returns "Top" when amount >= 20,000.',
      },
      abs: {
        fx: '=B2*$E$1 (TVA 18%)',
        result: '2 700 FCFA (verrouillé)',
        noteFr: 'Les $ bloquent E1 même quand on tire vers B3 et B4.',
        noteEn: '$ signs lock cell E1 when dragging down.',
      },
    };
    const activeExcel = excelFormulaMap[excelFormulaKey];

    return (
      <div className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--bg-grouped)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
            {isEn ? 'Interactive Practice Lab' : 'Atelier pratique interactif'}
          </span>
          <div className="inline-flex rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] p-0.5">
            <button
              type="button"
              onClick={() => {
                playTapSound();
                setAfterMode(false);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                !afterMode
                  ? 'bg-[var(--status-err-bg)] text-[var(--status-err)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {isEn ? 'Before (Mistake)' : 'Avant (Erreur)'}
            </button>
            <button
              type="button"
              onClick={() => {
                playTapSound();
                setAfterMode(true);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                afterMode
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {isEn ? 'After (Correct)' : 'Après (Correct)'}
            </button>
          </div>
        </div>

        {domain === 'excel' ? (
          <div className="space-y-2.5">
            {afterMode && (
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'somme', label: '=SOMME()' },
                    { id: 'moyenne', label: '=MOYENNE()' },
                    { id: 'si', label: '=SI()' },
                    { id: 'abs', label: '$E$1' },
                  ] as const
                ).map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setExcelFormulaKey(btn.id);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono-tabular font-bold border transition-colors cursor-pointer ${
                      excelFormulaKey === btn.id
                        ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            )}

            <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] overflow-hidden text-xs font-mono-tabular">
              <div className="px-3 py-1.5 bg-[var(--bg-elevated)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-bold text-[var(--accent-text)]">fx</span>
                  <span className={`truncate ${afterMode ? 'text-[var(--accent-text)] font-semibold' : 'text-[var(--status-err)]'}`}>
                    {afterMode ? activeExcel.fx : '=B2+"15000 FCFA"'}
                  </span>
                </div>
                {afterMode && (
                  <span className="text-[11px] font-bold text-[var(--accent-text)] shrink-0">
                    → {activeExcel.result}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 divide-x divide-[var(--border-hairline)]">
                <div className="p-2 font-bold bg-[var(--bg-grouped)] text-[var(--text-secondary)]">A (Produit)</div>
                <div className="p-2 font-bold bg-[var(--bg-grouped)] text-[var(--text-secondary)]">B (Montant)</div>
                <div className="p-2 font-bold bg-[var(--bg-grouped)] text-[var(--text-secondary)]">E1 (TVA 18%)</div>
              </div>
              <div className="grid grid-cols-3 divide-x divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                <div className="p-2">Pack Pro</div>
                <div className={`p-2 transition-colors ${afterMode && (excelFormulaKey === 'somme' || excelFormulaKey === 'moyenne' || excelFormulaKey === 'abs') ? 'bg-[var(--accent-soft)] font-semibold' : ''}`}>
                  {afterMode ? '15 000' : '15 000 FCFA'}
                </div>
                <div className={`p-2 ${afterMode && excelFormulaKey === 'abs' ? 'bg-[var(--accent-soft)] font-bold text-[var(--accent-text)]' : ''}`}>
                  {afterMode ? '2 700' : '#VALEUR!'}
                </div>
              </div>
              <div className="grid grid-cols-3 divide-x divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                <div className="p-2">Audit Express</div>
                <div className={`p-2 transition-colors ${afterMode && (excelFormulaKey === 'somme' || excelFormulaKey === 'moyenne' || excelFormulaKey === 'si') ? 'bg-[var(--accent-soft)] font-semibold' : ''}`}>
                  {afterMode ? '30 000' : '30 000 FCFA'}
                </div>
                <div className="p-2">{afterMode ? '5 400' : '#REF!'}</div>
              </div>
              <div className="grid grid-cols-3 divide-x divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                <div className="p-2">Atelier Live</div>
                <div className={`p-2 transition-colors ${afterMode && (excelFormulaKey === 'somme' || excelFormulaKey === 'moyenne') ? 'bg-[var(--accent-soft)] font-semibold' : ''}`}>
                  {afterMode ? '20 000' : '20 000 FCFA'}
                </div>
                <div className="p-2">{afterMode ? '3 600' : '#N/A'}</div>
              </div>
            </div>
            {afterMode && (
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                {isEn ? activeExcel.noteEn : activeExcel.noteFr}
              </p>
            )}
          </div>
        ) : domain === 'design' ? (
          <div className="space-y-2.5">
            {afterMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setDesignGridOn((v) => !v);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-bold border cursor-pointer ${
                    designGridOn
                      ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-strong)]'
                  }`}
                >
                  {designGridOn ? (isEn ? '8px Grid: ON' : 'Grille 8px : ACTIVE') : (isEn ? '8px Grid: OFF' : 'Grille 8px : MASQUÉE')}
                </button>
                <span className="font-mono-tabular font-semibold text-[var(--accent-text)]">
                  60% neutre · 30% struct · 10% accent
                </span>
              </div>
            )}
            <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 transition-all duration-150">
              {afterMode ? (
                <div className={`space-y-2.5 ${designGridOn ? 'outline-1 outline-dashed outline-[var(--accent)]/45 p-2 rounded-lg' : ''}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[var(--text-primary)]">Offre Mensuelle</span>
                    <span className="text-[10px] font-bold text-[var(--accent-text)]">AA/AAA 7.4:1</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2 p-2.5 rounded-lg bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-1">
                      <p className="text-xs font-bold text-[var(--text-primary)]">Hiérarchie nette (24px / 14px)</p>
                      <p className="text-[11px] text-[var(--text-secondary)]">Marge interne 16px, aligné à gauche.</p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[var(--accent)] text-white flex items-center justify-center text-[11px] font-bold">
                      CTA 10%
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5 opacity-85">
                  <div className="flex gap-1 items-center">
                    <div className="h-4 w-16 bg-rose-400/70 rounded-none" />
                    <div className="h-2 w-24 bg-amber-400/70 ml-2" />
                    <span className="text-[10px] font-bold text-[var(--status-err)] ml-auto">Désaligné</span>
                  </div>
                  <div className="p-1.5 bg-slate-200 dark:bg-slate-800 text-[10px] text-slate-400">
                    Texte faible contraste sans marges ni hiérarchie claire
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : domain === 'code' ? (
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 font-mono-tabular text-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-[var(--text-secondary)]">
                {afterMode ? (isEn ? 'Live Parameter Test' : 'Testeur de fonction en direct') : (isEn ? 'Fragile Code' : 'Code fragile')}
              </span>
              {afterMode && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[var(--text-secondary)]">qte =</span>
                  {[0, 1, 3].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setCodeQte(q);
                      }}
                      className={`px-2 py-0.5 rounded border font-bold cursor-pointer ${
                        codeQte === q
                          ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                          : 'bg-[var(--bg-grouped)] text-[var(--text-primary)] border-[var(--border-strong)]'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <pre className="p-2.5 rounded-lg bg-[var(--bg-grouped)] overflow-x-auto text-[11px] leading-relaxed text-[var(--text-primary)]">
              {afterMode
                ? `function calcTotal(prix, qte) {\n  if (qte <= 0) return 0;\n  return prix * qte;\n}\n// calcTotal(2500, ${codeQte}) -> ${codeQte <= 0 ? '0 (protégé)' : `${2500 * codeQte} FCFA`}`
                : `function calc(a, b) {\n  return a * b; // plante si vide ou texte !\n}`}
            </pre>
          </div>
        ) : domain === 'speaking' ? (
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 text-xs space-y-2.5">
            {afterMode ? (
              <>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['1. Accroche', '2. Preuve STAR', '3. Décision'] as const).map((label, idx) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setPitchPhase(idx as 0 | 1 | 2);
                      }}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                        pitchPhase === idx
                          ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                          : 'bg-[var(--bg-grouped)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-[var(--text-primary)] text-xs leading-relaxed">
                  {pitchPhase === 0 && '« J’aide les équipes commerciales à réduire de 35 % les retards de livraison dès le premier mois. »'}
                  {pitchPhase === 1 && '« Situation : 2 h perdues/jour. Action : tableau relié aux codes + rituel court. Résultat : 0 écart sur 3 mois. »'}
                  {pitchPhase === 2 && '« On teste cette méthode sur une première équipe dès lundi matin à 9 h ? »'}
                </div>
              </>
            ) : (
              <div className="p-2.5 rounded-lg bg-[var(--status-err-bg)] border border-[var(--status-err)]/40 text-[var(--status-err)]">
                <p className="font-bold text-[11px]">{isEn ? 'Unstructured Speech' : 'Discours flou sans repère'}</p>
                <p className="text-[11px] opacity-90 mt-0.5">
                  « Bonjour, alors je vais vous parler un peu de plein de choses depuis 2021 sans ordre précis... »
                </p>
              </div>
            )}
          </div>
        ) : domain === 'video' ? (
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 text-xs space-y-2.5">
            {afterMode ? (
              <>
                <div className="grid grid-cols-3 gap-1.5 font-mono-tabular">
                  {[
                    { idx: 0, label: '0–3s Hook', sub: 'Cut serré' },
                    { idx: 1, label: '3–22s B-Roll', sub: 'J-Cut -0.4s' },
                    { idx: 2, label: '22–30s CTA', sub: 'Zone sûre' },
                  ].map((slot) => (
                    <button
                      key={slot.idx}
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setVideoZone(slot.idx as 0 | 1 | 2);
                      }}
                      className={`p-2 rounded-lg text-left border cursor-pointer transition-colors ${
                        videoZone === slot.idx
                          ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                          : 'bg-[var(--bg-grouped)] text-[var(--text-primary)] border-[var(--border-hairline)]'
                      }`}
                    >
                      <div className="text-[11px] font-extrabold">{slot.label}</div>
                      <div className={`text-[10px] ${videoZone === slot.idx ? 'text-white/85' : 'text-[var(--text-secondary)]'}`}>{slot.sub}</div>
                    </button>
                  ))}
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--bg-grouped)] border border-[var(--border-hairline)] flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {videoZone === 0 && 'Zéro blanc au démarrage : résultat visuel dès 0,0 s.'}
                    {videoZone === 1 && 'Voix à -6 dB + musique -22 dB + plan d’illustration.'}
                    {videoZone === 2 && 'Sous-titres centrés hors zone des icônes + invitation claire.'}
                  </span>
                  <span className="font-mono-tabular font-bold text-[var(--accent-text)] shrink-0">-6 dB / -22 dB</span>
                </div>
              </>
            ) : (
              <div className="p-2.5 rounded-lg bg-[var(--status-err-bg)] border border-[var(--status-err)]/40 text-[var(--status-err)] text-[11px]">
                3 s d’attente au début + musique aussi forte que la voix + sous-titres coupés en bas.
              </div>
            )}
          </div>
        ) : domain === 'marketing' ? (
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 text-xs space-y-2.5 transition-all duration-150">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-[var(--text-secondary)]">
                {afterMode ? (isEn ? 'Live Funnel Simulator' : 'Simulateur de tunnel (1 000 vues)') : (isEn ? 'Generic Ad' : 'Message générique')}
              </span>
              {afterMode && (
                <div className="flex items-center gap-1 font-mono-tabular">
                  {([1, 3, 5] as const).map((ctr) => (
                    <button
                      key={ctr}
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setMarketingCtr(ctr);
                      }}
                      className={`px-2 py-0.5 rounded border font-bold cursor-pointer ${
                        marketingCtr === ctr
                          ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                          : 'bg-[var(--bg-grouped)] text-[var(--text-primary)] border-[var(--border-strong)]'
                      }`}
                    >
                      CTR {ctr}%
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono-tabular">
              <div className="p-2 rounded-lg bg-[var(--bg-grouped)] text-center">
                <div className="text-[10px] text-[var(--text-secondary)]">Vues</div>
                <div className="font-bold text-[var(--text-primary)]">1 000</div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--bg-grouped)] text-center">
                <div className="text-[10px] text-[var(--text-secondary)]">Clics</div>
                <div className={`font-bold ${afterMode ? 'text-[var(--accent-text)]' : 'text-[var(--status-err)]'}`}>
                  {afterMode ? marketingCtr * 10 : '4'}
                </div>
              </div>
              <div className={`p-2 rounded-lg text-center ${afterMode ? 'bg-[var(--accent-soft)]' : 'bg-[var(--status-err-bg)]'}`}>
                <div className="text-[10px] text-[var(--text-secondary)]">Clients (20%)</div>
                <div className={`font-bold ${afterMode ? 'text-[var(--accent-text)]' : 'text-[var(--status-err)]'}`}>
                  {afterMode ? Math.max(1, Math.round(marketingCtr * 2)) : '0'}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <svg viewBox="0 0 360 112" className="w-full h-28 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]" aria-hidden="true">
            <rect x="14" y="18" width="142" height="76" rx="12" fill={!afterMode ? 'var(--status-err-bg)' : 'var(--bg-grouped)'} stroke={!afterMode ? 'var(--status-err)' : 'var(--border-strong)'} strokeWidth="2" />
            <text x="28" y="42" fontSize="11" fontWeight="700" fill={!afterMode ? 'var(--status-err)' : 'var(--text-secondary)'}>
              {isEn ? 'BEFORE' : 'AVANT'}
            </text>
            <line x1="28" y1="56" x2="128" y2="56" stroke="var(--text-tertiary)" strokeWidth="4" strokeLinecap="round" opacity="0.45" />
            <line x1="28" y1="70" x2="104" y2="70" stroke="var(--text-tertiary)" strokeWidth="4" strokeLinecap="round" opacity="0.35" />

            <path d="M164 56h30m-7-7l7 7-7 7" stroke="var(--accent)" strokeWidth="2.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <animate attributeName="opacity" values="0.45;1;0.45" dur="1.8s" repeatCount="indefinite" />
            </path>

            <rect x="204" y="14" width="142" height="84" rx="12" fill={afterMode ? 'var(--accent-soft)' : 'var(--bg-grouped)'} stroke={afterMode ? 'var(--accent)' : 'var(--border-strong)'} strokeWidth="2.5" />
            <text x="218" y="38" fontSize="11" fontWeight="800" fill="var(--accent-text)">
              {isEn ? 'AFTER (STRUCTURED)' : 'APRÈS (MAÎTRISÉ)'}
            </text>
            <rect x="218" y="48" width="114" height="10" rx="5" fill="var(--accent)" opacity="0.85" />
            <rect x="218" y="64" width="88" height="8" rx="4" fill="var(--accent)" opacity="0.55" />
            <circle cx="322" cy="76" r="10" fill="var(--accent)" />
            <path d="M317 76l3.5 3.5 6-7" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          </svg>
        )}

        {exampleText && (
          <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] whitespace-pre-line leading-relaxed">
            {exampleText}
          </div>
        )}
      </div>
    );
  }

  // Animated 3-Node Visual Mental Model / Scenario Flow for 'concept', 'scenario', 'pitch'
  return (
    <div className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--bg-grouped)] p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
          {visualType === 'scenario' || visualType === 'pitch'
            ? isEn
              ? 'Applied Visual Flow'
              : 'Mise en situation illustrée'
            : isEn
              ? 'Visual Mechanism'
              : 'Schéma animé du mécanisme'}
        </span>
        <span className="text-[11px] font-semibold text-[var(--text-secondary)] truncate max-w-[180px]">
          {topic}
        </span>
      </div>

      <svg viewBox="0 0 360 96" className="w-full h-24 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]" aria-hidden="true">
        {/* Step 1 Node */}
        <rect x="12" y="20" width="94" height="56" rx="12" fill="var(--bg-grouped)" stroke="var(--border-strong)" strokeWidth="2" />
        <circle cx="30" cy="40" r="10" fill="var(--accent-soft)" />
        <text x="30" y="44" textAnchor="middle" fontSize="11" fontWeight="800" fill="var(--accent-text)">1</text>
        <text x="46" y="43" fontSize="10.5" fontWeight="700" fill="var(--text-primary)">
          {isEn ? 'Inputs' : 'Base'}
        </text>
        <text x="22" y="61" fontSize="9" fill="var(--text-secondary)">
          {isEn ? 'Clean structure' : 'Données propres'}
        </text>

        {/* Animated Arrow 1 -> 2 */}
        <line x1="108" y1="48" x2="132" y2="48" stroke="var(--accent)" strokeWidth="2.5" strokeDasharray="4 4">
          <animate attributeName="stroke-dashoffset" from="16" to="0" dur="1.2s" repeatCount="indefinite" />
        </line>

        {/* Step 2 Node */}
        <rect x="134" y="16" width="94" height="64" rx="12" fill="var(--accent-soft)" stroke="var(--accent)" strokeWidth="2" />
        <circle cx="152" cy="38" r="10" fill="var(--accent)" />
        <text x="152" y="42" textAnchor="middle" fontSize="11" fontWeight="800" fill="#ffffff">2</text>
        <text x="168" y="41" fontSize="10.5" fontWeight="800" fill="var(--accent-text)">
          {isEn ? 'Action' : 'Méthode'}
        </text>
        <text x="144" y="61" fontSize="9" fill="var(--text-primary)">
          {domain === 'excel'
            ? '=SOMME / SI / TCD'
            : domain === 'design'
              ? 'Grille & Contraste'
              : domain === 'code'
                ? 'Logique & Test'
                : isEn
                  ? 'Core technique'
                  : 'Geste clé appliqué'}
        </text>

        {/* Animated Arrow 2 -> 3 */}
        <line x1="230" y1="48" x2="254" y2="48" stroke="var(--accent)" strokeWidth="2.5" strokeDasharray="4 4">
          <animate attributeName="stroke-dashoffset" from="16" to="0" dur="1.2s" repeatCount="indefinite" />
        </line>

        {/* Step 3 Node */}
        <rect x="256" y="20" width="92" height="56" rx="12" fill="var(--accent)" />
        <circle cx="274" cy="40" r="10" fill="#ffffff" opacity="0.22" />
        <path d="M269 40l3.5 3.5 6-7" stroke="#ffffff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <text x="290" y="43" fontSize="10.5" fontWeight="800" fill="#ffffff">
          {isEn ? 'Output' : 'Résultat'}
        </text>
        <text x="266" y="61" fontSize="9" fill="#ffffff" opacity="0.9">
          {isEn ? 'Verified & Clear' : 'Fiable & Maîtrisé'}
        </text>
      </svg>
    </div>
  );
};

function extractSafeYouTubeId(rawUrl?: string, explicitId?: string): string {
  if (explicitId && /^[A-Za-z0-9_-]{11}$/.test(explicitId)) return explicitId;
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('youtu.be')) {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
    }
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const vParam = parsed.searchParams.get('v') || '';
      if (/^[A-Za-z0-9_-]{11}$/.test(vParam)) return vParam;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts');
      if (embedIdx >= 0 && parts[embedIdx + 1] && /^[A-Za-z0-9_-]{11}$/.test(parts[embedIdx + 1])) {
        return parts[embedIdx + 1];
      }
    }
  } catch {
    return '';
  }
  return '';
}

function synthesizeDiagramForDay(
  dayMod: AcademyDayModule,
  topic: string,
  isEn: boolean
): AcademyAnimatedDiagram {
  if (dayMod.animatedDiagram && Array.isArray(dayMod.animatedDiagram.nodes) && dayMod.animatedDiagram.nodes.length >= 2) {
    return dayMod.animatedDiagram;
  }
  const k1 = dayMod.keyTakeaways?.[0] || dayMod.objective || topic;
  const k2 = dayMod.keyTakeaways?.[1] || dayMod.conceptSummary?.slice(0, 110) || dayMod.title;
  const k3 = dayMod.practicalExercise?.slice(0, 110) || dayMod.recap || dayMod.title;
  return {
    title: dayMod.title,
    subtitle: isEn ? 'Animated Concept Flow' : 'Schéma animé du processus',
    nodes: [
      { id: 'n1', label: isEn ? '1. Foundation' : '1. Préparation', detail: k1, metric: isEn ? 'Input' : 'Base' },
      { id: 'n2', label: isEn ? '2. Execution' : '2. Méthode', detail: k2, metric: isEn ? 'Core' : 'Action' },
      { id: 'n3', label: isEn ? '3. Verification' : '3. Résultat', detail: k3, metric: isEn ? 'Output' : 'Livrable' },
    ],
    drawCaption: isEn ? `Whiteboard Sketch · ${dayMod.title}` : `Tableau explicatif · ${dayMod.title}`,
    drawCallouts: [k1.slice(0, 62), k2.slice(0, 62), k3.slice(0, 62)].filter(Boolean),
  };
}

const AnimatedSchemaCanvas: React.FC<{
  diagram: AcademyAnimatedDiagram;
  isEn: boolean;
}> = ({ diagram, isEn }) => {
  const nodes = diagram.nodes.slice(0, 4);
  const [activeIdx, setActiveIdx] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    setActiveIdx(0);
  }, [diagram.title]);

  useEffect(() => {
    if (!playing || nodes.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % nodes.length);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [playing, nodes.length]);

  const activeNode = nodes[activeIdx] || nodes[0];

  return (
    <div className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--bg-grouped)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--accent-text)]">
            {diagram.subtitle || (isEn ? 'Animated Mechanism Schema' : 'Schéma animé interactif')}
          </p>
          <p className="text-xs font-bold text-[var(--text-primary)] truncate">{diagram.title}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            playTapSound();
            setPlaying((p) => !p);
          }}
          className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[11px] font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
        >
          {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          <span>{playing ? (isEn ? 'Pause' : 'Pause') : isEn ? 'Animate' : 'Animer'}</span>
        </button>
      </div>

      {/* Interactive Node Chain */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-stretch">
        {nodes.map((node, idx) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={node.id || idx}
              type="button"
              onClick={() => {
                playTapSound();
                setPlaying(false);
                setActiveIdx(idx);
              }}
              className={`relative rounded-xl border-2 p-3 text-left transition-all duration-200 cursor-pointer flex flex-col justify-between gap-1.5 ${
                isActive
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] shadow-sm scale-[1.01]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span
                  className={`text-[10px] font-extrabold uppercase tracking-wider ${
                    isActive ? 'text-[var(--accent-text)]' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {node.metric || `${isEn ? 'Step' : 'Étape'} ${idx + 1}`}
                </span>
                <span
                  className={`w-5 h-5 rounded-md text-[11px] font-extrabold flex items-center justify-center font-mono-tabular ${
                    isActive ? 'bg-[var(--accent)] text-white' : 'bg-[var(--bg-grouped)] text-[var(--text-secondary)]'
                  }`}
                >
                  {idx + 1}
                </span>
              </div>
              <p className="text-xs font-extrabold text-[var(--text-primary)] leading-snug">{node.label}</p>
            </button>
          );
        })}
      </div>

      {/* Animated SVG Flow Indicator */}
      <svg viewBox="0 0 360 28" className="w-full h-7 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)]" aria-hidden="true">
        <line x1="24" y1="14" x2="336" y2="14" stroke="var(--border-strong)" strokeWidth="2.5" strokeDasharray="6 6">
          <animate attributeName="stroke-dashoffset" from="24" to="0" dur="1.4s" repeatCount="indefinite" />
        </line>
        {nodes.map((_, idx) => {
          const cx = nodes.length === 1 ? 180 : 48 + idx * ((312 - 48) / Math.max(1, nodes.length - 1));
          const isActive = idx === activeIdx;
          return (
            <g key={idx}>
              <circle
                cx={cx}
                cy="14"
                r={isActive ? 9 : 6}
                fill={isActive ? 'var(--accent)' : 'var(--bg-elevated)'}
                stroke={isActive ? 'var(--accent-text)' : 'var(--border-strong)'}
                strokeWidth="2"
              />
              {isActive && (
                <circle cx={cx} cy="14" r="12" fill="none" stroke="var(--accent)" strokeWidth="1.5" opacity="0.55">
                  <animate attributeName="r" values="9;14;9" dur="1.6s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.7;0.1;0.7" dur="1.6s" repeatCount="indefinite" />
                </circle>
              )}
            </g>
          );
        })}
      </svg>

      {activeNode && (
        <div className="p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--accent)]/40 text-xs leading-relaxed">
          <p className="font-extrabold text-[var(--accent-text)] mb-0.5">{activeNode.label}</p>
          <p className="text-[var(--text-primary)]">{activeNode.detail}</p>
        </div>
      )}
    </div>
  );
};

const DrawSketchBoard: React.FC<{
  diagram: AcademyAnimatedDiagram;
  topic: string;
  isEn: boolean;
}> = ({ diagram, topic, isEn }) => {
  const [replaySeed, setReplaySeed] = useState(0);
  const callouts = (diagram.drawCallouts || []).slice(0, 3);
  const c1 = callouts[0] || diagram.nodes[0]?.detail || topic;
  const c2 = callouts[1] || diagram.nodes[1]?.detail || diagram.title;
  const c3 = callouts[2] || diagram.nodes[2]?.detail || '';

  return (
    <div className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--bg-grouped)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--accent-text)]">
            {isEn ? 'Illustrated Whiteboard Sketch (Draw)' : 'Dessin explicatif au tableau (Draw)'}
          </p>
          <p className="text-xs font-bold text-[var(--text-primary)] truncate">
            {diagram.drawCaption || diagram.title}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            playTapSound();
            setReplaySeed((s) => s + 1);
          }}
          className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[11px] font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{isEn ? 'Replay sketch' : 'Rejouer le tracé'}</span>
        </button>
      </div>

      {/* Chalkboard / Sketchpad SVG with live animated stroke drawing */}
      <div
        key={replaySeed}
        className="rounded-xl border-2 border-slate-700/80 bg-slate-900 text-slate-100 p-3 shadow-inner overflow-hidden"
      >
        <svg viewBox="0 0 420 185" className="w-full h-44 sm:h-48" aria-label={diagram.drawCaption || diagram.title}>
          <defs>
            <pattern id={`sketchGrid-${replaySeed}`} width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth="0.7" />
            </pattern>
          </defs>
          <rect x="0" y="0" width="420" height="185" rx="8" fill={`url(#sketchGrid-${replaySeed})`} />

          {/* Hand-drawn sketch box 1 */}
          <path
            d="M 16 26 Q 72 22 128 27 Q 131 66 127 104 Q 70 107 15 103 Q 13 65 16 26 Z"
            fill="rgba(16, 185, 129, 0.12)"
            stroke="#34d399"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray="420"
            strokeDashoffset="420"
          >
            <animate attributeName="stroke-dashoffset" from="420" to="0" dur="0.7s" fill="freeze" />
          </path>
          <text x="26" y="45" fontSize="10.5" fontWeight="800" fill="#6ee7b7">
            1. {diagram.nodes[0]?.metric || (isEn ? 'Input' : 'Départ')}
          </text>
          <text x="26" y="64" fontSize="9.5" fill="#e2e8f0">
            {c1.slice(0, 20)}
          </text>
          <text x="26" y="78" fontSize="9.5" fill="#cbd5e1">
            {c1.slice(20, 40)}
          </text>

          {/* Curved hand-drawn chalk arrow 1 -> 2 */}
          <path
            d="M 134 62 Q 152 46 168 62 M 161 55 L 169 62 L 160 68"
            fill="none"
            stroke="#fbbf24"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="80"
            strokeDashoffset="80"
          >
            <animate attributeName="stroke-dashoffset" from="80" to="0" begin="0.45s" dur="0.45s" fill="freeze" />
          </path>

          {/* Highlighted circled key rule (Box 2) */}
          <ellipse
            cx="230"
            cy="66"
            rx="56"
            ry="42"
            fill="rgba(251, 191, 36, 0.1)"
            stroke="#fbbf24"
            strokeWidth="2.4"
            strokeDasharray="340"
            strokeDashoffset="340"
          >
            <animate attributeName="stroke-dashoffset" from="340" to="0" begin="0.7s" dur="0.7s" fill="freeze" />
          </ellipse>
          <text x="230" y="54" textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#fcd34d">
            2. {diagram.nodes[1]?.metric || (isEn ? 'Core Rule' : 'Méthode')}
          </text>
          <text x="230" y="71" textAnchor="middle" fontSize="9" fill="#f8fafc">
            {c2.slice(0, 20)}
          </text>
          <text x="230" y="84" textAnchor="middle" fontSize="9" fill="#e2e8f0">
            {c2.slice(20, 40)}
          </text>

          {/* Curved hand-drawn arrow 2 -> 3 */}
          <path
            d="M 290 62 Q 306 78 320 62 M 313 55 L 321 62 L 312 68"
            fill="none"
            stroke="#34d399"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="80"
            strokeDashoffset="80"
          >
            <animate attributeName="stroke-dashoffset" from="80" to="0" begin="1.15s" dur="0.45s" fill="freeze" />
          </path>

          {/* Box 3 Final Output */}
          <path
            d="M 326 28 Q 368 24 406 29 Q 409 68 405 103 Q 366 106 325 101 Z"
            fill="rgba(16, 185, 129, 0.22)"
            stroke="#10b981"
            strokeWidth="2.4"
            strokeDasharray="360"
            strokeDashoffset="360"
          >
            <animate attributeName="stroke-dashoffset" from="360" to="0" begin="1.35s" dur="0.6s" fill="freeze" />
          </path>
          <text x="335" y="48" fontSize="10.5" fontWeight="800" fill="#6ee7b7">
            3. {diagram.nodes[2]?.metric || (isEn ? 'Result' : 'Résultat')}
          </text>
          <text x="335" y="66" fontSize="9" fill="#ffffff">
            {(c3 || diagram.title).slice(0, 15)}
          </text>
          <text x="335" y="80" fontSize="9" fill="#cbd5e1">
            {(c3 || diagram.title).slice(15, 30)}
          </text>

          {/* Hand-drawn underline summary bar */}
          <path
            d="M 22 142 Q 210 137 398 143"
            fill="none"
            stroke="#60a5fa"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray="400"
            strokeDashoffset="400"
          >
            <animate attributeName="stroke-dashoffset" from="400" to="0" begin="1.65s" dur="0.55s" fill="freeze" />
          </path>
          {/* Animated glowing chalk stylus tracing key nodes */}
          <circle r="4.5" fill="#fbbf24" stroke="#ffffff" strokeWidth="1.5">
            <animateMotion
              dur="2.2s"
              repeatCount="1"
              fill="freeze"
              path="M 16 26 L 128 27 L 168 62 L 230 66 L 321 62 L 406 29 L 398 143"
            />
          </circle>
          <text x="24" y="164" fontSize="10" fontWeight="700" fill="#93c5fd">
            ✓ {c3 ? c3.slice(0, 58) : diagram.nodes[0]?.detail.slice(0, 58)}
          </text>
        </svg>
      </div>
    </div>
  );
};

const WebEducationalMediaDeck: React.FC<{
  mediaItems: AcademyWebMediaItem[];
  topic: string;
  courseId?: string;
  bearerToken: string | null;
  language: AppLanguage;
  onMediaRefreshed?: (items: AcademyWebMediaItem[]) => void;
}> = ({ mediaItems, topic, courseId, bearerToken, language, onMediaRefreshed }) => {
  const isEn = language === 'en';
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [loadingFresh, setLoadingFresh] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const handleRefreshMedia = async () => {
    playTapSound();
    setLoadingFresh(true);
    setRefreshError(null);
    try {
      const res = await refreshAcademyMediaRequest(bearerToken, {
        topic,
        courseId,
        language,
      });
      if (Array.isArray(res.webMedia)) {
        onMediaRefreshed?.(res.webMedia);
      }
    } catch (err) {
      setRefreshError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Unable to fetch internet resources right now.'
            : 'Recherche web momentanément indisponible.'
      );
    } finally {
      setLoadingFresh(false);
    }
  };

  return (
    <div className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--bg-grouped)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--accent-text)]">
            {isEn ? 'Internet Educational Resources' : 'Vidéos, Images & Ressources Web éducatives'}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            {isEn
              ? 'Verified YouTube tutorials, Wikimedia diagrams, and guides grounded for this topic.'
              : 'Tutoriels vidéo, images/schémas encyclopédiques et guides web sélectionnés pour ce cours.'}
          </p>
        </div>
        <button
          type="button"
          disabled={loadingFresh}
          onClick={() => void handleRefreshMedia()}
          className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[11px] font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
        >
          {loadingFresh ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          <span>{isEn ? 'Find Web Media' : 'Charger médias web'}</span>
        </button>
      </div>

      {refreshError && (
        <p className="text-xs font-semibold text-[var(--status-err)]">{refreshError}</p>
      )}

      {mediaItems.length === 0 ? (
        <div className="p-4 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] text-center space-y-2.5">
          <Globe className="w-6 h-6 mx-auto text-[var(--accent-text)]" />
          <p className="text-xs text-[var(--text-secondary)]">
            {isEn
              ? 'No web videos or diagrams attached to this lesson yet. Click below to fetch verified educational media.'
              : 'Aucune vidéo ou image web encore chargée sur cette leçon. Cliquez pour trouver des supports éducatifs vérifiés.'}
          </p>
          <button
            type="button"
            disabled={loadingFresh}
            onClick={() => void handleRefreshMedia()}
            className="min-h-[36px] px-4 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {loadingFresh ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Video className="w-3.5 h-3.5" />}
            <span>{isEn ? 'Discover Educational Media' : 'Trouver vidéos & schémas sur internet'}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {mediaItems.map((item, idx) => {
            const safeUrl = sanitizeHttpUrl(item.url);
            const ytId = extractSafeYouTubeId(safeUrl || item.embedUrl, item.youtubeId);
            const isVideo = item.kind === 'video' && Boolean(ytId);
            const isExpanded = activeVideoId === (item.id || `${idx}`);
            const imgSrc = sanitizeHttpUrl(item.thumbnailUrl) || (item.kind === 'image' ? safeUrl : '');
            const isImgBroken = Boolean(brokenImages[item.id || `${idx}`]);

            if (isVideo && ytId) {
              return (
                <div
                  key={item.id || idx}
                  className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] overflow-hidden flex flex-col justify-between"
                >
                  {isExpanded ? (
                    <div className="aspect-video w-full bg-black">
                      <iframe
                        src={`https://www.youtube-nocookie.com/embed/${ytId}?rel=0`}
                        title={item.title}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        className="w-full h-full border-0"
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setActiveVideoId(item.id || `${idx}`);
                      }}
                      className="relative aspect-video w-full bg-slate-900 overflow-hidden group cursor-pointer"
                    >
                      <img
                        src={
                          !isImgBroken && imgSrc
                            ? imgSrc
                            : `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`
                        }
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        onError={() => setBrokenImages((p) => ({ ...p, [item.id || `${idx}`]: true }))}
                        className="w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform duration-200"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                        <span className="w-11 h-11 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shadow-lg">
                          <Play className="w-5 h-5 fill-white ml-0.5" />
                        </span>
                      </span>
                    </button>
                  )}
                  <div className="p-3 space-y-1.5">
                    <p className="text-[11px] font-bold text-[var(--accent-text)]">
                      Vidéo · {item.sourceName || 'YouTube'}
                    </p>
                    <p className="text-xs font-extrabold text-[var(--text-primary)] line-clamp-2">
                      {item.title}
                    </p>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setActiveVideoId(isExpanded ? null : item.id || `${idx}`)}
                        className="text-[11px] font-bold text-[var(--accent-text)] hover:underline cursor-pointer"
                      >
                        {isExpanded
                          ? isEn
                            ? 'Hide player'
                            : 'Réduire la vidéo'
                          : isEn
                            ? 'Watch here'
                            : 'Lire dans la leçon'}
                      </button>
                      {safeUrl && (
                        <button
                          type="button"
                          onClick={() => void openExternalUrl(safeUrl)}
                          className="text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>{isEn ? 'Open' : 'Ouvrir'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            }

            if (item.kind === 'image' && imgSrc) {
              return (
                <div
                  key={item.id || idx}
                  className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] overflow-hidden flex flex-col justify-between"
                >
                  <div className="aspect-video w-full bg-[var(--bg-grouped)] overflow-hidden flex items-center justify-center">
                    <img
                      src={isImgBroken ? getDomainIllustration(topic) : imgSrc}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      onError={() => setBrokenImages((p) => ({ ...p, [item.id || `${idx}`]: true }))}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-3 space-y-1">
                    <p className="text-[11px] font-bold text-[var(--accent-text)]">
                      {isEn ? 'Diagram / Image' : 'Illustration'} · {item.sourceName || 'Wikimedia'}
                    </p>
                    <p className="text-xs font-extrabold text-[var(--text-primary)] line-clamp-2">
                      {item.title}
                    </p>
                    {item.caption && (
                      <p className="text-[11px] text-[var(--text-secondary)] line-clamp-2">
                        {item.caption}
                      </p>
                    )}
                    {safeUrl && (
                      <button
                        type="button"
                        onClick={() => void openExternalUrl(safeUrl)}
                        className="pt-1 text-[11px] font-semibold text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>{isEn ? 'View source' : 'Voir la source'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <div
                key={item.id || idx}
                className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 flex flex-col justify-between gap-2"
              >
                <div className="space-y-1">
                  <p className="text-[11px] font-bold text-[var(--accent-text)]">
                    {isEn ? 'Web Guide' : 'Fiche Web'} · {item.sourceName || 'Web'}
                  </p>
                  <p className="text-xs font-extrabold text-[var(--text-primary)] line-clamp-2">
                    {item.title}
                  </p>
                  {item.caption && (
                    <p className="text-[11px] text-[var(--text-secondary)] line-clamp-3">
                      {item.caption}
                    </p>
                  )}
                </div>
                {safeUrl && (
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(safeUrl)}
                    className="self-start min-h-[30px] px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] text-[11px] font-bold inline-flex items-center gap-1.5 hover:opacity-85 cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>{isEn ? 'Open article' : 'Consulter le guide'}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const LessonIllustrationDeck: React.FC<{
  visualType: AcademyInteractiveStep['visualType'];
  topic: string;
  dayModule: AcademyDayModule;
  courseResources?: AcademyWebMediaItem[];
  courseId?: string;
  bearerToken: string | null;
  language: AppLanguage;
  onMediaRefreshed?: (items: AcademyWebMediaItem[]) => void;
}> = ({
  visualType,
  topic,
  dayModule,
  courseResources = [],
  courseId,
  bearerToken,
  language,
  onMediaRefreshed,
}) => {
  const isEn = language === 'en';
  const [activeTab, setActiveTab] = useState<'draw' | 'schema' | 'lab' | 'web'>('draw');

  const diagram = useMemo(
    () => synthesizeDiagramForDay(dayModule, topic, isEn),
    [dayModule, topic, isEn]
  );

  const combinedMedia = useMemo(() => {
    const raw = [...(dayModule.webMedia || []), ...(courseResources || [])];
    const seen = new Set<string>();
    return raw.filter((item) => {
      const key = item.url || item.id || item.title;
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 6);
  }, [dayModule.webMedia, courseResources]);

  const tabs: Array<{
    id: 'draw' | 'schema' | 'lab' | 'web';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'draw', label: isEn ? 'Draw Animation' : 'Dessin animé (Draw)', icon: PenTool },
    { id: 'schema', label: isEn ? 'Animated Schema' : 'Schéma animé', icon: Zap },
    { id: 'lab', label: isEn ? 'Practice Lab' : 'Atelier', icon: Dumbbell },
    {
      id: 'web',
      label: isEn
        ? `Web & Video (${combinedMedia.length})`
        : `Vidéo & Web (${combinedMedia.length})`,
      icon: ImageIcon,
    },
  ];

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={isEn ? 'Educational Illustrations' : 'Illustrations pédagogiques'}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                playTapSound();
                setActiveTab(tab.id);
              }}
              className={`min-h-[34px] px-3 py-1.5 rounded-xl border text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                  : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'lab' && (
        <ConcreteLessonVisual
          visualType={visualType}
          topic={topic}
          exampleText={
            visualType === 'example' || visualType === 'comparison'
              ? dayModule.example
              : undefined
          }
          takeaways={dayModule.keyTakeaways}
          isEn={isEn}
        />
      )}
      {activeTab === 'schema' && <AnimatedSchemaCanvas diagram={diagram} isEn={isEn} />}
      {activeTab === 'draw' && <DrawSketchBoard diagram={diagram} topic={topic} isEn={isEn} />}
      {activeTab === 'web' && (
        <WebEducationalMediaDeck
          mediaItems={combinedMedia}
          topic={topic}
          courseId={courseId}
          bearerToken={bearerToken}
          language={language}
          onMediaRefreshed={onMediaRefreshed}
        />
      )}
    </div>
  );
};

function getPathOffsetPx(index: number): number {
  const cycleIndex = index % 8;
  let indentationLevel = 0;
  if (cycleIndex <= 2) {
    indentationLevel = cycleIndex;
  } else if (cycleIndex <= 4) {
    indentationLevel = 4 - cycleIndex;
  } else if (cycleIndex <= 6) {
    indentationLevel = 4 - cycleIndex;
  } else {
    indentationLevel = cycleIndex - 8;
  }
  return indentationLevel * 42;
}

const CONFETTI_SPECS = [
  { x: '-140px', y: '-80px', bg: '#0a4d30', delay: '0ms' },
  { x: '-90px', y: '-120px', bg: '#168050', delay: '60ms' },
  { x: '-35px', y: '-135px', bg: '#f59e0b', delay: '110ms' },
  { x: '35px', y: '-135px', bg: '#10b981', delay: '40ms' },
  { x: '95px', y: '-115px', bg: '#fbbf24', delay: '90ms' },
  { x: '145px', y: '-75px', bg: '#168050', delay: '130ms' },
  { x: '-110px', y: '-40px', bg: '#0a4d30', delay: '80ms' },
  { x: '115px', y: '-35px', bg: '#fbbf24', delay: '150ms' },
];

function mergeAcademyStates(primary: AcademyState, secondary: AcademyState | null): AcademyState {
  if (!secondary) return primary;
  const byKey = new Map<string, AcademyCourse>();
  for (const c of [...(primary.courses || []), ...(secondary.courses || [])]) {
    if (!c || !c.skillTopic) continue;
    const key = c.id || c.skillTopic.trim().toLowerCase();
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, c);
      continue;
    }
    const existingDone = existing.days.filter((d) => d.completed).length;
    const candDone = c.days.filter((d) => d.completed).length;
    if (candDone > existingDone) {
      byKey.set(key, c);
    }
  }
  const mergedCourses = Array.from(byKey.values()).slice(0, 15);
  return {
    xpTotal: Math.max(primary.xpTotal || 0, secondary.xpTotal || 0),
    streakDays: Math.max(primary.streakDays || 0, secondary.streakDays || 0),
    lastCompletedDate: primary.lastCompletedDate || secondary.lastCompletedDate,
    courses: mergedCourses,
  };
}

export const SkillAcademyView: React.FC<SkillAcademyViewProps> = ({
  language,
  bearerToken,
  analysis,
  targetRole,
  learnerName,
  userId,
  isAdmin = false,
}) => {
  const isEn = language === 'en';
  const [state, setState] = useState<AcademyState>(() => readGuestAcademyState());
  const [isGuestMode, setIsGuestMode] = useState<boolean>(!bearerToken);
  const [activeCourseId, setActiveCourseId] = useState<string | null>(() => readGuestAcademyState().courses[0]?.id || null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(bearerToken));

  // Navigation inside Formation (EVOLYS Sidebar + Mobile Slide-out Drawer)
  const [section, setSection] = useState<AcademySection>('learn');
  const [showCreator, setShowCreator] = useState<boolean>(() => !bearerToken && readGuestAcademyState().courses.length === 0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Course creation state
  const [skillTopic, setSkillTopic] = useState('');
  const [learningGoal, setLearningGoal] = useState('');
  const [level, setLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('beginner');
  const [selectedSourceDoc, setSelectedSourceDoc] = useState<AcademySourceDocument | null>(null);
  const [shareNewCourse, setShareNewCourse] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [genStage, setGenStage] = useState<0 | 1 | 2>(0);
  const [error, setError] = useState<string | null>(null);

  // Multi-source documents, CV recommendations & Community catalog state
  const [documents, setDocuments] = useState<AcademySourceDocument[]>([]);
  const [communityCourses, setCommunityCourses] = useState<CommunityAcademyCourse[]>([]);
  const [cvRecommendations, setCvRecommendations] = useState<AcademyCvRecommendationPayload | null>(null);
  const [loadingCommunity, setLoadingCommunity] = useState(false);
  const [communityFilter, setCommunityFilter] = useState<'all' | 'official' | 'docs' | 'cv'>('all');
  const [communityNotice, setCommunityNotice] = useState<string | null>(null);
  const [busyPublishId, setBusyPublishId] = useState<string | null>(null);
  const [busyEnrollId, setBusyEnrollId] = useState<string | null>(null);

  // Document upload form state
  const docFileInputRef = useRef<HTMLInputElement | null>(null);
  const [docTitle, setDocTitle] = useState('');
  const [docTextPaste, setDocTextPaste] = useState('');
  const [docVisibility, setDocVisibility] = useState<'public' | 'private'>('public');
  const [docSelectedFile, setDocSelectedFile] = useState<{
    fileName: string;
    mimeType: string;
    fileBase64: string;
  } | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docUploadError, setDocUploadError] = useState<string | null>(null);

  // Sound, Certificate & Confirmation state
  const [soundMuted, setSoundMuted] = useState<boolean>(() => isAcademySoundMuted());
  const [confirmReset, setConfirmReset] = useState(false);
  const [deletingCourseId, setDeletingCourseId] = useState<string | null>(null);
  const [certCustomName, setCertCustomName] = useState<string>('');

  // Focused Lesson / Practice Arena state
  const [arenaDayNum, setArenaDayNum] = useState<number | null>(null);
  const [practiceQuestions, setPracticeQuestions] = useState<AcademyQuizQuestion[] | null>(null);
  const [arenaPhase, setArenaPhase] = useState<ArenaPhase>('teaching');
  const [teachIndex, setTeachIndex] = useState(0);
  const [revealedSteps, setRevealedSteps] = useState<Record<string, boolean>>({});
  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | undefined>(undefined);
  const [selectedOrderSteps, setSelectedOrderSteps] = useState<string[]>([]);
  const [quizStatus, setQuizStatus] = useState<QuizCheckStatus>('none');
  const [hearts, setHearts] = useState<number>(MAX_HEARTS);
  const [comboStreak, setComboStreak] = useState<number>(0);
  const [firstTryCorrectCount, setFirstTryCorrectCount] = useState<number>(0);
  const [hadMistakeOnCurrentQ, setHadMistakeOnCurrentQ] = useState<boolean>(false);
  const [completing, setCompleting] = useState(false);
  const [lastGainedXp, setLastGainedXp] = useState<number>(0);
  const [completionError, setCompletionError] = useState<string | null>(null);

  const pushStateToFirestore = useCallback((nextState: AcademyState) => {
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    ensureFirestoreUserProfile(fbUser)
      .then(() => saveAcademyStateToFirestore(fbUser.uid, nextState))
      .catch(() => {});
  }, []);

  const cvSuggestedSkills = useMemo(() => {
    const items: string[] = [];
    if (analysis?.contentIssues?.length) {
      for (const issue of analysis.contentIssues.slice(0, 2)) {
        if (issue.title) items.push(issue.title);
      }
    }
    if (targetRole && targetRole.trim()) {
      items.push(`${targetRole.trim()} — ${isEn ? 'Practice & Mastery' : 'Pratique & Maîtrise'}`);
    }
    return items;
  }, [analysis, targetRole, isEn]);

  useEffect(() => {
    let mounted = true;
    const localSnapshot = readGuestAcademyState();
    const fbUser = auth.currentUser;

    if (!bearerToken) {
      setIsGuestMode(true);
      setState(localSnapshot);
      setActiveCourseId((prev) => prev || localSnapshot.courses[0]?.id || null);
      setShowCreator(localSnapshot.courses.length === 0);
      setLoading(false);
      return;
    }

    Promise.all([
      fetchAcademyStateRequest(bearerToken).catch(() => null),
      fbUser ? getAcademyStateFromFirestore(fbUser.uid).catch(() => null) : Promise.resolve(null),
    ])
      .then(([res, cloudState]) => {
        if (!mounted) return;
        if (!res || res.guest) {
          const merged = mergeAcademyStates(localSnapshot, cloudState);
          setIsGuestMode(true);
          setState(merged);
          if (merged.courses.length > 0) {
            setActiveCourseId((prev) => prev || merged.courses[0].id);
            setShowCreator(false);
          } else {
            setShowCreator(true);
          }
          return;
        }

        setIsGuestMode(false);
        const merged = mergeAcademyStates(res.state, cloudState);
        setState(merged);
        if (
          cloudState &&
          (merged.courses.length > res.state.courses.length || merged.xpTotal > res.state.xpTotal)
        ) {
          syncAcademyStateRequest(bearerToken, merged).catch(() => {});
        } else if (fbUser && res.state.courses.length > (cloudState?.courses.length || 0)) {
          pushStateToFirestore(merged);
        }

        if (merged.courses.length > 0) {
          setActiveCourseId((prev) => prev || merged.courses[0].id);
          setShowCreator(false);
        } else {
          setShowCreator(true);
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [bearerToken, userId, pushStateToFirestore]);

  useEffect(() => {
    if (!generating) {
      setGenStage(0);
      return;
    }
    setGenStage(0);
    const t1 = window.setTimeout(() => setGenStage(1), 1600);
    const t2 = window.setTimeout(() => setGenStage(2), 3600);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [generating]);

  const activeCourse: AcademyCourse | undefined = useMemo(
    () => state.courses.find((c) => c.id === activeCourseId) || state.courses[0],
    [state.courses, activeCourseId]
  );

  const units = useMemo(() => {
    if (!activeCourse) return [];
    const map = new Map<
      number,
      {
        unitOrder: number;
        unitTitle: string;
        unitDescription: string;
        days: AcademyDayModule[];
      }
    >();
    activeCourse.days.forEach((d, idx) => {
      const order = d.unitOrder ?? (idx < 3 ? 1 : 2);
      const defaultTitle =
        order === 1
          ? isEn
            ? 'Unit 1 · Foundations & Core Habits'
            : 'Unité 1 · Fondamentaux & Réflexes clés'
          : isEn
            ? 'Unit 2 · Applied Cases & Mastery'
            : 'Unité 2 · Pratique appliquée & Maîtrise';
      const defaultDesc =
        order === 1
          ? isEn
            ? `Build reliable fundamentals and daily reflexes for ${activeCourse.skillTopic}.`
            : `Posez des bases solides et les bons réflexes sur ${activeCourse.skillTopic}.`
          : isEn
            ? `Apply ${activeCourse.skillTopic} on real cases, KPIs, and job-ready deliverables.`
            : `Mettez ${activeCourse.skillTopic} en pratique sur des cas réels et livrables pro.`;
      if (!map.has(order)) {
        map.set(order, {
          unitOrder: order,
          unitTitle: d.unitTitle || defaultTitle,
          unitDescription: d.unitDescription || defaultDesc,
          days: [],
        });
      }
      map.get(order)!.days.push(d);
    });
    return Array.from(map.values()).sort((a, b) => a.unitOrder - b.unitOrder);
  }, [activeCourse, isEn]);

  const activeDayModule = useMemo(
    () => activeCourse?.days.find((d) => d.day === arenaDayNum) || null,
    [activeCourse, arenaDayNum]
  );

  const teachingCards: AcademyInteractiveStep[] = useMemo(() => {
    if (!activeDayModule || practiceQuestions) return [];
    if (Array.isArray(activeDayModule.interactiveSteps) && activeDayModule.interactiveSteps.length > 0) {
      return activeDayModule.interactiveSteps.map((st, idx) => ({
        ...st,
        id: st.id || `step_${activeDayModule.day}_${idx}`,
        body: st.body || activeDayModule.conceptSummary,
      }));
    }
    return [
      {
        id: `step_${activeDayModule.day}_1`,
        title: isEn ? '1. Core Concept & Objective' : '1. Objectif & Notion clé',
        visualType: 'concept',
        body: [activeDayModule.objective, activeDayModule.conceptSummary].filter(Boolean).join('\n\n'),
        promptQuestion: isEn
          ? 'Tap to see the key takeaway to remember'
          : 'Touchez pour révéler le point essentiel à retenir',
        revealAnswer: activeDayModule.keyTakeaways[0] || activeDayModule.conceptSummary,
      },
      {
        id: `step_${activeDayModule.day}_2`,
        title: isEn ? '2. Concrete Example & Checklist' : '2. Exemple & Points d’action',
        visualType: 'example',
        body: [
          activeDayModule.example,
          activeDayModule.keyTakeaways.map((pt) => `• ${pt}`).join('\n'),
        ]
          .filter(Boolean)
          .join('\n\n'),
        promptQuestion: isEn
          ? 'Tap to check the common pitfall to avoid'
          : 'Touchez pour révéler le piège à éviter',
        revealAnswer:
          activeDayModule.keyTakeaways[1] ||
          activeDayModule.keyTakeaways[0] ||
          activeDayModule.practicalExercise,
      },
      {
        id: `step_${activeDayModule.day}_3`,
        title: isEn ? '3. Practical Application & Recap' : '3. Application pratique & Synthèse',
        visualType: 'scenario',
        body: [activeDayModule.practicalExercise, activeDayModule.recap].filter(Boolean).join('\n\n'),
        promptQuestion: isEn
          ? 'Ready to launch the interactive challenges?'
          : 'Touchez pour vérifier votre repère avant les défis quiz',
        revealAnswer:
          activeDayModule.recap ||
          (isEn
            ? 'Great! Continue to the interactive challenges below.'
            : 'Parfait ! Passez maintenant aux défis interactifs pour gagner vos XP.'),
      },
    ];
  }, [activeDayModule, practiceQuestions, isEn]);

  const activeQuestions: AcademyQuizQuestion[] = useMemo(
    () => practiceQuestions || activeDayModule?.quiz || [],
    [practiceQuestions, activeDayModule]
  );

  const currentQuestion = activeQuestions[quizIndex];
  const currentTeachCard = teachingCards[teachIndex];

  const shuffledOrderPool = useMemo(() => {
    if (!currentQuestion || currentQuestion.type !== 'order_steps') return [];
    return getDeterministicShuffledSteps(currentQuestion);
  }, [currentQuestion]);

  const targetOrderItems = useMemo(() => {
    if (!currentQuestion || currentQuestion.type !== 'order_steps') return [];
    return Array.isArray(currentQuestion.orderedItems) && currentQuestion.orderedItems.length >= 2
      ? currentQuestion.orderedItems
      : currentQuestion.options;
  }, [currentQuestion]);

  const isOrderQuestion = currentQuestion?.type === 'order_steps' && targetOrderItems.length >= 2;
  const isFillBlankQuestion =
    currentQuestion?.type === 'fill_blank' && Boolean(currentQuestion.snippet?.includes('___'));
  const hasQuizAnswerReady = isOrderQuestion
    ? selectedOrderSteps.length === targetOrderItems.length
    : selectedOption !== undefined;

  const isInArena = Boolean(practiceQuestions || (arenaDayNum !== null && activeCourse && activeDayModule));

  const arenaProgressPct = useMemo(() => {
    if (!isInArena) return 0;
    if (arenaPhase === 'completed') return 100;
    const totalUnits = teachingCards.length + Math.max(1, activeQuestions.length);
    if (arenaPhase === 'teaching') {
      return Math.max(8, Math.round(((teachIndex + 1) / totalUnits) * 100));
    }
    const answeredUnits = teachingCards.length + quizIndex + (quizStatus === 'correct' ? 1 : 0);
    return Math.min(99, Math.round((answeredUnits / totalUnits) * 100));
  }, [isInArena, arenaPhase, teachIndex, teachingCards.length, quizIndex, activeQuestions.length, quizStatus]);

  const handleToggleMute = () => {
    const next = !soundMuted;
    setSoundMuted(next);
    setAcademySoundMuted(next);
    if (!next) playTapSound();
  };

  const handleDownloadCertificate = useCallback(
    (course: AcademyCourse) => {
      playTapSound();
      const completedDays = course.days.filter((d) => d.completed);
      const totalXpCourse = completedDays.reduce((sum, d) => sum + (d.xpReward || 25), 0);
      const lastDate = completedDays
        .map((d) => d.completedAt)
        .filter(Boolean)
        .sort()
        .pop();
      const fallbackName = isEn ? 'EVOLYS Learner' : 'Apprenant EVOLYS';
      const resolvedName = certCustomName.trim() || learnerName?.trim() || fallbackName;
      exportAcademyCertificateToPdf({
        learnerName: resolvedName,
        skillTopic: course.skillTopic,
        level: course.level,
        completedLessons: completedDays.length,
        totalLessons: course.days.length,
        xpEarned: Math.max(totalXpCourse, 150),
        completedAt: lastDate,
        certificateId: `EVOLYS-${course.id.slice(-5).toUpperCase()}-${completedDays.length}L`,
        language,
      });
    },
    [certCustomName, learnerName, isEn, language]
  );

  const loadSourcesAndCommunity = useCallback(async () => {
    setLoadingCommunity(true);
    try {
      const [docsRes, commRes, recRes] = await Promise.all([
        fetchAcademyDocumentsRequest(bearerToken).catch(() => ({ documents: [] })),
        fetchCommunityCoursesRequest().catch(() => ({ courses: [] })),
        fetchAcademyRecommendationsRequest(bearerToken, {
          structuredCv: analysis?.structuredCv || null,
          missingKeywords:
            analysis?.quickWins?.map((q) => q.title).filter((t): t is string => Boolean(t)) || [],
          contentIssues: analysis?.contentIssues || [],
          targetRole: targetRole || '',
          language,
        }).catch(() => null),
      ]);
      setDocuments(docsRes.documents || []);
      setCommunityCourses(commRes.courses || []);
      if (recRes) setCvRecommendations(recRes);
    } finally {
      setLoadingCommunity(false);
    }
  }, [bearerToken, analysis, targetRole, language]);

  useEffect(() => {
    void loadSourcesAndCommunity();
  }, [loadSourcesAndCommunity]);

  const handleGenerateCourse = async (
    e?: React.FormEvent,
    topicOverride?: string,
    opts?: {
      levelOverride?: 'beginner' | 'intermediate' | 'advanced';
      goalOverride?: string;
      sourceDocumentId?: string;
      generationMode?: 'ai_topic' | 'learn_from_cv' | 'teach_from_cv' | 'from_document';
      shareWithCommunity?: boolean;
    }
  ) => {
    if (e) e.preventDefault();
    const docId = opts?.sourceDocumentId ?? selectedSourceDoc?.id;
    const cleanTopic = (topicOverride ?? skillTopic ?? selectedSourceDoc?.suggestedTopic ?? '').trim();
    if (!cleanTopic && !docId) {
      setError(
        isEn
          ? 'Please enter the skill you want to master or pick one of the suggestions.'
          : 'Indiquez la compétence que vous souhaitez maîtriser ou choisissez un exemple ci-dessous.'
      );
      return;
    }
    playTapSound();
    setGenerating(true);
    setError(null);
    setCommunityNotice(null);
    try {
      const shareFlag = opts?.shareWithCommunity ?? shareNewCourse;
      const res = await generateAcademyCourseRequest(bearerToken, {
        skillTopic: cleanTopic,
        level: opts?.levelOverride ?? level,
        goal: opts?.goalOverride ?? (learningGoal.trim() || undefined),
        language,
        sourceDocumentId: docId || undefined,
        generationMode: opts?.generationMode || (docId ? 'from_document' : 'ai_topic'),
        shareWithCommunity: shareFlag,
      });

      if (res.guest || isGuestMode) {
        setIsGuestMode(true);
        setState((prev) => {
          const nextState: AcademyState = {
            ...prev,
            courses: [
              res.course,
              ...prev.courses.filter((c) => c.skillTopic.toLowerCase() !== cleanTopic.toLowerCase()),
            ].slice(0, 12),
          };
          writeGuestAcademyState(nextState);
          pushStateToFirestore(nextState);
          return nextState;
        });
      } else {
        setState(res.state);
        pushStateToFirestore(res.state);
      }
      setActiveCourseId(res.course.id);
      setSection('learn');
      setShowCreator(false);
      setSkillTopic('');
      setLearningGoal('');
      setSelectedSourceDoc(null);
      setShareNewCourse(false);
      if (shareFlag) {
        void loadSourcesAndCommunity();
      }
      playSuccessChime();
    } catch (err) {
      playErrorTone();
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Could not generate course. Please try again.'
            : 'Impossible de créer ce parcours pour le moment. Réessayez.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleUploadSourceDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bearerToken) {
      setDocUploadError(
        isEn
          ? 'Please sign in to your EVOLYS account to upload and index documents.'
          : 'Connectez-vous à votre compte EVOLYS pour importer un document pédagogique.'
      );
      return;
    }
    if (!docSelectedFile && docTextPaste.trim().length < 20) {
      setDocUploadError(
        isEn
          ? 'Select a file (PDF, DOCX, TXT, Image) or paste at least 20 characters of study content.'
          : 'Sélectionnez un fichier (PDF, DOCX, TXT, Image) ou collez au moins quelques lignes de contenu.'
      );
      return;
    }
    playTapSound();
    setUploadingDoc(true);
    setDocUploadError(null);
    setCommunityNotice(null);
    try {
      const res = await uploadAcademyDocumentRequest(bearerToken, {
        title: docTitle.trim() || docSelectedFile?.fileName || undefined,
        fileName: docSelectedFile?.fileName,
        mimeType: docSelectedFile?.mimeType,
        fileBase64: docSelectedFile?.fileBase64,
        textContent: docTextPaste.trim() || undefined,
        visibility: isAdmin ? 'public' : docVisibility,
        language,
      });
      setDocuments((prev) => [res.document, ...prev]);
      setDocTitle('');
      setDocTextPaste('');
      setDocSelectedFile(null);
      if (docFileInputRef.current) docFileInputRef.current.value = '';
      setCommunityNotice(
        isEn
          ? `Document "${res.document.title}" analyzed by AI and ready to generate courses!`
          : `Document « ${res.document.title} » analysé par l’IA et prêt pour générer des formations !`
      );
      playSuccessChime();
    } catch (err) {
      playErrorTone();
      setDocUploadError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Could not upload document.'
            : 'Erreur lors de l’analyse du document.'
      );
    } finally {
      setUploadingDoc(false);
    }
  };

  const handlePublishCourse = async (course: AcademyCourse) => {
    if (!bearerToken) {
      setCommunityNotice(
        isEn
          ? 'Sign in to publish and share this course with other EVOLYS learners.'
          : 'Connectez-vous pour partager ce parcours dans la bibliothèque EVOLYS.'
      );
      return;
    }
    playTapSound();
    setBusyPublishId(course.id);
    try {
      const res = await publishAcademyCourseRequest(bearerToken, {
        courseId: course.id,
        course,
      });
      if (res.state) {
        setState(res.state);
        pushStateToFirestore(res.state);
      } else {
        setState((prev) => ({
          ...prev,
          courses: prev.courses.map((c) =>
            c.id === course.id
              ? { ...c, isPublished: true, communityCourseId: res.communityCourse.id }
              : c
          ),
        }));
      }
      setCommunityCourses((prev) => [
        res.communityCourse,
        ...prev.filter((c) => c.id !== res.communityCourse.id),
      ]);
      setCommunityNotice(
        isEn
          ? `"${course.skillTopic}" is now shared in the EVOLYS Community Library!`
          : `« ${course.skillTopic} » est maintenant partagé avec les autres utilisateurs !`
      );
      playSuccessChime();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur publication.');
    } finally {
      setBusyPublishId(null);
    }
  };

  const handleEnrollCommunityCourse = async (entry: CommunityAcademyCourse) => {
    playTapSound();
    setBusyEnrollId(entry.id);
    setCommunityNotice(null);
    try {
      const res = await enrollCommunityCourseRequest(bearerToken, entry.id);
      if (res.state) {
        setState(res.state);
        pushStateToFirestore(res.state);
      } else {
        setState((prev) => {
          const nextState: AcademyState = {
            ...prev,
            courses: [
              res.course,
              ...prev.courses.filter((c) => c.communityCourseId !== entry.id),
            ].slice(0, 15),
          };
          if (isGuestMode) writeGuestAcademyState(nextState);
          pushStateToFirestore(nextState);
          return nextState;
        });
      }
      setCommunityCourses((prev) =>
        prev.map((c) =>
          c.id === entry.id ? { ...c, enrollCount: res.enrollCount ?? c.enrollCount + 1 } : c
        )
      );
      setActiveCourseId(res.course.id);
      setSection('learn');
      setShowCreator(false);
      playSuccessChime();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inscription au parcours.');
    } finally {
      setBusyEnrollId(null);
    }
  };

  const handleAttachRefreshedMedia = useCallback(
    (courseId: string, items: AcademyWebMediaItem[]) => {
      setState((prev) => {
        const next: AcademyState = {
          ...prev,
          courses: prev.courses.map((c) => {
            if (c.id !== courseId) return c;
            return {
              ...c,
              webResources: items,
              days: c.days.map((d, idx) => ({
                ...d,
                webMedia: items.length > 0 ? [items[idx % items.length]] : [],
              })),
            };
          }),
        };
        if (isGuestMode) writeGuestAcademyState(next);
        pushStateToFirestore(next);
        return next;
      });
    },
    [isGuestMode, pushStateToFirestore]
  );

  const handleDeleteCourse = async (courseId: string) => {
    playTapSound();
    setDeletingCourseId(courseId);
    try {
      if (isGuestMode) {
        setState((prev) => {
          const nextCourses = prev.courses.filter((c) => c.id !== courseId);
          const nextState = { ...prev, courses: nextCourses };
          writeGuestAcademyState(nextState);
          pushStateToFirestore(nextState);
          if (activeCourseId === courseId) {
            setActiveCourseId(nextCourses[0]?.id || null);
            if (nextCourses.length === 0) setShowCreator(true);
          }
          return nextState;
        });
      } else {
        const res = await deleteAcademyCourseRequest(bearerToken, courseId);
        if (res.state) {
          setState(res.state);
          pushStateToFirestore(res.state);
          if (activeCourseId === courseId) {
            setActiveCourseId(res.state.courses[0]?.id || null);
            if (res.state.courses.length === 0) setShowCreator(true);
          }
        }
      }
    } finally {
      setDeletingCourseId(null);
    }
  };

  const handleResetAllProgress = async () => {
    playTapSound();
    if (isGuestMode) {
      const emptyState: AcademyState = { xpTotal: 0, streakDays: 0, courses: [] };
      writeGuestAcademyState(emptyState);
      pushStateToFirestore(emptyState);
      setState(emptyState);
    } else {
      const res = await resetAcademyStateRequest(bearerToken);
      setState(res.state);
      pushStateToFirestore(res.state);
    }
    setActiveCourseId(null);
    setConfirmReset(false);
    setSection('learn');
    setShowCreator(true);
  };

  const openLessonArena = useCallback((dayNum: number) => {
    playTapSound();
    setPracticeQuestions(null);
    setArenaDayNum(dayNum);
    setArenaPhase('teaching');
    setTeachIndex(0);
    setRevealedSteps({});
    setQuizIndex(0);
    setSelectedOption(undefined);
    setSelectedOrderSteps([]);
    setQuizStatus('none');
    setHearts(MAX_HEARTS);
    setComboStreak(0);
    setFirstTryCorrectCount(0);
    setHadMistakeOnCurrentQ(false);
    setLastGainedXp(0);
    setCompletionError(null);
  }, []);

  const openPracticeArena = useCallback((questions: AcademyQuizQuestion[]) => {
    if (questions.length === 0) return;
    playTapSound();
    setArenaDayNum(null);
    setPracticeQuestions(questions);
    setArenaPhase('quiz');
    setTeachIndex(0);
    setQuizIndex(0);
    setSelectedOption(undefined);
    setSelectedOrderSteps([]);
    setQuizStatus('none');
    setHearts(MAX_HEARTS);
    setComboStreak(0);
    setFirstTryCorrectCount(0);
    setHadMistakeOnCurrentQ(false);
    setLastGainedXp(0);
    setCompletionError(null);
  }, []);

  const closeLessonArena = useCallback(() => {
    playTapSound();
    setArenaDayNum(null);
    setPracticeQuestions(null);
  }, []);

  const finishLessonAndSync = useCallback(async () => {
    setArenaPhase('completed');
    playFanfare();

    if (practiceQuestions) {
      // Quick practice session: award local/visual session summary without mutating course locks
      setLastGainedXp(15);
      if (isGuestMode) {
        setState((prev) => {
          const next = { ...prev, xpTotal: (prev.xpTotal || 0) + 15 };
          writeGuestAcademyState(next);
          return next;
        });
      }
      return;
    }

    if (!activeCourse || !activeDayModule) return;
    setCompleting(true);
    setCompletionError(null);
    try {
      if (isGuestMode) {
        const todayStr = new Date().toISOString().slice(0, 10);
        const yesterdayStr = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        let gainedXp = 0;
        setState((prev) => {
          const nextCourses = prev.courses.map((c) => {
            if (c.id !== activeCourse.id) return c;
            return {
              ...c,
              updatedAt: new Date().toISOString(),
              days: c.days.map((d) => {
                if (d.day !== activeDayModule.day) return d;
                if (!d.completed) {
                  gainedXp = d.xpReward || 25;
                  return { ...d, completed: true, completedAt: new Date().toISOString() };
                }
                return d;
              }),
            };
          });
          let nextStreak = prev.streakDays || 0;
          let nextDate = prev.lastCompletedDate;
          if (gainedXp > 0 && prev.lastCompletedDate !== todayStr) {
            nextStreak = prev.lastCompletedDate === yesterdayStr ? nextStreak + 1 : 1;
            nextDate = todayStr;
          }
          const nextState: AcademyState = {
            xpTotal: (prev.xpTotal || 0) + gainedXp,
            streakDays: nextStreak,
            lastCompletedDate: nextDate,
            courses: nextCourses,
          };
          writeGuestAcademyState(nextState);
          pushStateToFirestore(nextState);
          return nextState;
        });
        setLastGainedXp(gainedXp);
      } else {
        const res = await completeAcademyDayRequest(bearerToken, {
          courseId: activeCourse.id,
          day: activeDayModule.day,
        });
        if (res.state) {
          setState(res.state);
          pushStateToFirestore(res.state);
        }
        setLastGainedXp(res.gainedXp);
      }
    } catch (err) {
      setCompletionError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Could not save progress.'
            : 'Erreur lors de la sauvegarde de la progression.'
      );
    } finally {
      setCompleting(false);
    }
  }, [practiceQuestions, activeCourse, activeDayModule, bearerToken, isGuestMode, isEn, pushStateToFirestore]);

  const handleQuizPrimaryAction = useCallback(() => {
    if (!currentQuestion) return;

    if (quizStatus === 'wrong') {
      playTapSound();
      setQuizStatus('none');
      setSelectedOption(undefined);
      setSelectedOrderSteps([]);
      return;
    }

    if (quizStatus === 'correct') {
      playTapSound();
      if (quizIndex + 1 >= activeQuestions.length) {
        void finishLessonAndSync();
      } else {
        setQuizIndex((prev) => prev + 1);
        setSelectedOption(undefined);
        setSelectedOrderSteps([]);
        setQuizStatus('none');
        setHadMistakeOnCurrentQ(false);
      }
      return;
    }

    if (!hasQuizAnswerReady) return;

    const isCorrectAnswer = isOrderQuestion
      ? selectedOrderSteps.length === targetOrderItems.length &&
        selectedOrderSteps.every((step, idx) => step === targetOrderItems[idx])
      : selectedOption === currentQuestion.correctIndex;

    if (isCorrectAnswer) {
      playSuccessChime();
      setQuizStatus('correct');
      setComboStreak((s) => s + 1);
      if (!hadMistakeOnCurrentQ) {
        setFirstTryCorrectCount((c) => c + 1);
      }
    } else {
      playErrorTone();
      setQuizStatus('wrong');
      setHadMistakeOnCurrentQ(true);
      setComboStreak(0);
      setHearts((h) => Math.max(0, h - 1));
    }
  }, [
    currentQuestion,
    quizStatus,
    quizIndex,
    activeQuestions.length,
    finishLessonAndSync,
    hasQuizAnswerReady,
    isOrderQuestion,
    selectedOrderSteps,
    targetOrderItems,
    selectedOption,
    hadMistakeOnCurrentQ,
  ]);

  useEffect(() => {
    if (!isInArena) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      if (e.key === 'Escape') {
        closeLessonArena();
        return;
      }

      if (arenaPhase === 'teaching') {
        if (e.key === 'Enter') {
          e.preventDefault();
          playTapSound();
          if (teachIndex + 1 < teachingCards.length) {
            setTeachIndex((i) => i + 1);
          } else {
            setArenaPhase('quiz');
          }
        }
        return;
      }

      if (arenaPhase === 'quiz' && currentQuestion) {
        const num = Number(e.key);
        if (quizStatus === 'none' && Number.isInteger(num) && num >= 1) {
          if (isOrderQuestion && num <= shuffledOrderPool.length) {
            const candidate = shuffledOrderPool[num - 1];
            if (candidate && !selectedOrderSteps.includes(candidate)) {
              e.preventDefault();
              playTapSound();
              setSelectedOrderSteps((prev) => [...prev, candidate]);
            }
            return;
          }
          if (!isOrderQuestion && num <= currentQuestion.options.length) {
            e.preventDefault();
            playTapSound();
            setSelectedOption(num - 1);
            return;
          }
        }
        if (e.key === 'Enter') {
          if (quizStatus === 'none' && !hasQuizAnswerReady) return;
          e.preventDefault();
          handleQuizPrimaryAction();
        }
        return;
      }

      if (arenaPhase === 'completed' && e.key === 'Enter') {
        e.preventDefault();
        closeLessonArena();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isInArena,
    arenaPhase,
    teachIndex,
    teachingCards.length,
    currentQuestion,
    quizStatus,
    hasQuizAnswerReady,
    isOrderQuestion,
    shuffledOrderPool,
    selectedOrderSteps,
    handleQuizPrimaryAction,
    closeLessonArena,
  ]);

  const nextActiveDay = useMemo(() => {
    if (!activeCourse) return undefined;
    return activeCourse.days.find((d) => !d.completed) || activeCourse.days[0];
  }, [activeCourse]);

  const completedCount = useMemo(
    () => (activeCourse ? activeCourse.days.filter((d) => d.completed).length : 0),
    [activeCourse]
  );

  // Build quick practice pool from completed lessons (fallback to day 1 if none completed yet)
  const quickPracticePool = useMemo(() => {
    if (!activeCourse) return [];
    const doneDays = activeCourse.days.filter((d) => d.completed);
    const sourceDays = doneDays.length > 0 ? doneDays : activeCourse.days.slice(0, 2);
    return sourceDays.flatMap((d) => d.quiz || []).slice(0, 6);
  }, [activeCourse]);

  const levelBadgeLabel = (lvl: AcademyCourse['level']) => {
    if (isEn) return lvl === 'advanced' ? 'Advanced' : lvl === 'intermediate' ? 'Intermediate' : 'Beginner';
    return lvl === 'advanced' ? 'Avancé' : lvl === 'intermediate' ? 'Intermédiaire' : 'Débutant';
  };

  const quizTypeLabel = (type?: AcademyQuizQuestion['type']) => {
    if (isEn) {
      if (type === 'fill_blank') return 'Complete Formula / Snippet';
      if (type === 'order_steps') return 'Sequence Builder';
      if (type === 'scenario') return 'Workplace Scenario';
      if (type === 'error_spotting') return 'Spot the Mistake';
      if (type === 'best_step') return 'Choose the Best Step';
      if (type === 'true_false') return 'True or False';
      return 'Competency Check';
    }
    if (type === 'fill_blank') return 'Compléter la formule / règle';
    if (type === 'order_steps') return 'Remettre dans l’ordre';
    if (type === 'scenario') return 'Mise en situation';
    if (type === 'error_spotting') return 'Repérer l’erreur';
    if (type === 'best_step') return 'Meilleur réflexe';
    if (type === 'true_false') return 'Vrai ou Faux';
    return 'Validation pratique';
  };

  const accuracyPct =
    activeQuestions.length > 0
      ? Math.max(0, Math.round((firstTryCorrectCount / activeQuestions.length) * 100))
      : 100;

  // ============================================================================
  // RENDER: DEDICATED FOCUSED LESSON & QUIZ ARENA
  // ============================================================================
  if (isInArena) {
    const arenaTitle = practiceQuestions
      ? isEn
        ? `Quick Revision · ${activeCourse?.skillTopic || ''}`
        : `Révision rapide · ${activeCourse?.skillTopic || ''}`
      : activeDayModule?.title || '';

    return (
      <div className="fixed inset-0 z-50 h-dvh max-h-dvh overflow-hidden bg-[var(--bg-surface)] text-[var(--text-primary)] flex flex-col">
        <header className="w-full max-w-[1140px] mx-auto px-4 sm:px-8 pt-4 sm:pt-7 pb-3 flex items-center justify-between gap-4 sm:gap-6 shrink-0">
          <button
            type="button"
            onClick={closeLessonArena}
            aria-label={isEn ? 'Exit lesson' : 'Quitter la leçon'}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-6 h-6" />
          </button>

          <div
            className="flex-1 h-4 rounded-full bg-[var(--bg-elevated)] overflow-hidden relative"
            role="progressbar"
            aria-valuenow={arenaProgressPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-150 relative"
              style={{ width: `${arenaProgressPct}%` }}
            >
              <div className="absolute inset-x-2 top-1 h-1 rounded-full bg-white/30" />
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={soundMuted ? 'Activer le son' : 'Couper le son'}
              className="w-9 h-9 rounded-xl border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {soundMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[var(--accent-text)]" />}
            </button>

            <div
              className="flex items-center gap-1.5 font-bold text-rose-500 font-mono-tabular"
              title={isEn ? 'Remaining hearts this session' : 'Cœurs restants sur cette session'}
            >
              <Heart className="w-6 h-6 fill-rose-500 text-rose-500" />
              <span className="text-base">{hearts}</span>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-6 flex flex-col">
          <div className="w-full max-w-2xl mx-auto my-auto space-y-5">
            {arenaPhase === 'teaching' && activeDayModule && currentTeachCard && (
              <div className="space-y-5 animate-evolys-enter">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[var(--accent-text)]">
                    {isEn ? `Lesson ${activeDayModule.day}` : `Leçon ${activeDayModule.day}`} ·{' '}
                    {teachIndex + 1}/{teachingCards.length} · {activeDayModule.durationLabel}
                  </p>
                  <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] leading-snug">
                    {activeDayModule.title}
                  </h1>
                </div>

                {teachIndex === 0 && activeCourse && (
                  <div className="h-28 sm:h-36 w-full rounded-2xl overflow-hidden border-2 border-[var(--border-hairline)] bg-[var(--bg-grouped)]">
                    <img
                      src={getDomainIllustration(activeCourse.skillTopic)}
                      alt={activeCourse.skillTopic}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div className="flex items-start gap-3 sm:gap-4">
                  <EvolysEmblem mood="guide" size={50} />
                  <div className="relative flex-1 px-4 py-3.5 rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--bg-grouped)] text-sm text-[var(--text-primary)] leading-relaxed">
                    <p className="font-bold mb-1 text-[var(--text-primary)]">{currentTeachCard.title}</p>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] whitespace-pre-line">
                      {currentTeachCard.body}
                    </p>
                  </div>
                </div>

                <LessonIllustrationDeck
                  visualType={currentTeachCard.visualType}
                  topic={activeCourse?.skillTopic || ''}
                  dayModule={activeDayModule}
                  courseResources={activeCourse?.webResources}
                  courseId={activeCourse?.id}
                  bearerToken={bearerToken}
                  language={language}
                  onMediaRefreshed={(items) => {
                    if (activeCourse?.id) {
                      handleAttachRefreshedMedia(activeCourse.id, items);
                    }
                  }}
                />

                {currentTeachCard.revealAnswer && (
                  <div className="p-4 rounded-2xl border-2 border-b-4 border-[var(--border-strong)] bg-[var(--bg-surface)] space-y-3">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-[var(--text-secondary)]">
                        {isEn ? 'Coach Reflection Cue' : 'Réflexe à vérifier'}
                      </p>
                      <p className="text-sm font-bold text-[var(--text-primary)]">
                        {currentTeachCard.promptQuestion}
                      </p>
                    </div>

                    {!revealedSteps[currentTeachCard.id] ? (
                      <button
                        type="button"
                        onClick={() => {
                          playRevealSound();
                          setRevealedSteps((p) => ({ ...p, [currentTeachCard.id]: true }));
                        }}
                        className="min-h-[40px] px-4 py-2 rounded-xl border-2 border-b-4 border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-bold active:border-b-2 cursor-pointer transition-all duration-150"
                      >
                        {isEn ? 'Reveal Coach Solution' : 'Révéler la réponse du coach'}
                      </button>
                    ) : (
                      <div className="p-3.5 rounded-xl border-2 border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] text-xs sm:text-sm font-semibold leading-relaxed">
                        {currentTeachCard.revealAnswer}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {arenaPhase === 'quiz' && currentQuestion && (
              <div className="space-y-6 animate-evolys-enter">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                    <span className="flex items-center gap-2">
                      <span>
                        {quizTypeLabel(currentQuestion.type)} · {isEn ? 'Challenge' : 'Défi'} {quizIndex + 1}/
                        {activeQuestions.length}
                      </span>
                      {comboStreak >= 2 && (
                        <span className="font-mono-tabular font-extrabold text-[var(--accent-text)]">
                          · {isEn ? `Streak x${comboStreak}` : `Série x${comboStreak}`}
                        </span>
                      )}
                    </span>
                    <span className="font-mono-tabular">
                      +{practiceQuestions ? 15 : activeDayModule?.xpReward || 25} XP
                    </span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] leading-snug">
                    {currentQuestion.question}
                  </h2>
                </div>

                <div className="flex items-center gap-3">
                  <EvolysEmblem
                    mood={quizStatus === 'correct' ? 'happy' : quizStatus === 'wrong' ? 'retry' : 'guide'}
                    size={46}
                  />
                  <div className="px-4 py-2.5 rounded-2xl border-2 border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-xs sm:text-sm text-[var(--text-secondary)]">
                    {quizStatus === 'none'
                      ? isOrderQuestion
                        ? isEn
                          ? 'Tap the steps in exact chronological order, then press Check.'
                          : 'Clique sur les étapes dans le bon ordre chronologique, puis clique sur Vérifier.'
                        : isFillBlankQuestion
                          ? isEn
                            ? 'Pick the exact token below to complete the formula/snippet.'
                            : 'Sélectionne la brique exacte ci-dessous pour compléter le trou [ ___ ].'
                          : isEn
                            ? 'Select the best answer card (or press keys 1–4), then click Check.'
                            : 'Choisis la meilleure carte réponse (ou touche 1–4), puis clique sur Vérifier.'
                      : quizStatus === 'wrong'
                        ? isEn
                          ? 'Not quite! Read the hint below and try again.'
                          : 'Pas tout à fait ! Lis l’indice ci-dessous et réessaie.'
                        : isEn
                          ? 'Spot on! Ready for the next challenge.'
                          : 'Bien joué ! Passe à l’étape suivante.'}
                  </div>
                </div>

                {/* INTERACTIVE MODE 1: FILL IN THE BLANK */}
                {isFillBlankQuestion && currentQuestion.snippet && (
                  <div className="rounded-2xl border-2 border-[var(--accent)]/45 bg-[var(--bg-grouped)] p-4 sm:p-5 space-y-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--accent-text)] block">
                      {isEn ? 'Live Completion Workbench' : 'Zone à compléter'}
                    </span>
                    <pre className="font-mono-tabular text-xs sm:text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                      {currentQuestion.snippet.split('___').map((part, idx, arr) => (
                        <React.Fragment key={idx}>
                          <span>{part}</span>
                          {idx < arr.length - 1 && (
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 mx-1 rounded-lg border-2 font-extrabold transition-colors ${
                                selectedOption === undefined
                                  ? 'border-dashed border-[var(--accent)] bg-[var(--bg-surface)] text-[var(--accent-text)]'
                                  : quizStatus === 'correct'
                                    ? 'border-[var(--status-ok)] bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                                    : quizStatus === 'wrong'
                                      ? 'border-[var(--status-err)] bg-[var(--status-err-bg)] text-[var(--status-err)]'
                                      : 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              }`}
                            >
                              {selectedOption !== undefined
                                ? currentQuestion.options[selectedOption]
                                : '___'}
                            </span>
                          )}
                        </React.Fragment>
                      ))}
                    </pre>
                  </div>
                )}

                {/* INTERACTIVE MODE 2: SEQUENCE / ORDER BUILDER */}
                {isOrderQuestion ? (
                  <div className="space-y-4">
                    <div className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--bg-grouped)] p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--accent-text)]">
                          {isEn ? 'Your Sequence Order' : 'Ta séquence ordonnée'} ({selectedOrderSteps.length}/{targetOrderItems.length})
                        </span>
                        {quizStatus === 'none' && selectedOrderSteps.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              playTapSound();
                              setSelectedOrderSteps([]);
                            }}
                            className="text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            {isEn ? 'Clear' : 'Tout effacer'}
                          </button>
                        )}
                      </div>

                      {selectedOrderSteps.length === 0 ? (
                        <p className="py-3 text-xs text-[var(--text-tertiary)] italic">
                          {isEn
                            ? 'Tap the cards below in order from Step 1 to the last step...'
                            : 'Touchez les étapes ci-dessous dans l’ordre de la 1re à la dernière...'}
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {selectedOrderSteps.map((stepText, sIdx) => {
                            const isExactSlot = quizStatus === 'correct';
                            const isWrongSlot = quizStatus === 'wrong' && targetOrderItems[sIdx] !== stepText;
                            return (
                              <button
                                key={`${stepText}-${sIdx}`}
                                type="button"
                                disabled={quizStatus !== 'none'}
                                onClick={() => {
                                  if (quizStatus !== 'none') return;
                                  playTapSound();
                                  setSelectedOrderSteps((prev) => prev.filter((_, i) => i !== sIdx));
                                }}
                                className={`w-full p-3 rounded-xl border-2 text-left flex items-center gap-3 text-xs sm:text-sm font-semibold transition-all ${
                                  isExactSlot
                                    ? 'border-[var(--status-ok)] bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                                    : isWrongSlot
                                      ? 'border-[var(--status-err)] bg-[var(--status-err-bg)] text-[var(--status-err)]'
                                      : 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] cursor-pointer hover:opacity-85'
                                }`}
                              >
                                <span className="w-6 h-6 rounded-md bg-[var(--accent)] text-white text-xs font-extrabold flex items-center justify-center shrink-0 font-mono-tabular">
                                  {sIdx + 1}
                                </span>
                                <span className="flex-1 leading-snug">{stepText}</span>
                                {quizStatus === 'none' && (
                                  <X className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5">
                      {shuffledOrderPool.map((stepText, idx) => {
                        const alreadyPlaced = selectedOrderSteps.includes(stepText);
                        return (
                          <button
                            key={`${stepText}-${idx}`}
                            type="button"
                            disabled={alreadyPlaced || quizStatus !== 'none'}
                            onClick={() => {
                              if (alreadyPlaced || quizStatus !== 'none') return;
                              playTapSound();
                              setSelectedOrderSteps((prev) => [...prev, stepText]);
                            }}
                            className={`w-full min-h-[50px] p-3.5 rounded-2xl border-2 border-b-4 text-left flex items-center justify-between gap-3 transition-all duration-150 ${
                              alreadyPlaced
                                ? 'border-dashed border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-tertiary)] opacity-45 cursor-default'
                                : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-grouped)] cursor-pointer active:border-b-2'
                            }`}
                          >
                            <span className="text-xs sm:text-sm font-semibold leading-snug flex-1">
                              {stepText}
                            </span>
                            <span className="w-7 h-7 rounded-lg border border-[var(--border-strong)] flex items-center justify-center text-xs font-bold font-mono-tabular text-[var(--text-secondary)] shrink-0">
                              {alreadyPlaced ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  /* INTERACTIVE MODE 3: OPTION CARDS (MCQ / FILL_BLANK / SCENARIO / TRUE_FALSE) */
                  <div
                    className={
                      currentQuestion.options.length <= 2 ||
                      currentQuestion.options.some((o) => o.length > 52)
                        ? 'grid grid-cols-1 gap-3'
                        : 'grid grid-cols-1 sm:grid-cols-2 gap-3'
                    }
                  >
                    {currentQuestion.options.map((opt, idx) => {
                      const isSelected = selectedOption === idx;
                      const isCorrectVisual = isSelected && quizStatus === 'correct';
                      const isWrongVisual = isSelected && quizStatus === 'wrong';
                      const isDisabled = quizStatus !== 'none';

                      let cardClasses =
                        'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-grouped)]';
                      let badgeClasses =
                        'border-[var(--border-strong)] text-[var(--text-secondary)]';

                      if (isSelected && quizStatus === 'none') {
                        cardClasses =
                          'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]';
                        badgeClasses = 'border-[var(--accent)] text-[var(--accent-text)]';
                      } else if (isCorrectVisual) {
                        cardClasses =
                          'border-[var(--status-ok)] bg-[var(--status-ok-bg)] text-[var(--status-ok)]';
                        badgeClasses = 'border-[var(--status-ok)] text-[var(--status-ok)]';
                      } else if (isWrongVisual) {
                        cardClasses =
                          'border-[var(--status-err)] bg-[var(--status-err-bg)] text-[var(--status-err)]';
                        badgeClasses = 'border-[var(--status-err)] text-[var(--status-err)]';
                      }

                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={isDisabled}
                          onClick={() => {
                            if (isDisabled) return;
                            playTapSound();
                            setSelectedOption(idx);
                          }}
                          aria-pressed={isSelected}
                          className={`w-full min-h-[58px] p-4 rounded-2xl border-2 border-b-4 text-left flex items-center justify-between gap-3 transition-all duration-150 ${
                            isDisabled ? 'cursor-default' : 'cursor-pointer active:border-b-2 active:translate-y-[1px]'
                          } ${cardClasses}`}
                        >
                          <span className={`text-xs sm:text-sm font-semibold leading-snug flex-1 ${isFillBlankQuestion ? 'font-mono-tabular' : ''}`}>
                            {opt}
                          </span>
                          <span
                            className={`w-7 h-7 rounded-lg border-2 flex items-center justify-center text-xs font-bold shrink-0 font-mono-tabular ${badgeClasses}`}
                          >
                            {isCorrectVisual ? (
                              <Check className="w-4 h-4 stroke-[3]" />
                            ) : isWrongVisual ? (
                              <X className="w-4 h-4 stroke-[3]" />
                            ) : (
                              idx + 1
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {arenaPhase === 'completed' && (
              <div className="relative text-center space-y-6 py-4">
                <div className="pointer-events-none absolute left-1/2 top-14 -translate-x-1/2" aria-hidden="true">
                  {CONFETTI_SPECS.map((c, idx) => (
                    <span
                      key={idx}
                      className="block w-2.5 h-2.5 rounded-sm motion-reduce:hidden"
                      style={{
                        backgroundColor: c.bg,
                        transform: `translate(${c.x}, ${c.y})`,
                        opacity: 0.85,
                        transition: `transform 500ms cubic-bezier(0.16,1,0.3,1) ${c.delay}`,
                      }}
                    />
                  ))}
                </div>

                <div className="flex flex-col items-center gap-3">
                  <div className="w-20 h-20 rounded-3xl bg-[var(--status-warn-bg)] border-2 border-b-4 border-[var(--status-warn)] flex items-center justify-center">
                    <Trophy className="w-10 h-10 text-[var(--status-warn)]" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)]">
                    {practiceQuestions
                      ? isEn
                        ? 'Revision Complete!'
                        : 'Révision terminée !'
                      : isEn
                        ? 'Lesson Complete!'
                        : 'Leçon terminée !'}
                  </h1>
                  <p className="text-sm text-[var(--text-secondary)] max-w-md">
                    {isEn
                      ? `You completed "${arenaTitle}". Consistency builds real mastery.`
                      : `Tu as terminé « ${arenaTitle} ». Ta progression est enregistrée !`}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-md mx-auto">
                  <div className="rounded-2xl bg-[var(--status-warn)] p-0.5 border-2 border-[var(--status-warn)]">
                    <div className="py-1.5 text-center text-white font-bold text-xs uppercase tracking-wider">
                      {isEn ? 'Total XP' : 'Points XP'}
                    </div>
                    <div className="rounded-xl bg-[var(--bg-surface)] py-5 px-4 flex items-center justify-center gap-2 text-xl font-extrabold text-[var(--status-warn)] font-mono-tabular">
                      <Zap className="w-6 h-6 fill-current" />
                      {completing
                        ? '...'
                        : lastGainedXp > 0
                          ? `+${lastGainedXp} XP`
                          : isEn
                            ? 'Reviewed'
                            : 'Révisé'}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[var(--accent)] p-0.5 border-2 border-[var(--accent)]">
                    <div className="py-1.5 text-center text-white font-bold text-xs uppercase tracking-wider">
                      {isEn ? 'Accuracy & Hearts' : 'Précision & Cœurs'}
                    </div>
                    <div className="rounded-xl bg-[var(--bg-surface)] py-5 px-4 flex items-center justify-center gap-3 text-xl font-extrabold text-[var(--accent-text)] font-mono-tabular">
                      <span>{accuracyPct}%</span>
                      <span className="inline-flex items-center gap-1 text-rose-500 text-base">
                        <Heart className="w-5 h-5 fill-rose-500" />
                        {hearts}
                      </span>
                    </div>
                  </div>
                </div>

                {activeDayModule && !practiceQuestions && (
                  <div className="p-4 rounded-2xl border-2 border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-left max-w-lg mx-auto space-y-1.5">
                    <p className="text-xs font-bold text-[var(--accent-text)]">
                      {isEn ? 'Takeaway & Next Action' : 'À retenir & Action concrète'}
                    </p>
                    <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed">
                      {activeDayModule.recap || activeDayModule.practicalExercise}
                    </p>
                  </div>
                )}

                {activeCourse &&
                  !practiceQuestions &&
                  activeCourse.days.every((d) => d.completed) && (
                    <div className="p-5 rounded-2xl border-2 border-b-4 border-[var(--accent)] bg-[var(--accent-soft)]/50 max-w-lg mx-auto space-y-3 text-left">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
                          <Award className="w-5 h-5" />
                        </div>
                        <div className="space-y-0.5">
                          <p className="text-sm font-extrabold text-[var(--accent-text)]">
                            {isEn
                              ? 'Course Mastered — Official EVOLYS Certificate Ready!'
                              : 'Parcours validé à 100 % — Votre certificat EVOLYS est prêt !'}
                          </p>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {isEn
                              ? 'Download your personalized PDF certificate to attach to your CV or share on LinkedIn.'
                              : 'Téléchargez votre attestation nominative en PDF pour l’ajouter à votre CV ou LinkedIn.'}
                          </p>
                        </div>
                      </div>
                      {!learnerName?.trim() && (
                        <input
                          type="text"
                          value={certCustomName}
                          onChange={(e) => setCertCustomName(e.target.value)}
                          placeholder={
                            isEn
                              ? 'Your full name on the certificate'
                              : 'Votre nom complet sur le certificat'
                          }
                          className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--accent)] outline-none"
                        />
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleDownloadCertificate(activeCourse)}
                          className="flex-1 min-h-[44px] px-4 py-2 rounded-xl border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 active:border-b-2 active:translate-y-[1px] transition-all cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                          <span>
                            {isEn
                              ? 'Download EVOLYS Certificate (PDF)'
                              : 'Télécharger mon certificat EVOLYS (PDF)'}
                          </span>
                        </button>
                        {bearerToken && !activeCourse.isPublished && (
                          <button
                            type="button"
                            disabled={busyPublishId === activeCourse.id}
                            onClick={() => void handlePublishCourse(activeCourse)}
                            className="min-h-[44px] px-4 py-2 rounded-xl border-2 border-[var(--accent)] bg-[var(--bg-surface)] text-[var(--accent-text)] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[var(--accent-soft)] whitespace-nowrap"
                          >
                            {busyPublishId === activeCourse.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Share2 className="w-4 h-4" />
                            )}
                            <span>{isEn ? 'Share Course' : 'Partager à tous'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                {completionError && (
                  <p className="text-xs font-semibold text-rose-600">{completionError}</p>
                )}
              </div>
            )}
          </div>
        </main>

        <footer
          className={`w-full border-t-2 transition-colors shrink-0 safe-bottom-nav ${
            arenaPhase === 'quiz' && quizStatus === 'correct'
              ? 'bg-[var(--status-ok-bg)] border-[var(--status-ok)]'
              : arenaPhase === 'quiz' && quizStatus === 'wrong'
                ? 'bg-[var(--status-err-bg)] border-[var(--status-err)]'
                : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'
          }`}
        >
          <div className="max-w-[1140px] mx-auto px-4 sm:px-10 py-4 sm:py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex-1 min-w-0">
              {arenaPhase === 'teaching' && (
                <div className="flex items-center gap-3">
                  {teachIndex > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setTeachIndex((i) => Math.max(0, i - 1));
                      }}
                      className="min-h-[46px] px-5 py-2.5 rounded-xl border-2 border-b-4 border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs sm:text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--bg-grouped)] active:border-b-2 inline-flex items-center gap-2 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      {isEn ? 'Previous' : 'Précédent'}
                    </button>
                  ) : (
                    <p className="text-xs text-[var(--text-secondary)] hidden sm:block">
                      {isEn
                        ? 'Explore the visual card, then press Continue.'
                        : 'Explore l’exemple illustré puis passe à la suite.'}
                    </p>
                  )}
                </div>
              )}

              {arenaPhase === 'quiz' && quizStatus === 'none' && !practiceQuestions && (
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setArenaPhase('teaching');
                  }}
                  className="text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  {isEn ? 'Review lesson cards' : 'Revoir la leçon'}
                </button>
              )}

              {arenaPhase === 'quiz' && quizStatus === 'correct' && currentQuestion && (
                <div className="flex items-start gap-3 text-[var(--status-ok)]">
                  <CheckCircle2 className="w-7 h-7 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-extrabold text-base sm:text-lg">
                      {isEn ? 'Nicely done!' : 'Excellent !'}
                    </p>
                    <p className="text-xs sm:text-sm font-medium leading-snug">
                      {currentQuestion.explanation}
                    </p>
                  </div>
                </div>
              )}

              {arenaPhase === 'quiz' && quizStatus === 'wrong' && currentQuestion && (
                <div className="flex items-start gap-3 text-[var(--status-err)]">
                  <XCircle className="w-7 h-7 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-extrabold text-base sm:text-lg">
                      {isEn ? 'Try again!' : 'Essaie encore !'}
                    </p>
                    <p className="text-xs sm:text-sm font-medium leading-snug">
                      {currentQuestion.hint ||
                        (isEn
                          ? 'Think about which option creates clear, verifiable impact.'
                          : 'Cherche la réponse qui apporte une preuve concrète et mesurable.')}
                    </p>
                  </div>
                </div>
              )}

              {arenaPhase === 'completed' && (
                <button
                  type="button"
                  onClick={() =>
                    practiceQuestions
                      ? openPracticeArena(practiceQuestions)
                      : activeDayModule && openLessonArena(activeDayModule.day)
                  }
                  className="min-h-[46px] px-5 py-2.5 rounded-xl border-2 border-b-4 border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs sm:text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--bg-grouped)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  {isEn ? 'Practice again' : 'Refaire'}
                </button>
              )}
            </div>

            <div className="shrink-0">
              {arenaPhase === 'teaching' && (
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    if (teachIndex + 1 < teachingCards.length) {
                      setTeachIndex((i) => i + 1);
                    } else {
                      playSuccessChime();
                      setArenaPhase('quiz');
                    }
                  }}
                  className="w-full sm:w-auto min-w-[160px] min-h-[48px] px-6 py-3 rounded-xl border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-extrabold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 active:border-b-0 active:translate-y-[2px] cursor-pointer transition-all duration-150"
                >
                  {teachIndex + 1 < teachingCards.length
                    ? isEn
                      ? 'Continue'
                      : 'Continuer'
                    : isEn
                      ? 'Start Challenges'
                      : 'Lancer les défis'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              {arenaPhase === 'quiz' && (
                <button
                  type="button"
                  disabled={quizStatus === 'none' && !hasQuizAnswerReady}
                  onClick={handleQuizPrimaryAction}
                  className={`w-full sm:w-auto min-w-[160px] min-h-[48px] px-7 py-3 rounded-xl font-extrabold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-all duration-150 ${
                    quizStatus === 'wrong'
                      ? 'bg-[var(--status-err)] hover:opacity-90 border-b-4 border-rose-900 text-white active:border-b-0 active:translate-y-[2px] cursor-pointer'
                      : quizStatus === 'correct'
                        ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-b-4 border-[var(--accent-depth)] text-white active:border-b-0 active:translate-y-[2px] cursor-pointer'
                        : !hasQuizAnswerReady
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-b-4 border-slate-300 dark:border-slate-700 cursor-not-allowed'
                          : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-b-4 border-[var(--accent-depth)] text-white active:border-b-0 active:translate-y-[2px] cursor-pointer'
                  }`}
                >
                  {quizStatus === 'wrong'
                    ? isEn
                      ? 'Retry'
                      : 'Réessayer'
                    : quizStatus === 'correct'
                      ? isEn
                        ? 'Continue'
                        : 'Continuer'
                      : isEn
                        ? 'Check'
                        : 'Vérifier'}
                </button>
              )}

              {arenaPhase === 'completed' && (
                <button
                  type="button"
                  disabled={completing}
                  onClick={closeLessonArena}
                  className="w-full sm:w-auto min-w-[190px] min-h-[48px] px-7 py-3 rounded-xl border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-extrabold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 active:border-b-0 active:translate-y-[2px] cursor-pointer transition-all duration-150"
                >
                  {completing ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  {isEn ? 'Continue Path' : 'Continuer le parcours'}
                </button>
              )}
            </div>
          </div>
        </footer>
      </div>
    );
  }

  // ============================================================================
  // LOADING STATE
  // ============================================================================
  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-16 flex flex-col items-center justify-center gap-3 text-sm text-[var(--text-secondary)]">
        <Loader2 className="w-7 h-7 animate-spin text-[var(--accent)]" />
        <p>{isEn ? 'Loading your Skill Academy...' : 'Chargement de votre espace Formation...'}</p>
      </div>
    );
  }

  const navItems: Array<{
    id: AcademySection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'learn', label: isEn ? 'Learn Path' : 'Apprendre', icon: BookOpen },
    { id: 'courses', label: isEn ? 'My Skills' : 'Mes compétences', icon: GraduationCap },
    { id: 'community', label: isEn ? 'Docs & Community' : 'Docs & Communauté', icon: Users },
    { id: 'practice', label: isEn ? 'Quick Practice' : 'Révision rapide', icon: Dumbbell },
    { id: 'progress', label: isEn ? 'Progress' : 'Progrès', icon: BarChart3 },
  ];

  const showOnboardingScreen = section === 'learn' && (showCreator || !activeCourse);

  const renderSidebarContent = (onSelectDone?: () => void) => (
    <div className="flex flex-col h-full justify-between gap-6">
      <div className="space-y-4">
        <div className="flex items-center gap-2.5 px-2">
          <EvolysEmblem size={38} mood="guide" />
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-[var(--text-primary)] truncate">
              {isEn ? 'EVOLYS Academy' : 'Formation EVOLYS'}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] truncate">
              {isEn ? 'Practical Skills' : 'Parcours pratiques'}
            </p>
          </div>
        </div>

        <nav className="space-y-1.5" aria-label={isEn ? 'Academy navigation' : 'Navigation Formation'}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id && !(item.id === 'learn' && showCreator);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  playTapSound();
                  setSection(item.id);
                  if (item.id === 'learn' && activeCourse) {
                    setShowCreator(false);
                  }
                  onSelectDone?.();
                }}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border-2 text-xs sm:text-sm font-extrabold flex items-center gap-3 cursor-pointer transition-all duration-150 ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => {
            playTapSound();
            setSection('learn');
            setShowCreator(true);
            setError(null);
            onSelectDone?.();
          }}
          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border-2 border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 active:border-b-2 cursor-pointer transition-all duration-150"
        >
          <Plus className="w-4 h-4" />
          <span>{isEn ? 'New Competency' : 'Nouvelle compétence'}</span>
        </button>
      </div>

      {/* Bottom Preferences: Sound Toggle only */}
      <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
        <button
          type="button"
          onClick={handleToggleMute}
          className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-between cursor-pointer hover:border-[var(--border-strong)]"
        >
          <span>{isEn ? 'Sound Effects' : 'Effets sonores'}</span>
          {soundMuted ? (
            <VolumeX className="w-4 h-4 text-[var(--text-secondary)]" />
          ) : (
            <Volume2 className="w-4 h-4 text-[var(--accent-text)]" />
          )}
        </button>
      </div>
    </div>
  );

  // ============================================================================
  // MAIN FORMATION SHELL: DESKTOP LEFT SIDEBAR + MOBILE HEADER/DRAWER + VIEW
  // ============================================================================
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6">
      {/* Compact Mobile Header */}
      <div className="lg:hidden flex items-center justify-between gap-3 mb-4 pb-3 border-b border-[var(--border-hairline)]">
        <button
          type="button"
          onClick={() => {
            playTapSound();
            setMobileNavOpen(true);
          }}
          aria-label={isEn ? 'Open academy menu' : 'Ouvrir le menu formation'}
          className="min-h-[40px] px-3 py-1.5 rounded-xl border-2 border-[var(--border-strong)] bg-[var(--bg-surface)] inline-flex items-center gap-2 text-xs font-extrabold text-[var(--text-primary)] cursor-pointer"
        >
          <Menu className="w-4 h-4" />
          <span>{navItems.find((n) => n.id === section)?.label}</span>
        </button>

        <div className="flex items-center gap-2">
          <div className="px-2.5 py-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center gap-1.5 text-xs font-extrabold font-mono-tabular">
            <Flame className="w-4 h-4 text-amber-500 fill-amber-500" />
            <span>{state.streakDays}</span>
          </div>
          <div className="px-2.5 py-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center gap-1.5 text-xs font-extrabold font-mono-tabular">
            <Zap className="w-4 h-4 text-[var(--status-warn)] fill-[var(--status-warn)]" />
            <span>{state.xpTotal} XP</span>
          </div>
        </div>
      </div>

      {/* Mobile Slide-Out Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] h-full bg-[var(--bg-surface)] border-r border-[var(--border-hairline)] p-5 shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label={isEn ? 'Close menu' : 'Fermer le menu'}
              className="absolute right-3 top-3 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            {renderSidebarContent(() => setMobileNavOpen(false))}
          </aside>
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Desktop Left Sidebar */}
        <aside className="hidden lg:block w-60 shrink-0 sticky top-20 bg-[var(--bg-surface)] border-2 border-[var(--border-hairline)] rounded-2xl p-4">
          {renderSidebarContent()}
        </aside>

        {/* Main Content Container */}
        <div className="flex-1 min-w-0 w-full space-y-6">
          {/* Top Desktop XP & Streak Strip */}
          <div className="hidden lg:flex items-center justify-between gap-4 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl px-5 py-3">
            <p className="text-xs font-semibold text-[var(--text-secondary)]">
              {activeCourse
                ? `${activeCourse.skillTopic} · ${levelBadgeLabel(activeCourse.level)}`
                : isEn
                  ? 'EVOLYS Adaptive Competency Training · Start learning immediately'
                  : 'Formation interactive EVOLYS par compétences · Démarre sans contrainte'}
            </p>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 text-sm font-extrabold font-mono-tabular text-[var(--text-primary)]">
                <Flame className="w-4 h-4 text-amber-500 fill-amber-500" />
                <span>
                  {state.streakDays} {isEn ? 'd' : 'j'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-sm font-extrabold font-mono-tabular text-[var(--text-primary)]">
                <Zap className="w-4 h-4 text-[var(--status-warn)] fill-[var(--status-warn)]" />
                <span>{state.xpTotal} XP</span>
              </div>
            </div>
          </div>

          {/* ------------------------------------------------------------------ */}
          {/* VIEW A: ONBOARDING / NEW SKILL DEFINITION SCREEN                   */}
          {/* ------------------------------------------------------------------ */}
          {showOnboardingScreen && (
            <div className="max-w-3xl space-y-6 animate-evolys-enter">
              <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-5 sm:p-8 space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <EvolysEmblem mood="guide" size={58} />
                    <div className="space-y-1">
                      <h2 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] leading-tight">
                        {isEn
                          ? 'What skill do you want to master?'
                          : 'Quelle compétence veux-tu maîtriser ?'}
                      </h2>
                      <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                        {isEn
                          ? 'State any practical skill and your level. EVOLYS builds a progressive path with visual examples and real-case challenges.'
                          : 'Saisis n’importe quelle compétence pratique et ton niveau. EVOLYS génère ton parcours avec schémas visuels, exemples concrets et défis quiz.'}
                      </p>
                    </div>
                  </div>
                  {activeCourse && (
                    <button
                      type="button"
                      onClick={() => setShowCreator(false)}
                      className="text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 cursor-pointer"
                    >
                      {isEn ? 'Cancel' : 'Annuler'}
                    </button>
                  )}
                </div>

                {generating ? (
                  <div className="p-6 rounded-2xl border-2 border-[var(--accent)]/40 bg-[var(--accent-soft)] space-y-4">
                    <div className="flex items-center gap-3">
                      <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-text)] shrink-0" />
                      <div>
                        <p className="text-sm font-extrabold text-[var(--text-primary)]">
                          {isEn
                            ? 'Building your personalized learning path...'
                            : 'Création de ton parcours personnalisé en cours...'}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {isEn
                            ? 'Tailoring units, visual drills, and competency checks.'
                            : 'Adaptation aux objectifs, exemples visuels et défis interactifs.'}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2.5 pt-1">
                      {[
                        isEn
                          ? '1. Analyzing competency & profile context'
                          : '1. Analyse de la compétence & de ton profil',
                        isEn
                          ? '2. Organizing progressive units & visual lessons'
                          : '2. Organisation des unités & exemples illustrés',
                        isEn
                          ? '3. Preparing practical drills & quiz challenges'
                          : '3. Préparation des exercices & défis quiz',
                      ].map((label, idx) => {
                        const active = genStage === idx;
                        const done = genStage > idx;
                        return (
                          <div key={label} className="flex items-center gap-2.5 text-xs font-semibold">
                            <span
                              className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                                done
                                  ? 'bg-[var(--accent)] text-white'
                                  : active
                                    ? 'bg-[var(--accent-hover)] text-white'
                                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {done ? <Check className="w-3 h-3" /> : idx + 1}
                            </span>
                            <span
                              className={
                                done || active ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
                              }
                            >
                              {label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleGenerateCourse(e)} className="space-y-5">
                    {selectedSourceDoc && (
                      <div className="p-3.5 rounded-2xl border-2 border-[var(--accent)] bg-[var(--accent-soft)] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--accent-text)]">
                            {isEn ? 'Source Document Active' : 'Basé sur le document importé'}
                          </p>
                          <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {selectedSourceDoc.title} · {selectedSourceDoc.authorName}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedSourceDoc(null)}
                          className="text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 cursor-pointer"
                        >
                          {isEn ? 'Remove' : 'Retirer'}
                        </button>
                      </div>
                    )}

                    <div className="space-y-2">
                      <label htmlFor="acad-skill-input" className="text-xs font-bold text-[var(--text-secondary)]">
                        {isEn ? 'Competency to learn' : 'Compétence souhaitée'}
                      </label>
                      <input
                        id="acad-skill-input"
                        type="text"
                        value={skillTopic}
                        onChange={(e) => setSkillTopic(e.target.value)}
                        placeholder={
                          isEn
                            ? 'e.g. Excel Pivot Tables, Graphic Design, Public Speaking...'
                            : 'Ex : Excel avancé, Design graphique, Prise de parole, React...'
                        }
                        className="w-full min-h-[48px] px-4 py-2.5 text-sm font-medium bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] rounded-2xl"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <span className="text-xs font-bold text-[var(--text-secondary)] block">
                          {isEn ? 'Current Level' : 'Ton niveau actuel'}
                        </span>
                        <div className="grid grid-cols-3 gap-2">
                          {(
                            [
                              { id: 'beginner', fr: 'Débutant', en: 'Beginner' },
                              { id: 'intermediate', fr: 'Intermédiaire', en: 'Intermediate' },
                              { id: 'advanced', fr: 'Avancé', en: 'Advanced' },
                            ] as const
                          ).map((opt) => {
                            const selected = level === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  playTapSound();
                                  setLevel(opt.id);
                                }}
                                className={`min-h-[42px] px-2 py-2 rounded-xl border-2 border-b-4 text-xs font-bold cursor-pointer transition-all duration-150 ${
                                  selected
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                                }`}
                              >
                                {isEn ? opt.en : opt.fr}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label htmlFor="acad-goal-input" className="text-xs font-bold text-[var(--text-secondary)] block">
                          {isEn ? 'Learning goal (optional)' : 'Objectif précis (optionnel)'}
                        </label>
                        <input
                          id="acad-goal-input"
                          type="text"
                          value={learningGoal}
                          onChange={(e) => setLearningGoal(e.target.value)}
                          placeholder={
                            isEn
                              ? 'e.g. Pass technical interview next week'
                              : 'Ex : Réussir un entretien ou automatiser mes tableaux'
                          }
                          className="w-full min-h-[44px] px-3.5 py-2 text-xs sm:text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-hairline)] focus:border-[var(--accent)] rounded-xl"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      {bearerToken ? (
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={shareNewCourse}
                            onChange={(e) => setShareNewCourse(e.target.checked)}
                            className="w-4 h-4 rounded accent-[var(--accent)]"
                          />
                          <span>
                            {isEn
                              ? 'Share generated course with EVOLYS community'
                              : 'Partager aussi ce parcours pour aider d’autres utilisateurs'}
                          </span>
                        </label>
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          playTapSound();
                          setSection('community');
                          setShowCreator(false);
                        }}
                        className="text-xs font-bold text-[var(--accent-text)] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {isEn
                            ? 'Or create from PDF / Doc / CV / Community'
                            : 'Ou créer depuis un PDF, Doc, CV ou la Communauté'}
                        </span>
                      </button>
                    </div>

                    {error && (
                      <div
                        role="alert"
                        className="p-3.5 rounded-2xl border-2 border-[var(--status-err)] bg-[var(--status-err-bg)] text-[var(--status-err)] text-xs sm:text-sm font-semibold flex items-center gap-2"
                      >
                        <XCircle className="w-4 h-4 shrink-0" />
                        <span>{error}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="w-full min-h-[50px] px-6 py-3 rounded-2xl border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-extrabold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 active:border-b-0 active:translate-y-[2px] cursor-pointer transition-all duration-150"
                    >
                      <Play className="w-4 h-4 fill-white" />
                      {isEn ? 'Generate My Course' : 'Créer mon parcours'}
                    </button>
                  </form>
                )}
              </div>

              <div className="space-y-3">
                <p className="text-xs font-bold text-[var(--text-secondary)]">
                  {isEn
                    ? 'Or choose a popular competency or CV-based recommendation:'
                    : 'Ou clique sur une compétence populaire ou une suggestion de ton CV :'}
                </p>

                {(cvSuggestedSkills.length > 0 || (cvRecommendations?.forYou?.length ?? 0) > 0) && (
                  <div className="flex flex-wrap gap-2 pb-1">
                    {(cvRecommendations?.forYou || []).slice(0, 3).map((rec) => (
                      <button
                        key={rec.id}
                        type="button"
                        disabled={generating}
                        onClick={() =>
                          void handleGenerateCourse(undefined, rec.topic, {
                            levelOverride: rec.level,
                            goalOverride: rec.goal,
                            generationMode: 'learn_from_cv',
                          })
                        }
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl border-2 border-b-4 border-[var(--accent)]/50 bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent-text)] hover:border-[var(--accent)] cursor-pointer transition-all duration-150"
                      >
                        {isEn ? 'AI for your CV:' : 'IA depuis ton CV :'} {rec.topic}
                      </button>
                    ))}
                    {(!cvRecommendations?.forYou || cvRecommendations.forYou.length === 0) &&
                      cvSuggestedSkills.map((sk) => (
                        <button
                          key={sk}
                          type="button"
                          disabled={generating}
                          onClick={() =>
                            void handleGenerateCourse(undefined, sk, {
                              generationMode: 'learn_from_cv',
                            })
                          }
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl border-2 border-b-4 border-[var(--accent)]/50 bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent-text)] hover:border-[var(--accent)] cursor-pointer transition-all duration-150"
                        >
                          {isEn ? 'Recommended from CV:' : 'Conseillé pour ton CV :'} {sk}
                        </button>
                      ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {PRESET_COMPETENCIES.map((preset) => {
                    const title = isEn ? preset.labelEn : preset.labelFr;
                    const cat = isEn ? preset.catEn : preset.catFr;
                    const isSelected = skillTopic.trim().toLowerCase() === title.toLowerCase();
                    const coverImg = getDomainIllustration(title);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={generating}
                        onClick={() => {
                          playTapSound();
                          setSkillTopic(title);
                        }}
                        className={`overflow-hidden rounded-2xl border-2 border-b-4 text-left flex flex-col transition-all duration-150 cursor-pointer active:border-b-2 ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-grouped)]'
                        }`}
                      >
                        <div className="relative h-28 w-full overflow-hidden bg-[var(--bg-grouped)]">
                          <img
                            src={coverImg}
                            alt={title}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                          {isSelected && (
                            <span className="absolute top-2.5 right-2.5 w-6 h-6 rounded-md bg-[var(--accent)] text-white flex items-center justify-center shadow">
                              <Check className="w-4 h-4 stroke-[3]" />
                            </span>
                          )}
                        </div>
                        <div className="p-3.5 space-y-0.5">
                          <p className="text-[11px] font-bold text-[var(--accent-text)] truncate">{cat}</p>
                          <p className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)] leading-snug">
                            {title}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ------------------------------------------------------------------ */}
          {/* VIEW B: LEARNING PATH (UNITS + WINDING NODES + SIDE RAIL)          */}
          {/* ------------------------------------------------------------------ */}
          {section === 'learn' && !showOnboardingScreen && activeCourse && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
              <div className="xl:col-span-8 space-y-10">
                {units.map((unit) => {
                  const firstOpenInUnit = unit.days.find((d) => !d.completed) || unit.days[0];
                  return (
                    <section key={unit.unitOrder} className="space-y-6">
                      <div className="w-full rounded-2xl bg-[var(--accent)] border-b-4 border-[var(--accent-depth)] p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <h2 className="text-lg sm:text-xl font-extrabold leading-snug">
                            {unit.unitTitle}
                          </h2>
                          <p className="text-xs sm:text-sm text-white/90 leading-relaxed max-w-xl">
                            {unit.unitDescription}
                          </p>
                        </div>
                        {firstOpenInUnit && (
                          <button
                            type="button"
                            onClick={() => openLessonArena(firstOpenInUnit.day)}
                            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border-2 border-white/40 border-b-4 text-white text-xs font-extrabold uppercase tracking-wide inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer active:border-b-2 transition-all duration-150"
                          >
                            <BookOpen className="w-4 h-4" />
                            <span>
                              {firstOpenInUnit.completed
                                ? isEn
                                  ? 'Review'
                                  : 'Réviser'
                                : isEn
                                  ? 'Continue'
                                  : 'Continuer'}
                            </span>
                          </button>
                        )}
                      </div>

                      <div className="flex flex-col items-center py-4 space-y-5 relative">
                        {unit.days.map((dayItem, idx) => {
                          const globalIndex = activeCourse.days.findIndex((d) => d.day === dayItem.day);
                          const prevDone =
                            globalIndex <= 0 || Boolean(activeCourse.days[globalIndex - 1]?.completed);
                          const isUnlocked = prevDone || dayItem.completed;
                          const isCurrent =
                            nextActiveDay?.day === dayItem.day && !dayItem.completed && isUnlocked;
                          const isLastNode = globalIndex === activeCourse.days.length - 1;
                          const offsetPx = getPathOffsetPx(idx);

                          const IconComp = dayItem.completed
                            ? Check
                            : isLastNode
                              ? Crown
                              : !isUnlocked
                                ? Lock
                                : Star;

                          const ringRadius = 46;
                          const ringCircumference = 2 * Math.PI * ringRadius;
                          const ringProgress = dayItem.completed ? 100 : isCurrent ? 30 : 0;
                          const dashOffset = ringCircumference * (1 - ringProgress / 100);

                          return (
                            <div
                              key={dayItem.day}
                              className="relative flex flex-col items-center"
                              style={{ transform: `translateX(${offsetPx}px)` }}
                            >
                              {isCurrent && (
                                <div className="mb-2 px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border-2 border-[var(--accent)] text-[var(--accent-text)] font-extrabold text-xs uppercase tracking-wider shadow-sm relative z-10">
                                  {isEn ? 'Start' : 'Démarrer'}
                                  <div className="w-2.5 h-2.5 bg-[var(--bg-surface)] border-r-2 border-b-2 border-[var(--accent)] rotate-45 absolute -bottom-[7px] left-1/2 -translate-x-1/2" />
                                </div>
                              )}

                              <div className="relative w-[102px] h-[102px] flex items-center justify-center">
                                {isCurrent && (
                                  <svg
                                    width="102"
                                    height="102"
                                    viewBox="0 0 102 102"
                                    className="absolute inset-0 -rotate-90 pointer-events-none"
                                    aria-hidden="true"
                                  >
                                    <circle
                                      cx="51"
                                      cy="51"
                                      r={ringRadius}
                                      fill="none"
                                      stroke="var(--bg-elevated)"
                                      strokeWidth="7"
                                    />
                                    <circle
                                      cx="51"
                                      cy="51"
                                      r={ringRadius}
                                      fill="none"
                                      stroke="var(--accent)"
                                      strokeWidth="7"
                                      strokeLinecap="round"
                                      strokeDasharray={ringCircumference}
                                      strokeDashoffset={dashOffset}
                                    />
                                  </svg>
                                )}

                                <button
                                  type="button"
                                  disabled={!isUnlocked}
                                  onClick={() => openLessonArena(dayItem.day)}
                                  aria-label={`${isEn ? 'Lesson' : 'Leçon'} ${dayItem.day}: ${dayItem.title}`}
                                  className={`w-[70px] h-[70px] rounded-full flex items-center justify-center transition-all duration-150 relative ${
                                    !isUnlocked
                                      ? 'bg-[var(--bg-elevated)] border-b-[6px] border-[var(--border-strong)] text-[var(--text-tertiary)] opacity-75 cursor-not-allowed'
                                      : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-b-[6px] border-[var(--accent-depth)] text-white cursor-pointer active:border-b-0 active:translate-y-1 shadow-md'
                                  }`}
                                >
                                  <IconComp
                                    className={`w-7 h-7 ${
                                      dayItem.completed || isCurrent ? 'stroke-[2.75]' : 'stroke-2'
                                    }`}
                                  />
                                </button>
                              </div>

                              <button
                                type="button"
                                disabled={!isUnlocked}
                                onClick={() => openLessonArena(dayItem.day)}
                                className={`mt-1 max-w-[200px] text-center ${
                                  isUnlocked ? 'cursor-pointer hover:underline' : 'cursor-not-allowed opacity-60'
                                }`}
                              >
                                <p className="text-xs font-bold text-[var(--text-primary)] leading-tight">
                                  {dayItem.day}. {dayItem.title}
                                </p>
                                <p className="text-[11px] text-[var(--text-secondary)]">
                                  {dayItem.durationLabel} · +{dayItem.xpReward} XP
                                </p>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}

                <p className="text-[11px] text-[var(--text-tertiary)] text-center pt-2">
                  {isEn
                    ? 'Practice curriculum generated by EVOLYS as an adaptive training guide — does not replace formal accreditation.'
                    : 'Parcours d’entraînement EVOLYS pour la pratique quotidienne (guide pédagogique sans valeur de diplôme officiel).'}
                </p>
              </div>

              <aside className="xl:col-span-4 xl:sticky xl:top-20 space-y-4">
                <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-2xl overflow-hidden">
                  <div className="h-32 w-full overflow-hidden bg-[var(--bg-grouped)] border-b border-[var(--border-hairline)]">
                    <img
                      src={getDomainIllustration(activeCourse.skillTopic)}
                      alt={activeCourse.skillTopic}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-5 space-y-4">
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-[var(--text-secondary)]">
                      {levelBadgeLabel(activeCourse.level)}
                      {activeCourse.estimatedDuration ? ` · ${activeCourse.estimatedDuration}` : ''}
                    </p>
                    <h2 className="text-lg font-extrabold text-[var(--text-primary)] leading-snug">
                      {activeCourse.skillTopic}
                    </h2>
                    {activeCourse.goal && (
                      <p className="text-xs text-[var(--accent-text)] font-semibold flex items-center gap-1.5">
                        <Target className="w-3.5 h-3.5 shrink-0" />
                        <span>{activeCourse.goal}</span>
                      </p>
                    )}
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {activeCourse.estimatedOutcome}
                    </p>
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-[var(--text-secondary)]">
                        {isEn ? 'Course Progress' : 'Avancement'}
                      </span>
                      <span className="font-mono-tabular text-[var(--accent-text)]">
                        {completedCount}/{activeCourse.days.length} {isEn ? 'lessons' : 'leçons'}
                      </span>
                    </div>
                    <div className="h-3 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-all duration-150"
                        style={{
                          width: `${Math.round((completedCount / Math.max(1, activeCourse.days.length)) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  {nextActiveDay && (
                    <button
                      type="button"
                      onClick={() => openLessonArena(nextActiveDay.day)}
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-extrabold text-xs uppercase tracking-wide inline-flex items-center justify-center gap-2 active:border-b-0 active:translate-y-[2px] cursor-pointer transition-all duration-150"
                    >
                      <Play className="w-4 h-4 fill-white" />
                      {nextActiveDay.completed
                        ? isEn
                          ? 'Review Course'
                          : 'Réviser le parcours'
                        : isEn
                          ? `Continue: Lesson ${nextActiveDay.day}`
                          : `Continuer : Leçon ${nextActiveDay.day}`}
                    </button>
                  )}

                  {completedCount >= activeCourse.days.length && (
                    <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                      {!learnerName?.trim() && (
                        <input
                          type="text"
                          value={certCustomName}
                          onChange={(e) => setCertCustomName(e.target.value)}
                          placeholder={
                            isEn ? 'Full name on certificate' : 'Nom complet sur le certificat'
                          }
                          className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--accent)] outline-none"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => handleDownloadCertificate(activeCourse)}
                        className="w-full min-h-[44px] px-4 py-2 rounded-xl border-2 border-b-4 border-[var(--accent)] bg-[var(--accent-soft)] hover:bg-[var(--accent)] hover:text-white text-[var(--accent-text)] font-extrabold text-xs inline-flex items-center justify-center gap-2 active:border-b-2 active:translate-y-[1px] cursor-pointer transition-all"
                      >
                        <Download className="w-4 h-4" />
                        <span>
                          {isEn ? 'Download PDF Certificate' : 'Attestation EVOLYS (PDF)'}
                        </span>
                      </button>
                    </div>
                  )}
                  </div>
                </div>

                {Array.isArray(activeCourse.masteryChecklist) && activeCourse.masteryChecklist.length > 0 && (
                  <div className="bg-[var(--bg-surface)] border-2 border-[var(--border-hairline)] rounded-2xl p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <Award className="w-4 h-4 text-[var(--accent-text)]" />
                      <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                        {isEn ? 'Mastery Checklist' : 'Grille de maîtrise'}
                      </h3>
                    </div>
                    <ul className="space-y-2">
                      {activeCourse.masteryChecklist.map((item, idx) => {
                        const checked = completedCount >= Math.min(activeCourse.days.length, idx + 2);
                        return (
                          <li key={idx} className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center shrink-0 mt-0.5 ${
                                checked
                                  ? 'bg-[var(--accent)] text-white'
                                  : 'border border-[var(--border-strong)] bg-[var(--bg-grouped)]'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                            <span className={checked ? 'text-[var(--text-primary)] font-medium' : ''}>
                              {item}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                <div className="bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl p-4 space-y-2 text-xs text-[var(--text-secondary)]">
                  <div className="flex items-center gap-2 font-bold text-[var(--text-primary)]">
                    <HelpCircle className="w-4 h-4 text-[var(--accent-text)]" />
                    <span>{isEn ? 'Keyboard & Flow Tips' : 'Astuces d’entraînement'}</span>
                  </div>
                  <p className="leading-relaxed">
                    {isEn
                      ? 'Inside any lesson, press keys 1–4 to pick a card and Enter to check or continue. Completed lessons remain open for practice anytime.'
                      : 'Pendant un défi, utilise les touches 1 à 4 pour choisir une carte et Entrée pour vérifier. Les leçons validées restent révisables à tout moment.'}
                  </p>
                </div>
              </aside>
            </div>
          )}

          {/* ------------------------------------------------------------------ */}
          {/* VIEW C: MY SKILLS / COMPETENCY CARD GRID                           */}
          {/* ------------------------------------------------------------------ */}
          {section === 'courses' && (
            <div className="space-y-5 animate-evolys-enter">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-extrabold text-[var(--text-primary)]">
                    {isEn ? 'My Competencies' : 'Mes compétences'}
                  </h2>
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                    {isEn
                      ? 'Select an active competency path or add a new skill to learn.'
                      : 'Sélectionne un parcours actif ou ajoute une nouvelle compétence à maîtriser.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setSection('learn');
                    setShowCreator(true);
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-all duration-150"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isEn ? 'Add Skill' : 'Ajouter une compétence'}</span>
                </button>
              </div>

              {state.courses.length === 0 ? (
                <div className="bg-[var(--bg-surface)] border-2 border-[var(--border-hairline)] rounded-2xl p-8 text-center space-y-3">
                  <EvolysEmblem size={52} mood="guide" className="mx-auto" />
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    {isEn ? 'No saved competencies yet' : 'Aucune compétence enregistrée pour le moment'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSection('learn');
                      setShowCreator(true);
                    }}
                    className="min-h-[42px] px-5 py-2 rounded-xl border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-extrabold cursor-pointer transition-all duration-150"
                  >
                    {isEn ? 'Start First Skill' : 'Créer mon premier parcours'}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {state.courses.map((course) => {
                    const isSelected = course.id === activeCourse?.id;
                    const done = course.days.filter((d) => d.completed).length;
                    const pct = Math.round((done / Math.max(1, course.days.length)) * 100);
                    return (
                      <div
                        key={course.id}
                        className={`rounded-2xl border-2 border-b-4 overflow-hidden flex flex-col justify-between transition-all duration-150 ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--bg-surface)]'
                            : 'border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-grouped)]'
                        }`}
                      >
                        <div className="h-28 w-full overflow-hidden bg-[var(--bg-grouped)] border-b border-[var(--border-hairline)]">
                          <img
                            src={getDomainIllustration(course.skillTopic)}
                            alt={course.skillTopic}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-bold text-[var(--text-secondary)]">
                              {levelBadgeLabel(course.level)}
                              {course.sourceType === 'admin_document'
                                ? ' · Officiel EVOLYS'
                                : course.sourceType === 'user_document'
                                  ? ' · Document'
                                  : course.sourceType === 'cv_profile'
                                    ? ' · CV IA'
                                    : course.sourceType === 'community'
                                      ? ' · Communauté'
                                      : ''}
                            </span>
                            {isSelected && (
                              <span className="w-6 h-6 rounded-md bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
                                <Check className="w-4 h-4 stroke-[3]" />
                              </span>
                            )}
                          </div>

                          <h3 className="text-base font-extrabold text-[var(--text-primary)] leading-snug">
                            {course.skillTopic}
                          </h3>
                          <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                            {course.estimatedOutcome}
                          </p>
                        </div>

                        <div className="space-y-3">
                          <div className="space-y-1">
                            <div className="flex justify-between text-[11px] font-bold font-mono-tabular">
                              <span className="text-[var(--text-secondary)]">
                                {done}/{course.days.length} {isEn ? 'lessons' : 'leçons'}
                              </span>
                              <span className="text-[var(--accent-text)]">{pct}%</span>
                            </div>
                            <div className="h-2.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                              <div className="h-full rounded-full bg-[var(--accent)] transition-all duration-150" style={{ width: `${pct}%` }} />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                playTapSound();
                                setActiveCourseId(course.id);
                                setSection('learn');
                                setShowCreator(false);
                              }}
                              className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-extrabold cursor-pointer transition-all duration-150"
                            >
                              {isSelected
                                ? isEn
                                  ? 'Open Path'
                                  : 'Ouvrir le parcours'
                                : isEn
                                  ? 'Select'
                                  : 'Choisir'}
                            </button>
                            {bearerToken && (
                              <button
                                type="button"
                                disabled={busyPublishId === course.id || course.isPublished}
                                onClick={() => void handlePublishCourse(course)}
                                title={
                                  course.isPublished
                                    ? isEn
                                      ? 'Shared in Community'
                                      : 'Déjà partagé'
                                    : isEn
                                      ? 'Share with Community'
                                      : 'Partager aux autres utilisateurs'
                                }
                                className={`min-h-[40px] px-3 py-2 rounded-xl border-2 text-xs font-extrabold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                                  course.isPublished
                                    ? 'border-[var(--status-ok)] bg-[var(--status-ok-bg)] text-[var(--status-ok)] cursor-default'
                                    : 'border-[var(--border-strong)] bg-[var(--bg-grouped)] text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer'
                                }`}
                              >
                                {busyPublishId === course.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Share2 className="w-3.5 h-3.5" />
                                )}
                                <span>{course.isPublished ? (isEn ? 'Shared' : 'Partagé') : isEn ? 'Share' : 'Partager'}</span>
                              </button>
                            )}
                            {done >= course.days.length && (
                              <button
                                type="button"
                                onClick={() => handleDownloadCertificate(course)}
                                title={
                                  isEn ? 'Download PDF Certificate' : 'Télécharger le certificat PDF'
                                }
                                className="min-h-[40px] px-3 py-2 rounded-xl border-2 border-b-4 border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-extrabold inline-flex items-center gap-1.5 hover:bg-[var(--accent)] hover:text-white transition-all cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>PDF</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={deletingCourseId === course.id}
                              onClick={() => void handleDeleteCourse(course.id)}
                              aria-label={isEn ? 'Remove skill' : 'Supprimer ce parcours'}
                              className="min-h-[40px] w-10 rounded-xl border-2 border-[var(--border-hairline)] hover:border-[var(--status-err)] hover:text-[var(--status-err)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer transition-colors"
                            >
                              {deletingCourseId === course.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Trash2 className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ------------------------------------------------------------------ */}
          {/* VIEW C2: SOURCES (DOCUMENTS, CV SHARING & COMMUNITY CATALOG)       */}
          {/* ------------------------------------------------------------------ */}
          {section === 'community' && (
            <div className="space-y-6 animate-evolys-enter">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-extrabold text-[var(--text-primary)]">
                    {isEn ? 'AI Sources, Documents & Community' : 'Sources IA, Documents & Entraide'}
                  </h2>
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                    {isEn
                      ? 'Upload documents for AI training generation, share courses from your CV skills, or follow courses created by EVOLYS and other learners.'
                      : 'Importez vos documents pour nourrir l’IA, créez des formations depuis votre CV pour aider d’autres personnes, ou suivez les parcours partagés.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingCommunity}
                  onClick={() => void loadSourcesAndCommunity()}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl border-2 border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {loadingCommunity ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  <span>{isEn ? 'Refresh' : 'Actualiser'}</span>
                </button>
              </div>

              {communityNotice && (
                <div className="p-3.5 rounded-2xl border-2 border-[var(--status-ok)] bg-[var(--status-ok-bg)] text-[var(--status-ok)] text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{communityNotice}</span>
                </div>
              )}

              {/* 1. CV-BASED RECOMMENDATIONS (TO LEARN + TO TEACH OTHERS) */}
              {cvRecommendations && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] rounded-2xl p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <Target className="w-4 h-4 text-[var(--accent-text)]" />
                      <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                        {isEn ? 'AI Picks For Your CV' : 'Recommandé par l’IA selon votre CV'}
                      </h3>
                    </div>
                    <div className="space-y-2.5">
                      {cvRecommendations.forYou.map((rec) => (
                        <div
                          key={rec.id}
                          className="p-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-grouped)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-extrabold text-[var(--text-primary)]">
                              {rec.topic} · {levelBadgeLabel(rec.level)}
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)]">{rec.reason}</p>
                          </div>
                          <button
                            type="button"
                            disabled={generating}
                            onClick={() =>
                              void handleGenerateCourse(undefined, rec.topic, {
                                levelOverride: rec.level,
                                goalOverride: rec.goal,
                                generationMode: 'learn_from_cv',
                              })
                            }
                            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-extrabold shrink-0 whitespace-nowrap cursor-pointer"
                          >
                            {generating ? '...' : isEn ? 'Start' : 'Suivre'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] rounded-2xl p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <Share2 className="w-4 h-4 text-[var(--accent-text)]" />
                      <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                        {isEn
                          ? 'Teach Others From Your CV Experience'
                          : 'Proposer une formation grâce à votre CV'}
                      </h3>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {isEn
                        ? 'AI identified strengths in your CV that can help other EVOLYS learners.'
                        : 'L’IA propose des sujets issus de vos expériences réelles pour former et aider d’autres membres.'}
                    </p>
                    {cvRecommendations.shareFromYourCv.length === 0 ? (
                      <p className="text-xs text-[var(--text-secondary)] italic">
                        {isEn
                          ? 'Analyze your CV first so AI can extract your strong skills to share.'
                          : 'Analysez d’abord un CV pour que l’IA propose des formations à partager depuis vos atouts.'}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {cvRecommendations.shareFromYourCv.map((item) => (
                          <div
                            key={item.id}
                            className="p-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-grouped)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-xs font-extrabold text-[var(--text-primary)]">
                                {item.topic} · {item.experienceProof}
                              </p>
                              <p className="text-[11px] text-[var(--text-secondary)]">{item.reasonToShare}</p>
                            </div>
                            <button
                              type="button"
                              disabled={generating}
                              onClick={() =>
                                void handleGenerateCourse(undefined, item.topic, {
                                  levelOverride: item.level,
                                  goalOverride: item.experienceProof,
                                  generationMode: 'teach_from_cv',
                                  shareWithCommunity: Boolean(bearerToken),
                                })
                              }
                              className="min-h-[36px] px-3 py-1.5 rounded-xl border-2 border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] hover:bg-[var(--accent)] hover:text-white text-xs font-extrabold shrink-0 whitespace-nowrap cursor-pointer transition-colors"
                            >
                              {generating ? '...' : isEn ? 'Build & Share' : 'Créer & Partager'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 2. DOCUMENT UPLOAD (USER & ADMIN) + INDEXED DOCUMENTS LIST */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <form
                  onSubmit={(e) => void handleUploadSourceDocument(e)}
                  className="lg:col-span-5 bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] rounded-2xl p-5 space-y-3.5"
                >
                  <div className="flex items-center gap-2">
                    <Upload className="w-4 h-4 text-[var(--accent-text)]" />
                    <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                      {isAdmin
                        ? isEn
                          ? 'Upload Official EVOLYS Document'
                          : 'Importer un support officiel (Admin)'
                        : isEn
                          ? 'Feed AI With Your Document'
                          : 'Nourrir l’IA avec un document'}
                    </h3>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    {isEn
                      ? 'Upload PDF, DOCX, TXT, or note images. AI digests it to build accurate courses for you or the community.'
                      : 'Importez un PDF, DOCX, TXT, ou photo de cours : l’IA extrait les concepts pour générer des formations fiables pour vous ou les autres.'}
                  </p>

                  <input
                    type="text"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder={isEn ? 'Document / Course title...' : 'Titre du support ou sujet...'}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[var(--bg-grouped)] border border-[var(--border-strong)] text-xs font-medium"
                  />

                  <div className="space-y-1.5">
                    <input
                      ref={docFileInputRef}
                      type="file"
                      accept=".pdf,.docx,.txt,.md,.csv,image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) {
                          setDocSelectedFile(null);
                          return;
                        }
                        if (file.size > 16 * 1024 * 1024) {
                          setDocUploadError(
                            isEn ? 'Max file size is 16 MB.' : 'Taille maximale : 16 Mo.'
                          );
                          return;
                        }
                        setDocUploadError(null);
                        const reader = new FileReader();
                        reader.onload = () => {
                          const dataUrl = String(reader.result || '');
                          const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
                          setDocSelectedFile({
                            fileName: file.name,
                            mimeType: file.type || 'application/octet-stream',
                            fileBase64: base64,
                          });
                          if (!docTitle.trim()) {
                            setDocTitle(file.name.replace(/\.[^.]+$/, ''));
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                      className="block w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-[var(--accent-soft)] file:text-[var(--accent-text)] cursor-pointer"
                    />
                    {docSelectedFile && (
                      <p className="text-[11px] font-semibold text-[var(--accent-text)] truncate">
                        ✓ {docSelectedFile.fileName}
                      </p>
                    )}
                  </div>

                  <textarea
                    rows={3}
                    value={docTextPaste}
                    onChange={(e) => setDocTextPaste(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Or paste course notes / summary / checklist here...'
                        : 'Ou collez directement vos notes, procédures ou extraits de cours ici...'
                    }
                    className="w-full p-3 rounded-xl bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-xs leading-relaxed"
                  />

                  {!isAdmin && (
                    <div className="flex items-center gap-3 text-xs font-semibold">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="docVis"
                          checked={docVisibility === 'public'}
                          onChange={() => setDocVisibility('public')}
                          className="accent-[var(--accent)]"
                        />
                        <span>{isEn ? 'Share with all learners' : 'Partager à tous'}</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="docVis"
                          checked={docVisibility === 'private'}
                          onChange={() => setDocVisibility('private')}
                          className="accent-[var(--accent)]"
                        />
                        <span>{isEn ? 'Private' : 'Privé (moi seul)'}</span>
                      </label>
                    </div>
                  )}

                  {docUploadError && (
                    <p className="text-xs font-semibold text-[var(--status-err)]">{docUploadError}</p>
                  )}

                  <button
                    type="submit"
                    disabled={uploadingDoc}
                    className="w-full min-h-[42px] px-4 py-2 rounded-xl border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {uploadingDoc ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    <span>
                      {uploadingDoc
                        ? isEn
                          ? 'AI Analyzing Document...'
                          : 'Analyse IA en cours...'
                        : isEn
                          ? 'Index Document for AI'
                          : 'Analyser & Enregistrer le document'}
                    </span>
                  </button>
                </form>

                <div className="lg:col-span-7 bg-[var(--bg-surface)] border-2 border-[var(--border-hairline)] rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[var(--accent-text)]" />
                      <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                        {isEn ? 'Available AI Source Documents' : 'Documents sources disponibles'} ({documents.length})
                      </h3>
                    </div>
                  </div>

                  {documents.length === 0 ? (
                    <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
                      {isEn
                        ? 'No uploaded training documents yet. Upload the first PDF, DOCX, or note to build courses from real materials.'
                        : 'Aucun document pédagogique importé pour le moment. Importez un premier PDF, DOCX ou support de cours !'}
                    </p>
                  ) : (
                    <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                      {documents.map((doc) => {
                        const canDelete = Boolean(bearerToken && (isAdmin || doc.ownerUid === userId));
                        return (
                          <div
                            key={doc.id}
                            className="p-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-grouped)] space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                                  {doc.title}
                                </p>
                                <p className="text-[11px] text-[var(--text-secondary)]">
                                  {doc.isOfficialAdmin ? 'Source Officielle EVOLYS Admin' : doc.authorName} ·{' '}
                                  {doc.visibility === 'private' ? (isEn ? 'Private' : 'Privé') : isEn ? 'Public' : 'Partagé'} ·{' '}
                                  {doc.usageCount} {isEn ? 'courses built' : 'cours généré(s)'}
                                </p>
                              </div>
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await deleteAcademyDocumentRequest(bearerToken, doc.id);
                                    setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
                                  }}
                                  className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--status-err)] cursor-pointer shrink-0"
                                  title={isEn ? 'Delete document' : 'Supprimer ce document'}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed line-clamp-2">
                              {doc.summary}
                            </p>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <span className="text-[11px] font-semibold text-[var(--accent-text)] truncate">
                                {doc.keyConcepts.slice(0, 3).join(' · ')}
                              </span>
                              <button
                                type="button"
                                disabled={generating}
                                onClick={() =>
                                  void handleGenerateCourse(undefined, doc.suggestedTopic || doc.title, {
                                    levelOverride: doc.suggestedLevel,
                                    sourceDocumentId: doc.id,
                                    generationMode: 'from_document',
                                  })
                                }
                                className="min-h-[34px] px-3 py-1 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                              >
                                <Play className="w-3 h-3 fill-white" />
                                <span>{isEn ? 'Build Course' : 'Générer formation'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* 3. COMMUNITY & OFFICIAL SHARED COURSE CATALOG */}
              <div className="bg-[var(--bg-surface)] border-2 border-[var(--border-hairline)] rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-extrabold text-[var(--text-primary)]">
                      {isEn ? 'Community & Official Shared Paths' : 'Bibliothèque partagée & Parcours officiels'}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {isEn
                        ? 'Enroll in ready-made 6-lesson paths created by EVOLYS admins, documents, or fellow learners.'
                        : 'Suivez en 1 clic des parcours complets créés par l’équipe EVOLYS, des documents partagés ou d’autres membres.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'all', label: isEn ? 'All' : 'Tout' },
                        { id: 'official', label: isEn ? 'Official Admin' : 'Officiel EVOLYS' },
                        { id: 'docs', label: isEn ? 'From Docs' : 'Depuis Docs' },
                        { id: 'cv', label: isEn ? 'From CVs' : 'Depuis CV' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setCommunityFilter(f.id)}
                        className={`min-h-[32px] px-3 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                          communityFilter === f.id
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border-strong)] bg-[var(--bg-grouped)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {(() => {
                  const filteredComm = communityCourses.filter((entry) => {
                    if (communityFilter === 'official') return entry.isOfficialAdmin;
                    if (communityFilter === 'docs') {
                      return entry.sourceType === 'admin_document' || entry.sourceType === 'user_document';
                    }
                    if (communityFilter === 'cv') return entry.sourceType === 'cv_profile';
                    return true;
                  });
                  if (filteredComm.length === 0) {
                    return (
                      <div className="py-8 text-center text-xs text-[var(--text-secondary)]">
                        {isEn
                          ? 'No shared paths match this filter yet. Share one of your courses or upload a document to be first!'
                          : 'Aucun parcours partagé dans cette catégorie pour le moment. Partagez un parcours ou créez-en un depuis votre CV !'}
                      </div>
                    );
                  }
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {filteredComm.map((entry) => {
                        const canDel = Boolean(bearerToken && (isAdmin || entry.ownerUid === userId));
                        return (
                          <div
                            key={entry.id}
                            className="rounded-2xl border-2 border-b-4 border-[var(--border-strong)] bg-[var(--bg-grouped)] overflow-hidden flex flex-col justify-between"
                          >
                            <div className="h-24 w-full overflow-hidden bg-[var(--bg-surface)] border-b border-[var(--border-hairline)]">
                              <img
                                src={getDomainIllustration(entry.skillTopic)}
                                alt={entry.skillTopic}
                                loading="lazy"
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                              <div className="space-y-1.5">
                                <p className="text-[11px] font-bold text-[var(--accent-text)]">
                                  {entry.isOfficialAdmin ? 'Officiel EVOLYS' : entry.authorName} ·{' '}
                                  {levelBadgeLabel(entry.level)} · {entry.enrollCount}{' '}
                                  {isEn ? 'learners' : 'inscrits'}
                                </p>
                                <h4 className="text-sm font-extrabold text-[var(--text-primary)] leading-snug">
                                  {entry.skillTopic}
                                </h4>
                                <p className="text-[11px] text-[var(--text-secondary)] line-clamp-2">
                                  {entry.estimatedOutcome}
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={busyEnrollId === entry.id}
                                  onClick={() => void handleEnrollCommunityCourse(entry)}
                                  className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  {busyEnrollId === entry.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Play className="w-3.5 h-3.5 fill-white" />
                                  )}
                                  <span>{isEn ? 'Follow Path' : 'Suivre ce parcours'}</span>
                                </button>
                                {canDel && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await deleteCommunityCourseRequest(bearerToken, entry.id);
                                      setCommunityCourses((prev) => prev.filter((c) => c.id !== entry.id));
                                    }}
                                    className="min-h-[38px] w-9 rounded-xl border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--status-err)] cursor-pointer"
                                    title={isEn ? 'Remove from library' : 'Retirer de la bibliothèque'}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* ------------------------------------------------------------------ */}
          {/* VIEW D: QUICK PRACTICE / REVISION MODE                             */}
          {/* ------------------------------------------------------------------ */}
          {section === 'practice' && (
            <div className="max-w-2xl space-y-5 animate-evolys-enter">
              <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-6 sm:p-8 space-y-5">
                <div className="flex items-start gap-4">
                  <EvolysEmblem mood="happy" size={56} />
                  <div className="space-y-1">
                    <h2 className="text-xl font-extrabold text-[var(--text-primary)]">
                      {isEn ? 'Quick Competency Drill' : 'Révision rapide & Entraînement'}
                    </h2>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                      {activeCourse
                        ? isEn
                          ? `Reinforce your reflexes on "${activeCourse.skillTopic}" with a short mixed challenge session (+15 XP).`
                          : `Renforce tes réflexes sur « ${activeCourse.skillTopic} » avec une session express de défis ciblés (+15 XP).`
                        : isEn
                          ? 'Create a competency path first to unlock personalized revision drills.'
                          : 'Crée d’abord un parcours pour débloquer des sessions de révision personnalisées.'}
                    </p>
                  </div>
                </div>

                {activeCourse && quickPracticePool.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => openPracticeArena(quickPracticePool)}
                    className="w-full min-h-[48px] px-6 py-3 rounded-2xl border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-extrabold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 cursor-pointer transition-all duration-150"
                  >
                    <Dumbbell className="w-4 h-4" />
                    <span>
                      {isEn
                        ? `Launch ${quickPracticePool.length}-Challenge Revision (+15 XP)`
                        : `Lancer ${quickPracticePool.length} défis de révision (+15 XP)`}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSection('learn');
                      setShowCreator(true);
                    }}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl border-b-4 border-[var(--accent-depth)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-extrabold cursor-pointer transition-all duration-150"
                  >
                    {isEn ? 'Choose a Competency' : 'Choisir une compétence'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ------------------------------------------------------------------ */}
          {/* VIEW E: PROGRESS SUMMARY & DATA RESET                              */}
          {/* ------------------------------------------------------------------ */}
          {section === 'progress' && (
            <div className="max-w-3xl space-y-5 animate-evolys-enter">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-[var(--bg-surface)] border-2 border-[var(--border-hairline)] rounded-2xl p-5 space-y-1">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    {isEn ? 'Total Experience' : 'XP Accumulés'}
                  </p>
                  <p className="text-2xl font-extrabold font-mono-tabular text-[var(--status-warn)]">
                    {state.xpTotal} XP
                  </p>
                </div>
                <div className="bg-[var(--bg-surface)] border-2 border-[var(--border-hairline)] rounded-2xl p-5 space-y-1">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    {isEn ? 'Daily Streak' : 'Série active'}
                  </p>
                  <p className="text-2xl font-extrabold font-mono-tabular text-amber-500">
                    {state.streakDays} {isEn ? 'day(s)' : 'jour(s)'}
                  </p>
                </div>
                <div className="bg-[var(--bg-surface)] border-2 border-[var(--border-hairline)] rounded-2xl p-5 space-y-1">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    {isEn ? 'Active Skills' : 'Parcours suivis'}
                  </p>
                  <p className="text-2xl font-extrabold font-mono-tabular text-[var(--accent-text)]">
                    {state.courses.length}
                  </p>
                </div>
              </div>

              <div className="bg-[var(--bg-surface)] border-2 border-[var(--border-hairline)] rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                  {isEn ? 'Training Data & Reset' : 'Gestion des données Formation'}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {isGuestMode
                    ? isEn
                      ? 'Your learning paths and XP are stored locally in your browser without requiring an account. You can clear all saved progress at any time.'
                      : 'Tes parcours et points XP sont sauvegardés localement dans ton navigateur sans création de compte. Tu peux tout réinitialiser à tout moment.'
                    : isEn
                      ? 'Your learning paths and XP are synced to your workspace. You can reset your training paths at any time.'
                      : 'Tes parcours et points XP sont enregistrés automatiquement. Tu peux réinitialiser tes parcours à tout moment.'}
                </p>

                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="min-h-[40px] px-4 py-2 rounded-xl border-2 border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-300 text-xs font-bold hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    {isEn ? 'Reset Training Progress' : 'Réinitialiser ma progression'}
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleResetAllProgress()}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[var(--status-err)] text-white text-xs font-extrabold cursor-pointer"
                    >
                      {isEn ? 'Confirm Reset' : 'Confirmer la réinitialisation'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl border border-[var(--border-strong)] text-xs font-bold text-[var(--text-primary)] cursor-pointer"
                    >
                      {isEn ? 'Cancel' : 'Annuler'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
