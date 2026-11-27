import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { SharedAtsReport } from '../utils/api';
import { ScoreGauge } from './ScoreGauge';

interface SharedAtsViewProps {
  report: SharedAtsReport;
  expiresAt: string;
  onStartOwnCv: () => void;
}

export const SharedAtsView: React.FC<SharedAtsViewProps> = ({
  report,
  expiresAt,
  onStartOwnCv,
}) => {
  const isEn = report.language === 'en';
  const formattedExp = (() => {
    try {
      return new Date(expiresAt).toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      return expiresAt;
    }
  })();

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6 animate-evolys-enter">
      {/* Banner */}
      <div className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent-text)]">
                {isEn ? 'Shared ATS Report' : 'Rapport ATS partagé'}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                <Clock className="w-3 h-3" />
                {isEn ? `Valid until ${formattedExp}` : `Valable jusqu’au ${formattedExp}`}
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] truncate mt-1">
              {report.candidateLabel}
              {report.targetRole ? ` — ${report.targetRole}` : ''}
            </h1>
            <p className="text-xs text-[var(--text-secondary)] truncate">{report.fileName}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onStartOwnCv}
          className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          {isEn ? 'Analyze my own CV' : 'Analyser mon propre CV'}
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scores + Radar */}
      <section className="bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-5 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-5 flex flex-col items-center gap-5">
          <div className="flex items-center justify-center gap-8 sm:gap-12">
            <ScoreGauge
              score={report.formatScore}
              label="FORMAT ATS"
              verdict={report.formatVerdict}
            />
            <ScoreGauge
              score={report.contentScore}
              label={isEn ? 'CONTENT' : 'CONTENU'}
              verdict={report.contentVerdict}
            />
          </div>

          {report.radarData.length > 0 && (
            <div className="w-full bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-2xl p-4">
              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart cx="50%" cy="50%" outerRadius="68%" data={report.radarData}>
                    <PolarGrid stroke="var(--border-strong)" />
                    <PolarAngleAxis
                      dataKey="axis"
                      tick={{ fill: 'var(--text-secondary)', fontSize: 10, fontWeight: 600 }}
                    />
                    <PolarRadiusAxis
                      angle={30}
                      domain={[0, 100]}
                      tick={{ fill: 'var(--text-tertiary)', fontSize: 9 }}
                    />
                    <Radar
                      name={isEn ? 'Evaluated CV' : 'CV évalué'}
                      dataKey="score"
                      stroke="var(--accent-text)"
                      strokeWidth={2}
                      fill="var(--accent-text)"
                      fillOpacity={0.28}
                      isAnimationActive
                      animationDuration={850}
                    />
                    <Radar
                      name={isEn ? 'Target Standard' : 'Standard cible'}
                      dataKey="target"
                      stroke="#D97706"
                      strokeWidth={1.75}
                      strokeDasharray="4 3"
                      fill="#D97706"
                      fillOpacity={0.08}
                      isAnimationActive
                      animationDuration={950}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Tooltip />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 space-y-4">
          {report.summaryBanner && (
            <div className="p-4 bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-2xl">
              <p className="text-sm sm:text-base font-semibold text-[var(--text-primary)]">
                {report.summaryBanner}
              </p>
              <p className="text-xs text-[var(--text-secondary)] font-mono-tabular mt-1.5">
                {isEn
                  ? `Recoverable ATS potential: +${report.potentialGainPoints} pts`
                  : `Potentiel d’amélioration ATS : +${report.potentialGainPoints} pts`}
              </p>
            </div>
          )}

          {report.radarData.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {report.radarData.map((item, idx) => (
                <div
                  key={item.axis}
                  className="p-3 bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-xl space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">{item.axis}</span>
                    <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                      {item.score}/{item.target}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] animate-evolys-bar"
                      style={{
                        width: `${Math.min(100, item.score)}%`,
                        animationDelay: `${idx * 70}ms`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {report.atsChecks.length > 0 && (
            <div className="bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-2xl p-4 space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                {isEn ? 'Technical ATS Checks' : 'Vérifications techniques ATS'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {report.atsChecks.map((check) => (
                  <div
                    key={check.id || check.label}
                    className="flex items-center justify-between gap-2 text-xs p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)]"
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                      {check.status === 'passed' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--status-ok)' }} />
                      ) : check.status === 'warning' ? (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--status-warn)' }} />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--status-err)' }} />
                      )}
                      <span className="truncate">{check.label}</span>
                    </span>
                    <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-secondary)] shrink-0">
                      {check.pointsEarned}/{check.maxPoints}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] pt-1">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
            <span>
              {isEn
                ? 'Private contact details (email, phone, raw CV text) are hidden from temporary public share links.'
                : 'Les coordonnées privées (e-mail, téléphone, texte complet du CV) sont masquées de ce lien public temporaire.'}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
};
