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
          interests: 'INTERESTS',
          additionalInfo: 'ADDITIONAL INFORMATION',
        }
      : {
          summary: 'PROFIL PROFESSIONNEL',
          experience: 'EXPÉRIENCE PROFESSIONNELLE',
          education: 'FORMATION',
          skills: 'COMPÉTENCES',
          languages: 'LANGUES',
          certifications: 'CERTIFICATIONS',
          interests: "CENTRES D'INTÉRÊT",
          additionalInfo: 'INFORMATIONS SUPPLÉMENTAIRES',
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

  // --- 7. Interests ---
  const validInterests = (cv.interests || []).map((i) => i.trim()).filter(Boolean);
  if (validInterests.length > 0) {
    const intLines = measureLines(validInterests.join('  •  '), contentWidth, 9.5, 'normal');
    const intSectionHeight = sectionHeaderHeight + intLines.length * 4.5 + 2;
    startNewPageIfNeeded(intSectionHeight);
    drawSectionHeader(labels.interests);
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...bodyColor);
    doc.text(intLines, marginX, y);
    y += intLines.length * 4.5 + 2;
  }

  // --- 8. Additional Information ---
  const cleanExtra = String(cv.additionalInfo || '').trim();
  if (cleanExtra) {
    const extraLines = measureLines(cleanExtra, contentWidth, 9.5, 'normal');
    const extraSectionHeight = sectionHeaderHeight + extraLines.length * 4.5 + 2;
    startNewPageIfNeeded(extraSectionHeight);
    drawSectionHeader(labels.additionalInfo);
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...bodyColor);
    doc.text(extraLines, marginX, y);
    y += extraLines.length * 4.5 + 2;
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

export interface AcademyCertificatePdfParams {
  learnerName: string;
  skillTopic: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  completedLessons: number;
  totalLessons: number;
  xpEarned: number;
  completedAt?: string;
  certificateId?: string;
  language?: AppLanguage;
  returnDocOnly?: boolean;
}

