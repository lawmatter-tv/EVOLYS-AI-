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
        <rect x="19" y="34" width="6" height="12" rx="3" fill="#FFFFFF" />
        <rect x="29" y="26" width="6" height="20" rx="3" fill="#FFFFFF" />
        <rect x="39" y="18" width="6" height="28" rx="3" fill="#FFFFFF" />
      </svg>
    </div>
  );
};
