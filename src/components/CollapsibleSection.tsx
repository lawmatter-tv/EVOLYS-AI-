import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface CollapsibleSectionProps {
  title: string;
  subtitle?: string;
  metaText?: string;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
  className?: string;
  headerAction?: React.ReactNode;
  hideLabel?: string;
  showLabel?: string;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  title,
  subtitle,
  metaText,
  icon,
  defaultOpen = true,
  children,
  className = '',
  headerAction,
  hideLabel = 'Masquer',
  showLabel = 'Afficher',
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <section
      className={`bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl overflow-hidden transition-colors ${className}`}
    >
      <div className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          aria-expanded={isOpen}
          className="flex-1 min-w-0 flex items-start sm:items-center gap-3 text-left cursor-pointer group"
        >
          {icon && (
            <span className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
              {icon}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <h2 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)] truncate group-hover:text-[var(--accent-text)] transition-colors">
                {title}
              </h2>
              {metaText && (
                <span className="text-xs text-[var(--text-secondary)] font-semibold">
                  · {metaText}
                </span>
              )}
            </div>
            {subtitle && (
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-1">
                {subtitle}
              </p>
            )}
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {headerAction}
          <button
            type="button"
            onClick={() => setIsOpen((v) => !v)}
            aria-expanded={isOpen}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>{isOpen ? hideLabel : showLabel}</span>
            {isOpen ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="px-4 sm:px-6 pb-5 sm:pb-6 pt-1 border-t-2 border-[var(--border-hairline)]">
          {children}
        </div>
      )}
    </section>
  );
};
