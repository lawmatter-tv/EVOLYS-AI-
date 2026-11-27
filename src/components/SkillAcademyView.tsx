import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Crown,
  Dumbbell,
  Flame,
  GraduationCap,
  Heart,
  HelpCircle,
  Loader2,
  Lock,
  Menu,
  Play,
  Plus,
  RotateCcw,
  Star,
  Target,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  AcademyCourse,
  AcademyDayModule,
  AcademyInteractiveStep,
  AcademyQuizQuestion,
  AcademyState,
  AppLanguage,
  CvAnalysisResult,
} from '../types';
import {
  completeAcademyDayRequest,
  deleteAcademyCourseRequest,
  fetchAcademyStateRequest,
  generateAcademyCourseRequest,
  resetAcademyStateRequest,
} from '../utils/api';
import {
  isAcademySoundMuted,
  playErrorTone,
  playFanfare,
  playRevealSound,
  playSuccessChime,
  playTapSound,
  setAcademySoundMuted,
} from '../utils/soundFx';

interface SkillAcademyViewProps {
  language: AppLanguage;
  bearerToken: string | null;
  analysis?: CvAnalysisResult | null;
  targetRole?: string;
}

type QuizCheckStatus = 'none' | 'correct' | 'wrong';
type ArenaPhase = 'teaching' | 'quiz' | 'completed';
type AcademySection = 'learn' | 'courses' | 'practice' | 'progress';

const MAX_HEARTS = 5;
const GUEST_STORAGE_KEY = 'evolys_academy_guest_v1';

