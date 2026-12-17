export type SeasonalEventId =
  | 'christmas'
  | 'new_year'
  | 'valentine'
  | 'womens_day'
  | 'easter'
  | 'labor_day'
  | 'music_day'
  | 'back_to_school'
  | 'halloween';

export type SeasonalMode = 'auto' | 'off';

export type SeasonalParticleKind =
  | 'snow'
  | 'fireworks'
  | 'hearts'
  | 'mimosa'
  | 'eggs'
  | 'lilies'
  | 'notes'
  | 'leaves'
  | 'spooky';

export interface SeasonalEventConfig {
  id: SeasonalEventId;
  titleFr: string;
  titleEn: string;
  shortTagFr: string;
  shortTagEn: string;
  periodLabelFr: string;
  periodLabelEn: string;
  greetingFr: string;
  greetingEn: string;
  accentFrom: string;
  accentTo: string;
  badgeColor: string;
  particleColors: string[];
  particleKind: SeasonalParticleKind;
}

const STORAGE_SEASONAL_MODE_KEY = 'evolys_seasonal_mode_v1';
const STORAGE_SEASONAL_PREVIEW_KEY = 'evolys_seasonal_preview_v1';

const DEFAULT_FAVICON_HREF = '/favicon.png?v=20261214';
const DEFAULT_APPLE_ICON_HREF = '/apple-touch-icon.png?v=20261214';

