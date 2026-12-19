import React, { useId } from 'react';
import { getActiveSeasonalEvent, SeasonalEventId } from '../utils/seasonalEvents';

interface EvolysEmblemProps {
  size?: number;
  mood?: 'guide' | 'happy' | 'retry';
  className?: string;
  seasonalOverride?: SeasonalEventId | null;
  disableSeasonal?: boolean;
}

/**
 * Official EVOLYS app emblem: blue circle with the signature white 4-point concave diamond/star cutout
 * matching the "O" of the EVOLYS logo, topped with seasonal ornaments (e.g., Santa hat for Noël).
 */
export const EvolysEmblem: React.FC<EvolysEmblemProps> = ({
  size = 56,
  mood = 'guide',
  className = '',
  seasonalOverride,
  disableSeasonal = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const isRetry = mood === 'retry';
  const activeEvent =
    disableSeasonal || isRetry
      ? null
      : seasonalOverride !== undefined
        ? seasonalOverride
        : getActiveSeasonalEvent()?.id ?? null;

  const orbGradId = `evolysOrb-${uid}`;
  const festiveRimGradId = `evolysRim-${uid}`;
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
        className="overflow-visible"
      >
        <defs>
          <linearGradient id={orbGradId} x1="12" y1="10" x2="54" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isRetry ? '#FF6961' : '#1A8CFF'} />
            <stop offset="100%" stopColor={isRetry ? '#D70015' : fill} />
          </linearGradient>
          <linearGradient id={festiveRimGradId} x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            {activeEvent === 'noel' && (
              <>
                <stop offset="0%" stopColor="#D62828" />
                <stop offset="50%" stopColor="#FBBF24" />
                <stop offset="100%" stopColor="#15803D" />
              </>
            )}
            {activeEvent === 'nouvel_an' && (
              <>
                <stop offset="0%" stopColor="#FDE68A" />
                <stop offset="50%" stopColor="#F59E0B" />
                <stop offset="100%" stopColor="#38BDF8" />
              </>
            )}
            {activeEvent === 'saint_valentin' && (
              <>
                <stop offset="0%" stopColor="#FB7185" />
                <stop offset="100%" stopColor="#E11D48" />
              </>
            )}
            {activeEvent === 'journee_femme' && (
              <>
                <stop offset="0%" stopColor="#EC4899" />
                <stop offset="55%" stopColor="#7C3AED" />
                <stop offset="100%" stopColor="#F59E0B" />
              </>
            )}
            {activeEvent === 'paques' && (
              <>
                <stop offset="0%" stopColor="#10B981" />
                <stop offset="55%" stopColor="#F472B6" />
                <stop offset="100%" stopColor="#FBBF24" />
              </>
            )}
            {activeEvent === 'fete_travail' && (
              <>
                <stop offset="0%" stopColor="#10B981" />
                <stop offset="100%" stopColor="#F59E0B" />
              </>
            )}
            {activeEvent === 'halloween' && (
              <>
                <stop offset="0%" stopColor="#EA580C" />
                <stop offset="100%" stopColor="#7C3AED" />
              </>
            )}
          </linearGradient>
        </defs>

        {/* Subtle festive outer ring when a seasonal event is active */}
        {activeEvent && (
          <circle
            cx="32"
            cy="34"
            r="27.5"
            stroke={`url(#${festiveRimGradId})`}
            strokeWidth="2.2"
            strokeDasharray={activeEvent === 'noel' ? '6 4' : undefined}
            opacity="0.92"
          />
        )}

        {/* Official EVOLYS Circle Mark */}
        <circle cx="32" cy="34" r={activeEvent ? 24.5 : 27} fill={`url(#${orbGradId})`} />

        {/* Signature EVOLYS White 4-Point Concave Star Cutout */}
        <path
          d="M32 16.5 C34.1 26.8, 39.2 31.9, 49.5 34 C39.2 36.1, 34.1 41.2, 32 51.5 C29.9 41.2, 24.8 36.1, 14.5 34 C24.8 31.9, 29.9 26.8, 32 16.5 Z"
          fill="#FFFFFF"
        />

        {/* Noël (Christmas): tilted red Santa hat with white fur brim & pom-pom directly on the EVOLYS icon */}
        {activeEvent === 'noel' && (
          <g className="evolys-doodle-bob">
            <path
              d="M14.5 17 C19.5 1.5, 39.5 1.5, 49.5 12.5 L40 19 L16 18.5 Z"
              fill="#D62828"
              stroke="#991B1B"
              strokeWidth="1"
              strokeLinejoin="round"
            />
            <rect
              x="12.5"
              y="15"
              width="29"
              height="6.2"
              rx="3.1"
              fill="#FFFFFF"
              stroke="#CBD5E1"
              strokeWidth="0.9"
            />
            <circle cx="50.5" cy="12.5" r="4.4" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="0.9" />
          </g>
        )}

        {/* Nouvel An: golden crown */}
        {activeEvent === 'nouvel_an' && (
          <g className="evolys-doodle-bob">
            <path
              d="M21 14 L24.5 6 L32 11 L39.5 6 L43 14 Z"
              fill="#FBBF24"
              stroke="#B45309"
              strokeWidth="0.9"
              strokeLinejoin="round"
            />
            <circle cx="24.5" cy="5.6" r="1.5" fill="#FEF3C7" />
            <circle cx="39.5" cy="5.6" r="1.5" fill="#FEF3C7" />
          </g>
        )}

        {/* Saint-Valentin: coral heart crest */}
        {activeEvent === 'saint_valentin' && (
          <g className="evolys-doodle-bob">
            <path
              d="M47 11.5 C44.5 8.5, 39.5 9.5, 39.5 13 C39.5 16.5, 47 21, 47 21 C47 21, 54.5 16.5, 54.5 13 C54.5 9.5, 49.5 8.5, 47 11.5 Z"
              fill="#FB7185"
              stroke="#FFFFFF"
              strokeWidth="1.2"
            />
          </g>
        )}

        {/* Journée Internationale des Droits des Femmes: floral accents */}
        {activeEvent === 'journee_femme' && (
          <g className="evolys-doodle-bob">
            <circle cx="47" cy="12" r="3.4" fill="#EC4899" stroke="#FFFFFF" strokeWidth="1" />
            <circle cx="52.5" cy="16.5" r="2.8" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="1" />
            <circle cx="42" cy="16" r="2.7" fill="#A855F7" stroke="#FFFFFF" strokeWidth="1" />
          </g>
        )}

        {/* Pâques: pastel spring ears */}
        {activeEvent === 'paques' && (
          <g className="evolys-doodle-bob">
            <ellipse
              cx="25.5"
              cy="9"
              rx="3.2"
              ry="7"
              transform="rotate(-14 25.5 9)"
              fill="#F9A8D4"
              stroke="#FFFFFF"
              strokeWidth="1.1"
            />
            <ellipse
              cx="38.5"
              cy="9"
              rx="3.2"
              ry="7"
              transform="rotate(14 38.5 9)"
              fill="#F9A8D4"
              stroke="#FFFFFF"
              strokeWidth="1.1"
            />
          </g>
        )}

        {/* Fête du Travail: muguet sprig */}
        {activeEvent === 'fete_travail' && (
          <g className="evolys-doodle-bob">
            <path
              d="M39 15 C44 9, 50 10, 53 15"
              stroke="#10B981"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <circle cx="43" cy="15" r="2.4" fill="#FFFFFF" stroke="#10B981" strokeWidth="0.9" />
            <circle cx="49" cy="13" r="2.4" fill="#FFFFFF" stroke="#10B981" strokeWidth="0.9" />
          </g>
        )}

        {/* Halloween: glowing crescent */}
        {activeEvent === 'halloween' && (
          <g className="evolys-doodle-bob">
            <path
              d="M46 9 A5.2 5.2 0 1 0 53 16 A4 4 0 1 1 46 9 Z"
              fill="#FACC15"
            />
            <circle cx="14" cy="16" r="2" fill="#EA580C" />
          </g>
        )}
      </svg>
    </div>
  );
};
