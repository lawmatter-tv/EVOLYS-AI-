import React, { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Flame,
  GraduationCap,
  Loader2,
  Lock,
  Play,
  Trophy,
  XCircle,
} from 'lucide-react';
import { AcademyCourse, AcademyState, AppLanguage, CvAnalysisResult } from '../types';
import {
  completeAcademyDayRequest,
  fetchAcademyStateRequest,
  generateAcademyCourseRequest,
} from '../utils/api';

interface SkillAcademyViewProps {
  language: AppLanguage;
  bearerToken: string | null;
  analysis?: CvAnalysisResult | null;
  targetRole?: string;
}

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
      setQuizAnswers({});
      setQuizSubmitted(false);
      setSkillTopic('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création du parcours.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectDay = (dayNum: number) => {
    setSelectedDayNum(dayNum);
    setQuizAnswers({});
    setQuizSubmitted(false);
    setRewardBanner(null);
    setError(null);
  };

  const handleValidateDayQuiz = async () => {
    if (!activeCourse || !activeDay) return;
    if (Object.keys(quizAnswers).length < activeDay.quiz.length) {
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
      setError(err instanceof Error ? err.message : 'Impossible de valider cette étape.');
    } finally {
      setCompleting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6">
      {/* Gamified Header Bar */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-3xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-[var(--accent-text)]">
            {isEn ? 'EVOLYS Skill Academy · Progressive Micro-Learning' : 'Formation IA EVOLYS · Apprentissage Progressif'}
          </p>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            {isEn
              ? 'Master In-Demand Skills in 10 Minutes a Day'
              : 'Apprenez n’importe quelle compétence en 10 min par jour'}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            {isEn
              ? 'Enter a skill to generate a 6-day step-by-step path with interactive quizzes, XP, and daily streaks.'
              : 'Choisissez une compétence manquante sur votre CV ou un nouvel objectif pour générer un parcours de 6 jours façon Duolingo avec quiz et XP.'}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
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

          {/* Right Zone: Active Lesson & Interactive Quiz */}
          {activeDay && (
            <div className="lg:col-span-8 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-3xl p-5 sm:p-7 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[var(--border-hairline)]">
                <div>
                  <p className="text-xs font-semibold text-[var(--accent-text)]">
                    {isEn ? `Day ${activeDay.day}` : `Jour ${activeDay.day}`} · {activeDay.durationLabel} · +{activeDay.xpReward} XP
                  </p>
                  <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] mt-0.5">
                    {activeDay.title}
                  </h2>
                </div>
                {activeDay.completed && (
                  <span
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold"
                    style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {isEn ? 'Completed' : 'Validé'}
                  </span>
                )}
              </div>

              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-2">
                  <h3 className="text-xs font-bold text-[var(--text-primary)]">
                    {isEn ? 'Core Concept' : 'L’essentiel à comprendre'}
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed">
                    {activeDay.conceptSummary}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-2">
                    <h3 className="text-xs font-bold text-[var(--text-primary)]">
                      {isEn ? 'Key Takeaways' : 'Points clés'}
                    </h3>
                    <ul className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                      {activeDay.keyTakeaways.map((pt, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="font-bold text-[var(--accent-text)]">{i + 1}.</span>
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-4 rounded-2xl bg-[var(--accent-soft)]/45 border border-[var(--border-hairline)] space-y-2">
                    <h3 className="text-xs font-bold text-[var(--accent-text)]">
                      {isEn ? '10-Minute Practical Drill' : 'Exercice pratique (5-10 min)'}
                    </h3>
                    <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                      {activeDay.practicalExercise}
                    </p>
                  </div>
                </div>
              </div>

              {/* Interactive Quiz */}
              <div className="pt-4 border-t border-[var(--border-hairline)] space-y-4">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  {isEn ? 'Quick Validation Quiz' : 'Mini-Quiz de validation'}
                </h3>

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

                <div className="flex justify-end">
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
            </div>
          )}
        </div>
      )}
    </div>
  );
};