export const ALL_SEASONAL_EVENTS: SeasonalEventConfig[] = [
  {
    id: 'christmas',
    titleFr: 'Joyeuses Fêtes & Noël',
    titleEn: 'Merry Christmas & Holidays',
    shortTagFr: 'Noël',
    shortTagEn: 'Christmas',
    periodLabelFr: '15 déc. – 30 déc.',
    periodLabelEn: 'Dec 15 – Dec 30',
    greetingFr:
      'EVOLYS revêt ses couleurs de Noël pour accompagner vos candidatures et votre réussite de fin d’année.',
    greetingEn:
      'EVOLYS celebrates the holiday season with festive colors as you wrap up your career goals.',
    accentFrom: '#E11D48',
    accentTo: '#15803D',
    badgeColor: '#DC2626',
    particleColors: ['#0EA5E9', '#DC2626', '#16A34A', '#D97706'],
    particleKind: 'snow',
  },
  {
    id: 'new_year',
    titleFr: 'Bonne Année',
    titleEn: 'Happy New Year',
    shortTagFr: 'Nouvel An',
    shortTagEn: 'New Year',
    periodLabelFr: '31 déc. – 5 janv.',
    periodLabelEn: 'Dec 31 – Jan 5',
    greetingFr:
      'Nouvelle année, nouveaux défis professionnels ! Place aux grands projets et aux opportunités.',
    greetingEn:
      'New year, bold new career milestones! Wishing you breakthroughs and success ahead.',
    accentFrom: '#F59E0B',
    accentTo: '#1D4ED8',
    badgeColor: '#D97706',
    particleColors: ['#D97706', '#2563EB', '#DB2777', '#059669'],
    particleKind: 'fireworks',
  },
  {
    id: 'valentine',
    titleFr: 'Saint-Valentin',
    titleEn: "Valentine's Day",
    shortTagFr: '14 Février',
    shortTagEn: 'Valentine',
    periodLabelFr: '13 févr. – 15 févr.',
    periodLabelEn: 'Feb 13 – Feb 15',
    greetingFr:
      'Aimez votre parcours autant que vos ambitions : EVOLYS célèbre la passion du métier.',
    greetingEn:
      'Love your craft as much as your ambitions: celebrating passion and dedication.',
    accentFrom: '#EC4899',
    accentTo: '#BE123C',
    badgeColor: '#E11D48',
    particleColors: ['#E11D48', '#EC4899', '#F43F5E', '#D97706'],
    particleKind: 'hearts',
  },
  {
    id: 'womens_day',
    titleFr: 'Journée des Droits des Femmes',
    titleEn: "International Women's Day",
    shortTagFr: '8 Mars',
    shortTagEn: "Women's Day",
    periodLabelFr: '7 mars – 9 mars',
    periodLabelEn: 'Mar 7 – Mar 9',
    greetingFr:
      'Hommage au leadership, au talent et à l’impact des femmes dans tous les secteurs.',
    greetingEn:
      'Celebrating women’s leadership, innovation, and impact across every industry.',
    accentFrom: '#7C3AED',
    accentTo: '#DB2777',
    badgeColor: '#7C3AED',
    particleColors: ['#7C3AED', '#DB2777', '#CA8A04', '#9333EA'],
    particleKind: 'mimosa',
  },
  {
    id: 'easter',
    titleFr: 'Joyeuses Pâques',
    titleEn: 'Happy Easter',
    shortTagFr: 'Pâques',
    shortTagEn: 'Easter',
    periodLabelFr: 'Week-end de Pâques',
    periodLabelEn: 'Easter Weekend',
    greetingFr:
      'Renouveau printanier et belles découvertes : un souffle frais sur votre recherche d’opportunités.',
    greetingEn:
      'Spring renewal and fresh opportunities to discover across your career journey.',
    accentFrom: '#10B981',
    accentTo: '#38BDF8',
    badgeColor: '#059669',
    particleColors: ['#EC4899', '#0284C7', '#CA8A04', '#16A34A'],
    particleKind: 'eggs',
  },
  {
    id: 'labor_day',
    titleFr: 'Fête du Travail',
    titleEn: 'International Workers Day',
    shortTagFr: '1er Mai',
    shortTagEn: 'May 1',
    periodLabelFr: '30 avr. – 2 mai',
    periodLabelEn: 'Apr 30 – May 2',
    greetingFr:
      'Un brin de muguet porte-bonheur pour saluer votre savoir-faire et chaque effort au quotidien.',
    greetingEn:
      'Celebrating dedication, craftsmanship, and every milestone you build in your career.',
    accentFrom: '#16A34A',
    accentTo: '#0D9488',
    badgeColor: '#15803D',
    particleColors: ['#16A34A', '#0D9488', '#059669', '#CA8A04'],
    particleKind: 'lilies',
  },
  {
    id: 'music_day',
    titleFr: 'Fête de la Musique',
    titleEn: 'World Music Day',
    shortTagFr: '21 Juin',
    shortTagEn: 'Music Day',
    periodLabelFr: '20 juin – 22 juin',
    periodLabelEn: 'Jun 20 – Jun 22',
    greetingFr:
      'Donnez du rythme à vos projets : créativité, énergie estivale et belles harmonies.',
    greetingEn:
      'Bring rhythm to your ambitions with summer energy and creative harmony.',
    accentFrom: '#6366F1',
    accentTo: '#F97316',
    badgeColor: '#4F46E5',
    particleColors: ['#4F46E5', '#EA580C', '#CA8A04', '#0284C7'],
    particleKind: 'notes',
  },
  {
    id: 'back_to_school',
    titleFr: 'Rentrée & Nouveaux Objectifs',
    titleEn: 'Back to Career & Study',
    shortTagFr: 'Rentrée',
    shortTagEn: 'Back to School',
    periodLabelFr: '1 sept. – 7 sept.',
    periodLabelEn: 'Sep 1 – Sep 7',
    greetingFr:
      'Cap sur la rentrée : CV affûté, nouvelles compétences et bourses d’études à portée de main.',
    greetingEn:
      'Fresh season ahead: sharp resumes, new skills, and scholarships within reach.',
    accentFrom: '#EA580C',
    accentTo: '#0284C7',
    badgeColor: '#D97706',
    particleColors: ['#EA580C', '#D97706', '#0284C7', '#DC2626'],
    particleKind: 'leaves',
  },
  {
    id: 'halloween',
    titleFr: 'Soirée d’Halloween',
    titleEn: 'Happy Halloween',
    shortTagFr: 'Halloween',
    shortTagEn: 'Halloween',
    periodLabelFr: '29 oct. – 1 nov.',
    periodLabelEn: 'Oct 29 – Nov 1',
    greetingFr:
      'Pas de peur face aux ATS ! Votre candidature reste brillante même la nuit d’Halloween.',
    greetingEn:
      'Nothing scary about ATS filters when your application shines all night long.',
    accentFrom: '#EA580C',
    accentTo: '#6D28D9',
    badgeColor: '#EA580C',
    particleColors: ['#EA580C', '#7C3AED', '#CA8A04', '#475569'],
    particleKind: 'spooky',
  },
];

/**
 * Anonymous Gregorian Easter algorithm (returns local Date for Easter Sunday).
 */
export function computeEasterSunday(year: number): Date {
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
  return new Date(year, month - 1, day);
}

