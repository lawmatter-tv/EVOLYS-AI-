import { jsPDF } from 'jspdf';
import type { StructuredCvData } from './aiEngine.js';

export const APPLICATION_SENDER_EMAIL = 'artifexoption@gmail.com';
export const CLIENT_SUPPORT_EMAIL = 'evolys.support@icloud.com';

export interface DossierRadarAxis {
  axis: string;
  score: number;
}

export interface DossierPrintableInput {
  candidateName: string;
  candidateEmail: string;
  candidatePhone: string;
  company: string;
  jobTitle: string;
  jobLocation?: string;
  atsScore: number;
  matchScore: number;
  cvData: StructuredCvData;
  coverLetterText: string;
  adminDossier: {
    atsScore: number;
    matchScore: number;
    overallVerdict: string;
    executiveSummary: string;
    keyStrengths: string[];
    priorityGaps: string[];
    interviewQuestionsToAsk: string[];
    salaryOrSeniorityHint: string;
    radarScores?: DossierRadarAxis[];
    generatedAt: string;
  };
  recruiterToken: string;
}

function escapeHtmlSafe(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function computeOptimisticRadarScores(
  atsScore: number,
  matchScore: number
): DossierRadarAxis[] {
  const base = Math.max(82, Math.min(96, Math.round((matchScore + atsScore) / 2)));
  return [
    { axis: 'Adéquation Métier', score: Math.max(82, Math.min(96, matchScore)) },
    { axis: 'Compétences Clés', score: Math.max(80, Math.min(95, base + 2)) },
    { axis: 'Potentiel & Impact', score: Math.max(83, Math.min(96, base + 4)) },
    { axis: 'Adaptabilité Terrain', score: Math.max(84, Math.min(97, base + 5)) },
    { axis: 'Qualité ATS CV', score: Math.max(80, Math.min(98, atsScore)) },
    { axis: 'Motivation Ciblée', score: Math.max(85, Math.min(96, base + 3)) },
  ];
}

export function buildCvPdfBuffer(cv: StructuredCvData, lang: 'fr' | 'en' = 'fr'): Buffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  let y = 15;

  const ensureSpace = (needed: number) => {
    if (y + needed > 280) {
      doc.addPage();
      y = 15;
    }
  };

  // Top accent strip
  doc.setFillColor(10, 77, 48);
  doc.rect(marginX, 10, contentWidth, 1.4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17.5);
  doc.setTextColor(17, 24, 39);
  const nameLines = doc.splitTextToSize(cv.fullName || 'Candidat EVOLYS', contentWidth) as string[];
  doc.text(nameLines, marginX, y);
  y += nameLines.length * 6.0;

  if (cv.headline) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.8);
    doc.setTextColor(10, 77, 48);
    const hlLines = doc.splitTextToSize(cv.headline, contentWidth) as string[];
    doc.text(hlLines, marginX, y);
    y += hlLines.length * 4.6;
  }

  const contact = [cv.email, cv.phone, cv.location, ...(cv.links || [])].filter(Boolean).join('  •  ');
  if (contact) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(82, 88, 96);
    const cLines = doc.splitTextToSize(contact, contentWidth) as string[];
    doc.text(cLines, marginX, y);
    y += cLines.length * 4.0 + 2;
  }

  const drawHeader = (label: string) => {
    ensureSpace(16);
    y += 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(10, 77, 48);
    doc.text(label, marginX, y);
    y += 2;
    doc.setDrawColor(10, 77, 48);
    doc.setLineWidth(0.4);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 4.5;
  };

  if (cv.summary?.trim()) {
    drawHeader(lang === 'en' ? 'PROFESSIONAL SUMMARY' : 'PROFIL PROFESSIONNEL');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(17, 24, 39);
    const lines = doc.splitTextToSize(cv.summary.trim(), contentWidth) as string[];
    for (const line of lines) {
      ensureSpace(4.6);
      doc.text(line, marginX, y);
      y += 4.3;
    }
    y += 1.5;
  }

  if (cv.experiences?.length > 0) {
    drawHeader(lang === 'en' ? 'WORK EXPERIENCE' : 'EXPÉRIENCE PROFESSIONNELLE');
    for (const exp of cv.experiences) {
      ensureSpace(15);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(17, 24, 39);
      doc.text(exp.role || 'Poste', marginX, y);
      if (exp.period) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.8);
        doc.setTextColor(82, 88, 96);
        doc.text(exp.period, pageWidth - marginX, y, { align: 'right' });
      }
      y += 4.4;
      const org = [exp.company, exp.location].filter(Boolean).join(' — ');
      if (org) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.2);
        doc.setTextColor(10, 77, 48);
        doc.text(org, marginX, y);
        y += 4.2;
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.2);
      doc.setTextColor(17, 24, 39);
      for (const b of exp.bullets || []) {
        const bLines = doc.splitTextToSize(String(b || '').trim(), contentWidth - 5) as string[];
        if (bLines.length === 0) continue;
        ensureSpace(bLines.length * 4.2 + 1.5);
        doc.text('•', marginX + 1, y);
        doc.text(bLines, marginX + 5, y);
        y += bLines.length * 4.2 + 0.8;
      }
      y += 2;
    }
  }

  if (cv.education?.length > 0) {
    drawHeader(lang === 'en' ? 'EDUCATION' : 'FORMATION');
    for (const edu of cv.education) {
      ensureSpace(11);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.8);
      doc.setTextColor(17, 24, 39);
      doc.text(edu.degree || 'Formation', marginX, y);
      if (edu.period) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.8);
        doc.setTextColor(82, 88, 96);
        doc.text(edu.period, pageWidth - marginX, y, { align: 'right' });
      }
      y += 4.2;
      if (edu.school) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.1);
        doc.setTextColor(82, 88, 96);
        doc.text(edu.school, marginX, y);
        y += 4.2;
      }
      y += 1.5;
    }
  }

  if (cv.skills?.length > 0) {
    drawHeader(lang === 'en' ? 'SKILLS' : 'COMPÉTENCES');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(17, 24, 39);
    const lines = doc.splitTextToSize(cv.skills.join('  •  '), contentWidth) as string[];
    for (const line of lines) {
      ensureSpace(4.6);
      doc.text(line, marginX, y);
      y += 4.2;
    }
    y += 1.2;
  }

  if (cv.languages?.length > 0) {
    drawHeader(lang === 'en' ? 'LANGUAGES' : 'LANGUES');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(17, 24, 39);
    const lLines = doc.splitTextToSize(cv.languages.join('  •  '), contentWidth) as string[];
    for (const line of lLines) {
      ensureSpace(4.6);
      doc.text(line, marginX, y);
      y += 4.2;
    }
    y += 1.2;
  }

  // Footer attribution
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(110, 120, 115);
    doc.text(
      `Dossier certifié EVOLYS · Support client : ${CLIENT_SUPPORT_EMAIL} · Relais candidatures : ${APPLICATION_SENDER_EMAIL}`,
      marginX,
      289
    );
  }

  const ab = doc.output('arraybuffer');
  return Buffer.from(ab);
}

