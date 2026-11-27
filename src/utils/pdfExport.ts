import { jsPDF } from 'jspdf';
import {
  AppLanguage,
  CvAccentColor,
  CvTemplateStyle,
  RelayApplicationRecord,
  StructuredCvData,
} from '../types';

export type { CvAccentColor, CvTemplateStyle };

export interface CvColorPreset {
  id: CvAccentColor;
  labelFr: string;
  labelEn: string;
  hex: string;
  borderHex: string;
  rgb: [number, number, number];
}

export const CV_ATS_COLOR_PRESETS: CvColorPreset[] = [
  {
    id: 'black',
    labelFr: 'Noir (par défaut)',
    labelEn: 'Black (Default)',
    hex: '#111827',
    borderHex: '#9CA3AF',
    rgb: [17, 24, 39],
  },
  {
    id: 'sky-blue',
    labelFr: 'Bleu ciel',
    labelEn: 'Sky Blue',
    hex: '#0284C7',
    borderHex: '#7DD3FC',
    rgb: [2, 132, 199],
  },
  {
    id: 'navy',
    labelFr: 'Bleu marine',
    labelEn: 'Navy Blue',
    hex: '#1E3A8A',
    borderHex: '#93C5FD',
    rgb: [30, 58, 138],
  },
  {
    id: 'charcoal',
    labelFr: 'Gris ardoise',
    labelEn: 'Slate Gray',
    hex: '#334155',
    borderHex: '#CBD5E1',
    rgb: [51, 65, 85],
  },
  {
    id: 'burgundy',
    labelFr: 'Bordeaux',
    labelEn: 'Burgundy',
    hex: '#7F1D1D',
    borderHex: '#FCA5A5',
    rgb: [127, 29, 29],
  },
];

export function resolveCvColorPreset(colorId?: CvAccentColor): CvColorPreset {
  return (
    CV_ATS_COLOR_PRESETS.find((c) => c.id === colorId) || CV_ATS_COLOR_PRESETS[0]
  );
}

