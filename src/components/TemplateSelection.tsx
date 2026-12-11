import React from 'react';
import { Check, CheckCircle2, LayoutTemplate, Palette } from 'lucide-react';
import { AppLanguage, CvAccentColor, CvTemplateStyle } from '../types';
import { CV_ATS_COLOR_PRESETS, resolveCvColorPreset } from '../utils/pdfExport';

interface TemplateSelectionProps {
  selectedTemplate: CvTemplateStyle;
  onSelectTemplate: (template: CvTemplateStyle) => void;
  selectedColor: CvAccentColor;
  onSelectColor: (color: CvAccentColor) => void;
  language: AppLanguage;
  compact?: boolean;
}

export const TemplateSelection: React.FC<TemplateSelectionProps> = ({
  selectedTemplate,
  onSelectTemplate,
  selectedColor,
  onSelectColor,
  language,
  compact = false,
}) => {
  const isEn = language === 'en';
  const activePreset = resolveCvColorPreset(selectedColor);

  const templates: Array<{
    id: CvTemplateStyle;
    name: string;
    subtitle: string;
    badge: string;
    fontClass: string;
  }> = [
    {
      id: 'ats-classic',
      name: isEn ? 'Classic' : 'Classique',
      subtitle: isEn
        ? 'Traditional single-column serif layout for conservative recruiters & banking/legal ATS.'
        : 'Mise en page traditionnelle sobre à empattements, idéale pour finance, droit et grands groupes.',
      badge: 'ATS Strict',
      fontClass: 'font-serif',
    },
    {
      id: 'evolys-modern',
      name: isEn ? 'Modern' : 'Moderne',
      subtitle: isEn
        ? 'Balanced executive hierarchy with crisp accent rules and high 6-second readability.'
        : 'Hiérarchie contemporaine avec filet net personnalisable et lecture rapide en 6 secondes.',
      badge: isEn ? 'Recommended' : 'Recommandé',
      fontClass: 'font-sans',
    },
    {
      id: 'minimalist',
      name: isEn ? 'Minimalist' : 'Minimaliste',
      subtitle: isEn
        ? 'Airy typography, light hairline dividers, and generous whitespace for tech & product roles.'
        : 'Typographie épurée, séparateurs fins et grands espaces blancs pour profils tech et conseil.',
      badge: 'Ultra-Clean',
      fontClass: 'font-sans',
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <LayoutTemplate className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            {isEn
              ? 'Choose Your Resume Layout (Classic · Modern · Minimalist)'
              : 'Choisissez votre mise en page (Classique · Moderne · Minimaliste)'}
          </h2>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {templates.map((tpl) => {
          const isSelected = selectedTemplate === tpl.id;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onSelectTemplate(tpl.id)}
              aria-pressed={isSelected}
              className={`group text-left rounded-[16px] border p-3.5 sm:p-4 transition-all active:scale-[0.985] cursor-pointer flex flex-col justify-between gap-3 ${
                isSelected
                  ? 'border-[var(--accent)] ring-1 ring-[var(--accent)] bg-[var(--accent-soft)]/50'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] hover:border-[var(--border-strong)]'
              }`}
            >
              {!compact && (
                <div className="w-full h-24 bg-white border border-[#D4DBD7] rounded-[12px] p-2.5 flex flex-col justify-between overflow-hidden shadow-2xs">
                  <div>
                    {tpl.id === 'evolys-modern' && (
                      <div
                        className="h-1 w-full rounded-full mb-1.5"
                        style={{ backgroundColor: activePreset.hex }}
                      />
                    )}
                    <div
                      className={`text-[9px] font-bold leading-none ${tpl.fontClass}`}
                      style={{ color: activePreset.hex }}
                    >
                      NOM PRÉNOM
                    </div>
                    <div className="h-1 w-16 bg-[#CBD5E1] rounded-full mt-1" />
                  </div>
                  <div className="space-y-1">
                    <div
                      className="h-[1px] w-full"
                      style={{
                        backgroundColor:
                          tpl.id === 'evolys-modern'
                            ? activePreset.hex
                            : tpl.id === 'ats-classic'
                              ? '#94A3B8'
                              : '#E2E8F0',
                      }}
                    />
                    <div className="h-1 w-11/12 bg-[#E2E8F0] rounded-full" />
                    <div className="h-1 w-9/12 bg-[#E2E8F0] rounded-full" />
                    <div className="h-1 w-10/12 bg-[#E2E8F0] rounded-full" />
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--text-primary)]">{tpl.name}</span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--accent-text)]">
                    {isSelected && <CheckCircle2 className="w-3.5 h-3.5" />}
                    {tpl.badge}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                  {tpl.subtitle}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* ATS Accent Color Selector (Black default, Sky Blue, Navy, Slate, Burgundy) */}
      <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {isEn ? 'ATS Document Color' : 'Couleur du CV (compatible ATS)'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {CV_ATS_COLOR_PRESETS.map((preset) => {
            const active = selectedColor === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectColor(preset.id)}
                aria-pressed={active}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold transition-all active:scale-[0.98] cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] ring-1 ring-[var(--accent)] bg-[var(--accent-soft)]/50 text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/15 flex items-center justify-center"
                  style={{ backgroundColor: preset.hex }}
                >
                  {active && <Check className="w-2.5 h-2.5 text-white stroke-[3]" />}
                </span>
                <span>{isEn ? preset.labelEn : preset.labelFr}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
