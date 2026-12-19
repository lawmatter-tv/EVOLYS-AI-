import { AppLanguage, AppThemeMode } from '../types';

export type SeasonalEventId =
  | 'noel'
  | 'nouvel_an'
  | 'saint_valentin'
  | 'journee_femme'
  | 'paques'
  | 'fete_travail'
  | 'halloween';

export interface SeasonalEventInfo {
  id: SeasonalEventId;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  glowRgba: string;
  badgeText: {
    fr: string;
    en: string;
  };
  title: {
    fr: string;
    en: string;
  };
  subtitle: {
    fr: string;
    en: string;
  };
  cheerMessages: {
    fr: string[];
    en: string[];
  };
  periodLabel: {
    fr: string;
    en: string;
  };
  displayYear?: number;
}

export const SEASONAL_FX_STORAGE_KEY = 'evolys_seasonal_fx_enabled_v1';
export const SEASONAL_VARIANT_STORAGE_KEY = 'evolys_seasonal_variant_v1';
export const DEFAULT_FAVICON_HREF = '/favicon.png?v=20261214';
export const DEFAULT_APPLE_TOUCH_ICON_HREF = '/apple-touch-icon.png?v=20261214';

export type SeasonalVariantMotion = 'fall' | 'rise' | 'drift' | 'twinkle';
export type SeasonalParticleShape = 'flake' | 'dot' | 'star' | 'heart' | 'petal' | 'ribbon';
export type SeasonalVariantPreference = 'auto' | 0 | 1 | 2;

export interface SeasonalVariantSpec {
  id: string;
  label: {
    fr: string;
    en: string;
  };
  motion: SeasonalVariantMotion;
  shapes: SeasonalParticleShape[];
  colors: string[];
  particleCount: number;
  showTopGlow: boolean;
  topGlowGradient?: string;
}

