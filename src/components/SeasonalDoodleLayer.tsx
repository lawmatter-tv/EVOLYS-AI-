import React, { useMemo, useState } from 'react';
import { Pause, Play, Sparkles, X } from 'lucide-react';
import { AppLanguage } from '../types';
import { SeasonalEventId, SeasonalEventInfo } from '../utils/seasonalEvents';
import { EvolysEmblem } from './EvolysEmblem';

interface SeasonalAmbientOverlayProps {
  event: SeasonalEventInfo | null;
  enabled: boolean;
}

interface AmbientParticleSpec {
  id: number;
  leftPct: number;
  sizePx: number;
  durationSec: number;
  delaySec: number;
  swayPx: number;
  opacity: number;
  variant: 'flake' | 'dot' | 'star' | 'heart' | 'petal';
  color: string;
}

function buildParticlesForEvent(eventId: SeasonalEventId): AmbientParticleSpec[] {
  const count = 26;
  const specs: AmbientParticleSpec[] = [];

  for (let i = 0; i < count; i += 1) {
    // Deterministic pseudo-random spread for zero layout shift or render jitter
    const seedA = ((i * 37 + 13) % 97) / 97;
    const seedB = ((i * 53 + 7) % 89) / 89;
    const seedC = ((i * 71 + 19) % 83) / 83;

    let variant: AmbientParticleSpec['variant'] = 'dot';
    let color = '#FFFFFF';

    switch (eventId) {
      case 'noel':
        variant = i % 3 === 0 ? 'flake' : i % 5 === 0 ? 'star' : 'dot';
        color =
          i % 7 === 0
            ? '#FBBF24'
            : i % 2 === 0
              ? '#FFFFFF'
              : '#7DD3FC';
        break;
      case 'nouvel_an':
        variant = i % 2 === 0 ? 'star' : 'dot';
        color = i % 3 === 0 ? '#F59E0B' : i % 2 === 0 ? '#38BDF8' : '#FDE68A';
        break;
      case 'saint_valentin':
        variant = i % 2 === 0 ? 'heart' : 'petal';
        color = i % 3 === 0 ? '#E11D48' : '#FB7185';
        break;
      case 'journee_femme':
        variant = i % 3 === 0 ? 'star' : 'petal';
        color = i % 3 === 0 ? '#7C3AED' : i % 2 === 0 ? '#EC4899' : '#F59E0B';
        break;
      case 'paques':
        variant = 'petal';
        color = i % 3 === 0 ? '#10B981' : i % 2 === 0 ? '#F472B6' : '#FBBF24';
        break;
      case 'fete_travail':
        variant = i % 2 === 0 ? 'petal' : 'dot';
        color = i % 3 === 0 ? '#10B981' : '#F59E0B';
        break;
      case 'halloween':
        variant = i % 3 === 0 ? 'star' : 'dot';
        color = i % 2 === 0 ? '#EA580C' : '#A855F7';
        break;
    }

    specs.push({
      id: i,
      leftPct: Math.round((2 + seedA * 95) * 10) / 10,
      sizePx:
        variant === 'flake' || variant === 'heart' || variant === 'petal'
          ? Math.round(11 + seedB * 9)
          : Math.round(5 + seedB * 6),
      durationSec: Math.round((8.5 + seedC * 7.5) * 10) / 10,
      delaySec: -Math.round(seedA * 12 * 10) / 10,
      swayPx: Math.round((seedB - 0.5) * 44),
      opacity: Math.round((0.46 + seedC * 0.44) * 100) / 100,
      variant,
      color,
    });
  }

  return specs;
}

