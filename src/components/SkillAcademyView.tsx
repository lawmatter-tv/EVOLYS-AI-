import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Download,
  Dumbbell,
  ExternalLink,
  FileText,
  Flame,
  Globe,
  GraduationCap,
  Headphones,
  Heart,
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  Lock,
  Menu,
  PenTool,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  Target,
  Trash2,
  Trophy,
  Upload,
  Users,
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
  isFirebaseCloudEnabled,
  isFirestoreWriteQuotaExhausted,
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
import { LanguageVoiceStudio } from './LanguageVoiceStudio';
import imgExcel from '../assets/images/academy_excel_data_1796079797113.jpg';
import imgDesign from '../assets/images/academy_design_ui_1796079797698.jpg';
import imgSpeaking from '../assets/images/academy_speaking_pitch_1796079797282.jpg';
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
type AcademySection = 'learn' | 'languages' | 'courses' | 'community' | 'practice' | 'progress';

const MAX_HEARTS = 5;
const GUEST_STORAGE_KEY = 'evolys_academy_guest_v1';

function getScopedAcademyStorageKey(userId?: string): string {
  return userId && userId.trim()
    ? `evolys_academy_user_v2_${userId.trim()}`
    : GUEST_STORAGE_KEY;
}

const PRESET_COMPETENCIES = [
  {
    id: 'excel',
    labelFr: 'Excel & Analyse de données',
    labelEn: 'Excel & Data Analysis',
    catFr: 'Bureautique & Pilotage',
    catEn: 'Spreadsheets & Analytics',
    color: '#007AFF',
  },
  {
    id: 'design',
    labelFr: 'Design graphique & UI',
    labelEn: 'Graphic & UI Design',
    catFr: 'Création visuelle',
    catEn: 'Visual Design',
    color: '#0284C7',
  },
  {
    id: 'speaking',
    labelFr: 'Prise de parole & Pitch',
    labelEn: 'Public Speaking & Pitch',
    catFr: 'Communication',
    catEn: 'Communication',
    color: '#2563EB',
  },
  {
    id: 'project',
    labelFr: 'Gestion de Projet & Leadership',
    labelEn: 'Project Management & Leadership',
    catFr: 'Management & Méthode',
    catEn: 'Management & Method',
    color: '#1D4ED8',
  },
  {
    id: 'code',
    labelFr: 'Programmation & Automatisation',
    labelEn: 'Programming & Automation',
    catFr: 'Tech & Développement',
    catEn: 'Tech & Engineering',
    color: '#0369A1',
  },
  {
    id: 'marketing',
    labelFr: 'Marketing digital & Vente',
    labelEn: 'Digital Marketing & Sales',
    catFr: 'Croissance & Business',
    catEn: 'Growth & Business',
    color: '#0A84FF',
  },
];