export const SEASONAL_VARIANTS_BY_EVENT: Record<SeasonalEventId, SeasonalVariantSpec[]> = {
  noel: [
    {
      id: 'noel_soft_snow',
      label: { fr: 'Neige douce', en: 'Soft snowfall' },
      motion: 'fall',
      shapes: ['flake', 'dot', 'star'],
      colors: ['#FFFFFF', '#7DD3FC', '#FBBF24'],
      particleCount: 24,
      showTopGlow: true,
      topGlowGradient:
        'linear-gradient(90deg, #D62828 0%, #FBBF24 25%, #15803D 50%, #38AEFF 75%, #D62828 100%)',
    },
    {
      id: 'noel_aurora_drift',
      label: { fr: 'Brise polaire', en: 'Polar drift' },
      motion: 'drift',
      shapes: ['flake', 'star', 'dot'],
      colors: ['#E0F2FE', '#34D399', '#FDE68A'],
      particleCount: 22,
      showTopGlow: true,
      topGlowGradient:
        'linear-gradient(90deg, #0EA5E9 0%, #10B981 35%, #FBBF24 70%, #0EA5E9 100%)',
    },
    {
      id: 'noel_festive_twinkle',
      label: { fr: 'Lumières de fête', en: 'Holiday lights' },
      motion: 'twinkle',
      shapes: ['star', 'dot', 'flake'],
      colors: ['#FBBF24', '#F87171', '#FFFFFF', '#34D399'],
      particleCount: 20,
      showTopGlow: true,
      topGlowGradient:
        'linear-gradient(90deg, #D62828 0%, #F59E0B 50%, #15803D 100%)',
    },
  ],
  nouvel_an: [
    {
      id: 'ny_star_rise',
      label: { fr: 'Étincelles montantes', en: 'Rising sparkles' },
      motion: 'rise',
      shapes: ['star', 'dot'],
      colors: ['#F59E0B', '#38BDF8', '#FDE68A'],
      particleCount: 24,
      showTopGlow: true,
      topGlowGradient: 'linear-gradient(90deg, #F59E0B 0%, #38BDF8 50%, #FDE68A 100%)',
    },
    {
      id: 'ny_confetti_fall',
      label: { fr: 'Pluie de rubans', en: 'Ribbon confetti' },
      motion: 'fall',
      shapes: ['ribbon', 'star', 'dot'],
      colors: ['#FBBF24', '#007AFF', '#FFFFFF', '#34D399'],
      particleCount: 26,
      showTopGlow: false,
    },
    {
      id: 'ny_midnight_glow',
      label: { fr: 'Éclat minuit', en: 'Midnight shimmer' },
      motion: 'twinkle',
      shapes: ['star', 'dot'],
      colors: ['#FDE68A', '#F59E0B', '#38BDF8'],
      particleCount: 20,
      showTopGlow: true,
      topGlowGradient: 'linear-gradient(90deg, #007AFF 0%, #F59E0B 50%, #007AFF 100%)',
    },
  ],
  saint_valentin: [
    {
      id: 'val_hearts_rise',
      label: { fr: 'Envolée de cœurs', en: 'Rising hearts' },
      motion: 'rise',
      shapes: ['heart', 'petal'],
      colors: ['#E11D48', '#FB7185', '#FDA4AF'],
      particleCount: 22,
      showTopGlow: false,
    },
    {
      id: 'val_petal_drift',
      label: { fr: 'Pluie de pétales', en: 'Petal breeze' },
      motion: 'drift',
      shapes: ['petal', 'heart'],
      colors: ['#FB7185', '#F43F5E', '#FECDD3'],
      particleCount: 24,
      showTopGlow: false,
    },
    {
      id: 'val_gentle_pulse',
      label: { fr: 'Halo corail', en: 'Coral glow' },
      motion: 'twinkle',
      shapes: ['heart', 'dot'],
      colors: ['#E11D48', '#FDA4AF', '#FFFFFF'],
      particleCount: 18,
      showTopGlow: true,
      topGlowGradient: 'linear-gradient(90deg, #FB7185 0%, #E11D48 50%, #FDA4AF 100%)',
    },
  ],
  journee_femme: [
    {
      id: 'iwd_constellation',
      label: { fr: 'Constellation', en: 'Constellation' },
      motion: 'rise',
      shapes: ['star', 'petal'],
      colors: ['#7C3AED', '#EC4899', '#F59E0B'],
      particleCount: 22,
      showTopGlow: true,
      topGlowGradient: 'linear-gradient(90deg, #7C3AED 0%, #EC4899 50%, #F59E0B 100%)',
    },
    {
      id: 'iwd_floral_drift',
      label: { fr: 'Brise florale', en: 'Floral breeze' },
      motion: 'drift',
      shapes: ['petal', 'dot'],
      colors: ['#EC4899', '#A855F7', '#FBBF24'],
      particleCount: 24,
      showTopGlow: false,
    },
    {
      id: 'iwd_radiant_pulse',
      label: { fr: 'Rayonnement', en: 'Radiant shimmer' },
      motion: 'twinkle',
      shapes: ['star', 'dot'],
      colors: ['#7C3AED', '#EC4899', '#FDE68A'],
      particleCount: 20,
      showTopGlow: false,
    },
  ],
  paques: [
    {
      id: 'eas_petal_fall',
      label: { fr: 'Pétales de printemps', en: 'Spring petals' },
      motion: 'fall',
      shapes: ['petal', 'dot'],
      colors: ['#10B981', '#F472B6', '#FBBF24'],
      particleCount: 22,
      showTopGlow: false,
    },
    {
      id: 'eas_spring_rise',
      label: { fr: 'Éclosion douce', en: 'Spring bloom' },
      motion: 'rise',
      shapes: ['petal', 'star'],
      colors: ['#34D399', '#F9A8D4', '#FDE68A'],
      particleCount: 20,
      showTopGlow: false,
    },
    {
      id: 'eas_meadow_twinkle',
      label: { fr: 'Éclats printaniers', en: 'Meadow sparkle' },
      motion: 'twinkle',
      shapes: ['dot', 'star'],
      colors: ['#10B981', '#F472B6', '#FBBF24'],
      particleCount: 18,
      showTopGlow: false,
    },
  ],
  fete_travail: [
    {
      id: 'may_spring_drift',
      label: { fr: 'Brin de muguet', en: 'Spring drift' },
      motion: 'drift',
      shapes: ['petal', 'dot'],
      colors: ['#10B981', '#FFFFFF', '#F59E0B'],
      particleCount: 20,
      showTopGlow: false,
    },
    {
      id: 'may_meadow_rise',
      label: { fr: 'Élan positif', en: 'Rising bloom' },
      motion: 'rise',
      shapes: ['petal', 'star'],
      colors: ['#059669', '#34D399', '#FBBF24'],
      particleCount: 20,
      showTopGlow: false,
    },
    {
      id: 'may_sunlit_twinkle',
      label: { fr: 'Clarté de mai', en: 'Sunlit glow' },
      motion: 'twinkle',
      shapes: ['dot', 'star'],
      colors: ['#10B981', '#FDE68A'],
      particleCount: 18,
      showTopGlow: false,
    },
  ],
  halloween: [
    {
      id: 'hal_autumn_drift',
      label: { fr: 'Brume d’automne', en: 'Autumn drift' },
      motion: 'drift',
      shapes: ['petal', 'star', 'dot'],
      colors: ['#EA580C', '#A855F7', '#FACC15'],
      particleCount: 22,
      showTopGlow: false,
    },
    {
      id: 'hal_lantern_rise',
      label: { fr: 'Lanternes célestes', en: 'Rising lanterns' },
      motion: 'rise',
      shapes: ['dot', 'star'],
      colors: ['#F97316', '#FACC15', '#7C3AED'],
      particleCount: 20,
      showTopGlow: true,
      topGlowGradient: 'linear-gradient(90deg, #EA580C 0%, #7C3AED 50%, #FACC15 100%)',
    },
    {
      id: 'hal_moon_twinkle',
      label: { fr: 'Nuit étoilée', en: 'Starlit night' },
      motion: 'twinkle',
      shapes: ['star', 'dot'],
      colors: ['#FACC15', '#A855F7', '#EA580C'],
      particleCount: 20,
      showTopGlow: false,
    },
  ],
};