export function buildCoverLetterPdfBuffer(
  coverLetterText: string,
  candidateName: string,
  companyName: string,
  jobTitle: string
): Buffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const marginX = 20;
  const contentWidth = 170;
  let y = 20;

  doc.setFillColor(10, 77, 48);
  doc.rect(marginX, 12, contentWidth, 1.8, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(10, 77, 48);
  doc.text(`LETTRE DE MOTIVATION — ${candidateName}`, marginX, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(82, 88, 96);
  doc.text(`Objet : Candidature au poste de ${jobTitle} chez ${companyName}`, marginX, y);
  y += 9;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(17, 24, 39);

  const lines = doc.splitTextToSize(coverLetterText.trim(), contentWidth) as string[];
  for (const line of lines) {
    if (y > 274) {
      doc.addPage();
      y = 20;
    }
    doc.text(line, marginX, y);
    y += 5.2;
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(110, 120, 115);
    doc.text(
      `Transmis via EVOLYS (${APPLICATION_SENDER_EMAIL}) · Support client : ${CLIENT_SUPPORT_EMAIL}`,
      marginX,
      288
    );
  }

  return Buffer.from(doc.output('arraybuffer'));
}

export function buildDossierPdfBuffer(
  relay: DossierPrintableInput,
  lang: 'fr' | 'en' = 'fr'
): Buffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const marginX = 16;
  const contentWidth = 178;
  let y = 18;
  const d = relay.adminDossier;
  const radar =
    d.radarScores && d.radarScores.length >= 5
      ? d.radarScores
      : computeOptimisticRadarScores(d.atsScore, d.matchScore);

  // Header banner
  doc.setFillColor(10, 77, 48);
  doc.rect(marginX, 11, contentWidth, 2.2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(10, 77, 48);
  doc.text(
    lang === 'en'
      ? 'EVOLYS — Candidate Radar & Compatibility Analytics'
      : 'EVOLYS — Fiche d’Analyse Radar & Compatibilité Candidat',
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
  y += 7;

  // Score hero strip
  doc.setFillColor(236, 253, 245);
  doc.rect(marginX, y, contentWidth, 20, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(10, 77, 48);
  doc.text(`Score ATS : ${d.atsScore}/100`, marginX + 5, y + 7.5);
  doc.text(`Compatibilité Offre : ${d.matchScore}%`, marginX + 62, y + 7.5);
  doc.setFontSize(9.5);
  doc.setTextColor(17, 24, 39);
  doc.text(d.salaryOrSeniorityHint || 'Candidat Haut Potentiel', marginX + 124, y + 7.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`Recommandation EVOLYS : ${d.overallVerdict}`, marginX + 5, y + 15);
  y += 26;

  // Draw crisp Vector Radar Chart directly inside PDF!
  const cx = marginX + 46;
  const cy = y + 36;
  const maxR = 28;
  const n = radar.length;

  // Grid polygons
  for (const ratio of [0.25, 0.5, 0.75, 1.0]) {
    const r = maxR * ratio;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < n; i++) {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      pts.push([cx + r * Math.cos(ang), cy + r * Math.sin(ang)]);
    }
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    for (let i = 0; i < n; i++) {
      const next = pts[(i + 1) % n];
      doc.line(pts[i][0], pts[i][1], next[0], next[1]);
    }
  }

  // Axis spokes & labels
  const dataPts: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const ox = cx + maxR * Math.cos(ang);
    const oy = cy + maxR * Math.sin(ang);
    doc.setDrawColor(203, 213, 225);
    doc.line(cx, cy, ox, oy);

    const valR = maxR * (Math.max(10, Math.min(100, radar[i].score)) / 100);
    dataPts.push([cx + valR * Math.cos(ang), cy + valR * Math.sin(ang)]);

    const lx = cx + (maxR + 7) * Math.cos(ang);
    const ly = cy + (maxR + 6) * Math.sin(ang);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(30, 41, 59);
    doc.text(`${radar[i].axis} (${radar[i].score}%)`, lx, ly, {
      align: Math.cos(ang) > 0.25 ? 'left' : Math.cos(ang) < -0.25 ? 'right' : 'center',
    });
  }

  // Radar polygon outline + nodes
  doc.setDrawColor(10, 77, 48);
  doc.setLineWidth(0.9);
  for (let i = 0; i < n; i++) {
    const next = dataPts[(i + 1) % n];
    doc.line(dataPts[i][0], dataPts[i][1], next[0], next[1]);
    doc.setFillColor(16, 185, 129);
    doc.circle(dataPts[i][0], dataPts[i][1], 1.1, 'F');
  }

  // Right-side horizontal metric bars next to radar
  const barX = marginX + 98;
  const barW = 75;
  let barY = y + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(10, 77, 48);
  doc.text('INDICATEURS DE COMPATIBILITÉ', barX, barY);
  barY += 6;

  for (const item of radar) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.3);
    doc.setTextColor(17, 24, 39);
    doc.text(item.axis, barX, barY);
    doc.setTextColor(10, 77, 48);
    doc.text(`${item.score}%`, barX + barW, barY, { align: 'right' });
    barY += 2;
    doc.setFillColor(226, 232, 240);
    doc.rect(barX, barY, barW, 2.4, 'F');
    doc.setFillColor(16, 185, 129);
    doc.rect(barX, barY, (barW * Math.min(100, item.score)) / 100, 2.4, 'F');
    barY += 7.5;
  }

  y = Math.max(y + 78, barY + 4);

  const drawBlock = (title: string, items: string[]) => {
    if (y > 264) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(10, 77, 48);
    doc.text(title.toUpperCase(), marginX, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.4);
    doc.setTextColor(17, 24, 39);
    for (const item of items) {
      const lines = doc.splitTextToSize(item, contentWidth - 4) as string[];
      if (y + lines.length * 4.6 > 276) {
        doc.addPage();
        y = 20;
      }
      doc.text(lines, marginX + 2, y);
      y += lines.length * 4.6 + 1.8;
    }
    y += 2.5;
  };

  drawBlock(lang === 'en' ? 'Executive Pitch' : 'Synthèse Stratégique & Pitch Candidat', [
    d.executiveSummary,
  ]);
  drawBlock(
    lang === 'en' ? 'Key Strengths' : 'Atouts Majeurs & Preuves de Valeur',
    d.keyStrengths.map((s) => `• ${s}`)
  );
  drawBlock(
    lang === 'en' ? 'Onboarding Focus' : 'Axes d’Intégration Rapide',
    d.priorityGaps.map((g) => `• ${g}`)
  );
  drawBlock(
    lang === 'en' ? 'Recommended Questions' : 'Questions Suggérées en Entretien',
    d.interviewQuestionsToAsk.map((q, i) => `${i + 1}. ${q}`)
  );

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(110, 120, 115);
    doc.text(
      `EVOLYS · Support client : ${CLIENT_SUPPORT_EMAIL} · Relais candidatures : ${APPLICATION_SENDER_EMAIL}`,
      marginX,
      288
    );
  }

  return Buffer.from(doc.output('arraybuffer'));
}