function readGuestAcademyState(userId?: string): AcademyState {
  try {
    const raw = localStorage.getItem(getScopedAcademyStorageKey(userId));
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

function writeGuestAcademyState(nextState: AcademyState, userId?: string): void {
  try {
    localStorage.setItem(getScopedAcademyStorageKey(userId), JSON.stringify(nextState));
  } catch {
    // Ignore storage quota issues
  }
}

function hashTopicString(input: string): number {
  const s = String(input || 'evolys');
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function escapeXmlText(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const UNIQUE_COVER_PALETTES: Array<{ bg1: string; bg2: string; accent: string; soft: string }> = [
  { bg1: '#004ea8', bg2: '#007aff', accent: '#60a5fa', soft: '#dbeafe' },
  { bg1: '#1e3a8a', bg2: '#0369a1', accent: '#38bdf8', soft: '#e0f2fe' },
  { bg1: '#075985', bg2: '#0284c7', accent: '#7dd3fc', soft: '#e0f2fe' },
  { bg1: '#172554', bg2: '#2563eb', accent: '#93c5fd', soft: '#dbeafe' },
  { bg1: '#0c4a6e', bg2: '#0a84ff', accent: '#38bdf8', soft: '#e0f2fe' },
  { bg1: '#0f172a', bg2: '#1d4ed8', accent: '#60a5fa', soft: '#dbeafe' },
  { bg1: '#1e40af', bg2: '#0284c7', accent: '#38bdf8', soft: '#e0f2fe' },
  { bg1: '#003d82', bg2: '#0066d6', accent: '#5ac8fa', soft: '#e0f2fe' },
];

function buildUniqueTopicCoverSvg(topic: string, subtitle?: string): string {
  const cleanTopic = String(topic || 'Formation EVOLYS').trim();
  const h = hashTopicString(cleanTopic.toLowerCase());
  const pal = UNIQUE_COVER_PALETTES[h % UNIQUE_COVER_PALETTES.length];
  const patternMode = h % 3;
  const words = cleanTopic.split(/\s+/).filter(Boolean);
  let line1 = '';
  let line2 = '';
  for (const w of words) {
    if ((line1 + ' ' + w).trim().length <= 24 && !line2) {
      line1 = (line1 + ' ' + w).trim();
    } else if ((line2 + ' ' + w).trim().length <= 26) {
      line2 = (line2 + ' ' + w).trim();
    }
  }
  if (!line1) line1 = cleanTopic.slice(0, 24);
  const cleanSub = (subtitle || 'EVOLYS FORMATION').slice(0, 32);

  const motif =
    patternMode === 0
      ? `<circle cx="520" cy="65" r="78" fill="${pal.accent}" opacity="0.16"/><circle cx="555" cy="185" r="46" fill="${pal.soft}" opacity="0.14"/><path d="M430 190 Q495 110 565 135 T630 55" fill="none" stroke="${pal.accent}" stroke-width="4" stroke-linecap="round" opacity="0.65"/>`
      : patternMode === 1
        ? `<rect x="460" y="38" width="130" height="130" rx="22" transform="rotate(14 525 103)" fill="${pal.accent}" opacity="0.16"/><rect x="495" y="75" width="76" height="76" rx="14" fill="${pal.soft}" opacity="0.15"/><path d="M450 178 L505 128 L545 148 L600 84" fill="none" stroke="${pal.accent}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.72"/>`
        : `<polygon points="535,34 610,165 460,165" fill="${pal.accent}" opacity="0.16"/><circle cx="535" cy="118" r="34" fill="none" stroke="${pal.soft}" stroke-width="3" opacity="0.45"/><path d="M440 70 Q505 42 575 88" fill="none" stroke="${pal.accent}" stroke-width="3.5" stroke-dasharray="8 6" opacity="0.65"/>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 240" width="640" height="240">
    <defs>
      <linearGradient id="g${h}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${pal.bg1}"/>
        <stop offset="100%" stop-color="${pal.bg2}"/>
      </linearGradient>
    </defs>
    <rect width="640" height="240" fill="url(#g${h})"/>
    <g opacity="0.22">
      <line x1="0" y1="48" x2="640" y2="48" stroke="#ffffff" stroke-width="1"/>
      <line x1="0" y1="96" x2="640" y2="96" stroke="#ffffff" stroke-width="1"/>
      <line x1="0" y1="144" x2="640" y2="144" stroke="#ffffff" stroke-width="1"/>
      <line x1="0" y1="192" x2="640" y2="192" stroke="#ffffff" stroke-width="1"/>
    </g>
    ${motif}
    <rect x="34" y="34" width="14" height="14" rx="4" fill="${pal.accent}"/>
    <text x="58" y="45" font-family="system-ui,-apple-system,sans-serif" font-size="13" font-weight="700" letter-spacing="1.2" fill="${pal.soft}">${escapeXmlText(cleanSub.toUpperCase())}</text>
    <text x="34" y="${line2 ? 124 : 142}" font-family="system-ui,-apple-system,sans-serif" font-size="29" font-weight="800" fill="#ffffff">${escapeXmlText(line1)}</text>
    ${line2 ? `<text x="34" y="162" font-family="system-ui,-apple-system,sans-serif" font-size="25" font-weight="700" fill="${pal.soft}">${escapeXmlText(line2)}</text>` : ''}
    <rect x="34" y="188" width="96" height="6" rx="3" fill="${pal.accent}"/>
  </svg>`;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function isLegacyVideoMediaItem(item: AcademyWebMediaItem | null | undefined): boolean {
  if (!item) return true;
  if ((item.kind as string) === 'video') return true;
  const combinedUrl = `${item.url || ''} ${item.thumbnailUrl || ''}`.toLowerCase();
  return /youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com|dailymotion\.com|tiktok\.com|\.(mp4|webm|mov)(\?|$)/i.test(
    combinedUrl
  );
}

function resolveCourseCoverUrl(
  course: Partial<AcademyCourse> | null | undefined,
  fallbackTopic?: string
): string {
  const explicitCover = sanitizeHttpUrl(course?.coverImageUrl);
  if (explicitCover && !/youtube\.com|youtu\.be|ytimg\.com/i.test(explicitCover)) {
    return explicitCover;
  }
  const webRes = Array.isArray(course?.webResources) ? course.webResources : [];
  for (const item of webRes) {
    if (isLegacyVideoMediaItem(item)) continue;
    if (item.kind === 'image' || item.kind === 'draw') {
      const candidate = sanitizeHttpUrl(item.thumbnailUrl) || sanitizeHttpUrl(item.url);
      if (candidate && !/youtube\.com|youtu\.be|ytimg\.com/i.test(candidate)) {
        return candidate;
      }
    }
  }
  const firstDayMedia = Array.isArray(course?.days) ? course.days.flatMap((d) => d.webMedia || []) : [];
  for (const item of firstDayMedia) {
    if (isLegacyVideoMediaItem(item)) continue;
    if (item.kind === 'image' || item.kind === 'draw') {
      const candidate = sanitizeHttpUrl(item.thumbnailUrl) || sanitizeHttpUrl(item.url);
      if (candidate && !/youtube\.com|youtu\.be|ytimg\.com/i.test(candidate)) {
        return candidate;
      }
    }
  }
  const topic = course?.skillTopic || fallbackTopic || 'EVOLYS Formation';
  const sub = course?.level ? `NIVEAU ${course.level}` : 'EVOLYS FORMATION';
  return buildUniqueTopicCoverSvg(topic, sub);
}

function getPresetCoverImage(presetId: string, title: string, category: string): string {
  if (presetId === 'excel') return imgExcel;
  if (presetId === 'design') return imgDesign;
  if (presetId === 'speaking') return imgSpeaking;
  if (presetId === 'code') return imgCode;
  if (presetId === 'marketing') return imgMarketing;
  return buildUniqueTopicCoverSvg(title, category);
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
    subtitle: isEn ? 'Animated Cartoon Storyboard' : 'Dessin animé explicatif',
    nodes: [
      { id: 'n1', label: isEn ? '1. Foundation' : '1. Déclic', detail: k1, metric: isEn ? 'Scene 1' : 'Scène 1' },
      { id: 'n2', label: isEn ? '2. Execution' : '2. Méthode', detail: k2, metric: isEn ? 'Scene 2' : 'Scène 2' },
      { id: 'n3', label: isEn ? '3. Verification' : '3. Réussite', detail: k3, metric: isEn ? 'Scene 3' : 'Scène 3' },
    ],
    drawCaption: isEn ? `Cartoon Scene · ${dayMod.title}` : `Dessin animé · ${dayMod.title}`,
    drawCallouts: [k1.slice(0, 62), k2.slice(0, 62), k3.slice(0, 62)].filter(Boolean),
  };
}

const DrawSketchBoard: React.FC<{
  diagram: AcademyAnimatedDiagram;
  topic: string;
  isEn: boolean;
}> = ({ diagram, topic, isEn }) => {
  const [replaySeed, setReplaySeed] = useState(0);
  const [activeScene, setActiveScene] = useState<0 | 1 | 2>(0);
  const callouts = (diagram.drawCallouts || []).slice(0, 3);
  const s1 = callouts[0] || diagram.nodes[0]?.detail || topic;
  const s2 = callouts[1] || diagram.nodes[1]?.detail || diagram.title;
  const s3 = callouts[2] || diagram.nodes[2]?.detail || '';

  useEffect(() => {
    setActiveScene(0);
  }, [diagram.title, replaySeed]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveScene((prev) => ((prev + 1) % 3) as 0 | 1 | 2);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [replaySeed]);

  const activeText = activeScene === 0 ? s1 : activeScene === 1 ? s2 : s3 || diagram.title;
  const coachBg = activeScene === 0 ? '#eff6ff' : activeScene === 1 ? '#e0f2fe' : '#dbeafe';
  const badgeColor = activeScene === 0 ? '#007aff' : activeScene === 1 ? '#0284c7' : '#1d4ed8';
  const sceneTitle =
    activeScene === 0
      ? isEn
        ? 'Scene 1 · Key Idea'
        : 'Scène 1 · Le déclic'
      : activeScene === 1
        ? isEn
          ? 'Scene 2 · Pro Trick'
          : 'Scène 2 · La bonne méthode'
        : isEn
          ? 'Scene 3 · Field Action'
          : 'Scène 3 · En pratique';

  return (
    <div className="rounded-[20px] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] bg-[var(--bg-grouped)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
            {isEn ? 'Animated Cartoon Illustration' : 'Dessin animé explicatif du cours'}
          </p>
          <p className="text-xs font-bold text-[var(--text-primary)] truncate">
            {diagram.title}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            playTapSound();
            setReplaySeed((s) => s + 1);
          }}
          className="min-h-[32px] px-3 py-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap hover:border-[var(--accent)]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{isEn ? 'Replay animation' : 'Rejouer le dessin animé'}</span>
        </button>
      </div>

      {/* Animated Cartoon Scene Canvas */}
      <div
        key={`${replaySeed}-${activeScene}`}
        className="rounded-[16px] border border-[var(--border-hairline)] overflow-hidden shadow-inner"
        style={{ background: coachBg }}
      >
        <svg viewBox="0 0 440 205" className="w-full h-48 sm:h-52" aria-label={diagram.title}>
          {/* Soft cartoon sky clouds & ground */}
          <ellipse cx="75" cy="36" rx="34" ry="12" fill="#ffffff" opacity="0.72">
            <animateTransform attributeName="transform" type="translate" values="0,0;10,0;0,0" dur="5s" repeatCount="indefinite" />
          </ellipse>
          <ellipse cx="365" cy="40" rx="40" ry="13" fill="#ffffff" opacity="0.65">
            <animateTransform attributeName="transform" type="translate" values="0,0;-10,0;0,0" dur="6s" repeatCount="indefinite" />
          </ellipse>
          <rect x="0" y="162" width="440" height="43" fill="#bfdbfe" opacity="0.55" />
          <line x1="0" y1="162" x2="440" y2="162" stroke="#007aff" strokeWidth="2.5" opacity="0.4" />

          {/* Animated Cartoon Coach Character (left side) */}
          <g transform="translate(36, 56)">
            {/* Subtle bounce animation */}
            <animateTransform attributeName="transform" type="translate" values="36,56;36,51;36,56" dur="2.2s" repeatCount="indefinite" />
            {/* Body / Blazer */}
            <path d="M 18 76 Q 42 64 66 76 L 72 110 L 12 110 Z" fill="#007aff" stroke="#004ea8" strokeWidth="2" />
            <path d="M 35 72 L 42 96 L 49 72 Z" fill="#ffffff" />
            {/* Waving cartoon arm */}
            <path d="M 64 78 Q 84 62 92 48" fill="none" stroke="#c68642" strokeWidth="7" strokeLinecap="round">
              <animate attributeName="d" values="M 64 78 Q 84 62 92 48; M 64 78 Q 88 54 96 42; M 64 78 Q 84 62 92 48" dur="1.8s" repeatCount="indefinite" />
            </path>
            <circle cx="94" cy="46" r="5.5" fill="#c68642" stroke="#5c3a1b" strokeWidth="1.5">
              <animate attributeName="cy" values="46;41;46" dur="1.8s" repeatCount="indefinite" />
            </circle>
            {/* Head */}
            <circle cx="42" cy="44" r="24" fill="#c68642" stroke="#5c3a1b" strokeWidth="2.2" />
            {/* Stylized hair */}
            <path d="M 19 38 Q 22 14 44 15 Q 66 15 65 38 Q 52 25 42 26 Q 30 26 19 38 Z" fill="#1e293b" />
            {/* Cartoon glasses */}
            <rect x="24" y="36" width="15" height="11" rx="3.5" fill="#ffffff" stroke="#0f172a" strokeWidth="1.8" />
            <rect x="45" y="36" width="15" height="11" rx="3.5" fill="#ffffff" stroke="#0f172a" strokeWidth="1.8" />
            <line x1="39" y1="41" x2="45" y2="41" stroke="#0f172a" strokeWidth="1.8" />
            {/* Animated blinking pupils */}
            <circle cx="31.5" cy="41.5" r="2.6" fill="#0f172a">
              <animate attributeName="ry" values="2.6;0.4;2.6" dur="3.4s" repeatCount="indefinite" />
            </circle>
            <circle cx="52.5" cy="41.5" r="2.6" fill="#0f172a">
              <animate attributeName="ry" values="2.6;0.4;2.6" dur="3.4s" repeatCount="indefinite" />
            </circle>
            {/* Friendly smile */}
            <path d="M 34 54 Q 42 61 50 54" fill="none" stroke="#3f2713" strokeWidth="2.2" strokeLinecap="round" />
          </g>

          {/* Cartoon Speech Bubble */}
          <path
            d="M 134 26 L 414 26 Q 426 26 426 38 L 426 138 Q 426 150 414 150 L 160 150 L 136 164 L 146 150 L 134 150 Q 122 150 122 138 L 122 38 Q 122 26 134 26 Z"
            fill="#ffffff"
            stroke="#0f172a"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />

          {/* Scene Header Pill inside Cartoon Bubble */}
          <rect x="136" y="38" width="168" height="22" rx="8" fill={badgeColor} />
          <text x="146" y="53" fontSize="10.5" fontWeight="800" fill="#ffffff">
            {sceneTitle}
          </text>

          {/* Animated Idea Icon (clean geometric target — no stars) */}
          <g transform="translate(384, 38)">
            <circle cx="14" cy="14" r="14" fill={badgeColor} opacity="0.16">
              <animate attributeName="r" values="13;17;13" dur="2s" repeatCount="indefinite" />
            </circle>
            <circle cx="14" cy="14" r="9" fill="#007AFF" stroke="#1d4ed8" strokeWidth="1.5" />
            <circle cx="14" cy="14" r="4" fill="#ffffff" />
          </g>

          {/* Readable Cartoon Text Lines */}
          <text x="138" y="82" fontSize="12" fontWeight="800" fill="#0f172a">
            {activeText.slice(0, 42)}
          </text>
          <text x="138" y="102" fontSize="11.5" fontWeight="600" fill="#334155">
            {activeText.slice(42, 86)}
          </text>
          <text x="138" y="122" fontSize="11.5" fontWeight="600" fill="#475569">
            {activeText.slice(86, 130)}
          </text>
          <text x="138" y="140" fontSize="10" fontWeight="700" fill={badgeColor}>
            EVOLYS · {topic.slice(0, 38)}
          </text>
        </svg>
      </div>

      {/* Interactive Cartoon Scene Selector */}
      <div className="grid grid-cols-3 gap-2">
        {([0, 1, 2] as const).map((idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => {
              playTapSound();
              setActiveScene(idx);
            }}
            className={`min-h-[34px] px-3 py-1.5 rounded-full border text-[11px] font-semibold cursor-pointer transition-colors ${
              activeScene === idx
                ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {isEn ? `Scene ${idx + 1}` : `Scène ${idx + 1}`}
          </button>
        ))}
      </div>
    </div>
  );
};

const WebEducationalMediaDeck: React.FC<{
  mediaItems: AcademyWebMediaItem[];
  mode: 'images' | 'articles';
  topic: string;
  courseId?: string;
  bearerToken: string | null;
  language: AppLanguage;
  onMediaRefreshed?: (payload: {
    webMedia: AcademyWebMediaItem[];
    coverImageUrl?: string;
    coverSourceName?: string;
  }) => void;
}> = ({ mediaItems, mode, topic, courseId, bearerToken, language, onMediaRefreshed }) => {
  const isEn = language === 'en';
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [loadingFresh, setLoadingFresh] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const clean = mediaItems.filter((item) => !isLegacyVideoMediaItem(item));
    if (mode === 'articles') {
      return clean.filter((item) => item.kind === 'article');
    }
    return clean.filter((item) => item.kind === 'image' || item.kind === 'draw');
  }, [mediaItems, mode]);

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
        onMediaRefreshed?.({
          webMedia: res.webMedia,
          coverImageUrl: res.coverImageUrl,
          coverSourceName: res.coverSourceName,
        });
      }
    } catch (err) {
      setRefreshError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Unable to fetch open-license resources right now.'
            : 'Recherche de ressources libres de droit momentanément indisponible.'
      );
    } finally {
      setLoadingFresh(false);
    }
  };

  const wikiTopicSearchUrl = sanitizeHttpUrl(
    `https://${isEn ? 'en' : 'fr'}.wikipedia.org/w/index.php?search=${encodeURIComponent(topic)}`
  );
  const commonsTopicSearchUrl = sanitizeHttpUrl(
    `https://commons.wikimedia.org/w/index.php?search=${encodeURIComponent(`${topic} illustration`)}`
  );

  return (
    <div className="rounded-[20px] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] bg-[var(--bg-grouped)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
            {mode === 'articles'
              ? isEn
                ? 'Open-License Educational Articles'
                : 'Articles libres de droit'
              : isEn
                ? 'Royalty-Free Illustrations & Photos'
                : 'Illustrations & Images libres de droit'}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            {mode === 'articles'
              ? isEn
                ? 'Free CC-licensed encyclopedia articles and open texts matched to your course.'
                : 'Articles gratuits et libres de droit (Wikipédia CC BY-SA, Internet Archive) liés à cette formation.'
              : isEn
                ? 'Royalty-free cartoons, drawings, and images from Wikimedia Commons, Pixabay, Pexels & Internet Archive.'
                : 'Dessins, illustrations et images libres de droit sourcés sur Wikimedia Commons, Pixabay, Pexels & Internet Archive.'}
          </p>
        </div>
        <button
          type="button"
          disabled={loadingFresh}
          onClick={() => void handleRefreshMedia()}
          className="min-h-[32px] px-3 py-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap hover:border-[var(--accent)]"
        >
          {loadingFresh ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          <span>
            {mode === 'articles'
              ? isEn
                ? 'Find Articles'
                : 'Charger articles'
              : isEn
                ? 'Find Illustrations'
                : 'Charger illustrations'}
          </span>
        </button>
      </div>

      {refreshError && (
        <p className="text-xs font-semibold text-[var(--status-err)]">{refreshError}</p>
      )}

      {filteredItems.length === 0 ? (
        <div className="p-4 rounded-[16px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] text-center space-y-2.5">
          <Globe className="w-6 h-6 mx-auto text-[var(--accent-text)]" />
          <p className="text-xs text-[var(--text-secondary)]">
            {mode === 'articles'
              ? isEn
                ? 'No open-license articles cached yet for this lesson. Fetch articles now or browse Wikipedia / Internet Archive.'
                : 'Aucun article libre de droit encore chargé pour cette leçon. Cliquez pour rechercher automatiquement.'
              : isEn
                ? 'No royalty-free illustrations attached to this lesson yet. Click below to fetch verified artwork and images.'
                : 'Aucune illustration libre de droit encore chargée sur cette leçon. Cliquez pour en trouver.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={loadingFresh}
              onClick={() => void handleRefreshMedia()}
              className="min-h-[36px] px-4 py-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {loadingFresh ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
              <span>
                {mode === 'articles'
                  ? isEn
                    ? 'Discover Free Articles'
                    : 'Trouver des articles libres de droit'
                  : isEn
                    ? 'Discover Free Illustrations'
                    : 'Trouver des illustrations libres de droit'}
              </span>
            </button>
            {mode === 'articles' && wikiTopicSearchUrl && (
              <button
                type="button"
                onClick={() => void openExternalUrl(wikiTopicSearchUrl)}
                className="min-h-[36px] px-3.5 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-xs font-semibold text-[var(--accent-text)] inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--accent)]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{isEn ? 'Search Wikipedia' : 'Rechercher sur Wikipédia'}</span>
              </button>
            )}
            {mode === 'images' && commonsTopicSearchUrl && (
              <button
                type="button"
                onClick={() => void openExternalUrl(commonsTopicSearchUrl)}
                className="min-h-[36px] px-3.5 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-xs font-semibold text-[var(--accent-text)] inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--accent)]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Wikimedia Commons</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredItems.map((item, idx) => {
            const safeUrl = sanitizeHttpUrl(item.url);
            const imgSrc =
              sanitizeHttpUrl(item.thumbnailUrl) ||
              (item.kind === 'image' || item.kind === 'draw' ? safeUrl : '');
            const isImgBroken = Boolean(brokenImages[item.id || `${idx}`]);
            const fallbackCover = buildUniqueTopicCoverSvg(
              item.title || topic,
              item.sourceName || 'EVOLYS Libre de droit'
            );

            if ((item.kind === 'image' || item.kind === 'draw') && (imgSrc || item.kind === 'draw')) {
              return (
                <div
                  key={item.id || idx}
                  className="rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden flex flex-col justify-between"
                >
                  <div className="aspect-video w-full bg-[var(--bg-grouped)] overflow-hidden flex items-center justify-center relative">
                    <img
                      src={isImgBroken || !imgSrc ? fallbackCover : imgSrc}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      onError={() => setBrokenImages((p) => ({ ...p, [item.id || `${idx}`]: true }))}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-3 space-y-1">
                    <p className="text-[11px] font-bold text-[var(--accent-text)]">
                      {item.kind === 'draw'
                        ? isEn
                          ? 'Cartoon / Drawing'
                          : 'Dessin & Illustration'
                        : isEn
                          ? 'Free Image'
                          : 'Image libre de droit'}{' '}
                      · {item.sourceName || 'Wikimedia Commons'}
                    </p>
                    <p className="text-xs font-bold text-[var(--text-primary)] line-clamp-2">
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
                        <span>{isEn ? 'Open license source' : 'Voir la source libre'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <div
                key={item.id || idx}
                className="rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-1.5">
                  {imgSrc && !isImgBroken && (
                    <div className="h-28 w-full rounded-[12px] overflow-hidden bg-[var(--bg-grouped)] mb-1">
                      <img
                        src={imgSrc}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={() => setBrokenImages((p) => ({ ...p, [item.id || `${idx}`]: true }))}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <p className="text-[11px] font-bold text-[var(--accent-text)]">
                    {isEn ? 'Open-License Article' : 'Article libre de droit'} · {item.sourceName || 'Wikipédia CC BY-SA'}
                  </p>
                  <p className="text-xs font-bold text-[var(--text-primary)] line-clamp-2">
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
                    className="self-start min-h-[30px] px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-[11px] font-semibold inline-flex items-center gap-1.5 hover:opacity-85 cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>{isEn ? 'Read free article' : 'Lire l’article libre'}</span>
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
  topic: string;
  dayModule: AcademyDayModule;
  courseResources?: AcademyWebMediaItem[];
  courseId?: string;
  bearerToken: string | null;
  language: AppLanguage;
  onMediaRefreshed?: (payload: {
    webMedia: AcademyWebMediaItem[];
    coverImageUrl?: string;
    coverSourceName?: string;
  }) => void;
}> = ({
  topic,
  dayModule,
  courseResources = [],
  courseId,
  bearerToken,
  language,
  onMediaRefreshed,
}) => {
  const isEn = language === 'en';
  const [activeTab, setActiveTab] = useState<'draw' | 'images' | 'articles'>('draw');

  const diagram = useMemo(
    () => synthesizeDiagramForDay(dayModule, topic, isEn),
    [dayModule, topic, isEn]
  );

  const combinedMedia = useMemo(() => {
    const raw = [...(dayModule.webMedia || []), ...(courseResources || [])];
    const seen = new Set<string>();
    return raw
      .filter((item) => {
        if (isLegacyVideoMediaItem(item)) return false;
        const key = `${item.kind}:${item.url || item.id || item.title}`;
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 10);
  }, [dayModule.webMedia, courseResources]);

  const visualCount = useMemo(
    () => combinedMedia.filter((m) => m.kind === 'image' || m.kind === 'draw').length,
    [combinedMedia]
  );
  const articleCount = useMemo(
    () => combinedMedia.filter((m) => m.kind === 'article').length,
    [combinedMedia]
  );

  const tabs: Array<{
    id: 'draw' | 'images' | 'articles';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'draw', label: isEn ? 'Cartoon Draw' : 'Dessin animé', icon: PenTool },
    {
      id: 'images',
      label: isEn
        ? `Free Illustrations (${visualCount})`
        : `Illustrations libres (${visualCount})`,
      icon: ImageIcon,
    },
    {
      id: 'articles',
      label: isEn
        ? `Free Articles (${articleCount})`
        : `Articles libres (${articleCount})`,
      icon: BookOpen,
    },
  ];

  return (
    <div className="space-y-2.5">
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-full" role="tablist" aria-label={isEn ? 'Educational Illustrations' : 'Illustrations pédagogiques'}>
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
              className={`min-h-[34px] px-3.5 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'draw' && <DrawSketchBoard diagram={diagram} topic={topic} isEn={isEn} />}
      {activeTab === 'images' && (
        <WebEducationalMediaDeck
          mediaItems={combinedMedia}
          mode="images"
          topic={topic}
          courseId={courseId}
          bearerToken={bearerToken}
          language={language}
          onMediaRefreshed={onMediaRefreshed}
        />
      )}
      {activeTab === 'articles' && (
        <WebEducationalMediaDeck
          mediaItems={combinedMedia}
          mode="articles"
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
  { x: '-140px', y: '-80px', bg: '#007aff', delay: '0ms' },
  { x: '-90px', y: '-120px', bg: '#0a84ff', delay: '60ms' },
  { x: '-35px', y: '-135px', bg: '#fbbf24', delay: '110ms' },
  { x: '35px', y: '-135px', bg: '#38bdf8', delay: '40ms' },
  { x: '95px', y: '-115px', bg: '#2aabee', delay: '90ms' },
  { x: '145px', y: '-75px', bg: '#1d4ed8', delay: '130ms' },
  { x: '-110px', y: '-40px', bg: '#007aff', delay: '80ms' },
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
  const [state, setState] = useState<AcademyState>(() => readGuestAcademyState(userId));
  const [isGuestMode, setIsGuestMode] = useState<boolean>(!bearerToken);
  const [activeCourseId, setActiveCourseId] = useState<string | null>(
    () => readGuestAcademyState(userId).courses[0]?.id || null
  );
  const [loading, setLoading] = useState<boolean>(() => Boolean(bearerToken));

  // Navigation inside Formation (EVOLYS Sidebar + Mobile Slide-out Drawer)
  const [section, setSection] = useState<AcademySection>('learn');
  const [showCreator, setShowCreator] = useState<boolean>(
    () => !bearerToken && readGuestAcademyState(userId).courses.length === 0
  );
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

  const pushStateToFirestore = useCallback(
    (nextState: AcademyState) => {
      if (!isFirebaseCloudEnabled() || isFirestoreWriteQuotaExhausted()) return;
      const fbUser = auth.currentUser;
      if (!fbUser) return;
      if (userId && fbUser.uid !== userId) return;
      ensureFirestoreUserProfile(fbUser)
        .then(() => saveAcademyStateToFirestore(fbUser.uid, nextState))
        .catch(() => {});
    },
    [userId]
  );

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

  // Live 1s countdown clock for daily pacing timer
  const [nowTs, setNowTs] = useState<number>(() => Date.now());

  useEffect(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    if (arenaPhase !== 'completed' && state.lastCompletedDate !== todayStr) {
      return;
    }
    const timer = window.setInterval(() => setNowTs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [arenaPhase, state.lastCompletedDate]);

  useEffect(() => {
    const onWorkspaceAcademyHydrated = () => {
      const updated = readGuestAcademyState(userId);
      if (updated.courses.length > 0 || updated.xpTotal > 0) {
        setState((prev) => {
          const merged = mergeAcademyStates(updated, prev);
          if (!activeCourseId && merged.courses[0]?.id) {
            setActiveCourseId(merged.courses[0].id);
            setShowCreator(false);
          }
          return merged;
        });
      }
    };
    window.addEventListener('evolys-academy-updated', onWorkspaceAcademyHydrated);
    return () => window.removeEventListener('evolys-academy-updated', onWorkspaceAcademyHydrated);
  }, [userId, activeCourseId]);

  useEffect(() => {
    let mounted = true;
    const localSnapshot = readGuestAcademyState(userId);
    const fbUser = auth.currentUser;
    const matchingFbUser =
      fbUser && (!userId || fbUser.uid === userId) ? fbUser : null;

    setState(localSnapshot);
    setActiveCourseId(localSnapshot.courses[0]?.id || null);
    setShowCreator(localSnapshot.courses.length === 0);

    if (!bearerToken) {
      setIsGuestMode(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    Promise.all([
      fetchAcademyStateRequest(bearerToken).catch(() => null),
      matchingFbUser
        ? getAcademyStateFromFirestore(matchingFbUser.uid).catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([res, cloudState]) => {
        if (!mounted) return;
        if (!res || res.guest) {
          const merged = mergeAcademyStates(localSnapshot, cloudState);
          setIsGuestMode(true);
          setState(merged);
          writeGuestAcademyState(merged, userId);
          if (merged.courses.length > 0) {
            setActiveCourseId(merged.courses[0].id);
            setShowCreator(false);
          } else {
            setActiveCourseId(null);
            setShowCreator(true);
          }
          return;
        }

        setIsGuestMode(false);
        const merged = mergeAcademyStates(localSnapshot, mergeAcademyStates(res.state, cloudState));
        setState(merged);
        writeGuestAcademyState(merged, userId);
        if (
          merged.courses.length > res.state.courses.length ||
          merged.xpTotal > res.state.xpTotal
        ) {
          syncAcademyStateRequest(bearerToken, merged).catch(() => {});
        }

        if (merged.courses.length > 0) {
          setActiveCourseId(merged.courses[0].id);
          setShowCreator(false);
        } else {
          setActiveCourseId(null);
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
          writeGuestAcademyState(nextState, userId);
          pushStateToFirestore(nextState);
          return nextState;
        });
      } else {
        setState(res.state);
        writeGuestAcademyState(res.state, userId);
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
          if (isGuestMode) writeGuestAcademyState(nextState, userId);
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

  const autoBackfilledCoursesRef = useRef<Set<string>>(new Set());

  const handleAttachRefreshedMedia = useCallback(
    (
      courseId: string,
      payload: {
        webMedia: AcademyWebMediaItem[];
        coverImageUrl?: string;
        coverSourceName?: string;
      }
    ) => {
      const items = payload.webMedia.filter((m) => !isLegacyVideoMediaItem(m));
      setState((prev) => {
        const next: AcademyState = {
          ...prev,
          courses: prev.courses.map((c) => {
            if (c.id !== courseId) return c;
            const nextCover = sanitizeHttpUrl(payload.coverImageUrl) || sanitizeHttpUrl(c.coverImageUrl);
            return {
              ...c,
              coverImageUrl: nextCover || c.coverImageUrl,
              coverSourceName: payload.coverSourceName || c.coverSourceName,
              webResources: items,
              days: c.days.map((d, idx) => ({
                ...d,
                webMedia: items.length > 0 ? [items[idx % items.length]] : [],
              })),
            };
          }),
        };
        if (isGuestMode) {
          writeGuestAcademyState(next, userId);
        } else if (bearerToken) {
          writeGuestAcademyState(next, userId);
          syncAcademyStateRequest(bearerToken, next).catch(() => {});
        }
        pushStateToFirestore(next);
        return next;
      });
    },
    [bearerToken, isGuestMode, pushStateToFirestore, userId]
  );

  useEffect(() => {
    if (!activeCourse?.id || !activeCourse.skillTopic) return;
    const courseId = activeCourse.id;
    if (autoBackfilledCoursesRef.current.has(courseId)) return;

    const hasLegacyVideo =
      (activeCourse.webResources || []).some((m) => isLegacyVideoMediaItem(m)) ||
      activeCourse.days.some((d) => (d.webMedia || []).some((m) => isLegacyVideoMediaItem(m)));
    const needsCover = !sanitizeHttpUrl(activeCourse.coverImageUrl);
    const hasNoNonVideoMedia = !(activeCourse.webResources || []).some((m) => !isLegacyVideoMediaItem(m));

    if (!needsCover && !hasLegacyVideo && !hasNoNonVideoMedia) return;
    autoBackfilledCoursesRef.current.add(courseId);

    refreshAcademyMediaRequest(bearerToken, {
      topic: activeCourse.skillTopic,
      courseId,
      language,
    })
      .then((res) => {
        if (Array.isArray(res.webMedia) && (res.webMedia.length > 0 || res.coverImageUrl)) {
          handleAttachRefreshedMedia(courseId, {
            webMedia: res.webMedia,
            coverImageUrl: res.coverImageUrl,
            coverSourceName: res.coverSourceName,
          });
        }
      })
      .catch(() => {});
  }, [activeCourse, bearerToken, handleAttachRefreshedMedia, language]);

  const handleDeleteCourse = async (courseId: string) => {
    playTapSound();
    setDeletingCourseId(courseId);
    try {
      if (isGuestMode) {
        setState((prev) => {
          const nextCourses = prev.courses.filter((c) => c.id !== courseId);
          const nextState = { ...prev, courses: nextCourses };
          writeGuestAcademyState(nextState, userId);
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
          writeGuestAcademyState(res.state, userId);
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
      writeGuestAcademyState(emptyState, userId);
      pushStateToFirestore(emptyState);
      setState(emptyState);
    } else {
      const res = await resetAcademyStateRequest(bearerToken);
      setState(res.state);
      writeGuestAcademyState(res.state, userId);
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
          writeGuestAcademyState(next, userId);
          return next;
        });
      }
      return;
    }

    if (!activeCourse || !activeDayModule) return;
    setCompleting(true);
    setCompletionError(null);
    const todayStr = new Date().toISOString().slice(0, 10);
    const yesterdayStr = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    let optimisticGainedXp = 0;

    // Optimistic local save first so lesson progress is never lost even on transient network hiccups
    setState((prev) => {
      const nextCourses = prev.courses.map((c) => {
        if (c.id !== activeCourse.id) return c;
        return {
          ...c,
          updatedAt: new Date().toISOString(),
          days: c.days.map((d) => {
            if (d.day !== activeDayModule.day) return d;
            if (!d.completed) {
              optimisticGainedXp = d.xpReward || 25;
              return { ...d, completed: true, completedAt: new Date().toISOString() };
            }
            return d;
          }),
        };
      });
      let nextStreak = prev.streakDays || 0;
      let nextDate = prev.lastCompletedDate;
      if (optimisticGainedXp > 0 && prev.lastCompletedDate !== todayStr) {
        nextStreak = prev.lastCompletedDate === yesterdayStr ? nextStreak + 1 : 1;
        nextDate = todayStr;
      }
      const nextState: AcademyState = {
        xpTotal: (prev.xpTotal || 0) + optimisticGainedXp,
        streakDays: nextStreak,
        lastCompletedDate: nextDate,
        courses: nextCourses,
      };
      writeGuestAcademyState(nextState, userId);
      pushStateToFirestore(nextState);
      return nextState;
    });
    setLastGainedXp(optimisticGainedXp);

    try {
      if (!isGuestMode && bearerToken) {
        const res = await completeAcademyDayRequest(bearerToken, {
          courseId: activeCourse.id,
          day: activeDayModule.day,
          course: activeCourse,
        });
        if (res.state) {
          setState((prev) => {
            const merged = mergeAcademyStates(res.state!, prev);
            writeGuestAcademyState(merged, userId);
            pushStateToFirestore(merged);
            return merged;
          });
        }
        if (typeof res.gainedXp === 'number' && res.gainedXp > 0) {
          setLastGainedXp(res.gainedXp);
        }
      }
    } catch (err) {
      setCompletionError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Saved locally; server sync will retry shortly.'
            : 'Progression sauvegardée localement ; synchronisation serveur différée.'
      );
    } finally {
      setCompleting(false);
    }
  }, [practiceQuestions, activeCourse, activeDayModule, bearerToken, isGuestMode, isEn, pushStateToFirestore, userId]);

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

  const nextLessonAfterCompleted = useMemo(() => {
    if (!activeCourse) return undefined;
    if (activeDayModule) {
      return (
        activeCourse.days.find((d) => d.day > activeDayModule.day && !d.completed) ||
        activeCourse.days.find((d) => !d.completed && d.day !== activeDayModule.day) ||
        activeCourse.days.find((d) => d.day === activeDayModule.day + 1)
      );
    }
    return activeCourse.days.find((d) => !d.completed);
  }, [activeCourse, activeDayModule]);

  const nextDayCountdownLabel = useMemo(() => {
    const todayStr = new Date(nowTs).toISOString().slice(0, 10);
    const hasCompletedToday =
      state.lastCompletedDate === todayStr ||
      Boolean(
        activeCourse?.days.some((d) => d.completedAt && d.completedAt.slice(0, 10) === todayStr)
      );
    if (!hasCompletedToday) return null;

    const latestCompletedMs = (activeCourse?.days || [])
      .map((d) => (d.completedAt ? Date.parse(d.completedAt) : NaN))
      .filter((ms) => Number.isFinite(ms))
      .sort((a, b) => b - a)[0];

    const tomorrowStart = new Date(nowTs);
    tomorrowStart.setHours(24, 0, 0, 0);
    const targetMs =
      latestCompletedMs && latestCompletedMs + 16 * 3600 * 1000 > nowTs
        ? Math.min(tomorrowStart.getTime(), latestCompletedMs + 24 * 3600 * 1000)
        : tomorrowStart.getTime();
    const diffSec = Math.max(0, Math.floor((targetMs - nowTs) / 1000));
    const hrs = Math.floor(diffSec / 3600);
    const mins = Math.floor((diffSec % 3600) / 60);
    const secs = diffSec % 60;
    return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }, [nowTs, state.lastCompletedDate, activeCourse]);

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
            className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>

          <div
            className="flex-1 h-2.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden relative"
            role="progressbar"
            aria-valuenow={arenaProgressPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-150 relative"
              style={{ width: `${arenaProgressPct}%` }}
            />
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={soundMuted ? 'Activer le son' : 'Couper le son'}
              className="w-9 h-9 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {soundMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[var(--accent-text)]" />}
            </button>

            <div
              className="flex items-center gap-1.5 font-bold text-rose-500 font-mono-tabular px-2.5 py-1 rounded-full bg-rose-500/10"
              title={isEn ? 'Remaining hearts this session' : 'Cœurs restants sur cette session'}
            >
              <Heart className="w-4 h-4 fill-rose-500 text-rose-500" />
              <span className="text-sm">{hearts}</span>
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
                  <div className="h-32 sm:h-40 w-full rounded-[18px] overflow-hidden border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] bg-[var(--bg-grouped)] relative">
                    <img
                      src={resolveCourseCoverUrl(activeCourse)}
                      alt={activeCourse.skillTopic}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = buildUniqueTopicCoverSvg(
                          activeCourse.skillTopic,
                          activeCourse.coverSourceName || `NIVEAU ${activeCourse.level}`
                        );
                      }}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div className="flex items-start gap-3 sm:gap-4">
                  <EvolysEmblem mood="guide" size={50} />
                  <div className="relative flex-1 px-4 py-3.5 rounded-[20px] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] bg-[var(--bg-grouped)] text-sm text-[var(--text-primary)] leading-relaxed">
                    <p className="font-bold mb-1 text-[var(--text-primary)]">{currentTeachCard.title}</p>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] whitespace-pre-line">
                      {currentTeachCard.body}
                    </p>
                  </div>
                </div>

                <LessonIllustrationDeck
                  topic={activeCourse?.skillTopic || ''}
                  dayModule={activeDayModule}
                  courseResources={activeCourse?.webResources}
                  courseId={activeCourse?.id}
                  bearerToken={bearerToken}
                  language={language}
                  onMediaRefreshed={(payload) => {
                    if (activeCourse?.id) {
                      handleAttachRefreshedMedia(activeCourse.id, payload);
                    }
                  }}
                />

                {currentTeachCard.revealAnswer && (
                  <div className="p-4 rounded-[20px] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] bg-[var(--bg-surface)] space-y-3">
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
                        className="min-h-[40px] px-4 py-2 rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] hover:bg-[var(--accent)]/20 text-[var(--accent-text)] text-xs font-semibold active:scale-[0.985] cursor-pointer transition-all duration-150"
                      >
                        {isEn ? 'Reveal Coach Solution' : 'Révéler la réponse du coach'}
                      </button>
                    ) : (
                      <div className="p-3.5 rounded-[16px] border border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--text-primary)] text-xs sm:text-sm font-semibold leading-relaxed">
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
                  <div className="px-4 py-2.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-xs sm:text-sm text-[var(--text-secondary)]">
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
                  <div className="rounded-[18px] border border-[var(--accent)]/40 bg-[var(--bg-grouped)] shadow-[var(--shadow-soft)] p-4 sm:p-5 space-y-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-text)] block">
                      {isEn ? 'Live Completion Workbench' : 'Zone à compléter'}
                    </span>
                    <pre className="font-mono-tabular text-xs sm:text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                      {currentQuestion.snippet.split('___').map((part, idx, arr) => (
                        <React.Fragment key={idx}>
                          <span>{part}</span>
                          {idx < arr.length - 1 && (
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 mx-1 rounded-[10px] border font-bold transition-colors ${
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
                    <div className="rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-grouped)] shadow-[var(--shadow-soft)] p-4 space-y-2.5">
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
                                className={`w-full p-3 rounded-[16px] border text-left flex items-center gap-3 text-xs sm:text-sm font-semibold transition-all ${
                                  isExactSlot
                                    ? 'border-[var(--status-ok)] ring-1 ring-[var(--status-ok)] bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                                    : isWrongSlot
                                      ? 'border-[var(--status-err)] ring-1 ring-[var(--status-err)] bg-[var(--status-err-bg)] text-[var(--status-err)]'
                                      : 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] cursor-pointer hover:opacity-90'
                                }`}
                              >
                                <span className="w-6 h-6 rounded-full bg-[var(--accent)] text-white text-xs font-bold flex items-center justify-center shrink-0 font-mono-tabular">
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
                            className={`w-full min-h-[50px] p-3.5 rounded-[16px] border text-left flex items-center justify-between gap-3 transition-all duration-150 ${
                              alreadyPlaced
                                ? 'border-dashed border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-tertiary)] opacity-45 cursor-default'
                                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[var(--shadow-soft)] text-[var(--text-primary)] hover:bg-[var(--bg-grouped)] cursor-pointer active:scale-[0.985]'
                            }`}
                          >
                            <span className="text-xs sm:text-sm font-semibold leading-snug flex-1">
                              {stepText}
                            </span>
                            <span className="w-7 h-7 rounded-full border border-[var(--border-strong)] flex items-center justify-center text-xs font-bold font-mono-tabular text-[var(--text-secondary)] shrink-0">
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
                        'border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[var(--shadow-soft)] text-[var(--text-primary)] hover:bg-[var(--bg-grouped)]';
                      let badgeClasses =
                        'border-[var(--border-strong)] text-[var(--text-secondary)]';

                      if (isSelected && quizStatus === 'none') {
                        cardClasses =
                          'border-[var(--accent)] ring-1 ring-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]';
                        badgeClasses = 'border-[var(--accent)] bg-[var(--accent)] text-white';
                      } else if (isCorrectVisual) {
                        cardClasses =
                          'border-[var(--status-ok)] ring-1 ring-[var(--status-ok)] bg-[var(--status-ok-bg)] text-[var(--status-ok)]';
                        badgeClasses = 'border-[var(--status-ok)] bg-[var(--status-ok)] text-white';
                      } else if (isWrongVisual) {
                        cardClasses =
                          'border-[var(--status-err)] ring-1 ring-[var(--status-err)] bg-[var(--status-err-bg)] text-[var(--status-err)]';
                        badgeClasses = 'border-[var(--status-err)] bg-[var(--status-err)] text-white';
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
                          className={`w-full min-h-[58px] p-4 rounded-[16px] border text-left flex items-center justify-between gap-3 transition-all duration-150 ${
                            isDisabled ? 'cursor-default' : 'cursor-pointer active:scale-[0.985]'
                          } ${cardClasses}`}
                        >
                          <span className={`text-xs sm:text-sm font-semibold leading-snug flex-1 ${isFillBlankQuestion ? 'font-mono-tabular' : ''}`}>
                            {opt}
                          </span>
                          <span
                            className={`w-7 h-7 rounded-full border flex items-center justify-center text-xs font-bold shrink-0 font-mono-tabular ${badgeClasses}`}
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
                  <div className="w-20 h-20 rounded-[24px] bg-[var(--status-warn-bg)] border border-[var(--status-warn)]/40 shadow-[var(--shadow-soft)] flex items-center justify-center">
                    <Trophy className="w-10 h-10 text-[var(--status-warn)]" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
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
                  <div className="rounded-[20px] bg-[var(--bg-surface)] border border-[var(--status-warn)]/40 shadow-[var(--shadow-soft)] overflow-hidden">
                    <div className="py-1.5 text-center bg-[var(--status-warn)] text-white font-semibold text-xs uppercase tracking-wider">
                      {isEn ? 'Total XP' : 'Points XP'}
                    </div>
                    <div className="py-5 px-4 flex items-center justify-center gap-2 text-xl font-bold text-[var(--status-warn)] font-mono-tabular">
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

                  <div className="rounded-[20px] bg-[var(--bg-surface)] border border-[var(--accent)]/40 shadow-[var(--shadow-soft)] overflow-hidden">
                    <div className="py-1.5 text-center bg-[var(--accent)] text-white font-semibold text-xs uppercase tracking-wider">
                      {isEn ? 'Accuracy & Hearts' : 'Précision & Cœurs'}
                    </div>
                    <div className="py-5 px-4 flex items-center justify-center gap-3 text-xl font-bold text-[var(--accent-text)] font-mono-tabular">
                      <span>{accuracyPct}%</span>
                      <span className="inline-flex items-center gap-1 text-rose-500 text-base">
                        <Heart className="w-5 h-5 fill-rose-500" />
                        {hearts}
                      </span>
                    </div>
                  </div>
                </div>

                {activeDayModule && !practiceQuestions && activeCourse && (
                  <div className="p-4 rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-grouped)] shadow-[var(--shadow-soft)] text-left max-w-lg mx-auto space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--accent-text)]">
                        {isEn
                          ? `Unit ${activeDayModule.unitOrder || 1} · Lesson ${activeDayModule.day} / ${activeCourse.days.length} validated`
                          : `Partie ${activeDayModule.unitOrder || 1} · Leçon ${activeDayModule.day} / ${activeCourse.days.length} validée`}
                      </span>
                      <span className="text-xs font-semibold font-mono-tabular text-[var(--text-secondary)]">
                        {completedCount}/{activeCourse.days.length}{' '}
                        {isEn ? 'completed' : 'validées'}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed">
                      {activeDayModule.recap || activeDayModule.practicalExercise}
                    </p>
                    {nextLessonAfterCompleted && (
                      <div className="pt-2.5 border-t border-[var(--border-hairline)] flex items-start gap-2.5">
                        <Clock className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
                        <div className="space-y-0.5 text-xs">
                          <p className="font-bold text-[var(--text-primary)]">
                            {nextDayCountdownLabel
                              ? isEn
                                ? `Recommended next daily session in ${nextDayCountdownLabel}`
                                : `Prochaine séance quotidienne conseillée dans ${nextDayCountdownLabel}`
                              : isEn
                                ? `Next step ready: Lesson ${nextLessonAfterCompleted.day}`
                                : `Suite prête : Leçon ${nextLessonAfterCompleted.day}`}
                          </p>
                          <p className="text-[var(--text-secondary)]">
                            {isEn
                              ? `You can resume tomorrow to keep a steady daily pace, or jump straight into Lesson ${nextLessonAfterCompleted.day} ("${nextLessonAfterCompleted.title}") right now.`
                              : `Reviens demain pour un rythme quotidien régulier, ou passe tout de suite à la Leçon ${nextLessonAfterCompleted.day} (« ${nextLessonAfterCompleted.title} »).`}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeCourse &&
                  !practiceQuestions &&
                  activeCourse.days.every((d) => d.completed) && (
                    <div className="p-5 rounded-[20px] border border-[var(--accent)]/40 shadow-[var(--shadow-soft)] bg-[var(--accent-soft)]/50 max-w-lg mx-auto space-y-3 text-left">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-[14px] bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
                          <Award className="w-5 h-5" />
                        </div>
                        <div className="space-y-0.5">
                          <p className="text-sm font-bold text-[var(--accent-text)]">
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
                          className="w-full min-h-[40px] px-3 py-1.5 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--accent)] outline-none"
                        />
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleDownloadCertificate(activeCourse)}
                          className="flex-1 min-h-[44px] px-4 py-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.985] transition-all cursor-pointer"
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
                            className="min-h-[44px] px-4 py-2 rounded-full border border-[var(--accent)]/40 bg-[var(--bg-surface)] text-[var(--accent-text)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[var(--accent-soft)] active:scale-[0.985] transition-all whitespace-nowrap"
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
          className={`w-full border-t backdrop-blur-xl transition-colors shrink-0 safe-bottom-nav ${
            arenaPhase === 'quiz' && quizStatus === 'correct'
              ? 'bg-[var(--status-ok-bg)] border-[var(--status-ok)]/50'
              : arenaPhase === 'quiz' && quizStatus === 'wrong'
                ? 'bg-[var(--status-err-bg)] border-[var(--status-err)]/50'
                : 'tg-glass border-[var(--border-hairline)]'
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
                      className="min-h-[44px] px-5 py-2.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-xs sm:text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-[0.985] transition-all inline-flex items-center gap-2 cursor-pointer"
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
                  className="text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  {isEn ? 'Review lesson cards' : 'Revoir la leçon'}
                </button>
              )}

              {arenaPhase === 'quiz' && quizStatus === 'correct' && currentQuestion && (
                <div className="flex items-start gap-3 text-[var(--status-ok)]">
                  <CheckCircle2 className="w-7 h-7 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold text-base sm:text-lg">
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
                    <p className="font-bold text-base sm:text-lg">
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
                  className="min-h-[44px] px-5 py-2.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-xs sm:text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-[0.985] transition-all inline-flex items-center gap-2 cursor-pointer"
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
                  className="w-full sm:w-auto min-w-[160px] min-h-[46px] px-6 py-2.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 active:scale-[0.985] cursor-pointer transition-all duration-150"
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
                  className={`w-full sm:w-auto min-w-[160px] min-h-[46px] px-7 py-2.5 rounded-full font-semibold text-sm inline-flex items-center justify-center gap-2 transition-all duration-150 ${
                    quizStatus === 'wrong'
                      ? 'bg-[var(--status-err)] hover:opacity-90 text-white active:scale-[0.985] cursor-pointer'
                      : quizStatus === 'correct'
                        ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white active:scale-[0.985] cursor-pointer'
                        : !hasQuizAnswerReady
                          ? 'bg-[var(--bg-elevated)] text-[var(--text-tertiary)] cursor-not-allowed'
                          : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white active:scale-[0.985] cursor-pointer'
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
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <button
                    type="button"
                    disabled={completing}
                    onClick={closeLessonArena}
                    className={`min-h-[46px] px-5 py-2.5 rounded-full font-semibold text-sm inline-flex items-center justify-center gap-2 active:scale-[0.985] cursor-pointer transition-all duration-150 ${
                      nextLessonAfterCompleted && !practiceQuestions
                        ? 'border border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                        : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white min-w-[190px]'
                    }`}
                  >
                    {completing ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    {nextLessonAfterCompleted && !practiceQuestions
                      ? isEn
                        ? 'Back to Path'
                        : 'Retour au parcours'
                      : isEn
                        ? 'Continue Path'
                        : 'Continuer le parcours'}
                  </button>

                  {nextLessonAfterCompleted && !practiceQuestions && (
                    <button
                      type="button"
                      disabled={completing}
                      onClick={() => openLessonArena(nextLessonAfterCompleted.day)}
                      className="min-w-[200px] min-h-[46px] px-6 py-2.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 active:scale-[0.985] cursor-pointer transition-all duration-150"
                    >
                      <span>
                        {isEn
                          ? `Continue to Lesson ${nextLessonAfterCompleted.day}`
                          : `Passer à la Leçon ${nextLessonAfterCompleted.day}`}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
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
    { id: 'languages', label: isEn ? 'Spoken Languages' : 'Langues (Oral)', icon: Headphones },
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
                className={`w-full min-h-[42px] px-3.5 py-2 rounded-[14px] text-xs sm:text-sm font-semibold flex items-center gap-3 cursor-pointer transition-all duration-150 ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] hover:text-[var(--text-primary)]'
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
          className="w-full min-h-[42px] px-4 py-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.985] cursor-pointer transition-all duration-150"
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
          className="w-full min-h-[40px] px-3.5 py-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-between cursor-pointer hover:bg-[var(--bg-elevated)] transition-colors"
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
          className="min-h-[40px] px-3.5 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[var(--shadow-soft)] inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
        >
          <Menu className="w-4 h-4" />
          <span>{navItems.find((n) => n.id === section)?.label}</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              playTapSound();
              setSection('languages');
            }}
            className={`min-h-[36px] px-2.5 py-1 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
              section === 'languages'
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
            }`}
          >
            <Headphones className="w-3.5 h-3.5" />
            <span>{isEn ? 'Voice' : 'Oral'}</span>
          </button>
          <div className="px-3 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[var(--shadow-soft)] flex items-center gap-1.5 text-xs font-semibold font-mono-tabular">
            <Flame className="w-4 h-4 text-amber-500 fill-amber-500" />
            <span>{state.streakDays}</span>
          </div>
          <div className="px-3 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[var(--shadow-soft)] flex items-center gap-1.5 text-xs font-semibold font-mono-tabular">
            <Zap className="w-4 h-4 text-[var(--status-warn)] fill-[var(--status-warn)]" />
            <span>{state.xpTotal} XP</span>
          </div>
        </div>
      </div>

      {/* Mobile Slide-Out Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] h-full bg-[var(--bg-surface)] border-r border-[var(--border-hairline)] p-5 shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label={isEn ? 'Close menu' : 'Fermer le menu'}
              className="absolute right-3 top-3 w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-grouped)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            {renderSidebarContent(() => setMobileNavOpen(false))}
          </aside>
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Desktop Left Sidebar */}
        <aside className="hidden lg:block w-60 shrink-0 sticky top-20 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-4">
          {renderSidebarContent()}
        </aside>

        {/* Main Content Container */}
        <div className="flex-1 min-w-0 w-full space-y-6">
          {/* Top Desktop XP & Streak Strip */}
          <div className="hidden lg:flex items-center justify-between gap-4 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[18px] px-5 py-3">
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
              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-8 space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <EvolysEmblem mood="guide" size={58} />
                    <div className="space-y-1">
                      <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] leading-tight">
                        {isEn
                          ? 'What skill do you want to master?'
                          : 'Quelle compétence veux-tu maîtriser ?'}
                      </h2>
                      <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                        {isEn
                          ? 'State any practical skill and your level. EVOLYS builds a progressive path with cartoon visuals, open-license resources, and real-case challenges.'
                          : 'Saisis n’importe quelle compétence pratique et ton niveau. EVOLYS génère ton parcours avec dessins animés, illustrations et articles libres de droit, et défis quiz.'}
                      </p>
                    </div>
                  </div>
                  {activeCourse && (
                    <button
                      type="button"
                      onClick={() => setShowCreator(false)}
                      className="text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 cursor-pointer"
                    >
                      {isEn ? 'Cancel' : 'Annuler'}
                    </button>
                  )}
                </div>

                {generating ? (
                  <div className="p-6 rounded-[20px] border border-[var(--accent)]/35 bg-[var(--accent-soft)] space-y-4">
                    <div className="flex items-center gap-3">
                      <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-text)] shrink-0" />
                      <div>
                        <p className="text-sm font-bold text-[var(--text-primary)]">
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
                      <div className="p-3.5 rounded-[16px] border border-[var(--accent)]/40 bg-[var(--accent-soft)] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                            {isEn ? 'Source Document Active' : 'Basé sur le document importé'}
                          </p>
                          <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {selectedSourceDoc.title} · {selectedSourceDoc.authorName}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedSourceDoc(null)}
                          className="text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 cursor-pointer"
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
                        className="w-full min-h-[46px] px-4 py-2.5 text-sm font-medium bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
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
                                className={`min-h-[42px] px-2 py-2 rounded-[12px] border text-xs font-semibold cursor-pointer transition-all duration-150 ${
                                  selected
                                    ? 'border-[var(--accent)] ring-1 ring-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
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
                          className="w-full min-h-[42px] px-3.5 py-2 text-xs sm:text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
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
                        className="text-xs font-semibold text-[var(--accent-text)] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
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
                        className="p-3.5 rounded-[16px] border border-[var(--status-err)]/50 bg-[var(--status-err-bg)] text-[var(--status-err)] text-xs sm:text-sm font-semibold flex items-center gap-2"
                      >
                        <XCircle className="w-4 h-4 shrink-0" />
                        <span>{error}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="w-full min-h-[48px] px-6 py-3 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 active:scale-[0.985] cursor-pointer transition-all duration-150"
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
                        className="min-h-[38px] px-3.5 py-1.5 rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent-text)] hover:border-[var(--accent)] active:scale-[0.985] cursor-pointer transition-all duration-150"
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
                          className="min-h-[38px] px-3.5 py-1.5 rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent-text)] hover:border-[var(--accent)] active:scale-[0.985] cursor-pointer transition-all duration-150"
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
                    const coverImg = getPresetCoverImage(preset.id, title, cat);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={generating}
                        onClick={() => {
                          playTapSound();
                          setSkillTopic(title);
                        }}
                        className={`overflow-hidden rounded-[18px] border text-left flex flex-col transition-all duration-150 cursor-pointer active:scale-[0.985] shadow-[var(--shadow-soft)] ${
                          isSelected
                            ? 'border-[var(--accent)] ring-1 ring-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-grouped)]'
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
                            <span className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shadow">
                              <Check className="w-4 h-4 stroke-[3]" />
                            </span>
                          )}
                        </div>
                        <div className="p-3.5 space-y-0.5">
                          <p className="text-[11px] font-bold text-[var(--accent-text)] truncate">{cat}</p>
                          <p className="text-xs sm:text-sm font-bold text-[var(--text-primary)] leading-snug">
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
              <div className="xl:col-span-8 space-y-6">
                <div className="p-4 rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[var(--shadow-soft)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="space-y-0.5 text-xs">
                      <p className="font-bold text-[var(--text-primary)]">
                        {isEn
                          ? `${activeCourse.skillTopic} · ${completedCount}/${activeCourse.days.length} lessons completed`
                          : `${activeCourse.skillTopic} · ${completedCount}/${activeCourse.days.length} leçons validées`}
                      </p>
                      <p className="text-[var(--text-secondary)]">
                        {completedCount >= activeCourse.days.length
                          ? isEn
                            ? 'All parts completed! Your certificate is available.'
                            : 'Toutes les parties sont validées ! Votre certificat EVOLYS est prêt.'
                          : nextDayCountdownLabel
                            ? isEn
                              ? `Daily goal met! Next session countdown: ${nextDayCountdownLabel} (or continue Lesson ${nextActiveDay?.day || 1} anytime).`
                              : `Séance du jour validée · Prochaine séance conseillée dans ${nextDayCountdownLabel} (ou enchaîne dès maintenant).`
                            : isEn
                              ? `Next lesson ready: Lesson ${nextActiveDay?.day || 1} — "${nextActiveDay?.title || ''}".`
                              : `Prochaine étape prête : Leçon ${nextActiveDay?.day || 1} — « ${nextActiveDay?.title || ''} ».`}
                      </p>
                    </div>
                  </div>
                  {nextActiveDay && completedCount < activeCourse.days.length && (
                    <button
                      type="button"
                      onClick={() => openLessonArena(nextActiveDay.day)}
                      className="min-h-[40px] px-4 py-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>
                        {isEn ? `Start Lesson ${nextActiveDay.day}` : `Lancer Leçon ${nextActiveDay.day}`}
                      </span>
                    </button>
                  )}
                </div>

                {units.map((unit) => {
                  const firstOpenInUnit = unit.days.find((d) => !d.completed) || unit.days[0];
                  return (
                    <section key={unit.unitOrder} className="space-y-6">
                      <div className="w-full rounded-[22px] bg-[var(--accent)] shadow-[var(--shadow-soft)] p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <h2 className="text-lg sm:text-xl font-bold leading-snug">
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
                            className="min-h-[42px] px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 border border-white/30 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer active:scale-[0.985] transition-all duration-150"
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
                                : Play;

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
                                <div className="mb-2 px-3.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--accent)]/40 text-[var(--accent-text)] font-semibold text-xs shadow-sm relative z-10">
                                  {isEn ? 'Start' : 'Démarrer'}
                                  <div className="w-2.5 h-2.5 bg-[var(--bg-surface)] border-r border-b border-[var(--accent)]/40 rotate-45 absolute -bottom-[6px] left-1/2 -translate-x-1/2" />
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
                                  className={`w-[68px] h-[68px] rounded-full flex items-center justify-center transition-all duration-150 relative ${
                                    !isUnlocked
                                      ? 'bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[var(--text-tertiary)] opacity-75 cursor-not-allowed'
                                      : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer active:scale-[0.95] shadow-lg'
                                  }`}
                                >
                                  <IconComp
                                    className={`w-7 h-7 ${
                                      dayItem.completed || isCurrent ? 'stroke-[2.5]' : 'stroke-2'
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
                <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] overflow-hidden">
                  <div className="h-32 w-full overflow-hidden bg-[var(--bg-grouped)] border-b border-[var(--border-hairline)]">
                    <img
                      src={resolveCourseCoverUrl(activeCourse)}
                      alt={activeCourse.skillTopic}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = buildUniqueTopicCoverSvg(
                          activeCourse.skillTopic,
                          activeCourse.coverSourceName || `NIVEAU ${activeCourse.level}`
                        );
                      }}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-5 space-y-4">
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-[var(--text-secondary)]">
                      {levelBadgeLabel(activeCourse.level)}
                      {activeCourse.estimatedDuration ? ` · ${activeCourse.estimatedDuration}` : ''}
                    </p>
                    <h2 className="text-lg font-bold text-[var(--text-primary)] leading-snug">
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
                    <div className="h-2.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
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
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold text-xs inline-flex items-center justify-center gap-2 active:scale-[0.985] cursor-pointer transition-all duration-150"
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
                          className="w-full min-h-[38px] px-3 py-1.5 rounded-[12px] bg-[var(--bg-grouped)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--accent)] outline-none"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => handleDownloadCertificate(activeCourse)}
                        className="w-full min-h-[42px] px-4 py-2 rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] hover:bg-[var(--accent)] hover:text-white text-[var(--accent-text)] font-semibold text-xs inline-flex items-center justify-center gap-2 active:scale-[0.985] cursor-pointer transition-all"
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
                  <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <Award className="w-4 h-4 text-[var(--accent-text)]" />
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        {isEn ? 'Mastery Checklist' : 'Grille de maîtrise'}
                      </h3>
                    </div>
                    <ul className="space-y-2">
                      {activeCourse.masteryChecklist.map((item, idx) => {
                        const checked = completedCount >= Math.min(activeCourse.days.length, idx + 2);
                        return (
                          <li key={idx} className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
                            <span
                              className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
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

                <div className="bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-[18px] p-4 space-y-2 text-xs text-[var(--text-secondary)]">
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
                  <h2 className="text-xl font-bold text-[var(--text-primary)]">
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
                  className="min-h-[42px] px-4 py-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 active:scale-[0.985] cursor-pointer transition-all duration-150"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isEn ? 'Add Skill' : 'Ajouter une compétence'}</span>
                </button>
              </div>

              {state.courses.length === 0 ? (
                <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-8 text-center space-y-3">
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
                    className="min-h-[42px] px-5 py-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold active:scale-[0.985] cursor-pointer transition-all duration-150"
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
                        className={`rounded-[20px] border shadow-[var(--shadow-soft)] overflow-hidden flex flex-col justify-between transition-all duration-150 ${
                          isSelected
                            ? 'border-[var(--accent)] ring-1 ring-[var(--accent)] bg-[var(--bg-surface)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-grouped)]'
                        }`}
                      >
                        <div className="h-28 w-full overflow-hidden bg-[var(--bg-grouped)] border-b border-[var(--border-hairline)]">
                          <img
                            src={resolveCourseCoverUrl(course)}
                            alt={course.skillTopic}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = buildUniqueTopicCoverSvg(
                                course.skillTopic,
                                course.coverSourceName || `NIVEAU ${course.level}`
                              );
                            }}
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
                              <span className="w-6 h-6 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
                                <Check className="w-4 h-4 stroke-[3]" />
                              </span>
                            )}
                          </div>

                          <h3 className="text-base font-bold text-[var(--text-primary)] leading-snug">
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
                            <div className="h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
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
                              className="flex-1 min-h-[38px] px-3.5 py-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold active:scale-[0.985] cursor-pointer transition-all duration-150"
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
                                className={`min-h-[38px] px-3 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                                  course.isPublished
                                    ? 'border-[var(--status-ok)]/50 bg-[var(--status-ok-bg)] text-[var(--status-ok)] cursor-default'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer'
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
                                className="min-h-[38px] px-3 py-2 rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--accent)] hover:text-white transition-all cursor-pointer"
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
                              className="min-h-[38px] w-[38px] rounded-full border border-[var(--border-hairline)] hover:border-[var(--status-err)] hover:text-[var(--status-err)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer transition-colors"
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
                  <h2 className="text-xl font-bold text-[var(--text-primary)]">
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
                  className="min-h-[38px] px-4 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[var(--shadow-soft)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--bg-grouped)] transition-colors"
                >
                  {loadingCommunity ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  <span>{isEn ? 'Refresh' : 'Actualiser'}</span>
                </button>
              </div>

              {communityNotice && (
                <div className="p-3.5 rounded-[18px] border border-[var(--status-ok)]/50 bg-[var(--status-ok-bg)] text-[var(--status-ok)] text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{communityNotice}</span>
                </div>
              )}

              {/* 1. CV-BASED RECOMMENDATIONS (TO LEARN + TO TEACH OTHERS) */}
              {cvRecommendations && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <Target className="w-4 h-4 text-[var(--accent-text)]" />
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        {isEn ? 'AI Picks For Your CV' : 'Recommandé par l’IA selon votre CV'}
                      </h3>
                    </div>
                    <div className="space-y-2.5">
                      {cvRecommendations.forYou.map((rec) => (
                        <div
                          key={rec.id}
                          className="p-3.5 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-grouped)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-bold text-[var(--text-primary)]">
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
                            className="min-h-[36px] px-4 py-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold shrink-0 whitespace-nowrap cursor-pointer active:scale-[0.985] transition-all"
                          >
                            {generating ? '...' : isEn ? 'Start' : 'Suivre'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <Share2 className="w-4 h-4 text-[var(--accent-text)]" />
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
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
                            className="p-3.5 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-grouped)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-xs font-bold text-[var(--text-primary)]">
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
                              className="min-h-[36px] px-4 py-1.5 rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-text)] hover:bg-[var(--accent)] hover:text-white text-xs font-semibold shrink-0 whitespace-nowrap cursor-pointer transition-colors"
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
                  className="lg:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-5 space-y-3.5"
                >
                  <div className="flex items-center gap-2">
                    <Upload className="w-4 h-4 text-[var(--accent-text)]" />
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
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
                    className="w-full min-h-[40px] px-3 py-2 rounded-[12px] bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none text-xs font-medium"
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
                      className="block w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-1.5 file:px-3.5 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-[var(--accent-soft)] file:text-[var(--accent-text)] cursor-pointer"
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
                    className="w-full p-3 rounded-[12px] bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none text-xs leading-relaxed"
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
                    className="w-full min-h-[42px] px-4 py-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.985] cursor-pointer disabled:opacity-50 transition-all"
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

                <div className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[var(--accent-text)]" />
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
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
                            className="p-3.5 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-grouped)] space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[var(--text-primary)] truncate">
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
                                  className="p-1.5 rounded-full text-[var(--text-secondary)] hover:text-[var(--status-err)] cursor-pointer shrink-0"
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
                                className="min-h-[34px] px-3.5 py-1 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap active:scale-[0.985] transition-all"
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
              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[var(--text-primary)]">
                      {isEn ? 'Community & Official Shared Paths' : 'Bibliothèque partagée & Parcours officiels'}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {isEn
                        ? 'Enroll in ready-made 6-lesson paths created by EVOLYS admins, documents, or fellow learners.'
                        : 'Suivez en 1 clic des parcours complets créés par l’équipe EVOLYS, des documents partagés ou d’autres membres.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1 p-1 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-full">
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
                        className={`min-h-[32px] px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                          communityFilter === f.id
                            ? 'bg-[var(--accent)] text-white shadow-xs'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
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
                            className="rounded-[18px] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] bg-[var(--bg-grouped)] overflow-hidden flex flex-col justify-between"
                          >
                            <div className="h-24 w-full overflow-hidden bg-[var(--bg-surface)] border-b border-[var(--border-hairline)]">
                              <img
                                src={
                                  sanitizeHttpUrl(entry.coverImageUrl) ||
                                  resolveCourseCoverUrl(entry.course, entry.skillTopic)
                                }
                                alt={entry.skillTopic}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                onError={(e) => {
                                  e.currentTarget.onerror = null;
                                  e.currentTarget.src = buildUniqueTopicCoverSvg(
                                    entry.skillTopic,
                                    entry.coverSourceName || entry.authorName
                                  );
                                }}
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
                                <h4 className="text-sm font-bold text-[var(--text-primary)] leading-snug">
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
                                  className="flex-1 min-h-[38px] px-3.5 py-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.985] cursor-pointer transition-all"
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
                                    className="min-h-[38px] w-[38px] rounded-full border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--status-err)] cursor-pointer transition-colors"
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
          {/* VIEW L: TWO-WAY VOICE LANGUAGE STUDIO                              */}
          {/* ------------------------------------------------------------------ */}
          {section === 'languages' && (
            <LanguageVoiceStudio
              language={language}
              bearerToken={bearerToken}
              targetRole={targetRole}
            />
          )}

          {/* ------------------------------------------------------------------ */}
          {/* VIEW D: QUICK PRACTICE / REVISION MODE                             */}
          {/* ------------------------------------------------------------------ */}
          {section === 'practice' && (
            <div className="max-w-2xl space-y-5 animate-evolys-enter">
              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-6 sm:p-8 space-y-5">
                <div className="flex items-start gap-4">
                  <EvolysEmblem mood="happy" size={56} />
                  <div className="space-y-1">
                    <h2 className="text-xl font-bold text-[var(--text-primary)]">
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
                    className="w-full min-h-[46px] px-6 py-3 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 active:scale-[0.985] cursor-pointer transition-all duration-150"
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
                    className="min-h-[44px] px-5 py-2.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold active:scale-[0.985] cursor-pointer transition-all duration-150"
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
                <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-5 space-y-1">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    {isEn ? 'Total Experience' : 'XP Accumulés'}
                  </p>
                  <p className="text-2xl font-bold font-mono-tabular text-[var(--status-warn)]">
                    {state.xpTotal} XP
                  </p>
                </div>
                <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-5 space-y-1">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    {isEn ? 'Daily Streak' : 'Série active'}
                  </p>
                  <p className="text-2xl font-bold font-mono-tabular text-amber-500">
                    {state.streakDays} {isEn ? 'day(s)' : 'jour(s)'}
                  </p>
                </div>
                <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-5 space-y-1">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    {isEn ? 'Active Skills' : 'Parcours suivis'}
                  </p>
                  <p className="text-2xl font-bold font-mono-tabular text-[var(--accent-text)]">
                    {state.courses.length}
                  </p>
                </div>
              </div>

              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[20px] p-5 space-y-3">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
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
                    className="min-h-[40px] px-4 py-2 rounded-full border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-300 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                  >
                    {isEn ? 'Reset Training Progress' : 'Réinitialiser ma progression'}
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleResetAllProgress()}
                      className="min-h-[38px] px-4 py-1.5 rounded-full bg-[var(--status-err)] text-white text-xs font-semibold cursor-pointer"
                    >
                      {isEn ? 'Confirm Reset' : 'Confirmer la réinitialisation'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="min-h-[38px] px-4 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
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
