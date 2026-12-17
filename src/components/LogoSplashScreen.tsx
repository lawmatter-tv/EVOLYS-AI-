import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AppLanguage } from '../types';
import { SeasonalEventConfig } from '../utils/seasonalEvents';
import { EvolysEmblem } from './EvolysEmblem';

interface LogoSplashScreenProps {
  language: AppLanguage;
  seasonalEvent?: SeasonalEventConfig | null;
  onFinish: () => void;
}

const SPLASH_VIDEO_SRC =
  '/assets/aistudio/Animation_de_logo_EVOLYS_a64e44ea_t0.3-5_b612d571.mp4';
const SPLASH_FALLBACK_LOGO_SRC = '/assets/aistudio/image_74900d68.png';
const SPLASH_STORAGE_KEY = 'evolys_splash_shown';

export const LogoSplashScreen: React.FC<LogoSplashScreenProps> = ({
  language,
  seasonalEvent = null,
  onFinish,
}) => {
  const [visible, setVisible] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(SPLASH_STORAGE_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const [prefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  });
  const [useStaticFallback, setUseStaticFallback] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  });
  const [imgError, setImgError] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const dismissedRef = useRef(false);

  const dismiss = useCallback((immediate = false) => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    setVisible(false);
    window.setTimeout(() => {
      onFinishRef.current();
    }, immediate ? 80 : 280);
  }, []);

  useEffect(() => {
    if (!visible) {
      onFinishRef.current();
      return;
    }

    try {
      sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    } catch {
      // Ignore storage availability errors
    }

    if (prefersReducedMotion) {
      const reducedTimer = window.setTimeout(() => dismiss(true), 280);
      return () => window.clearTimeout(reducedTimer);
    }

    const safetyTimer = window.setTimeout(() => dismiss(false), 6200);

    const video = videoRef.current;
    if (video) {
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          setUseStaticFallback(true);
        });
      }
    }

    return () => window.clearTimeout(safetyTimer);
  }, [visible, prefersReducedMotion, dismiss]);

  useEffect(() => {
    if (!visible || !useStaticFallback || prefersReducedMotion) return;
    const fallbackTimer = window.setTimeout(() => dismiss(false), 950);
    return () => window.clearTimeout(fallbackTimer);
  }, [visible, useStaticFallback, prefersReducedMotion, dismiss]);

  const isEn = language === 'en';

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="evolys-splash-overlay"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          onClick={() => dismiss(false)}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden select-none cursor-pointer evolys-splash-backdrop"
          aria-label="EVOLYS"
        >
          {!useStaticFallback ? (
            <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                src={SPLASH_VIDEO_SRC}
                autoPlay
                muted
                playsInline
                preload="auto"
                onEnded={() => dismiss(false)}
                onError={() => setUseStaticFallback(true)}
                className="w-[152vw] max-w-none shrink-0 sm:w-full sm:max-w-4xl sm:max-h-[82dvh] h-auto object-contain pointer-events-none evolys-splash-video-mask"
              />
            </div>
          ) : (
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col items-center justify-center gap-3 px-6"
            >
              {seasonalEvent && (
                <EvolysEmblem size={52} mood="happy" seasonalEvent={seasonalEvent} />
              )}
              {!imgError ? (
                <img
                  src={SPLASH_FALLBACK_LOGO_SRC}
                  alt="EVOLYS"
                  onError={() => setImgError(true)}
                  className="h-12 sm:h-16 w-auto object-contain"
                />
              ) : (
                <span className="font-display text-4xl font-extrabold tracking-tight text-[#007AFF]">
                  EVOLYS
                </span>
              )}
            </motion.div>
          )}

          {seasonalEvent && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15, duration: 0.35 }}
              className="fixed bottom-16 sm:bottom-10 left-1/2 -translate-x-1/2 flex items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-white/88 border border-slate-900/10 shadow-sm backdrop-blur-md pointer-events-none max-w-[90vw]"
            >
              <EvolysEmblem size={24} mood="happy" seasonalEvent={seasonalEvent} />
              <span className="text-xs font-semibold text-slate-800 whitespace-nowrap truncate">
                {isEn ? seasonalEvent.titleEn : seasonalEvent.titleFr}
              </span>
            </motion.div>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              dismiss(false);
            }}
            className="fixed bottom-6 right-5 sm:bottom-8 sm:right-8 min-h-[44px] px-4 py-2 rounded-full bg-white/80 hover:bg-white text-slate-700 text-xs font-semibold border border-slate-900/10 shadow-sm backdrop-blur-md transition-colors cursor-pointer"
          >
            {isEn ? 'Skip' : 'Passer'}
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
