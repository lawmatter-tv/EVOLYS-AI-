import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AppLanguage } from '../types';

interface LogoSplashScreenProps {
  language: AppLanguage;
  onFinish: () => void;
}

export const LogoSplashScreen: React.FC<LogoSplashScreenProps> = ({
  language,
  onFinish,
}) => {
  const [visible, setVisible] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('evolys_splash_shown') !== '1';
    } catch {
      return true;
    }
  });
  const [imgError, setImgError] = useState(false);
  const isEn = language === 'en';

  useEffect(() => {
    if (!visible) {
      onFinish();
      return;
    }
    try {
      sessionStorage.setItem('evolys_splash_shown', '1');
    } catch {
      // Ignore storage availability errors
    }
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const duration = prefersReduced ? 180 : 420;

    const timer = setTimeout(() => {
      setVisible(false);
      setTimeout(onFinish, prefersReduced ? 60 : 180);
    }, duration);

    return () => clearTimeout(timer);
  }, [visible, onFinish]);

  if (!visible) return null;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          onClick={() => {
            setVisible(false);
            setTimeout(onFinish, 100);
          }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[var(--bg-canvas)] px-6 select-none cursor-pointer"
          aria-label="EVOLYS"
        >
          <div className="relative flex flex-col items-center gap-5">
            <motion.div
              initial={{ scale: 0.84, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
              className="relative flex items-center justify-center px-8 py-6 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)]"
            >
              {!imgError ? (
                <img
                  src="/assets/aistudio/image_74900d68.png"
                  alt="EVOLYS"
                  onError={() => setImgError(true)}
                  className="h-11 sm:h-14 w-auto object-contain dark:brightness-0 dark:invert"
                />
              ) : (
                <span className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--accent-text)]">
                  EVOLYS
                </span>
              )}
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.25, duration: 0.45 }}
              className="flex flex-col items-center gap-2.5 text-center"
            >
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[var(--accent-text)]">
                {isEn
                  ? 'Training · Employability · AI Studio'
                  : 'Formation · Employabilité · Studio IA'}
              </p>
              <div className="w-40 h-1 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                <motion.div
                  initial={{ x: '-100%' }}
                  animate={{ x: '0%' }}
                  transition={{ duration: 1.05, ease: [0.22, 1, 0.36, 1] }}
                  className="h-full w-full bg-[var(--accent)] rounded-full"
                />
              </div>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