const PRESET_COMPETENCIES = [
  {
    id: 'excel',
    labelFr: 'Excel & Analyse de données',
    labelEn: 'Excel & Data Analysis',
    catFr: 'Bureautique & Pilotage',
    catEn: 'Spreadsheets & Analytics',
    color: '#16a34a',
  },
  {
    id: 'design',
    labelFr: 'Design graphique & UI',
    labelEn: 'Graphic & UI Design',
    catFr: 'Création visuelle',
    catEn: 'Visual Design',
    color: '#0284c7',
  },
  {
    id: 'speaking',
    labelFr: 'Prise de parole & Pitch',
    labelEn: 'Public Speaking & Pitch',
    catFr: 'Communication',
    catEn: 'Communication',
    color: '#d97706',
  },
  {
    id: 'video',
    labelFr: 'Montage vidéo & Contenu',
    labelEn: 'Video Editing & Content',
    catFr: 'Média & Storytelling',
    catEn: 'Media & Storytelling',
    color: '#9333ea',
  },
  {
    id: 'code',
    labelFr: 'Programmation & Automatisation',
    labelEn: 'Programming & Automation',
    catFr: 'Tech & Développement',
    catEn: 'Tech & Engineering',
    color: '#0f766e',
  },
  {
    id: 'marketing',
    labelFr: 'Marketing digital & Vente',
    labelEn: 'Digital Marketing & Sales',
    catFr: 'Croissance & Business',
    catEn: 'Growth & Business',
    color: '#e11d48',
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

const CoachAvatarSvg: React.FC<{ mood?: 'guide' | 'happy' | 'retry'; size?: number }> = ({
  mood = 'guide',
  size = 56,
}) => {
  const accentFill = mood === 'retry' ? '#ef4444' : '#58CC02';
  const darkFill = mood === 'retry' ? '#b91c1c' : '#46A302';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="32" cy="34" r="24" fill={accentFill} />
      <path d="M12 36c0 12 9 20 20 20s20-8 20-20H12z" fill={darkFill} opacity="0.28" />
      <circle cx="24" cy="29" r="6.5" fill="#ffffff" />
      <circle cx="40" cy="29" r="6.5" fill="#ffffff" />
      <circle cx="25" cy="29" r="3.2" fill="#1e293b" />
      <circle cx="41" cy="29" r="3.2" fill="#1e293b" />
      <polygon points="32,33 28.5,38 35.5,38" fill="#fbbf24" />
      {mood === 'happy' && (
        <path
          d="M24 43c2.5 3.2 5.5 4.5 8 4.5s5.5-1.3 8-4.5"
          stroke="#ffffff"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      )}
      {mood === 'retry' && (
        <path
          d="M26 45c2-1.8 4-2.5 6-2.5s4 .7 6 2.5"
          stroke="#ffffff"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      )}
      <path
        d="M18 17l7-5 7 4 7-4 7 5"
        stroke={darkFill}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

const StepVisualIllustration: React.FC<{
  visualType: AcademyInteractiveStep['visualType'];
}> = ({ visualType }) => {
  if (visualType === 'checklist') {
    return (
      <svg viewBox="0 0 88 88" className="w-14 h-14 shrink-0" aria-hidden="true">
        <rect x="8" y="8" width="72" height="72" rx="18" fill="var(--accent-soft)" />
        <rect x="22" y="24" width="44" height="10" rx="5" fill="#58CC02" opacity="0.9" />
        <rect x="22" y="40" width="36" height="8" rx="4" fill="#58CC02" opacity="0.55" />
        <rect x="22" y="54" width="40" height="8" rx="4" fill="#58CC02" opacity="0.35" />
        <circle cx="66" cy="64" r="10" fill="#1CB0F6" />
        <path d="M62 64l3 3 5-6" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      </svg>
    );
  }
  if (visualType === 'example' || visualType === 'comparison') {
    return (
      <svg viewBox="0 0 88 88" className="w-14 h-14 shrink-0" aria-hidden="true">
        <rect x="8" y="8" width="72" height="72" rx="18" fill="var(--accent-soft)" />
        <rect x="18" y="26" width="22" height="38" rx="6" fill="#94a3b8" opacity="0.45" />
        <rect x="48" y="18" width="22" height="46" rx="6" fill="#58CC02" />
        <path d="M25 46l8 8m0-8l-8 8" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M54 41l4 4 7-8" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      </svg>
    );
  }
  if (visualType === 'scenario' || visualType === 'pitch') {
    return (
      <svg viewBox="0 0 88 88" className="w-14 h-14 shrink-0" aria-hidden="true">
        <rect x="8" y="8" width="72" height="72" rx="18" fill="var(--accent-soft)" />
        <circle cx="34" cy="36" r="12" fill="#1CB0F6" opacity="0.9" />
        <path d="M18 64c2-9 9-14 16-14s14 5 16 14" fill="#1CB0F6" opacity="0.55" />
        <rect x="48" y="22" width="26" height="18" rx="6" fill="#58CC02" />
        <circle cx="56" cy="31" r="2" fill="#fff" />
        <circle cx="62" cy="31" r="2" fill="#fff" />
        <circle cx="68" cy="31" r="2" fill="#fff" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 88 88" className="w-14 h-14 shrink-0" aria-hidden="true">
      <rect x="8" y="8" width="72" height="72" rx="18" fill="var(--accent-soft)" />
      <circle cx="44" cy="36" r="14" fill="#58CC02" />
      <rect x="36" y="54" width="16" height="5" rx="2.5" fill="#58CC02" opacity="0.7" />
      <rect x="39" y="62" width="10" height="4" rx="2" fill="#58CC02" opacity="0.5" />
      <path d="M39 36l4 4 7-8" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" />
    </svg>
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
  { x: '-140px', y: '-80px', bg: '#58CC02', delay: '0ms' },
  { x: '-90px', y: '-120px', bg: '#1CB0F6', delay: '60ms' },
  { x: '-35px', y: '-135px', bg: '#FF9600', delay: '110ms' },
  { x: '35px', y: '-135px', bg: '#58CC02', delay: '40ms' },
  { x: '95px', y: '-115px', bg: '#FACC15', delay: '90ms' },
  { x: '145px', y: '-75px', bg: '#1CB0F6', delay: '130ms' },
  { x: '-110px', y: '-40px', bg: '#F43F5E', delay: '80ms' },
  { x: '115px', y: '-35px', bg: '#FACC15', delay: '150ms' },
];

export const SkillAcademyView: React.FC<SkillAcademyViewProps> = ({
  language,
  bearerToken,
  analysis,
  targetRole,
}) => {
  const isEn = language === 'en';
  const [state, setState] = useState<AcademyState>({ xpTotal: 0, streakDays: 0, courses: [] });
  const [isGuestMode, setIsGuestMode] = useState<boolean>(!bearerToken);
  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Navigation inside Formation (Lingo Sidebar + Mobile Slide-out Drawer)
  const [section, setSection] = useState<AcademySection>('learn');
  const [showCreator, setShowCreator] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Course creation state
  const [skillTopic, setSkillTopic] = useState('');
  const [learningGoal, setLearningGoal] = useState('');
  const [level, setLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('beginner');
  const [generating, setGenerating] = useState(false);
  const [genStage, setGenStage] = useState<0 | 1 | 2>(0);
  const [error, setError] = useState<string | null>(null);

  // Sound & Confirmation state
  const [soundMuted, setSoundMuted] = useState<boolean>(() => isAcademySoundMuted());
  const [confirmReset, setConfirmReset] = useState(false);
  const [deletingCourseId, setDeletingCourseId] = useState<string | null>(null);

  // Focused Lesson / Practice Arena state
  const [arenaDayNum, setArenaDayNum] = useState<number | null>(null);
  const [practiceQuestions, setPracticeQuestions] = useState<AcademyQuizQuestion[] | null>(null);
  const [arenaPhase, setArenaPhase] = useState<ArenaPhase>('teaching');
  const [teachIndex, setTeachIndex] = useState(0);
  const [revealedSteps, setRevealedSteps] = useState<Record<string, boolean>>({});
  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | undefined>(undefined);
  const [quizStatus, setQuizStatus] = useState<QuizCheckStatus>('none');
  const [hearts, setHearts] = useState<number>(MAX_HEARTS);
  const [firstTryCorrectCount, setFirstTryCorrectCount] = useState<number>(0);
  const [hadMistakeOnCurrentQ, setHadMistakeOnCurrentQ] = useState<boolean>(false);
  const [completing, setCompleting] = useState(false);
  const [lastGainedXp, setLastGainedXp] = useState<number>(0);
  const [completionError, setCompletionError] = useState<string | null>(null);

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
    setLoading(true);
    fetchAcademyStateRequest(bearerToken)
      .then((res) => {
        if (!mounted) return;
        if (res.guest) {
          setIsGuestMode(true);
          const local = readGuestAcademyState();
          setState(local);
          if (local.courses.length > 0) {
            setActiveCourseId((prev) => prev || local.courses[0].id);
            setShowCreator(false);
          } else {
            setShowCreator(true);
          }
        } else {
          setIsGuestMode(false);
          setState(res.state);
          if (res.state.courses.length > 0) {
            setActiveCourseId((prev) => prev || res.state.courses[0].id);
            setShowCreator(false);
          } else {
            setShowCreator(true);
          }
        }
      })
      .catch(() => {
        if (!mounted) return;
        setIsGuestMode(true);
        const local = readGuestAcademyState();
        setState(local);
        if (local.courses.length > 0) {
          setActiveCourseId((prev) => prev || local.courses[0].id);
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
  }, [bearerToken]);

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

  const handleGenerateCourse = async (e?: React.FormEvent, topicOverride?: string) => {
    if (e) e.preventDefault();
    const cleanTopic = (topicOverride ?? skillTopic).trim();
    if (!cleanTopic) {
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
    try {
      const res = await generateAcademyCourseRequest(bearerToken, {
        skillTopic: cleanTopic,
        level,
        goal: learningGoal.trim() || undefined,
        language,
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
          return nextState;
        });
      } else {
        setState(res.state);
      }
      setActiveCourseId(res.course.id);
      setSection('learn');
      setShowCreator(false);
      setSkillTopic('');
      setLearningGoal('');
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

  const handleDeleteCourse = async (courseId: string) => {
    playTapSound();
    setDeletingCourseId(courseId);
    try {
      if (isGuestMode) {
        setState((prev) => {
          const nextCourses = prev.courses.filter((c) => c.id !== courseId);
          const nextState = { ...prev, courses: nextCourses };
          writeGuestAcademyState(nextState);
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
      setState(emptyState);
    } else {
      const res = await resetAcademyStateRequest(bearerToken);
      setState(res.state);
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
    setQuizStatus('none');
    setHearts(MAX_HEARTS);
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
    setQuizStatus('none');
    setHearts(MAX_HEARTS);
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
          return nextState;
        });
        setLastGainedXp(gainedXp);
      } else {
        const res = await completeAcademyDayRequest(bearerToken, {
          courseId: activeCourse.id,
          day: activeDayModule.day,
        });
        if (res.state) setState(res.state);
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
  }, [practiceQuestions, activeCourse, activeDayModule, bearerToken, isGuestMode, isEn]);

  const handleQuizPrimaryAction = useCallback(() => {
    if (!currentQuestion) return;

    if (quizStatus === 'wrong') {
      playTapSound();
      setQuizStatus('none');
      setSelectedOption(undefined);
      return;
    }

    if (quizStatus === 'correct') {
      playTapSound();
      if (quizIndex + 1 >= activeQuestions.length) {
        void finishLessonAndSync();
      } else {
        setQuizIndex((prev) => prev + 1);
        setSelectedOption(undefined);
        setQuizStatus('none');
        setHadMistakeOnCurrentQ(false);
      }
      return;
    }

    if (selectedOption === undefined) return;
    if (selectedOption === currentQuestion.correctIndex) {
      playSuccessChime();
      setQuizStatus('correct');
      if (!hadMistakeOnCurrentQ) {
        setFirstTryCorrectCount((c) => c + 1);
      }
    } else {
      playErrorTone();
      setQuizStatus('wrong');
      setHadMistakeOnCurrentQ(true);
      setHearts((h) => Math.max(0, h - 1));
    }
  }, [
    currentQuestion,
    quizStatus,
    quizIndex,
    activeQuestions.length,
    finishLessonAndSync,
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
        if (
          quizStatus === 'none' &&
          Number.isInteger(num) &&
          num >= 1 &&
          num <= currentQuestion.options.length
        ) {
          e.preventDefault();
          playTapSound();
          setSelectedOption(num - 1);
          return;
        }
        if (e.key === 'Enter') {
          if (quizStatus === 'none' && selectedOption === undefined) return;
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
    selectedOption,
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
      if (type === 'scenario') return 'Workplace Scenario';
      if (type === 'error_spotting') return 'Spot the Mistake';
      if (type === 'best_step') return 'Choose the Best Step';
      if (type === 'true_false') return 'True or False';
      return 'Competency Check';
    }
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
      <div className="fixed inset-0 z-50 bg-[var(--bg-surface)] text-[var(--text-primary)] flex flex-col">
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
              className="h-full rounded-full bg-[#58CC02] transition-all duration-300 relative"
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
              {soundMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[#58CC02]" />}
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

        <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-8 flex flex-col">
          <div className="w-full max-w-2xl mx-auto my-auto space-y-6">
            {arenaPhase === 'teaching' && activeDayModule && currentTeachCard && (
              <div className="space-y-6 animate-evolys-enter">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#58CC02]">
                    {isEn ? `Lesson ${activeDayModule.day}` : `Leçon ${activeDayModule.day}`} ·{' '}
                    {teachIndex + 1}/{teachingCards.length} · {activeDayModule.durationLabel}
                  </p>
                  <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] leading-snug">
                    {activeDayModule.title}
                  </h1>
                </div>

                <div className="flex items-start gap-3 sm:gap-4">
                  <CoachAvatarSvg mood="guide" size={56} />
                  <div className="relative flex-1 px-4 py-3.5 rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--bg-grouped)] text-sm text-[var(--text-primary)] leading-relaxed">
                    <p className="font-bold mb-1 text-[var(--text-primary)]">{currentTeachCard.title}</p>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] whitespace-pre-line">
                      {currentTeachCard.body}
                    </p>
                  </div>
                </div>

                <div className="p-5 rounded-2xl border-2 border-b-4 border-[var(--border-strong)] bg-[var(--bg-surface)] space-y-4">
                  <div className="flex items-center gap-4">
                    <StepVisualIllustration visualType={currentTeachCard.visualType} />
                    <div className="space-y-1 min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[var(--text-secondary)]">
                        {isEn ? 'Coach Reflection Cue' : 'Réflexe à vérifier'}
                      </p>
                      <p className="text-sm font-bold text-[var(--text-primary)]">
                        {currentTeachCard.promptQuestion}
                      </p>
                    </div>
                  </div>

                  {currentTeachCard.revealAnswer && (
                    <div>
                      {!revealedSteps[currentTeachCard.id] ? (
                        <button
                          type="button"
                          onClick={() => {
                            playRevealSound();
                            setRevealedSteps((p) => ({ ...p, [currentTeachCard.id]: true }));
                          }}
                          className="min-h-[42px] px-4 py-2 rounded-xl border-2 border-b-4 border-[#1CB0F6] bg-[#DDF4FF] dark:bg-sky-950/60 text-[#1899D6] dark:text-sky-300 text-xs font-bold active:border-b-2 cursor-pointer transition-all"
                        >
                          {isEn ? 'Reveal Coach Solution' : 'Révéler la réponse du coach'}
                        </button>
                      ) : (
                        <div className="p-3.5 rounded-xl border-2 border-[#58CC02] bg-[#D7FFB8] dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 text-xs sm:text-sm font-semibold leading-relaxed">
                          {currentTeachCard.revealAnswer}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {arenaPhase === 'quiz' && currentQuestion && (
              <div className="space-y-6 animate-evolys-enter">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                    <span>
                      {quizTypeLabel(currentQuestion.type)} · {isEn ? 'Challenge' : 'Défi'} {quizIndex + 1}/
                      {activeQuestions.length}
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
                  <CoachAvatarSvg
                    mood={quizStatus === 'correct' ? 'happy' : quizStatus === 'wrong' ? 'retry' : 'guide'}
                    size={48}
                  />
                  <div className="px-4 py-2.5 rounded-2xl border-2 border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-xs sm:text-sm text-[var(--text-secondary)]">
                    {quizStatus === 'none'
                      ? isEn
                        ? 'Select the best answer card (or press keys 1–4), then click Check.'
                        : 'Choisis la meilleure carte réponse (ou touche 1–4), puis clique sur Vérifier.'
                      : quizStatus === 'wrong'
                        ? isEn
                          ? 'Not quite! Read the hint below and try another choice.'
                          : 'Pas tout à fait ! Lis l’indice ci-dessous et réessaie.'
                        : isEn
                          ? 'Spot on! Ready for the next challenge.'
                          : 'Bien joué ! Passe à l’étape suivante.'}
                  </div>
                </div>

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
                        'border-[#1CB0F6] bg-[#DDF4FF] dark:bg-sky-950/60 text-[#1899D6] dark:text-sky-200';
                      badgeClasses = 'border-[#1CB0F6] text-[#1899D6] dark:text-sky-300';
                    } else if (isCorrectVisual) {
                      cardClasses =
                        'border-[#58CC02] bg-[#D7FFB8] dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200';
                      badgeClasses = 'border-[#58CC02] text-[#46A302] dark:text-emerald-300';
                    } else if (isWrongVisual) {
                      cardClasses =
                        'border-[#EA2B2B] bg-[#FFDFE0] dark:bg-rose-950/60 text-rose-900 dark:text-rose-200';
                      badgeClasses = 'border-[#EA2B2B] text-[#EA2B2B] dark:text-rose-300';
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
                        className={`w-full min-h-[58px] p-4 rounded-2xl border-2 border-b-4 text-left flex items-center justify-between gap-3 transition-all ${
                          isDisabled ? 'cursor-default' : 'cursor-pointer active:border-b-2 active:translate-y-[1px]'
                        } ${cardClasses}`}
                      >
                        <span className="text-xs sm:text-sm font-semibold leading-snug flex-1">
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
                        transition: `transform 600ms cubic-bezier(0.16,1,0.3,1) ${c.delay}`,
                      }}
                    />
                  ))}
                </div>

                <div className="flex flex-col items-center gap-3">
                  <div className="w-20 h-20 rounded-3xl bg-[#FFF5D6] dark:bg-amber-950/50 border-2 border-b-4 border-amber-400 flex items-center justify-center">
                    <Trophy className="w-10 h-10 text-amber-500" />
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
                  <div className="rounded-2xl bg-[#FF9600] p-0.5 border-2 border-[#FF9600]">
                    <div className="py-1.5 text-center text-white font-bold text-xs uppercase tracking-wider">
                      {isEn ? 'Total XP' : 'Points XP'}
                    </div>
                    <div className="rounded-xl bg-[var(--bg-surface)] py-5 px-4 flex items-center justify-center gap-2 text-xl font-extrabold text-[#FF9600] font-mono-tabular">
                      <Zap className="w-6 h-6 fill-[#FF9600]" />
                      {completing
                        ? '...'
                        : lastGainedXp > 0
                          ? `+${lastGainedXp} XP`
                          : isEn
                            ? 'Reviewed'
                            : 'Révisé'}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#58CC02] p-0.5 border-2 border-[#58CC02]">
                    <div className="py-1.5 text-center text-white font-bold text-xs uppercase tracking-wider">
                      {isEn ? 'Accuracy & Hearts' : 'Précision & Cœurs'}
                    </div>
                    <div className="rounded-xl bg-[var(--bg-surface)] py-5 px-4 flex items-center justify-center gap-3 text-xl font-extrabold text-[#58CC02] font-mono-tabular">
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
                    <p className="text-xs font-bold text-[#46A302] dark:text-emerald-400">
                      {isEn ? 'Takeaway & Next Action' : 'À retenir & Action concrète'}
                    </p>
                    <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed">
                      {activeDayModule.recap || activeDayModule.practicalExercise}
                    </p>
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
          className={`w-full border-t-2 transition-colors shrink-0 ${
            arenaPhase === 'quiz' && quizStatus === 'correct'
              ? 'bg-[#D7FFB8] dark:bg-emerald-950/90 border-emerald-300 dark:border-emerald-800'
              : arenaPhase === 'quiz' && quizStatus === 'wrong'
                ? 'bg-[#FFDFE0] dark:bg-rose-950/90 border-rose-300 dark:border-rose-800'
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
                        ? 'Read the concept card, then press Continue.'
                        : 'Parcours les cartes puis lance les défis.'}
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
                <div className="flex items-start gap-3 text-emerald-700 dark:text-emerald-300">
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
                <div className="flex items-start gap-3 text-rose-700 dark:text-rose-300">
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
                  className="w-full sm:w-auto min-w-[160px] min-h-[48px] px-6 py-3 rounded-xl border-b-4 border-[#46A302] bg-[#58CC02] hover:bg-[#52BF02] text-white font-extrabold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 active:border-b-0 active:translate-y-[2px] cursor-pointer transition-all"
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
                  disabled={quizStatus === 'none' && selectedOption === undefined}
                  onClick={handleQuizPrimaryAction}
                  className={`w-full sm:w-auto min-w-[160px] min-h-[48px] px-7 py-3 rounded-xl font-extrabold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-all ${
                    quizStatus === 'wrong'
                      ? 'bg-[#EA2B2B] hover:bg-[#d82323] border-b-4 border-[#B91C1C] text-white active:border-b-0 active:translate-y-[2px] cursor-pointer'
                      : quizStatus === 'correct'
                        ? 'bg-[#58CC02] hover:bg-[#52BF02] border-b-4 border-[#46A302] text-white active:border-b-0 active:translate-y-[2px] cursor-pointer'
                        : selectedOption === undefined
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-b-4 border-slate-300 dark:border-slate-700 cursor-not-allowed'
                          : 'bg-[#58CC02] hover:bg-[#52BF02] border-b-4 border-[#46A302] text-white active:border-b-0 active:translate-y-[2px] cursor-pointer'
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
                  className="w-full sm:w-auto min-w-[190px] min-h-[48px] px-7 py-3 rounded-xl border-b-4 border-[#46A302] bg-[#58CC02] hover:bg-[#52BF02] text-white font-extrabold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 active:border-b-0 active:translate-y-[2px] cursor-pointer transition-all"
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
        <Loader2 className="w-7 h-7 animate-spin text-[#58CC02]" />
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
    { id: 'practice', label: isEn ? 'Quick Practice' : 'Révision rapide', icon: Dumbbell },
    { id: 'progress', label: isEn ? 'Progress' : 'Progrès', icon: BarChart3 },
  ];

  const showOnboardingScreen = section === 'learn' && (showCreator || !activeCourse);

  const renderSidebarContent = (onSelectDone?: () => void) => (
    <div className="flex flex-col h-full justify-between gap-6">
      <div className="space-y-4">
        <div className="flex items-center gap-2.5 px-2">
          <div className="w-9 h-9 rounded-xl bg-[#58CC02] border-b-4 border-[#46A302] flex items-center justify-center text-white shrink-0">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-[var(--text-primary)] truncate">
              {isEn ? 'Skill Academy' : 'Formation'}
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
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border-2 text-xs sm:text-sm font-extrabold flex items-center gap-3 cursor-pointer transition-all ${
                  active
                    ? 'border-[#1CB0F6] bg-[#DDF4FF] dark:bg-sky-950/60 text-[#1899D6] dark:text-sky-300'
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
          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border-2 border-b-4 border-[#46A302] bg-[#58CC02] hover:bg-[#52BF02] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 active:border-b-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{isEn ? 'New Competency' : 'Nouvelle compétence'}</span>
        </button>
      </div>

      {/* Bottom Preferences: Sound Toggle only (zero login control) */}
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
            <Volume2 className="w-4 h-4 text-[#58CC02]" />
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
      {/* Compact Mobile Header (matches Lingo mobile header + drawer trigger) */}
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
            <Zap className="w-4 h-4 text-[#FF9600] fill-[#FF9600]" />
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
        {/* Desktop Left Sidebar (~240px wide, Lingo style) */}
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
                  ? 'Adaptive Competency Training · Start learning immediately'
                  : 'Formation interactive par compétences · Démarre sans contrainte'}
            </p>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 text-sm font-extrabold font-mono-tabular text-[var(--text-primary)]">
                <Flame className="w-4 h-4 text-amber-500 fill-amber-500" />
                <span>
                  {state.streakDays} {isEn ? 'd' : 'j'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-sm font-extrabold font-mono-tabular text-[var(--text-primary)]">
                <Zap className="w-4 h-4 text-[#FF9600] fill-[#FF9600]" />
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
                    <CoachAvatarSvg mood="guide" size={60} />
                    <div className="space-y-1">
                      <h2 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] leading-tight">
                        {isEn
                          ? 'What skill do you want to master?'
                          : 'Quelle compétence veux-tu maîtriser ?'}
                      </h2>
                      <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                        {isEn
                          ? 'State any practical skill and your level. AI builds a progressive path with interactive lessons and real-case challenges.'
                          : 'Saisis n’importe quelle compétence pratique et ton niveau. L’IA génère ton parcours progressif avec leçons guidées et défis quiz.'}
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
                  <div className="p-6 rounded-2xl border-2 border-[#58CC02]/40 bg-[#D7FFB8]/30 dark:bg-emerald-950/30 space-y-4">
                    <div className="flex items-center gap-3">
                      <Loader2 className="w-6 h-6 animate-spin text-[#58CC02] shrink-0" />
                      <div>
                        <p className="text-sm font-extrabold text-[var(--text-primary)]">
                          {isEn
                            ? 'Building your personalized learning path...'
                            : 'Création de ton parcours personnalisé en cours...'}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {isEn
                            ? 'Tailoring units, practical drills, and competency checks.'
                            : 'Adaptation aux objectifs, exemples réels et défis interactifs.'}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2.5 pt-1">
                      {[
                        isEn
                          ? '1. Analyzing competency & profile context'
                          : '1. Analyse de la compétence & de ton profil',
                        isEn
                          ? '2. Organizing progressive units & lessons'
                          : '2. Organisation des unités & leçons progressives',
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
                                  ? 'bg-[#58CC02] text-white'
                                  : active
                                    ? 'bg-[#1CB0F6] text-white'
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
                        className="w-full min-h-[48px] px-4 py-2.5 text-sm font-medium bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[#58CC02] rounded-2xl"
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
                                className={`min-h-[42px] px-2 py-2 rounded-xl border-2 border-b-4 text-xs font-bold cursor-pointer transition-all ${
                                  selected
                                    ? 'border-[#1CB0F6] bg-[#DDF4FF] dark:bg-sky-950/60 text-[#1899D6] dark:text-sky-300'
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
                          className="w-full min-h-[44px] px-3.5 py-2 text-xs sm:text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-hairline)] focus:border-[#58CC02] rounded-xl"
                        />
                      </div>
                    </div>

                    {error && (
                      <div
                        role="alert"
                        className="p-3.5 rounded-2xl border-2 border-rose-400 bg-[#FFDFE0] dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 text-xs sm:text-sm font-semibold flex items-center gap-2"
                      >
                        <XCircle className="w-4 h-4 shrink-0" />
                        <span>{error}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="w-full min-h-[50px] px-6 py-3 rounded-2xl border-b-4 border-[#46A302] bg-[#58CC02] hover:bg-[#52BF02] text-white font-extrabold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 active:border-b-0 active:translate-y-[2px] cursor-pointer transition-all"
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
                    ? 'Or choose a popular competency to start immediately:'
                    : 'Ou clique sur une compétence populaire pour démarrer :'}
                </p>

                {cvSuggestedSkills.length > 0 && (
                  <div className="flex flex-wrap gap-2 pb-1">
                    {cvSuggestedSkills.map((sk) => (
                      <button
                        key={sk}
                        type="button"
                        disabled={generating}
                        onClick={() => void handleGenerateCourse(undefined, sk)}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl border-2 border-b-4 border-[#58CC02]/60 bg-[#D7FFB8]/40 dark:bg-emerald-950/40 text-xs font-bold text-[var(--text-primary)] hover:border-[#58CC02] cursor-pointer transition-all"
                      >
                        {isEn ? 'Recommended from CV:' : 'Conseillé pour ton CV :'} {sk}
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {PRESET_COMPETENCIES.map((preset) => {
                    const title = isEn ? preset.labelEn : preset.labelFr;
                    const cat = isEn ? preset.catEn : preset.catFr;
                    const isSelected = skillTopic.trim().toLowerCase() === title.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={generating}
                        onClick={() => {
                          playTapSound();
                          setSkillTopic(title);
                        }}
                        className={`p-4 rounded-2xl border-2 border-b-4 text-left flex items-center justify-between gap-3 transition-all cursor-pointer active:border-b-2 ${
                          isSelected
                            ? 'border-[#1CB0F6] bg-[#DDF4FF] dark:bg-sky-950/60'
                            : 'border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-grouped)]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-extrabold text-sm shrink-0"
                            style={{ backgroundColor: preset.color }}
                          >
                            {title.charAt(0).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate">
                              {title}
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)] truncate">{cat}</p>
                          </div>
                        </div>
                        {isSelected && (
                          <span className="w-6 h-6 rounded-md bg-[#1CB0F6] text-white flex items-center justify-center shrink-0">
                            <Check className="w-4 h-4 stroke-[3]" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ------------------------------------------------------------------ */}
          {/* VIEW B: LEARNING PATH (UNITS + 8-STEP WINDING NODES + SIDE RAIL)   */}
          {/* ------------------------------------------------------------------ */}
          {section === 'learn' && !showOnboardingScreen && activeCourse && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
              <div className="xl:col-span-8 space-y-10">
                {units.map((unit) => {
                  const firstOpenInUnit = unit.days.find((d) => !d.completed) || unit.days[0];
                  return (
                    <section key={unit.unitOrder} className="space-y-6">
                      <div className="w-full rounded-2xl bg-[#58CC02] border-b-4 border-[#46A302] p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
                            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border-2 border-white/40 border-b-4 text-white text-xs font-extrabold uppercase tracking-wide inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer active:border-b-2"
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
                                <div className="mb-2 px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] text-[#58CC02] font-extrabold text-xs uppercase tracking-wider shadow-sm animate-bounce relative z-10">
                                  {isEn ? 'Start' : 'Démarrer'}
                                  <div className="w-2.5 h-2.5 bg-[var(--bg-surface)] border-r-2 border-b-2 border-[var(--border-strong)] rotate-45 absolute -bottom-[7px] left-1/2 -translate-x-1/2" />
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
                                      stroke="#58CC02"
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
                                  className={`w-[70px] h-[70px] rounded-full flex items-center justify-center transition-all relative ${
                                    !isUnlocked
                                      ? 'bg-[var(--bg-elevated)] border-b-[6px] border-[var(--border-strong)] text-[var(--text-tertiary)] opacity-75 cursor-not-allowed'
                                      : 'bg-[#58CC02] hover:bg-[#52BF02] border-b-[6px] border-[#46A302] text-white cursor-pointer active:border-b-0 active:translate-y-1 shadow-md'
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
                    ? 'Practice curriculum generated by EVOLYS AI as an adaptive training guide — does not replace formal accreditation.'
                    : 'Parcours d’entraînement généré par l’IA EVOLYS pour la pratique quotidienne (guide pédagogique sans valeur de diplôme officiel).'}
                </p>
              </div>

              <aside className="xl:col-span-4 xl:sticky xl:top-20 space-y-4">
                <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-2xl p-5 space-y-4">
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-[var(--text-secondary)]">
                      {levelBadgeLabel(activeCourse.level)}
                      {activeCourse.estimatedDuration ? ` · ${activeCourse.estimatedDuration}` : ''}
                    </p>
                    <h2 className="text-lg font-extrabold text-[var(--text-primary)] leading-snug">
                      {activeCourse.skillTopic}
                    </h2>
                    {activeCourse.goal && (
                      <p className="text-xs text-[#1899D6] dark:text-sky-300 font-semibold flex items-center gap-1.5">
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
                      <span className="font-mono-tabular text-[#58CC02]">
                        {completedCount}/{activeCourse.days.length} {isEn ? 'lessons' : 'leçons'}
                      </span>
                    </div>
                    <div className="h-3 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#58CC02] transition-all duration-300"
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
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border-b-4 border-[#46A302] bg-[#58CC02] hover:bg-[#52BF02] text-white font-extrabold text-xs uppercase tracking-wide inline-flex items-center justify-center gap-2 active:border-b-0 active:translate-y-[2px] cursor-pointer transition-all"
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
                </div>

                {Array.isArray(activeCourse.masteryChecklist) && activeCourse.masteryChecklist.length > 0 && (
                  <div className="bg-[var(--bg-surface)] border-2 border-[var(--border-hairline)] rounded-2xl p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <Award className="w-4 h-4 text-[#58CC02]" />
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
                                  ? 'bg-[#58CC02] text-white'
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
                    <HelpCircle className="w-4 h-4 text-[#1CB0F6]" />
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
          {/* VIEW C: MY SKILLS / COMPETENCY CARD GRID (Lingo /courses pattern)  */}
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
                  className="min-h-[42px] px-4 py-2 rounded-xl border-b-4 border-[#46A302] bg-[#58CC02] hover:bg-[#52BF02] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isEn ? 'Add Skill' : 'Ajouter une compétence'}</span>
                </button>
              </div>

              {state.courses.length === 0 ? (
                <div className="bg-[var(--bg-surface)] border-2 border-[var(--border-hairline)] rounded-2xl p-8 text-center space-y-3">
                  <GraduationCap className="w-9 h-9 text-[#58CC02] mx-auto" />
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    {isEn ? 'No saved competencies yet' : 'Aucune compétence enregistrée pour le moment'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSection('learn');
                      setShowCreator(true);
                    }}
                    className="min-h-[42px] px-5 py-2 rounded-xl border-b-4 border-[#46A302] bg-[#58CC02] text-white text-xs font-extrabold cursor-pointer"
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
                        className={`p-5 rounded-2xl border-2 border-b-4 flex flex-col justify-between gap-4 transition-all ${
                          isSelected
                            ? 'border-[#58CC02] bg-[var(--bg-surface)]'
                            : 'border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-grouped)]'
                        }`}
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-bold text-[var(--text-secondary)]">
                              {levelBadgeLabel(course.level)}
                            </span>
                            {isSelected && (
                              <span className="w-6 h-6 rounded-md bg-[#58CC02] text-white flex items-center justify-center shrink-0">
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
                              <span className="text-[#58CC02]">{pct}%</span>
                            </div>
                            <div className="h-2.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                              <div className="h-full rounded-full bg-[#58CC02]" style={{ width: `${pct}%` }} />
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                playTapSound();
                                setActiveCourseId(course.id);
                                setSection('learn');
                                setShowCreator(false);
                              }}
                              className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border-b-4 border-[#46A302] bg-[#58CC02] hover:bg-[#52BF02] text-white text-xs font-extrabold cursor-pointer"
                            >
                              {isSelected
                                ? isEn
                                  ? 'Open Path'
                                  : 'Ouvrir le parcours'
                                : isEn
                                  ? 'Select'
                                  : 'Choisir'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingCourseId === course.id}
                              onClick={() => void handleDeleteCourse(course.id)}
                              aria-label={isEn ? 'Remove skill' : 'Supprimer ce parcours'}
                              className="min-h-[40px] w-10 rounded-xl border-2 border-[var(--border-hairline)] hover:border-rose-400 hover:text-rose-500 flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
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
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ------------------------------------------------------------------ */}
          {/* VIEW D: QUICK PRACTICE / REVISION MODE                             */}
          {/* ------------------------------------------------------------------ */}
          {section === 'practice' && (
            <div className="max-w-2xl space-y-5 animate-evolys-enter">
              <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-6 sm:p-8 space-y-5">
                <div className="flex items-start gap-4">
                  <CoachAvatarSvg mood="happy" size={58} />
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
                    className="w-full min-h-[48px] px-6 py-3 rounded-2xl border-b-4 border-[#46A302] bg-[#58CC02] hover:bg-[#52BF02] text-white font-extrabold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 cursor-pointer"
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
                    className="min-h-[44px] px-5 py-2.5 rounded-xl border-b-4 border-[#46A302] bg-[#58CC02] text-white text-xs font-extrabold cursor-pointer"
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
                  <p className="text-2xl font-extrabold font-mono-tabular text-[#FF9600]">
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
                  <p className="text-2xl font-extrabold font-mono-tabular text-[#58CC02]">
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
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#EA2B2B] text-white text-xs font-extrabold cursor-pointer"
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