export function readSeasonalVariantPreference(): SeasonalVariantPreference {
  try {
    const raw = localStorage.getItem(SEASONAL_VARIANT_STORAGE_KEY);
    if (raw === '0' || raw === '1' || raw === '2') {
      return Number(raw) as 0 | 1 | 2;
    }
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function writeSeasonalVariantPreference(pref: SeasonalVariantPreference): void {
  try {
    localStorage.setItem(SEASONAL_VARIANT_STORAGE_KEY, String(pref));
  } catch {
    // Ignore storage unavailability
  }
}

export function resolveSeasonalVariant(
  eventId: SeasonalEventId,
  preference: SeasonalVariantPreference = 'auto',
  now: Date = new Date()
): SeasonalVariantSpec {
  const list = SEASONAL_VARIANTS_BY_EVENT[eventId];
  if (preference !== 'auto' && list[preference]) {
    return list[preference];
  }
  const dayStart = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const yearStart = Date.UTC(now.getFullYear(), 0, 1);
  const dayOfYear = Math.floor((dayStart - yearStart) / 86_400_000);
  const idx = ((dayOfYear % list.length) + list.length) % list.length;
  return list[idx];
}

/**
 * Computes Gregorian Easter Sunday for a given year using the Anonymous Gregorian Computus.
 */
export function getEasterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = March, 4 = April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

function toDayNumber(date: Date): number {
  return Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
  );
}

function formatShortFrDate(date: Date): string {
  const months = [
    'janv.',
    'févr.',
    'mars',
    'avr.',
    'mai',
    'juin',
    'juil.',
    'août',
    'sept.',
    'oct.',
    'nov.',
    'déc.',
  ];
  return `${date.getDate()} ${months[date.getMonth()]}`;
}

function formatShortEnDate(date: Date): string {
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${months[date.getMonth()]} ${date.getDate()}`;
}

export function getActiveSeasonalEvent(now: Date = new Date()): SeasonalEventInfo | null {
  const year = now.getFullYear();
  const month = now.getMonth() + 1; // 1..12
  const day = now.getDate(); // 1..31

  // 1. Noël / Christmas (Dec 10 – Dec 27)
  if (month === 12 && day >= 10 && day <= 27) {
    return {
      id: 'noel',
      primaryColor: '#D62828',
      secondaryColor: '#15803D',
      accentColor: '#F59E0B',
      glowRgba: 'rgba(214, 40, 40, 0.20)',
      badgeText: {
        fr: 'NOËL · EVOLYS',
        en: 'CHRISTMAS · EVOLYS',
      },
      title: {
        fr: 'Joyeux Noël · Édition Fêtes',
        en: 'Merry Christmas · Holiday Edition',
      },
      subtitle: {
        fr: 'L’esprit des fêtes illumine votre espace carrière avec notre icône et neige interactive.',
        en: 'Holiday cheer lights up your workspace with our festive emblem and interactive snowfall.',
      },
      cheerMessages: {
        fr: [
          'Joyeuses fêtes ! Votre prochain entretien vous attend sous le sapin.',
          'Flocons activés ! Peaufinez votre CV ATS pendant la magie de décembre.',
          'Cap sur de belles opportunités en cette période de Noël.',
        ],
        en: [
          'Happy Holidays! Your next career milestone is right around the corner.',
          'Snow flurry activated! Polish your ATS resume with holiday momentum.',
          'Wishing you bright opportunities this Christmas season.',
        ],
      },
      periodLabel: {
        fr: '10 – 27 déc.',
        en: 'Dec 10 – 27',
      },
    };
  }

  // 2. Nouvel An / New Year (Dec 28 – Jan 6)
  if ((month === 12 && day >= 28) || (month === 1 && day <= 6)) {
    const displayYear = month === 12 ? year + 1 : year;
    return {
      id: 'nouvel_an',
      displayYear,
      primaryColor: '#F59E0B',
      secondaryColor: '#007AFF',
      accentColor: '#FDE68A',
      glowRgba: 'rgba(245, 158, 11, 0.22)',
      badgeText: {
        fr: `NOUVEL AN ${displayYear}`,
        en: `NEW YEAR ${displayYear}`,
      },
      title: {
        fr: `Bonne Année ${displayYear} · Nouvel Élan`,
        en: `Happy New Year ${displayYear} · Fresh Start`,
      },
      subtitle: {
        fr: `Que ${displayYear} propulse vos candidatures, vos entretiens et vos projets.`,
        en: `May ${displayYear} accelerate your applications, interviews, and career goals.`,
      },
      cheerMessages: {
        fr: [
          `Étincelles ${displayYear} ! Visez le poste idéal dès janvier.`,
          `Nouveau chapitre ${displayYear} : votre CV est prêt à briller.`,
          `Plein succès professionnel pour toute l’année ${displayYear} !`,
        ],
        en: [
          `${displayYear} sparkles! Aim for your dream role this year.`,
          `New chapter ${displayYear}: your ATS resume is ready to shine.`,
          `Wishing you breakthrough career wins throughout ${displayYear}!`,
        ],
      },
      periodLabel: {
        fr: '28 déc. – 6 janv.',
        en: 'Dec 28 – Jan 6',
      },
    };
  }

  // 3. Saint-Valentin / Valentine's Day (Feb 10 – Feb 16)
  if (month === 2 && day >= 10 && day <= 16) {
    return {
      id: 'saint_valentin',
      primaryColor: '#E11D48',
      secondaryColor: '#FB7185',
      accentColor: '#FDA4AF',
      glowRgba: 'rgba(225, 29, 72, 0.18)',
      badgeText: {
        fr: 'SAINT-VALENTIN',
        en: 'VALENTINE’S DAY',
      },
      title: {
        fr: 'Saint-Valentin · Passion Métier',
        en: 'Valentine’s Edition · Career Passion',
      },
      subtitle: {
        fr: 'Trouvez un métier et une équipe que vous aimerez vraiment au quotidien.',
        en: 'Discover a role and team you will genuinely love every day.',
      },
      cheerMessages: {
        fr: [
          'Coup de cœur carrière ! Trouvez l’offre qui correspond à vos valeurs.',
          'Votre talent mérite une entreprise à la hauteur.',
        ],
        en: [
          'Career match! Find an opportunity aligned with what you love.',
          'Your talent deserves a team that truly values it.',
        ],
      },
      periodLabel: {
        fr: '10 – 16 févr.',
        en: 'Feb 10 – 16',
      },
    };
  }

  // 4. Journée Internationale des Droits des Femmes (Mar 5 – Mar 10)
  if (month === 3 && day >= 5 && day <= 10) {
    return {
      id: 'journee_femme',
      primaryColor: '#7C3AED',
      secondaryColor: '#EC4899',
      accentColor: '#F59E0B',
      glowRgba: 'rgba(124, 58, 237, 0.20)',
      badgeText: {
        fr: '8 MARS · DROITS DES FEMMES',
        en: 'MARCH 8 · WOMEN’S DAY',
      },
      title: {
        fr: 'Journée des Droits des Femmes',
        en: 'International Women’s Day',
      },
      subtitle: {
        fr: 'EVOLYS célèbre l’ambition, l’équité et le leadership au féminin.',
        en: 'EVOLYS celebrates ambition, equity, and women’s leadership everywhere.',
      },
      cheerMessages: {
        fr: [
          '8 Mars : valorisez chaque compétence et chaque réalisation à sa juste valeur.',
          'Égalité, leadership et réussite : votre parcours inspire.',
        ],
        en: [
          'March 8: showcase every skill and achievement with confidence.',
          'Equity, leadership, and impact: your career path inspires.',
        ],
      },
      periodLabel: {
        fr: '5 – 10 mars',
        en: 'Mar 5 – 10',
      },
    };
  }

  // 5. Pâques / Easter (Computus: Easter - 2 days .. Easter + 2 days)
  const easterSunday = getEasterSunday(year);
  const easterStart = new Date(easterSunday);
  easterStart.setDate(easterSunday.getDate() - 2);
  const easterEnd = new Date(easterSunday);
  easterEnd.setDate(easterSunday.getDate() + 2);
  const currentDayNum = toDayNumber(now);
  if (currentDayNum >= toDayNumber(easterStart) && currentDayNum <= toDayNumber(easterEnd)) {
    return {
      id: 'paques',
      primaryColor: '#10B981',
      secondaryColor: '#F472B6',
      accentColor: '#FBBF24',
      glowRgba: 'rgba(16, 185, 129, 0.19)',
      badgeText: {
        fr: 'PÂQUES · PRINTEMPS',
        en: 'EASTER · SPRING',
      },
      title: {
        fr: 'Joyeuses Pâques · Renouveau',
        en: 'Happy Easter · Spring Renewal',
      },
      subtitle: {
        fr: 'Une nouvelle saison pour faire éclore vos projets professionnels.',
        en: 'A fresh spring season to grow your next career opportunities.',
      },
      cheerMessages: {
        fr: [
          'Chasse aux opportunités ouverte ! Découvrez les offres autour de vous.',
          'Printemps & renouveau : actualisez votre CV en quelques clics.',
        ],
        en: [
          'Opportunity hunt is on! Explore curated roles near you.',
          'Spring renewal: refresh your resume in just a few clicks.',
        ],
      },
      periodLabel: {
        fr: `${formatShortFrDate(easterStart)} – ${formatShortFrDate(easterEnd)}`,
        en: `${formatShortEnDate(easterStart)} – ${formatShortEnDate(easterEnd)}`,
      },
    };
  }

  // 6. Fête du Travail / May 1 (Apr 29 – May 2)
  if ((month === 4 && day >= 29) || (month === 5 && day <= 2)) {
    return {
      id: 'fete_travail',
      primaryColor: '#059669',
      secondaryColor: '#10B981',
      accentColor: '#F59E0B',
      glowRgba: 'rgba(5, 150, 105, 0.19)',
      badgeText: {
        fr: '1ER MAI · FÊTE DU TRAVAIL',
        en: 'MAY 1 · WORK & TALENT DAY',
      },
      title: {
        fr: '1er Mai · Fête du Travail',
        en: 'May 1 · Celebrating Craft & Talent',
      },
      subtitle: {
        fr: 'Un brin de muguet porte-bonheur pour chaque candidature envoyée.',
        en: 'A lucky spring bloom for every application you send forward.',
      },
      cheerMessages: {
        fr: [
          'Un brin de muguet pour vous porter chance lors de vos entretiens !',
          'Votre savoir-faire mérite les meilleures opportunités.',
        ],
        en: [
          'Sending spring luck for every interview on your calendar!',
          'Your craft and dedication deserve standout opportunities.',
        ],
      },
      periodLabel: {
        fr: '29 avr. – 2 mai',
        en: 'Apr 29 – May 2',
      },
    };
  }

  // 7. Halloween (Oct 28 – Nov 1)
  if ((month === 10 && day >= 28) || (month === 11 && day === 1)) {
    return {
      id: 'halloween',
      primaryColor: '#EA580C',
      secondaryColor: '#7C3AED',
      accentColor: '#FACC15',
      glowRgba: 'rgba(234, 88, 12, 0.20)',
      badgeText: {
        fr: 'HALLOWEEN · AUTOMNE',
        en: 'HALLOWEEN · AUTUMN',
      },
      title: {
        fr: 'Halloween · Zéro Frisson ATS',
        en: 'Halloween · No ATS Frights',
      },
      subtitle: {
        fr: 'Chassez les erreurs de CV qui effraient les logiciels de recrutement.',
        en: 'Banish the resume mistakes that spook automated screeners.',
      },
      cheerMessages: {
        fr: [
          'Aucun fantôme ATS ne bloquera votre candidature aujourd’hui !',
          'Un CV clair, lisible et percutant : zéro mauvaise surprise.',
        ],
        en: [
          'No ATS ghosts can block a clean, structured resume today!',
          'Crystal-clear formatting and keywords: zero recruiter surprises.',
        ],
      },
      periodLabel: {
        fr: '28 oct. – 1er nov.',
        en: 'Oct 28 – Nov 1',
      },
    };
  }

  return null;
}

export function readSeasonalFxEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SEASONAL_FX_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function writeSeasonalFxEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SEASONAL_FX_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage unavailability
  }
}

/**
 * Generates a crisp adaptive EVOLYS SVG favicon data URL for the active seasonal period.
 * Returns null outside seasonal periods so the standard EVOLYS favicon is preserved.
 */
export function buildSeasonalFaviconDataUrl(event: SeasonalEventInfo | null): string | null {
  if (!event) return null;

  let ornamentSvg = '';
  let ringColor = event.primaryColor;

  switch (event.id) {
    case 'noel':
      ringColor = '#D62828';
      ornamentSvg = `
        <circle cx="32" cy="34" r="26" fill="none" stroke="#15803D" stroke-width="2.2" stroke-dasharray="6 4" opacity="0.92"/>
        <path d="M14.5 17 C19.5 1.5, 39.5 1.5, 49.5 12.5 L40 19 L16 18.5 Z" fill="#D62828" stroke="#991B1B" stroke-width="0.9" stroke-linejoin="round"/>
        <rect x="12.5" y="15" width="29" height="6" rx="3" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="0.9"/>
        <circle cx="50.5" cy="12.5" r="4.2" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="0.9"/>
      `;
      break;
    case 'nouvel_an':
      ringColor = '#F59E0B';
      ornamentSvg = `
        <circle cx="32" cy="34" r="26" fill="none" stroke="#FBBF24" stroke-width="2" stroke-dasharray="4 4"/>
        <path d="M21 14 L24.5 6 L32 11 L39.5 6 L43 14 Z" fill="#FBBF24" stroke="#B45309" stroke-width="0.9"/>
      `;
      break;
    case 'saint_valentin':
      ringColor = '#E11D48';
      ornamentSvg = `
        <path d="M32 18 C27 12, 18 13, 18 19.5 C18 24.5, 32 31, 32 31 C32 31, 46 24.5, 46 19.5 C46 13, 37 12, 32 18 Z" fill="#FB7185" stroke="#FFFFFF" stroke-width="1.4" transform="translate(15 -4) scale(0.46)"/>
      `;
      break;
    case 'journee_femme':
      ringColor = '#7C3AED';
      ornamentSvg = `
        <circle cx="32" cy="34" r="26" fill="none" stroke="#EC4899" stroke-width="2" opacity="0.85"/>
        <circle cx="48" cy="14" r="3.4" fill="#EC4899"/>
        <circle cx="53" cy="18" r="2.8" fill="#F59E0B"/>
        <circle cx="45" cy="19" r="2.6" fill="#A855F7"/>
      `;
      break;
    case 'paques':
      ringColor = '#10B981';
      ornamentSvg = `
        <ellipse cx="26" cy="10" rx="3.4" ry="7.5" transform="rotate(-12 26 10)" fill="#F9A8D4" stroke="#FFFFFF" stroke-width="1.1"/>
        <ellipse cx="38" cy="10" rx="3.4" ry="7.5" transform="rotate(12 38 10)" fill="#F9A8D4" stroke="#FFFFFF" stroke-width="1.1"/>
      `;
      break;
    case 'fete_travail':
      ringColor = '#059669';
      ornamentSvg = `
        <path d="M40 16 C44 10, 51 10, 54 15" fill="none" stroke="#10B981" stroke-width="2.2" stroke-linecap="round"/>
        <circle cx="44" cy="16" r="2.6" fill="#FFFFFF"/>
        <circle cx="50" cy="14" r="2.6" fill="#FFFFFF"/>
      `;
      break;
    case 'halloween':
      ringColor = '#EA580C';
      ornamentSvg = `
        <circle cx="32" cy="34" r="26" fill="none" stroke="#EA580C" stroke-width="2.2" opacity="0.88"/>
        <path d="M48 10 A5.5 5.5 0 1 0 54 17 A4.2 4.2 0 1 1 48 10 Z" fill="#FACC15"/>
      `;
      break;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="g" x1="12" y1="10" x2="52" y2="58" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#1A8CFF"/>
        <stop offset="100%" stop-color="#007AFF"/>
      </linearGradient>
    </defs>
    <circle cx="32" cy="34" r="24.5" fill="url(#g)" stroke="${ringColor}" stroke-width="1.8"/>
    <path d="M32 16.5 C34.1 26.8, 39.2 31.9, 49.5 34 C39.2 36.1, 34.1 41.2, 32 51.5 C29.9 41.2, 24.8 36.1, 14.5 34 C24.8 31.9, 29.9 26.8, 32 16.5 Z" fill="#FFFFFF"/>
    ${ornamentSvg}
  </svg>`;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

export function applySeasonalBrowserChrome(
  event: SeasonalEventInfo | null,
  themeMode: AppThemeMode,
  language: AppLanguage
): void {
  if (typeof document === 'undefined') return;

  const faviconEl = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  const seasonalHref = buildSeasonalFaviconDataUrl(event);
  if (faviconEl) {
    if (seasonalHref) {
      faviconEl.setAttribute('type', 'image/svg+xml');
      faviconEl.setAttribute('href', seasonalHref);
    } else {
      faviconEl.setAttribute('type', 'image/png');
      faviconEl.setAttribute('href', DEFAULT_FAVICON_HREF);
    }
  }

  const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (metaTheme) {
    if (event?.id === 'noel') {
      metaTheme.setAttribute('content', themeMode === 'dark' ? '#120b0d' : '#f8f5f5');
    } else {
      metaTheme.setAttribute('content', themeMode === 'dark' ? '#07090d' : '#f2f2f7');
    }
  }

  const baseTitle =
    language === 'en'
      ? 'EVOLYS — ATS Resume Audit, AI Rewrite & Career Suite'
      : 'EVOLYS — Analyse ATS, Correction & Recréation de CV';
  document.title = event ? `${event.title[language]} · EVOLYS` : baseTitle;
}