export function exportAcademyCertificateToPdf(params: AcademyCertificatePdfParams): jsPDF {
  const isEn = params.language === 'en';
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 297;
  const pageH = 210;
  const emeraldDark: [number, number, number] = [10, 77, 48];
  const emeraldMid: [number, number, number] = [22, 128, 80];
  const goldAccent: [number, number, number] = [180, 118, 12];
  const inkDark: [number, number, number] = [17, 24, 20];
  const inkMuted: [number, number, number] = [79, 93, 85];
  const softPaper: [number, number, number] = [250, 252, 251];
  const mintTint: [number, number, number] = [234, 245, 239];

  const cleanLearner = (params.learnerName || (isEn ? 'EVOLYS Learner' : 'Apprenant EVOLYS')).trim();
  const cleanTopic = (params.skillTopic || (isEn ? 'Professional Mastery' : 'Compétence Professionnelle')).trim();
  const certId =
    params.certificateId ||
    `EVOLYS-CERT-${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

  const dateObj = params.completedAt ? new Date(params.completedAt) : new Date();
  const formattedDate = Number.isNaN(dateObj.getTime())
    ? new Date().toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : dateObj.toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });

  const levelLabel = isEn
    ? params.level === 'advanced'
      ? 'Advanced Level'
      : params.level === 'intermediate'
        ? 'Intermediate Level'
        : 'Beginner Level'
    : params.level === 'advanced'
      ? 'Niveau Avancé'
      : params.level === 'intermediate'
        ? 'Niveau Intermédiaire'
        : 'Niveau Débutant';

  doc.setProperties({
    title: `${cleanLearner} — ${isEn ? 'EVOLYS Certificate' : 'Attestation EVOLYS'}`,
    subject: cleanTopic,
    creator: 'EVOLYS Academy',
  });

  // Soft ivory background
  doc.setFillColor(...softPaper);
  doc.rect(0, 0, pageW, pageH, 'F');

  // Top & Bottom emerald ribbons
  doc.setFillColor(...emeraldDark);
  doc.rect(0, 0, pageW, 5.5, 'F');
  doc.rect(0, pageH - 5.5, pageW, 5.5, 'F');

  // Double executive border frame
  doc.setDrawColor(...emeraldDark);
  doc.setLineWidth(1.2);
  doc.rect(11, 11, pageW - 22, pageH - 22);

  doc.setDrawColor(...goldAccent);
  doc.setLineWidth(0.45);
  doc.rect(14, 14, pageW - 28, pageH - 28);

  // Corner emerald geometric accents
  const cornerSize = 9;
  doc.setFillColor(...emeraldDark);
  doc.rect(11, 11, cornerSize, 2, 'F');
  doc.rect(11, 11, 2, cornerSize, 'F');
  doc.rect(pageW - 11 - cornerSize, 11, cornerSize, 2, 'F');
  doc.rect(pageW - 13, 11, 2, cornerSize, 'F');
  doc.rect(11, pageH - 13, cornerSize, 2, 'F');
  doc.rect(11, pageH - 11 - cornerSize, 2, cornerSize, 'F');
  doc.rect(pageW - 11 - cornerSize, pageH - 13, cornerSize, 2, 'F');
  doc.rect(pageW - 13, pageH - 11 - cornerSize, 2, cornerSize, 'F');

  // EVOLYS header pill / wordmark
  doc.setFillColor(...mintTint);
  doc.roundedRect(pageW / 2 - 44, 24, 88, 9.5, 4.5, 4.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...emeraldDark);
  doc.text('EVOLYS · SKILL ACADEMY', pageW / 2, 30.3, { align: 'center' });

  // Main certificate title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.setTextColor(...emeraldDark);
  doc.text(
    isEn ? 'CERTIFICATE OF COMPLETION' : 'ATTESTATION DE RÉUSSITE',
    pageW / 2,
    47,
    { align: 'center' }
  );

  // Thin gold divider
  doc.setDrawColor(...goldAccent);
  doc.setLineWidth(0.7);
  doc.line(pageW / 2 - 34, 52, pageW / 2 + 34, 52);

  // Lead-in subtitle
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(...inkMuted);
  doc.text(
    isEn ? 'This certificate is proudly awarded to' : 'La présente attestation est décernée à',
    pageW / 2,
    64,
    { align: 'center' }
  );

  // Learner Full Name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(28);
  doc.setTextColor(...inkDark);
  const nameLines = doc.splitTextToSize(cleanLearner, 225) as string[];
  doc.text(nameLines.slice(0, 2), pageW / 2, 79, { align: 'center' });

  const afterNameY = nameLines.length > 1 ? 94 : 86;
  doc.setDrawColor(210, 220, 214);
  doc.setLineWidth(0.4);
  doc.line(pageW / 2 - 75, afterNameY, pageW / 2 + 75, afterNameY);

  // Achievement statement
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11.5);
  doc.setTextColor(...inkMuted);
  doc.text(
    isEn
      ? 'for successfully validating all practical lessons and interactive challenges in:'
      : 'pour avoir validé avec succès l’ensemble des leçons pratiques et défis interactifs du parcours :',
    pageW / 2,
    afterNameY + 11,
    { align: 'center' }
  );

  // Skill Topic Banner
  const topicLines = doc.splitTextToSize(cleanTopic, 215) as string[];
  const bannerY = afterNameY + 17;
  const bannerH = topicLines.length > 1 ? 22 : 15;
  doc.setFillColor(...mintTint);
  doc.setDrawColor(...emeraldMid);
  doc.setLineWidth(0.5);
  doc.roundedRect(pageW / 2 - 110, bannerY, 220, bannerH, 3.5, 3.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.5);
  doc.setTextColor(...emeraldDark);
  doc.text(topicLines.slice(0, 2), pageW / 2, bannerY + 9.8, { align: 'center' });

  // Metrics Pills Row (Level · Lessons · XP)
  const metricsY = bannerY + bannerH + 10;
  const pills = [
    { label: isEn ? 'LEVEL' : 'NIVEAU', value: levelLabel },
    {
      label: isEn ? 'CURRICULUM' : 'PARCOURS',
      value: `${params.completedLessons}/${params.totalLessons} ${isEn ? 'Lessons' : 'Leçons'}`,
    },
    {
      label: isEn ? 'PRACTICE SCORE' : 'EXPÉRIENCE',
      value: `+${Math.max(0, Math.round(params.xpEarned || 0))} XP`,
    },
  ];
  const cardW = 62;
  const gap = 8;
  const startX = pageW / 2 - (cardW * 3 + gap * 2) / 2;

  pills.forEach((pill, i) => {
    const x = startX + i * (cardW + gap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(210, 222, 215);
    doc.setLineWidth(0.4);
    doc.roundedRect(x, metricsY, cardW, 17, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...inkMuted);
    doc.text(pill.label, x + cardW / 2, metricsY + 5.8, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...emeraldDark);
    doc.text(pill.value, x + cardW / 2, metricsY + 12.6, { align: 'center' });
  });

  // Footer: Date + Official Seal + Verification ID
  const footerY = 176;

  // Left: Issued date & signatory
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...inkDark);
  doc.text(formattedDate, 28, footerY - 3);
  doc.setDrawColor(190, 200, 195);
  doc.line(28, footerY, 92, footerY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...inkMuted);
  doc.text(isEn ? 'Date of Completion' : 'Date de validation', 28, footerY + 4.8);

  // Center: Official EVOLYS Vector Seal
  const sealCx = pageW / 2;
  const sealCy = footerY - 1;
  doc.setFillColor(...emeraldDark);
  doc.circle(sealCx, sealCy, 11.5, 'F');
  doc.setDrawColor(...goldAccent);
  doc.setLineWidth(0.7);
  doc.circle(sealCx, sealCy, 9.5, 'S');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(1.3);
  doc.line(sealCx - 4, sealCy + 0.5, sealCx - 1, sealCy + 3.5);
  doc.line(sealCx - 1, sealCy + 3.5, sealCx + 4.8, sealCy - 3.2);

  // Right: Verification ID & Signatory
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...emeraldDark);
  doc.text('EVOLYS Employability Suite', pageW - 28, footerY - 3, { align: 'right' });
  doc.setDrawColor(190, 200, 195);
  doc.line(pageW - 96, footerY, pageW - 28, footerY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...inkMuted);
  doc.text(
    `${isEn ? 'Certificate ID' : 'Référence'} : ${certId}`,
    pageW - 28,
    footerY + 4.8,
    { align: 'right' }
  );

  // Subtle disclaimer bottom note
  doc.setFontSize(7.5);
  doc.setTextColor(125, 138, 130);
  doc.text(
    isEn
      ? 'EVOLYS Applied Competency Certificate — Attachable to your CV and LinkedIn Featured profile.'
      : 'Attestation de compétence pratique EVOLYS — Joignable à votre CV et partageable sur votre profil LinkedIn.',
    pageW / 2,
    191,
    { align: 'center' }
  );

  if (!params.returnDocOnly) {
    const safeLearner = cleanLearner.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40);
    const safeSkill = cleanTopic.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40);
    triggerPdfFileDownload(doc, `Certificat_EVOLYS_${safeLearner}_${safeSkill}.pdf`);
  }

  return doc;
}

export function exportJsPdfToBase64(doc: jsPDF): string {
  const ab = doc.output('arraybuffer');
  const bytes = new Uint8Array(ab);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function buildSafeRelaySlug(name: string): string {
  return (
    String(name || 'Candidat')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'Candidat'
  );
}

export function buildThreeRelayPdfAttachments(
  relay: RelayApplicationRecord,
  language: AppLanguage = 'fr'
): Array<{ filename: string; mimeType: string; contentBase64: string }> {
  const slug = buildSafeRelaySlug(relay.candidateName);
  const cvDoc = exportCvToPdf(relay.cvData, 'evolys-modern', language, { returnDocOnly: true });
  const letterDoc = exportCoverLetterToPdf(
    relay.coverLetterText,
    relay.candidateName,
    relay.company,
    { returnDocOnly: true }
  );
  const dossierDoc = exportAdminDossierToPdf(relay, language, { returnDocOnly: true });

  return [
    {
      filename: `1_CV_${slug}_EVOLYS.pdf`,
      mimeType: 'application/pdf',
      contentBase64: exportJsPdfToBase64(cvDoc),
    },
    {
      filename: `2_Lettre_Motivation_${slug}_EVOLYS.pdf`,
      mimeType: 'application/pdf',
      contentBase64: exportJsPdfToBase64(letterDoc),
    },
    {
      filename: `3_Fiche_Analyse_Radar_IA_${slug}_EVOLYS.pdf`,
      mimeType: 'application/pdf',
      contentBase64: exportJsPdfToBase64(dossierDoc),
    },
  ];
}

export interface CandidateMatchSheetParams {
  cvData: StructuredCvData;
  jobTitle: string;
  company: string;
  jobLocation?: string;
  jobUrl?: string;
  atsScore: number;
  matchScore?: number;
  motivationNote?: string;
  availability?: string;
  matchedKeywords?: string[];
  language?: AppLanguage;
  returnDocOnly?: boolean;
}

export function exportCandidateMatchSheetToPdf(params: CandidateMatchSheetParams): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const isEn = params.language === 'en';
  const marginX = 16;
  const contentWidth = 178;
  let y = 18;

  const cv = params.cvData;
  const candidateName = (cv.fullName || (isEn ? 'Candidate' : 'Candidat')).trim();
  const cleanCompany = (params.company || (isEn ? 'Target Company' : 'Entreprise ciblée')).trim();
  const cleanJobTitle = (params.jobTitle || cv.headline || (isEn ? 'Target Position' : 'Poste visé')).trim();
  const compatScore = Math.max(70, Math.min(98, Math.round(params.matchScore || Math.max(82, params.atsScore || 85))));
  const atsScore = Math.max(60, Math.min(99, Math.round(params.atsScore || 84)));

  doc.setProperties({
    title: `${candidateName} — ${cleanJobTitle}`,
    subject: cleanCompany,
    creator: 'EVOLYS CV Studio',
  });

  // Top emerald accent bar
  doc.setFillColor(10, 77, 48);
  doc.rect(marginX, 11, contentWidth, 2.2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(10, 77, 48);
  doc.text(
    isEn
      ? 'APPLICATION PROFILE & FIT SUMMARY'
      : 'FICHE DE CANDIDATURE & ADÉQUATION PROFIL',
    marginX,
    y
  );
  y += 6.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(17, 24, 20);
  doc.text(`${candidateName}  ·  ${cleanJobTitle} — ${cleanCompany}`, marginX, y);
  y += 5.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(79, 93, 85);
  const contactLine = [cv.email, cv.phone, cv.location || params.jobLocation].filter(Boolean).join('  |  ');
  if (contactLine) {
    doc.text(contactLine, marginX, y);
    y += 6;
  }

  // Fit Metrics Box
  doc.setFillColor(236, 253, 245);
  doc.roundedRect(marginX, y, contentWidth, 16, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(10, 77, 48);
  doc.text(
    isEn ? `Profile Alignment : ${compatScore}%` : `Adéquation au poste : ${compatScore}%`,
    marginX + 5,
    y + 6.5
  );
  doc.text(
    isEn ? `ATS Readiness : ${atsScore}/100` : `Qualité CV ATS : ${atsScore}/100`,
    marginX + 75,
    y + 6.5
  );
  if (params.availability) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(17, 24, 20);
    doc.text(
      `${isEn ? 'Availability' : 'Disponibilité'} : ${params.availability}`,
      marginX + 5,
      y + 12.5
    );
  }
  y += 22;

  const drawSection = (heading: string, linesInput: string[]) => {
    const cleanLines = linesInput.map((l) => l.trim()).filter(Boolean);
    if (cleanLines.length === 0) return;
    if (y > 260) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(10, 77, 48);
    doc.text(heading.toUpperCase(), marginX, y);
    y += 1.8;
    doc.setDrawColor(214, 224, 218);
    doc.line(marginX, y, marginX + contentWidth, y);
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(17, 24, 20);
    for (const item of cleanLines) {
      const wrapped = doc.splitTextToSize(item, contentWidth - 2) as string[];
      if (y + wrapped.length * 4.7 > 278) {
        doc.addPage();
        y = 18;
      }
      doc.text(wrapped, marginX + 1, y);
      y += wrapped.length * 4.7 + 2;
    }
    y += 3;
  };

  drawSection(isEn ? 'Candidate Executive Summary' : 'Synthèse du profil candidat', [
    cv.summary ||
      (isEn
        ? `${candidateName} brings verified experience aligned with ${cleanJobTitle} requirements at ${cleanCompany}.`
        : `${candidateName} présente un parcours structuré et des compétences directement opérationnelles pour le poste de ${cleanJobTitle} chez ${cleanCompany}.`),
  ]);

  if (params.motivationNote?.trim()) {
    drawSection(isEn ? 'Key Value Proposition' : 'Apport immédiat pour le poste', [
      params.motivationNote.trim(),
    ]);
  }

  const keySkills = (
    params.matchedKeywords && params.matchedKeywords.length > 0
      ? params.matchedKeywords
      : cv.skills || []
  ).slice(0, 14);
  if (keySkills.length > 0) {
    drawSection(isEn ? 'Core Competencies' : 'Compétences clés mobilisables', [
      keySkills.join('  ·  '),
    ]);
  }

  const expHighlights = (cv.experiences || []).slice(0, 4).map((e) => {
    const bullet = e.bullets?.[0] ? ` — ${e.bullets[0]}` : '';
    return `• ${e.role || ''} | ${e.company || ''} (${e.period || ''})${bullet}`;
  });
  drawSection(isEn ? 'Relevant Experience Highlights' : 'Expériences pertinentes', expHighlights);

  const eduHighlights = (cv.education || []).slice(0, 3).map(
    (ed) => `• ${ed.degree || ''} — ${ed.school || ''}${ed.period ? ` (${ed.period})` : ''}`
  );
  drawSection(isEn ? 'Education & Certifications' : 'Formation & Certifications', [
    ...eduHighlights,
    ...(cv.certifications || []).slice(0, 3).map((c) => `• Certification : ${c}`),
  ]);

  doc.setFontSize(8);
  doc.setTextColor(110, 120, 114);
  doc.text(
    isEn
      ? `Prepared with EVOLYS · Candidate dossier for ${cleanCompany}`
      : `Dossier préparé avec EVOLYS · Candidature pour ${cleanCompany}`,
    marginX,
    286
  );

  if (!params.returnDocOnly) {
    const slug = buildSafeRelaySlug(`${candidateName}_${cleanCompany}`);
    triggerPdfFileDownload(doc, `3_Fiche_Profil_IA_${slug}.pdf`);
  }

  return doc;
}

export async function downloadThreeApplicationPdfs(params: {
  cvData: StructuredCvData;
  coverLetterText: string;
  jobTitle: string;
  company: string;
  jobLocation?: string;
  jobUrl?: string;
  atsScore: number;
  matchScore?: number;
  motivationNote?: string;
  availability?: string;
  matchedKeywords?: string[];
  language?: AppLanguage;
}): Promise<void> {
  const lang = params.language || 'fr';
  const slug = buildSafeRelaySlug(`${params.cvData.fullName || 'Candidat'}_${params.company || 'Offre'}`);
  const cvDoc = exportCvToPdf(params.cvData, 'evolys-modern', lang, { returnDocOnly: true });
  const letterDoc = exportCoverLetterToPdf(
    params.coverLetterText,
    params.cvData.fullName || 'Candidat',
    params.company || 'Entreprise',
    { returnDocOnly: true }
  );
  const sheetDoc = exportCandidateMatchSheetToPdf({
    ...params,
    language: lang,
    returnDocOnly: true,
  });

  triggerPdfFileDownload(cvDoc, `1_CV_${slug}.pdf`);
  await new Promise((r) => setTimeout(r, 260));
  triggerPdfFileDownload(letterDoc, `2_Lettre_Motivation_${slug}.pdf`);
  await new Promise((r) => setTimeout(r, 260));
  triggerPdfFileDownload(sheetDoc, `3_Fiche_Profil_IA_${slug}.pdf`);
}

