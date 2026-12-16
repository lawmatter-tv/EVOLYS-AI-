import React from 'react';

export type SquircleTone =
  | 'red'
  | 'blue'
  | 'azure'
  | 'green'
  | 'amber'
  | 'orange'
  | 'purple'
  | 'indigo'
  | 'cyan'
  | 'pink'
  | 'teal'
  | 'slate';

export type SquircleVariant =
  | 'profile'
  | 'bookmark'
  | 'cv'
  | 'document'
  | 'briefcase'
  | 'folder'
  | 'bell'
  | 'shield'
  | 'chart'
  | 'gauge'
  | 'appearance'
  | 'globe'
  | 'graduation'
  | 'award'
  | 'laptop'
  | 'gift'
  | 'shop'
  | 'building'
  | 'settings'
  | 'search'
  | 'help'
  | 'mail'
  | 'mic'
  | 'check'
  | 'sliders'
  | 'target'
  | 'pin'
  | 'cloud'
  | 'sound'
  | 'sound-off'
  | 'bolt'
  | 'users';

const TONE_GRADIENTS: Record<SquircleTone, { background: string; glow: string }> = {
  red: {
    background: 'linear-gradient(180deg, #FF5147 0%, #E02424 100%)',
    glow: '0 3px 10px rgba(255, 59, 48, 0.28)',
  },
  blue: {
    background: 'linear-gradient(180deg, #2793FF 0%, #0066E6 100%)',
    glow: '0 3px 10px rgba(0, 122, 255, 0.28)',
  },
  azure: {
    background: 'linear-gradient(180deg, #47BFFF 0%, #0088CC 100%)',
    glow: '0 3px 10px rgba(42, 171, 238, 0.28)',
  },
  green: {
    background: 'linear-gradient(180deg, #45D96B 0%, #24A148 100%)',
    glow: '0 3px 10px rgba(52, 199, 89, 0.26)',
  },
  amber: {
    background: 'linear-gradient(180deg, #FFAC26 0%, #E07A00 100%)',
    glow: '0 3px 10px rgba(255, 149, 0, 0.28)',
  },
  orange: {
    background: 'linear-gradient(180deg, #FF8236 0%, #E05300 100%)',
    glow: '0 3px 10px rgba(255, 115, 36, 0.28)',
  },
  purple: {
    background: 'linear-gradient(180deg, #B86BFF 0%, #7F35D6 100%)',
    glow: '0 3px 10px rgba(175, 82, 222, 0.28)',
  },
  indigo: {
    background: 'linear-gradient(180deg, #6F6DF2 0%, #4845C7 100%)',
    glow: '0 3px 10px rgba(88, 86, 214, 0.28)',
  },
  cyan: {
    background: 'linear-gradient(180deg, #43C6E0 0%, #118AB2 100%)',
    glow: '0 3px 10px rgba(48, 176, 199, 0.26)',
  },
  pink: {
    background: 'linear-gradient(180deg, #FF4D73 0%, #D91B42 100%)',
    glow: '0 3px 10px rgba(255, 45, 85, 0.28)',
  },
  teal: {
    background: 'linear-gradient(180deg, #1ED4CA 0%, #0D9488 100%)',
    glow: '0 3px 10px rgba(0, 199, 190, 0.26)',
  },
  slate: {
    background: 'linear-gradient(180deg, #9898A0 0%, #63636A 100%)',
    glow: '0 3px 10px rgba(142, 142, 147, 0.24)',
  },
};

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg', { box: string; svg: string }> = {
  xs: { box: 'w-[26px] h-[26px] rounded-[7.5px]', svg: 'w-[14px] h-[14px]' },
  sm: { box: 'w-[30px] h-[30px] rounded-[9px]', svg: 'w-[17px] h-[17px]' },
  md: { box: 'w-[36px] h-[36px] rounded-[10.5px]', svg: 'w-[20px] h-[20px]' },
  lg: { box: 'w-[44px] h-[44px] rounded-[13px]', svg: 'w-[24px] h-[24px]' },
};

