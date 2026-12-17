import React, { useId } from 'react';
import { getActiveSeasonalEvent, SeasonalEventConfig, SeasonalEventId } from '../utils/seasonalEvents';

interface EvolysEmblemProps {
  size?: number;
  mood?: 'guide' | 'happy' | 'retry';
  className?: string;
  seasonalEvent?: SeasonalEventConfig | null;
}

const renderEmblemAdornment = (eventId: SeasonalEventId) => {
  switch (eventId) {
    case 'christmas':
      return (
        <g>
          {/* Santa hat perched on top-right of the EVOLYS orb */}
          <path
            d="M31 12 C37 2 52 3 56 15 L31 19 Z"
            fill="#EF4444"
            stroke="#FFFFFF"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <rect
            x="29"
            y="14"
            width="24"
            height="5.5"
            rx="2.75"
            transform="rotate(8 41 16)"
            fill="#FFFFFF"
          />
          <circle cx="56" cy="15.5" r="3.4" fill="#FFFFFF" />
          <path
            d="M14 14 L15.4 17.6 L19 19 L15.4 20.4 L14 24 L12.6 20.4 L9 19 L12.6 17.6 Z"
            fill="#FDE047"
          />
        </g>
      );
    case 'new_year':
      return (
        <g>
          <path
            d="M50 7 L51.8 11.8 L56.5 13.5 L51.8 15.2 L50 20 L48.2 15.2 L43.5 13.5 L48.2 11.8 Z"
            fill="#FDE047"
          />
          <path
            d="M14 11 L15.2 14 L18 15.2 L15.2 16.4 L14 19.5 L12.8 16.4 L10 15.2 L12.8 14 Z"
            fill="#FBBF24"
          />
          <circle cx="53" cy="49" r="2.6" fill="#60A5FA" />
        </g>
      );
    case 'valentine':
      return (
        <g>
          <path
            d="M50 10 C47.8 7.4 43.6 8 43.4 11.8 C43.2 15.2 50 19.6 50 19.6 C50 19.6 56.8 15.2 56.6 11.8 C56.4 8 52.2 7.4 50 10 Z"
            fill="#FF375F"
            stroke="#FFFFFF"
            strokeWidth="1.6"
          />
          <circle cx="15" cy="17" r="2.2" fill="#FDA4AF" />
        </g>
      );
    case 'womens_day':
      return (
        <g>
          {/* Mimosa golden cluster & lilac petal */}
          <circle cx="49" cy="13" r="4.6" fill="#FACC15" stroke="#FFFFFF" strokeWidth="1.5" />
          <circle cx="43" cy="17" r="3" fill="#FDE047" />
          <circle cx="54" cy="18.5" r="2.8" fill="#F472B6" />
          <path
            d="M14 48 C18 52 24 54 32 54"
            stroke="#FDE047"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      );
    case 'easter':
      return (
        <g>
          {/* Playful spring bunny ears & painted egg */}
          <ellipse
            cx="23"
            cy="9"
            rx="3.5"
            ry="7.5"
            transform="rotate(-14 23 9)"
            fill="#FFFFFF"
            stroke="#059669"
            strokeWidth="1.4"
          />
          <ellipse
            cx="39"
            cy="9"
            rx="3.5"
            ry="7.5"
            transform="rotate(14 39 9)"
            fill="#FFFFFF"
            stroke="#059669"
            strokeWidth="1.4"
          />
          <ellipse
            cx="50"
            cy="49"
            rx="5.2"
            ry="6.8"
            fill="#FDE047"
            stroke="#FFFFFF"
            strokeWidth="1.6"
          />
          <path d="M46.5 49 H53.5" stroke="#EC4899" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );
    case 'labor_day':
      return (
        <g>
          <path
            d="M44 21 Q48 11 55 13"
            stroke="#BBF7D0"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
          />
          <circle cx="47" cy="17" r="2.7" fill="#FFFFFF" />
          <circle cx="52.5" cy="14.5" r="2.5" fill="#FFFFFF" />
        </g>
      );
    case 'music_day':
      return (
        <g>
          <path
            d="M46 20 V11 L54 9 V18"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="44" cy="20" r="2.6" fill="#FACC15" />
          <circle cx="52" cy="18" r="2.6" fill="#FACC15" />
        </g>
      );
    case 'back_to_school':
      return (
        <g>
          <path
            d="M50 8 L56 14 L50 20 L44 14 Z"
            fill="#FBBF24"
            stroke="#FFFFFF"
            strokeWidth="1.4"
          />
          <circle cx="15" cy="16" r="2.2" fill="#BAE6FD" />
        </g>
      );
    case 'halloween':
      return (
        <g>
          <path d="M51 9 A6 6 0 1 0 56 17 A4.6 4.6 0 1 1 51 9 Z" fill="#FDE047" />
          <circle cx="15" cy="48" r="4.5" fill="#FB923C" stroke="#FFFFFF" strokeWidth="1.4" />
        </g>
      );
  }
};

export const EvolysEmblem: React.FC<EvolysEmblemProps> = ({
  size = 56,
  mood = 'guide',
  className = '',
  seasonalEvent,
}) => {
  const uid = useId().replace(/:/g, '');
  const isRetry = mood === 'retry';
  const activeEvent =
    seasonalEvent === undefined ? getActiveSeasonalEvent() : seasonalEvent;

  const stopStart = isRetry
    ? '#FF6961'
    : activeEvent
      ? activeEvent.accentFrom
      : '#38AEFF';
  const stopEnd = isRetry
    ? '#D70015'
    : activeEvent
      ? activeEvent.accentTo
      : 'var(--accent)';

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${
        activeEvent && !isRetry ? 'animate-doodle-bob' : ''
      } ${className}`}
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
          <linearGradient
            id={`evolysOrb_${uid}`}
            x1="10"
            y1="8"
            x2="54"
            y2="58"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor={stopStart} />
            <stop offset="100%" stopColor={stopEnd} />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="27.5" fill={`url(#evolysOrb_${uid})`} />
        <rect x="19" y="34" width="6" height="12" rx="3" fill="#FFFFFF" />
        <rect x="29" y="26" width="6" height="20" rx="3" fill="#FFFFFF" />
        <rect x="39" y="18" width="6" height="28" rx="3" fill="#FFFFFF" />
        {!isRetry && activeEvent ? renderEmblemAdornment(activeEvent.id) : null}
      </svg>
    </div>
  );
};