function toDayStamp(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function isMonthDayInRange(
  month: number, // 1..12
  day: number,
  startMonth: number,
  startDay: number,
  endMonth: number,
  endDay: number
): boolean {
  const current = month * 100 + day;
  const start = startMonth * 100 + startDay;
  const end = endMonth * 100 + endDay;
  if (start <= end) {
    return current >= start && current <= end;
  }
  // Crosses year boundary (e.g. Dec 31 .. Jan 5)
  return current >= start || current <= end;
}

export function getCalendarSeasonalEvent(date: Date = new Date()): SeasonalEventConfig | null {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();

  if (isMonthDayInRange(month, day, 12, 15, 12, 30)) {
    return ALL_SEASONAL_EVENTS.find((e) => e.id === 'christmas') || null;
  }
  if (isMonthDayInRange(month, day, 12, 31, 1, 5)) {
    return ALL_SEASONAL_EVENTS.find((e) => e.id === 'new_year') || null;
  }
  if (isMonthDayInRange(month, day, 2, 13, 2, 15)) {
    return ALL_SEASONAL_EVENTS.find((e) => e.id === 'valentine') || null;
  }
  if (isMonthDayInRange(month, day, 3, 7, 3, 9)) {
    return ALL_SEASONAL_EVENTS.find((e) => e.id === 'womens_day') || null;
  }

  // Easter weekend: Good Friday (-2d) through Easter Monday (+1d)
  const easterSunday = computeEasterSunday(year);
  const todayStamp = toDayStamp(date);
  const easterStamp = toDayStamp(easterSunday);
  const diffDays = Math.round((todayStamp - easterStamp) / 86_400_000);
  if (diffDays >= -2 && diffDays <= 1) {
    return ALL_SEASONAL_EVENTS.find((e) => e.id === 'easter') || null;
  }

  if (isMonthDayInRange(month, day, 4, 30, 5, 2)) {
    return ALL_SEASONAL_EVENTS.find((e) => e.id === 'labor_day') || null;
  }
  if (isMonthDayInRange(month, day, 6, 20, 6, 22)) {
    return ALL_SEASONAL_EVENTS.find((e) => e.id === 'music_day') || null;
  }
  if (isMonthDayInRange(month, day, 9, 1, 9, 7)) {
    return ALL_SEASONAL_EVENTS.find((e) => e.id === 'back_to_school') || null;
  }
  if (isMonthDayInRange(month, day, 10, 29, 11, 1)) {
    return ALL_SEASONAL_EVENTS.find((e) => e.id === 'halloween') || null;
  }

  return null;
}

export function readSeasonalMode(): SeasonalMode {
  try {
    const raw = localStorage.getItem(STORAGE_SEASONAL_MODE_KEY);
    return raw === 'off' ? 'off' : 'auto';
  } catch {
    return 'auto';
  }
}

export function writeSeasonalMode(mode: SeasonalMode): void {
  try {
    localStorage.setItem(STORAGE_SEASONAL_MODE_KEY, mode);
  } catch {
    // Ignore storage quota errors
  }
}

export function readSeasonalPreviewId(): SeasonalEventId | null {
  try {
    const raw = localStorage.getItem(STORAGE_SEASONAL_PREVIEW_KEY);
    if (!raw) return null;
    return ALL_SEASONAL_EVENTS.some((e) => e.id === raw)
      ? (raw as SeasonalEventId)
      : null;
  } catch {
    return null;
  }
}

export function writeSeasonalPreviewId(id: SeasonalEventId | null): void {
  try {
    if (!id) {
      localStorage.removeItem(STORAGE_SEASONAL_PREVIEW_KEY);
    } else {
      localStorage.setItem(STORAGE_SEASONAL_PREVIEW_KEY, id);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getActiveSeasonalEvent(
  mode: SeasonalMode = readSeasonalMode(),
  previewId: SeasonalEventId | null = readSeasonalPreviewId(),
  date: Date = new Date()
): SeasonalEventConfig | null {
  if (mode === 'off') return null;
  if (previewId) {
    return ALL_SEASONAL_EVENTS.find((e) => e.id === previewId) || null;
  }
  return getCalendarSeasonalEvent(date);
}

function getFaviconAdornmentSvg(eventId: SeasonalEventId): string {
  switch (eventId) {
    case 'christmas':
      // Festive Santa hat tilted on top-right + golden snow star
      return `
        <path d="M35 16 C40 6 52 8 54 18 L34 21 Z" fill="#EF4444" stroke="#FFFFFF" stroke-width="1.5" stroke-linejoin="round"/>
        <circle cx="55" cy="18" r="3.4" fill="#FFFFFF"/>
        <rect x="32" y="18" width="21" height="5" rx="2.5" transform="rotate(8 42 20)" fill="#FFFFFF"/>
        <circle cx="15" cy="17" r="2.2" fill="#FDE047"/>
      `;
    case 'new_year':
      // Fireworks sparkle stars
      return `
        <path d="M49 9 L50.6 13.4 L55 15 L50.6 16.6 L49 21 L47.4 16.6 L43 15 L47.4 13.4 Z" fill="#FDE047"/>
        <circle cx="16" cy="16" r="2.4" fill="#FDE047"/>
        <circle cx="52" cy="48" r="2" fill="#60A5FA"/>
      `;
    case 'valentine':
      // Glossy heart crest
      return `
        <path d="M49 12 C47 9.5 43.2 10 43 13.5 C42.8 16.8 49 20.5 49 20.5 C49 20.5 55.2 16.8 55 13.5 C54.8 10 51 9.5 49 12 Z" fill="#FF375F" stroke="#FFFFFF" stroke-width="1.6"/>
      `;
    case 'womens_day':
      // Golden mimosa bloom / Venus crest accent
      return `
        <circle cx="49" cy="14" r="5" fill="#FACC15" stroke="#FFFFFF" stroke-width="1.5"/>
        <circle cx="43" cy="18" r="3" fill="#FDE047"/>
        <circle cx="53" cy="20" r="2.8" fill="#F472B6"/>
      `;
    case 'easter':
      // Cute bunny ears peeking from top + pastel egg badge
      return `
        <ellipse cx="24" cy="9" rx="3.4" ry="7.2" transform="rotate(-14 24 9)" fill="#FFFFFF" stroke="#059669" stroke-width="1.4"/>
        <ellipse cx="38" cy="9" rx="3.4" ry="7.2" transform="rotate(14 38 9)" fill="#FFFFFF" stroke="#059669" stroke-width="1.4"/>
        <ellipse cx="50" cy="49" rx="5.2" ry="6.8" fill="#FDE047" stroke="#FFFFFF" stroke-width="1.6"/>
      `;
    case 'labor_day':
      // Lily-of-the-valley bells
      return `
        <path d="M44 21 Q48 12 54 14" stroke="#BBF7D0" stroke-width="2" fill="none" stroke-linecap="round"/>
        <circle cx="47" cy="17" r="2.6" fill="#FFFFFF"/>
        <circle cx="52" cy="15" r="2.4" fill="#FFFFFF"/>
      `;
    case 'music_day':
      // Eighth note badge
      return `
        <path d="M46 20 V11 L54 9 V18" stroke="#FFFFFF" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="44" cy="20" r="2.6" fill="#FACC15"/>
        <circle cx="52" cy="18" r="2.6" fill="#FACC15"/>
      `;
    case 'back_to_school':
      // Autumn leaf / graduation sparkle
      return `
        <path d="M49 9 L55 15 L49 21 L43 15 Z" fill="#FBBF24" stroke="#FFFFFF" stroke-width="1.4"/>
      `;
    case 'halloween':
      // Glowing crescent & mini pumpkin dot
      return `
        <path d="M51 10 A6 6 0 1 0 56 18 A4.8 4.8 0 1 1 51 10 Z" fill="#FDE047"/>
        <circle cx="16" cy="48" r="4.5" fill="#FB923C" stroke="#FFFFFF" stroke-width="1.4"/>
      `;
  }
}

export function buildSeasonalFaviconSvg(event: SeasonalEventConfig): string {
  const adornment = getFaviconAdornmentSvg(event.id);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
    <defs>
      <linearGradient id="g" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="${event.accentFrom}"/>
        <stop offset="100%" stop-color="${event.accentTo}"/>
      </linearGradient>
    </defs>
    <rect x="4" y="4" width="56" height="56" rx="16" fill="url(#g)"/>
    <rect x="19" y="34" width="6" height="12" rx="3" fill="#FFFFFF"/>
    <rect x="29" y="26" width="6" height="20" rx="3" fill="#FFFFFF"/>
    <rect x="39" y="18" width="6" height="28" rx="3" fill="#FFFFFF"/>
    ${adornment}
  </svg>`;
}

export function syncDynamicSeasonalFavicon(event: SeasonalEventConfig | null): void {
  if (typeof document === 'undefined') return;

  const iconEl = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  const appleEl = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');

  if (!event) {
    if (iconEl) {
      iconEl.type = 'image/png';
      iconEl.href = DEFAULT_FAVICON_HREF;
    }
    if (appleEl) {
      appleEl.href = DEFAULT_APPLE_ICON_HREF;
    }
    return;
  }

  const svg = buildSeasonalFaviconSvg(event);
  const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  if (iconEl) {
    iconEl.type = 'image/svg+xml';
    iconEl.href = dataUri;
  }
  if (appleEl) {
    appleEl.href = dataUri;
  }
}
