import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { AppLanguage } from '../types';
import { SeasonalEventConfig, SeasonalEventId, SeasonalParticleKind } from '../utils/seasonalEvents';
import { EvolysEmblem } from './EvolysEmblem';

interface SeasonalAmbientOverlayProps {
  event: SeasonalEventConfig | null;
  burstTick?: number;
}

interface AmbientParticleSpec {
  id: number;
  leftPct: number;
  topPct: number;
  sizePx: number;
  durationSec: number;
  delaySec: number;
  driftPx: number;
  color: string;
  opacity: number;
}

interface BurstParticleSpec {
  id: number;
  tx: number;
  ty: number;
  rot: number;
  size: number;
  color: string;
}

function renderParticleShape(kind: SeasonalParticleKind, color: string, size: number) {
  switch (kind) {
    case 'snow':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path
            d="M12 2V22M2 12H22M4.9 4.9L19.1 19.1M19.1 4.9L4.9 19.1"
            stroke={color}
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M10 4.5L12 6.5L14 4.5M10 19.5L12 17.5L14 19.5M4.5 10L6.5 12L4.5 14M19.5 10L17.5 12L19.5 14"
            stroke={color}
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2.6" fill={color} stroke="#FFFFFF" strokeWidth="1" />
        </svg>
      );
    case 'fireworks':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path
            d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7Z"
            fill={color}
            stroke="#FFFFFF"
            strokeWidth="0.9"
          />
        </svg>
      );
    case 'hearts':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path
            d="M12 20.5C12 20.5 4 14.8 4 9.2C4 6.5 6.2 4.5 8.8 4.5C10.4 4.5 11.4 5.3 12 6.4C12.6 5.3 13.6 4.5 15.2 4.5C17.8 4.5 20 6.5 20 9.2C20 14.8 12 20.5 12 20.5Z"
            fill={color}
            stroke="#FFFFFF"
            strokeWidth="1"
          />
        </svg>
      );
    case 'mimosa':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="8" r="3.8" fill={color} />
          <circle cx="8" cy="14" r="3.5" fill={color} />
          <circle cx="16" cy="14" r="3.5" fill={color} />
          <circle cx="12" cy="12.5" r="2.4" fill="#FFFFFF" fillOpacity="0.82" />
        </svg>
      );
    case 'eggs':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <ellipse cx="12" cy="12.5" rx="6.4" ry="8.4" fill={color} />
          <path
            d="M7 12.5H17"
            stroke="#FFFFFF"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeOpacity="0.9"
          />
        </svg>
      );
    case 'lilies':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path
            d="M12 5C8.5 5 6.5 8.5 6.5 12.5H17.5C17.5 8.5 15.5 5 12 5Z"
            fill={color}
          />
          <circle cx="9.5" cy="15.5" r="2" fill={color} />
          <circle cx="14.5" cy="15.5" r="2" fill={color} />
        </svg>
      );
    case 'notes':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path
            d="M9 17V6L18 4V15"
            stroke={color}
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="7.5" cy="17.5" r="2.7" fill={color} />
          <circle cx="16.5" cy="15.5" r="2.7" fill={color} />
        </svg>
      );
    case 'leaves':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path d="M19 5C12 5 6 10 6 17C13 17 19 12 19 5Z" fill={color} />
          <path
            d="M6 18L14 10"
            stroke="#FFFFFF"
            strokeWidth="1.5"
            strokeOpacity="0.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'spooky':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path d="M15 4A7.5 7.5 0 1 0 20 15.5A6 6 0 1 1 15 4Z" fill={color} />
        </svg>
      );
  }
}

