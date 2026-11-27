import React, { useEffect, useState } from 'react';
import {
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Globe,
  Loader2,
  MapPin,
  Send,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  fetchRecruiterFeedbackApplicationRequest,
  RecruiterPortalApplicationView,
  submitRecruiterFeedbackRequest,
} from '../utils/api';

interface RecruiterFeedbackViewProps {
  token: string;
  onExitToApp: () => void;
}

export const RecruiterFeedbackView: React.FC<RecruiterFeedbackViewProps> = ({
  token,
  onExitToApp,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [appData, setAppData] = useState<RecruiterPortalApplicationView | null>(null);
  const [supportEmail, setSupportEmail] = useState('evolys.support@icloud.com');

  const [decision, setDecision] = useState<'yes' | 'no' | ''>('');
  const [recruiterName, setRecruiterName] = useState('');
  const [highlights, setHighlights] = useState('');
  const [interviewDate, setInterviewDate] = useState('');
  const [interviewTime, setInterviewTime] = useState('10:00');
  const [interviewMode, setInterviewMode] = useState<'in_person' | 'online'>('online');
  const [interviewLocation, setInterviewLocation] = useState('');
  const [interviewLink, setInterviewLink] = useState('');
  const [companyNotes, setCompanyNotes] = useState('');
  const [candidateQuestions, setCandidateQuestions] = useState('');
  const [refusalReason, setRefusalReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<{
    decision: 'yes' | 'no';
    aiCandidateMessage: string;
  } | null>(null);

  useEffect(() => {
    setLoading(true);
    fetchRecruiterFeedbackApplicationRequest(token)
      .then((res) => {
        setAppData(res.application);
        setSupportEmail(res.supportEmail || 'evolys.support@icloud.com');
        if (res.application.recruiterFeedback) {
          setDecision(res.application.recruiterFeedback.decision);
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Lien recruteur introuvable ou expiré.');
      })
      .finally(() => setLoading(false));
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decision) {
      setError('Veuillez choisir Oui ou Non avant de valider.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await submitRecruiterFeedbackRequest(token, {
        decision,
        recruiterName,
        highlights,
        interviewDate,
        interviewTime,
        interviewMode,
        interviewLocation,
        interviewLink,
        companyNotes,
        candidateQuestions,
        refusalReason,
      });
      setSubmittedResult({
        decision: res.decision,
        aiCandidateMessage: res.aiCandidateMessage,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’envoi de votre réponse.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center space-y-3">
        <Loader2 className="w-7 h-7 animate-spin text-[var(--accent-text)] mx-auto" />
        <p className="text-sm font-semibold text-[var(--text-secondary)]">
          Chargement du dossier candidat EVOLYS (3 pièces)...
        </p>
      </div>
    );
  }

  if (!appData) {
    const isDeletedNotice =
      Boolean(error && (error.includes('supprimée par le candidat') || error.includes('retirée')));
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <div
          className="p-6 rounded-3xl border space-y-2"
          style={{
            backgroundColor: 'var(--status-err-bg)',
            color: 'var(--status-err)',
            borderColor: 'var(--status-err)',
          }}
        >
          <XCircle className="w-8 h-8 mx-auto" />
          <p className="text-sm font-bold">
            {isDeletedNotice ? 'Lien recruteur expiré' : 'Dossier introuvable'}
          </p>
          <p className="text-xs leading-relaxed">
            {error || 'Dossier introuvable.'}
          </p>
          <p className="text-[11px] opacity-85 pt-1">
            Support EVOLYS : {supportEmail}
          </p>
        </div>
        <button
          type="button"
          onClick={onExitToApp}
          className="min-h-[42px] px-5 py-2 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
        >
          Découvrir EVOLYS
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
      {/* Header Banner */}
      <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-5 sm:p-7 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent-text)]">
            <ShieldCheck className="w-4 h-4" />
            Portail Recruteur EVOLYS · Support : {supportEmail}
          </div>
          <span className="text-xs font-mono-tabular px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] font-bold">
            ATS {appData.atsScore}/100 · Match {appData.matchScore}%
          </span>
        </div>

        <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
          Dossier de candidature : {appData.candidateName}
        </h1>
        <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
          Poste : <strong className="text-[var(--text-primary)]">{appData.jobTitle}</strong> chez{' '}
          <strong className="text-[var(--text-primary)]">{appData.company}</strong>
          {appData.jobLocation ? ` · ${appData.jobLocation}` : ''}
        </p>
      </div>

      {/* 3-File Dossier Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Piece 1: CV */}
        <section className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent-text)]">
            <UserCheck className="w-4 h-4" />
            1. CV Structuré
          </div>
          <div>
            <p className="text-sm font-bold text-[var(--text-primary)]">{appData.cvData.fullName}</p>
            <p className="text-xs text-[var(--text-secondary)]">{appData.cvData.headline}</p>
            <p className="text-[11px] text-[var(--text-secondary)] mt-1">
              {[appData.candidateEmail, appData.candidatePhone, appData.cvData.location]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          {appData.cvData.summary && (
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-4">
              {appData.cvData.summary}
            </p>
          )}
          <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
            <p className="text-[11px] font-bold text-[var(--text-primary)]">Expériences clés</p>
            {appData.cvData.experiences.slice(0, 3).map((exp, idx) => (
              <div key={idx} className="text-xs">
                <p className="font-semibold text-[var(--text-primary)]">{exp.role}</p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {[exp.company, exp.period].filter(Boolean).join(' · ')}
                </p>
              </div>
            ))}
          </div>
          {appData.cvData.skills.length > 0 && (
            <div className="pt-2 border-t border-[var(--border-hairline)]">
              <p className="text-[11px] font-bold text-[var(--text-primary)] mb-1">Compétences</p>
              <p className="text-xs text-[var(--text-secondary)]">
                {appData.cvData.skills.slice(0, 12).join(' · ')}
              </p>
            </div>
          )}
        </section>

        {/* Piece 2: Cover Letter */}
        <section className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent-text)]">
            <FileText className="w-4 h-4" />
            2. Lettre de motivation
          </div>
          <div className="text-xs text-[var(--text-secondary)] whitespace-pre-line leading-relaxed max-h-80 overflow-y-auto pr-1">
            {appData.coverLetterText}
          </div>
        </section>

        {/* Piece 3: AI Stats & Analysis Dossier */}
        <section className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent-text)]">
            <Award className="w-4 h-4" />
            3. Fiche d’analyse & stats IA
          </div>
          <p className="text-xs font-bold text-[var(--text-primary)]">
            {appData.adminDossier.overallVerdict}
          </p>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {appData.adminDossier.executiveSummary}
          </p>
          <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
            <p className="text-[11px] font-bold text-[var(--text-primary)]">Points forts identifiés</p>
            {appData.adminDossier.keyStrengths.map((s, idx) => (
              <p key={idx} className="text-xs text-[var(--text-secondary)]">
                • {s}
              </p>
            ))}
          </div>
          <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
            <p className="text-[11px] font-bold text-[var(--text-primary)]">Questions suggérées</p>
            {appData.adminDossier.interviewQuestionsToAsk.map((q, idx) => (
              <p key={idx} className="text-xs text-[var(--text-secondary)]">
                {idx + 1}. {q}
              </p>
            ))}
          </div>
        </section>
      </div>

      {/* Interactive Recruiter Decision Form */}
      {submittedResult ? (
        <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-6 sm:p-8 space-y-4">
          <div className="flex items-center gap-2.5 text-[var(--status-ok)]">
            <CheckCircle2 className="w-6 h-6 shrink-0" />
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              Merci ! Votre décision a bien été transmise à EVOLYS.
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            Notre assistant IA a généré et envoyé automatiquement au candidat (et à l’administrateur EVOLYS) le message ci-dessous :
          </p>
          <div className="p-4 rounded-2xl bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] text-xs sm:text-sm text-[var(--text-primary)] whitespace-pre-line leading-relaxed">
            {submittedResult.aiCandidateMessage}
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-5 sm:p-8 space-y-5"
        >
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              Votre retour sur cette candidature
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Après analyse de la candidature, ce profil mérite-t-il d’attirer votre attention pour un entretien possible ?
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setDecision('yes')}
              className={`min-h-[56px] p-4 rounded-2xl border-2 border-b-4 text-left flex items-center gap-3 active:border-b-2 active:translate-y-[1px] cursor-pointer transition-all ${
                decision === 'yes'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50 text-[var(--accent-text)]'
                  : 'border-[var(--border-strong)] bg-[var(--bg-grouped)] text-[var(--text-primary)] hover:border-[var(--accent)]/60'
              }`}
            >
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <div>
                <p className="text-sm font-bold">Oui, inviter en entretien</p>
                <p className="text-[11px] opacity-80">Ouvrir le formulaire de convocation</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setDecision('no')}
              className={`min-h-[56px] p-4 rounded-2xl border-2 border-b-4 text-left flex items-center gap-3 active:border-b-2 active:translate-y-[1px] cursor-pointer transition-all ${
                decision === 'no'
                  ? 'border-[var(--status-err)] bg-[var(--status-err-bg)] text-[var(--status-err)]'
                  : 'border-[var(--border-strong)] bg-[var(--bg-grouped)] text-[var(--text-primary)] hover:border-[var(--status-err)]/60'
              }`}
            >
              <XCircle className="w-5 h-5 shrink-0" />
              <div>
                <p className="text-sm font-bold">Non, ne pas retenir</p>
                <p className="text-[11px] opacity-80">EVOLYS IA rédigera le message de refus</p>
              </div>
            </button>
          </div>

          {decision === 'no' && (
            <div className="p-4 rounded-2xl bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] space-y-3">
              <label className="block text-xs font-semibold text-[var(--text-primary)]">
                Motif ou conseil rapide pour le candidat (optionnel)
              </label>
              <textarea
                rows={3}
                value={refusalReason}
                onChange={(e) => setRefusalReason(e.target.value)}
                placeholder="Ex : Expérience insuffisante sur le volet comptabilité OHADA, ou poste déjà pourvu..."
                className="w-full p-3 text-xs bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
              />
            </div>
          )}

          {decision === 'yes' && (
            <div className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                    Votre nom / Fonction RH
                  </label>
                  <input
                    type="text"
                    value={recruiterName}
                    onChange={(e) => setRecruiterName(e.target.value)}
                    placeholder="Ex : Mme Traoré, RH"
                    className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                    <Calendar className="w-3 h-3 inline mr-1" />
                    Date proposée
                  </label>
                  <input
                    type="date"
                    required
                    value={interviewDate}
                    onChange={(e) => setInterviewDate(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                    <Clock className="w-3 h-3 inline mr-1" />
                    Heure
                  </label>
                  <input
                    type="time"
                    required
                    value={interviewTime}
                    onChange={(e) => setInterviewTime(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                  Format de l’entretien
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setInterviewMode('online')}
                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-xl border-2 border-b-4 active:border-b-2 active:translate-y-[1px] transition-all cursor-pointer ${
                      interviewMode === 'online'
                        ? 'bg-[var(--accent-soft)]/50 border-[var(--accent)] text-[var(--accent-text)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-secondary)] hover:border-[var(--accent)]/60'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    En ligne (Google Meet / Zoom / Teams)
                  </button>
                  <button
                    type="button"
                    onClick={() => setInterviewMode('in_person')}
                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-xl border-2 border-b-4 active:border-b-2 active:translate-y-[1px] transition-all cursor-pointer ${
                      interviewMode === 'in_person'
                        ? 'bg-[var(--accent-soft)]/50 border-[var(--accent)] text-[var(--accent-text)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-secondary)] hover:border-[var(--accent)]/60'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Présentiel (Adresse / Google Maps)
                  </button>
                </div>
              </div>

              {interviewMode === 'online' ? (
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                    Lien de visioconférence (Google Meet, Zoom, Teams)
                  </label>
                  <input
                    type="url"
                    value={interviewLink}
                    onChange={(e) => setInterviewLink(e.target.value)}
                    placeholder="https://meet.google.com/..."
                    className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                      Adresse précise du rendez-vous *
                    </label>
                    <input
                      type="text"
                      required
                      value={interviewLocation}
                      onChange={(e) => setInterviewLocation(e.target.value)}
                      placeholder="Ex : ACI 2000, Immeuble X, 2e étage, Bamako"
                      className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                      Lien Google Maps (optionnel)
                    </label>
                    <input
                      type="url"
                      value={interviewLink}
                      onChange={(e) => setInterviewLink(e.target.value)}
                      placeholder="https://maps.google.com/?q=..."
                      className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                  Qu’est-ce qui a retenu votre attention dans ce profil ?
                </label>
                <textarea
                  rows={2}
                  value={highlights}
                  onChange={(e) => setHighlights(e.target.value)}
                  placeholder="Ex : Expérience terrain solide et adéquation avec nos outils..."
                  className="w-full p-2.5 text-xs bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                    Consignes / documents à apporter (optionnel)
                  </label>
                  <textarea
                    rows={2}
                    value={companyNotes}
                    onChange={(e) => setCompanyNotes(e.target.value)}
                    placeholder="Ex : Apporter copie des diplômes ou portfolio..."
                    className="w-full p-2.5 text-xs bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                    Questions préalables pour le candidat (optionnel)
                  </label>
                  <textarea
                    rows={2}
                    value={candidateQuestions}
                    onChange={(e) => setCandidateQuestions(e.target.value)}
                    placeholder="Ex : Quelle est votre disponibilité et prétention salariale ?"
                    className="w-full p-2.5 text-xs bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
                  />
                </div>
              </div>
            </div>
          )}

          {error && (
            <p className="text-xs font-medium p-3 rounded-xl" style={{ backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }}>
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={onExitToApp}
              className="min-h-[42px] px-4 py-2 text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              Retour à EVOLYS
            </button>
            <button
              type="submit"
              disabled={!decision || submitting}
              className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Envoyer la réponse via EVOLYS IA
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