function renderSolidWhiteGlyph(variant: SquircleVariant, svgClass: string) {
  const base = `${svgClass} text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.14)]`;
  switch (variant) {
    case 'profile':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Zm0 11c4.42 0 8 2.46 8 5.5 0 1.1-.9 2-2 2H6c-1.1 0-2-.9-2-2 0-3.04 3.58-5.5 8-5.5Z" />
        </svg>
      );
    case 'bookmark':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M6.5 3h11A1.5 1.5 0 0 1 19 4.5v16.1a.6.6 0 0 1-.96.48L12 16.5l-6.04 4.58A.6.6 0 0 1 5 20.6V4.5A1.5 1.5 0 0 1 6.5 3Z" />
        </svg>
      );
    case 'cv':
    case 'document':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M6.5 2.5h7.3a1.5 1.5 0 0 1 1.06.44l3.7 3.7a1.5 1.5 0 0 1 .44 1.06V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4a1.5 1.5 0 0 1 1.5-1.5Zm2.25 9.25a.9.9 0 1 0 0 1.8h6.5a.9.9 0 1 0 0-1.8h-6.5Zm0 3.75a.9.9 0 1 0 0 1.8h4.5a.9.9 0 1 0 0-1.8h-4.5ZM8.75 8a.9.9 0 1 0 0 1.8h3.2a.9.9 0 1 0 0-1.8h-3.2Z" />
        </svg>
      );
    case 'briefcase':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M9.5 3h5A2.5 2.5 0 0 1 17 5.5V7h2.5A2.5 2.5 0 0 1 22 9.5v9A2.5 2.5 0 0 1 19.5 21h-15A2.5 2.5 0 0 1 2 18.5v-9A2.5 2.5 0 0 1 4.5 7H7V5.5A2.5 2.5 0 0 1 9.5 3Zm0 2a.5.5 0 0 0-.5.5V7h6V5.5a.5.5 0 0 0-.5-.5h-5Zm1 7.25a1 1 0 0 0-1 1v.5a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-.5a1 1 0 0 0-1-1h-3Z" />
        </svg>
      );
    case 'folder':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M3.5 4.5h5.8a1.5 1.5 0 0 1 1.15.54l1.3 1.56h8.75A1.5 1.5 0 0 1 22 8.1v10.4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a1.5 1.5 0 0 1 1.5-1.5Z" />
        </svg>
      );
    case 'bell':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 2.5a1.5 1.5 0 0 1 1.5 1.5v.36a6.01 6.01 0 0 1 4.5 5.81v3.72l1.45 1.94A1 1 0 0 1 18.65 17.5H5.35a1 1 0 0 1-.8-1.6L6 13.96v-3.79a6.01 6.01 0 0 1 4.5-5.81V4A1.5 1.5 0 0 1 12 2.5Zm-2.5 16.5h5a2.5 2.5 0 0 1-5 0Z" />
        </svg>
      );
    case 'shield':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 2.3 4.5 5.3a1 1 0 0 0-.62.93v4.92c0 5.15 3.45 9.85 8.12 10.85 4.67-1 8.12-5.7 8.12-10.85V6.23a1 1 0 0 0-.62-.93L12 2.3Zm3.6 7.5-4.12 4.3a1 1 0 0 1-1.44 0l-1.95-2a1 1 0 0 1 1.42-1.41l1.23 1.26 3.41-3.56a1 1 0 1 1 1.45 1.41Z" />
        </svg>
      );
    case 'chart':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M11.2 2.6a9.4 9.4 0 1 0 9.8 11.2.8.8 0 0 0-.8-.92h-7.88a.8.8 0 0 1-.8-.8V3.4a.8.8 0 0 0-.92-.8Zm2.8 0a.8.8 0 0 0-.8.8v7.4c0 .44.36.8.8.8h7.4a.8.8 0 0 0 .8-.8 8.2 8.2 0 0 0-8.2-8.2Z" />
        </svg>
      );
    case 'gauge':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 4a9 9 0 0 0-9 9c0 2.02.67 3.9 1.8 5.4.4.53 1.15.63 1.68.22a1.2 1.2 0 0 0 .22-1.68A6.6 6.6 0 1 1 17.3 17a1.2 1.2 0 0 0 .22 1.68c.53.4 1.28.3 1.68-.22A9 9 0 0 0 12 4Zm4.05 5.15a1.1 1.1 0 0 0-1.56 0l-2.92 2.92a1.75 1.75 0 1 0 1.56 1.56l2.92-2.92a1.1 1.1 0 0 0 0-1.56Z" />
        </svg>
      );
    case 'appearance':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm0 2.2v14.6a7.3 7.3 0 0 1 0-14.6Z" />
        </svg>
      );
    case 'globe':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm5.92 5.2h-2.55a12.5 12.5 0 0 0-1.15-2.85 7.54 7.54 0 0 1 3.7 2.85ZM12 4.6c.75 1.04 1.32 2.13 1.68 3.1h-3.36C10.68 6.73 11.25 5.64 12 4.6ZM4.82 14.3a7.56 7.56 0 0 1 0-4.6h2.7a14.4 14.4 0 0 0 0 4.6h-2.7Zm1.26 2h2.55c.31 1.02.7 1.98 1.15 2.85a7.54 7.54 0 0 1-3.7-2.85Zm2.55-8.6H6.08a7.54 7.54 0 0 1 3.7-2.85c-.45.87-.84 1.83-1.15 2.85ZM12 19.4c-.75-1.04-1.32-2.13-1.68-3.1h3.36c-.36.97-.93 2.06-1.68 3.1Zm2.1-5.1H9.9a12.2 12.2 0 0 1 0-4.6h4.2a12.2 12.2 0 0 1 0 4.6Zm.12 4.85c.45-.87.84-1.83 1.15-2.85h2.55a7.54 7.54 0 0 1-3.7 2.85Zm2.26-4.85a14.4 14.4 0 0 0 0-4.6h2.7a7.56 7.56 0 0 1 0 4.6h-2.7Z" />
        </svg>
      );
    case 'graduation':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 3.5 2 8.2l10 4.7 8.2-3.85V15h1.8V8.2L12 3.5ZM6 12.4v4.4c0 1.8 2.69 3.2 6 3.2s6-1.4 6-3.2v-4.4l-6 2.82-6-2.82Z" />
        </svg>
      );
    case 'award':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 2.5a6.2 6.2 0 1 0 0 12.4 6.2 6.2 0 0 0 0-12.4Zm-3.8 12.9-.95 5.4a.7.7 0 0 0 1.05.72L12 19.4l3.7 2.12a.7.7 0 0 0 1.05-.72l-.95-5.4a7.7 7.7 0 0 1-7.6 0Z" />
        </svg>
      );
    case 'laptop':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M5 5h14a2 2 0 0 1 2 2v9H3V7a2 2 0 0 1 2-2Zm-3 12.5h20a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 17.5Z" />
        </svg>
      );
    case 'gift':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M7.5 3A2.5 2.5 0 0 0 5 5.5c0 .95.53 1.77 1.32 2.2H4a1.5 1.5 0 0 0-1.5 1.5v2a1 1 0 0 0 1 1H11V7.7h2V12.2h7.5a1 1 0 0 0 1-1v-2A1.5 1.5 0 0 0 20 7.7h-2.32A2.5 2.5 0 0 0 16.5 3c-1.56 0-2.82 1.18-3.5 2.5-.68-1.32-1.94-2.5-3.5-2.5H7.5ZM4 13.7V19a2 2 0 0 0 2 2h5v-7.3H4Zm9 0V21h5a2 2 0 0 0 2-2v-5.3h-7Z" />
        </svg>
      );
    case 'shop':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M8.5 7V6a3.5 3.5 0 1 1 7 0v1h3a1.5 1.5 0 0 1 1.49 1.34l1 10.5A2 2 0 0 1 19 21H5a2 2 0 0 1-1.99-2.16l1-10.5A1.5 1.5 0 0 1 5.5 7h3Zm2 0h3V6a1.5 1.5 0 0 0-3 0v1Z" />
        </svg>
      );
    case 'building':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M4.5 3h9A1.5 1.5 0 0 1 15 4.5V9h4.5A1.5 1.5 0 0 1 21 10.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4.5A1.5 1.5 0 0 1 4.5 3ZM7 6.5v2h2v-2H7Zm0 4v2h2v-2H7Zm4-4v2h2v-2h-2Zm0 4v2h2v-2h-2Zm-4 4v2h2v-2H7Zm8-2v2h2.5v-2H15Zm0 3.5v2h2.5V16H15Z" />
        </svg>
      );
    case 'settings':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M10.4 2.3a1.6 1.6 0 0 1 3.2 0l.25 1.5a7.5 7.5 0 0 1 1.98.82l1.25-.92a1.6 1.6 0 0 1 2.26 2.26l-.92 1.25c.34.62.62 1.28.82 1.98l1.5.25a1.6 1.6 0 0 1 0 3.2l-1.5.25a7.5 7.5 0 0 1-.82 1.98l.92 1.25a1.6 1.6 0 0 1-2.26 2.26l-1.25-.92a7.5 7.5 0 0 1-1.98.82l-.25 1.5a1.6 1.6 0 0 1-3.2 0l-.25-1.5a7.5 7.5 0 0 1-1.98-.82l-1.25.92a1.6 1.6 0 0 1-2.26-2.26l.92-1.25a7.5 7.5 0 0 1-.82-1.98l-1.5-.25a1.6 1.6 0 0 1 0-3.2l1.5-.25c.2-.7.48-1.36.82-1.98l-.92-1.25a1.6 1.6 0 0 1 2.26-2.26l1.25.92c.62-.34 1.28-.62 1.98-.82l.25-1.5ZM12 8.75a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Z" />
        </svg>
      );
    case 'search':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M10.5 3.5a7 7 0 1 0 4.38 12.46l3.83 3.83a1.2 1.2 0 0 0 1.7-1.7l-3.83-3.83A7 7 0 0 0 10.5 3.5Zm0 2.4a4.6 4.6 0 1 1 0 9.2 4.6 4.6 0 0 1 0-9.2Z" />
        </svg>
      );
    case 'help':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm0 4.2c1.82 0 3.2 1.15 3.2 2.85 0 1.18-.65 1.97-1.64 2.56-.73.44-.96.76-.96 1.44v.25a1 1 0 1 1-2 0v-.3c0-1.3.64-2.1 1.68-2.71.6-.35.92-.72.92-1.24 0-.62-.48-1.05-1.2-1.05-.68 0-1.15.4-1.26 1a1 1 0 1 1-1.97-.36C9.13 7.64 10.42 6.7 12 6.7Zm0 10.8a1.15 1.15 0 1 1 0-2.3 1.15 1.15 0 0 1 0 2.3Z" />
        </svg>
      );
    case 'mail':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm0 2.5V8l8 4.8L20 8v-.5l-8 4.8-8-4.8Z" />
        </svg>
      );
    case 'mic':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 2.5a3.5 3.5 0 0 1 3.5 3.5v6a3.5 3.5 0 0 1-7 0V6A3.5 3.5 0 0 1 12 2.5Zm-6 8.8a1 1 0 0 1 1 1 5 5 0 0 0 10 0 1 1 0 1 1 2 0 7.01 7.01 0 0 1-6 6.93V21a1 1 0 1 1-2 0v-1.77a7.01 7.01 0 0 1-6-6.93 1 1 0 0 1 1-1Z" />
        </svg>
      );
    case 'check':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm4.42 7.57-4.88 5.2a1 1 0 0 1-1.45.02l-2.52-2.55a1 1 0 0 1 1.42-1.4l1.79 1.81 4.18-4.46a1 1 0 1 1 1.46 1.38Z" />
        </svg>
      );
    case 'sliders':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M4 6a1 1 0 0 0 0 2h5.17a2.5 2.5 0 0 0 4.66 0H20a1 1 0 1 0 0-2h-6.17a2.5 2.5 0 0 0-4.66 0H4Zm0 5a1 1 0 1 0 0 2h1.17a2.5 2.5 0 0 0 4.66 0H20a1 1 0 1 0 0-2H9.83a2.5 2.5 0 0 0-4.66 0H4Zm0 5a1 1 0 1 0 0 2h9.17a2.5 2.5 0 0 0 4.66 0H20a1 1 0 1 0 0-2h-2.17a2.5 2.5 0 0 0-4.66 0H4Z" />
        </svg>
      );
    case 'target':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm0 3.3a6.2 6.2 0 1 1 0 12.4 6.2 6.2 0 0 1 0-12.4Zm0 3a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4Z" />
        </svg>
      );
    case 'pin':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M12 2.5a6.8 6.8 0 0 0-6.8 6.8c0 4.75 5.65 11.2 6.08 11.68a.95.95 0 0 0 1.44 0c.43-.48 6.08-6.93 6.08-11.68A6.8 6.8 0 0 0 12 2.5Zm0 9.3a2.6 2.6 0 1 1 0-5.2 2.6 2.6 0 0 1 0 5.2Z" />
        </svg>
      );
    case 'cloud':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M16.8 19H7.2a4.7 4.7 0 0 1-.82-9.33A5.8 5.8 0 0 1 17.6 10.7a4.2 4.2 0 0 1-.8 8.3Z" />
        </svg>
      );
    case 'sound':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M13.2 4.3a1 1 0 0 1 1.56.83v13.74a1 1 0 0 1-1.56.83l-4.9-3.4H5a2 2 0 0 1-2-2V9.7a2 2 0 0 1 2-2h3.3l4.9-3.4Zm4.25 3.45a1 1 0 0 1 1.4.12 6.2 6.2 0 0 1 0 8.26 1 1 0 1 1-1.52-1.3 4.2 4.2 0 0 0 0-5.66 1 1 0 0 1 .12-1.42Z" />
        </svg>
      );
    case 'sound-off':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M13.2 4.3a1 1 0 0 1 1.56.83v13.74a1 1 0 0 1-1.56.83l-4.9-3.4H5a2 2 0 0 1-2-2V9.7a2 2 0 0 1 2-2h3.3l4.9-3.4Zm4.1 5.1 2.1 2.1 2.1-2.1a.9.9 0 1 1 1.28 1.28L20.68 12l2.1 2.1a.9.9 0 1 1-1.28 1.28l-2.1-2.1-2.1 2.1a.9.9 0 1 1-1.28-1.28l2.1-2.1-2.1-2.1a.9.9 0 1 1 1.28-1.28Z" />
        </svg>
      );
    case 'bolt':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M13.4 2.4a.8.8 0 0 1 .95.98L13.1 10h5.4a.8.8 0 0 1 .64 1.28l-7.9 10.4a.8.8 0 0 1-1.42-.68L11.2 14H5.8a.8.8 0 0 1-.64-1.28l8.24-10.32Z" />
        </svg>
      );
    case 'users':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={base} aria-hidden="true">
          <path d="M9.5 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm7 2.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM9.5 13.5c3.87 0 7 2.1 7 4.7 0 1-.81 1.8-1.8 1.8H4.3c-.99 0-1.8-.8-1.8-1.8 0-2.6 3.13-4.7 7-4.7Zm7.1 1c2.6.25 4.9 1.72 4.9 3.8 0 .94-.76 1.7-1.7 1.7h-2.42c.2-.55.32-1.16.32-1.8 0-1.44-.44-2.72-1.1-3.7Z" />
        </svg>
      );
  }
}

