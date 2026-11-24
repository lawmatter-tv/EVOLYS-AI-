import React, { useEffect, useState } from 'react';

interface ScoreGaugeProps {
  score: number;
  label: string;
  verdict: string;
  size?: number;
}

export const ScoreGauge: React.FC<ScoreGaugeProps> = ({
  score,
  label,
  verdict,
  size = 116,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const [animatedScore, setAnimatedScore] = useState(0);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(false);
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setMounted(true);
      setAnimatedScore(clamped);
      return;
    }

    const startTimer = requestAnimationFrame(() => setMounted(true));
    const duration = 800;
    const startTime = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setAnimatedScore(Math.round(eased * clamped));
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(startTimer);
      cancelAnimationFrame(frameId);
    };
  }, [clamped]);

  const strokeWidth = 9;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference - (clamped / 100) * circumference;
  const offset = mounted ? targetOffset : circumference;

  const strokeColor =
    clamped >= 75
      ? 'var(--status-ok)'
      : clamped >= 50
        ? 'var(--status-warn)'
        : 'var(--status-err)';

  const textToneStyle = { color: strokeColor };

  return (
    <div
      className="flex flex-col items-center gap-2.5 animate-evolys-enter"
      role="img"
      aria-label={`${label}: ${clamped} sur 100, ${verdict}`}
    >
      <div
        className="relative flex items-center justify-center"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--bg-elevated)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className="transition-[stroke-dashoffset] duration-1000 ease-out"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono-tabular text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            {animatedScore}
          </span>
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">/100</span>
        </div>
      </div>
      <div className="text-center">
        <p className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
          {label}
        </p>
        <p className="text-xs font-semibold mt-0.5" style={textToneStyle}>
          {verdict}
        </p>
      </div>
    </div>
  );
};
