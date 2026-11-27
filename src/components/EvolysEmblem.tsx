import React from 'react';

interface EvolysEmblemProps {
  size?: number;
  mood?: 'guide' | 'happy' | 'retry';
  className?: string;
}

export const EvolysEmblem: React.FC<EvolysEmblemProps> = ({
  size = 56,
  mood = 'guide',
  className = '',
}) => {
  const isRetry = mood === 'retry';
  const fill = isRetry ? 'var(--status-err)' : 'var(--accent)';
  const depth = isRetry ? '#991b1b' : 'var(--accent-depth)';

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Tactile EVOLYS bottom depth crescent */}
        <circle cx="32" cy="35" r="27" fill={depth} />
        {/* Official EVOLYS circular emerald mark */}
        <circle cx="32" cy="31" r="27" fill={fill} />
        {/* Crisp 4-pointed white concave star cutout from EVOLYS emblem */}
        <path
          d="M32 10C33.8 24.5 39.5 29.2 53 31C39.5 32.8 33.8 37.5 32 52C30.2 37.5 24.5 32.8 11 31C24.5 29.2 30.2 24.5 32 10Z"
          fill="#FFFFFF"
        />
        {mood === 'happy' && (
          <circle
            cx="52"
            cy="12"
            r="6"
            fill="#F59E0B"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
        )}
      </svg>
    </div>
  );
};