export const EvolysSquircleIcon: React.FC<{
  variant: SquircleVariant;
  tone: SquircleTone;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}> = ({ variant, tone, size = 'sm', className = '' }) => {
  const palette = TONE_GRADIENTS[tone];
  const dims = SIZE_CLASSES[size];
  return (
    <span
      className={`tg-icon-tile ${dims.box} ${className}`}
      style={{
        backgroundImage: palette.background,
        boxShadow: `${palette.glow}, inset 0 1px 0 rgba(255, 255, 255, 0.36)`,
      }}
      aria-hidden="true"
    >
      {renderSolidWhiteGlyph(variant, dims.svg)}
    </span>
  );
};

export type Ani1NavKind =
  | 'cv'
  | 'results'
  | 'drafts'
  | 'academy'
  | 'scholarships'
  | 'freelance'
  | 'menu';

export const Ani1NavGlyph: React.FC<{
  kind: Ani1NavKind;
  active: boolean;
  className?: string;
}> = ({ kind, active, className = 'w-[20px] h-[20px]' }) => {
  switch (kind) {
    case 'cv':
      return active ? (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm0 3.7a2.9 2.9 0 1 1 0 5.8 2.9 2.9 0 0 1 0-5.8Zm0 7.4c2.85 0 5.1 1.38 5.58 3.24a7.1 7.1 0 0 1-11.16 0c.48-1.86 2.73-3.24 5.58-3.24Z" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9.2" />
          <circle cx="12" cy="9.2" r="2.7" />
          <path d="M7.2 18.2c1.15-2 2.84-3 4.8-3s3.65 1 4.8 3" />
        </svg>
      );
    case 'results':
      return active ? (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M9.5 3h5A2.5 2.5 0 0 1 17 5.5V7h2.5A2.5 2.5 0 0 1 22 9.5v9A2.5 2.5 0 0 1 19.5 21h-15A2.5 2.5 0 0 1 2 18.5v-9A2.5 2.5 0 0 1 4.5 7H7V5.5A2.5 2.5 0 0 1 9.5 3Zm0 2a.5.5 0 0 0-.5.5V7h6V5.5a.5.5 0 0 0-.5-.5h-5Zm1 7.25a1 1 0 0 0-1 1v.5a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-.5a1 1 0 0 0-1-1h-3Z" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <rect x="3" y="7" width="18" height="13" rx="2.5" />
          <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M10 13h4" />
        </svg>
      );
    case 'drafts':
      return active ? (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8.2a2.5 2.5 0 0 1-2.5 2.5H9.6l-4.2 3.35A.7.7 0 0 1 4.3 19V5.5Zm4.2 3.3a.9.9 0 1 0 0 1.8h7.6a.9.9 0 1 0 0-1.8H8.2Zm0 3.6a.9.9 0 1 0 0 1.8h5.2a.9.9 0 1 0 0-1.8H8.2Z" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M5 18.5V6a2.5 2.5 0 0 1 2.5-2.5h9A2.5 2.5 0 0 1 19 6v7.5a2.5 2.5 0 0 1-2.5 2.5H9.2l-3.4 2.8a.45.45 0 0 1-.8-.3Z" />
          <path d="M8.5 8.5h7M8.5 12h4.5" />
        </svg>
      );
    case 'academy':
      return active ? (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 3.4 2 8.1l10 4.7 8.2-3.85V15H22V8.1L12 3.4ZM6 12.4v4.4c0 1.8 2.69 3.2 6 3.2s6-1.4 6-3.2v-4.4l-6 2.82-6-2.82Z" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="m2 9 10-4.5L22 9l-10 4.5L2 9Z" />
          <path d="M6.5 11.2v4.6c0 1.5 2.46 2.7 5.5 2.7s5.5-1.2 5.5-2.7v-4.6M20.5 9.8v5.2" />
        </svg>
      );
    case 'scholarships':
      return active ? (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 2.5a6.2 6.2 0 1 0 0 12.4 6.2 6.2 0 0 0 0-12.4Zm-3.8 12.9-.95 5.4a.7.7 0 0 0 1.05.72L12 19.4l3.7 2.12a.7.7 0 0 0 1.05-.72l-.95-5.4a7.7 7.7 0 0 1-7.6 0Z" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <circle cx="12" cy="8.5" r="5.5" />
          <path d="m9 13.5-1 7 4-2.3 4 2.3-1-7" />
        </svg>
      );
    case 'freelance':
      return active ? (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M5 5h14a2 2 0 0 1 2 2v9H3V7a2 2 0 0 1 2-2Zm-3 12.5h20a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 17.5Z" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <rect x="4" y="5" width="16" height="10.5" rx="2" />
          <path d="M2.5 18.5h19" />
        </svg>
      );
    case 'menu':
      return active ? (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M10.4 2.3a1.6 1.6 0 0 1 3.2 0l.25 1.5a7.5 7.5 0 0 1 1.98.82l1.25-.92a1.6 1.6 0 0 1 2.26 2.26l-.92 1.25c.34.62.62 1.28.82 1.98l1.5.25a1.6 1.6 0 0 1 0 3.2l-1.5.25a7.5 7.5 0 0 1-.82 1.98l.92 1.25a1.6 1.6 0 0 1-2.26 2.26l-1.25-.92a7.5 7.5 0 0 1-1.98.82l-.25 1.5a1.6 1.6 0 0 1-3.2 0l-.25-1.5a7.5 7.5 0 0 1-1.98-.82l-1.25.92a1.6 1.6 0 0 1-2.26-2.26l.92-1.25a7.5 7.5 0 0 1-.82-1.98l-1.5-.25a1.6 1.6 0 0 1 0-3.2l1.5-.25c.2-.7.48-1.36.82-1.98l-.92-1.25a1.6 1.6 0 0 1 2.26-2.26l1.25.92c.62-.34 1.28-.62 1.98-.82l.25-1.5ZM12 8.75a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Z" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.85}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4Z" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </svg>
      );
  }
};
