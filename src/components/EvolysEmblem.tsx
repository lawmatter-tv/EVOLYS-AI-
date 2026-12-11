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
        <defs>
          <linearGradient id="evolysTgOrb" x1="12" y1="8" x2="54" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isRetry ? '#FF6961' : '#38AEFF'} />
            <stop offset="100%" stopColor={isRetry ? '#D70015' : fill} />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="28" fill="url(#evolysTgOrb)" />
        <path
          d="M32 12C33.8 25.5 39 30.2 52 32C39 33.8 33.8 38.5 32 52C30.2 38.5 25 33.8 12 32C25 30.2 30.2 25.5 32 12Z"
          fill="#FFFFFF"
        />
      </svg>
    </div>
  );
};
