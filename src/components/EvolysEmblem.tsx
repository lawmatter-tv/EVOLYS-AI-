import React, { useId } from 'react';
import { getActiveSeasonalEvent, SeasonalEventId } from '../utils/seasonalEvents';

interface EvolysEmblemProps {
  size?: number;
  mood?: 'guide' | 'happy' | 'retry';
  className?: string;
  seasonalOverride?: SeasonalEventId | null;
  disableSeasonal?: boolean;
}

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

  const orbGradId = `evolysTgOrb-${uid}`;
  const festiveRimGradId = `evolysFestiveRim-${uid}`;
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
            <stop offset="0%" stopColor={isRetry ? '#FF6961' : '#38AEFF'} />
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

        {/* Seasonal subtle halo ring */}
        {activeEvent && (
          <circle
            cx="32"
            cy="33"
            r="28.5"
            stroke={`url(#${festiveRimGradId})`}
            strokeWidth="2.4"
            strokeDasharray={activeEvent === 'noel' ? '7 4' : undefined}
            opacity="0.9"
          />
        )}

        {/* Signature EVOLYS Blue Orb & Ascending Bars */}
        <circle cx="32" cy="33" r={activeEvent ? 25.5 : 28} fill={`url(#${orbGradId})`} />
        <rect x="19.5" y="35.5" width="5.8" height="11.5" rx="2.9" fill="#FFFFFF" />
        <rect x="29.1" y="28" width="5.8" height="19" rx="2.9" fill="#FFFFFF" />
        <rect x="38.7" y="20.5" width="5.8" height="26.5" rx="2.9" fill="#FFFFFF" />

        {/* Noël (Christmas): tilted Santa hat, white fur trim, pom-pom & golden star */}
        {activeEvent === 'noel' && (
          <g className="evolys-doodle-bob">
            <path
              d="M15 15 C19 2, 37 1, 47 10.5 L39 17.5 L16 17 Z"
              fill="#D62828"
              stroke="#991B1B"
              strokeWidth="0.9"
              strokeLinejoin="round"
            />
            <rect
              x="13.5"
              y="14"
              width="27"
              height="5.8"
              rx="2.9"
              fill="#FFFFFF"
              stroke="#E2E8F0"
              strokeWidth="0.9"
            />
            <circle cx="47.5" cy="10.5" r="4" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="0.9" />
            <path
              d="M52 16 L53.5 19.6 L57 21 L53.5 22.4 L52 26 L50.5 22.4 L47 21 L50.5 19.6 Z"
              fill="#FBBF24"
              className="evolys-doodle-twinkle"
            />
            <circle cx="11" cy="24" r="1.7" fill="#FFFFFF" opacity="0.9" />
          </g>
        )}

        {/* Nouvel An: golden crown & sparkles */}
        {activeEvent === 'nouvel_an' && (
          <g className="evolys-doodle-bob">
            <path
              d="M21 12 L24.5 4.5 L32 9.5 L39.5 4.5 L43 12 Z"
              fill="#FBBF24"
              stroke="#B45309"
              strokeWidth="0.9"
              strokeLinejoin="round"
            />
            <circle cx="24.5" cy="4.2" r="1.5" fill="#FEF3C7" />
            <circle cx="39.5" cy="4.2" r="1.5" fill="#FEF3C7" />
            <path
              d="M52 12 L53.3 15.2 L56.5 16.5 L53.3 17.8 L52 21 L50.7 17.8 L47.5 16.5 L50.7 15.2 Z"
              fill="#FDE68A"
              className="evolys-doodle-twinkle"
            />
          </g>
        )}

        {/* Saint-Valentin: coral heart crest */}
        {activeEvent === 'saint_valentin' && (
          <g className="evolys-doodle-bob">
            <path
              d="M47 10.5 C44.5 7.5, 39.5 8.5, 39.5 12 C39.5 15.5, 47 20, 47 20 C47 20, 54.5 15.5, 54.5 12 C54.5 8.5, 49.5 7.5, 47 10.5 Z"
              fill="#FB7185"
              stroke="#FFFFFF"
              strokeWidth="1.2"
            />
          </g>
        )}

        {/* Journée Internationale des Droits des Femmes: botanical floral trio */}
        {activeEvent === 'journee_femme' && (
          <g className="evolys-doodle-bob">
            <circle cx="47" cy="11" r="3.4" fill="#EC4899" stroke="#FFFFFF" strokeWidth="1" />
            <circle cx="52.5" cy="15.5" r="2.8" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="1" />
            <circle cx="42" cy="15" r="2.7" fill="#A855F7" stroke="#FFFFFF" strokeWidth="1" />
          </g>
        )}

        {/* Pâques: pastel spring ears & blossom */}
        {activeEvent === 'paques' && (
          <g className="evolys-doodle-bob">
            <ellipse
              cx="26"
              cy="8"
              rx="3.2"
              ry="7"
              transform="rotate(-14 26 8)"
              fill="#F9A8D4"
              stroke="#FFFFFF"
              strokeWidth="1.1"
            />
            <ellipse
              cx="38"
              cy="8"
              rx="3.2"
              ry="7"
              transform="rotate(14 38 8)"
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
              d="M39 14 C44 8, 50 9, 53 14"
              stroke="#10B981"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <circle cx="43" cy="14" r="2.4" fill="#FFFFFF" stroke="#10B981" strokeWidth="0.9" />
            <circle cx="49" cy="12" r="2.4" fill="#FFFFFF" stroke="#10B981" strokeWidth="0.9" />
          </g>
        )}

        {/* Halloween: glowing crescent & twilight spark */}
        {activeEvent === 'halloween' && (
          <g className="evolys-doodle-bob">
            <path
              d="M46 8 A5.2 5.2 0 1 0 53 15 A4 4 0 1 1 46 8 Z"
              fill="#FACC15"
              className="evolys-doodle-twinkle"
            />
            <circle cx="14" cy="15" r="2" fill="#EA580C" />
          </g>
        )}
      </svg>
    </div>
  );
};