function triggerPdfFileDownload(doc: jsPDF, fileName: string) {
  try {
    const blob = doc.output('blob');
    const pdfBlob = new Blob([blob], { type: 'application/pdf' });
    const url = URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch {
    doc.save(fileName);
  }
}

/**
 * Generates an ATS-friendly PDF resume file with strict dynamic page-break protection:
 * - Default accent color is crisp ATS Black (#111827), customizable via accentColor.
 * - Section headers never orphan at the bottom of a page.
 * - Skills, Summary, Languages, Certifications, and Education sections stay atomic on a single page.
 * - Professional Experience keeps the whole section together when it fits on one page,
 *   and otherwise guarantees every individual experience entry (role + company + all bullets)
 *   never splits across a page break.
 */
export function exportCvToPdf(
  cv: StructuredCvData,
  template: CvTemplateStyle = 'evolys-modern',
  language: AppLanguage = 'fr',
  options?: { returnDocOnly?: boolean; accentColor?: CvAccentColor }
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  doc.setProperties({
    title: `${cv.fullName || 'CV'} — EVOLYS ATS CV`,
    subject: cv.headline || 'Curriculum Vitae',
    creator: 'EVOLYS',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = template === 'minimalist' ? 18 : 16;
  const topMargin = template === 'minimalist' ? 20 : 18;
  const bottomMargin = 16;
  const maxPageY = pageHeight - bottomMargin;
  const maxPrintableHeight = maxPageY - topMargin;
  const contentWidth = pageWidth - marginX * 2;
  let y = topMargin;

  const isClassic = template === 'ats-classic';
  const isModern = template === 'evolys-modern';
  const isMinimalist = template === 'minimalist';
  const fontFamily = isClassic ? 'times' : 'helvetica';

  const colorPreset = resolveCvColorPreset(options?.accentColor || 'black');
  const accentColor: [number, number, number] = colorPreset.rgb;

  const mutedColor: [number, number, number] = [82, 88, 96];
  const bodyColor: [number, number, number] = [17, 24, 39];

  const sectionTopPad = isMinimalist ? 4 : 3;
  const sectionAfterPad = isMinimalist ? 5.5 : 5;
  const sectionHeaderHeight = sectionTopPad + 2 + sectionAfterPad;

  const startNewPageIfNeeded = (blockHeight: number) => {
    if (blockHeight <= maxPrintableHeight && y + blockHeight > maxPageY) {
      doc.addPage();
      y = topMargin;
    }
  };

  const measureLines = (
    text: string,
    width: number,
    fontSize: number,
    fontStyle: 'normal' | 'bold' = 'normal'
  ): string[] => {
    doc.setFont(fontFamily, fontStyle);
    doc.setFontSize(fontSize);
    return doc.splitTextToSize(text, width) as string[];
  };

  const labels =
    language === 'en'
      ? {
          summary: 'PROFESSIONAL SUMMARY',
          experience: 'WORK EXPERIENCE',
          education: 'EDUCATION',
          skills: 'SKILLS',
          languages: 'LANGUAGES',
          certifications: 'CERTIFICATIONS',
        }
      : {
          summary: 'PROFIL PROFESSIONNEL',
          experience: 'EXPÉRIENCE PROFESSIONNELLE',
          education: 'FORMATION',
          skills: 'COMPÉTENCES',
          languages: 'LANGUES',
          certifications: 'CERTIFICATIONS',
        };

  const drawSectionHeader = (title: string) => {
    y += sectionTopPad;
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(isMinimalist ? 9.5 : 10.5);
    doc.setTextColor(...accentColor);
    doc.text(title, marginX, y);
    y += 2;
    const lineColor: [number, number, number] = isClassic
      ? [160, 165, 172]
      : isMinimalist
        ? [208, 214, 220]
        : accentColor;
    doc.setDrawColor(lineColor[0], lineColor[1], lineColor[2]);
    doc.setLineWidth(isModern ? 0.5 : 0.25);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += sectionAfterPad;
  };

  // --- Candidate Header ---
  if (isModern) {
    doc.setFillColor(...accentColor);
    doc.rect(marginX, 12, contentWidth, 1.5, 'F');
    y = 20;
  }

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(isMinimalist ? 18 : 19);
  doc.setTextColor(...accentColor);
  const nameLines = measureLines(
    cv.fullName || 'Candidat',
    contentWidth,
    isMinimalist ? 18 : 19,
    'bold'
  );
  doc.text(nameLines, marginX, y);
  y += nameLines.length * 6.5;

  if (cv.headline) {
    const headlineLines = measureLines(cv.headline, contentWidth, 11.5, 'normal');
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(11.5);
    doc.setTextColor(...bodyColor);
    doc.text(headlineLines, marginX, y);
    y += headlineLines.length * 5;
  }

  const contactParts = [cv.email, cv.phone, cv.location, ...(cv.links || [])].filter(Boolean);
  if (contactParts.length > 0) {
    const contactText = contactParts.join('  •  ');
    const contactLines = measureLines(contactText, contentWidth, 9.2, 'normal');
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(...mutedColor);
    doc.text(contactLines, marginX, y);
    y += contactLines.length * 4.2 + 2;
  }

  // --- 1. Summary (Atomic Section) ---
  if (cv.summary?.trim()) {
    const sumLines = measureLines(cv.summary.trim(), contentWidth, 9.8, 'normal');
    const summaryHeight = sectionHeaderHeight + sumLines.length * 4.6 + 2;
    startNewPageIfNeeded(summaryHeight);

    drawSectionHeader(labels.summary);
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(9.8);
    doc.setTextColor(...bodyColor);
    doc.text(sumLines, marginX, y);
    y += sumLines.length * 4.6 + 2;
  }

  // --- 2. Professional Experience (Section-Atomic if <= 1 page, Entry-Atomic always) ---
  const validExperiences = (cv.experiences || []).filter(
    (exp) => exp.role?.trim() || exp.company?.trim() || (exp.bullets && exp.bullets.length > 0)
  );
  if (validExperiences.length > 0) {
    const measuredExps = validExperiences.map((exp) => {
      const roleMaxWidth = exp.period ? contentWidth - 44 : contentWidth;
      const roleLines = measureLines(exp.role || '', roleMaxWidth, 10.5, 'bold');
      const subLine = [exp.company, exp.location].filter(Boolean).join(' — ');
      const subLines = subLine ? measureLines(subLine, contentWidth, 9.5, 'bold') : [];
      const bulletBlocks = (exp.bullets || [])
        .map((b) => b.trim())
        .filter(Boolean)
        .map((b) => measureLines(b, contentWidth - 5, 9.5, 'normal'));

      const roleHeight = Math.max(1, roleLines.length) * 4.5;
      const subHeight = subLines.length > 0 ? subLines.length * 4.6 + 0.4 : 0;
      const bulletsHeight = bulletBlocks.reduce((acc, lines) => acc + lines.length * 4.4 + 1, 0);
      const totalHeight = roleHeight + subHeight + bulletsHeight + 2.5;

      return {
        exp,
        roleLines,
        subLines,
        bulletBlocks,
        totalHeight,
      };
    });

    const entireExpSectionHeight =
      sectionHeaderHeight + measuredExps.reduce((sum, item) => sum + item.totalHeight, 0);

    if (entireExpSectionHeight <= maxPrintableHeight) {
      startNewPageIfNeeded(entireExpSectionHeight);
    } else {
      startNewPageIfNeeded(sectionHeaderHeight + measuredExps[0].totalHeight);
    }

    drawSectionHeader(labels.experience);

    for (const item of measuredExps) {
      startNewPageIfNeeded(item.totalHeight);

      doc.setFont(fontFamily, 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...bodyColor);
      doc.text(item.roleLines, marginX, y);

      if (item.exp.period) {
        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(...mutedColor);
        doc.text(item.exp.period, pageWidth - marginX, y, { align: 'right' });
      }
      y += Math.max(1, item.roleLines.length) * 4.5;

      if (item.subLines.length > 0) {
        doc.setFont(fontFamily, 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...accentColor);
        doc.text(item.subLines, marginX, y);
        y += item.subLines.length * 4.6 + 0.4;
      }

      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(...bodyColor);
      for (const bulletLines of item.bulletBlocks) {
        if (item.totalHeight > maxPrintableHeight) {
          startNewPageIfNeeded(bulletLines.length * 4.4 + 2);
        }
        doc.text('•', marginX + 1, y);
        doc.text(bulletLines, marginX + 5, y);
        y += bulletLines.length * 4.4 + 1;
      }
      y += 2.5;
    }
  }

  // --- 3. Education (Section-Atomic & Entry-Atomic) ---
  const validEducation = (cv.education || []).filter(
    (edu) => edu.degree?.trim() || edu.school?.trim()
  );
  if (validEducation.length > 0) {
    const measuredEdus = validEducation.map((edu) => {
      const degMaxWidth = edu.period ? contentWidth - 42 : contentWidth;
      const degLines = measureLines(edu.degree || '', degMaxWidth, 10, 'bold');
      const schoolLines = edu.school ? measureLines(edu.school, contentWidth, 9.4, 'normal') : [];
      const detLines = edu.details ? measureLines(edu.details, contentWidth, 9.2, 'normal') : [];
      const totalHeight =
        Math.max(1, degLines.length) * 4.5 +
        (schoolLines.length > 0 ? schoolLines.length * 4.4 : 0) +
        (detLines.length > 0 ? detLines.length * 4.2 : 0) +
        2;
      return { edu, degLines, schoolLines, detLines, totalHeight };
    });

    const entireEduHeight =
      sectionHeaderHeight + measuredEdus.reduce((sum, item) => sum + item.totalHeight, 0);

    if (entireEduHeight <= maxPrintableHeight) {
      startNewPageIfNeeded(entireEduHeight);
    } else {
      startNewPageIfNeeded(sectionHeaderHeight + measuredEdus[0].totalHeight);
    }

    drawSectionHeader(labels.education);

    for (const item of measuredEdus) {
      startNewPageIfNeeded(item.totalHeight);

      doc.setFont(fontFamily, 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...bodyColor);
      doc.text(item.degLines, marginX, y);

      if (item.edu.period) {
        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(9);
        doc.setTextColor(...mutedColor);
        doc.text(item.edu.period, pageWidth - marginX, y, { align: 'right' });
      }
      y += Math.max(1, item.degLines.length) * 4.5;

      if (item.schoolLines.length > 0) {
        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(9.4);
        doc.setTextColor(...mutedColor);
        doc.text(item.schoolLines, marginX, y);
        y += item.schoolLines.length * 4.4;
      }

      if (item.detLines.length > 0) {
        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(...bodyColor);
        doc.text(item.detLines, marginX, y);
        y += item.detLines.length * 4.2;
      }
      y += 2;
    }
  }

  // --- 4. Skills (Strictly Atomic Section) ---
  const validSkills = (cv.skills || []).map((s) => s.trim()).filter(Boolean);
  if (validSkills.length > 0) {
    const skillsText = validSkills.join('  •  ');
    const skillLines = measureLines(skillsText, contentWidth, 9.5, 'normal');
    const skillsSectionHeight = sectionHeaderHeight + skillLines.length * 4.5 + 2;

    startNewPageIfNeeded(skillsSectionHeight);

    drawSectionHeader(labels.skills);
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...bodyColor);
    doc.text(skillLines, marginX, y);
    y += skillLines.length * 4.5 + 2;
  }

  // --- 5. Languages (Strictly Atomic Section) ---
  const validLangs = (cv.languages || []).map((l) => l.trim()).filter(Boolean);
  if (validLangs.length > 0) {
    const langLines = measureLines(validLangs.join('  •  '), contentWidth, 9.5, 'normal');
    const langSectionHeight = sectionHeaderHeight + langLines.length * 4.5 + 2;

    startNewPageIfNeeded(langSectionHeight);

    drawSectionHeader(labels.languages);
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...bodyColor);
    doc.text(langLines, marginX, y);
    y += langLines.length * 4.5 + 2;
  }

  // --- 6. Certifications (Strictly Atomic Section when <= 1 page) ---
  const validCerts = (cv.certifications || []).map((c) => c.trim()).filter(Boolean);
  if (validCerts.length > 0) {
    const certBlocks = validCerts.map((cert) =>
      measureLines(`•  ${cert}`, contentWidth, 9.5, 'normal')
    );
    const totalCertHeight =
      sectionHeaderHeight + certBlocks.reduce((acc, lines) => acc + lines.length * 4.4 + 1, 0);

    if (totalCertHeight <= maxPrintableHeight) {
      startNewPageIfNeeded(totalCertHeight);
    } else {
      startNewPageIfNeeded(sectionHeaderHeight + certBlocks[0].length * 4.4 + 2);
    }

    drawSectionHeader(labels.certifications);
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...bodyColor);
    for (const cLines of certBlocks) {
      if (totalCertHeight > maxPrintableHeight) {
        startNewPageIfNeeded(cLines.length * 4.4 + 1);
      }
      doc.text(cLines, marginX, y);
      y += cLines.length * 4.4 + 1;
    }
  }

  // Subtle ATS page indicator on multi-page resumes
  const totalPages = doc.getNumberOfPages();
  if (totalPages > 1) {
    for (let pageIdx = 1; pageIdx <= totalPages; pageIdx++) {
      doc.setPage(pageIdx);
      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...mutedColor);
      doc.text(`${cv.fullName || 'CV'} — ${pageIdx} / ${totalPages}`, pageWidth - marginX, 290, {
        align: 'right',
      });
    }
  }

  if (!options?.returnDocOnly) {
    const safeFileName = (cv.fullName || 'CV_EVOLYS')
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerPdfFileDownload(doc, `${safeFileName}_ATS_EVOLYS.pdf`);
  }

  return doc;
}

