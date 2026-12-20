import React, { useEffect, useMemo, useState } from 'react';
import { Pause, Play, RefreshCw, X } from 'lucide-react';
import { AppLanguage } from '../types';
import {
  SEASONAL_VARIANTS_BY_EVENT,
  SeasonalEventInfo,
  SeasonalParticleShape,
  SeasonalVariantPreference,
  SeasonalVariantSpec,
  readSeasonalVariantPreference,
  resolveSeasonalVariant,
  writeSeasonalVariantPreference,
} from '../utils/seasonalEvents';
import { EvolysEmblem } from './EvolysEmblem';
import { SeasonalMiniScene } from './SeasonalMiniScene';

export const SEASONAL_VARIANT_EVENT = 'evolys:seasonal-variant-change';

export function dispatchSeasonalVariantChange(pref: SeasonalVariantPreference): void {
  writeSeasonalVariantPreference(pref);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<SeasonalVariantPreference>(SEASONAL_VARIANT_EVENT, { detail: pref }));
  }
}

function useSeasonalVariantPreference(): [
  SeasonalVariantPreference,
  (next: SeasonalVariantPreference) => void,
] {
  const [pref, setPref] = useState<SeasonalVariantPreference>(() =>
    readSeasonalVariantPreference()
  );

  useEffect(() => {
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<SeasonalVariantPreference>).detail;
      if (detail === 'auto' || detail === 0 || detail === 1 || detail === 2) {
        setPref(detail);
      } else {
        setPref(readSeasonalVariantPreference());
      }
    };
    window.addEventListener(SEASONAL_VARIANT_EVENT, onChange);
    return () => window.removeEventListener(SEASONAL_VARIANT_EVENT, onChange);
  }, []);

  const update = (next: SeasonalVariantPreference) => {
    setPref(next);
    dispatchSeasonalVariantChange(next);
  };

  return [pref, update];
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (ev: MediaQueryListEvent) => setReduced(ev.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

function useDocumentHidden(): boolean {
  const [hidden, setHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  return hidden;
}

interface SeasonalAmbientOverlayProps {
  event: SeasonalEventInfo | null;
  enabled: boolean;
}

interface AmbientParticleSpec {
  id: number;
  leftPct: number;
  topPct: number;
  sizePx: number;
  durationSec: number;
  delaySec: number;
  swayPx: number;
  opacity: number;
  variant: SeasonalParticleShape;
  color: string;
}

function buildParticlesForVariant(spec: SeasonalVariantSpec): AmbientParticleSpec[] {
  const count = Math.min(28, Math.max(12, spec.particleCount));
  const out: AmbientParticleSpec[] = [];

  for (let i = 0; i < count; i += 1) {
    // Deterministic pseudo-random spread for zero layout shift or render jitter
    const seedA = ((i * 37 + 13) % 97) / 97;
    const seedB = ((i * 53 + 7) % 89) / 89;
    const seedC = ((i * 71 + 19) % 83) / 83;

    const variant = spec.shapes[i % spec.shapes.length];
    const color = spec.colors[i % spec.colors.length];
    const isLargeGlyph =
      variant === 'flake' || variant === 'heart' || variant === 'petal' || variant === 'ribbon';

    const baseDuration =
      spec.motion === 'twinkle' ? 2.6 + seedC * 3.4 : spec.motion === 'drift' ? 11 + seedC * 8 : 8.5 + seedC * 7.5;

    out.push({
      id: i,
      leftPct: Math.round((2 + seedA * 95) * 10) / 10,
      topPct: Math.round((6 + seedB * 86) * 10) / 10,
      sizePx: isLargeGlyph ? Math.round(11 + seedB * 9) : Math.round(5 + seedB * 6),
      durationSec: Math.round(baseDuration * 10) / 10,
      delaySec: -Math.round(seedA * 12 * 10) / 10,
      swayPx: Math.round((seedB - 0.5) * 48),
      opacity: Math.round((0.44 + seedC * 0.44) * 100) / 100,
      variant,
      color,
    });
  }

  return out;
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
        <path d="M12 3C16.5 6.5 18 12.5 12 21C6 12.5 7.5 6.5 12 3Z" fill={p.color} />
      </svg>
    );
  }
  if (p.variant === 'ribbon') {
    return (
      <span
        className="block rounded-[2px]"
        style={{
          width: Math.max(4, Math.round(p.sizePx * 0.48)),
          height: Math.max(10, Math.round(p.sizePx * 0.95)),
          backgroundColor: p.color,
        }}
      />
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
  const [variantPref] = useSeasonalVariantPreference();
  const reducedMotion = usePrefersReducedMotion();
  const docHidden = useDocumentHidden();

  const activeVariant = useMemo(
    () => (event ? resolveSeasonalVariant(event.id, variantPref) : null),
    [event, variantPref]
  );

  const particles = useMemo(
    () => (activeVariant ? buildParticlesForVariant(activeVariant) : []),
    [activeVariant]
  );

  if (!event || event.id === 'noel' || !enabled || !activeVariant || reducedMotion) return null;

  const motionClass =
    activeVariant.motion === 'rise'
      ? 'evolys-seasonal-rise'
      : activeVariant.motion === 'drift'
        ? 'evolys-seasonal-drift'
        : activeVariant.motion === 'twinkle'
          ? 'evolys-seasonal-twinkle'
          : 'evolys-seasonal-fall';

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[35] pointer-events-none overflow-hidden no-print select-none ${
        docHidden ? 'evolys-seasonal-paused' : ''
      }`}
    >
      {activeVariant.showTopGlow && activeVariant.topGlowGradient && (
        <div
          className="absolute top-0 inset-x-0 h-[3px] opacity-85"
          style={{ background: activeVariant.topGlowGradient }}
        />
      )}

      {particles.map((p) => {
        const positionStyle: React.CSSProperties =
          activeVariant.motion === 'drift'
            ? ({
                '--evolys-start-y': `${p.topPct}vh`,
                '--evolys-opacity': `${p.opacity}`,
                '--evolys-sway': `${p.swayPx}px`,
                animationDuration: `${p.durationSec}s`,
                animationDelay: `${p.delaySec}s`,
              } as React.CSSProperties)
            : activeVariant.motion === 'twinkle'
              ? ({
                  left: `${p.leftPct}%`,
                  top: `${p.topPct}%`,
                  '--evolys-opacity': `${p.opacity}`,
                  animationDuration: `${p.durationSec}s`,
                  animationDelay: `${p.delaySec}s`,
                } as React.CSSProperties)
              : ({
                  left: `${p.leftPct}%`,
                  opacity: p.opacity,
                  animationDuration: `${p.durationSec}s`,
                  animationDelay: `${p.delaySec}s`,
                  '--evolys-sway': `${p.swayPx}px`,
                } as React.CSSProperties);

        return (
          <div key={`${activeVariant.id}-${p.id}`} className={motionClass} style={positionStyle}>
            {renderParticleGlyph(p)}
          </div>
        );
      })}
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
  const [variantPref, setVariantPref] = useSeasonalVariantPreference();

  if (!event || event.id === 'noel' || dismissedBanner) return null;

  const isEn = language === 'en';
  const cheers = event.cheerMessages[isEn ? 'en' : 'fr'];
  const activeCheer = cheers[messageIndex % cheers.length];
  const variants = SEASONAL_VARIANTS_BY_EVENT[event.id];
  const currentVariant = resolveSeasonalVariant(event.id, variantPref);

  const handleDoodleInteract = () => {
    setBurstTick((t) => t + 1);
    setMessageIndex((idx) => (idx + 1) % cheers.length);
  };

  const handleCycleVariant = () => {
    const currentIdx = variants.findIndex((v) => v.id === currentVariant.id);
    const nextIdx = ((currentIdx + 1) % variants.length) as 0 | 1 | 2;
    setVariantPref(nextIdx);
    setBurstTick((t) => t + 1);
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
      {/* Subtle radial highlight */}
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
          {/* Interactive Emblem Button */}
          <button
            type="button"
            onClick={handleDoodleInteract}
            title={
              isEn
                ? 'Tap to trigger seasonal animation'
                : 'Cliquez pour lancer l’animation saisonnière'
            }
            aria-label={
              isEn
                ? 'Interactive EVOLYS seasonal emblem'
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
                {event.badgeText[isEn ? 'en' : 'fr']}
              </span>
              <span className="text-[11px] font-mono-tabular font-semibold text-[var(--text-tertiary)]">
                · {event.periodLabel[isEn ? 'en' : 'fr']}
              </span>
              <span className="text-[11px] text-[var(--text-secondary)]">
                · {currentVariant.label[isEn ? 'en' : 'fr']}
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

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={handleCycleVariant}
            title={
              isEn
                ? 'Switch to next seasonal animation style'
                : 'Passer à la variante d’animation suivante'
            }
            className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--bg-grouped)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isEn ? 'Style' : 'Variante'}</span>
          </button>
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
                <span>{isEn ? 'Pause' : 'Pause'}</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>{isEn ? 'Resume' : 'Activer'}</span>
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

      {/* Interactive frosted pixel-art seasonal diorama (e.g. Noël miniature ice-hockey rink) */}
      <div className="relative mt-3">
        <SeasonalMiniScene
          eventId={event.id}
          enabled={animationsEnabled}
          language={language}
        />
      </div>
    </section>
  );
};