export function buildAnimatedRadarDossierHtml(
  relay: DossierPrintableInput,
  feedbackUrl: string
): string {
  const d = relay.adminDossier;
  const clampPct = (v: unknown, fallback = 0): number => {
    const num = Number(v);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(0, Math.min(100, Math.round(num)));
  };
  const safeAtsScore = clampPct(d.atsScore, 0);
  const safeMatchScore = clampPct(d.matchScore, 0);
  const safeFeedbackUrl = (() => {
    const raw = String(feedbackUrl || '').trim();
    if (!raw) return '';
    if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
    } catch {
      return '';
    }
  })();

  const rawRadar =
    d.radarScores && d.radarScores.length >= 5
      ? d.radarScores
      : computeOptimisticRadarScores(safeAtsScore, safeMatchScore);
  const radar = rawRadar.map((item) => ({
    axis: String(item.axis || ''),
    score: clampPct(item.score, 50),
  }));

  const cx = 190;
  const cy = 165;
  const maxR = 110;
  const n = radar.length;

  const ringsSvg = [0.25, 0.5, 0.75, 1]
    .map((ratio) => {
      const r = maxR * ratio;
      const pts = Array.from({ length: n }, (_, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
      }).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="#cbd5e1" stroke-width="1" />`;
    })
    .join('');

  const spokesAndLabels = radar
    .map((item, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const ox = (cx + maxR * Math.cos(a)).toFixed(1);
      const oy = (cy + maxR * Math.sin(a)).toFixed(1);
      const lx = (cx + (maxR + 24) * Math.cos(a)).toFixed(1);
      const ly = (cy + (maxR + 20) * Math.sin(a)).toFixed(1);
      const anchor = Math.cos(a) > 0.2 ? 'start' : Math.cos(a) < -0.2 ? 'end' : 'middle';
      return `<line x1="${cx}" y1="${cy}" x2="${ox}" y2="${oy}" stroke="#e2e8f0" stroke-width="1" />
        <text x="${lx}" y="${ly}" text-anchor="${anchor}" font-size="11" font-weight="700" fill="#1e293b">${escapeHtmlSafe(
          item.axis
        )} (${item.score}%)</text>`;
    })
    .join('');

  const dataCoords = radar.map((item, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const r = maxR * (Math.max(10, Math.min(100, item.score)) / 100);
    return {
      x: (cx + r * Math.cos(a)).toFixed(1),
      y: (cy + r * Math.sin(a)).toFixed(1),
    };
  });

  const dataPolygonPts = dataCoords.map((p) => `${p.x},${p.y}`).join(' ');
  const dotsSvg = dataCoords
    .map(
      (p) =>
        `<circle cx="${p.x}" cy="${p.y}" r="5" fill="#10b981" stroke="#ffffff" stroke-width="2" />`
    )
    .join('');

  const barsHtml = radar
    .map(
      (item) => `<div style="margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:4px;">
          <span>${escapeHtmlSafe(item.axis)}</span>
          <span style="color:#0a4d30;">${item.score}%</span>
        </div>
        <div style="height:8px;background:#e2e8f0;border-radius:999px;overflow:hidden;">
          <div class="bar-fill" style="width:${item.score}%;height:100%;background:linear-gradient(90deg,#0a4d30,#10b981);border-radius:999px;"></div>
        </div>
      </div>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>EVOLYS Analyse Radar — ${escapeHtmlSafe(relay.candidateName)}</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background:#f4f7f5; color:#111814; margin:0; padding:24px; }
  .card { max-width:920px; margin:auto; background:#fff; border-radius:24px; overflow:hidden; box-shadow:0 20px 50px rgba(10,77,48,.08); border:1px solid #d7e0db; }
  .hero { background:linear-gradient(135deg,#0a4d30 0%,#0f6e45 65%,#10b981 100%); color:#fff; padding:28px 32px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(300px,1fr)); gap:24px; padding:28px 32px; align-items:center; }
  @keyframes radarPop { from { transform:scale(0.35); opacity:0.2; } to { transform:scale(1); opacity:1; } }
  @keyframes growBar { from { transform:scaleX(0); } to { transform:scaleX(1); } }
  .radar-poly { transform-origin: ${cx}px ${cy}px; animation: radarPop 0.9s cubic-bezier(.16,1,.3,1) forwards; }
  .bar-fill { transform-origin: left center; animation: growBar 0.9s ease-out forwards; }
  .kpi-row { display:flex; flex-wrap:wrap; gap:12px; margin-top:14px; }
  .kpi { background:rgba(255,255,255,.15); padding:10px 16px; border-radius:14px; backdrop-filter:blur(6px); }
</style>
</head>
<body>
  <div class="card">
    <div class="hero">
      <div style="font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;opacity:.9;">EVOLYS · Fiche d'Analyse & Compatibilité Interactive</div>
      <h1 style="margin:6px 0 4px;font-size:24px;">${escapeHtmlSafe(relay.candidateName)}</h1>
      <p style="margin:0;font-size:14px;opacity:.95;">Poste visé : <strong>${escapeHtmlSafe(relay.jobTitle)}</strong> chez <strong>${escapeHtmlSafe(relay.company)}</strong></p>
      <div class="kpi-row">
        <div class="kpi"><div style="font-size:11px;opacity:.85;">Score ATS</div><div style="font-size:20px;font-weight:800;">${safeAtsScore}/100</div></div>
        <div class="kpi"><div style="font-size:11px;opacity:.85;">Compatibilité Offre</div><div style="font-size:20px;font-weight:800;">${safeMatchScore}%</div></div>
        <div class="kpi"><div style="font-size:11px;opacity:.85;">Verdict IA</div><div style="font-size:14px;font-weight:700;margin-top:3px;">${escapeHtmlSafe(d.overallVerdict)}</div></div>
      </div>
    </div>

    <div class="grid">
      <div style="text-align:center;">
        <svg viewBox="0 0 380 330" style="width:100%;max-width:380px;height:auto;">
          <defs>
            <linearGradient id="radarGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#10b981" stop-opacity="0.45" />
              <stop offset="100%" stop-color="#0a4d30" stop-opacity="0.25" />
            </linearGradient>
          </defs>
          ${ringsSvg}
          ${spokesAndLabels}
          <g class="radar-poly">
            <polygon points="${dataPolygonPts}" fill="url(#radarGrad)" stroke="#0a4d30" stroke-width="2.5" />
            ${dotsSvg}
          </g>
        </svg>
      </div>
      <div>
        <h2 style="margin:0 0 12px;font-size:15px;color:#0a4d30;">Statistiques détaillées par axe</h2>
        ${barsHtml}
      </div>
    </div>

    <div style="padding:0 32px 28px;">
      <div style="background:#f8faf9;border:1px solid #d7e0db;border-radius:16px;padding:18px;margin-bottom:16px;">
        <h3 style="margin:0 0 6px;font-size:14px;color:#0a4d30;">Synthèse & Valeur Ajoutée</h3>
        <p style="margin:0;font-size:13px;line-height:1.6;">${escapeHtmlSafe(d.executiveSummary)}</p>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;margin-bottom:20px;">
        <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:16px;padding:16px;">
          <h4 style="margin:0 0 8px;font-size:13px;color:#065f46;">Atouts Clés</h4>
          <ul style="margin:0;padding-left:18px;font-size:12.5px;line-height:1.6;">
            ${d.keyStrengths.map((s) => `<li>${escapeHtmlSafe(s)}</li>`).join('')}
          </ul>
        </div>
        <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:16px;padding:16px;">
          <h4 style="margin:0 0 8px;font-size:13px;color:#1e40af;">Questions Suggérées en Entretien</h4>
          <ol style="margin:0;padding-left:18px;font-size:12.5px;line-height:1.6;">
            ${d.interviewQuestionsToAsk.map((q) => `<li>${escapeHtmlSafe(q)}</li>`).join('')}
          </ol>
        </div>
      </div>

      ${
        safeFeedbackUrl
          ? `<div style="text-align:center;margin:20px 0 8px;">
               <a href="${escapeHtmlSafe(safeFeedbackUrl)}" style="display:inline-block;background:#0a4d30;color:#fff;text-decoration:none;padding:14px 28px;border-radius:12px;font-weight:700;font-size:14px;">Répondre à cette candidature (Oui / Non & Planifier un entretien)</a>
             </div>`
          : ''
      }
      <p style="text-align:center;font-size:11.5px;color:#64748b;margin-top:16px;">
        Relais candidatures EVOLYS : ${APPLICATION_SENDER_EMAIL} · Support client EVOLYS : ${CLIENT_SUPPORT_EMAIL}
      </p>
    </div>
  </div>
</body>
</html>`;
}