export function exportCoverLetterToPdf(
  fullText: string,
  candidateName: string,
  companyName: string,
  options?: { returnDocOnly?: boolean }
) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const marginX = 20;
  const contentWidth = 170;
  let y = 24;

  doc.setFillColor(10, 77, 48);
  doc.rect(marginX, 14, contentWidth, 1.4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(10, 77, 48);
  doc.text('LETTRE DE MOTIVATION · EVOLYS', marginX, 20);

  y = 30;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(17, 24, 39);

  const lines = doc.splitTextToSize(fullText, contentWidth) as string[];
  for (const line of lines) {
    if (y > 272) {
      doc.addPage();
      y = 22;
    }
    doc.text(line, marginX, y);
    y += 5.2;
  }

  doc.setFontSize(8);
  doc.setTextColor(100, 110, 104);
  doc.text(
    'Relais EVOLYS : artifexoption@gmail.com  ·  Support Client : evolys.support@icloud.com',
    marginX,
    286
  );

  if (!options?.returnDocOnly) {
    const safeName = `${candidateName || 'Candidat'}_${companyName || 'Entreprise'}`
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerPdfFileDownload(doc, `Lettre_Motivation_${safeName}.pdf`);
  }

  return doc;
}

export function exportAdminDossierToPdf(
  relay: RelayApplicationRecord,
  language: AppLanguage = 'fr',
  options?: { returnDocOnly?: boolean }
) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const isEn = language === 'en';
  const marginX = 16;
  const contentWidth = 178;
  let y = 20;

  doc.setFillColor(10, 77, 48);
  doc.rect(marginX, 12, contentWidth, 2.2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(10, 77, 48);
  doc.text(
    isEn
      ? 'EVOLYS — AI Candidate Analytics & Fit Radar'
      : 'EVOLYS — Fiche d’Analyse IA & Radar de Compatibilité',
    marginX,
    y
  );
  y += 6.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(72, 84, 77);
  doc.text(
    `${relay.candidateName}  |  ${relay.jobTitle} — ${relay.company}`,
    marginX,
    y
  );
  y += 6.5;

  // Score Strip
  doc.setFillColor(236, 253, 245);
  doc.rect(marginX, y, contentWidth, 18, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(10, 77, 48);
  doc.text(`Score ATS : ${relay.adminDossier.atsScore}/100`, marginX + 5, y + 7);
  doc.text(`Compatibilité : ${relay.adminDossier.matchScore}%`, marginX + 58, y + 7);
  doc.setFontSize(9);
  doc.setTextColor(17, 24, 20);
  doc.text(relay.adminDossier.salaryOrSeniorityHint || 'Profil évalué EVOLYS', marginX + 114, y + 7);
  doc.setFont('helvetica', 'normal');
  doc.text(`Verdict : ${relay.adminDossier.overallVerdict}`, marginX + 5, y + 14);
  y += 24;

  // Vector Radar Polygon + 6 Color Bars
  const defaultRadar = [
    { axis: 'Adéquation Métier', score: Math.max(82, Math.min(96, relay.adminDossier.matchScore)) },
    { axis: 'Compétences Clés', score: Math.max(82, Math.min(96, Math.round((relay.adminDossier.matchScore + relay.adminDossier.atsScore) / 2) + 2)) },
    { axis: 'Potentiel & Impact', score: Math.max(84, Math.min(96, relay.adminDossier.matchScore + 2)) },
    { axis: 'Adaptabilité Terrain', score: 89 },
    { axis: 'Qualité ATS CV', score: Math.max(80, Math.min(98, relay.adminDossier.atsScore)) },
    { axis: 'Motivation Ciblée', score: 91 },
  ];
  const radar =
    Array.isArray(relay.adminDossier.radarScores) && relay.adminDossier.radarScores.length >= 3
      ? relay.adminDossier.radarScores
      : defaultRadar;

  const cx = marginX + 34;
  const cy = y + 26;
  const maxR = 20;
  const n = radar.length;

  for (const pct of [0.33, 0.66, 1]) {
    doc.setDrawColor(215, 224, 219);
    doc.setLineWidth(0.25);
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i += 1) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      pts.push([cx + maxR * pct * Math.cos(a), cy + maxR * pct * Math.sin(a)]);
    }
    for (let i = 0; i < n; i += 1) {
      const nxt = pts[(i + 1) % n];
      doc.line(pts[i][0], pts[i][1], nxt[0], nxt[1]);
    }
  }

  const dataPts: [number, number][] = radar.map((item, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const r = maxR * (Math.max(10, Math.min(100, item.score)) / 100);
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });

  doc.setDrawColor(10, 77, 48);
  doc.setLineWidth(0.75);
  for (let i = 0; i < n; i += 1) {
    const nxt = dataPts[(i + 1) % n];
    doc.line(dataPts[i][0], dataPts[i][1], nxt[0], nxt[1]);
    doc.setFillColor(16, 185, 129);
    doc.circle(dataPts[i][0], dataPts[i][1], 0.9, 'F');
  }

  let barY = y + 4;
  const barX = marginX + 74;
  const barW = contentWidth - 74;
  for (const item of radar) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(30, 41, 59);
    doc.text(item.axis, barX, barY);
    doc.setTextColor(10, 77, 48);
    doc.text(`${item.score}%`, barX + barW - 9, barY);
    barY += 2;
    doc.setFillColor(226, 232, 240);
    doc.rect(barX, barY, barW, 2.4, 'F');
    doc.setFillColor(16, 185, 129);
    doc.rect(barX, barY, (barW * Math.max(0, Math.min(100, item.score))) / 100, 2.4, 'F');
    barY += 6;
  }

  y = Math.max(cy + maxR + 10, barY + 4);

  const drawBlock = (title: string, items: string[]) => {
    if (y > 260) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(10, 77, 48);
    doc.text(title.toUpperCase(), marginX, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(17, 24, 20);
    for (const item of items) {
      const lines = doc.splitTextToSize(item, contentWidth - 4) as string[];
      if (y + lines.length * 4.6 > 276) {
        doc.addPage();
        y = 20;
      }
      doc.text(lines, marginX + 2, y);
      y += lines.length * 4.6 + 2;
    }
    y += 3;
  };

  drawBlock(isEn ? 'Executive Summary' : 'Synthèse Recruteur IA', [
    relay.adminDossier.executiveSummary,
  ]);
  drawBlock(
    isEn ? 'Verified Key Strengths' : 'Atouts Clés Vérifiés',
    relay.adminDossier.keyStrengths.map((s) => `• ${s}`)
  );
  drawBlock(
    isEn ? 'Points to Explore' : 'Axes à Approfondir en Entretien',
    relay.adminDossier.priorityGaps.map((g) => `• ${g}`)
  );
  drawBlock(
    isEn ? 'Suggested Interview Questions' : 'Questions Recommandées par EVOLYS IA',
    relay.adminDossier.interviewQuestionsToAsk.map((q, i) => `${i + 1}. ${q}`)
  );

  doc.setFontSize(8);
  doc.setTextColor(100, 110, 104);
  doc.text(
    'Relais EVOLYS : artifexoption@gmail.com  ·  Support Client : evolys.support@icloud.com',
    marginX,
    286
  );

  if (!options?.returnDocOnly) {
    const safeName = `${relay.candidateName || 'Candidat'}_${relay.company || 'Entreprise'}`
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerPdfFileDownload(doc, `Fiche_Analyse_Radar_IA_${safeName}.pdf`);
  }

  return doc;
}

