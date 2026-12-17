import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { AppLanguage } from '../types';
import { SeasonalEventConfig, SeasonalParticleKind } from '../utils/seasonalEvents';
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
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="12" cy="12" r="2.2" fill={color} />
        </svg>
      );
    case 'fireworks':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path
            d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8Z"
            fill={color}
          />
        </svg>
      );
    case 'hearts':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path
            d="M12 20.5C12 20.5 4 14.8 4 9.2C4 6.5 6.2 4.5 8.8 4.5C10.4 4.5 11.4 5.3 12 6.4C12.6 5.3 13.6 4.5 15.2 4.5C17.8 4.5 20 6.5 20 9.2C20 14.8 12 20.5 12 20.5Z"
            fill={color}
          />
        </svg>
      );
    case 'mimosa':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="8" r="3.6" fill={color} />
          <circle cx="8" cy="14" r="3.4" fill={color} />
          <circle cx="16" cy="14" r="3.4" fill={color} />
          <circle cx="12" cy="12.5" r="2.4" fill="#FFFFFF" fillOpacity="0.65" />
        </svg>
      );
    case 'eggs':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <ellipse cx="12" cy="12.5" rx="6.2" ry="8.2" fill={color} />
          <path
            d="M7 12.5H17"
            stroke="#FFFFFF"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeOpacity="0.85"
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
          <circle cx="9.5" cy="15" r="1.8" fill={color} />
          <circle cx="14.5" cy="15" r="1.8" fill={color} />
        </svg>
      );
    case 'notes':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path
            d="M9 17V6L18 4V15"
            stroke={color}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="7.5" cy="17.5" r="2.6" fill={color} />
          <circle cx="16.5" cy="15.5" r="2.6" fill={color} />
        </svg>
      );
    case 'leaves':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path
            d="M19 5C12 5 6 10 6 17C13 17 19 12 19 5Z"
            fill={color}
          />
          <path
            d="M6 18L14 10"
            stroke="#FFFFFF"
            strokeWidth="1.4"
            strokeOpacity="0.65"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'spooky':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path
            d="M15 4A7.5 7.5 0 1 0 20 15.5A6 6 0 1 1 15 4Z"
            fill={color}
          />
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
    return Array.from({ length: 16 }, (_, idx) => {
      const seed = (idx * 37 + event.id.length * 13) % 97;
      const color = event.particleColors[idx % event.particleColors.length];
      return {
        id: idx,
        leftPct: 3 + ((idx * 6.1 + (seed % 5)) % 93),
        topPct: 6 + ((seed * 3) % 82),
        sizePx: event.particleKind === 'snow' ? 11 + (idx % 3) * 3 : 12 + (idx % 3) * 3,
        durationSec: 10 + (idx % 5) * 2.2,
        delaySec: -((idx * 1.35) % 10),
        driftPx: (idx % 2 === 0 ? 1 : -1) * (14 + (idx % 4) * 8),
        color,
        opacity: 0.42 + (idx % 3) * 0.14,
      };
    });
  }, [event]);

  const burstParticles = useMemo<BurstParticleSpec[]>(() => {
    if (!event || !activeBurstId) return [];
    return Array.from({ length: 16 }, (_, idx) => {
      const angle = (idx / 16) * Math.PI * 2;
      const radius = 56 + (idx % 3) * 36;
      return {
        id: idx,
        tx: Math.round(Math.cos(angle) * radius),
        ty: Math.round(Math.sin(angle) * radius + 12),
        rot: (idx % 2 === 0 ? 1 : -1) * (120 + idx * 14),
        size: 13 + (idx % 3) * 3,
        color: event.particleColors[idx % event.particleColors.length],
      };
    });
  }, [event, activeBurstId]);

  if (!event || reducedMotion) return null;

  const isTwinkleMode = event.particleKind === 'fireworks';
  const isRisingMode =
    event.particleKind === 'hearts' || event.particleKind === 'notes';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[5] pointer-events-none overflow-hidden select-none"
    >
      {ambientParticles.map((p) => {
        if (isTwinkleMode) {
          return (
            <div
              key={`${event.id}-twinkle-${p.id}`}
              className="absolute animate-seasonal-twinkle drop-shadow-[0_1px_2px_rgba(15,23,42,0.16)]"
              style={
                {
                  left: `${p.leftPct}%`,
                  top: `${p.topPct}%`,
                  opacity: p.opacity,
                  '--twinkle-duration': `${2.6 + (p.id % 4) * 0.7}s`,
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
            className={`absolute drop-shadow-[0_1px_2px_rgba(15,23,42,0.14)] ${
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
        <div
          key={`burst-${activeBurstId}`}
          className="absolute top-12 left-16 sm:left-32"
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
      )}
    </div>
  );
};

interface SeasonalBrandDoodleProps {
  event: SeasonalEventConfig | null;
  language: AppLanguage;
  onCelebrate: () => void;
}

export const SeasonalBrandDoodle: React.FC<SeasonalBrandDoodleProps> = ({
  event,
  language,
  onCelebrate,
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
          setCardOpen((cur) => !cur);
        }}
        title={title}
        aria-label={title}
        aria-expanded={cardOpen}
        className="inline-flex items-center gap-1.5 px-1.5 sm:px-2.5 py-1 rounded-full bg-[var(--bg-surface)]/85 hover:bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-2xs transition-all active:scale-[0.96] whitespace-nowrap shrink-0 cursor-pointer"
      >
        <EvolysEmblem size={24} mood="happy" seasonalEvent={event} />
        <span className="hidden lg:inline text-[11px] font-semibold text-[var(--text-primary)] tracking-tight">
          {shortTag}
        </span>
      </button>

      {cardOpen && (
        <div
          role="dialog"
          aria-label={title}
          className="absolute left-0 mt-2.5 w-[min(320px,calc(100vw-24px))] rounded-[20px] tg-glass border border-[var(--border-strong)] shadow-xl p-4 z-50 animate-evolys-enter"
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

          <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            {greeting}
          </p>

          <div className="mt-3.5 flex items-center justify-end">
            <button
              type="button"
              onClick={() => onCelebrate()}
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-white text-xs font-semibold shadow-xs active:scale-[0.97] transition-transform cursor-pointer"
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