export const SeasonalAmbientOverlay: React.FC<SeasonalAmbientOverlayProps> = ({
  event,
  burstTick = 0,
}) => {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  });
  const [activeBurstId, setActiveBurstId] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (!burstTick || reducedMotion || !event) return;
    setActiveBurstId(burstTick);
    const timer = window.setTimeout(() => {
      setActiveBurstId((cur) => (cur === burstTick ? 0 : cur));
    }, 1300);
    return () => window.clearTimeout(timer);
  }, [burstTick, reducedMotion, event]);

  const ambientParticles = useMemo<AmbientParticleSpec[]>(() => {
    if (!event) return [];
    return Array.from({ length: 22 }, (_, idx) => {
      const seed = (idx * 37 + event.id.length * 13) % 97;
      const color = event.particleColors[idx % event.particleColors.length];
      return {
        id: idx,
        leftPct: 2 + ((idx * 4.5 + (seed % 4)) % 95),
        topPct: 6 + ((seed * 3) % 84),
        sizePx: event.particleKind === 'snow' ? 14 + (idx % 3) * 4 : 15 + (idx % 3) * 3,
        durationSec: 9 + (idx % 5) * 2.1,
        delaySec: -((idx * 1.15) % 9),
        driftPx: (idx % 2 === 0 ? 1 : -1) * (16 + (idx % 4) * 9),
        color,
        opacity: 0.68 + (idx % 3) * 0.1,
      };
    });
  }, [event]);

  const burstParticles = useMemo<BurstParticleSpec[]>(() => {
    if (!event || !activeBurstId) return [];
    return Array.from({ length: 18 }, (_, idx) => {
      const angle = (idx / 18) * Math.PI * 2;
      const radius = 64 + (idx % 3) * 42;
      return {
        id: idx,
        tx: Math.round(Math.cos(angle) * radius),
        ty: Math.round(Math.sin(angle) * radius + 10),
        rot: (idx % 2 === 0 ? 1 : -1) * (120 + idx * 14),
        size: 16 + (idx % 3) * 4,
        color: event.particleColors[idx % event.particleColors.length],
      };
    });
  }, [event, activeBurstId]);

  if (!event) return null;

  if (reducedMotion) {
    return (
      <div
        aria-hidden="true"
        className="fixed inset-0 z-[35] pointer-events-none overflow-hidden select-none"
      >
        {ambientParticles.slice(0, 6).map((p) => (
          <div
            key={`${event.id}-static-${p.id}`}
            className="absolute drop-shadow-[0_2px_4px_rgba(15,23,42,0.2)]"
            style={{
              left: `${p.leftPct}%`,
              top: `${p.topPct}%`,
              opacity: 0.72,
            }}
          >
            {renderParticleShape(event.particleKind, p.color, p.sizePx)}
          </div>
        ))}
      </div>
    );
  }

  const isTwinkleMode = event.particleKind === 'fireworks';
  const isRisingMode =
    event.particleKind === 'hearts' || event.particleKind === 'notes';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[35] pointer-events-none overflow-hidden select-none"
    >
      {ambientParticles.map((p) => {
        if (isTwinkleMode) {
          return (
            <div
              key={`${event.id}-twinkle-${p.id}`}
              className="absolute animate-seasonal-twinkle drop-shadow-[0_2px_4px_rgba(15,23,42,0.22)]"
              style={
                {
                  left: `${p.leftPct}%`,
                  top: `${p.topPct}%`,
                  opacity: p.opacity,
                  '--twinkle-duration': `${2.4 + (p.id % 4) * 0.65}s`,
                  '--fall-delay': `${p.delaySec}s`,
                } as React.CSSProperties
              }
            >
              {renderParticleShape(event.particleKind, p.color, p.sizePx)}
            </div>
          );
        }

        return (
          <div
            key={`${event.id}-flow-${p.id}`}
            className={`absolute drop-shadow-[0_2px_4px_rgba(15,23,42,0.2)] ${
              isRisingMode ? 'animate-seasonal-rise' : 'animate-seasonal-fall'
            }`}
            style={
              {
                left: `${p.leftPct}%`,
                top: 0,
                opacity: p.opacity,
                '--fall-duration': `${p.durationSec}s`,
                '--fall-delay': `${p.delaySec}s`,
                '--drift-x': `${p.driftPx}px`,
              } as React.CSSProperties
            }
          >
            {renderParticleShape(event.particleKind, p.color, p.sizePx)}
          </div>
        );
      })}

      {activeBurstId > 0 && (
        <>
          <div
            key={`burst-top-${activeBurstId}`}
            className="absolute top-14 left-16 sm:left-32"
          >
            {burstParticles.map((bp) => (
              <span
                key={bp.id}
                className="absolute animate-seasonal-burst drop-shadow-sm"
                style={
                  {
                    '--burst-x': `${bp.tx}px`,
                    '--burst-y': `${bp.ty}px`,
                    '--burst-rot': `${bp.rot}deg`,
                  } as React.CSSProperties
                }
              >
                {renderParticleShape(event.particleKind, bp.color, bp.size)}
              </span>
            ))}
          </div>
          <div
            key={`burst-center-${activeBurstId}`}
            className="absolute top-28 left-1/2 -translate-x-1/2"
          >
            {burstParticles.map((bp) => (
              <span
                key={`c-${bp.id}`}
                className="absolute animate-seasonal-burst drop-shadow-sm"
                style={
                  {
                    '--burst-x': `${bp.tx}px`,
                    '--burst-y': `${bp.ty}px`,
                    '--burst-rot': `${bp.rot}deg`,
                  } as React.CSSProperties
                }
              >
                {renderParticleShape(event.particleKind, bp.color, bp.size)}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

function renderEventDoodleScene(event: SeasonalEventConfig) {
  switch (event.id) {
    case 'christmas':
      return (
        <svg
          width="112"
          height="68"
          viewBox="0 0 112 68"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          {/* Hanging garland string lights */}
          <path
            d="M4 12 Q28 24 56 12 Q84 24 108 12"
            stroke="#15803D"
            strokeWidth="2.4"
            strokeLinecap="round"
            fill="none"
          />
          {[
            { cx: 14, cy: 16, fill: '#EF4444', delay: '0s' },
            { cx: 32, cy: 18, fill: '#FACC15', delay: '0.45s' },
            { cx: 56, cy: 12, fill: '#38BDF8', delay: '0.9s' },
            { cx: 80, cy: 18, fill: '#EF4444', delay: '0.25s' },
            { cx: 98, cy: 16, fill: '#FACC15', delay: '0.7s' },
          ].map((bulb, i) => (
            <circle
              key={i}
              cx={bulb.cx}
              cy={bulb.cy}
              r="3.2"
              fill={bulb.fill}
              className="animate-garland-glow"
              style={{ '--glow-delay': bulb.delay } as React.CSSProperties}
            />
          ))}

          {/* Evergreen Christmas Tree */}
          <rect x="40" y="54" width="6" height="8" rx="1.5" fill="#92400E" />
          <path d="M24 55 L43 34 L62 55 Z" fill="#15803D" />
          <path d="M27 44 L43 25 L59 44 Z" fill="#16A34A" />
          <path d="M31 33 L43 17 L55 33 Z" fill="#22C55E" />

          {/* Star topper */}
          <path
            d="M43 10 L44.7 14.3 L49 16 L44.7 17.7 L43 22 L41.3 17.7 L37 16 L41.3 14.3 Z"
            fill="#FACC15"
            className="animate-garland-glow"
          />

          {/* Tree ornaments */}
          <circle cx="38" cy="36" r="2.6" fill="#EF4444" />
          <circle cx="48" cy="40" r="2.6" fill="#FACC15" />
          <circle cx="35" cy="49" r="2.6" fill="#38BDF8" />
          <circle cx="49" cy="50" r="2.6" fill="#EF4444" />

          {/* Wrapped holiday gift boxes */}
          <g className="animate-doodle-sway">
            <rect x="70" y="42" width="18" height="18" rx="3" fill="#E11D48" />
            <rect x="77.5" y="42" width="3" height="18" fill="#FDE047" />
            <rect x="70" y="49.5" width="18" height="3" fill="#FDE047" />
            <path d="M79 42 C75 37 72 41 79 42 C86 41 83 37 79 42 Z" fill="#FDE047" />
          </g>
          <rect x="14" y="48" width="12" height="12" rx="2.5" fill="#0EA5E9" />
          <rect x="19" y="48" width="2.2" height="12" fill="#FFFFFF" />
        </svg>
      );
    case 'new_year':
      return (
        <svg width="112" height="68" viewBox="0 0 112 68" fill="none" aria-hidden="true" className="shrink-0">
          <path
            d="M30 14 L33 22 L41 25 L33 28 L30 36 L27 28 L19 25 L27 22 Z"
            fill="#F59E0B"
            className="animate-garland-glow"
          />
          <path
            d="M78 18 L81 27 L90 30 L81 33 L78 42 L75 33 L66 30 L75 27 Z"
            fill="#2563EB"
            className="animate-garland-glow"
            style={{ '--glow-delay': '0.5s' } as React.CSSProperties}
          />
          <path
            d="M56 36 L58 42 L64 44 L58 46 L56 52 L54 46 L48 44 L54 42 Z"
            fill="#DB2777"
            className="animate-garland-glow"
            style={{ '--glow-delay': '0.9s' } as React.CSSProperties}
          />
          <circle cx="20" cy="48" r="3" fill="#059669" />
          <circle cx="95" cy="48" r="3" fill="#F59E0B" />
          <path d="M22 58 Q56 44 90 58" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="4 4" />
        </svg>
      );
    case 'valentine':
      return (
        <svg width="112" height="68" viewBox="0 0 112 68" fill="none" aria-hidden="true" className="shrink-0">
          <g className="animate-doodle-sway">
            <path
              d="M56 54 C56 54 34 39 34 25 C34 18 39.5 13 46 13 C50.5 13 54 15.5 56 18.8 C58 15.5 61.5 13 66 13 C72.5 13 78 18 78 25 C78 39 56 54 56 54 Z"
              fill="#E11D48"
            />
          </g>
          <path
            d="M24 38 C24 38 15 31 15 24.5 C15 21 17.8 18.5 21 18.5 C23 18.5 23.8 19.8 24 20.8 C24.2 19.8 25 18.5 27 18.5 C30.2 18.5 33 21 33 24.5 C33 31 24 38 24 38 Z"
            fill="#F472B6"
            className="animate-garland-glow"
          />
          <path
            d="M89 34 C89 34 81 28 81 22 C81 19 83.4 16.5 86.2 16.5 C88 16.5 88.8 17.6 89 18.5 C89.2 17.6 90 16.5 91.8 16.5 C94.6 16.5 97 19 97 22 C97 28 89 34 89 34 Z"
            fill="#FB7185"
            className="animate-garland-glow"
            style={{ '--glow-delay': '0.6s' } as React.CSSProperties}
          />
        </svg>
      );
    case 'womens_day':
      return (
        <svg width="112" height="68" viewBox="0 0 112 68" fill="none" aria-hidden="true" className="shrink-0">
          <path d="M22 58 Q54 34 90 22" stroke="#16A34A" strokeWidth="2.6" strokeLinecap="round" />
          <g className="animate-doodle-sway">
            <circle cx="42" cy="36" r="6" fill="#FACC15" />
            <circle cx="52" cy="28" r="7" fill="#FACC15" />
            <circle cx="64" cy="34" r="5.5" fill="#FDE047" />
            <circle cx="75" cy="23" r="6.5" fill="#FACC15" />
            <circle cx="84" cy="31" r="5" fill="#F59E0B" />
          </g>
          <circle cx="28" cy="24" r="5" fill="#9333EA" className="animate-garland-glow" />
          <circle cx="92" cy="48" r="4.5" fill="#DB2777" className="animate-garland-glow" style={{ '--glow-delay': '0.5s' } as React.CSSProperties} />
        </svg>
      );
    case 'easter':
      return (
        <svg width="112" height="68" viewBox="0 0 112 68" fill="none" aria-hidden="true" className="shrink-0">
          <path d="M12 58 Q56 50 100 58" stroke="#16A34A" strokeWidth="4" strokeLinecap="round" />
          <g className="animate-doodle-sway">
            <ellipse cx="40" cy="42" rx="11" ry="15" fill="#EC4899" />
            <path d="M30 42 H50" stroke="#FFFFFF" strokeWidth="2.4" />
            <ellipse cx="64" cy="40" rx="12" ry="16" fill="#0EA5E9" />
            <path d="M53 38 L58 43 L64 38 L70 43 L75 38" stroke="#FDE047" strokeWidth="2.2" fill="none" />
          </g>
          <ellipse cx="86" cy="45" rx="9.5" ry="13" fill="#FACC15" />
          <circle cx="20" cy="22" r="3" fill="#10B981" className="animate-garland-glow" />
        </svg>
      );
    default:
      return (
        <svg width="112" height="68" viewBox="0 0 112 68" fill="none" aria-hidden="true" className="shrink-0">
          <circle cx="32" cy="34" r="18" fill={event.accentFrom} fillOpacity="0.18" />
          <circle cx="74" cy="34" r="22" fill={event.accentTo} fillOpacity="0.18" />
          <g className="animate-doodle-sway">
            <path
              d="M56 14 L59.5 26.5 L72 30 L59.5 33.5 L56 46 L52.5 33.5 L40 30 L52.5 26.5 Z"
              fill={event.accentFrom}
            />
          </g>
          <circle cx="24" cy="22" r="4" fill={event.accentTo} className="animate-garland-glow" />
          <circle cx="88" cy="44" r="4" fill={event.accentFrom} className="animate-garland-glow" style={{ '--glow-delay': '0.6s' } as React.CSSProperties} />
        </svg>
      );
  }
}

interface SeasonalDoodleBannerProps {
  event: SeasonalEventConfig | null;
  language: AppLanguage;
  onCelebrate: () => void;
  forceShowTick?: number;
}

export const SeasonalDoodleBanner: React.FC<SeasonalDoodleBannerProps> = ({
  event,
  language,
  onCelebrate,
  forceShowTick = 0,
}) => {
  const isEn = language === 'en';
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!event) return;
    try {
      const flag = sessionStorage.getItem(`evolys_seasonal_banner_dismissed_${event.id}`);
      setDismissed(flag === '1');
    } catch {
      setDismissed(false);
    }
  }, [event?.id]);

  useEffect(() => {
    if (!forceShowTick || !event) return;
    setDismissed(false);
    try {
      sessionStorage.removeItem(`evolys_seasonal_banner_dismissed_${event.id}`);
    } catch {
      // Ignore storage limits
    }
  }, [forceShowTick, event]);

  if (!event || dismissed) return null;

  const title = isEn ? event.titleEn : event.titleFr;
  const periodLabel = isEn ? event.periodLabelEn : event.periodLabelFr;
  const greeting = isEn ? event.greetingEn : event.greetingFr;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(`evolys_seasonal_banner_dismissed_${event.id}`, '1');
    } catch {
      // Ignore storage limits
    }
  };

  return (
    <section
      aria-label={title}
      className="relative overflow-hidden rounded-[22px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-5 sm:py-4 animate-evolys-enter"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.09]"
        style={{
          background: `linear-gradient(125deg, ${event.accentFrom} 0%, transparent 55%, ${event.accentTo} 100%)`,
        }}
      />

      <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="relative flex items-center gap-2 shrink-0">
            <EvolysEmblem size={48} mood="happy" seasonalEvent={event} />
            <div className="hidden xs:block sm:block">
              {renderEventDoodleScene(event)}
            </div>
          </div>

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
              <h2 className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)] tracking-tight">
                {title}
              </h2>
              <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                ·
              </span>
              <span className="text-[11.5px] font-medium text-[var(--text-secondary)] tabular-nums">
                {periodLabel}
              </span>
            </div>
            <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] leading-snug max-w-2xl">
              {greeting}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={onCelebrate}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-white text-xs font-semibold shadow-xs hover:brightness-110 active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
            style={{
              background: `linear-gradient(135deg, ${event.accentFrom}, ${event.accentTo})`,
            }}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{isEn ? 'Celebrate' : 'Animer'}</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label={isEn ? 'Hide banner' : 'Masquer la bannière'}
            title={isEn ? 'Hide' : 'Masquer'}
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </section>
  );
};

