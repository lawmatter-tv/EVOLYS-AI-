import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Eye,
  Flame,
  GraduationCap,
  Loader2,
  Lock,
  Play,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import {
  AcademyCourse,
  AcademyInteractiveStep,
  AcademyState,
  AppLanguage,
  CvAnalysisResult,
} from '../types';
import {
  completeAcademyDayRequest,
  fetchAcademyStateRequest,
  generateAcademyCourseRequest,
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

const StepVisualIllustration: React.FC<{
  visualType: AcademyInteractiveStep['visualType'];
}> = ({ visualType }) => {
  if (visualType === 'checklist') {
    return (
      <svg viewBox="0 0 88 88" className="w-16 h-16 shrink-0" aria-hidden="true">
        <rect x="8" y="8" width="72" height="72" rx="18" fill="var(--accent-soft)" />
        <rect x="22" y="24" width="44" height="10" rx="5" fill="var(--accent)" opacity="0.9" />
        <rect x="22" y="40" width="36" height="8" rx="4" fill="var(--accent)" opacity="0.55" />
        <rect x="22" y="54" width="40" height="8" rx="4" fill="var(--accent)" opacity="0.35" />
        <circle cx="66" cy="64" r="10" fill="#10b981" />
        <path d="M62 64l3 3 5-6" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      </svg>
    );
  }
  if (visualType === 'comparison') {
    return (
      <svg viewBox="0 0 88 88" className="w-16 h-16 shrink-0" aria-hidden="true">
        <rect x="8" y="8" width="72" height="72" rx="18" fill="var(--accent-soft)" />
        <rect x="18" y="24" width="22" height="40" rx="6" fill="#94a3b8" opacity="0.45" />
        <rect x="48" y="18" width="22" height="46" rx="6" fill="var(--accent)" />
        <path d="M25 46l8 8m0-8l-8 8" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M54 41l4 4 7-8" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      </svg>
    );
  }
  if (visualType === 'scenario') {
    return (
      <svg viewBox="0 0 88 88" className="w-16 h-16 shrink-0" aria-hidden="true">
        <rect x="8" y="8" width="72" height="72" rx="18" fill="var(--accent-soft)" />
        <circle cx="34" cy="36" r="12" fill="var(--accent)" opacity="0.85" />
        <path d="M18 64c2-9 9-14 16-14s14 5 16 14" fill="var(--accent)" opacity="0.55" />
        <rect x="48" y="22" width="26" height="18" rx="6" fill="#10b981" />
        <circle cx="56" cy="31" r="2" fill="#fff" />
        <circle cx="62" cy="31" r="2" fill="#fff" />
        <circle cx="68" cy="31" r="2" fill="#fff" />
      </svg>
    );
  }
  if (visualType === 'example') {
    return (
      <svg viewBox="0 0 88 88" className="w-16 h-16 shrink-0" aria-hidden="true">
        <rect x="8" y="8" width="72" height="72" rx="18" fill="var(--accent-soft)" />
        <polygon points="44,18 51,33 68,35 55,46 59,63 44,54 29,63 33,46 20,35 37,33" fill="var(--accent)" />
        <circle cx="44" cy="43" r="6" fill="#fff" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 88 88" className="w-16 h-16 shrink-0" aria-hidden="true">
      <rect x="8" y="8" width="72" height="72" rx="18" fill="var(--accent-soft)" />
      <circle cx="44" cy="36" r="14" fill="var(--accent)" />
      <rect x="36" y="54" width="16" height="5" rx="2.5" fill="var(--accent)" opacity="0.7" />
      <rect x="39" y="62" width="10" height="4" rx="2" fill="var(--accent)" opacity="0.5" />
      <path d="M39 36l4 4 7-8" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" />
    </svg>
  );
};

export const SkillAcademyView: React.FC<SkillAcademyViewProps> = ({
  language,
  bearerToken,
  analysis,
  targetRole,
}) => {
  const isEn = language === 'en';
  const [state, setState] = useState<AcademyState>({ xpTotal: 0, streakDays: 0, courses: [] });
  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);
  const [selectedDayNum, setSelectedDayNum] = useState<number>(1);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [completing, setCompleting] = useState(false);

  const [skillTopic, setSkillTopic] = useState('');
  const [level, setLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('beginner');

  // Duolingo-style 2-phase workshop state
  const [lessonPhase, setLessonPhase] = useState<'lesson' | 'quiz'>('lesson');
  const [lessonStepIdx, setLessonStepIdx] = useState(0);
  const [revealedSteps, setRevealedSteps] = useState<Record<string, boolean>>({});
  const [soundMuted, setSoundMuted] = useState<boolean>(() => isAcademySoundMuted());

  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rewardBanner, setRewardBanner] = useState<string | null>(null);

  const suggestedSkills = [
    ...(analysis?.contentIssues?.slice(0, 2).map((c) => c.title) || []),
    targetRole ? `${targetRole} — Entretien & Pratique` : '',
    'Excel & Analyse de données',
    'Python & Automatisation IA',
    'Anglais Professionnel Recrutement',
    'Gestion de projet Agile',
    'Marketing Digital & Vente',
  ]
    .filter(Boolean)
    .slice(0, 6);

  useEffect(() => {
    setLoading(true);
    fetchAcademyStateRequest(bearerToken)
      .then((res) => {
        setState(res.state);
        if (res.state.courses.length > 0) {
          const first = res.state.courses[0];
          setActiveCourseId(first.id);
          const nextOpen = first.days.find((d) => !d.completed)?.day || 1;
          setSelectedDayNum(nextOpen);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [bearerToken]);

  const activeCourse: AcademyCourse | undefined = state.courses.find(
    (c) => c.id === activeCourseId
  );
  const activeDay = activeCourse?.days.find((d) => d.day === selectedDayNum) || activeCourse?.days[0];

  const interactiveSteps: AcademyInteractiveStep[] = useMemo(() => {
    if (!activeDay) return [];
    if (Array.isArray(activeDay.interactiveSteps) && activeDay.interactiveSteps.length > 0) {
      return activeDay.interactiveSteps;
    }
    return [
      {
        id: 'step_concept',
        title: isEn ? '1. Key Visual Concept' : '1. Concept visuel clé',
        visualType: 'concept',
        body: activeDay.conceptSummary,
        promptQuestion: isEn
          ? 'How does this apply directly to your next job application?'
          : 'Quel réflexe retenir pour briller devant un recruteur ?',
        revealAnswer: activeDay.keyTakeaways[0] || activeDay.conceptSummary,
      },
      {
        id: 'step_checklist',
        title: isEn ? '2. Essential Action Points' : '2. Points d’action essentiels',
        visualType: 'checklist',
        body: activeDay.keyTakeaways.map((pt, i) => `${i + 1}. ${pt}`).join('\n'),
        promptQuestion: isEn
          ? 'Tap to reveal the concrete tip behind this checklist'
          : 'Appuyez pour révéler l’astuce pratique à appliquer aujourd’hui',
        revealAnswer:
          activeDay.keyTakeaways[1] ||
          activeDay.keyTakeaways[0] ||
          (isEn ? 'Practice for 10 minutes using real CV data.' : 'Appliquez ce point 10 min sur un cas réel.'),
      },
      {
        id: 'step_drill',
        title: isEn ? '3. Interactive 10-Min Challenge' : '3. Mise en situation pratique',
        visualType: 'scenario',
        body: activeDay.practicalExercise,
        promptQuestion: isEn
          ? 'Ready to unlock the validation quiz?'
          : 'Cliquez pour vérifier l’objectif avant le Mini-Quiz',
        revealAnswer: isEn
          ? 'Goal checked! Continue to the mini-quiz below to earn your XP.'
          : 'Objectif compris ! Passez maintenant au Mini-Quiz pour gagner vos XP.',
      },
    ];
  }, [activeDay, isEn]);

  const currentStep = interactiveSteps[lessonStepIdx] || interactiveSteps[0];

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
          ? 'Enter a skill you want to learn or pick one below.'
          : 'Indiquez la compétence que vous souhaitez maîtriser ou choisissez une suggestion.'
      );
      return;
    }
    playTapSound();
    setGenerating(true);
    setError(null);
    setRewardBanner(null);
    try {
      const res = await generateAcademyCourseRequest(bearerToken, {
        skillTopic: cleanTopic,
        level,
        language,
      });
      setState(res.state);
      setActiveCourseId(res.course.id);
      setSelectedDayNum(1);
      setLessonPhase('lesson');
      setLessonStepIdx(0);
      setRevealedSteps({});
      setQuizAnswers({});
      setQuizSubmitted(false);
      setSkillTopic('');
      playSuccessChime();
    } catch (err) {
      playErrorTone();
      setError(err instanceof Error ? err.message : 'Erreur lors de la création du parcours.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectDay = (dayNum: number) => {
    playTapSound();
    setSelectedDayNum(dayNum);
    setLessonPhase('lesson');
    setLessonStepIdx(0);
    setRevealedSteps({});
    setQuizAnswers({});
    setQuizSubmitted(false);
    setRewardBanner(null);
    setError(null);
  };

  const handleValidateDayQuiz = async () => {
    if (!activeCourse || !activeDay) return;
    if (Object.keys(quizAnswers).length < activeDay.quiz.length) {
      playErrorTone();
      setError(
        isEn
          ? 'Answer all mini-quiz questions before validating this step.'
          : 'Répondez aux questions du mini-quiz pour valider cette étape.'
      );
      return;
    }
    setQuizSubmitted(true);
    setError(null);

    const correctCount = activeDay.quiz.filter(
      (q, idx) => quizAnswers[idx] === q.correctIndex
    ).length;

    if (correctCount === 0) {
      playErrorTone();
      setError(
        isEn
          ? 'Review the explanations above and retry at least one correct answer to unlock the next day.'
          : 'Relisez les explications ci-dessus et validez au moins une bonne réponse pour débloquer le jour suivant.'
      );
      return;
    }

    setCompleting(true);
    try {
      const res = await completeAcademyDayRequest(bearerToken, {
        courseId: activeCourse.id,
        day: activeDay.day,
      });
      setState(res.state);
      playFanfare();
      setRewardBanner(
        res.gainedXp > 0
          ? isEn
            ? `Step ${activeDay.day} mastered! +${res.gainedXp} XP earned (${res.state.streakDays}-day streak).`
            : `Jour ${activeDay.day} validé ! +${res.gainedXp} XP gagnés · Série de ${res.state.streakDays} jour(s).`
          : isEn
            ? `Step ${activeDay.day} reviewed!`
            : `Révision du Jour ${activeDay.day} enregistrée !`
      );
    } catch (err) {
      playErrorTone();
      setError(err instanceof Error ? err.message : 'Impossible de valider cette étape.');
    } finally {
      setCompleting(false);
    }
  };

  const totalProgressUnits = interactiveSteps.length + 1;
  const completedProgressUnits =
    lessonPhase === 'quiz' ? interactiveSteps.length + (quizSubmitted ? 1 : 0.4) : lessonStepIdx + 1;
  const stepProgressPct = Math.min(100, Math.round((completedProgressUnits / totalProgressUnits) * 100));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6">
      {/* Gamified Header Bar */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-3xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-[var(--accent-text)]">
            {isEn ? 'EVOLYS Skill Academy · Interactive Micro-Learning' : 'Formation IA EVOLYS · Cours Interactifs & Quiz'}
          </p>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            {isEn
              ? 'Master In-Demand Skills in 10 Minutes a Day'
              : 'Apprenez n’importe quelle compétence en 10 min par jour'}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            {isEn
              ? 'Phase 1: Interactive visual lessons with tap-to-reveal cards -> Phase 2: Validation Quiz & XP rewards.'
              : 'Phase 1 : Cours interactif visuel carte par carte -> Phase 2 : Mini-Quiz avec effets sonores et XP.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={soundMuted ? 'Activer le son' : 'Couper le son'}
            className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-[var(--bg-grouped)] border border-[var(--border-hairline)] inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer hover:border-[var(--accent)]"
          >
            {soundMuted ? <VolumeX className="w-4 h-4 text-[var(--text-secondary)]" /> : <Volume2 className="w-4 h-4 text-[var(--accent-text)]" />}
            <span>{soundMuted ? (isEn ? 'Muted' : 'Son coupé') : isEn ? 'Sound On' : 'Son actif'}</span>
          </button>

          <div className="px-4 py-2.5 rounded-2xl bg-[var(--bg-grouped)] border border-[var(--border-hairline)] flex items-center gap-2.5">
            <Flame className="w-5 h-5 text-amber-500" />
            <div>
              <p className="text-[11px] text-[var(--text-secondary)]">{isEn ? 'Streak' : 'Série'}</p>
              <p className="text-base font-bold font-mono-tabular text-[var(--text-primary)]">
                {state.streakDays} {isEn ? 'd' : 'j'}
              </p>
            </div>
          </div>

          <div className="px-4 py-2.5 rounded-2xl bg-[var(--bg-grouped)] border border-[var(--border-hairline)] flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-[var(--accent-text)]" />
            <div>
              <p className="text-[11px] text-[var(--text-secondary)]">XP Total</p>
              <p className="text-base font-bold font-mono-tabular text-[var(--text-primary)]">
                {state.xpTotal} XP
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Course Generator Form */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-3xl p-4 sm:p-6 space-y-4">
        <form onSubmit={(e) => void handleGenerateCourse(e)} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <GraduationCap className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={skillTopic}
              onChange={(e) => setSkillTopic(e.target.value)}
              placeholder={
                isEn
                  ? 'Skill to master (e.g. Power BI, React, Accounting, Negotiation)...'
                  : 'Compétence à apprendre (ex : Power BI, React, Comptabilité OHADA, Négociation)...'
              }
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
            />
          </div>
          <div className="md:col-span-3">
            <select
              value={level}
              onChange={(e) =>
                setLevel(
                  e.target.value === 'intermediate'
                    ? 'intermediate'
                    : e.target.value === 'advanced'
                      ? 'advanced'
                      : 'beginner'
                )
              }
              className="w-full min-h-[44px] px-3 py-2 text-xs font-semibold bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
            >
              <option value="beginner">{isEn ? 'Level: Beginner' : 'Niveau : Débutant'}</option>
              <option value="intermediate">{isEn ? 'Level: Intermediate' : 'Niveau : Intermédiaire'}</option>
              <option value="advanced">{isEn ? 'Level: Advanced' : 'Niveau : Avancé'}</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={generating}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl cursor-pointer"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              {generating
                ? isEn
                  ? 'Building 6-day path...'
                  : 'Création du parcours...'
                : isEn
                  ? 'Start Learning Path'
                  : 'Créer mon parcours'}
            </button>
          </div>
        </form>

        {/* Suggested Skill Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[var(--text-secondary)]">
            {isEn ? 'Quick ideas:' : 'Suggestions rapides :'}
          </span>
          {suggestedSkills.map((sk) => (
            <button
              key={sk}
              type="button"
              disabled={generating}
              onClick={() => void handleGenerateCourse(undefined, sk)}
              className="px-3 py-1 text-xs font-medium bg-[var(--bg-grouped)] hover:border-[var(--accent)] border border-[var(--border-hairline)] rounded-lg text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              + {sk}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl border text-xs sm:text-sm font-medium flex items-center gap-2"
          style={{
            backgroundColor: 'var(--status-err-bg)',
            color: 'var(--status-err)',
            borderColor: 'var(--status-err)',
          }}
        >
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {rewardBanner && (
        <div
          className="p-4 rounded-2xl border text-xs sm:text-sm font-semibold flex items-center gap-2"
          style={{
            backgroundColor: 'var(--status-ok-bg)',
            color: 'var(--status-ok)',
            borderColor: 'var(--status-ok)',
          }}
        >
          <Award className="w-4 h-4 shrink-0" />
          <span>{rewardBanner}</span>
        </div>
      )}

      {/* Existing Course Tabs */}
      {state.courses.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {state.courses.map((course) => {
            const done = course.days.filter((d) => d.completed).length;
            const active = course.id === activeCourse?.id;
            return (
              <button
                key={course.id}
                type="button"
                onClick={() => {
                  setActiveCourseId(course.id);
                  const firstOpen = course.days.find((d) => !d.completed)?.day || 1;
                  handleSelectDay(firstOpen);
                }}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-hairline)]'
                }`}
              >
                {course.skillTopic} · {done}/{course.days.length}
              </button>
            );
          })}
        </div>
      )}

      {/* Main 2-Zone Learning Sandbox */}
      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
          <Loader2 className="w-5 h-5 animate-spin text-[var(--accent-text)]" />
          {isEn ? 'Loading your Skill Academy...' : 'Chargement de votre académie EVOLYS...'}
        </div>
      ) : !activeCourse ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-3xl p-8 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-[var(--accent-text)] mx-auto" />
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            {isEn ? 'No active learning path yet' : 'Aucun parcours actif pour le moment'}
          </h2>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            {isEn
              ? 'Type any professional skill above or pick a suggestion to unlock your interactive 6-day progressive path.'
              : 'Saisissez une compétence ci-dessus (ou cliquez sur une suggestion) pour générer votre premier parcours progressif en 6 jours.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Zone: Winding Duolingo-Style Node Path */}
          <div className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-3xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-[var(--text-primary)]">{activeCourse.skillTopic}</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">{activeCourse.estimatedOutcome}</p>
            </div>

            <div className="space-y-3 py-2">
              {activeCourse.days.map((dayItem, idx) => {
                const prevDone = idx === 0 || activeCourse.days[idx - 1].completed;
                const isUnlocked = prevDone || dayItem.completed;
                const isSelected = activeDay?.day === dayItem.day;
                const offsetClass = idx % 2 === 0 ? 'mr-auto' : 'ml-auto';
                return (
                  <div key={dayItem.day} className="flex flex-col">
                    <button
                      type="button"
                      disabled={!isUnlocked}
                      onClick={() => handleSelectDay(dayItem.day)}
                      className={`w-[88%] ${offsetClass} p-3.5 rounded-2xl border text-left transition-all flex items-center gap-3 ${
                        isSelected
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] ring-1 ring-[var(--accent)] cursor-pointer'
                          : dayItem.completed
                            ? 'bg-[var(--bg-grouped)] border-[var(--border-hairline)] hover:border-[var(--accent)] cursor-pointer'
                            : isUnlocked
                              ? 'bg-[var(--bg-surface)] border-[var(--border-hairline)] hover:border-[var(--accent)] cursor-pointer'
                              : 'bg-[var(--bg-grouped)] border-[var(--border-hairline)] opacity-55 cursor-not-allowed'
                      }`}
                    >
                      <span
                        className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
                        style={
                          dayItem.completed
                            ? { backgroundColor: 'var(--status-ok)', color: '#fff' }
                            : isSelected
                              ? { backgroundColor: 'var(--accent)', color: '#fff' }
                              : undefined
                        }
                      >
                        {dayItem.completed ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : !isUnlocked ? (
                          <Lock className="w-4 h-4" />
                        ) : (
                          dayItem.day
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          {isEn ? `Day ${dayItem.day}` : `Jour ${dayItem.day}`} · {dayItem.durationLabel} · +{dayItem.xpReward} XP
                        </p>
                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {dayItem.title}
                        </p>
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Zone: Interactive 2-Phase Lesson + Quiz */}
          {activeDay && (
            <div className="lg:col-span-8 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-3xl p-5 sm:p-7 space-y-6">
              {/* Top Step Progress Bar + Phase Switcher */}
              <div className="space-y-3 pb-4 border-b border-[var(--border-hairline)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[var(--accent-text)]">
                      {isEn ? `Day ${activeDay.day}` : `Jour ${activeDay.day}`} · {activeDay.durationLabel} · +{activeDay.xpReward} XP
                    </p>
                    <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] mt-0.5">
                      {activeDay.title}
                    </h2>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-[var(--bg-elevated)] rounded-xl">
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setLessonPhase('lesson');
                      }}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                        lessonPhase === 'lesson'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {isEn ? '1. Interactive Lesson' : '1. Cours interactif'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setLessonPhase('quiz');
                      }}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                        lessonPhase === 'quiz'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {isEn ? '2. Mini-Quiz' : '2. Mini-Quiz'}
                    </button>
                  </div>
                </div>

                {/* Duolingo-style Progress Bar */}
                <div className="space-y-1">
                  <div className="h-2.5 w-full rounded-full bg-[var(--bg-grouped)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                      style={{ width: `${stepProgressPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-mono-tabular text-[var(--text-secondary)] flex items-center justify-between">
                    <span>
                      {lessonPhase === 'lesson'
                        ? isEn
                          ? `Lesson Card ${lessonStepIdx + 1}/${interactiveSteps.length}`
                          : `Carte ${lessonStepIdx + 1}/${interactiveSteps.length}`
                        : isEn
                          ? 'Validation Quiz'
                          : 'Phase Mini-Quiz'}
                    </span>
                    <span>{stepProgressPct}%</span>
                  </p>
                </div>
              </div>

              {lessonPhase === 'lesson' && currentStep ? (
                <div className="space-y-5">
                  {/* Step Card with Inline SVG Illustration */}
                  <div className="p-5 rounded-3xl bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                      <StepVisualIllustration visualType={currentStep.visualType} />
                      <div className="space-y-1.5 flex-1">
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                          <Sparkles className="w-3.5 h-3.5" />
                          {isEn ? 'Interactive Step' : 'Étape interactive'} {lessonStepIdx + 1}
                        </span>
                        <h3 className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
                          {currentStep.title}
                        </h3>
                      </div>
                    </div>

                    <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-line">
                      {currentStep.body}
                    </p>

                    {currentStep.promptQuestion && currentStep.revealAnswer && (
                      <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-2.5">
                        <p className="text-xs font-bold text-[var(--text-primary)]">
                          {currentStep.promptQuestion}
                        </p>
                        {!revealedSteps[currentStep.id] ? (
                          <button
                            type="button"
                            onClick={() => {
                              playRevealSound();
                              setRevealedSteps((prev) => ({ ...prev, [currentStep.id]: true }));
                            }}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] hover:opacity-85 rounded-xl cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {isEn ? 'Tap to reveal solution' : 'Appuyer pour révéler la réponse'}
                          </button>
                        ) : (
                          <div className="p-3 rounded-xl bg-[var(--status-ok-bg)] text-[var(--status-ok)] text-xs font-medium leading-relaxed">
                            {currentStep.revealAnswer}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card Navigation Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      disabled={lessonStepIdx === 0}
                      onClick={() => {
                        playTapSound();
                        setLessonStepIdx((i) => Math.max(0, i - 1));
                      }}
                      className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-[var(--bg-grouped)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      {isEn ? 'Previous' : 'Précédent'}
                    </button>

                    {lessonStepIdx < interactiveSteps.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => {
                          playTapSound();
                          setLessonStepIdx((i) => Math.min(interactiveSteps.length - 1, i + 1));
                        }}
                        className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer"
                      >
                        {isEn ? 'Next Card' : 'Carte suivante'}
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          playSuccessChime();
                          setLessonPhase('quiz');
                        }}
                        className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer"
                      >
                        <Trophy className="w-4 h-4" />
                        {isEn ? 'Start Mini-Quiz' : 'Passer au Mini-Quiz'}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                /* Interactive Phase 2: Mini-Quiz */
                <div className="space-y-4">
                  <div className="space-y-4">
                    {activeDay.quiz.map((q, qIdx) => {
                      const chosen = quizAnswers[qIdx];
                      return (
                        <div
                          key={qIdx}
                          className="p-4 rounded-2xl bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-3"
                        >
                          <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                            {qIdx + 1}. {q.question}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {q.options.map((opt, oIdx) => {
                              const selected = chosen === oIdx;
                              const isCorrect = oIdx === q.correctIndex;
                              let stateStyle: React.CSSProperties | undefined;
                              if (quizSubmitted && selected) {
                                stateStyle = isCorrect
                                  ? {
                                      backgroundColor: 'var(--status-ok-bg)',
                                      borderColor: 'var(--status-ok)',
                                      color: 'var(--status-ok)',
                                    }
                                  : {
                                      backgroundColor: 'var(--status-err-bg)',
                                      borderColor: 'var(--status-err)',
                                      color: 'var(--status-err)',
                                    };
                              }
                              return (
                                <button
                                  key={oIdx}
                                  type="button"
                                  onClick={() => {
                                    playTapSound();
                                    setQuizSubmitted(false);
                                    setQuizAnswers((prev) => ({ ...prev, [qIdx]: oIdx }));
                                  }}
                                  style={stateStyle}
                                  className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer ${
                                    selected && !quizSubmitted
                                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)] font-semibold'
                                      : !quizSubmitted
                                        ? 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                                        : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                                  }`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                          {quizSubmitted && (
                            <p className="text-xs text-[var(--text-secondary)] pt-1">
                              <strong>{isEn ? 'Explanation:' : 'Explication :'}</strong> {q.explanation}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setLessonPhase('lesson');
                      }}
                      className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-[var(--bg-grouped)] text-[var(--text-primary)] cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      {isEn ? 'Review Lesson' : 'Revoir le cours'}
                    </button>

                    <button
                      type="button"
                      disabled={completing}
                      onClick={() => void handleValidateDayQuiz()}
                      className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl cursor-pointer"
                    >
                      {completing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      {activeDay.completed
                        ? isEn
                          ? 'Re-check & Save'
                          : 'Revalider l’étape'
                        : isEn
                          ? `Validate Day ${activeDay.day} (+${activeDay.xpReward} XP)`
                          : `Valider le Jour ${activeDay.day} (+${activeDay.xpReward} XP)`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