const renderParticleGlyph = (p: AmbientParticleSpec) => {
  if (p.variant === 'flake') {
    return (
      <svg
        width={p.sizePx}
        height={p.sizePx}
        viewBox="0 0 24 24"
        fill="none"
        style={{ filter: 'drop-shadow(0 1px 3px rgba(0, 122, 255, 0.35))' }}
      >
        <path
          d="M12 2V22M3.34 7L20.66 17M20.66 7L3.34 17M9.5 4.5L12 7L14.5 4.5M9.5 19.5L12 17L14.5 19.5"
          stroke={p.color}
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (p.variant === 'star') {
    return (
      <svg width={p.sizePx} height={p.sizePx} viewBox="0 0 24 24" fill="none">
        <path
          d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
          fill={p.color}
        />
      </svg>
    );
  }
  if (p.variant === 'heart') {
    return (
      <svg width={p.sizePx} height={p.sizePx} viewBox="0 0 24 24" fill="none">
        <path
          d="M12 20.5C12 20.5 4 15.2 4 9.5C4 6.5 6.4 4.5 9 4.5C10.7 4.5 12 5.5 12 6.8C12 5.5 13.3 4.5 15 4.5C17.6 4.5 20 6.5 20 9.5C20 15.2 12 20.5 12 20.5Z"
          fill={p.color}
        />
      </svg>
    );
  }
  if (p.variant === 'petal') {
    return (
      <svg width={p.sizePx} height={p.sizePx} viewBox="0 0 24 24" fill="none">
        <path
          d="M12 3C16.5 6.5 18 12.5 12 21C6 12.5 7.5 6.5 12 3Z"
          fill={p.color}
        />
      </svg>
    );
  }
  return (
    <span
      className="block rounded-full"
      style={{
        width: p.sizePx,
        height: p.sizePx,
        backgroundColor: p.color,
        boxShadow:
          p.color === '#FFFFFF'
            ? '0 0 8px rgba(56, 174, 255, 0.5)'
            : `0 0 8px ${p.color}`,
      }}
    />
  );
};

export const SeasonalAmbientOverlay: React.FC<SeasonalAmbientOverlayProps> = ({
  event,
  enabled,
}) => {
  const particles = useMemo(
    () => (event ? buildParticlesForEvent(event.id) : []),
    [event]
  );

  if (!event || !enabled) return null;

  const isRising = event.id === 'saint_valentin' || event.id === 'nouvel_an';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[35] pointer-events-none overflow-hidden no-print select-none"
    >
      {/* Subtle festive top string glow strip (non-blocking, <= 4px height) */}
      {event.id === 'noel' && (
        <div
          className="absolute top-0 inset-x-0 h-[3px] opacity-85"
          style={{
            background:
              'linear-gradient(90deg, #D62828 0%, #FBBF24 25%, #15803D 50%, #38AEFF 75%, #D62828 100%)',
          }}
        />
      )}

      {particles.map((p) => (
        <div
          key={`${event.id}-${p.id}`}
          className={isRising ? 'evolys-seasonal-rise' : 'evolys-seasonal-fall'}
          style={
            {
              left: `${p.leftPct}%`,
              opacity: p.opacity,
              animationDuration: `${p.durationSec}s`,
              animationDelay: `${p.delaySec}s`,
              '--evolys-sway': `${p.swayPx}px`,
            } as React.CSSProperties
          }
        >
          {renderParticleGlyph(p)}
        </div>
      ))}
    </div>
  );
};

interface SeasonalDoodleCardProps {
  event: SeasonalEventInfo | null;
  language: AppLanguage;
  animationsEnabled: boolean;
  onToggleAnimations: () => void;
  compact?: boolean;
}

export const SeasonalDoodleCard: React.FC<SeasonalDoodleCardProps> = ({
  event,
  language,
  animationsEnabled,
  onToggleAnimations,
  compact = false,
}) => {
  const [burstTick, setBurstTick] = useState(0);
  const [messageIndex, setMessageIndex] = useState(0);
  const [dismissedBanner, setDismissedBanner] = useState(false);

  if (!event || dismissedBanner) return null;

  const isEn = language === 'en';
  const cheers = event.cheerMessages[isEn ? 'en' : 'fr'];
  const activeCheer = cheers[messageIndex % cheers.length];

  const handleDoodleInteract = () => {
    setBurstTick((t) => t + 1);
    setMessageIndex((idx) => (idx + 1) % cheers.length);
  };

  return (
    <section
      aria-label={event.title[isEn ? 'en' : 'fr']}
      className={`relative overflow-hidden tg-group ${
        compact ? 'p-3.5 sm:p-4' : 'p-4 sm:p-5'
      } transition-all`}
      style={{
        borderColor: event.primaryColor + '38',
        boxShadow: `0 12px 32px ${event.glowRgba}`,
      }}
    >
      {/* Subtle Google Doodle radial highlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-12 -left-10 w-44 h-44 rounded-full blur-2xl opacity-35"
        style={{ backgroundColor: event.primaryColor }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-12 -right-10 w-40 h-40 rounded-full blur-2xl opacity-25"
        style={{ backgroundColor: event.secondaryColor }}
      />

      <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          {/* Interactive Google-Doodle Emblem Button */}
          <button
            type="button"
            onClick={handleDoodleInteract}
            title={
              isEn
                ? 'Tap to trigger seasonal Doodle animation'
                : 'Cliquez pour lancer l’animation saisonnière'
            }
            aria-label={
              isEn
                ? 'Interactive EVOLYS seasonal Doodle'
                : 'Animation interactive EVOLYS de saison'
            }
            className="relative shrink-0 rounded-2xl p-1.5 bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:scale-[1.06] active:scale-[0.95] transition-transform cursor-pointer"
          >
            <div key={burstTick} className={burstTick > 0 ? 'evolys-doodle-pop' : ''}>
              <EvolysEmblem size={compact ? 44 : 50} mood="happy" />
            </div>

            {burstTick > 0 && (
              <span
                key={`burst-${burstTick}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
              >
                {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                  <span
                    key={deg}
                    className="evolys-doodle-spark"
                    style={
                      {
                        '--spark-angle': `${deg}deg`,
                        backgroundColor:
                          deg % 90 === 0 ? event.primaryColor : event.accentColor,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </span>
            )}
          </button>

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.06em]"
                style={{ color: event.primaryColor }}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                {event.badgeText[isEn ? 'en' : 'fr']}
              </span>
              <span className="text-[11px] font-mono-tabular font-semibold text-[var(--text-tertiary)]">
                · {event.periodLabel[isEn ? 'en' : 'fr']}
              </span>
            </div>

            <h2 className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)] leading-snug">
              {event.title[isEn ? 'en' : 'fr']}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {burstTick > 0 ? activeCheer : event.subtitle[isEn ? 'en' : 'fr']}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={handleDoodleInteract}
            className="min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-semibold text-white transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: event.primaryColor }}
          >
            {isEn ? 'Animate' : 'Animer'}
          </button>
          <button
            type="button"
            onClick={onToggleAnimations}
            aria-pressed={animationsEnabled}
            className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer whitespace-nowrap"
          >
            {animationsEnabled ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>{isEn ? 'Pause FX' : 'Pause'}</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>{isEn ? 'Resume FX' : 'Activer'}</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setDismissedBanner(true)}
            aria-label={isEn ? 'Dismiss seasonal card' : 'Masquer la carte saisonnière'}
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-xl text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </section>
  );
};