interface SeasonalBrandDoodleProps {
  event: SeasonalEventConfig | null;
  language: AppLanguage;
  onCelebrate: () => void;
  onReopenBanner?: () => void;
}

export const SeasonalBrandDoodle: React.FC<SeasonalBrandDoodleProps> = ({
  event,
  language,
  onCelebrate,
  onReopenBanner,
}) => {
  const [cardOpen, setCardOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const isEn = language === 'en';

  useEffect(() => {
    if (!cardOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(ev.target as Node)) {
        setCardOpen(false);
      }
    };
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setCardOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [cardOpen]);

  if (!event) return null;

  const shortTag = isEn ? event.shortTagEn : event.shortTagFr;
  const title = isEn ? event.titleEn : event.titleFr;
  const periodLabel = isEn ? event.periodLabelEn : event.periodLabelFr;
  const greeting = isEn ? event.greetingEn : event.greetingFr;

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          onCelebrate();
          onReopenBanner?.();
          setCardOpen((cur) => !cur);
        }}
        title={title}
        aria-label={title}
        aria-expanded={cardOpen}
        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-[var(--bg-surface)]/95 hover:bg-[var(--bg-surface)] border shadow-2xs transition-all active:scale-[0.96] whitespace-nowrap shrink-0 cursor-pointer"
        style={{
          borderColor: `${event.accentFrom}55`,
        }}
      >
        <EvolysEmblem size={26} mood="happy" seasonalEvent={event} />
        <span
          className="hidden sm:inline text-[11.5px] font-bold tracking-tight"
          style={{ color: event.accentFrom }}
        >
          {shortTag}
        </span>
      </button>

      {cardOpen && (
        <div
          role="dialog"
          aria-label={title}
          className="absolute left-0 mt-2.5 w-[min(330px,calc(100vw-24px))] rounded-[20px] tg-glass border border-[var(--border-strong)] shadow-xl p-4 z-50 animate-evolys-enter"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <EvolysEmblem size={42} mood="happy" seasonalEvent={event} />
              <div className="min-w-0">
                <h3 className="text-[14px] font-bold text-[var(--text-primary)] leading-tight truncate">
                  {title}
                </h3>
                <p className="text-[11px] font-medium text-[var(--text-tertiary)] mt-0.5">
                  {periodLabel}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCardOpen(false)}
              aria-label={isEn ? 'Close' : 'Fermer'}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-grouped)] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="mt-2.5 flex justify-center">
            {renderEventDoodleScene(event)}
          </div>

          <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            {greeting}
          </p>

          <div className="mt-3.5 flex items-center justify-end">
            <button
              type="button"
              onClick={() => onCelebrate()}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-white text-xs font-semibold shadow-xs active:scale-[0.97] transition-transform cursor-pointer"
              style={{
                background: `linear-gradient(135deg, ${event.accentFrom}, ${event.accentTo})`,
              }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {isEn ? 'Celebrate' : 'Animer'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
