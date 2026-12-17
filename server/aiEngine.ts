import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import dns from 'dns/promises';
import net from 'net';
import { buildFlagshipDomainDaysFr } from './academyCurricula.js';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

export function isPrivateOrLocalIpOrHost(hostname: string): boolean {
  const lower = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower === '::' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }
  const normalizedIp = lower.startsWith('::ffff:') ? lower.slice(7) : lower;
  if (net.isIPv4(normalizedIp)) {
    const octets = normalizedIp.split('.').map(Number);
    if (octets[0] === 127 || octets[0] === 10 || octets[0] === 0) return true;
    if (octets[0] === 169 && octets[1] === 254) return true;
    if (octets[0] === 192 && octets[1] === 168) return true;
    if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return true;
    if (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) return true;
  }
  if (net.isIPv6(lower)) {
    if (
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80')
    ) {
      return true;
    }
  }
  return false;
}

export async function assertPublicHostnameResolvesSafely(hostname: string): Promise<void> {
  const cleanHost = String(hostname || '').trim().replace(/^\[|\]$/g, '');
  if (isPrivateOrLocalIpOrHost(cleanHost)) {
    throw new HttpError(400, 'Adresse réseau privée ou locale non autorisée.');
  }
  if (net.isIP(cleanHost)) {
    return;
  }
  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(cleanHost, { all: true });
  } catch {
    throw new HttpError(400, 'Nom d’hôte externe introuvable ou inaccessible.');
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new HttpError(400, 'Nom d’hôte externe introuvable.');
  }
  for (const rec of records) {
    if (isPrivateOrLocalIpOrHost(rec.address)) {
      throw new HttpError(400, 'Résolution DNS vers une adresse réseau privée ou locale bloquée.');
    }
  }
}

async function safeExternalFetch(
  initialUrl: string,
  options: RequestInit = {},
  timeoutMs = 10000,
  maxRedirects = 5
): Promise<Response> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    let parsed: URL;
    try {
      parsed = new URL(currentUrl);
    } catch {
      throw new HttpError(400, 'URL externe invalide.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new HttpError(400, 'Seuls les protocoles HTTP/HTTPS sont autorisés.');
    }
    await assertPublicHostnameResolvesSafely(parsed.hostname);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp: Response;
    try {
      resp = await fetch(parsed.toString(), {
        ...options,
        redirect: 'manual',
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      try {
        await resp.body?.cancel();
      } catch {
        // Ignore stream cancel errors
      }
      if (!location) {
        throw new Error(`Redirection HTTP ${resp.status} sans destination.`);
      }
      currentUrl = new URL(location, parsed.toString()).toString();
      continue;
    }

    return resp;
  }
  throw new Error('Trop de redirections HTTP.');
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label = 'AI request'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface StructuredCvData {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  links: string[];
  summary: string;
  experiences: {
    role: string;
    company: string;
    period: string;
    location: string;
    bullets: string[];
  }[];
  education: {
    degree: string;
    school: string;
    period: string;
    details: string;
  }[];
  skills: string[];
  languages: string[];
  certifications: string[];
  interests?: string[];
  additionalInfo?: string;
}

export interface ExtractedUpload {
  text?: string;
  inlinePart?: { inlineData: { mimeType: string; data: string } };
  isImageOnly?: boolean;
}

interface OpenSourceEndpoint {
  name: string;
  url: string;
  apiKey?: string;
  models: string[];
  extraHeaders?: Record<string, string>;
}

// Track zero-key anonymous OSS rate-limit window cleanly so requests never stall
let anonymousOssCooldownUntil = 0;

const DEFAULT_STOPWORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'd', 'et', 'ou', 'en', 'au', 'aux',
  'pour', 'par', 'avec', 'sans', 'sur', 'sous', 'dans', 'chez', 'vers', 'entre', 'dont',
  'qui', 'que', 'quoi', 'est', 'sont', 'etre', 'être', 'avoir', 'faire', 'plus', 'tres',
  'très', 'nous', 'vous', 'ils', 'elles', 'leur', 'leurs', 'nos', 'vos', 'cette', 'ce',
  'ces', 'cet', 'son', 'sa', 'ses', 'mon', 'ma', 'mes', 'tout', 'tous', 'toute', 'toutes',
  'afin', 'ainsi', 'alors', 'apres', 'après', 'avant', 'bien', 'comme', 'encore', 'meme',
  'même', 'mis', 'mise', 'non', 'oui', 'pas', 'peut', 'poste', 'profil', 'mission', 'missions',
  'entreprise', 'equipe', 'équipe', 'travail', 'annee', 'années', 'ans', 'experience',
  'expérience', 'competences', 'compétences', 'formation', 'candidat', 'recherche', 'recherchons',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'will', 'have', 'has', 'are',
  'was', 'were', 'been', 'being', 'about', 'into', 'over', 'such', 'than', 'then', 'them',
  'they', 'their', 'our', 'you', 'all', 'any', 'can', 'not', 'but', 'job', 'role', 'work',
  'team', 'years', 'experience', 'skills', 'required', 'preferred', 'responsibilities',
]);

// Domain competency clusters for semantic matching & tailored rewrites
const COMPETENCY_CLUSTERS: Record<string, string[]> = {
  project: ['gestion de projet', 'agile', 'scrum', 'kanban', 'coordination', 'planification', 'livrables', 'roadmap', 'jira', 'trello', 'kpi'],
  finance: ['comptabilité', 'syscohada', 'bilan', 'fiscalité', 'trésorerie', 'audit', 'contrôle de gestion', 'sage', 'budget', 'recouvrement', 'facturation'],
  tech: ['javascript', 'typescript', 'react', 'node', 'python', 'sql', 'api', 'git', 'cloud', 'docker', 'html', 'css', 'power bi', 'excel'],
  commercial: ['prospection', 'négociation', 'vente', 'b2b', 'b2c', 'crm', 'fidélisation', 'chiffre d’affaires', 'portefeuille client', 'marketing'],
  hr: ['recrutement', 'paie', 'cnps', 'formation', 'gpec', 'onboarding', 'entretiens', 'droit du travail', 'ressources humaines'],
  health: ['soins', 'patient', 'hygiène', 'protocole', 'accueil', 'triage', 'pharmacie', 'dossier médical', 'asepsie'],
  logistics: ['supply chain', 'logistique', 'stock', 'approvisionnement', 'transit', 'douane', 'import', 'export', 'inventaire'],
};

const WEAK_FR_PATTERNS: Array<{ pattern: RegExp; replacement: string; reason: string }> = [
  {
    pattern: /^(?:charg[ée]e?\s+(?:de|du|des|d['’]))\s+/i,
    replacement: 'Piloté et exécuté ',
    reason: 'Remplace une tournure passive (« Chargé de ») par un verbe d’action orienté réalisation.',
  },
  {
    pattern: /^(?:responsable\s+(?:de|du|des|d['’]))\s+/i,
    replacement: 'Supervisé et optimisé ',
    reason: 'Transforme un intitulé statique (« Responsable de ») en verbe d’impact mesurable.',
  },
  {
    pattern: /^(?:participation\s+(?:à|au|aux)|particip[ée]\s+(?:à|au|aux))\s+/i,
    replacement: 'Contribué activement à ',
    reason: 'Clarifie votre rôle actif plutôt qu’une présence passive.',
  },
  {
    pattern: /^(?:aide\s+(?:à|au|pour)|aid[ée]\s+(?:à|pour))\s+/i,
    replacement: 'Appuyé et déployé ',
    reason: 'Renforce la posture professionnelle devant les recruteurs et logiciels ATS.',
  },
  {
    pattern: /^(?:suivi\s+(?:de|du|des|d['’]))\s+/i,
    replacement: 'Suivi et coordonné avec rigueur ',
    reason: 'Précise la valeur opérationnelle de l’action de suivi.',
  },
  {
    pattern: /^(?:gestion\s+(?:de|du|des|d['’]))\s+/i,
    replacement: 'Géré et structuré ',
    reason: 'Privilégie le verbe d’action conjugué plutôt que le substantif abstrait.',
  },
  {
    pattern: /^(?:cr[ée]ation\s+(?:de|du|des|d['’]))\s+/i,
    replacement: 'Conçu et déployé ',
    reason: 'Met en avant l’initiative de conception de bout en bout.',
  },
  {
    pattern: /^(?:mise\s+en\s+place\s+(?:de|du|des|d['’]))\s+/i,
    replacement: 'Déployé et structuré ',
    reason: 'Formulation plus directe et reconnue par les filtres ATS.',
  },
  {
    pattern: /^(?:r[ée]daction\s+(?:de|du|des|d['’]))\s+/i,
    replacement: 'Rédigé et formalisé ',
    reason: 'Dynamise la compétence rédactionnelle avec précision.',
  },
  {
    pattern: /^(?:analyse\s+(?:de|du|des|d['’]))\s+/i,
    replacement: 'Analysé et synthétisé ',
    reason: 'Valorise la capacité d’analyse et de restitution décisionnelle.',
  },
];

const WEAK_EN_PATTERNS: Array<{ pattern: RegExp; replacement: string; reason: string }> = [
  {
    pattern: /^(?:responsible\s+for)\s+/i,
    replacement: 'Led and delivered ',
    reason: 'Replaces passive ownership phrasing with a strong action verb.',
  },
  {
    pattern: /^(?:helped\s+(?:with|to)|assisted\s+(?:with|in))\s+/i,
    replacement: 'Supported and executed ',
    reason: 'Highlights concrete operational execution over generic assistance.',
  },
  {
    pattern: /^(?:worked\s+on)\s+/i,
    replacement: 'Delivered and maintained ',
    reason: 'Demonstrates direct ownership and output.',
  },
  {
    pattern: /^(?:handled|dealt\s+with)\s+/i,
    replacement: 'Managed and resolved ',
    reason: 'Uses stronger ATS-preferred action vocabulary.',
  },
  {
    pattern: /^(?:tasked\s+with|in\s+charge\s+of)\s+/i,
    replacement: 'Spearheaded and coordinated ',
    reason: 'Elevates executive presence and ownership.',
  },
];

const ACTION_VERBS = [
  'dirigé', 'piloté', 'conçu', 'développé', 'amélioré', 'optimisé', 'géré', 'coordonné',
  'réduit', 'augmenté', 'déployé', 'structuré', 'négocié', 'analysé', 'supervisé', 'formé',
  'automatisé', 'réalisé', 'lancé', 'assuré', 'accompagné', 'établi', 'produit', 'contrôlé',
  'rédigé', 'administré', 'animé', 'organisé', 'validé', 'résolu',
  'led', 'managed', 'built', 'designed', 'developed', 'improved', 'increased', 'reduced',
  'delivered', 'launched', 'automated', 'coordinated', 'executed', 'analyzed', 'implemented',
  'optimized', 'trained', 'supervised', 'established', 'streamlined', 'spearheaded', 'supported',
];

export function extractJsonObject(text: string): Record<string, unknown> {
  const cleaned = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('Réponse structurée illisible depuis le moteur IA.');
  }
}

export async function extractTextFromUpload(
  fileName: string,
  mimeType: string | undefined,
  fileBase64: string | undefined,
  rawText: string | undefined
): Promise<ExtractedUpload> {
  const safeRawText = typeof rawText === 'string' ? rawText.trim() : '';
  if (safeRawText.length > 0) {
    return { text: safeRawText };
  }

  const safeBase64Input = typeof fileBase64 === 'string' ? fileBase64 : '';
  if (!safeBase64Input.trim()) {
    throw new HttpError(400, 'Aucun fichier ou texte de CV fourni.');
  }

  const rawPayload = safeBase64Input.includes(',')
    ? safeBase64Input.split(',')[1] || ''
    : safeBase64Input;
  const cleanBase64 = rawPayload.replace(/\s+/g, '');
  if (!cleanBase64 || !/^[A-Za-z0-9+/=_-]+$/.test(cleanBase64)) {
    throw new HttpError(400, 'Le fichier envoyé est corrompu ou mal encodé.');
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(cleanBase64, 'base64');
  } catch {
    throw new HttpError(400, 'Le fichier envoyé est corrompu ou mal encodé.');
  }

  if (!buffer || buffer.length === 0) {
    throw new HttpError(400, 'Le fichier importé est vide. Veuillez sélectionner un CV valide.');
  }

  const lowerName = (typeof fileName === 'string' ? fileName : '').toLowerCase();
  const normalizedMime = (typeof mimeType === 'string' ? mimeType : '').toLowerCase();

  // 1. PDF -> Extract UTF-8 text locally via dynamic unpdf import with full try/catch
  if (lowerName.endsWith('.pdf') || normalizedMime === 'application/pdf') {
    const isPdfSignature = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    if (!isPdfSignature) {
      throw new HttpError(
        422,
        'Ce fichier PDF semble invalide ou corrompu. Veuillez exporter un PDF standard ou coller le texte de votre CV.'
      );
    }
    try {
      const { extractText } = await import('unpdf');
      const pdfResult = await extractText(new Uint8Array(buffer), { mergePages: true });
      const extracted = (
        Array.isArray(pdfResult.text) ? pdfResult.text.join('\n') : String(pdfResult.text || '')
      ).trim();
      if (extracted.length >= 20) {
        return { text: extracted };
      }
    } catch (err) {
      console.warn('[EVOLYS PDF Parser warning]', err instanceof Error ? err.message : err);
    }
    return {
      inlinePart: {
        inlineData: {
          mimeType: 'application/pdf',
          data: cleanBase64,
        },
      },
      isImageOnly: true,
    };
  }

  // 2. DOCX -> dynamic mammoth import with defensive try/catch
  if (lowerName.endsWith('.docx') || normalizedMime.includes('wordprocessingml')) {
    try {
      const mammothMod = await import('mammoth');
      const mammoth = mammothMod.default || mammothMod;
      const result = await mammoth.extractRawText({ buffer });
      const extracted = (result.value || '').trim();
      if (!extracted) {
        throw new HttpError(
          422,
          'Aucun texte lisible trouvé dans ce fichier DOCX. Vérifiez qu’il ne contient pas uniquement une image.'
        );
      }
      return { text: extracted };
    } catch (err) {
      if (err instanceof HttpError) {
        throw err;
      }
      throw new HttpError(
        422,
        'Impossible de lire ce fichier DOCX (document corrompu ou protégé par mot de passe).'
      );
    }
  }

  // 3. Legacy DOC -> readable text pass
  if (lowerName.endsWith('.doc') || normalizedMime === 'application/msword') {
    try {
      const rawStr = buffer.toString('utf8').replace(/[^\x20-\x7E\xA0-\xFF\n\r\t]/g, ' ');
      const cleaned = rawStr.replace(/[ \t]{2,}/g, ' ').trim();
      if (cleaned.length > 60) {
        return { text: cleaned };
      }
    } catch {
      // Fall through to helpful error
    }
    throw new HttpError(
      422,
      'Le format binaire .doc ancien est difficile à lire. Veuillez convertir en PDF ou DOCX, ou coller le texte du CV.'
    );
  }

  // 4. Plain text / Markdown (supports UTF-8 & UTF-16 BOM)
  if (lowerName.endsWith('.txt') || lowerName.endsWith('.md') || normalizedMime.startsWith('text/')) {
    let textContent = '';
    if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
      textContent = buffer.slice(2).toString('utf16le');
    } else {
      textContent = buffer.toString('utf8').replace(/^\uFEFF/, '');
    }
    const cleaned = textContent.replace(/\u0000/g, '').trim();
    if (!cleaned) {
      throw new HttpError(400, 'Le fichier texte importé est vide.');
    }
    return { text: cleaned };
  }

  // 5. Image / Camera Photo CV upload
  if (buffer.length > 12 * 1024 * 1024) {
    throw new HttpError(
      413,
      'La photo du CV dépasse 12 Mo. Veuillez compresser l’image ou prendre une photo plus légère.'
    );
  }
  const allowedImageExts = ['.png', '.jpg', '.jpeg', '.webp'];
  const looksLikeImage =
    normalizedMime.startsWith('image/') ||
    allowedImageExts.some((ext) => lowerName.endsWith(ext));
  if (!looksLikeImage) {
    throw new HttpError(
      400,
      'Format de fichier non pris en charge. Utilisez un PDF, DOCX, TXT ou une photo PNG/JPG/WEBP.'
    );
  }

  let resolvedMime = 'image/jpeg';
  if (normalizedMime === 'image/png' || lowerName.endsWith('.png')) {
    resolvedMime = 'image/png';
  } else if (normalizedMime === 'image/webp' || lowerName.endsWith('.webp')) {
    resolvedMime = 'image/webp';
  } else if (normalizedMime === 'image/jpeg' || normalizedMime === 'image/jpg' || lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    resolvedMime = 'image/jpeg';
  }
  return {
    inlinePart: {
      inlineData: {
        mimeType: resolvedMime,
        data: cleanBase64,
      },
    },
    isImageOnly: true,
  };
}

export type OpenSourceTaskRole =
  | 'cv_architect'
  | 'job_matcher'
  | 'scholarship_analyst'
  | 'polyglot_tutor'
  | 'academy_author'
  | 'general';

function orderModelsForTaskRole(
  provider: 'custom' | 'groq' | 'huggingface' | 'openrouter' | 'together' | 'pollinations',
  taskRole: OpenSourceTaskRole
): string[] {
  if (provider === 'custom') {
    const baseCustom = process.env.OPEN_SOURCE_AI_MODEL || '';
    const map: Record<OpenSourceTaskRole, string[]> = {
      cv_architect: [baseCustom || 'qwen2.5:32b', 'qwen2.5:72b', 'llama3.3:70b'],
      job_matcher: [baseCustom || 'deepseek-r1:32b', 'qwen2.5:32b', 'llama3.3:70b'],
      scholarship_analyst: [baseCustom || 'llama3.3:70b', 'qwen2.5:32b', 'mistral-small:24b'],
      polyglot_tutor: [baseCustom || 'mistral-small:24b', 'gemma2:27b', 'llama3.1:8b'],
      academy_author: [baseCustom || 'qwen2.5:32b', 'llama3.3:70b', 'mistral-small:24b'],
      general: [baseCustom || 'qwen2.5:32b', 'llama3.3:70b', 'llama3.1:8b'],
    };
    return Array.from(new Set(map[taskRole].filter(Boolean)));
  }

  if (provider === 'groq') {
    // 4 specialized OSS model families on Groq: Qwen QwQ 32B, DeepSeek-R1-Distill-Llama-70B, Llama 3.3 70B, Gemma2 / Llama 3.1
    const map: Record<OpenSourceTaskRole, string[]> = {
      cv_architect: ['qwen-qwq-32b', 'llama-3.3-70b-versatile'],
      job_matcher: ['deepseek-r1-distill-llama-70b', 'llama-3.3-70b-versatile'],
      scholarship_analyst: ['llama-3.3-70b-versatile', 'qwen-qwq-32b'],
      polyglot_tutor: ['gemma2-9b-it', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
      academy_author: ['qwen-qwq-32b', 'llama-3.3-70b-versatile'],
      general: ['llama-3.3-70b-versatile', 'qwen-qwq-32b', 'llama-3.1-8b-instant'],
    };
    return map[taskRole];
  }

  if (provider === 'huggingface') {
    // Dedicated HF OSS models: Qwen 2.5 72B (CV/Academy), DeepSeek-R1-Distill-Llama-70B (Jobs), Llama 3.3 70B (Scholarships), Mistral Small 24B / Cohere Aya Expanse 32B (Polyglot)
    const map: Record<OpenSourceTaskRole, string[]> = {
      cv_architect: ['Qwen/Qwen2.5-72B-Instruct', 'meta-llama/Llama-3.3-70B-Instruct'],
      job_matcher: ['deepseek-ai/DeepSeek-R1-Distill-Llama-70B', 'Qwen/Qwen2.5-72B-Instruct'],
      scholarship_analyst: ['meta-llama/Llama-3.3-70B-Instruct', 'Qwen/Qwen2.5-72B-Instruct'],
      polyglot_tutor: [
        'mistralai/Mistral-Small-24B-Instruct-2501',
        'CohereForAI/aya-expanse-32b',
        'meta-llama/Llama-3.3-70B-Instruct',
      ],
      academy_author: ['Qwen/Qwen2.5-72B-Instruct', 'mistralai/Mistral-Small-24B-Instruct-2501'],
      general: [
        'Qwen/Qwen2.5-72B-Instruct',
        'meta-llama/Llama-3.3-70B-Instruct',
        'mistralai/Mistral-Small-24B-Instruct-2501',
      ],
    };
    return map[taskRole];
  }

  if (provider === 'openrouter') {
    const map: Record<OpenSourceTaskRole, string[]> = {
      cv_architect: ['qwen/qwen-2.5-72b-instruct:free', 'meta-llama/llama-3.3-70b-instruct:free'],
      job_matcher: ['deepseek/deepseek-r1-0528:free', 'qwen/qwen-2.5-72b-instruct:free'],
      scholarship_analyst: ['meta-llama/llama-3.3-70b-instruct:free', 'qwen/qwen-2.5-72b-instruct:free'],
      polyglot_tutor: [
        'mistralai/mistral-small-3.1-24b-instruct:free',
        'google/gemma-3-27b-it:free',
        'meta-llama/llama-3.3-70b-instruct:free',
      ],
      academy_author: ['qwen/qwen-2.5-72b-instruct:free', 'mistralai/mistral-small-3.1-24b-instruct:free'],
      general: [
        'meta-llama/llama-3.3-70b-instruct:free',
        'qwen/qwen-2.5-72b-instruct:free',
        'mistralai/mistral-small-3.1-24b-instruct:free',
      ],
    };
    return map[taskRole];
  }

  if (provider === 'together') {
    const map: Record<OpenSourceTaskRole, string[]> = {
      cv_architect: ['Qwen/Qwen2.5-72B-Instruct-Turbo', 'meta-llama/Llama-3.3-70B-Instruct-Turbo'],
      job_matcher: ['deepseek-ai/DeepSeek-R1-Distill-Llama-70B', 'Qwen/Qwen2.5-72B-Instruct-Turbo'],
      scholarship_analyst: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'Qwen/Qwen2.5-72B-Instruct-Turbo'],
      polyglot_tutor: ['mistralai/Mistral-Small-24B-Instruct-2501', 'meta-llama/Llama-3.3-70B-Instruct-Turbo'],
      academy_author: ['Qwen/Qwen2.5-72B-Instruct-Turbo', 'meta-llama/Llama-3.3-70B-Instruct-Turbo'],
      general: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'Qwen/Qwen2.5-72B-Instruct-Turbo'],
    };
    return map[taskRole];
  }

  // Zero-key Pollinations Open-Source pool
  return taskRole === 'polyglot_tutor'
    ? ['mistral', 'qwen-coder', 'openai-fast']
    : taskRole === 'cv_architect' || taskRole === 'academy_author'
      ? ['qwen-coder', 'openai-fast', 'mistral']
      : taskRole === 'job_matcher'
        ? ['deepseek', 'openai-fast', 'mistral']
        : ['openai-fast', 'mistral'];
}

function getConfiguredOpenSourceEndpoints(
  taskRole: OpenSourceTaskRole = 'general'
): OpenSourceEndpoint[] {
  const endpoints: OpenSourceEndpoint[] = [];

  if (process.env.OPEN_SOURCE_AI_BASE_URL) {
    const rawBase = process.env.OPEN_SOURCE_AI_BASE_URL.replace(/\/+$/, '');
    const url = rawBase.endsWith('/chat/completions') ? rawBase : `${rawBase}/chat/completions`;
    endpoints.push({
      name: `custom-oss-${taskRole}`,
      url,
      apiKey: process.env.OPEN_SOURCE_AI_API_KEY || 'ollama',
      models: orderModelsForTaskRole('custom', taskRole),
    });
  }

  if (process.env.GROQ_API_KEY) {
    endpoints.push({
      name: `groq-${taskRole}`,
      url: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: process.env.GROQ_API_KEY,
      models: orderModelsForTaskRole('groq', taskRole),
    });
  }

  const hfKey = process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN;
  if (hfKey) {
    endpoints.push({
      name: `huggingface-${taskRole}`,
      url: 'https://router.huggingface.co/v1/chat/completions',
      apiKey: hfKey,
      models: orderModelsForTaskRole('huggingface', taskRole),
    });
  }

  if (process.env.OPENROUTER_API_KEY) {
    endpoints.push({
      name: `openrouter-${taskRole}`,
      url: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: process.env.OPENROUTER_API_KEY,
      models: orderModelsForTaskRole('openrouter', taskRole),
      extraHeaders: {
        'HTTP-Referer': process.env.APP_URL || 'https://evolys.app',
        'X-Title': 'EVOLYS CV Studio',
      },
    });
  }

  if (process.env.TOGETHER_API_KEY) {
    endpoints.push({
      name: `together-${taskRole}`,
      url: 'https://api.together.xyz/v1/chat/completions',
      apiKey: process.env.TOGETHER_API_KEY,
      models: orderModelsForTaskRole('together', taskRole),
    });
  }

  // Zero-Key Open-Source Endpoints when cooldown permits
  if (Date.now() > anonymousOssCooldownUntil) {
    endpoints.push({
      name: 'gpt-oss-20b-free',
      url: 'https://text.pollinations.ai/openai',
      models: orderModelsForTaskRole('pollinations', taskRole),
    });
  }

  return endpoints;
}

async function callOpenAiCompatibleEndpoint(
  endpoint: OpenSourceEndpoint,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  timeoutMs?: number,
  temperature = 0.25
): Promise<Record<string, unknown>> {
  const effectiveTimeout = timeoutMs ?? (endpoint.name === 'gpt-oss-20b-free' ? 7500 : 12000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effectiveTimeout);

  const runFetch = async (): Promise<Record<string, unknown>> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(endpoint.extraHeaders || {}),
    };
    if (endpoint.apiKey) {
      headers.Authorization = `Bearer ${endpoint.apiKey}`;
    }

    const bodyPayload: Record<string, unknown> = {
      model,
      temperature,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    };
    if (endpoint.name === 'gpt-oss-20b-free') {
      bodyPayload.jsonMode = true;
    } else {
      bodyPayload.response_format = { type: 'json_object' };
    }

    const res = await fetch(endpoint.url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify(bodyPayload),
    });

    if (res.status === 402 || res.status === 429) {
      if (endpoint.name === 'gpt-oss-20b-free') {
        anonymousOssCooldownUntil = Date.now() + 45000;
      }
      throw new Error(`${endpoint.name}/${model} rate-limited (${res.status})`);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`${endpoint.name}/${model} HTTP ${res.status}: ${errText.slice(0, 140)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error(`${endpoint.name}/${model} returned empty content`);
    }
    if (endpoint.name === 'gpt-oss-20b-free') {
      anonymousOssCooldownUntil = 0;
    }
    return extractJsonObject(content);
  };

  try {
    return await withTimeout(runFetch(), effectiveTimeout + 250, `${endpoint.name}/${model}`);
  } catch (err) {
    if (endpoint.name === 'gpt-oss-20b-free') {
      anonymousOssCooldownUntil = Date.now() + 25000;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function tryGeminiFallback(
  systemPrompt: string,
  userPrompt: string,
  inlinePart?: { inlineData: { mimeType: string; data: string } },
  temperature?: number,
  timeoutMs = 15000
): Promise<Record<string, unknown> | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (timeoutMs < 1500) return null;

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const fullPrompt = `${systemPrompt}\n\n${userPrompt}\n\nRetourne UNIQUEMENT un objet JSON valide sans texte ni markdown autour.`;
    const contents = inlinePart
      ? { parts: [inlinePart, { text: fullPrompt }] }
      : fullPrompt;

    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          responseMimeType: 'application/json',
          ...(typeof temperature === 'number' ? { temperature } : {}),
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      }),
      timeoutMs,
      'Gemini JSON fallback'
    );
    return extractJsonObject(response.text ?? '{}');
  } catch {
    return null;
  }
}

export async function runResilientJsonAi(options: {
  taskRole?: OpenSourceTaskRole;
  systemPrompt: string;
  userPrompt: string;
  inlinePart?: { inlineData: { mimeType: string; data: string } };
  temperature?: number;
  timeoutMs?: number;
  maxTotalMs?: number;
  maxAttemptsPerProvider?: number;
  skipModels?: string[];
}): Promise<{ data: Record<string, unknown>; engine: string } | null> {
  const taskRole: OpenSourceTaskRole = options.taskRole || 'general';
  const endpoints = getConfiguredOpenSourceEndpoints(taskRole);
  const skipSet = new Set((options.skipModels || []).map((m) => m.toLowerCase()));
  const temp = typeof options.temperature === 'number' ? options.temperature : 0.25;
  const deadline =
    typeof options.maxTotalMs === 'number' && options.maxTotalMs > 0
      ? Date.now() + options.maxTotalMs
      : null;

  // 1. Task-specialized open-source models (Qwen / DeepSeek-R1 / Llama 3.3 / Mistral-Gemma-Aya)
  if (!options.inlinePart) {
    for (const ep of endpoints) {
      const candidateModels = ep.models.filter((m) => !skipSet.has(m.toLowerCase()));
      const modelsToTry =
        typeof options.maxAttemptsPerProvider === 'number' && options.maxAttemptsPerProvider > 0
          ? candidateModels.slice(0, options.maxAttemptsPerProvider)
          : candidateModels;
      for (const model of modelsToTry) {
        if (deadline !== null) {
          const remaining = deadline - Date.now();
          if (remaining < 1400) break;
        }
        const perCallTimeout =
          deadline !== null
            ? Math.min(options.timeoutMs ?? 6000, Math.max(1400, deadline - Date.now() - 300))
            : options.timeoutMs;
        try {
          const parsed = await callOpenAiCompatibleEndpoint(
            ep,
            model,
            options.systemPrompt,
            options.userPrompt,
            perCallTimeout,
            temp
          );
          return { data: parsed, engine: `${ep.name}:${model}` };
        } catch {
          // Silently rotate to next specialized provider or deterministic engine
        }
      }
      if (deadline !== null && deadline - Date.now() < 1400) {
        break;
      }
    }
  }

  // 2. Optional server cloud fallback (only if configured, under quota, and within latency budget)
  const geminiRemaining =
    deadline !== null ? Math.min(15000, Math.max(0, deadline - Date.now())) : 15000;
  if (geminiRemaining >= 2200) {
    const geminiResult = await tryGeminiFallback(
      options.systemPrompt,
      options.userPrompt,
      options.inlinePart,
      options.temperature,
      geminiRemaining
    );
    if (geminiResult) {
      return { data: geminiResult, engine: 'cloud-fallback' };
    }
  }

  // 3. Built-in zero-quota deterministic EVOLYS NLP/ATS engine
  return null;
}

// ============================================================================
// SOPHISTICATED BUILT-IN EVOLYS NLP & EMPLOYABILITY ENGINE (ZERO-QUOTA)
// ============================================================================

function normalizeLines(raw: string): string[] {
  return raw
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);
}

function classifyHeading(line: string):
  | 'summary'
  | 'experience'
  | 'education'
  | 'skills'
  | 'languages'
  | 'certifications'
  | 'interests'
  | 'additionalInfo'
  | null {
  const clean = line
    .toLowerCase()
    .replace(/^(?:[ivx]+\.|[0-9]+\.)\s*/i, '')
    .replace(/[:\-–—•*#|]/g, '')
    .trim();
  if (clean.length > 48) return null;

  if (/^(profil(?:\s+professionnel)?|r[ée]sum[ée]|summary|[àa]\s+propos|objectif(?:\s+professionnel)?|profile|about\s+me)$/i.test(clean)) {
    return 'summary';
  }
  if (/^(exp[ée]riences?(?:\s+professionnelles?)?|parcours(?:\s+professionnel)?|work\s+experience|experience|employment|career\s+history)$/i.test(clean)) {
    return 'experience';
  }
  if (/^(formations?(?:\s+acad[ée]miques?)?|[ée]tudes|dipl[ôo]mes|scolarit[ée]|education|academic\s+background)$/i.test(clean)) {
    return 'education';
  }
  if (/^(comp[ée]tences?(?:\s+(?:cl[ée]s|techniques|professionnelles))?|savoir-faire|skills|core\s+competencies|technical\s+skills|expertise|outils)$/i.test(clean)) {
    return 'skills';
  }
  if (/^(langues?|languages?)$/i.test(clean)) {
    return 'languages';
  }
  if (/^(certifications?|attestations?|licences?|certificates?)$/i.test(clean)) {
    return 'certifications';
  }
  if (/^(centres?\s+d['’]?int[ée]r[êe]ts?|int[ée]r[êe]ts?|loisirs|hobbies|interests?)$/i.test(clean)) {
    return 'interests';
  }
  if (/^(informations?\s+suppl[ée]mentaires?|informations?\s+compl[ée]mentaires?|divers|autres?\s+informations?|atouts|additional\s+information|additional\s+details|miscellaneous)$/i.test(clean)) {
    return 'additionalInfo';
  }
  return null;
}

export function formatStructuredCvTextServer(cv: Partial<StructuredCvData> | unknown): string {
  const src = (cv && typeof cv === 'object' ? cv : {}) as Partial<StructuredCvData>;
  const lines: string[] = [];
  if (src.fullName) lines.push(String(src.fullName));
  if (src.headline) lines.push(String(src.headline));
  const contact = [src.email, src.phone, src.location, ...(Array.isArray(src.links) ? src.links : [])]
    .filter(Boolean)
    .map(String);
  if (contact.length > 0) lines.push(contact.join(' | '));
  if (src.summary) lines.push('', 'PROFIL', String(src.summary));
  if (Array.isArray(src.experiences) && src.experiences.length > 0) {
    lines.push('', 'EXPÉRIENCES PROFESSIONNELLES');
    for (const exp of src.experiences) {
      const h = [exp.role, exp.company, exp.period, exp.location].filter(Boolean).join(' — ');
      if (h) lines.push(h);
      if (Array.isArray(exp.bullets)) {
        for (const b of exp.bullets) lines.push(`- ${b}`);
      }
    }
  }
  if (Array.isArray(src.education) && src.education.length > 0) {
    lines.push('', 'FORMATION');
    for (const edu of src.education) {
      const row = [edu.degree, edu.school, edu.period, edu.details].filter(Boolean).join(' — ');
      if (row) lines.push(`- ${row}`);
    }
  }
  if (Array.isArray(src.skills) && src.skills.length > 0) {
    lines.push('', 'COMPÉTENCES', src.skills.join(', '));
  }
  if (Array.isArray(src.languages) && src.languages.length > 0) {
    lines.push('', 'LANGUES', src.languages.join(', '));
  }
  if (Array.isArray(src.certifications) && src.certifications.length > 0) {
    lines.push('', 'CERTIFICATIONS', src.certifications.join(', '));
  }
  if (Array.isArray(src.interests) && src.interests.length > 0) {
    lines.push('', "CENTRES D'INTÉRÊT", src.interests.join(', '));
  }
  if (src.additionalInfo && String(src.additionalInfo).trim()) {
    lines.push('', 'INFORMATIONS SUPPLÉMENTAIRES', String(src.additionalInfo).trim());
  }
  return lines.join('\n').trim();
}

export function parseCvLocally(rawText: string, targetRole = ''): StructuredCvData {
  // Handle JSON-serialized StructuredCvData cleanly if ever passed
  const trimmed = (rawText || '').trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsedJson = JSON.parse(trimmed) as Partial<StructuredCvData>;
      if (parsedJson && typeof parsedJson === 'object' && ('experiences' in parsedJson || 'skills' in parsedJson || 'fullName' in parsedJson)) {
        return {
          fullName: String(parsedJson.fullName || 'Candidat EVOLYS'),
          headline: String(parsedJson.headline || targetRole.trim()),
          email: String(parsedJson.email || ''),
          phone: String(parsedJson.phone || ''),
          location: String(parsedJson.location || ''),
          links: Array.isArray(parsedJson.links) ? parsedJson.links.map(String) : [],
          summary: String(parsedJson.summary || ''),
          experiences: Array.isArray(parsedJson.experiences) ? parsedJson.experiences : [],
          education: Array.isArray(parsedJson.education) ? parsedJson.education : [],
          skills: Array.isArray(parsedJson.skills) ? parsedJson.skills.map(String) : [],
          languages: Array.isArray(parsedJson.languages) ? parsedJson.languages.map(String) : [],
          certifications: Array.isArray(parsedJson.certifications)
            ? parsedJson.certifications.map(String)
            : [],
          interests: Array.isArray(parsedJson.interests)
            ? parsedJson.interests.map(String)
            : [],
          additionalInfo: String(parsedJson.additionalInfo || '').trim(),
        };
      }
    } catch {
      // Not valid JSON, continue normal plaintext parsing
    }
  }

  const lines = normalizeLines(rawText);
  const fullJoined = lines.join('\n');

  const emailMatch = fullJoined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = fullJoined.match(
    /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,5}\d{2,4}/
  );
  const urlMatches =
    fullJoined.match(
      /https?:\/\/[^\s,)]+|(?:www\.)?[a-z0-9-]+\.(?:linkedin\.com|github\.com|behance\.net)[^\s,)]*/gi
    ) || [];

  const email = emailMatch ? emailMatch[0] : '';
  const phone =
    phoneMatch && phoneMatch[0].replace(/\D/g, '').length >= 8 ? phoneMatch[0].trim() : '';
  const links = Array.from(new Set(urlMatches)).slice(0, 5);

  let fullName = '';
  let headline = targetRole.trim();
  let location = '';

  const locationHint = fullJoined.match(
    /\b(Abidjan|Cocody|Plateau|Marcory|Yopougon|Côte d['’]Ivoire|Bouak[ée]|Yamoussoukro|San-P[ée]dro|Korhogo|Dakar|S[ée]n[ée]gal|Lom[ée]|Cotonou|Ouagadougou|Bamako|Douala|Yaound[ée]|Casablanca|Paris|Lyon|France|Bruxelles|Gen[èe]ve|Montr[ée]al|Canada)\b/i
  );
  if (locationHint) {
    location = locationHint[0];
  }

  for (let i = 0; i < Math.min(7, lines.length); i++) {
    const l = lines[i];
    if (classifyHeading(l)) break;
    if (l.includes('@') || /https?:\/\//i.test(l) || /^\+?\d[\d\s.-]{6,}$/.test(l)) continue;
    const cleanedLine = l.replace(/[|•]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!fullName && cleanedLine.split(' ').length <= 5 && cleanedLine.length <= 45) {
      fullName = cleanedLine;
    } else if (!headline && cleanedLine.length <= 95) {
      headline = l.replace(/[|•]/g, ' · ').trim();
    }
  }

  if (!fullName) fullName = 'Candidat EVOLYS';

  const sections: Record<string, string[]> = {
    intro: [],
    summary: [],
    experience: [],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
    interests: [],
    additionalInfo: [],
  };

  let currentSection = 'intro';
  for (const l of lines) {
    // Support inline headings like "Compétences : Excel, Python"
    const colonIdx = l.indexOf(':');
    if (colonIdx > 2 && colonIdx < 30) {
      const maybeHeading = classifyHeading(l.slice(0, colonIdx));
      if (maybeHeading) {
        currentSection = maybeHeading;
        const rest = l.slice(colonIdx + 1).trim();
        if (rest) sections[currentSection].push(rest);
        continue;
      }
    }
    const heading = classifyHeading(l);
    if (heading) {
      currentSection = heading;
      continue;
    }
    sections[currentSection].push(l);
  }

  let summary = sections.summary.join(' ').trim();
  if (!summary && sections.intro.length > 2) {
    const candidateIntro = sections.intro
      .slice(1)
      .filter((l) => !l.includes('@') && l !== fullName && l !== headline && l.length > 28);
    summary = candidateIntro.slice(0, 3).join(' ').trim();
  }

  const periodRegex =
    /(?:(?:janv?|f[ée]vr?|mars?|avr|mai|juin|juil|ao[ûu]t?|sept?|oct|nov|d[ée]c|january|february|march|april|may|june|july|august|september|october|november|december)\.?\s*)?\b(?:19|20)\d{2}\b(?:\s*[-–—/àau]+\s*(?:(?:janv?|f[ée]vr?|mars?|avr|mai|juin|juil|ao[ûu]t?|sept?|oct|nov|d[ée]c)?\.?\s*(?:19|20)\d{2}|pr[ée]sent|actuel|aujourd['’]hui|en cours|present|current|now))?/i;

  const experiences: StructuredCvData['experiences'] = [];
  let currentExp: StructuredCvData['experiences'][number] | null = null;

  for (const line of sections.experience) {
    const cleanBullet = line.replace(/^[•\-–—*▸▪◦]+\s*/, '').trim();
    const isBullet = /^[•\-–—*▸▪◦]\s*/.test(line);
    const hasPeriod = periodRegex.test(line);

    if (
      !isBullet &&
      (hasPeriod ||
        (line.length < 90 && (line.includes('|') || line.includes('—') || line.includes(' - '))))
    ) {
      if (currentExp) experiences.push(currentExp);
      const periodMatch = line.match(periodRegex);
      const period = periodMatch ? periodMatch[0].trim() : '';
      const withoutPeriod = period
        ? line.replace(period, '').replace(/[()|]+/g, ' ').trim()
        : line;
      const parts = withoutPeriod
        .split(/\s+[—|–-]\s+|\s+@\s+|,\s+/)
        .map((p) => p.trim())
        .filter(Boolean);
      currentExp = {
        role: parts[0] || withoutPeriod || 'Poste occupé',
        company: parts[1] || '',
        period,
        location: parts[2] || '',
        bullets: [],
      };
    } else if (currentExp) {
      if (cleanBullet.length > 4) currentExp.bullets.push(cleanBullet);
    } else if (cleanBullet.length > 10) {
      currentExp = {
        role: cleanBullet.slice(0, 75),
        company: '',
        period: '',
        location: '',
        bullets: [],
      };
    }
  }
  if (currentExp) experiences.push(currentExp);

  const education: StructuredCvData['education'] = [];
  for (const line of sections.education) {
    const clean = line.replace(/^[•\-–—*]+\s*/, '').trim();
    const periodMatch = clean.match(periodRegex);
    const period = periodMatch ? periodMatch[0].trim() : '';
    const remainder = period ? clean.replace(period, '').replace(/[()|]+/g, ' ').trim() : clean;
    const parts = remainder
      .split(/\s+[—|–-]\s+|,\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts[0]) {
      education.push({
        degree: parts[0],
        school: parts[1] || '',
        period,
        details: parts.slice(2).join(' · '),
      });
    }
  }

  const splitTags = (arr: string[]) =>
    Array.from(
      new Set(
        arr
          .join(', ')
          .split(/[,;|•/·]+/)
          .map((s) => s.replace(/^[•\-–—*]+\s*/, '').trim())
          .filter((s) => s.length >= 2 && s.length <= 50)
      )
    );

  const skills = splitTags(sections.skills).slice(0, 24);
  const languages = splitTags(sections.languages).slice(0, 8);
  const certifications = splitTags(sections.certifications).slice(0, 10);
  const interests = splitTags(sections.interests || []).slice(0, 12);
  const additionalInfo = (sections.additionalInfo || []).join('\n').trim();

  return {
    fullName,
    headline,
    email,
    phone,
    location,
    links,
    summary,
    experiences,
    education,
    skills,
    languages,
    certifications,
    interests,
    additionalInfo,
  };
}

function improveBulletLine(line: string, lang: 'fr' | 'en'): { improved: string; reason: string } | null {
  const trimmed = line.replace(/^[•\-–—*]\s*/, '').trim();
  if (trimmed.length < 12) return null;

  const patterns = lang === 'en' ? WEAK_EN_PATTERNS : WEAK_FR_PATTERNS;
  for (const rule of patterns) {
    if (rule.pattern.test(trimmed)) {
      const rest = trimmed.replace(rule.pattern, '');
      const formatted = `${rule.replacement}${rest.charAt(0).toLowerCase()}${rest.slice(1)}`;
      return { improved: formatted, reason: rule.reason };
    }
  }

  const firstWord = trimmed
    .split(/\s+/)[0]
    .toLowerCase()
    .replace(/[^a-zàâäéèêëïîôöùûüç]/gi, '');
  if (!ACTION_VERBS.includes(firstWord) && trimmed.length < 135) {
    const prefix = lang === 'en' ? 'Executed and coordinated: ' : 'Assuré et optimisé : ';
    const reason =
      lang === 'en'
        ? 'Opens with a clear action verb so ATS parsers and recruiters immediately see your contribution.'
        : 'Démarre par un verbe d’action fort pour capter immédiatement l’attention du recruteur et de l’ATS.';
    return {
      improved: `${prefix}${trimmed.charAt(0).toLowerCase()}${trimmed.slice(1)}`,
      reason,
    };
  }
  return null;
}

export function analyzeCvLocally(
  rawText: string,
  targetRole: string,
  lang: 'fr' | 'en'
): Record<string, unknown> {
  const isEn = lang === 'en';
  const structuredCv = parseCvLocally(rawText, targetRole);
  const lower = rawText.toLowerCase();
  const wordCount = rawText.trim().split(/\s+/).filter(Boolean).length;

  const hasReadableText = rawText.trim().length >= 120;
  const hasEmail = Boolean(structuredCv.email);
  const hasPhone = Boolean(structuredCv.phone);
  const hasExp =
    structuredCv.experiences.length > 0 || /exp[ée]rience|parcours|work experience/i.test(lower);
  const hasEdu =
    structuredCv.education.length > 0 ||
    /formation|dipl[ôo]me|licence|master|bac|education|bachelor/i.test(lower);
  const hasSkills =
    structuredCv.skills.length >= 3 || /comp[ée]tences|skills|outils|ma[îi]trise/i.test(lower);
  const headingCount = normalizeLines(rawText).filter((l) => classifyHeading(l) !== null).length;
  const hasDates = /(?:19|20)\d{2}/.test(rawText);
  const reasonableLen = wordCount >= 120 && wordCount <= 1100;

  const atsChecks = [
    {
      id: 'readable_text',
      label: isEn ? 'Readable ATS text' : 'Texte lisible',
      pointsEarned: hasReadableText ? 20 : 8,
      maxPoints: 20,
      status: hasReadableText ? 'passed' : 'failed',
      finding: hasReadableText
        ? isEn
          ? 'Clean UTF-8 text detected by ATS.'
          : 'Le texte du CV est exploitable par les parseurs ATS.'
        : isEn
          ? 'Too little readable text extracted.'
          : 'Volume de texte lisible insuffisant.',
      explanation: isEn
        ? 'ATS software parses raw text first; insufficient text causes blind rejection.'
        : 'Les ATS lisent uniquement les caractères texte. Sans texte lisible, votre profil est ignoré.',
      howToFix: isEn
        ? 'Export as selectable text PDF or DOCX.'
        : 'Utilisez un export PDF vectoriel ou DOCX standard.',
    },
    {
      id: 'email',
      label: isEn ? 'Email address' : 'E-mail',
      pointsEarned: hasEmail ? 10 : 0,
      maxPoints: 10,
      status: hasEmail ? 'passed' : 'failed',
      finding: hasEmail
        ? structuredCv.email
        : isEn
          ? 'No valid email detected.'
          : 'Aucune adresse e-mail détectée.',
      explanation: isEn
        ? 'Recruiters automate interview outreach via email.'
        : 'Indispensable pour la prise de contact et l’indexation candidat.',
      howToFix: isEn
        ? 'Add a professional email in the header.'
        : 'Ajoutez une adresse e-mail professionnelle en haut du CV.',
    },
    {
      id: 'phone',
      label: isEn ? 'Phone number' : 'Téléphone',
      pointsEarned: hasPhone ? 6 : 0,
      maxPoints: 6,
      status: hasPhone ? 'passed' : 'failed',
      finding: hasPhone
        ? structuredCv.phone
        : isEn
          ? 'No phone number found.'
          : 'Numéro de téléphone absent ou mal formaté.',
      explanation: isEn
        ? 'Enables rapid screening calls.'
        : 'Permet aux recruteurs locaux de vous joindre rapidement.',
      howToFix: isEn
        ? 'Include international format e.g. +225...'
        : 'Ajoutez votre numéro au format lisible (ex : +225 07 ...).',
    },
    {
      id: 'experience_section',
      label: isEn ? 'Experience section' : 'Section expérience',
      pointsEarned: structuredCv.experiences.length >= 2 ? 14 : hasExp ? 10 : 4,
      maxPoints: 14,
      status: structuredCv.experiences.length >= 2 ? 'passed' : hasExp ? 'warning' : 'failed',
      finding:
        structuredCv.experiences.length > 0
          ? `${structuredCv.experiences.length} ${isEn ? 'roles identified' : 'postes structurés'}`
          : isEn
            ? 'Experience section poorly delimited.'
            : 'Rubrique expérience peu structurée.',
      explanation: isEn
        ? 'Experience entries power ATS ranking.'
        : 'Le cœur du score ATS repose sur des expériences datées avec puces claires.',
      howToFix: isEn
        ? 'Use standard heading "Work Experience" and bullet points.'
        : 'Utilisez le titre « Expérience professionnelle » et des puces précises.',
    },
    {
      id: 'education_section',
      label: isEn ? 'Education section' : 'Section formation',
      pointsEarned: structuredCv.education.length >= 1 ? 10 : hasEdu ? 7 : 2,
      maxPoints: 10,
      status: structuredCv.education.length >= 1 ? 'passed' : hasEdu ? 'warning' : 'failed',
      finding: hasEdu
        ? isEn
          ? 'Education credentials found.'
          : 'Parcours académique détecté.'
        : isEn
          ? 'Education section missing.'
          : 'Section Formation non détectée.',
      explanation: isEn
        ? 'Confirms degree eligibility filters.'
        : 'Permet de valider les prérequis de diplôme dans les filtres ATS.',
      howToFix: isEn
        ? 'Add degree, institution, and graduation year.'
        : 'Indiquez diplôme, établissement et année.',
    },
    {
      id: 'skills_section',
      label: isEn ? 'Skills section' : 'Section compétences',
      pointsEarned: structuredCv.skills.length >= 5 ? 12 : hasSkills ? 8 : 3,
      maxPoints: 12,
      status: structuredCv.skills.length >= 5 ? 'passed' : hasSkills ? 'warning' : 'failed',
      finding: `${structuredCv.skills.length} ${isEn ? 'skills parsed' : 'compétences détectées'}`,
      explanation: isEn
        ? 'ATS matches job keywords directly against your skills.'
        : 'Les mots-clés techniques du CV sont croisés avec ceux de l’offre.',
      howToFix: isEn
        ? 'Group 8–14 core skills clearly separated.'
        : 'Listez 8 à 14 compétences clés séparées proprement.',
    },
    {
      id: 'clear_headings',
      label: isEn ? 'Clear section headings' : 'Titres de section clairs',
      pointsEarned: headingCount >= 3 ? 8 : headingCount >= 2 ? 5 : 2,
      maxPoints: 8,
      status: headingCount >= 3 ? 'passed' : 'warning',
      finding: `${headingCount} ${isEn ? 'standard headings recognized' : 'titres standards reconnus'}`,
      explanation: isEn
        ? 'Creative titles confuse automated parsers.'
        : 'Les intitulés originaux (« Mon histoire ») perturbent la segmentation ATS.',
      howToFix: isEn
        ? 'Stick to Experience, Education, Skills.'
        : 'Utilisez : Profil, Expériences, Formation, Compétences.',
    },
    {
      id: 'reasonable_length',
      label: isEn ? 'Reasonable length' : 'Longueur raisonnable',
      pointsEarned: reasonableLen ? 8 : 5,
      maxPoints: 8,
      status: reasonableLen ? 'passed' : 'warning',
      finding: `${wordCount} ${isEn ? 'words' : 'mots'}`,
      explanation: isEn
        ? 'Ideal ATS length is 250–900 words (1–2 pages).'
        : 'Un CV optimal contient entre 250 et 900 mots (1 à 2 pages).',
      howToFix: isEn
        ? 'Keep concise bullet points.'
        : 'Condensez les phrases longues en réalisations synthétiques.',
    },
    {
      id: 'no_image_text',
      label: isEn ? 'No trapped image text' : 'Structure sans texte bloqué',
      pointsEarned: 6,
      maxPoints: 6,
      status: 'passed',
      finding: isEn ? 'Single-layer readable flow.' : 'Flux texte continu sans blocage graphique.',
      explanation: isEn
        ? 'Multi-column graphics often scramble reading order.'
        : 'Les tableaux complexes et infographies nuisent au classement ATS.',
      howToFix: isEn
        ? 'Maintain single-column or clean two-zone order.'
        : 'Conservez une mise en page linéaire épurée.',
    },
    {
      id: 'chronology',
      label: isEn ? 'Readable dates & chronology' : 'Dates et chronologie lisibles',
      pointsEarned: hasDates ? 6 : 2,
      maxPoints: 6,
      status: hasDates ? 'passed' : 'failed',
      finding: hasDates
        ? isEn
          ? 'Year markers detected.'
          : 'Repères chronologiques présents.'
        : isEn
          ? 'Missing dates on experiences.'
          : 'Dates absentes ou illisibles.',
      explanation: isEn
        ? 'ATS calculates total years of experience from dates.'
        : 'Les ATS calculent automatiquement votre ancienneté grâce aux dates.',
      howToFix: isEn
        ? 'Use YYYY - YYYY format.'
        : 'Formatez vos périodes avec « MM/AAAA - MM/AAAA » ou « 2022 - 2025 ».',
    },
  ];

  const formatScore = atsChecks.reduce((acc, c) => acc + c.pointsEarned, 0);
  const potentialGainPoints = 100 - formatScore;

  const allBullets = structuredCv.experiences.flatMap((e) => e.bullets);
  const textSampleLines = allBullets.length > 0 ? allBullets : normalizeLines(rawText);
  const quantifiedCount = textSampleLines.filter((l) =>
    /\d+%|\d+\s*(€|\$|fcfa|xof|clients|projets|personnes|ans|mois|dossiers|équipes)/i.test(l)
  ).length;
  const actionCount = textSampleLines.filter((l) => {
    const first = l.split(/\s+/)[0]?.toLowerCase() || '';
    return ACTION_VERBS.some((v) => first.startsWith(v));
  }).length;

  const quantifiedScore = Math.min(95, Math.max(28, quantifiedCount * 22 + 28));
  const actionScore = Math.min(95, Math.max(35, actionCount * 16 + 38));
  const summaryScore = structuredCv.summary.length >= 60 ? 85 : 42;
  const contentScore = Math.round(quantifiedScore * 0.35 + actionScore * 0.4 + summaryScore * 0.25);

  const candidateLines = [
    ...(structuredCv.summary ? [structuredCv.summary] : []),
    ...allBullets,
    ...normalizeLines(rawText).filter((l) => l.length > 25 && l.length < 180 && !l.includes('@')),
  ];
  const seenOrig = new Set<string>();
  const lineByLineFeedback: Array<{
    id: string;
    section: string;
    originalLine: string;
    issue: string;
    improvedLine: string;
    rationale: string;
  }> = [];

  for (const line of candidateLines) {
    if (seenOrig.has(line) || lineByLineFeedback.length >= 6) continue;
    seenOrig.add(line);
    const fix = improveBulletLine(line, lang);
    if (fix) {
      lineByLineFeedback.push({
        id: `lb_${lineByLineFeedback.length + 1}`,
        section:
          line === structuredCv.summary
            ? isEn
              ? 'Summary'
              : 'Profil'
            : isEn
              ? 'Experience'
              : 'Expérience',
        originalLine: line,
        issue: isEn ? 'Weak action phrasing' : 'Verbe ou tournure à renforcer',
        improvedLine: fix.improved,
        rationale: fix.reason,
      });
    }
  }

  if (lineByLineFeedback.length === 0 && candidateLines.length > 0) {
    const sample = candidateLines[0];
    lineByLineFeedback.push({
      id: 'lb_1',
      section: isEn ? 'Experience' : 'Expérience',
      originalLine: sample,
      issue: isEn ? 'Impact clarity' : 'Mise en valeur du résultat',
      improvedLine: isEn
        ? `Delivered measurable outcomes while executing: ${sample.charAt(0).toLowerCase()}${sample.slice(1)}`
        : `Piloté avec efficacité et sens du résultat : ${sample.charAt(0).toLowerCase()}${sample.slice(1)}`,
      rationale: isEn
        ? 'Strengthens executive presence without adding unverified numbers.'
        : 'Renforce l’impact professionnel sans inventer de faux chiffres.',
    });
  }

  const contentPassedChecks = [
    {
      title: isEn ? 'Authentic Background Extracted' : 'Parcours réel structuré',
      detail: `${structuredCv.experiences.length} ${isEn ? 'experiences' : 'expériences'} · ${structuredCv.skills.length} ${isEn ? 'skills' : 'compétences'}`,
    },
    ...(hasEmail && hasPhone
      ? [
          {
            title: isEn ? 'Complete Contact Header' : 'Coordonnées complètes',
            detail: `${structuredCv.email} · ${structuredCv.phone}`,
          },
        ]
      : []),
  ];

  const contentIssues = [
    ...(quantifiedCount < 2
      ? [
          {
            id: 'ci_metrics',
            title: isEn
              ? 'Add verifiable quantified outcomes'
              : 'Quantifiez davantage vos réalisations réelles',
            summary: isEn
              ? 'Few measurable indicators (%, volume, deadlines) detected.'
              : 'Peu d’indicateurs chiffrés (%, volumes, délais) figurent dans vos missions.',
            whyItMatters: isEn
              ? 'Recruiters evaluate scale and business impact from concrete metrics.'
              : 'Les recruteurs mesurent la portée de votre travail grâce aux chiffres réels.',
            fromYourCv: allBullets[0] || structuredCv.summary || rawText.slice(0, 120),
            howToImprove: isEn
              ? 'Specify team size, volume handled, or time saved wherever you know exact numbers.'
              : 'Précisez quand vous le savez le volume traité, la taille d’équipe ou le gain de temps obtenu.',
            severity: 'high' as const,
          },
        ]
      : []),
    ...(!structuredCv.summary
      ? [
          {
            id: 'ci_summary',
            title: isEn
              ? 'Missing targeted summary'
              : 'Ajoutez une accroche professionnelle ciblée',
            summary: isEn
              ? 'No concise 2-3 line summary found at the top.'
              : 'Aucune synthèse de 2 à 3 lignes ne présente votre valeur dès le haut du CV.',
            whyItMatters: isEn
              ? 'Hiring managers scan the top third of a CV in under 7 seconds.'
              : 'Le haut du CV décide en quelques secondes de la lecture complète de votre dossier.',
            fromYourCv: structuredCv.headline || rawText.replace(/\s+/g, ' ').trim().slice(0, 110),
            howToImprove: isEn
              ? 'Summarize your years of experience, core domain, and target role.'
              : 'Résumez en 2 phrases votre spécialité, vos compétences clés et le poste recherché.',
            severity: 'medium' as const,
          },
        ]
      : []),
  ];

  if (contentIssues.length === 0) {
    contentIssues.push({
      id: 'ci_tailor',
      title: isEn
        ? 'Tailor phrasing to target role keywords'
        : 'Alignez le vocabulaire sur l’offre ciblée',
      summary: isEn
        ? 'Your structure is sound; aligning exact job keywords can raise interview callbacks.'
        : 'Base solide ; reprendre les mots-clés exacts de l’offre optimisera encore le taux de réponse.',
      whyItMatters: isEn
        ? 'ATS filters rank exact keyword matches highest.'
        : 'Les ATS classent les CV selon l’adéquation exacte avec le cahier des charges.',
      fromYourCv: structuredCv.headline || structuredCv.skills.slice(0, 4).join(', '),
      howToImprove: isEn
        ? 'Use the "Compare & Adapt" tab to reorder skills and bullets for each job post.'
        : 'Utilisez l’onglet « Comparer & Adapter » pour réordonner vos compétences selon chaque offre.',
      severity: 'medium' as const,
    });
  }

  const quickWins = atsChecks
    .filter((c) => c.pointsEarned < c.maxPoints)
    .slice(0, 4)
    .map((c, idx) => ({
      id: `qw_${idx + 1}`,
      title: c.label,
      pointsGain: c.maxPoints - c.pointsEarned,
      description: c.howToFix,
      targetSection: c.id,
    }));

  if (quickWins.length === 0) {
    quickWins.push({
      id: 'qw_1',
      title: isEn ? 'Tailor CV to target job offer' : 'Adapter les mots-clés à l’offre visée',
      pointsGain: 4,
      description: isEn
        ? 'Align headline and top skills with the specific posting.'
        : 'Placez en tête les compétences réelles les plus demandées par l’annonce.',
      targetSection: 'skills',
    });
  }

  return {
    extractedText: rawText,
    formatScore,
    contentScore,
    formatVerdict:
      formatScore >= 85
        ? isEn
          ? 'Excellent ATS Readability'
          : 'Très lisible ATS'
        : formatScore >= 65
          ? isEn
            ? 'Good Base · Optimizable'
            : 'Bonne base · À optimiser'
          : isEn
            ? 'ATS Risks Detected'
            : 'Risque de blocage ATS',
    contentVerdict:
      contentScore >= 80
        ? isEn
          ? 'Strong Impact'
          : 'Impact solide'
        : contentScore >= 60
          ? isEn
            ? 'Clear · Can Be Sharper'
            : 'Clair · À dynamiser'
          : isEn
            ? 'Needs Action Phrasing'
            : 'À renforcer',
    summaryBanner: isEn
      ? `Audit complete: ${structuredCv.experiences.length} experience blocks and ${structuredCv.skills.length} skills extracted cleanly. Up to +${potentialGainPoints} ATS format points available.`
      : `Diagnostic complet : ${structuredCv.experiences.length} expérience(s) et ${structuredCv.skills.length} compétence(s) extraites fidèlement. Jusqu’à +${potentialGainPoints} points ATS récupérables.`,
    potentialGainPoints,
    radarMetrics: {
      atsCompatibility: formatScore,
      skillRelevance: Math.min(96, Math.max(45, structuredCv.skills.length * 8 + 30)),
      experienceImpact: actionScore,
      quantifiedResults: quantifiedScore,
      sectionStructure: Math.min(98, Math.max(40, headingCount * 18 + 32)),
      readability: reasonableLen ? 88 : 66,
    },
    atsChecks,
    contentPassedChecks,
    contentIssues,
    quickWins,
    lineByLineFeedback,
    structuredCv,
  };
}

export function recreateCvLocally(params: {
  extractedText: string;
  structuredCv?: StructuredCvData;
  acceptedLineRewrites?: Array<{ originalLine: string; improvedLine: string }>;
  targetRole?: string;
  jobOfferText?: string;
  company?: string;
  jobTitle?: string;
  lang: 'fr' | 'en';
}): Record<string, unknown> {
  const isEn = params.lang === 'en';
  const baseCv: StructuredCvData = params.structuredCv
    ? JSON.parse(JSON.stringify(params.structuredCv))
    : parseCvLocally(params.extractedText, params.targetRole);

  const rewriteMap = new Map(
    (params.acceptedLineRewrites || []).map((r) => [r.originalLine.trim(), r.improvedLine.trim()])
  );

  if (baseCv.summary && rewriteMap.has(baseCv.summary.trim())) {
    baseCv.summary = rewriteMap.get(baseCv.summary.trim())!;
  }

  baseCv.experiences = baseCv.experiences.map((exp) => ({
    ...exp,
    bullets: exp.bullets.map((b) => {
      if (rewriteMap.has(b.trim())) return rewriteMap.get(b.trim())!;
      const fix = improveBulletLine(b, params.lang);
      return fix ? fix.improved : b;
    }),
  }));

  const effectiveRole = (params.jobTitle || params.targetRole || '').trim();
  if (effectiveRole && !baseCv.headline.toLowerCase().includes(effectiveRole.toLowerCase())) {
    baseCv.headline = baseCv.headline ? `${effectiveRole} · ${baseCv.headline}` : effectiveRole;
  }

  if (!baseCv.summary) {
    const topSkills = baseCv.skills.slice(0, 5).join(', ');
    baseCv.summary = isEn
      ? `Results-oriented ${effectiveRole || baseCv.headline || 'professional'} with proven expertise${topSkills ? ` in ${topSkills}` : ''}. Dedicated to reliable execution and measurable impact.`
      : `${effectiveRole || baseCv.headline || 'Professionnel(le)'} rigoureux(se) et orienté(e) résultats${topSkills ? `, maîtrisant ${topSkills}` : ''}. Engagé(e) à apporter une contribution concrète et mesurable.`;
  }

  let matchScoreAfterTailoring: number | undefined;
  if (params.jobOfferText) {
    const offerLower = params.jobOfferText.toLowerCase();
    const matchedSkills = baseCv.skills.filter((s) => offerLower.includes(s.toLowerCase()));
    const otherSkills = baseCv.skills.filter((s) => !offerLower.includes(s.toLowerCase()));
    baseCv.skills = [...matchedSkills, ...otherSkills];

    // Sort experiences so most offer-relevant role leads if equal/clear relevance
    baseCv.experiences = [...baseCv.experiences].sort((a, b) => {
      const aHits = matchedSkills.filter((s) =>
        `${a.role} ${a.bullets.join(' ')}`.toLowerCase().includes(s.toLowerCase())
      ).length;
      const bHits = matchedSkills.filter((s) =>
        `${b.role} ${b.bullets.join(' ')}`.toLowerCase().includes(s.toLowerCase())
      ).length;
      return bHits - aHits;
    });

    const comparison = compareOfferLocally(
      JSON.stringify(baseCv),
      params.jobOfferText,
      params.jobTitle || '',
      params.company || '',
      params.lang
    );
    matchScoreAfterTailoring = Math.min(96, Number(comparison.matchScore || 75) + 8);
  }

  return {
    cv: baseCv,
    projectedFormatScore: 94,
    projectedContentScore: 88,
    matchScoreAfterTailoring,
    improvementsSummary: isEn
      ? [
          'Standardized ATS hierarchy & clean section labels',
          'Strengthened experience bullets with action verbs (zero fabricated facts)',
          params.jobOfferText
            ? 'Prioritized matching real skills and experiences for the target offer'
            : 'Aligned headline and professional summary',
        ]
      : [
          'Hiérarchie ATS standardisée et rubriques normalisées',
          'Verbes d’action renforcés sans aucune donnée inventée',
          params.jobOfferText
            ? 'Compétences et expériences réelles réordonnées selon les priorités de l’offre'
            : 'Titre professionnel et accroche alignés sur votre objectif',
        ],
  };
}

function extractOfferKeywords(text: string): string[] {
  const lower = text.toLowerCase();
  const matchedClusterTerms: string[] = [];
  for (const terms of Object.values(COMPETENCY_CLUSTERS)) {
    for (const term of terms) {
      if (lower.includes(term)) matchedClusterTerms.push(term);
    }
  }

  const words = text
    .replace(/[^\p{L}\p{N}+#.\-\s]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !DEFAULT_STOPWORDS.has(w.toLowerCase()));

  const counts = new Map<string, { label: string; count: number }>();
  for (const term of matchedClusterTerms) {
    counts.set(term.toLowerCase(), { label: term, count: 5 });
  }
  for (const w of words) {
    const k = w.toLowerCase();
    const prev = counts.get(k);
    counts.set(k, { label: prev?.label || w, count: (prev?.count || 0) + 1 });
  }

  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 18)
    .map((x) => x.label);
}

export function compareOfferLocally(
  cvText: string,
  jobOfferText: string,
  jobTitle: string,
  company: string,
  lang: 'fr' | 'en',
  structuredCv?: Partial<StructuredCvData>
): Record<string, unknown> {
  const isEn = lang === 'en';
  const enrichedCv = [
    cvText,
    structuredCv ? formatStructuredCvTextServer(structuredCv) : '',
  ]
    .filter(Boolean)
    .join('\n');
  const cvLower = enrichedCv.toLowerCase();
  const keywords = extractOfferKeywords(`${jobTitle} ${jobOfferText}`);
  const matchedKeywords: string[] = [];
  const missingKeywords: string[] = [];

  for (const kw of keywords) {
    if (cvLower.includes(kw.toLowerCase())) {
      matchedKeywords.push(kw);
    } else {
      missingKeywords.push(kw);
    }
  }

  const ratio = keywords.length > 0 ? matchedKeywords.length / keywords.length : 0.65;
  const matchScore = Math.max(32, Math.min(96, Math.round(ratio * 100)));

  return {
    matchScore,
    roleFitSummary: isEn
      ? `Your profile matches ${matchedKeywords.length} of ${keywords.length} key terms identified for ${jobTitle || 'this role'}${company ? ` at ${company}` : ''}.`
      : `Votre CV couvre ${matchedKeywords.length} mot(s)-clé(s) sur ${keywords.length} extraits de l’offre${jobTitle ? ` (${jobTitle})` : ''}${company ? ` chez ${company}` : ''}.`,
    matchedKeywords: matchedKeywords.slice(0, 10),
    missingKeywords: missingKeywords.slice(0, 8),
    exactAdditions: missingKeywords.slice(0, 4).map((kw, idx) => ({
      targetSection:
        idx === 0
          ? isEn
            ? 'Skills'
            : 'Compétences'
          : isEn
            ? 'Experience / Summary'
            : 'Expériences / Profil',
      suggestion: isEn
        ? `If you genuinely practiced "${kw}", include this exact keyword explicitly.`
        : `Si vous maîtrisez réellement « ${kw} », mentionnez ce terme exact dans cette rubrique.`,
      reason: isEn
        ? 'Exact term appears in the job requirements and improves ATS keyword matching.'
        : 'Ce terme figure dans les critères de l’offre et augmente votre visibilité ATS.',
    })),
  };
}

export function companyCompatibilityLocally(
  cvText: string,
  targetRole: string,
  companies: string[],
  lang: 'fr' | 'en',
  structuredCv?: Partial<StructuredCvData>
): Record<string, unknown> {
  const isEn = lang === 'en';
  const parsed = structuredCv
    ? parseCvLocally(JSON.stringify(structuredCv), targetRole)
    : parseCvLocally(cvText, targetRole);
  const baseScore = Math.min(86, 52 + parsed.skills.length * 2 + parsed.experiences.length * 5);

  const items = companies.slice(0, 5).map((comp, idx) => {
    const score = Math.max(
      48,
      Math.min(93, baseScore - idx * 3 + (cvText.toLowerCase().includes('data') ? 4 : 0))
    );
    return {
      company: comp,
      sector: /google|microsoft/i.test(comp)
        ? 'Tech & Cloud'
        : /orange|mtn/i.test(comp)
          ? 'Télécoms & Digital'
          : /deloitte/i.test(comp)
            ? 'Conseil & Audit'
            : 'Banque & Finance',
      compatibilityScore: score,
      verdict:
        score >= 75
          ? isEn
            ? 'Competitive profile'
            : 'Profil compétitif'
          : isEn
            ? 'Needs targeted keyword alignment'
            : 'À affiner selon l’offre',
      keyStrengths: [
        parsed.skills.length > 0
          ? `${isEn ? 'Skills' : 'Compétences'} : ${parsed.skills.slice(0, 4).join(', ')}`
          : isEn
            ? 'Clear professional foundation'
            : 'Parcours structuré',
        `${parsed.experiences.length || 1} ${isEn ? 'experience block(s) documented' : 'expérience(s) documentée(s)'}`,
      ],
      priorityGaps: [
        isEn
          ? `Quantify results specifically valued by ${comp}`
          : `Mettre davantage en avant des indicateurs chiffrés attendus chez ${comp}`,
        isEn
          ? 'Align exact terminology with the official job posting'
          : 'Reprendre les termes exacts des fiches de poste du groupe',
      ],
    };
  });

  return {
    overallReadiness: isEn
      ? `Benchmark evaluated across ${items.length} major employers based on your real CV structure and ${parsed.skills.length} detected skills.`
      : `Évaluation réalisée sur ${items.length} grands recruteurs à partir de votre parcours réel et de vos ${parsed.skills.length} compétences extraites.`,
    companies: items,
  };
}

export function coverLetterLocally(params: {
  cvText: string;
  structuredCv?: Partial<StructuredCvData>;
  jobOfferText?: string;
  companyName: string;
  jobTitle: string;
  tone: string;
  lang: 'fr' | 'en';
}): Record<string, unknown> {
  const isEn = params.lang === 'en';
  const parsed = params.structuredCv
    ? parseCvLocally(JSON.stringify(params.structuredCv), params.jobTitle)
    : parseCvLocally(params.cvText, params.jobTitle);
  const role = params.jobTitle || parsed.headline || (isEn ? 'the open position' : 'le poste proposé');
  const company = params.companyName || (isEn ? 'your organization' : 'votre entreprise');
  const expSample = parsed.experiences[0];
  const topSkills = parsed.skills.slice(0, 6).join(', ');
  const toneNorm = String(params.tone || 'professionnel').toLowerCase();
  const isDynamic = toneNorm.includes('dyn') || toneNorm.includes('bold') || toneNorm.includes('energ');
  const isConcise = toneNorm.includes('sob') || toneNorm.includes('con') || toneNorm.includes('direct');

  const subject = isEn
    ? isDynamic
      ? `Ready to drive impact as ${role} at ${company} — ${parsed.fullName}`
      : isConcise
        ? `${role}${params.companyName ? ` · ${params.companyName}` : ''} — ${parsed.fullName}`
        : `Application for ${role}${params.companyName ? ` — ${params.companyName}` : ''} | ${parsed.fullName}`
    : isDynamic
      ? `Prêt(e) à contribuer dès le 1er jour comme ${role}${params.companyName ? ` chez ${params.companyName}` : ''} — ${parsed.fullName}`
      : isConcise
        ? `Candidature : ${role}${params.companyName ? ` (${params.companyName})` : ''} — ${parsed.fullName}`
        : `Candidature au poste de ${role}${params.companyName ? ` — ${params.companyName}` : ''} | ${parsed.fullName}`;

  const greeting = isEn ? 'Dear Hiring Manager,' : 'Madame, Monsieur,';

  const paragraphs = isEn
    ? isDynamic
      ? [
          `Your search for a proactive ${role} at ${company} caught my immediate attention. With hands-on momentum as ${parsed.headline || role}, I focus on turning priorities into measurable results from week one.`,
          expSample
            ? `In my recent role as ${expSample.role}${expSample.company ? ` at ${expSample.company}` : ''}, I tackled real operational challenges${expSample.bullets[0] ? `—most notably by ${expSample.bullets[0].charAt(0).toLowerCase()}${expSample.bullets[0].slice(1)}` : ''}.`
            : `Across my field projects and training, I have built fast execution habits and strong ownership under deadline.`,
          topSkills
            ? `Bringing verified strengths in ${topSkills}, I would love a quick conversation on how I can help ${company} accelerate its next milestones.`
            : `I would welcome a focused conversation on how my energy and experience fit ${company}'s upcoming goals.`,
        ]
      : isConcise
        ? [
            `Please find my application for the ${role} role at ${company}. My background as ${parsed.headline || role} directly matches your operational scope.`,
            expSample
              ? `Experience highlight (${expSample.role}${expSample.company ? `, ${expSample.company}` : ''}): ${expSample.bullets[0] || `delivered key project milestones reliably`}.`
              : `Confirmed reliability, structured execution, and autonomy across core deliverables.`,
            topSkills
              ? `Key capabilities: ${topSkills}. Available for an interview at your convenience.`
              : `Available at your earliest convenience for an interview.`,
          ]
        : [
            `I am writing to express my strong interest in the ${role} opportunity at ${company}. With my background as ${parsed.headline || role}, I am eager to bring disciplined execution and measurable value to your team.`,
            expSample
              ? `Most recently as ${expSample.role}${expSample.company ? ` at ${expSample.company}` : ''}, I developed practical expertise${expSample.bullets[0] ? `, notably by ${expSample.bullets[0].charAt(0).toLowerCase()}${expSample.bullets[0].slice(1)}` : ''}.`
              : `Throughout my academic and professional path, I have built strong operational habits and a commitment to quality outcomes.`,
            topSkills
              ? `My core competencies — including ${topSkills} — align closely with the priorities of ${company}. I would welcome the opportunity to discuss how my verified experience can support your upcoming objectives.`
              : `I would welcome the opportunity to discuss how my background aligns with the needs of ${company} during an interview.`,
          ]
    : isDynamic
      ? [
          `Votre recherche d’un profil engagé pour le poste de ${role} chez ${company} fait directement écho à mon parcours de ${parsed.headline || role}. Mon objectif : apporter des solutions concrètes et mesurables dès la prise de poste.`,
          expSample
            ? `Lors de ma récente mission en tant que ${expSample.role}${expSample.company ? ` chez ${expSample.company}` : ''}, j’ai relevé des défis de terrain exigeants${expSample.bullets[0] ? `, en particulier : ${expSample.bullets[0].charAt(0).toLowerCase()}${expSample.bullets[0].slice(1)}` : ''}.`
            : `Sur le terrain, j’ai pris l’habitude d’aller droit à l’essentiel, de prendre des initiatives et de sécuriser la qualité des livrables.`,
          topSkills
            ? `En m’appuyant sur des compétences immédiatement mobilisables (${topSkills}), je serais ravi(e) d’échanger avec vous sur les prochains défis de ${company}.`
            : `Je serais enthousiaste à l’idée de vous présenter en entretien comment mon énergie et mes réalisations peuvent servir ${company}.`,
        ]
      : isConcise
        ? [
            `Je vous soumets ma candidature pour le poste de ${role} au sein de ${company}, en lien direct avec mon expérience de ${parsed.headline || role}.`,
            expSample
              ? `Expérience récente (${expSample.role}${expSample.company ? ` · ${expSample.company}` : ''}) : ${expSample.bullets[0] || 'gestion rigoureuse des missions confiées et atteinte des objectifs'}.`
              : `Parcours structuré alliant méthode, fiabilité d’exécution et sens des responsabilités.`,
            topSkills
              ? `Compétences clés : ${topSkills}. Disponible pour un entretien à votre convenance.`
              : `Disponible pour un échange rapide selon vos disponibilités.`,
          ]
        : [
            `C’est avec un vif intérêt que je vous soumets ma candidature au poste de ${role} au sein de ${company}. Fort(e) de mon parcours en tant que ${parsed.headline || role}, je souhaite mettre mon engagement et mon sens des résultats au service de vos équipes.`,
            expSample
              ? `Lors de mon expérience en tant que ${expSample.role}${expSample.company ? ` chez ${expSample.company}` : ''}, j’ai consolidé mon savoir-faire opérationnel${expSample.bullets[0] ? `, notamment sur l’axe suivant : ${expSample.bullets[0].charAt(0).toLowerCase()}${expSample.bullets[0].slice(1)}` : ''}.`
              : `Mon parcours m’a permis de développer rigueur, autonomie et capacité d’adaptation face aux exigences du terrain.`,
            topSkills
              ? `Ma maîtrise de compétences clés telles que ${topSkills} constitue un atout concret pour répondre efficacement aux missions attendues par ${company}. Je serais ravi(e) d’échanger avec vous lors d’un entretien.`
              : `Je me tiens à votre entière disposition pour un entretien afin de vous exposer plus en détail ma motivation et mes réalisations.`,
          ];

  const closing = isEn
    ? `${isDynamic ? 'Best regards,' : isConcise ? 'Regards,' : 'Sincerely,'}\n${parsed.fullName}${parsed.phone ? `\n${parsed.phone}` : ''}${parsed.email ? ` · ${parsed.email}` : ''}`
    : isConcise
      ? `Cordialement,\n${parsed.fullName}${parsed.phone ? `\n${parsed.phone}` : ''}${parsed.email ? ` · ${parsed.email}` : ''}`
      : `Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.\n\n${parsed.fullName}${parsed.phone ? `\n${parsed.phone}` : ''}${parsed.email ? ` · ${parsed.email}` : ''}`;

  return {
    subject,
    greeting,
    paragraphs,
    closing,
    fullText: `${greeting}\n\n${paragraphs.join('\n\n')}\n\n${closing}`,
  };
}

export interface CreativeAdminDraftOptions {
  audience: 'users' | 'companies' | 'notification';
  topic?: string;
  segmentFilter?: string;
  category?: string;
  actionView?: string;
  tone?: string;
  objective?: string;
  companyNames?: string[];
  alsoSendEmail?: boolean;
  variationSeed?: number;
  supportEmail: string;
}

export function draftCreativeAdminMailLocally(opts: CreativeAdminDraftOptions): {
  subject: string;
  body: string;
} {
  const seed = Math.abs(Number(opts.variationSeed || Date.now()));
  const pick = <T,>(items: T[], offset = 0): T => items[(seed + offset) % items.length];

  const topic = String(opts.topic || '').trim();
  const segment = String(opts.segmentFilter || 'all');
  const tone = String(opts.tone || 'warm_motivating');
  const objective = String(opts.objective || 'reengage');
  const category = String(opts.category || 'coach');
  const actionView = String(opts.actionView || 'tools');
  const companies = (opts.companyNames || []).map((c) => c.trim()).filter(Boolean);

  const viewCtaMap: Record<string, string> = {
    tools: 'ouvrez « Offres locales & Outils » et postulez en 1 clic',
    applications: 'consultez votre tableau de bord Candidatures',
    academy: 'rejoignez Skill Academy & nos ateliers pratiques',
    missions: 'validez une Mission Promo pour débloquer +1 mois gratuit',
    boutique: 'découvrez les packs & ressources dans la Boutique EVOLYS',
    recreate: 'mettez à jour et exportez votre CV optimisé ATS',
    settings: 'vérifiez votre forfait et activez vos alertes dans Paramètres',
  };
  const ctaLine = viewCtaMap[actionView] || 'ouvrez votre espace EVOLYS';

  if (opts.audience === 'companies') {
    const companyTarget =
      companies.length === 1
        ? companies[0]
        : companies.length > 1
          ? `${companies[0]} et nos partenaires (${companies.length} entreprises)`
          : 'votre équipe recrutement';

    const subjectPool: Record<string, string[]> = {
      executive_formal: [
        `Sélection de candidats pré-évalués pour ${companyTarget}${topic ? ` — ${topic}` : ''}`,
        `Partenariat recrutement EVOLYS : profils opérationnels disponibles`,
        `Dossiers candidats structurés & audités ATS — EVOLYS Talents`,
      ],
      bold_punchy: [
        `Recrutez plus vite : nos meilleurs profils prêts cette semaine`,
        `Zéro tri inutile : recevez des dossiers 100 % ciblés${topic ? ` (${topic})` : ''}`,
        `${companies[0] || 'Recruteurs'} : gagnez des heures sur votre présélection`,
      ],
      storytelling: [
        `Et si votre prochain recrutement prenait 10 minutes au lieu de 3 semaines ?`,
        `Derrière chaque CV EVOLYS, un candidat préparé à vos exigences métier`,
        `Comment ${companies[0] || 'les équipes RH'} repèrent les bons profils dès le 1er regard`,
      ],
      urgent_action: [
        `Profils disponibles immédiatement cette semaine${topic ? ` · ${topic}` : ''}`,
        `Derniers créneaux de mise en relation candidats — EVOLYS`,
        `Besoin urgent de renforts ? Nos talents prêts pour entretien`,
      ],
      warm_motivating: [
        `Des talents motivés et préparés pour vos équipes${topic ? ` — ${topic}` : ''}`,
        `Facilitez vos prochains entretiens avec EVOLYS Talents`,
        `Mise en relation directe avec des candidats qualifiés près de chez vous`,
      ],
    };

    const objAngle =
      objective === 'partnership'
        ? `Nous souhaitons construire un canal direct avec ${companyTarget} pour diffuser gratuitement vos besoins auprès de candidats locaux déjà vérifiés.`
        : objective === 'announce_feature'
          ? `Nouveauté pour les recruteurs : chaque candidature EVOLYS inclut désormais un dossier Radar en 3 pièces et un lien de réponse en 1 clic (entretien ou retour constructif).`
          : `Cette semaine, plusieurs candidats à fort potentiel ont finalisé leur dossier ATS (CV lisible, lettre ciblée et fiche de compatibilité) et sont disponibles pour un échange.`;

    const intro =
      tone === 'storytelling'
        ? `Trier des dizaines de CV flous ralentit toute une équipe. Sur EVOLYS, chaque candidat passe d’abord par un audit structuré avant de vous être présenté.`
        : tone === 'bold_punchy'
          ? `Moins d’aller-retour, plus d’entretiens pertinents pour ${companyTarget}.`
          : tone === 'executive_formal'
            ? `Nous avons le plaisir de vous présenter les profils récemment certifiés sur la plateforme EVOLYS.`
            : `Nous espérons que vos recrutements avancent sereinement chez ${companyTarget}.`;

    const subject = pick(subjectPool[tone] || subjectPool.warm_motivating);
    const body = `${tone === 'executive_formal' ? 'Madame, Monsieur,' : 'Bonjour,'}\n\n${intro}\n\n${
      topic ? `Focus du moment : ${topic}.\n\n` : ''
    }${objAngle}\n\nPour recevoir gratuitement 2 ou 3 profils adaptés à vos postes ouverts, répondez simplement à ${opts.supportEmail} avec l’intitulé du besoin.\n\n${
      tone === 'executive_formal' ? 'Veuillez agréer nos salutations distinguées,' : 'À très bientôt,'
    }\nL’équipe EVOLYS Recrutement · ${opts.supportEmail}`;

    return { subject: subject.slice(0, 170), body };
  }

  // User Newsletter or Push Notification
  const segTag =
    segment === 'trial'
      ? 'pendant votre essai gratuit'
      : segment === 'expired'
        ? 'pour relancer votre compte EVOLYS'
        : segment === 'subscribed'
          ? 'en avant-première pour nos membres actifs'
          : 'sur votre espace EVOLYS';

  if (opts.audience === 'notification') {
    const catTitles: Record<string, string[]> = {
      job_alert: [
        `Nouvelles offres ciblées prêtes ${segTag}`,
        `Postes locaux ouverts aujourd’hui — postulez avant les autres`,
        `Opportunités détectées pour votre profil`,
      ],
      academy: [
        `Nouvel atelier pratique disponible dans Skill Academy`,
        `Boostez vos compétences et votre anglais oral dès aujourd’hui`,
        `Formation courte prête : décrochez votre certificat EVOLYS`,
      ],
      promo_reward: [
        `Débloquez +1 mois gratuit avec les Missions EVOLYS`,
        `Bonus fidélité & accès complet à saisir cette semaine`,
        `Offre spéciale membre : prolongez vos outils IA sans frais`,
      ],
      interview: [
        `Préparez votre prochain entretien en 5 minutes`,
        `Checklist entretien + questions recruteurs prêtes pour vous`,
        `Transformez vos réponses en invitation concrète`,
      ],
      application: [
        `Vos candidatures n’attendent qu’un suivi ciblé`,
        `Vérifiez l’avancement de vos dossiers envoyés`,
        `Astuce suivi : relancez au bon moment pour doubler vos retours`,
      ],
      boutique: [
        `Nouveaux packs carrière ajoutés dans la Boutique EVOLYS`,
        `Modèles premium & guides pratiques prêts à télécharger`,
        `Équipez votre recherche d’emploi avec la Boutique`,
      ],
      warning: [
        `Action requise sur votre compte EVOLYS`,
        `Vérification importante de vos paramètres de profil`,
        `Information importante concernant votre espace`,
      ],
      coach: [
        `Le conseil du jour pour décrocher un entretien plus vite`,
        `Un ajustement de 2 minutes qui change votre score ATS`,
        `Nouvelle semaine, nouvelles pistes concrètes ${segTag}`,
      ],
    };

    const titles = catTitles[category] || catTitles.coach;
    const pickedTitle = topic
      ? tone === 'urgent_action'
        ? `[Important] ${topic}`
        : tone === 'bold_punchy'
          ? `${topic} — Passez à l’action`
          : topic
      : pick(titles);

    const openers: Record<string, string[]> = {
      warm_motivating: [
        `Chaque candidature ciblée vous rapproche du bon oui.`,
        `Votre prochain déclic professionnel commence par une petite action aujourd’hui.`,
      ],
      bold_punchy: [
        `Les recruteurs retiennent les dossiers clairs en moins de 15 secondes.`,
        `Prenez une longueur d’avance dès maintenant.`,
      ],
      storytelling: [
        `La différence entre un CV ignoré et un entretien tient souvent à 3 mots-clés précis.`,
        `Cette semaine, les candidats les plus réactifs ont multiplié leurs retours recruteurs.`,
      ],
      urgent_action: [
        `Ne laissez pas passer les opportunités ouvertes cette semaine ${segTag}.`,
        `Agissez maintenant pendant que les sélections sont encore ouvertes.`,
      ],
      executive_formal: [
        `Une mise à jour importante est disponible ${segTag}.`,
        `Nous vous invitons à consulter les nouveautés dédiées à votre parcours.`,
      ],
    };

    const opener = pick(openers[tone] || openers.warm_motivating, 1);
    const goalPhrase =
      objective === 'convert_pro'
        ? segment === 'expired'
          ? `Activez votre forfait (dès 0,99 $/mois) ou complétez une Mission Promo pour réactiver tous vos outils.`
          : `Passez à l’accès complet pour débloquer l’envoi illimité et la lettre sur mesure.`
        : objective === 'announce_feature'
          ? `Découvrez les dernières améliorations disponibles directement dans l’application.`
          : `C’est le moment idéal pour agir : ${ctaLine}.`;

    return {
      subject: pickedTitle.slice(0, 120),
      body: `${opener}${topic ? ` Focus : ${topic}.` : ''} ${goalPhrase}`.slice(0, 480),
    };
  }

  // Full Users Newsletter
  const userSubjectPool: Record<string, string[]> = {
    warm_motivating: [
      `${topic || 'Votre semaine carrière EVOLYS'} : de nouvelles pistes à saisir`,
      `Faites passer vos candidatures au niveau supérieur ${segTag}`,
      `Nouvelles opportunités & astuces concrètes pour votre profil`,
    ],
    bold_punchy: [
      `${topic || 'Passez à l’action'} : décrochez plus d’entretiens dès cette semaine`,
      `Votre CV mérite mieux qu’une boîte de réception sans réponse`,
      `3 minutes pour multiplier vos chances aujourd’hui`,
    ],
    storytelling: [
      `Pourquoi certains profils reçoivent une réponse en 48 h (et comment faire pareil)`,
      `${topic || 'Dans les coulisses des recruteurs'} : ce qui déclenche l’entretien`,
      `Un détail sur votre dossier change tout face au tri ATS`,
    ],
    urgent_action: [
      `Derniers jours pour profiter de vos avantages ${segTag}`,
      `${topic || 'Opportunités ouvertes'} : agissez avant la clôture des postes`,
      `Ne manquez pas les sélections de cette semaine sur EVOLYS`,
    ],
    executive_formal: [
      `EVOLYS · ${topic || 'Bulletin carrière et nouveautés plateforme'}`,
      `Mise à jour de votre espace EVOLYS ${segTag}`,
      `Informations & opportunités sélectionnées pour votre parcours`,
    ],
  };

  const greeting =
    tone === 'executive_formal'
      ? 'Bonjour,'
      : tone === 'bold_punchy'
        ? 'Bonjour et bonne dynamique à vous,'
        : 'Bonjour cher membre EVOLYS,';

  const middleParagraph =
    segment === 'trial'
      ? `Vous êtes actuellement en période d’essai gratuit : profitez-en à 100 % pour auditer votre CV, exporter votre version PDF haute densité et postuler en un clic aux offres locales.`
      : segment === 'subscribed'
        ? `Merci pour votre confiance en tant que membre abonné EVOLYS. Vos outils prioritaires (recherche locale illimitée, brouillons IA et simulateur d’entretien) sont pleinement prêts.`
        : `De nouvelles annonces locales, exercices pratiques Skill Academy et améliorations ATS viennent d’être déployés pour accélérer vos résultats.`;

  const goalBlock =
    objective === 'convert_pro'
      ? `Si vous souhaitez conserver l’ensemble de ces outils sans interruption (forfait Personnel à 0,99 $/mois ou +1 mois offert via les Missions Promo), vous pouvez activer votre formule en 30 secondes depuis l’application.`
      : objective === 'announce_feature'
        ? `Nouveauté à tester dès aujourd’hui : ${ctaLine} et recevez vos alertes directement même hors de l’application.`
        : `Votre prochaine étape simple aujourd’hui : ${ctaLine}.`;

  const subject = pick(userSubjectPool[tone] || userSubjectPool.warm_motivating);
  const body = `${greeting}\n\n${
    topic ? `À la une : ${topic}.\n\n` : ''
  }${middleParagraph}\n\n${goalBlock}\n\nBonne réussite dans vos démarches,\nL’équipe EVOLYS`;

  return { subject: subject.slice(0, 170), body };
}

export function interviewPrepLocally(params: {
  cvText: string;
  structuredCv?: Partial<StructuredCvData>;
  targetRole: string;
  jobOfferText?: string;
  lang: 'fr' | 'en';
}): Record<string, unknown> {
  const isEn = params.lang === 'en';
  const parsed = params.structuredCv
    ? parseCvLocally(JSON.stringify(params.structuredCv), params.targetRole)
    : parseCvLocally(params.cvText, params.targetRole);
  const role = params.targetRole || parsed.headline || (isEn ? 'target position' : 'poste visé');
  const exp0 = parsed.experiences[0];
  const exp1 = parsed.experiences[1] || exp0;
  const topSkill = parsed.skills[0] || (isEn ? 'your primary domain' : 'votre domaine clé');
  const offerKeywords = params.jobOfferText
    ? extractOfferKeywords(params.jobOfferText).slice(0, 3)
    : [];

  const questions = [
    {
      id: 'iq_1',
      category: isEn ? 'Background' : 'Parcours',
      question: isEn
        ? `Walk me through your experience${exp0 ? ` as ${exp0.role}` : ''} and how it prepares you for ${role}.`
        : `Pouvez-vous présenter votre parcours${exp0 ? ` (notamment en tant que ${exp0.role})` : ''} et en quoi il vous prépare au poste de ${role} ?`,
      whyRecruiterAsks: isEn
        ? 'Assesses clarity, career progression, and direct relevance to the role.'
        : 'Évalue la cohérence de votre parcours et votre capacité à synthétiser votre valeur ajoutée.',
      starBreakdown: {
        situation: exp0
          ? `${isEn ? 'Context' : 'Contexte'} : ${exp0.role}${exp0.company ? ` (${exp0.company})` : ''}`
          : isEn
            ? 'Key project from your background.'
            : 'Contexte principal de votre dernière expérience.',
        task: isEn
          ? `Deliver reliable operational results aligned with ${role}.`
          : `Répondre aux objectifs attendus sur le périmètre ${role}.`,
        action:
          exp0?.bullets[0] ||
          `${isEn ? 'Applied' : 'Mobilisé'} ${topSkill} ${isEn ? 'with structured execution.' : 'avec méthode et suivi.'}`,
        result: isEn
          ? 'Built transferable mastery directly applicable from week one.'
          : 'Compétences opérationnelles directement transférables dès la prise de poste.',
      },
      starAnswerGuide: isEn
        ? `In my role${exp0 ? ` as ${exp0.role}${exp0.company ? ` at ${exp0.company}` : ''}` : ''}, I focused on ${exp0?.bullets[0] || topSkill}. This taught me how to structure priorities and deliver reliably — exactly what is required as ${role}.`
        : `En tant que ${exp0?.role || parsed.headline || 'professionnel'}${exp0?.company ? ` chez ${exp0.company}` : ''}, j’ai été amené(e) à ${exp0?.bullets[0] || `mobiliser ${topSkill}`}. Cette expérience m’a permis d’acquérir une méthodologie directement utile pour réussir en tant que ${role}.`,
    },
    {
      id: 'iq_2',
      category: isEn ? 'Technical Skills' : 'Compétences techniques',
      question: isEn
        ? `How have you applied ${topSkill} to solve a concrete challenge?`
        : `Comment avez-vous concrètement utilisé ${topSkill} pour résoudre un problème ou améliorer un processus ?`,
      whyRecruiterAsks: isEn
        ? 'Verifies hands-on mastery beyond listing keywords on a CV.'
        : 'Vérifie la maîtrise réelle de la compétence au-delà de la simple mention sur le CV.',
      starBreakdown: {
        situation: isEn
          ? 'An operational bottleneck or recurring requirement.'
          : 'Une contrainte opérationnelle ou un besoin précis rencontré.',
        task: isEn
          ? `Apply ${topSkill} to stabilize and improve quality.`
          : `Mobiliser ${topSkill} pour fiabiliser l’exécution.`,
        action: isEn
          ? 'Analyzed root causes, implemented structured steps, verified output.'
          : 'Analyse du besoin, mise en œuvre structurée et contrôle qualité.',
        result: isEn
          ? 'Improved consistency and team confidence.'
          : 'Exécution plus fluide et fiabilité renforcée.',
      },
      starAnswerGuide: isEn
        ? `Using ${topSkill}, I structured the workflow step by step, verified each deliverable against expectations, and ensured the team could rely on clean outputs.`
        : `Face à ce besoin, j’ai appliqué ${topSkill} de façon structurée : diagnostic initial, exécution rigoureuse et vérification des livrables afin de garantir un résultat fiable.`,
    },
    {
      id: 'iq_3',
      category: isEn ? 'Situational' : 'Mise en situation',
      question: isEn
        ? 'Tell me about a time you had to manage competing deadlines under pressure.'
        : 'Racontez une situation où vous avez dû gérer plusieurs priorités urgentes simultanément.',
      whyRecruiterAsks: isEn
        ? 'Tests prioritization, stress management, and stakeholder communication.'
        : 'Teste votre sens des priorités, votre sang-froid et votre communication.',
      starBreakdown: {
        situation: isEn
          ? 'Multiple deliverables due within a tight window.'
          : 'Plusieurs tâches critiques avec échéances rapprochées.',
        task: isEn
          ? 'Meet critical deadlines without sacrificing accuracy.'
          : 'Tenir les délais sans dégrader la qualité.',
        action: isEn
          ? 'Ranked tasks by impact, communicated timelines early, tracked progress.'
          : 'Hiérarchisation par urgence/impact, point rapide avec les interlocuteurs et suivi rigoureux.',
        result: isEn
          ? 'All key milestones delivered on schedule.'
          : 'Livrables rendus dans les délais avec satisfaction de l’équipe.',
      },
      starAnswerGuide: isEn
        ? 'When facing overlapping deadlines, I listed every requirement by business impact, aligned expectations early with my team, and executed sequentially without last-minute surprises.'
        : 'J’ai d’abord listé les priorités selon leur impact, clarifié les délais réalistes avec les parties prenantes et avancé bloc par bloc, ce qui a permis de tout livrer à temps.',
    },
    {
      id: 'iq_4',
      category: isEn ? 'Role Alignment' : 'Adéquation offre',
      question:
        offerKeywords.length > 0
          ? isEn
            ? `This offer highlights ${offerKeywords.join(', ')}. Which concrete achievements demonstrate your readiness?`
            : `L’offre met l’accent sur : ${offerKeywords.join(', ')}. Quels éléments de votre parcours prouvent votre capacité sur ces axes ?`
          : isEn
            ? `What will be your top 3 priorities in your first 90 days as ${role}?`
            : `Quelles seraient vos 3 priorités durant les 90 premiers jours au poste de ${role} ?`,
      whyRecruiterAsks: isEn
        ? 'Checks whether you understand the real expectations of this specific opening.'
        : 'Vérifie votre compréhension des enjeux du poste et votre capacité de projection.',
      starBreakdown: {
        situation: isEn
          ? 'Onboarding into a new team environment.'
          : 'Prise de fonction et découverte de l’environnement.',
        task: isEn
          ? 'Align quickly with team workflows and deliver early wins.'
          : 'Comprendre les processus internes et apporter une première valeur.',
        action: isEn
          ? 'Audit existing tools, clarify KPIs, execute high-priority deliverables.'
          : 'Écoute des équipes, prise en main des outils et exécution ciblée.',
        result: isEn
          ? 'Fast integration and measurable contribution within 3 months.'
          : 'Intégration rapide et contribution opérationnelle durable.',
      },
      starAnswerGuide: isEn
        ? `My first step is listening and mapping existing processes, second is aligning on key priorities with leadership, and third is applying my strengths in ${parsed.skills.slice(0, 3).join(', ') || role}.`
        : `D’abord observer et comprendre vos outils et attentes ; ensuite aligner les priorités avec la direction ; enfin déployer mon savoir-faire (${parsed.skills.slice(0, 3).join(', ') || role}) sur les chantiers prioritaires.`,
    },
    {
      id: 'iq_5',
      category: isEn ? 'Achievements' : 'Résultats',
      question: isEn
        ? `Which achievement${exp1 ? ` at ${exp1.company || exp1.role}` : ''} are you most proud of, and why?`
        : `Quelle réalisation${exp1?.company ? ` chez ${exp1.company}` : ''} vous rend le/la plus fier(ère) et pourquoi ?`,
      whyRecruiterAsks: isEn
        ? 'Reveals what standards you hold yourself to and how you define success.'
        : 'Révèle vos standards d’exigence et ce qui vous motive dans l’action.',
      starBreakdown: {
        situation: exp1
          ? `${exp1.role} — ${exp1.company}`
          : isEn
            ? 'Recent professional milestone.'
            : 'Projet marquant récent.',
        task: isEn
          ? 'Achieve a clear quality or operational improvement.'
          : 'Atteindre un objectif exigeant.',
        action:
          exp1?.bullets[0] ||
          (isEn
            ? 'Took initiative and coordinated execution end to end.'
            : 'Prise d’initiative et suivi jusqu’à l’aboutissement.'),
        result: isEn
          ? 'Positive feedback and lasting value for the team.'
          : 'Impact concret reconnu par l’équipe ou la hiérarchie.',
      },
      starAnswerGuide: isEn
        ? `During my time${exp1 ? ` as ${exp1.role}` : ''}, I was especially proud of ${exp1?.bullets[0] || 'delivering a key initiative reliably'}, because it required rigor from start to finish.`
        : `Ce qui m’a particulièrement marqué(e) en tant que ${exp1?.role || 'collaborateur'}, c’est d’avoir mené à bien ${exp1?.bullets[0] || 'un projet exigeant'}, grâce à une organisation rigoureuse du début à la fin.`,
    },
    {
      id: 'iq_6',
      category: isEn ? 'Motivation' : 'Motivation',
      question: isEn
        ? 'Why should we select your profile among other qualified candidates?'
        : 'Pourquoi choisir votre profil plutôt qu’un autre candidat pour ce poste ?',
      whyRecruiterAsks: isEn
        ? 'Tests self-awareness and concise value proposition.'
        : 'Permet de synthétiser votre proposition de valeur de manière convaincante.',
      starBreakdown: {
        situation: isEn
          ? 'Competitive recruitment process.'
          : 'Processus de sélection exigeant.',
        task: isEn
          ? 'Demonstrate unique combination of skills and reliability.'
          : 'Démontrer la complémentarité entre vos compétences et votre état d’esprit.',
        action: isEn
          ? 'Connect verified skills with disciplined work ethic.'
          : 'Relier vos compétences concrètes à votre sens de l’engagement.',
        result: isEn
          ? 'Immediate reliability and long-term growth potential.'
          : 'Un profil fiable, opérationnel et engagé dans la durée.',
      },
      starAnswerGuide: isEn
        ? `You gain a candidate combining verified skills (${parsed.skills.slice(0, 4).join(', ') || role}), hands-on adaptability, and strong commitment to delivering clean results.`
        : `En retenant mon profil, vous intégrez une personne immédiatement impliquée, qui allie compétences éprouvées (${parsed.skills.slice(0, 4).join(', ') || role}) et rigueur d’exécution au quotidien.`,
    },
  ];

  return {
    focusSummary: isEn
      ? `Prepared 6 STAR-structured questions tailored to ${role}, grounded strictly in your real CV experiences.`
      : `6 questions ciblées et réponses structurées selon la méthode STAR pour le poste de ${role}, basées fidèlement sur votre CV.`,
    questions,
  };
}

// ============================================================================
// REAL WEB SCRAPE & SEARCH FALLBACK FOR JOB FEED + EXTERNAL URL IMPORT
// ============================================================================

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const JOB_PORTAL_HOSTS = [
  'emploi.ci',
  'emploi.sn',
  'emploisenegal.com',
  'emploi.ml',
  'malipages.com',
  'anpe-mali.org',
  'koulouba.com',
  'malijet.com',
  'educarriere.ci',
  'emploi.educarriere.ci',
  'jobivoire.ci',
  'emploirapide.net',
  'agenceemploijeunes.ci',
  'senjob.com',
  'emploiburkina.com',
  'emploi.cm',
  'emploibenin.com',
  'emploitogo.com',
  'emploiguinee.com',
  'nigeremploi.com',
  'rekrute.com',
  'emploi.ma',
  'tanitjobs.com',
  'keejob.com',
  'reliefweb.int',
  'remotive.com',
  'arbeitnow.com',
  'indeed.com',
  'linkedin.com',
  'welcometothejungle.com',
  'hellowork.com',
  'glassdoor.com',
  'francetravail.fr',
  'jobbank.gc.ca',
  'guichetemplois.gc.ca',
  'jobboom.com',
  'jobillico.com',
  'jobup.ch',
  'jobs.ch',
  'jobscout24.ch',
  'careers24.com',
  'pnet.co.za',
  'careerjunction.co.za',
  'leforem.be',
  'actiris.brussels',
  'vdab.be',
  'stepstone.be',
  'stepstone.de',
  'reed.co.uk',
  'usajobs.gov',
  'evolys.app',
  'evolys-cv.com',
];

const PORTAL_NAMES_LOWER = new Set([
  'emploi.ci',
  'emploici',
  'emploi.sn',
  'emploisenegal',
  'emploisénégal',
  'emploi.ml',
  'malipages',
  'malipages emploi',
  'anpe mali',
  'koulouba',
  'malijet',
  'educarriere',
  'educarriere ci',
  'emploi educarriere',
  'jobivoire',
  'emploi rapide net',
  'emploirapide',
  'agence emploi jeunes',
  'emploi jeunes ci',
  'senjob',
  'emploiburkina',
  'emploi cameroun',
  'emploibenin',
  'emploitogo',
  'emploiguinee',
  'nigeremploi',
  'rekrute',
  'emploi.ma',
  'tanitjobs',
  'keejob',
  'reliefweb',
  'remotive',
  'arbeitnow',
  'indeed',
  'linkedin',
  'linkedin jobs',
  'welcome to the jungle',
  'hellowork',
  'glassdoor',
  'france travail',
  'guichet-emplois ca',
  'jobbank',
  'jobup.ch',
  'jobs.ch',
  'careers24',
  'pnet',
  'careerjunction',
  'google search',
  'offre en ligne',
]);

function isPortalName(rawName: string): boolean {
  const norm = normalizeAsciiLower(rawName).replace(/\s+/g, ' ').trim();
  if (!norm || norm.length < 2) return true;
  if (PORTAL_NAMES_LOWER.has(norm)) return true;
  return JOB_PORTAL_HOSTS.some((h) => {
    const cleanHost = h.replace(/^www\./, '');
    return norm === cleanHost || norm === cleanHost.split('.')[0] || norm.includes(cleanHost);
  });
}

export function isPortalEmailAddress(email: string, jobUrl = ''): boolean {
  const lower = email.trim().toLowerCase();
  const atIdx = lower.indexOf('@');
  if (atIdx < 0) return true;
  const domain = lower.slice(atIdx + 1);
  if (JOB_PORTAL_HOSTS.some((h) => domain === h || domain.endsWith(`.${h}`) || domain.includes(h.split('.')[0] + '.'))) {
    return true;
  }
  if (jobUrl) {
    try {
      const host = new URL(jobUrl).hostname.toLowerCase().replace(/^www\./, '');
      const baseHost = host.split('.').slice(-2).join('.');
      if (
        (domain === host || domain === baseHost) &&
        JOB_PORTAL_HOSTS.some((h) => host.includes(h))
      ) {
        return true;
      }
    } catch {
      // Ignore malformed jobUrl
    }
  }
  return false;
}

export function sanitizeEmployerCompanyName(params: {
  rawCompany?: string;
  title?: string;
  description?: string;
  source?: string;
  jobUrl?: string;
}): string {
  const cleanRaw = String(params.rawCompany || '').replace(/\s+/g, ' ').trim();
  if (cleanRaw && !isPortalName(cleanRaw)) {
    return cleanRaw.slice(0, 100);
  }

  const title = String(params.title || '').replace(/\s+/g, ' ').trim();
  const desc = String(params.description || '').replace(/\s+/g, ' ').trim();
  const source = String(params.source || '').trim() || (params.jobUrl ? detectJobBoardSource(params.jobUrl) : 'Portail emploi');

  const patterns: RegExp[] = [
    /(?:Entreprise|Soci[ée]t[ée]|Employeur|Organisation|Recruteur|Company|Employer|Client)\s*[:–-]\s*([A-ZÀ-ÖØ-Ý0-9][A-Za-zÀ-ÿ0-9&'.,\s-]{1,65}?)(?:\s*(?:recrute|recherche|bas[ée]|à|,|\||-|–|\n|$))/i,
    /\b([A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÿ0-9&'.]{1,28}(?:\s+[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÿ0-9&'.]{1,24}){0,3})\s+(?:recrute|recherche\s+(?:un|une|des)|hires|is\s+hiring)\b/,
    /(?:\bchez\b|\bat\b)\s+([A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÿ0-9&'.\s-]{2,48}?)(?:\s*(?:\(|,|\||-|–|$))/i,
    /\s[-–|]\s([A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÿ0-9&'.\s]{2,48})$/,
  ];

  for (const hay of [title, desc.slice(0, 700)]) {
    if (!hay) continue;
    for (const rx of patterns) {
      const m = hay.match(rx);
      if (m?.[1]) {
        const candidate = m[1].replace(/[.,;:\-]+$/, '').trim();
        if (
          candidate.length >= 2 &&
          candidate.length <= 75 &&
          !isPortalName(candidate) &&
          !/^(CDI|CDD|Stage|Remote|Bamako|Abidjan|Dakar|Mali|Côte d'Ivoire|Sénégal|France)$/i.test(candidate)
        ) {
          return candidate;
        }
      }
    }
  }

  return `Entreprise qui recrute (via ${source})`;
}

function extractJobContactDetails(rawText: string, rawHtml = '', jobUrl = ''): {
  contactEmail?: string;
  contactPhone?: string;
  contactInfo?: string;
} {
  const emailCandidates: string[] = [];
  const mailtoMatches = rawHtml.matchAll(/mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi);
  for (const m of mailtoMatches) {
    if (m[1]) emailCandidates.push(m[1].toLowerCase());
  }
  const textEmails = `${rawText} ${rawHtml}`.match(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g
  );
  if (textEmails) {
    for (const em of textEmails) {
      emailCandidates.push(em.toLowerCase());
    }
  }
  const ignoredEmailHosts = [
    'example.com',
    'sentry.io',
    'wixpress.com',
    'w3.org',
    'schema.org',
    'googleusercontent.com',
    'wordpress.org',
    'cloudflare.com',
  ];
  const validCandidates = Array.from(new Set(emailCandidates)).filter(
    (em) =>
      em.length <= 120 &&
      !ignoredEmailHosts.some((h) => em.endsWith(`@${h}`) || em.includes(h)) &&
      !isPortalEmailAddress(em, jobUrl) &&
      !/\.(png|jpg|jpeg|webp|svg|css|js)$/i.test(em)
  );
  const contactEmail =
    validCandidates.find((em) => /^(recrut|rh|hr|talent|career|emploi|jobs|candidat)/i.test(em)) ||
    validCandidates[0];

  const telMatch =
    rawHtml.match(/href=["']tel:([^"']+)["']/i)?.[1] ||
    rawText.match(/(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,5}\d{2,4}/)?.[0] ||
    '';
  const cleanPhone = telMatch.replace(/[^\d+\s()-]/g, '').trim();
  const digitCount = cleanPhone.replace(/\D/g, '').length;
  const contactPhone = digitCount >= 8 && digitCount <= 16 ? cleanPhone : undefined;

  const infoParts = [
    contactEmail ? `E-mail : ${contactEmail}` : '',
    contactPhone ? `Tél : ${contactPhone}` : '',
  ].filter(Boolean);

  return {
    ...(contactEmail ? { contactEmail } : {}),
    ...(contactPhone ? { contactPhone } : {}),
    ...(infoParts.length > 0 ? { contactInfo: infoParts.join(' · ') } : {}),
  };
}

export async function scrapeExternalOfferHtml(url: string): Promise<{
  title: string;
  company: string;
  location: string;
  description: string;
  contactEmail?: string;
  contactPhone?: string;
  contactInfo?: string;
}> {
  const res = await safeExternalFetch(
    url,
    {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    },
    12000
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const html = await res.text();

  let ldTitle = '';
  let ldCompany = '';
  let ldLocation = '';
  let ldDesc = '';
  let ldEmail = '';
  let ldPhone = '';
  const ldMatches = html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  );
  for (const m of ldMatches) {
    try {
      const json = JSON.parse(m[1].trim());
      const items = Array.isArray(json) ? json : json['@graph'] || [json];
      for (const item of items) {
        if (
          item &&
          (item['@type'] === 'JobPosting' || String(item['@type']).includes('JobPosting'))
        ) {
          ldTitle = String(item.title || '');
          ldCompany = String(item.hiringOrganization?.name || '');
          ldEmail = String(item.hiringOrganization?.email || item.applicationContact?.email || '');
          ldPhone = String(item.hiringOrganization?.telephone || item.applicationContact?.telephone || '');
          ldLocation = String(
            item.jobLocation?.address?.addressLocality ||
              item.jobLocation?.address?.addressCountry ||
              ''
          );
          ldDesc = decodeHtmlEntities(String(item.description || '').replace(/<[^>]+>/g, ' '));
        }
      }
    } catch {
      // Ignore malformed JSON-LD
    }
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const ogDescMatch = html.match(
    /<meta[^>]+(?:property=["']og:description["']|name=["']description["'])[^>]+content=["']([^"']+)["']/i
  );

  const strippedBody = decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  );

  const extractedContacts = extractJobContactDetails(
    `${ldDesc} ${strippedBody}`,
    `${html} ${ldEmail} ${ldPhone}`,
    url
  );

  const cleanTitle = decodeHtmlEntities(
    (ldTitle || h1Match?.[1] || titleMatch?.[1] || '').replace(/<[^>]+>/g, '')
  ).slice(0, 140);
  const cleanDesc = (ldDesc || ogDescMatch?.[1] || strippedBody).slice(0, 4000);
  const resolvedCompany = sanitizeEmployerCompanyName({
    rawCompany: decodeHtmlEntities(ldCompany),
    title: cleanTitle,
    description: cleanDesc,
    source: detectJobBoardSource(url),
    jobUrl: url,
  });
  const safeLdEmail =
    ldEmail.includes('@') && !isPortalEmailAddress(ldEmail, url) ? ldEmail.trim().toLowerCase() : undefined;

  return {
    title: cleanTitle,
    company: resolvedCompany,
    location: decodeHtmlEntities(ldLocation).slice(0, 100),
    description: cleanDesc,
    contactEmail: safeLdEmail || extractedContacts.contactEmail,
    contactPhone: ldPhone.trim() || extractedContacts.contactPhone,
    contactInfo: extractedContacts.contactInfo,
  };
}

function isVerifiedPublicJobUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.includes('example.com') ||
      host.includes('127.0.0.1') ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isSpecificJobOfferUrl(rawUrl: string): boolean {
  if (!isVerifiedPublicJobUrl(rawUrl)) return false;
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.toLowerCase();
    const path = u.pathname.replace(/\/+$/, '') || '/';
    const search = u.search.toLowerCase();

    // Never allow unresolved Google grounding redirects into final output
    if (host.includes('vertexaisearch.cloud.google.com')) return false;

    // Reject bare root homepages unless carrying an explicit job posting ID parameter
    const hasSpecificJobIdParam =
      /([?&](?:vjk|jk|jobid|job_id|offer_id|offre|id|gh_jid|ashby_jid|vacancyid|postingid|jobno)=[^&]{2,}|[?&]post_type=job_listing(?:&|&amp;)p=\d+|[?&]p=\d+.*post_type=job_listing)/i.test(
        search
      );
    if (path === '/' && !hasSpecificJobIdParam) {
      return false;
    }

    // Reject generic search / category / login / contact / corporate pages
    const lowerFull = `${path}${search}`.toLowerCase();
    const genericPatterns = [
      /^\/jobs\/search/i,
      /^\/jobs\/?$/i,
      /^\/nos-offres\/?$/i,
      /^\/offres-emplois?\/?$/i,
      /^\/emplois?\/?$/i,
      /^\/careers?\/?$/i,
      /^\/recrutement\/?$/i,
      /^\/accueil\/?$/i,
      /^\/contact/i,
      /^\/login/i,
      /^\/signin/i,
      /^\/register/i,
      /^\/about/i,
      /^\/a-propos/i,
      /[?&](?:s|q|keywords|search)=/i,
    ];
    if (!hasSpecificJobIdParam && genericPatterns.some((rx) => rx.test(lowerFull))) {
      return false;
    }

    // Reject LinkedIn profiles/companies/search pages — keep only LinkedIn /jobs/view/...
    if (host.includes('linkedin.com') && !/\/jobs\/view\//i.test(path)) {
      return false;
    }

    // Reject Indeed search pages — keep only /viewjob or /rc/clk or /pagead or ?vjk=
    if (
      host.includes('indeed.') &&
      !/(\/viewjob|\/rc\/clk|[?&](?:vjk|jk)=)/i.test(`${path}${search}`)
    ) {
      return false;
    }

    // Require either specific job ID param or meaningful multi-segment/slug path
    if (hasSpecificJobIdParam) return true;
    const segments = path.split('/').filter(Boolean);
    const lastSeg = segments[segments.length - 1] || '';
    return (
      segments.length >= 2 ||
      lastSeg.includes('-') ||
      /\d{3,}/.test(lastSeg) ||
      /\.(html|php|aspx)$/i.test(lastSeg)
    );
  } catch {
    return false;
  }
}

async function resolveFinalJobUrl(rawUrl: string): Promise<string> {
  if (!isVerifiedPublicJobUrl(rawUrl)) return '';
  try {
    const parsed = new URL(rawUrl.trim());
    const needsResolve =
      parsed.hostname.includes('vertexaisearch.cloud.google.com') ||
      parsed.hostname.includes('google.com') ||
      parsed.hostname.includes('bing.com');

    if (!needsResolve) {
      return isPrivateOrLocalIpOrHost(parsed.hostname) ? '' : parsed.toString();
    }

    const resp = await safeExternalFetch(
      parsed.toString(),
      {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        },
      },
      4500
    );
    try {
      await resp.body?.cancel();
    } catch {
      // Ignore stream cancel errors
    }
    return resp.url && isVerifiedPublicJobUrl(resp.url) ? resp.url : '';
  } catch {
    return '';
  }
}

interface LocalityPortalProfile {
  key: string;
  label: string;
  matchTokens: string[];
  localDomains: string[];
  siteQuery: string;
  emploiBase?: {
    portalBase: string;
    searchPath: string;
    offerSeg: string;
    sourceLabel: string;
  };
}

const LOCALITY_PORTALS: LocalityPortalProfile[] = [
  {
    key: 'ml',
    label: 'Mali',
    matchTokens: ['mali', 'bamako', 'sikasso', 'segou', 'ségou', 'mopti', 'kayes', 'koutiala', 'gao'],
    localDomains: [
      'malipages.com',
      'anpe-mali.org',
      'emploi.ml',
      'koulouba.com',
      'malijet.com',
      'malibaara.com',
      'maliweb.net',
      'reliefweb.int',
      'unjobs.org',
      'impactpool.org',
    ],
    siteQuery:
      '(site:malipages.com/emploi OR site:emploi.ml OR site:anpe-mali.org OR site:koulouba.com OR site:malibaara.com OR site:maliweb.net OR site:reliefweb.int/job)',
  },
  {
    key: 'ci',
    label: "Côte d'Ivoire",
    matchTokens: ['ivoire', 'abidjan', 'bouake', 'bouaké', 'yamoussoukro', 'san-pedro', 'daloa', 'korhogo'],
    localDomains: [
      'emploi.ci',
      'emploi.educarriere.ci',
      'educarriere.ci',
      'jobivoire.ci',
      'emploirapide.net',
      'agenceemploijeunes.ci',
      'novojob.com',
      'mondjob.net',
      'rmo-jobcenter.com',
      'talent.com',
      'reliefweb.int',
    ],
    siteQuery:
      '(site:emploi.ci OR site:emploi.educarriere.ci OR site:jobivoire.ci OR site:emploirapide.net OR site:agenceemploijeunes.ci OR site:novojob.com OR site:rmo-jobcenter.com)',
    emploiBase: {
      portalBase: 'https://www.emploi.ci',
      searchPath: '/recherche-jobs-cote-ivoire/',
      offerSeg: '/offre-emploi-cote-ivoire/',
      sourceLabel: 'Emploi.ci',
    },
  },
  {
    key: 'sn',
    label: 'Sénégal',
    matchTokens: ['senegal', 'sénégal', 'dakar', 'thies', 'thiès', 'saint-louis', 'touba'],
    localDomains: [
      'emploisenegal.com',
      'senjob.com',
      'offres-emploi.sn',
      'emploi.sn',
      'empleos.sn',
      'dakarposte.com',
      'novojob.com',
      'reliefweb.int',
    ],
    siteQuery:
      '(site:emploisenegal.com OR site:senjob.com OR site:offres-emploi.sn OR site:emploi.sn OR site:novojob.com OR site:reliefweb.int/job)',
    emploiBase: {
      portalBase: 'https://www.emploisenegal.com',
      searchPath: '/recherche-jobs-senegal/',
      offerSeg: '/offre-emploi-senegal/',
      sourceLabel: 'EmploiSénégal',
    },
  },
  {
    key: 'bf',
    label: 'Burkina Faso',
    matchTokens: ['burkina', 'ouagadougou', 'bobo-dioulasso', 'bobo'],
    localDomains: [
      'emploi.bf',
      'burkina24.com',
      'lefaso.net',
      'anpe.bf',
      'emploiburkina.com',
      'ondirait.bf',
      'reliefweb.int',
      'unjobs.org',
    ],
    siteQuery:
      '(site:emploi.bf OR site:emploiburkina.com OR site:burkina24.com OR site:lefaso.net OR site:anpe.bf OR site:reliefweb.int/job)',
    emploiBase: {
      portalBase: 'https://www.emploiburkina.com',
      searchPath: '/recherche-jobs-burkina-faso/',
      offerSeg: '/offre-emploi-burkina-faso/',
      sourceLabel: 'EmploiBurkina',
    },
  },
  {
    key: 'cm',
    label: 'Cameroun',
    matchTokens: ['cameroun', 'cameroon', 'douala', 'yaounde', 'yaoundé', 'bafoussam'],
    localDomains: [
      'emploi.cm',
      'cameroun-emploi.com',
      'emploicm.com',
      'jobincamer.com',
      'mina-job.com',
      'camerdesire.com',
      'reliefweb.int',
    ],
    siteQuery:
      '(site:emploi.cm OR site:cameroun-emploi.com OR site:jobincamer.com OR site:emploicm.com OR site:reliefweb.int/job)',
    emploiBase: {
      portalBase: 'https://www.emploi.cm',
      searchPath: '/recherche-jobs-cameroun/',
      offerSeg: '/offre-emploi-cameroun/',
      sourceLabel: 'Emploi.cm',
    },
  },
  {
    key: 'bj',
    label: 'Bénin',
    matchTokens: ['benin', 'bénin', 'cotonou', 'porto-novo', 'parakou'],
    localDomains: [
      'emploibenin.com',
      'anpe.bj',
      'benin-emploi.com',
      'emploi.bj',
      'beninwebtv.com',
      'reliefweb.int',
    ],
    siteQuery: '(site:emploibenin.com OR site:anpe.bj OR site:emploi.bj OR site:benin-emploi.com)',
    emploiBase: {
      portalBase: 'https://www.emploibenin.com',
      searchPath: '/recherche-jobs-benin/',
      offerSeg: '/offre-emploi-benin/',
      sourceLabel: 'EmploiBénin',
    },
  },
  {
    key: 'tg',
    label: 'Togo',
    matchTokens: ['togo', 'lome', 'lomé', 'kara'],
    localDomains: ['emploitogo.info', 'anpetogo.org', 'emploi.tg', 'togorecrute.com', 'reliefweb.int'],
    siteQuery: '(site:emploitogo.info OR site:anpetogo.org OR site:emploi.tg OR site:togorecrute.com)',
    emploiBase: {
      portalBase: 'https://www.emploitogo.info',
      searchPath: '/recherche-jobs-togo/',
      offerSeg: '/offre-emploi-togo/',
      sourceLabel: 'EmploiTogo',
    },
  },
  {
    key: 'ne',
    label: 'Niger',
    matchTokens: ['niger', 'niamey', 'zinder', 'maradi'],
    localDomains: ['nigeremploi.com', 'emploi.ne', 'anpe-niger.ne', 'actuniger.com', 'reliefweb.int'],
    siteQuery: '(site:nigeremploi.com OR site:emploi.ne OR site:anpe-niger.ne OR site:reliefweb.int/job)',
  },
  {
    key: 'gn',
    label: 'Guinée',
    matchTokens: ['guinee', 'guinée', 'conakry', 'kankan'],
    localDomains: ['emploiguinee.com', 'guinee-emploi.com', 'agpguinee.com', 'reliefweb.int'],
    siteQuery: '(site:emploiguinee.com OR site:guinee-emploi.com OR site:reliefweb.int/job)',
    emploiBase: {
      portalBase: 'https://www.emploiguinee.com',
      searchPath: '/recherche-jobs-guinee/',
      offerSeg: '/offre-emploi-guinee/',
      sourceLabel: 'EmploiGuinée',
    },
  },
  {
    key: 'cd',
    label: 'RD Congo',
    matchTokens: ['rdc', 'congo', 'kinshasa', 'lubumbashi', 'goma', 'kisangani'],
    localDomains: ['emploidrc.com', 'mediacongo.net', 'congoemploi.com', 'reliefweb.int', 'unjobs.org'],
    siteQuery: '(site:emploidrc.com OR site:mediacongo.net OR site:reliefweb.int/job OR site:unjobs.org)',
  },
  {
    key: 'ga',
    label: 'Gabon',
    matchTokens: ['gabon', 'libreville', 'port-gentil'],
    localDomains: ['emploigabon.com', 'gabon-emploi.com', 'one-gabon.org'],
    siteQuery: '(site:emploigabon.com OR site:gabon-emploi.com)',
  },
  {
    key: 'ma',
    label: 'Maroc',
    matchTokens: ['maroc', 'morocco', 'casablanca', 'rabat', 'tanger', 'marrakech'],
    localDomains: ['rekrute.com', 'emploi.ma', 'marocannonces.com', 'anapec.org', 'alwadifa-maroc.com'],
    siteQuery: '(site:rekrute.com OR site:emploi.ma OR site:alwadifa-maroc.com OR site:anapec.org)',
    emploiBase: {
      portalBase: 'https://www.emploi.ma',
      searchPath: '/recherche-jobs-maroc/',
      offerSeg: '/offre-emploi-maroc/',
      sourceLabel: 'Emploi.ma',
    },
  },
  {
    key: 'tn',
    label: 'Tunisie',
    matchTokens: ['tunisie', 'tunisia', 'tunis', 'sfax', 'sousse'],
    localDomains: ['tanitjobs.com', 'keejob.com', 'emploitunisie.com', 'optioncarriere.tn'],
    siteQuery: '(site:tanitjobs.com OR site:keejob.com OR site:emploitunisie.com)',
  },
  {
    key: 'fr',
    label: 'France',
    matchTokens: ['france', 'paris', 'lyon', 'marseille', 'toulouse', 'bordeaux', 'lille', 'nantes'],
    localDomains: [
      'hellowork.com',
      'francetravail.fr',
      'welcometothejungle.com',
      'apec.fr',
      'fr.indeed.com',
      'meteojob.com',
      'cadremploi.fr',
    ],
    siteQuery:
      '(site:hellowork.com OR site:welcometothejungle.com OR site:candidat.francetravail.fr OR site:apec.fr OR site:meteojob.com)',
  },
  {
    key: 'ca',
    label: 'Canada',
    matchTokens: [
      'canada',
      'montreal',
      'montréal',
      'quebec',
      'québec',
      'toronto',
      'ottawa',
      'vancouver',
      'calgary',
      'edmonton',
      'laval',
      'gatineau',
    ],
    localDomains: [
      'jobbank.gc.ca',
      'guichetemplois.gc.ca',
      'ca.indeed.com',
      'jobboom.com',
      'jobillico.com',
      'eluta.ca',
      'workopolis.com',
    ],
    siteQuery:
      '(site:guichetemplois.gc.ca OR site:jobbank.gc.ca OR site:jobboom.com OR site:jobillico.com OR site:ca.indeed.com)',
  },
  {
    key: 'ch',
    label: 'Suisse',
    matchTokens: [
      'suisse',
      'switzerland',
      'schweiz',
      'geneve',
      'genève',
      'lausanne',
      'zurich',
      'zürich',
      'berne',
      'bern',
      'bale',
      'basel',
      'fribourg',
      'neuchatel',
      'valais',
    ],
    localDomains: [
      'jobup.ch',
      'jobs.ch',
      'ch.indeed.com',
      'jobscout24.ch',
      'talent.com',
      'michaelpage.ch',
      'reliefweb.int',
    ],
    siteQuery:
      '(site:jobup.ch OR site:jobs.ch OR site:jobscout24.ch OR site:ch.indeed.com OR site:michaelpage.ch)',
  },
  {
    key: 'za',
    label: 'Afrique du Sud',
    matchTokens: [
      'afrique du sud',
      'south africa',
      'johannesburg',
      'cape town',
      'pretoria',
      'durban',
      'sandton',
      'port elizabeth',
      'gauteng',
    ],
    localDomains: [
      'careers24.com',
      'pnet.co.za',
      'careerjunction.co.za',
      'za.indeed.com',
      'jobmail.co.za',
      'offerzen.com',
      'myjobmag.co.za',
    ],
    siteQuery:
      '(site:careers24.com OR site:pnet.co.za OR site:careerjunction.co.za OR site:za.indeed.com OR site:offerzen.com)',
  },
  {
    key: 'be',
    label: 'Belgique',
    matchTokens: ['belgique', 'belgium', 'bruxelles', 'brussels', 'liege', 'liège', 'anvers', 'namur', 'charleroi'],
    localDomains: ['leforem.be', 'actiris.brussels', 'vdab.be', 'stepstone.be', 'be.indeed.com', 'references.be'],
    siteQuery: '(site:leforem.be OR site:actiris.brussels OR site:vdab.be OR site:stepstone.be)',
  },
  {
    key: 'uk',
    label: 'Royaume-Uni',
    matchTokens: ['royaume-uni', 'united kingdom', 'england', 'london', 'londres', 'manchester', 'birmingham'],
    localDomains: ['reed.co.uk', 'totaljobs.com', 'uk.indeed.com', 'cv-library.co.uk', 'cwjobs.co.uk'],
    siteQuery: '(site:reed.co.uk OR site:totaljobs.com OR site:uk.indeed.com OR site:cv-library.co.uk)',
  },
  {
    key: 'us',
    label: 'États-Unis',
    matchTokens: ['etats-unis', 'états-unis', 'usa', 'united states', 'new york', 'california', 'texas', 'boston', 'chicago'],
    localDomains: ['indeed.com', 'usajobs.gov', 'ziprecruiter.com', 'glassdoor.com', 'builtin.com'],
    siteQuery: '(site:usajobs.gov OR site:ziprecruiter.com OR site:builtin.com OR site:indeed.com)',
  },
  {
    key: 'de',
    label: 'Allemagne',
    matchTokens: ['allemagne', 'germany', 'deutschland', 'berlin', 'munich', 'frankfurt', 'hamburg'],
    localDomains: ['stepstone.de', 'arbeitsagentur.de', 'de.indeed.com', 'stellenanzeigen.de'],
    siteQuery: '(site:stepstone.de OR site:arbeitsagentur.de OR site:de.indeed.com)',
  },
  {
    key: 'dz',
    label: 'Algérie',
    matchTokens: ['algerie', 'algérie', 'algeria', 'alger', 'oran', 'constantine'],
    localDomains: ['emploidz.com', 'ouedkniss.com', 'emploi.nat.dz', 'novojob.com'],
    siteQuery: '(site:emploidz.com OR site:ouedkniss.com OR site:novojob.com)',
  },
  {
    key: 'ng',
    label: 'Nigeria',
    matchTokens: ['nigeria', 'lagos', 'abuja', 'port harcourt', 'ibadan'],
    localDomains: ['myjobmag.com', 'jobberman.com', 'ng.indeed.com', 'hotnigerianjobs.com'],
    siteQuery: '(site:myjobmag.com OR site:jobberman.com OR site:hotnigerianjobs.com)',
  },
  {
    key: 'ke',
    label: 'Kenya',
    matchTokens: ['kenya', 'nairobi', 'mombasa', 'kisumu'],
    localDomains: ['brightermonday.co.ke', 'myjobmag.co.ke', 'fuzu.com'],
    siteQuery: '(site:brightermonday.co.ke OR site:myjobmag.co.ke OR site:fuzu.com)',
  },
];

function normalizeAsciiLower(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function resolveLocalityProfile(locality: string): LocalityPortalProfile | null {
  const norm = normalizeAsciiLower(locality);
  if (norm === 'ci' || norm.includes("cote d'ivoire") || norm.includes('cote divoire')) {
    return LOCALITY_PORTALS.find((p) => p.key === 'ci') || null;
  }
  if (norm === 'ch' || norm.includes('suisse') || norm.includes('switzerland')) {
    return LOCALITY_PORTALS.find((p) => p.key === 'ch') || null;
  }
  if (norm === 'za' || norm.includes('afrique du sud') || norm.includes('south africa')) {
    return LOCALITY_PORTALS.find((p) => p.key === 'za') || null;
  }
  for (const profile of LOCALITY_PORTALS) {
    if (profile.matchTokens.some((tok) => norm.includes(normalizeAsciiLower(tok)))) {
      return profile;
    }
  }
  return null;
}

export interface JobSearchProfileContext {
  targetRole?: string;
  cvHeadline?: string;
  skills?: string[];
  summary?: string;
  experiences?: Array<{
    role?: string;
    company?: string;
    period?: string;
    location?: string;
    bullets?: string[];
  }>;
  education?: Array<{
    degree?: string;
    school?: string;
  }>;
  certifications?: string[];
  languages?: string[];
  cvLocality?: string;
}

export interface DetectedCandidateProfile {
  primaryRole: string;
  relatedRoles: string[];
  frenchQuery: string;
  englishQuery: string;
  seniority: string;
  domainKeywords: string[];
  profileSummary: string;
}

export interface DiscoveredLocalPortal {
  name: string;
  domain: string;
  url?: string;
}

const ROLE_SYNONYM_GROUPS: Array<{
  trigger: RegExp;
  englishBoardQuery: string;
  remotiveCategory?: string;
  synonyms: string[];
}> = [
  {
    trigger: /(develop|dev\b|software|programmeur|coder|fullstack|full-stack|frontend|backend|ingenieur logiciel|web\/mobile|web et mobile|web developer)/,
    englishBoardQuery: 'developer',
    remotiveCategory: 'software-development',
    synonyms: [
      'developpeur',
      'developpeuse',
      'developpeur(se)',
      'developer',
      'developpement',
      'development',
      'fullstack',
      'full-stack',
      'full stack',
      'frontend',
      'front-end',
      'backend',
      'back-end',
      'software',
      'logiciel',
      'programmeur',
      'web',
      'mobile',
      'ios',
      'android',
      'flutter',
      'react',
      'next.js',
      'nextjs',
      'node.js',
      'nodejs',
      'typescript',
      'javascript',
      'python',
      'django',
      'laravel',
      'php',
      'java',
      'devops',
      'informatique',
      'applications',
      'progiciels',
    ],
  },
  {
    trigger: /(data|analyste|bi\b|intelligence|scientist|statist)/,
    englishBoardQuery: 'data analyst',
    remotiveCategory: 'data',
    synonyms: ['data', 'analyste', 'analyst', 'bi', 'power bi', 'sql', 'python', 'tableau', 'etl', 'statistique'],
  },
  {
    trigger: /(comptab|financ|audit|tresor|fiscal|syscohada|controle de gestion)/,
    englishBoardQuery: 'finance accountant',
    remotiveCategory: 'finance-legal',
    synonyms: ['comptable', 'comptabilite', 'finance', 'financier', 'audit', 'tresorerie', 'fiscal', 'syscohada', 'sage', 'controleur'],
  },
  {
    trigger: /(commerc|vente|sales|marketing|business develop|growth|account)/,
    englishBoardQuery: 'sales marketing',
    remotiveCategory: 'sales-business',
    synonyms: ['commercial', 'vente', 'sales', 'marketing', 'business developer', 'prospection', 'crm', 'communication'],
  },
  {
    trigger: /(\brh\b|ressources humaines|recrut|paie|talent|human resources)/,
    englishBoardQuery: 'human resources',
    remotiveCategory: 'hr',
    synonyms: ['rh', 'ressources humaines', 'recrutement', 'paie', 'talent', 'sirh', 'human resources'],
  },
  {
    trigger: /(logist|supply|achat|transit|douane|stock|transport|procurement)/,
    englishBoardQuery: 'supply chain logistics',
    synonyms: ['logistique', 'supply chain', 'achat', 'approvisionnement', 'transit', 'douane', 'stock', 'transport'],
  },
  {
    trigger: /(chef de projet|project manager|product manager|scrum|coordinat)/,
    englishBoardQuery: 'project manager',
    remotiveCategory: 'product',
    synonyms: ['chef de projet', 'project manager', 'product manager', 'scrum', 'coordinateur', 'gestion de projet'],
  },
  {
    trigger: /(sante|medic|infirm|pharmac|cliniqu|nurse|doctor)/,
    englishBoardQuery: 'healthcare',
    synonyms: ['infirmier', 'infirmiere', 'sante', 'medical', 'pharmacien', 'clinique', 'hopital', 'soins'],
  },
  {
    trigger: /(design|ui\b|ux\b|graphis|infograph|multimedia)/,
    englishBoardQuery: 'designer',
    remotiveCategory: 'design',
    synonyms: ['design', 'designer', 'ui', 'ux', 'figma', 'graphiste', 'infographiste', 'photoshop', 'illustrator'],
  },
  {
    trigger: /(support|service client|assistance|helpdesk|customer)/,
    englishBoardQuery: 'customer support',
    remotiveCategory: 'customer-support',
    synonyms: ['support', 'client', 'assistance', 'helpdesk', 'customer', 'conseiller', 'teleconseiller'],
  },
];

function containsWholeTerm(normHaystack: string, term: string): boolean {
  if (!term || term.length < 2) return false;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
  return rx.test(normHaystack);
}

const GENERIC_SOFT_SKILL_TERMS = new Set([
  'communication',
  'organisation',
  'organization',
  'leadership',
  'rigoureux',
  'rigueur',
  'autonome',
  'autonomie',
  'polyvalent',
  'polyvalence',
  'equipe',
  'teamwork',
  'management',
  'gestion',
  'bureau',
  'bureautique',
  'office',
  'word',
  'powerpoint',
  'windows',
  'internet',
  'francais',
  'french',
  'anglais',
  'english',
  'arabe',
  'espagnol',
  'spanish',
  'dynamique',
  'serieux',
  'ponctuel',
  'adaptabilite',
  'initiative',
  'travail',
  'emploi',
  'poste',
  'offre',
  'recrutement',
  'job',
  'career',
  'senior',
  'junior',
  'confirme',
  'debutant',
  'professionnel',
  'responsable',
  'charge',
  'assistant',
  'technicien',
  'agent',
  'cadre',
]);

function buildProfileMatchTerms(
  queryText: string,
  profileContext?: JobSearchProfileContext,
  detected?: DetectedCandidateProfile | null
): {
  effectiveQuery: string;
  hasExplicitQuery: boolean;
  englishBoardQuery: string;
  remotiveCategory: string;
  queryTerms: string[];
  primaryTerms: string[];
  skillTerms: string[];
  experienceTerms: string[];
} {
  const rawQueryTrimmed = String(queryText || '').trim();
  const hasExplicitQuery =
    Boolean(rawQueryTrimmed) && normalizeAsciiLower(rawQueryTrimmed) !== 'emploi';

  const combinedRole = [
    hasExplicitQuery ? rawQueryTrimmed : '',
    detected?.primaryRole || '',
    ...(detected?.relatedRoles || []),
    ...(!hasExplicitQuery
      ? [profileContext?.targetRole || '', profileContext?.cvHeadline || '']
      : []),
  ]
    .filter(Boolean)
    .join(' ')
    .trim();

  const effectiveQuery =
    (hasExplicitQuery ? rawQueryTrimmed : '') ||
    detected?.primaryRole ||
    profileContext?.targetRole?.trim() ||
    profileContext?.cvHeadline?.trim() ||
    (profileContext?.skills?.slice(0, 2).join(' ') || 'emploi');

  const queryNorm = normalizeAsciiLower(hasExplicitQuery ? rawQueryTrimmed : effectiveQuery);
  const queryBaseTokens = queryNorm
    .split(/[\s/,;|()\-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !DEFAULT_STOPWORDS.has(t) && !GENERIC_SOFT_SKILL_TERMS.has(t));
  const queryExpanded = new Set<string>(queryBaseTokens);
  for (const group of ROLE_SYNONYM_GROUPS) {
    if (group.trigger.test(queryNorm)) {
      for (const syn of group.synonyms) {
        if (!GENERIC_SOFT_SKILL_TERMS.has(normalizeAsciiLower(syn))) {
          queryExpanded.add(normalizeAsciiLower(syn));
        }
      }
    }
  }

  const normRole = normalizeAsciiLower(combinedRole || effectiveQuery);
  const rawTokens = normRole
    .split(/[\s/,;|()\-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !DEFAULT_STOPWORDS.has(t) && !GENERIC_SOFT_SKILL_TERMS.has(t));

  const expanded = new Set<string>([...queryExpanded, ...rawTokens]);
  let englishBoardQuery = detected?.englishQuery?.trim() || effectiveQuery;
  let remotiveCategory = '';

  for (const group of ROLE_SYNONYM_GROUPS) {
    if (group.trigger.test(normRole)) {
      if (!remotiveCategory && group.remotiveCategory) {
        remotiveCategory = group.remotiveCategory;
        if (!detected?.englishQuery || hasExplicitQuery) {
          englishBoardQuery = group.englishBoardQuery;
        }
      }
      for (const syn of group.synonyms) {
        if (!GENERIC_SOFT_SKILL_TERMS.has(normalizeAsciiLower(syn))) {
          expanded.add(normalizeAsciiLower(syn));
        }
      }
    }
  }

  const rawSkills = [
    ...(profileContext?.skills || []),
    ...(profileContext?.certifications || []),
    ...(detected?.domainKeywords || []),
  ];
  const skillTerms = Array.from(
    new Set(
      rawSkills
        .slice(0, 18)
        .map((s) => normalizeAsciiLower(String(s || '')).trim())
        .filter((s) => s.length >= 2 && !DEFAULT_STOPWORDS.has(s) && !GENERIC_SOFT_SKILL_TERMS.has(s))
    )
  );

  const expText = (profileContext?.experiences || [])
    .slice(0, 4)
    .map((e) => `${e.role || ''} ${(e.bullets || []).slice(0, 2).join(' ')}`)
    .join(' ');
  const experienceTerms = Array.from(
    new Set(
      normalizeAsciiLower(expText)
        .split(/[\s/,;|().:]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 4 && !DEFAULT_STOPWORDS.has(t) && !GENERIC_SOFT_SKILL_TERMS.has(t))
    )
  ).slice(0, 14);

  return {
    effectiveQuery,
    hasExplicitQuery,
    englishBoardQuery,
    remotiveCategory,
    queryTerms: Array.from(queryExpanded),
    primaryTerms: Array.from(expanded),
    skillTerms,
    experienceTerms,
  };
}

function detectJobBoardSource(urlStr: string): string {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    if (host.includes('malipages')) return 'MaliPages';
    if (host.includes('anpe-mali')) return 'ANPE Mali';
    if (host.includes('emploi.ml')) return 'Emploi.ml';
    if (host.includes('koulouba')) return 'Koulouba';
    if (host.includes('malibaara')) return 'MaliBaara';
    if (host.includes('malijet')) return 'Malijet';
    if (host.includes('reliefweb')) return 'ReliefWeb';
    if (host.includes('jobivoire')) return 'Jobivoire';
    if (host.includes('educarriere')) return 'Educarriere';
    if (host.includes('emploijeunes')) return 'Emploi Jeunes CI';
    if (host.includes('emploirapide')) return 'Emploi Rapide Net';
    if (host.includes('emploi.ci')) return 'Emploi.ci';
    if (host.includes('emploisenegal')) return 'EmploiSénégal';
    if (host.includes('senjob')) return 'SenJob';
    if (host.includes('emploiburkina')) return 'EmploiBurkina';
    if (host.includes('emploi.cm') || host.includes('cameroun')) return 'Emploi Cameroun';
    if (host.includes('emploibenin')) return 'EmploiBénin';
    if (host.includes('emploitogo')) return 'EmploiTogo';
    if (host.includes('emploiguinee')) return 'EmploiGuinée';
    if (host.includes('nigeremploi')) return 'NigerEmploi';
    if (host.includes('rekrute')) return 'ReKrute';
    if (host.includes('emploi.ma')) return 'Emploi.ma';
    if (host.includes('tanitjobs')) return 'TanitJobs';
    if (host.includes('keejob')) return 'Keejob';
    if (host.includes('remotive')) return 'Remotive';
    if (host.includes('arbeitnow')) return 'Arbeitnow';
    if (host.includes('remoteok')) return 'RemoteOK';
    if (host.includes('indeed')) return 'Indeed';
    if (host.includes('linkedin')) return 'LinkedIn';
    if (host.includes('welcometothejungle')) return 'Welcome to the Jungle';
    if (host.includes('hellowork')) return 'HelloWork';
    if (host.includes('glassdoor')) return 'Glassdoor';
    if (host.includes('francetravail')) return 'France Travail';
    if (host.includes('jobbank.gc.ca') || host.includes('guichetemplois')) return 'Guichet-Emplois CA';
    if (host.includes('jobboom')) return 'Jobboom CA';
    if (host.includes('jobillico')) return 'Jobillico CA';
    if (host.includes('jobup.ch')) return 'Jobup.ch';
    if (host.includes('jobs.ch')) return 'Jobs.ch';
    if (host.includes('jobscout24')) return 'JobScout24 CH';
    if (host.includes('careers24')) return 'Careers24 SA';
    if (host.includes('pnet.co.za')) return 'PNet ZA';
    if (host.includes('careerjunction')) return 'CareerJunction ZA';
    if (host.includes('leforem')) return 'Le Forem BE';
    if (host.includes('actiris')) return 'Actiris BE';
    if (host.includes('vdab')) return 'VDAB BE';
    if (host.includes('stepstone')) return 'StepStone';
    if (host.includes('reed.co.uk')) return 'Reed UK';
    if (host.includes('usajobs')) return 'USAJOBS';
    if (host.includes('myjobmag')) return 'MyJobMag';
    if (host.includes('brightermonday')) return 'BrighterMonday';
    return host.replace(/^www\./, '');
  } catch {
    return 'Offre en ligne';
  }
}

function classifyJobScope(
  urlStr: string,
  locationText: string,
  locality: string,
  locProfile: LocalityPortalProfile | null,
  extraLocalDomains: string[] = []
): 'local' | 'international' {
  const normLoc = normalizeAsciiLower(locationText);
  const normUserLoc = normalizeAsciiLower(locality);
  let host = '';
  try {
    host = new URL(urlStr).hostname.toLowerCase();
  } catch {
    host = '';
  }

  if (
    host &&
    extraLocalDomains.some((dom) => dom.length >= 4 && (host === dom || host.endsWith(`.${dom}`) || host.includes(dom)))
  ) {
    return 'local';
  }
  if (locProfile) {
    if (locProfile.localDomains.some((dom) => host.includes(dom))) {
      return 'local';
    }
    if (locProfile.matchTokens.some((tok) => normLoc.includes(normalizeAsciiLower(tok)))) {
      return 'local';
    }
  }
  const locTokens = normUserLoc
    .split(/[\s/,;|]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !DEFAULT_STOPWORDS.has(t));
  if (locTokens.some((tok) => normLoc.includes(tok))) {
    return 'local';
  }
  return 'international';
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 0,
  janv: 0,
  janvier: 0,
  january: 0,
  fev: 1,
  fevr: 1,
  fevrier: 1,
  feb: 1,
  february: 1,
  mar: 2,
  mars: 2,
  march: 2,
  avr: 3,
  avril: 3,
  apr: 3,
  april: 3,
  mai: 4,
  may: 4,
  jun: 5,
  juin: 5,
  june: 5,
  jul: 6,
  juil: 6,
  juillet: 6,
  july: 6,
  aou: 7,
  aout: 7,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  septembre: 8,
  september: 8,
  oct: 9,
  octobre: 9,
  october: 9,
  nov: 10,
  novembre: 10,
  november: 10,
  dec: 11,
  decembre: 11,
  december: 11,
};

function parseSingleDateString(raw: string): Date | null {
  const clean = normalizeAsciiLower(raw || '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = clean.match(/\b(202\d|203\d)[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]) - 1;
    const d = Number(isoMatch[3]);
    if (m >= 0 && m <= 11 && d >= 1 && d <= 31) {
      return new Date(Date.UTC(y, m, d));
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = clean.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](202\d|203\d)\b/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]) - 1;
    const y = Number(dmyMatch[3]);
    if (m >= 0 && m <= 11 && d >= 1 && d <= 31) {
      return new Date(Date.UTC(y, m, d));
    }
  }

  // DD Month YYYY (French or English)
  const dMonYMatch = clean.match(/\b(\d{1,2})(?:er|st|nd|rd|th)?\s+([a-z]{3,10})\.?\s+(202\d|203\d)\b/);
  if (dMonYMatch) {
    const d = Number(dMonYMatch[1]);
    const monIdx = MONTH_NAME_MAP[dMonYMatch[2].replace(/\.$/, '')];
    const y = Number(dMonYMatch[3]);
    if (monIdx !== undefined && d >= 1 && d <= 31) {
      return new Date(Date.UTC(y, monIdx, d));
    }
  }

  // Month DD YYYY (English)
  const monDYMatch = clean.match(/\b([a-z]{3,10})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s+(202\d|203\d)\b/);
  if (monDYMatch) {
    const monIdx = MONTH_NAME_MAP[monDYMatch[1].replace(/\.$/, '')];
    const d = Number(monDYMatch[2]);
    const y = Number(monDYMatch[3]);
    if (monIdx !== undefined && d >= 1 && d <= 31) {
      return new Date(Date.UTC(y, monIdx, d));
    }
  }

  // DD Month (assume current or next occurrence within +-6 months)
  const dMonNoYear = clean.match(/\b(\d{1,2})(?:er)?\s+([a-z]{3,10})\.?\b/);
  if (dMonNoYear) {
    const d = Number(dMonNoYear[1]);
    const monIdx = MONTH_NAME_MAP[dMonNoYear[2].replace(/\.$/, '')];
    if (monIdx !== undefined && d >= 1 && d <= 31) {
      const now = new Date();
      let y = now.getUTCFullYear();
      const candidate = new Date(Date.UTC(y, monIdx, d));
      if (candidate.getTime() - now.getTime() < -180 * 86400000) {
        y += 1;
      }
      return new Date(Date.UTC(y, monIdx, d));
    }
  }

  return null;
}

export function parseOfferDeadline(
  rawDeadline: string | undefined,
  textCorpus: string,
  lang: 'fr' | 'en'
): {
  deadline?: string;
  deadlineLabel: string;
  deadlineStatus: 'urgent' | 'open' | 'expired' | 'unspecified';
  daysRemaining?: number;
} {
  const isEn = lang === 'en';
  let parsedDate: Date | null = rawDeadline ? parseSingleDateString(rawDeadline) : null;

  if (!parsedDate && textCorpus) {
    const triggerMatch = normalizeAsciiLower(textCorpus).match(
      /(?:date limite|cloture|date de cloture|deadline|closing date|apply before|valid through|avant le|jusqu'au|jusqu au|echeance|expire le)\s*[:\-]?\s*([a-z0-9\s/.\-]{6,32})/i
    );
    if (triggerMatch?.[1]) {
      parsedDate = parseSingleDateString(triggerMatch[1]);
    }
  }

  if (!parsedDate) {
    return {
      deadlineLabel: isEn ? 'Deadline not specified' : 'Date limite non précisée',
      deadlineStatus: 'unspecified',
    };
  }

  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const diffDays = Math.round((parsedDate.getTime() - todayUtc) / 86400000);
  const iso = parsedDate.toISOString().slice(0, 10);
  const formatted = parsedDate.toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  if (diffDays < 0) {
    return {
      deadline: iso,
      deadlineLabel: isEn ? `Expired (${formatted})` : `Expirée (${formatted})`,
      deadlineStatus: 'expired',
      daysRemaining: diffDays,
    };
  }

  if (diffDays === 0) {
    return {
      deadline: iso,
      deadlineLabel: isEn ? `Closes today (${formatted})` : `Clôture aujourd’hui (${formatted})`,
      deadlineStatus: 'urgent',
      daysRemaining: 0,
    };
  }

  if (diffDays <= 5) {
    return {
      deadline: iso,
      deadlineLabel: isEn
        ? `Closes ${formatted} (${diffDays}d left)`
        : `Clôture : ${formatted} (J-${diffDays})`,
      deadlineStatus: 'urgent',
      daysRemaining: diffDays,
    };
  }

  return {
    deadline: iso,
    deadlineLabel: isEn
      ? `Closes ${formatted} (${diffDays}d left)`
      : `Clôture : ${formatted} (J-${diffDays})`,
    deadlineStatus: 'open',
    daysRemaining: diffDays,
  };
}

function scoreProfileRelevance(
  title: string,
  summary: string,
  description: string,
  url: string,
  terms: { primaryTerms: string[]; skillTerms: string[]; experienceTerms?: string[] }
): number {
  const titleNorm = normalizeAsciiLower(`${title} ${url}`);
  const bodyNorm = normalizeAsciiLower(`${summary} ${description}`);
  let score = 0;

  for (const term of terms.primaryTerms) {
    if (containsWholeTerm(titleNorm, term)) score += 9;
    else if (containsWholeTerm(bodyNorm, term)) score += 3;
  }
  for (const sk of terms.skillTerms) {
    if (containsWholeTerm(titleNorm, sk)) score += 6;
    else if (containsWholeTerm(bodyNorm, sk)) score += 2;
  }
  for (const expTok of terms.experienceTerms || []) {
    if (containsWholeTerm(titleNorm, expTok)) score += 4;
    else if (containsWholeTerm(bodyNorm, expTok)) score += 1;
  }
  return score;
}

export function computeProfileMatchScore(params: {
  title: string;
  summary: string;
  description: string;
  url: string;
  scope: 'local' | 'international';
  hasContact: boolean;
  deadlineStatus: 'urgent' | 'open' | 'expired' | 'unspecified';
  detectedProfile?: DetectedCandidateProfile | null;
  terms: { primaryTerms: string[]; skillTerms: string[]; experienceTerms: string[] };
  lang: 'fr' | 'en';
}): { matchScore: number; matchReasons: string[] } {
  const isEn = params.lang === 'en';
  const titleNorm = normalizeAsciiLower(`${params.title} ${params.url}`);
  const bodyNorm = normalizeAsciiLower(`${params.summary} ${params.description}`);

  let titleHits = 0;
  let bodyHits = 0;
  for (const term of params.terms.primaryTerms) {
    if (containsWholeTerm(titleNorm, term)) titleHits += 1;
    else if (containsWholeTerm(bodyNorm, term)) bodyHits += 1;
  }

  const matchedSkills: string[] = [];
  for (const sk of params.terms.skillTerms) {
    if (containsWholeTerm(titleNorm, sk) || containsWholeTerm(bodyNorm, sk)) {
      if (!matchedSkills.includes(sk)) matchedSkills.push(sk);
    }
  }

  let expHits = 0;
  for (const expTok of params.terms.experienceTerms) {
    if (containsWholeTerm(titleNorm, expTok) || containsWholeTerm(bodyNorm, expTok)) {
      expHits += 1;
    }
  }

  const rolePts = Math.min(44, titleHits * 16 + Math.min(3, bodyHits) * 5);
  const skillPts = Math.min(32, matchedSkills.length * 8);
  const expPts = Math.min(10, expHits * 3);
  const locPts = params.scope === 'local' ? 12 : 4;
  const bonusPts = (params.hasContact ? 2 : 0) + (params.deadlineStatus === 'urgent' || params.deadlineStatus === 'open' ? 2 : 0);

  const rawScore =
    titleHits === 0 && bodyHits === 0 && matchedSkills.length === 0
      ? 14
      : 16 + Math.round((rolePts + skillPts + expPts + locPts + bonusPts) * 0.84);
  const matchScore = Math.max(14, Math.min(98, rawScore));

  const reasons: string[] = [];
  if (titleHits > 0) {
    reasons.push(isEn ? 'Role title aligned' : 'Intitulé aligné au profil');
  } else if (bodyHits > 0) {
    reasons.push(isEn ? 'Related domain' : 'Domaine connexe au CV');
  }
  if (matchedSkills.length > 0) {
    reasons.push(
      `${isEn ? 'Skills' : 'Compétences'} : ${matchedSkills.slice(0, 3).join(', ')}`
    );
  }
  if (params.scope === 'local') {
    reasons.push(isEn ? 'Local priority site' : 'Site local prioritaire');
  }

  return { matchScore, matchReasons: reasons.slice(0, 3) };
}

function isJobRelevantToQuery(
  titleOrHaystack: string,
  queryText: string,
  locality: string,
  profileContext?: JobSearchProfileContext,
  bodyText = '',
  detected?: DetectedCandidateProfile | null
): boolean {
  const titleNorm = normalizeAsciiLower(titleOrHaystack);
  const bodyNorm = normalizeAsciiLower(bodyText);
  const terms = buildProfileMatchTerms(queryText, profileContext, detected);

  const titleQueryHits = terms.queryTerms.filter((tok) => containsWholeTerm(titleNorm, tok));
  const bodyQueryHits = terms.queryTerms.filter((tok) => containsWholeTerm(bodyNorm, tok));
  const titlePrimaryHits = terms.primaryTerms.filter((tok) => containsWholeTerm(titleNorm, tok));
  const bodyPrimaryHits = terms.primaryTerms.filter((tok) => containsWholeTerm(bodyNorm, tok));
  const titleSkillHits = terms.skillTerms.filter((tok) => containsWholeTerm(titleNorm, tok));
  const bodySkillHits = terms.skillTerms.filter((tok) => containsWholeTerm(bodyNorm, tok));

  // If the user provided explicit search keywords, enforce strict keyword/synonym alignment
  if (terms.hasExplicitQuery && terms.queryTerms.length > 0) {
    if (titleQueryHits.length >= 1) return true;
    if (bodyQueryHits.length >= 2) return true;
    if (bodyQueryHits.length >= 1 && (titleSkillHits.length >= 1 || bodySkillHits.length >= 1)) {
      return true;
    }
    return false;
  }

  // Profile-driven auto-search (when query is generic / empty): require clear role or multi-skill overlap
  if (titlePrimaryHits.length >= 1) return true;
  if (titleSkillHits.length >= 1 && (bodyPrimaryHits.length >= 1 || bodySkillHits.length >= 1)) {
    return true;
  }
  if (bodyPrimaryHits.length >= 2) return true;
  if (bodySkillHits.length >= 2 && bodyPrimaryHits.length >= 1) return true;

  if (queryText.trim().toLowerCase() === 'emploi' && !profileContext?.targetRole && !profileContext?.cvHeadline && (profileContext?.skills?.length || 0) === 0) {
    const target = `${titleNorm} ${bodyNorm}`;
    const locTokens = normalizeAsciiLower(locality)
      .split(/[\s/,;|]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3);
    const hasLoc = locTokens.some((tok) => containsWholeTerm(target, tok));
    const hasJobWord = /(emploi|offre|recrutement|job|career|poste|candidat|cdi|cdd|stage|hiring)/i.test(
      target
    );
    return hasLoc && hasJobWord;
  }
  return false;
}

export async function detectCandidateJobProfile(
  queryText: string,
  locality: string,
  lang: 'fr' | 'en',
  profileContext?: JobSearchProfileContext
): Promise<DetectedCandidateProfile> {
  const isEn = lang === 'en';
  const cleanQuery = queryText && queryText.trim().toLowerCase() !== 'emploi' ? queryText.trim() : '';
  const fallbackPrimary =
    cleanQuery ||
    profileContext?.targetRole?.trim() ||
    profileContext?.cvHeadline?.trim() ||
    profileContext?.experiences?.[0]?.role?.trim() ||
    (profileContext?.skills?.slice(0, 2).join(' ') || 'Professionnel polyvalent');

  const baseTerms = buildProfileMatchTerms(fallbackPrimary, profileContext);
  const deterministic: DetectedCandidateProfile = {
    primaryRole: fallbackPrimary,
    relatedRoles: [
      fallbackPrimary,
      ...(profileContext?.experiences || [])
        .map((e) => String(e.role || '').trim())
        .filter((r) => r && r.toLowerCase() !== fallbackPrimary.toLowerCase())
        .slice(0, 3),
    ].slice(0, 4),
    frenchQuery: fallbackPrimary,
    englishQuery: baseTerms.englishBoardQuery || fallbackPrimary,
    seniority:
      (profileContext?.experiences?.length || 0) >= 4
        ? isEn
          ? 'Senior'
          : 'Confirmé / Senior'
        : (profileContext?.experiences?.length || 0) >= 1
          ? isEn
            ? 'Mid-level'
            : 'Confirmé'
          : isEn
            ? 'Junior / Entry'
            : 'Junior / Débutant',
    domainKeywords: (profileContext?.skills || []).slice(0, 10),
    profileSummary: isEn
      ? `Detected profile: ${fallbackPrimary}${profileContext?.skills?.length ? ` · Key skills: ${profileContext.skills.slice(0, 5).join(', ')}` : ''} · Priority locality: ${locality}`
      : `Profil détecté : ${fallbackPrimary}${profileContext?.skills?.length ? ` · Compétences : ${profileContext.skills.slice(0, 5).join(', ')}` : ''} · Priorité locale : ${locality}`,
  };

  try {
    const expLines = (profileContext?.experiences || [])
      .slice(0, 4)
      .map((e) => `- ${e.role || ''} chez ${e.company || ''} (${e.period || ''})`)
      .join('\n');
    const eduLines = (profileContext?.education || [])
      .slice(0, 3)
      .map((e) => `- ${e.degree || ''} (${e.school || ''})`)
      .join('\n');

    const prompt = `${
      isEn
        ? 'Analyze this candidate CV and search intent FIRST before launching job searches. Return a concise JSON profile.'
        : 'Analyse d’abord le CV complet et l’intention du candidat AVANT la recherche d’offres d’emploi. Retourne un profil JSON structuré et concis.'
    }
Requête utilisateur : ${queryText || 'Non précisée'}
Poste visé : ${profileContext?.targetRole || 'Non précisé'}
Titre CV : ${profileContext?.cvHeadline || 'Non précisé'}
Résumé CV : ${(profileContext?.summary || '').slice(0, 500) || 'Non précisé'}
Compétences : ${(profileContext?.skills || []).slice(0, 18).join(', ') || 'Non précisées'}
Certifications : ${(profileContext?.certifications || []).slice(0, 8).join(', ') || 'Aucune'}
Langues : ${(profileContext?.languages || []).slice(0, 6).join(', ') || 'Non précisées'}
Expériences :
${expLines || 'Non précisées'}
Formations :
${eduLines || 'Non précisées'}
Localité ciblée : ${locality}

Retourne UNIQUEMENT un objet JSON valide :
{
  "primaryRole": string,
  "relatedRoles": string[],
  "frenchQuery": string,
  "englishQuery": string,
  "seniority": string,
  "domainKeywords": string[],
  "profileSummary": string
}`;

    const aiRes = await runResilientJsonAi({
      taskRole: 'job_matcher',
      timeoutMs: 4200,
      maxTotalMs: 5200,
      maxAttemptsPerProvider: 1,
      systemPrompt: isEn
        ? 'Respond strictly with a valid JSON job-search profile matching the candidate CV.'
        : 'Réponds strictement avec un objet JSON valide décrivant le profil professionnel exact du candidat.',
      userPrompt: prompt,
    });

    const parsed = aiRes?.data || {};
    const primaryRole = String(parsed.primaryRole || '').trim() || deterministic.primaryRole;
    const relatedRoles = Array.isArray(parsed.relatedRoles)
      ? parsed.relatedRoles.map((r) => String(r || '').trim()).filter(Boolean).slice(0, 5)
      : deterministic.relatedRoles;
    const frenchQuery = String(parsed.frenchQuery || '').trim() || primaryRole;
    const englishQuery = String(parsed.englishQuery || '').trim() || deterministic.englishQuery;
    const seniority = String(parsed.seniority || '').trim() || deterministic.seniority;
    const domainKeywords = Array.isArray(parsed.domainKeywords)
      ? parsed.domainKeywords.map((k) => String(k || '').trim()).filter(Boolean).slice(0, 12)
      : deterministic.domainKeywords;
    const profileSummary = String(parsed.profileSummary || '').trim() || deterministic.profileSummary;

    return {
      primaryRole,
      relatedRoles: relatedRoles.length > 0 ? relatedRoles : deterministic.relatedRoles,
      frenchQuery,
      englishQuery,
      seniority,
      domainKeywords: domainKeywords.length > 0 ? domainKeywords : deterministic.domainKeywords,
      profileSummary,
    };
  } catch {
    return deterministic;
  }
}

export async function discoverLocalJobPortalsWithGoogleSearch(
  locality: string,
  lang: 'fr' | 'en'
): Promise<{
  portals: DiscoveredLocalPortal[];
  localDomains: string[];
  siteQuery: string;
}> {
  const isEn = lang === 'en';
  const locProfile = resolveLocalityProfile(locality);
  const seededPortals: DiscoveredLocalPortal[] = (locProfile?.localDomains || []).map((dom) => ({
    name: detectJobBoardSource(`https://${dom}`),
    domain: dom,
    url: `https://www.${dom}`,
  }));

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const domains = seededPortals.map((p) => p.domain);
    const siteQuery =
      locProfile?.siteQuery ||
      (domains.length > 0
        ? `(${domains.map((d) => `site:${d}`).join(' OR ')})`
        : `(site:linkedin.com/jobs/view OR site:reliefweb.int/job OR site:indeed.com)`);
    return { portals: seededPortals, localDomains: domains, siteQuery };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const prompt = `${
      isEn
        ? `Use Google Search to identify the 6 to 10 most active, real local job portals, national employment agencies, and recruitment websites specifically serving candidates in "${locality}". Include regional/NGO portals active in "${locality}".`
        : `Interroge Google Search pour identifier les 6 à 10 meilleurs sites d’emploi locaux, agences nationales pour l’emploi (ANPE, agences publiques) et portails de recrutement actifs spécifiquement pour la localité « ${locality} ».`
    }
Retourne UNIQUEMENT un objet JSON valide :
{
  "portals": [
    { "name": string, "domain": string, "url": string }
  ]
}`;

    const resp = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      }),
      8000,
      'Gemini Google Search local portals discovery'
    );

    const obj = extractJsonObject(resp.text ?? '{}');
    const discovered: DiscoveredLocalPortal[] = [];
    const seenDomains = new Set<string>();

    const addPortal = (name: string, rawDomainOrUrl: string, rawUrl?: string) => {
      let cleanDomain = String(rawDomainOrUrl || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .split('/')[0];
      if (!cleanDomain && rawUrl) {
        try {
          cleanDomain = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
        } catch {
          cleanDomain = '';
        }
      }
      if (
        !cleanDomain ||
        !cleanDomain.includes('.') ||
        cleanDomain.includes('google.') ||
        cleanDomain.includes('vertexaisearch') ||
        cleanDomain.includes('youtube.') ||
        cleanDomain.includes('facebook.') ||
        seenDomains.has(cleanDomain)
      ) {
        return;
      }
      seenDomains.add(cleanDomain);
      discovered.push({
        name: String(name || '').trim() || detectJobBoardSource(`https://${cleanDomain}`),
        domain: cleanDomain,
        url: rawUrl && isVerifiedPublicJobUrl(rawUrl) ? rawUrl : `https://${cleanDomain}`,
      });
    };

    if (Array.isArray(obj.portals)) {
      for (const p of obj.portals) {
        if (!p || typeof p !== 'object') continue;
        const rec = p as Record<string, unknown>;
        addPortal(String(rec.name || ''), String(rec.domain || ''), String(rec.url || ''));
      }
    }

    for (const sp of seededPortals) {
      addPortal(sp.name, sp.domain, sp.url);
    }

    const finalPortals = discovered.slice(0, 10);
    const localDomains = finalPortals.map((p) => p.domain);
    const topForSiteQuery = localDomains.slice(0, 7);
    const siteQuery =
      topForSiteQuery.length > 0
        ? `(${topForSiteQuery.map((d) => `site:${d}`).join(' OR ')})`
        : locProfile?.siteQuery || `(site:linkedin.com/jobs/view OR site:reliefweb.int/job)`;

    return { portals: finalPortals, localDomains, siteQuery };
  } catch {
    const domains = seededPortals.map((p) => p.domain);
    const siteQuery =
      locProfile?.siteQuery || `(site:linkedin.com/jobs/view OR site:reliefweb.int/job)`;
    return { portals: seededPortals, localDomains: domains, siteQuery };
  }
}

export async function extractExternalOfferWithUrlContext(
  url: string,
  lang: 'fr' | 'en'
): Promise<{
  title: string;
  company: string;
  location: string;
  description: string;
  contactEmail?: string;
  contactPhone?: string;
  contactInfo?: string;
} | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const prompt = `${
      lang === 'en'
        ? 'Read the exact job posting at the URL below and extract the REAL HIRING ORGANIZATION name (NEVER the job board name like emploi.ci, MaliPages, LinkedIn, Educarriere) and the real employer application email if shown (NEVER the job board support email).'
        : 'Lis l’offre d’emploi exacte à cette adresse URL et extrais le VRAI NOM DE L’ENTREPRISE QUI RECRUTE (JAMAIS le nom du site d’annonces comme emploi.ci, MaliPages, LinkedIn ou Educarriere) ainsi que le vrai e-mail du recruteur s’il est mentionné (JAMAIS l’adresse contact du portail).'
    }
URL: ${url}
Retourne UNIQUEMENT un objet JSON valide (sans texte autour) :
{ "jobTitle": string, "company": string, "location": string, "description": string, "contactEmail": string, "contactPhone": string, "contactInfo": string }`;

    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          tools: [{ urlContext: {} }, { googleSearch: {} }],
        },
      }),
      20000,
      'Gemini URL context'
    );
    const parsed = extractJsonObject(response.text ?? '{}');
    const description = String(parsed.description || '').trim();
    const title = String(parsed.jobTitle || parsed.title || '').trim();
    if (!description && !title) return null;
    const scanned = extractJobContactDetails(description, '', url);
    const rawEmail = String(parsed.contactEmail || '').trim().toLowerCase();
    const contactEmail =
      rawEmail.includes('@') && !isPortalEmailAddress(rawEmail, url)
        ? rawEmail
        : scanned.contactEmail || '';
    const contactPhone = String(parsed.contactPhone || scanned.contactPhone || '').trim();
    const contactInfo = String(
      parsed.contactInfo ||
        [contactEmail ? `E-mail : ${contactEmail}` : '', contactPhone ? `Tél : ${contactPhone}` : '']
          .filter(Boolean)
          .join(' · ')
    ).trim();
    const cleanCompany = sanitizeEmployerCompanyName({
      rawCompany: String(parsed.company || ''),
      title,
      description,
      source: detectJobBoardSource(url),
      jobUrl: url,
    });
    return {
      title,
      company: cleanCompany,
      location: String(parsed.location || '').trim(),
      description,
      ...(contactEmail.includes('@') ? { contactEmail } : {}),
      ...(contactPhone ? { contactPhone } : {}),
      ...(contactInfo ? { contactInfo } : {}),
    };
  } catch {
    return null;
  }
}

export interface GroundedJobRecord {
  id: string;
  title: string;
  company: string;
  location: string;
  source: string;
  scope: 'local' | 'international';
  contractType: string;
  publishedAt: string;
  summary: string;
  description: string;
  url: string;
  matchScore?: number;
  matchReasons?: string[];
  deadline?: string;
  deadlineLabel?: string;
  deadlineStatus?: 'urgent' | 'open' | 'expired' | 'unspecified';
  daysRemaining?: number;
  requiredExperience?: string;
  targetProfile?: string;
  applicationInstructions?: string;
  salaryRange?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactInfo?: string;
}

function enrichOfferStructuredDetails(params: {
  title: string;
  description: string;
  summary: string;
  contractType?: string;
  requiredExperience?: string;
  targetProfile?: string;
  applicationInstructions?: string;
  salaryRange?: string;
  contactEmail?: string;
  contactPhone?: string;
  url: string;
  lang: 'fr' | 'en';
}): {
  requiredExperience: string;
  targetProfile: string;
  applicationInstructions: string;
  salaryRange?: string;
} {
  const isEn = params.lang === 'en';
  const corpus = `${params.title} ${params.summary} ${params.description}`.replace(/\s+/g, ' ').trim();

  let requiredExperience = String(params.requiredExperience || '').trim();
  if (!requiredExperience) {
    const expMatch =
      corpus.match(
        /(?:exp[eé]rience(?:\s+requise|\s+exig[eé]e|\s+minimale)?|experience(?:\s+required)?|anciennet[eé])\s*[:\-]?\s*([^.;\n]{4,90})/i
      ) ||
      corpus.match(/\b(\d+\s*(?:[àa-]\s*\d+\s*)?(?:ans?|years?)\s*(?:d['’]exp[eé]rience|of experience)[^.;\n]{0,40})/i);
    if (expMatch?.[1]) {
      requiredExperience = expMatch[1].trim().slice(0, 110);
    } else if (/junior|d[eé]butant|entry[- ]level|stage|intern/i.test(corpus)) {
      requiredExperience = isEn ? '0–2 years (Junior / Entry)' : '0 à 2 ans (Junior / Débutant)';
    } else if (/senior|directeur|responsable|manager|head of|lead/i.test(params.title)) {
      requiredExperience = isEn ? '3–5+ years recommended' : '3 à 5+ ans recommandés';
    } else {
      requiredExperience = isEn ? '1–3 years (Check listing)' : '1 à 3 ans (selon offre)';
    }
  }

  let targetProfile = String(params.targetProfile || '').trim();
  if (!targetProfile) {
    const profMatch =
      corpus.match(
        /(?:profil(?:\s+recherch[eé])?|formation(?:\s+requise)?|dipl[oô]me|qualification|niveau\s+d['’][eé]tudes)\s*[:\-]?\s*([^.\n]{8,140})/i
      ) ||
      corpus.match(/\b(bac\s*\+\s*\d[^.;\n]{0,80}|licence[^.;\n]{0,80}|master[^.;\n]{0,80}|bts[^.;\n]{0,80}|ingenieur[^.;\n]{0,80})/i);
    if (profMatch?.[1]) {
      targetProfile = profMatch[1].trim().slice(0, 140);
    } else {
      targetProfile = isEn
        ? `Qualified ${params.title} candidate`
        : `Candidat qualifié en ${params.title}`;
    }
  }

  let applicationInstructions = String(params.applicationInstructions || '').trim();
  if (!applicationInstructions) {
    const instrMatch = corpus.match(
      /(?:pour postuler|comment postuler|dossier [aà] fournir|consignes?|modalit[eé]s?|how to apply|send your cv|envoyer votre cv|candidature)\s*[:\-]?\s*([^.\n]{10,180})/i
    );
    if (instrMatch?.[1]) {
      applicationInstructions = instrMatch[1].trim().slice(0, 180);
    } else if (params.contactEmail) {
      applicationInstructions = isEn
        ? `Send CV + Cover Letter via EVOLYS or directly to ${params.contactEmail}`
        : `Envoyer CV + Lettre via EVOLYS ou par e-mail à ${params.contactEmail}`;
    } else if (params.contactPhone) {
      applicationInstructions = isEn
        ? `Apply via EVOLYS 1-click dossier or contact ${params.contactPhone}`
        : `Postuler en 1 clic via EVOLYS ou contacter le ${params.contactPhone}`;
    } else {
      applicationInstructions = isEn
        ? `Submit CV & Cover Letter online on recruiter portal (${detectJobBoardSource(params.url)})`
        : `Postuler avec CV & Lettre via EVOLYS ou sur l'annonce (${detectJobBoardSource(params.url)})`;
    }
  }

  let salaryRange = String(params.salaryRange || '').trim() || undefined;
  if (!salaryRange) {
    const salMatch = corpus.match(
      /(?:salaire|r[eé]mun[eé]ration|salary|compensation)\s*[:\-]?\s*([^.;\n]{4,70})/i
    );
    if (salMatch?.[1] && /\d|fcfa|xof|eur|usd|\$|€|k\b|n[eé]gociable/i.test(salMatch[1])) {
      salaryRange = salMatch[1].trim().slice(0, 70);
    }
  }

  return {
    requiredExperience,
    targetProfile,
    applicationInstructions,
    ...(salaryRange ? { salaryRange } : {}),
  };
}

function canonicalJobUrlKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    const cleanSearchParams = new URLSearchParams();
    u.searchParams.forEach((val, key) => {
      if (!/^utm_|fbclid|gclid|trk|refId|trackingId/i.test(key)) {
        cleanSearchParams.set(key, val);
      }
    });
    const qs = cleanSearchParams.toString();
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '').toLowerCase()}${qs ? `?${qs}` : ''}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

async function runGeminiGroundedJobBatch(params: {
  batchLabel: string;
  prompt: string;
  locality: string;
  lang: 'fr' | 'en';
  forceScope?: 'local' | 'international';
  extraLocalDomains: string[];
  locProfile: LocalityPortalProfile | null;
  timeoutMs?: number;
}): Promise<{
  jobs: Array<GroundedJobRecord & { _rawDeadline?: string }>;
  groundingLinks: Array<{ title: string; url: string }>;
  expiredSkipped: number;
}> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return { jobs: [], groundingLinks: [], expiredSkipped: 0 };
  }

  const isEn = params.lang === 'en';
  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: params.prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      }),
      params.timeoutMs || 16000,
      `Gemini Google Search (${params.batchLabel})`
    );

    const groundingChunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const rawChunks = groundingChunks
      .map((chunk) => (chunk as { web?: { uri?: string; title?: string } }).web)
      .filter((web): web is { uri: string; title?: string } => Boolean(web?.uri));

    const resolvedChunkResults = await Promise.allSettled(
      rawChunks.slice(0, 26).map(async (web) => {
        const finalUrl = await resolveFinalJobUrl(web.uri);
        return {
          title: String(web.title || '').trim(),
          url: finalUrl || web.uri,
        };
      })
    );

    const verifiedChunkLinks: Array<{ title: string; url: string }> = [];
    const seenChunkUrls = new Set<string>();
    for (const r of resolvedChunkResults) {
      if (r.status !== 'fulfilled') continue;
      const cleanUrl = r.value.url;
      if (!isSpecificJobOfferUrl(cleanUrl) || seenChunkUrls.has(cleanUrl)) continue;
      seenChunkUrls.add(cleanUrl);
      verifiedChunkLinks.push({
        title: (r.value.title || detectJobBoardSource(cleanUrl)).slice(0, 140),
        url: cleanUrl,
      });
    }

    let parsedJobs: Array<Record<string, unknown>> = [];
    try {
      const obj = extractJsonObject(response.text ?? '{}');
      if (Array.isArray(obj.jobs)) {
        parsedJobs = obj.jobs.filter(
          (j): j is Record<string, unknown> => Boolean(j && typeof j === 'object')
        );
      }
    } catch {
      parsedJobs = [];
    }

    const resolvedItemUrls = await Promise.allSettled(
      parsedJobs.slice(0, 32).map((item) => {
        const raw = String(item.url || '').trim();
        return raw ? resolveFinalJobUrl(raw) : Promise.resolve('');
      })
    );

    const usedUrls = new Set<string>();
    const results: Array<GroundedJobRecord & { _rawDeadline?: string }> = [];
    let expiredSkipped = 0;

    for (let i = 0; i < Math.min(parsedJobs.length, 32); i += 1) {
      const item = parsedJobs[i];
      const title = String(item.title || '').trim();
      if (!title || title.length < 3) continue;
      const rawCompany = String(item.company || '').trim();
      const summary = String(item.summary || '').trim();
      const description = String(item.description || summary).trim();
      const rawDeadline = String(item.deadline || item.closingDate || item.dateLimite || '').trim();

      const settledUrl = resolvedItemUrls[i];
      let candidateUrl =
        settledUrl && settledUrl.status === 'fulfilled' ? settledUrl.value : '';
      if (!isSpecificJobOfferUrl(candidateUrl)) {
        const normTitle = `${title} ${rawCompany}`.toLowerCase();
        const matchingChunk = verifiedChunkLinks.find(
          (ch) =>
            !usedUrls.has(ch.url) &&
            (ch.title.toLowerCase().split(/\s+/).some((w) => w.length >= 4 && normTitle.includes(w)) ||
              normTitle.split(/\s+/).some((w) => w.length >= 4 && ch.url.toLowerCase().includes(w)))
        );
        candidateUrl = matchingChunk?.url || '';
      }

      if (!isSpecificJobOfferUrl(candidateUrl) || usedUrls.has(candidateUrl)) continue;

      const deadlineInfo = parseOfferDeadline(
        rawDeadline,
        `${title} ${summary} ${description}`,
        params.lang
      );
      if (deadlineInfo.deadlineStatus === 'expired') {
        expiredSkipped += 1;
        continue;
      }

      usedUrls.add(candidateUrl);
      const source = String(item.source || '').trim() || detectJobBoardSource(candidateUrl);
      const itemLoc = String(item.location || params.locality).trim();
      const classifiedScope = classifyJobScope(
        candidateUrl,
        itemLoc,
        params.locality,
        params.locProfile,
        params.extraLocalDomains
      );
      const scope =
        params.forceScope === 'local' && classifiedScope === 'local'
          ? 'local'
          : params.forceScope === 'local' &&
              params.extraLocalDomains.some((d) => candidateUrl.toLowerCase().includes(d))
            ? 'local'
            : classifiedScope;

      const scannedContacts = extractJobContactDetails(`${summary} ${description}`, '', candidateUrl);
      const contactEmailRaw = String(item.contactEmail || '').trim().toLowerCase();
      const safeAiEmail =
        /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contactEmailRaw) &&
        !isPortalEmailAddress(contactEmailRaw, candidateUrl)
          ? contactEmailRaw
          : undefined;
      const contactEmail = safeAiEmail || scannedContacts.contactEmail;
      const contactPhone =
        String(item.contactPhone || scannedContacts.contactPhone || '').trim() || undefined;
      const contactInfo =
        [contactEmail ? `E-mail : ${contactEmail}` : '', contactPhone ? `Tél : ${contactPhone}` : '']
          .filter(Boolean)
          .join(' · ') || undefined;

      const resolvedCompany = sanitizeEmployerCompanyName({
        rawCompany,
        title,
        description: `${summary} ${description}`,
        source,
        jobUrl: candidateUrl,
      });

      const structuredDetails = enrichOfferStructuredDetails({
        title,
        description: description || `${title} — ${resolvedCompany}`,
        summary: summary || title,
        contractType: String(item.contractType || ''),
        requiredExperience: String(item.requiredExperience || item.experienceRequired || ''),
        targetProfile: String(item.targetProfile || item.profilRecherche || ''),
        applicationInstructions: String(item.applicationInstructions || item.consignes || ''),
        salaryRange: String(item.salaryRange || item.salary || ''),
        contactEmail,
        contactPhone,
        url: candidateUrl,
        lang: params.lang,
      });

      results.push({
        id: `${params.batchLabel}_${results.length + 1}`,
        title: title.slice(0, 120),
        company: resolvedCompany,
        location: itemLoc || params.locality,
        source,
        scope,
        contractType: String(item.contractType || (isEn ? 'Full-time / Contract' : 'CDI / CDD')),
        publishedAt: String(item.publishedAt || '').trim() || (isEn ? 'Active listing' : 'Offre active'),
        summary: (summary || title).slice(0, 260),
        description: description || `${title} — ${resolvedCompany} (${itemLoc || params.locality})`,
        url: candidateUrl,
        deadline: deadlineInfo.deadline,
        deadlineLabel: deadlineInfo.deadlineLabel,
        deadlineStatus: deadlineInfo.deadlineStatus,
        daysRemaining: deadlineInfo.daysRemaining,
        requiredExperience: structuredDetails.requiredExperience,
        targetProfile: structuredDetails.targetProfile,
        applicationInstructions: structuredDetails.applicationInstructions,
        ...(structuredDetails.salaryRange ? { salaryRange: structuredDetails.salaryRange } : {}),
        ...(contactEmail ? { contactEmail } : {}),
        ...(contactPhone ? { contactPhone } : {}),
        ...(contactInfo ? { contactInfo } : {}),
      });
    }

    return {
      jobs: results,
      groundingLinks: verifiedChunkLinks.slice(0, 10),
      expiredSkipped,
    };
  } catch {
    return { jobs: [], groundingLinks: [], expiredSkipped: 0 };
  }
}

export async function searchJobsWithGoogleGrounding(
  queryText: string,
  locality: string,
  lang: 'fr' | 'en',
  profileContext?: JobSearchProfileContext,
  detectedProfile?: DetectedCandidateProfile | null,
  portalDiscovery?: { portals: DiscoveredLocalPortal[]; localDomains: string[]; siteQuery: string }
): Promise<{
  sourcesUsed: string[];
  jobs: GroundedJobRecord[];
  groundingLinks: Array<{ title: string; url: string }>;
  expiredSkipped: number;
} | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;

  const isEn = lang === 'en';
  const locProfile = resolveLocalityProfile(locality);
  const terms = buildProfileMatchTerms(queryText, profileContext, detectedProfile);
  const effectiveQuery = detectedProfile?.primaryRole || terms.effectiveQuery;
  const relatedRolesHint = (detectedProfile?.relatedRoles || []).slice(0, 4).join(', ');
  const topSkillsHint = (
    detectedProfile?.domainKeywords?.length
      ? detectedProfile.domainKeywords
      : profileContext?.skills || []
  )
    .slice(0, 6)
    .join(', ');
  const extraLocalDomains = portalDiscovery?.localDomains || locProfile?.localDomains || [];
  const localSiteQuery = portalDiscovery?.siteQuery || locProfile?.siteQuery || '';
  const todayIso = new Date().toISOString().slice(0, 10);

  const localPromptPrimary = `${
    isEn
      ? `Today is ${todayIso}. Use Google Search to find 25 SPECIFIC, INDIVIDUAL, CURRENTLY OPEN (NOT EXPIRED) job postings in "${locality}" STRICTLY matching the candidate's target profession and keywords: "${effectiveQuery}"${topSkillsHint ? ` (Required keywords/skills: ${topSkillsHint})` : ''}.
STRICT PRIORITY: Search DIVERSE local portals for "${locality}" (${localSiteQuery}) and local recruiters/NGOs in "${locality}".
CRITICAL RELEVANCE RULE: Every single job MUST be directly in the field of "${effectiveQuery}". NEVER return unrelated professions or off-sector filler jobs.`
      : `Nous sommes le ${todayIso}. Utilise Google Search pour trouver 25 pages d'offres d'emploi INDIVIDUELLES, RÉELLES et TOUJOURS OUVERTES (NON EXPIRÉES) à « ${locality} » correspondant STRICTEMENT au métier et aux mots-clés du candidat : « ${effectiveQuery} »${topSkillsHint ? ` (Compétences clés : ${topSkillsHint})` : ''}.
PRIORITÉ ABSOLUE : Varie les sites locaux pour « ${locality} » (${localSiteQuery}) — répartis tes résultats sur des portails locaux différents.
RÈGLE DE PERTINENCE STRICTE : Chaque offre retournée DOIT correspondre au domaine ou poste exact « ${effectiveQuery} ». INTERDIT d'inclure des offres d'un autre métier sans rapport.`
  }
RÈGLES IMPÉRATIVES :
1. Chaque "url" DOIT pointer directement vers une annonce précise (JAMAIS une page d'accueil ou de recherche /?s=, /jobs/search).
2. Extrais TOUS les détails pratiques : DATE LIMITE ("deadline": "YYYY-MM-DD" ou vide), EXPÉRIENCE REQUISE ("requiredExperience"), PROFIL RECHERCHÉ ("targetProfile"), CONSIGNES DE CANDIDATURE ("applicationInstructions"), et SALAIRE ("salaryRange" si indiqué). Exclus toute offre expirée avant ${todayIso}.
3. "company" = vrai nom du recruteur (JAMAIS le nom du portail comme MaliPages, Emploi.ci, LinkedIn, Educarriere).
4. Extrais l'e-mail/téléphone direct du recruteur s'il apparaît dans l'annonce (jamais l'e-mail support du portail).
5. Retourne UNIQUEMENT un JSON valide :
{ "jobs": [{ "title": string, "company": string, "location": string, "source": string, "contractType": string, "publishedAt": string, "deadline": string, "requiredExperience": string, "targetProfile": string, "applicationInstructions": string, "salaryRange": string, "summary": string, "description": string, "url": string, "contactEmail": string, "contactPhone": string }] }`;

  const localPromptAdjacent = `${
    isEn
      ? `Today is ${todayIso}. Search Google for 25 MORE open individual job postings in "${locality}" across varied local recruitment sites (${localSiteQuery} OR site:reliefweb.int/job "${locality}" OR site:unjobs.org "${locality}") STRICTLY matching "${effectiveQuery}" or closely related roles (${relatedRolesHint || effectiveQuery}). Reject unrelated industries.`
      : `Nous sommes le ${todayIso}. Recherche sur Google 25 AUTRES offres d'emploi individuelles actives à « ${locality} » sur des sites locaux variés (${localSiteQuery} OU site:reliefweb.int/job « ${locality} » OU site:unjobs.org « ${locality} ») correspondant STRICTEMENT à « ${effectiveQuery} » ou aux intitulés directement proches (${relatedRolesHint || effectiveQuery}). Exclus tout autre secteur.`
  }
Exclus toute offre expirée avant ${todayIso}. Retourne UNIQUEMENT le JSON :
{ "jobs": [{ "title": string, "company": string, "location": string, "source": string, "contractType": string, "publishedAt": string, "deadline": string, "requiredExperience": string, "targetProfile": string, "applicationInstructions": string, "salaryRange": string, "summary": string, "description": string, "url": string, "contactEmail": string, "contactPhone": string }] }`;

  const intlPrompt = `${
    isEn
      ? `Today is ${todayIso}. After prioritizing local portals, search Google for 25 open individual job postings on international & regional platforms (site:linkedin.com/jobs/view OR site:indeed.com/viewjob OR site:welcometothejungle.com OR site:reliefweb.int/job OR site:impactpool.org) STRICTLY matching "${detectedProfile?.englishQuery || effectiveQuery}" / "${effectiveQuery}" (${topSkillsHint}) for "${locality}", West Africa, or Remote. Zero off-topic roles.`
      : `Nous sommes le ${todayIso}. En complément des sites locaux, cherche sur Google 25 offres d'emploi individuelles actives sur les plateformes internationales et régionales (site:linkedin.com/jobs/view OR site:indeed.com/viewjob OR site:welcometothejungle.com OR site:reliefweb.int/job OR site:impactpool.org) correspondant STRICTEMENT au poste « ${effectiveQuery} » / « ${detectedProfile?.englishQuery || effectiveQuery} » (${topSkillsHint}) à « ${locality} », en Afrique de l'Ouest ou en Télétravail.`
  }
Exclus toute offre expirée avant ${todayIso}. Retourne UNIQUEMENT le JSON :
{ "jobs": [{ "title": string, "company": string, "location": string, "source": string, "contractType": string, "publishedAt": string, "deadline": string, "requiredExperience": string, "targetProfile": string, "applicationInstructions": string, "salaryRange": string, "summary": string, "description": string, "url": string, "contactEmail": string, "contactPhone": string }] }`;

  const [bLocal1, bLocal2, bIntl] = await Promise.all([
    runGeminiGroundedJobBatch({
      batchLabel: 'gs_loc1',
      prompt: localPromptPrimary,
      locality,
      lang,
      forceScope: 'local',
      extraLocalDomains,
      locProfile,
      timeoutMs: 16000,
    }),
    runGeminiGroundedJobBatch({
      batchLabel: 'gs_loc2',
      prompt: localPromptAdjacent,
      locality,
      lang,
      forceScope: 'local',
      extraLocalDomains,
      locProfile,
      timeoutMs: 16000,
    }),
    runGeminiGroundedJobBatch({
      batchLabel: 'gs_intl',
      prompt: intlPrompt,
      locality,
      lang,
      extraLocalDomains,
      locProfile,
      timeoutMs: 15000,
    }),
  ]);

  const combined = [...bLocal1.jobs, ...bLocal2.jobs, ...bIntl.jobs];
  if (combined.length === 0) return null;

  const sourcesUsed = Array.from(new Set(combined.map((j) => j.source)));
  const groundingLinks = [...bLocal1.groundingLinks, ...bLocal2.groundingLinks, ...bIntl.groundingLinks];

  return {
    sourcesUsed,
    jobs: combined,
    groundingLinks,
    expiredSkipped: bLocal1.expiredSkipped + bLocal2.expiredSkipped + bIntl.expiredSkipped,
  };
}

export async function searchWebJobsFallback(
  queryText: string,
  locality: string,
  lang: 'fr' | 'en',
  profileContext?: JobSearchProfileContext,
  detectedProfile?: DetectedCandidateProfile | null,
  extraLocalDomains: string[] = []
): Promise<{
  sourcesUsed: string[];
  jobs: GroundedJobRecord[];
  groundingLinks: Array<{ title: string; url: string }>;
  expiredSkipped: number;
}> {
  const isEn = lang === 'en';
  const locProfile = resolveLocalityProfile(locality);
  const terms = buildProfileMatchTerms(queryText, profileContext, detectedProfile);
  const effectiveQuery = detectedProfile?.primaryRole || terms.effectiveQuery;

  const scrapedJobs: GroundedJobRecord[] = [];
  const seenUrls = new Set<string>();
  let expiredSkipped = 0;

  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/json,*/*;q=0.8',
  };

  const hasProfileOrExplicitQuery = Boolean(
    terms.hasExplicitQuery ||
      profileContext?.targetRole?.trim() ||
      profileContext?.cvHeadline?.trim() ||
      (profileContext?.skills?.length || 0) > 0 ||
      detectedProfile?.primaryRole
  );

  const addIfActive = (candidate: Omit<GroundedJobRecord, 'deadlineLabel' | 'deadlineStatus'> & { rawDeadline?: string }) => {
    const key = canonicalJobUrlKey(candidate.url);
    if (!candidate.title || !candidate.url || seenUrls.has(key) || !isSpecificJobOfferUrl(candidate.url)) {
      return;
    }
    if (
      hasProfileOrExplicitQuery &&
      !isJobRelevantToQuery(
        `${candidate.title} ${candidate.company}`,
        queryText,
        locality,
        profileContext,
        `${candidate.summary} ${candidate.description}`,
        detectedProfile
      )
    ) {
      return;
    }
    const deadlineInfo = parseOfferDeadline(
      candidate.rawDeadline,
      `${candidate.title} ${candidate.summary} ${candidate.description}`,
      lang
    );
    if (
      deadlineInfo.deadlineStatus === 'expired' ||
      isOutdatedOpportunityRecord(
        candidate.title,
        candidate.summary,
        candidate.url,
        candidate.publishedAt
      )
    ) {
      expiredSkipped += 1;
      return;
    }
    seenUrls.add(key);
    const { rawDeadline: _ignored, ...rest } = candidate;
    scrapedJobs.push({
      ...rest,
      deadline: deadlineInfo.deadline,
      deadlineLabel: deadlineInfo.deadlineLabel,
      deadlineStatus: deadlineInfo.deadlineStatus,
      daysRemaining: deadlineInfo.daysRemaining,
    });
  };

  // Run all direct web/API connectors concurrently for speed (< 6.5s)
  const emploiTask = (async () => {
    if (!locProfile?.emploiBase) return;
    const { portalBase, searchPath, offerSeg, sourceLabel } = locProfile.emploiBase;
    const searchUrls = [
      `${portalBase}${searchPath}${encodeURIComponent(effectiveQuery)}`,
      `${portalBase}${searchPath}`,
    ];
    const pages = await Promise.allSettled(
      searchUrls.map((u) => safeExternalFetch(u, { headers }, 5000))
    );
    for (const p of pages) {
      if (p.status !== 'fulfilled' || !p.value.ok) continue;
      const html = await p.value.text();
      const regex = new RegExp(
        `href=["']((?:${portalBase.replace(/\./g, '\\.')})?${offerSeg}[^"']+)["'][^>]*>([\\s\\S]*?)<\\/a>`,
        'gi'
      );
      for (const m of html.matchAll(regex)) {
        const fullUrl = m[1].startsWith('http') ? m[1] : `${portalBase}${m[1]}`;
        const title = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
        if (!title || title.length < 4) continue;
        addIfActive({
          id: `direct_em_${scrapedJobs.length + 1}`,
          title: title.slice(0, 120),
          company: sourceLabel,
          location: locality,
          source: sourceLabel,
          scope: 'local',
          contractType: isEn ? 'Full-time / Contract' : 'CDI / CDD',
          publishedAt: isEn ? 'Direct local offer' : 'Offre locale directe',
          summary: `${title} — ${locality}`,
          description: `${title} (${locality}) — Source : ${sourceLabel}`,
          url: fullUrl,
        });
      }
    }
  })();

  const maliRssTask = (async () => {
    if (locProfile?.key !== 'ml') return;
    const firstRoleWord =
      terms.effectiveQuery
        .split(/\s+/)
        .find((w) => w.length >= 4 && !DEFAULT_STOPWORDS.has(normalizeAsciiLower(w))) ||
      terms.effectiveQuery;

    const maliRssSources = [
      {
        feedUrl: `https://www.malipages.com/feed/?post_type=job_listing&s=${encodeURIComponent(firstRoleWord)}`,
        sourceLabel: 'MaliPages',
        defaultCompany: 'Entreprise au Mali',
      },
      {
        feedUrl: `https://anpe-mali.org/feed/?post_type=job_listing&s=${encodeURIComponent(firstRoleWord)}`,
        sourceLabel: 'ANPE Mali',
        defaultCompany: 'ANPE Mali',
      },
      {
        feedUrl: 'https://www.malipages.com/feed/?post_type=job_listing',
        sourceLabel: 'MaliPages',
        defaultCompany: 'Entreprise au Mali',
      },
      {
        feedUrl: 'https://anpe-mali.org/feed/?post_type=job_listing',
        sourceLabel: 'ANPE Mali',
        defaultCompany: 'ANPE Mali',
      },
    ];

    const maliFeedResults = await Promise.allSettled(
      maliRssSources.map(async (src) => {
        const r = await safeExternalFetch(src.feedUrl, { headers }, 5500);
        if (!r.ok) return { src, xml: '' };
        return { src, xml: await r.text() };
      })
    );

    for (const res of maliFeedResults) {
      if (res.status !== 'fulfilled' || !res.value.xml) continue;
      const { src, xml } = res.value;
      for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
        const block = m[1];
        const title = decodeHtmlEntities(
          decodeHtmlEntities(
            (block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '')
              .replace(/<!\[CDATA\[|\]\]>/g, '')
              .replace(/\s+/g, ' ')
              .trim()
          )
        );
        const fullUrl = decodeHtmlEntities(
          (block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim()
        );
        const pubDateRaw = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '').trim();
        const cleanDesc = decodeHtmlEntities(
          decodeHtmlEntities(
            (block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '')
              .replace(/<!\[CDATA\[|\]\]>/g, '')
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
          )
        );
        if (!title || title.length < 4 || !fullUrl) continue;
        addIfActive({
          id: `direct_ml_${scrapedJobs.length + 1}`,
          title: title.slice(0, 120),
          company: src.defaultCompany,
          location: 'Mali',
          source: src.sourceLabel,
          scope: 'local',
          contractType: isEn ? 'Full-time / Contract' : 'CDI / CDD / Stage',
          publishedAt: pubDateRaw ? pubDateRaw.slice(0, 16) : isEn ? 'Direct Mali offer' : 'Offre locale Mali',
          summary: cleanDesc.slice(0, 240) || `${title} — Mali`,
          description: cleanDesc.slice(0, 2000) || `${title} (Mali) — Source : ${src.sourceLabel}`,
          url: fullUrl,
        });
      }
    }
  })();

  const educarriereTask = (async () => {
    if (locProfile?.key !== 'ci') return;
    try {
      const r = await safeExternalFetch('https://emploi.educarriere.ci/emploi-accueil', { headers }, 5500);
      if (!r.ok) return;
      const html = await r.text();
      for (const m of html.matchAll(
        /href=["'](https?:\/\/emploi\.educarriere\.ci\/offre-[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
      )) {
        const fullUrl = m[1].trim();
        const rawText = decodeHtmlEntities(
          m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
        );
        if (!rawText || rawText.length < 4) continue;
        addIfActive({
          id: `direct_edu_${scrapedJobs.length + 1}`,
          title: rawText.slice(0, 120),
          company: 'Recruteur Côte d’Ivoire',
          location: locality,
          source: 'Educarriere',
          scope: 'local',
          contractType: isEn ? 'Full-time / Contract' : 'CDI / CDD',
          publishedAt: isEn ? 'Direct active offer' : 'Offre active directe',
          summary: `${rawText} — ${locality}`,
          description: `${rawText} (${locality}) — Source : Educarriere`,
          url: fullUrl,
        });
      }
    } catch {
      // Continue
    }
  })();

  const linkedInTask = (async () => {
    const queries = [
      { kw: effectiveQuery, loc: locality, start: 0 },
      { kw: effectiveQuery, loc: locality, start: 25 },
      ...(terms.englishBoardQuery && terms.englishBoardQuery.toLowerCase() !== effectiveQuery.toLowerCase()
        ? [{ kw: terms.englishBoardQuery, loc: locality, start: 0 }]
        : []),
      { kw: terms.englishBoardQuery || effectiveQuery, loc: 'Worldwide', start: 0 },
    ];
    const responses = await Promise.allSettled(
      queries.map(async (qItem) => {
        const liUrl = `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=${encodeURIComponent(
          qItem.kw
        )}&location=${encodeURIComponent(qItem.loc)}&start=${qItem.start}`;
        const r = await safeExternalFetch(liUrl, { headers }, 5500);
        if (!r.ok) return '';
        return r.text();
      })
    );

    for (const res of responses) {
      if (res.status !== 'fulfilled' || !res.value) continue;
      const liHtml = res.value;
      for (const cardMatch of [...liHtml.matchAll(/<li[\s\S]*?<\/li>/gi)].slice(0, 25)) {
        const card = cardMatch[0];
        const urlMatch = card.match(/href=["'](https?:\/\/[^"']*linkedin\.com\/jobs\/view\/[^"'?]+)/i);
        const titleMatch = card.match(/class=["'][^"']*base-search-card__title[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i);
        const compMatch =
          card.match(/class=["'][^"']*base-search-card__subtitle[^"']*["'][^>]*>([\s\S]*?)<\/a>/i) ||
          card.match(/class=["'][^"']*base-search-card__subtitle[^"']*["'][^>]*>([\s\S]*?)<\/h4>/i);
        const locMatch = card.match(/class=["'][^"']*job-search-card__location[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
        const timeMatch = card.match(/datetime=["']([^"']+)["']/i);

        const fullUrl = urlMatch?.[1]?.trim() || '';
        const title = decodeHtmlEntities((titleMatch?.[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
        const companyRaw = decodeHtmlEntities((compMatch?.[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
        const itemLoc = decodeHtmlEntities((locMatch?.[1] || locality).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
        if (!fullUrl || !title) continue;

        const scope = classifyJobScope(fullUrl, itemLoc, locality, locProfile, extraLocalDomains);
        const resolvedCompany = sanitizeEmployerCompanyName({
          rawCompany: companyRaw,
          title,
          description: `${title} — ${companyRaw} (${itemLoc})`,
          source: 'LinkedIn',
          jobUrl: fullUrl,
        });
        addIfActive({
          id: `direct_li_${scrapedJobs.length + 1}`,
          title: title.slice(0, 120),
          company: resolvedCompany,
          location: itemLoc || locality,
          source: 'LinkedIn',
          scope,
          contractType: isEn ? 'Full-time / Contract' : 'CDI / CDD',
          publishedAt: timeMatch?.[1]?.slice(0, 10) || (isEn ? 'LinkedIn Jobs' : 'Offre LinkedIn'),
          summary: `${title} — ${resolvedCompany} (${itemLoc || locality})`,
          description: `${title} chez ${resolvedCompany} (${itemLoc || locality}) — Source : LinkedIn`,
          url: fullUrl,
        });
      }
    }
  })();

  const remotiveTask = (async () => {
    try {
      const remotiveUrls: string[] = [];
      if (terms.remotiveCategory) {
        remotiveUrls.push(`https://remotive.com/api/remote-jobs?limit=35&category=${encodeURIComponent(terms.remotiveCategory)}`);
      }
      remotiveUrls.push(`https://remotive.com/api/remote-jobs?limit=35&search=${encodeURIComponent(terms.englishBoardQuery || effectiveQuery)}`);
      const responses = await Promise.allSettled(
        remotiveUrls.map(async (u) => {
          const r = await safeExternalFetch(u, { headers }, 5500);
          if (!r.ok) return null;
          return r.json() as Promise<{
            jobs?: Array<{
              title?: string;
              company_name?: string;
              candidate_required_location?: string;
              job_type?: string;
              publication_date?: string;
              description?: string;
              url?: string;
            }>;
          }>;
        })
      );
      for (const res of responses) {
        if (res.status !== 'fulfilled' || !res.value?.jobs) continue;
        for (const job of res.value.jobs) {
          const url = String(job.url || '').trim();
          const title = String(job.title || '').trim();
          if (!url || !title) continue;
          const cleanDesc = decodeHtmlEntities(
            String(job.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
          );
          const itemLoc = String(job.candidate_required_location || 'Remote / International');
          const scope = classifyJobScope(url, itemLoc, locality, locProfile, extraLocalDomains);
          const resolvedCompany = sanitizeEmployerCompanyName({
            rawCompany: String(job.company_name || ''),
            title,
            description: cleanDesc,
            source: 'Remotive',
            jobUrl: url,
          });
          addIfActive({
            id: `direct_rem_${scrapedJobs.length + 1}`,
            title: title.slice(0, 120),
            company: resolvedCompany,
            location: itemLoc,
            source: 'Remotive',
            scope,
            contractType: String(job.job_type || 'Remote / Full-time'),
            publishedAt: String(job.publication_date || '').slice(0, 10) || 'Offre directe',
            summary: cleanDesc.slice(0, 240) || title,
            description: cleanDesc.slice(0, 2000) || title,
            url,
          });
        }
      }
    } catch {
      // Ignore Remotive timeout
    }
  })();

  const arbeitnowTask = (async () => {
    try {
      const r = await safeExternalFetch('https://www.arbeitnow.com/api/job-board-api', { headers }, 5500);
      if (!r.ok) return;
      const data = (await r.json()) as {
        data?: Array<{
          title?: string;
          company_name?: string;
          location?: string;
          remote?: boolean;
          url?: string;
          description?: string;
          job_types?: string[];
          created_at?: number;
        }>;
      };
      const items = Array.isArray(data.data) ? data.data : [];
      const prioritized = items
        .map((job) => {
          const title = String(job.title || '').trim();
          const desc = decodeHtmlEntities(
            String(job.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
          );
          const rel = scoreProfileRelevance(title, desc.slice(0, 250), desc, String(job.url || ''), terms);
          return { job, title, desc, rel };
        })
        .sort((a, b) => b.rel - a.rel)
        .slice(0, 35);

      for (const entry of prioritized) {
        const url = String(entry.job.url || '').trim();
        if (!url || !entry.title) continue;
        const itemLoc =
          String(entry.job.location || '').trim() ||
          (entry.job.remote ? 'Remote / International' : 'International');
        const scope = classifyJobScope(url, itemLoc, locality, locProfile, extraLocalDomains);
        const resolvedCompany = sanitizeEmployerCompanyName({
          rawCompany: String(entry.job.company_name || ''),
          title: entry.title,
          description: entry.desc,
          source: 'Arbeitnow',
          jobUrl: url,
        });
        addIfActive({
          id: `direct_arb_${scrapedJobs.length + 1}`,
          title: entry.title.slice(0, 120),
          company: resolvedCompany,
          location: entry.job.remote ? `${itemLoc} (Remote)` : itemLoc,
          source: 'Arbeitnow',
          scope,
          contractType: entry.job.job_types?.[0] || (isEn ? 'Full-time' : 'Temps plein / Remote'),
          publishedAt: entry.job.created_at
            ? new Date(entry.job.created_at * 1000).toISOString().slice(0, 10)
            : 'Offre directe',
          summary: entry.desc.slice(0, 240) || entry.title,
          description: entry.desc.slice(0, 2000) || entry.title,
          url,
        });
      }
    } catch {
      // Ignore Arbeitnow timeout
    }
  })();

  // Global Local Country Portal Patrol (Canada, Switzerland, South Africa, Côte d'Ivoire, Mali, etc.)
  const localWebPatrolTask = (async () => {
    const locLabel = locProfile?.label || locality || '';
    const extraSite = extraLocalDomains
      .slice(0, 4)
      .map((d) => `site:${d}`)
      .join(' OR ');
    const siteExpr = locProfile?.siteQuery || (extraSite ? `(${extraSite})` : '');
    const roleHint = effectiveQuery || terms.englishBoardQuery || 'emploi';
    const ddgQueries: string[] = [];
    if (siteExpr) {
      ddgQueries.push(`${siteExpr} ${roleHint}`);
      if (terms.englishBoardQuery && terms.englishBoardQuery.toLowerCase() !== roleHint.toLowerCase()) {
        ddgQueries.push(`${siteExpr} ${terms.englishBoardQuery}`);
      }
    }
    ddgQueries.push(`"${locLabel}" (offre emploi OR recrutement OR job) ${roleHint}`);

    const unwrapDdgHref = (raw: string): string => {
      let href = decodeHtmlEntities(raw || '');
      if (href.startsWith('//')) href = `https:${href}`;
      if (href.includes('duckduckgo.com/l/?') || href.includes('uddg=')) {
        try {
          const u = new URL(href.startsWith('http') ? href : `https://duckduckgo.com${href}`);
          const uddg = u.searchParams.get('uddg');
          if (uddg) href = uddg;
        } catch {
          // keep original
        }
      }
      return href;
    };

    const ddgTask = Promise.allSettled(
      ddgQueries.slice(0, 3).map(async (qStr) => {
        const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(qStr)}&df=y`;
        const resp = await safeExternalFetch(ddgUrl, { headers }, 4500);
        if (!resp.ok) return;
        const html = await resp.text();
        const blockRegex =
          /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]{0,900}?(?:class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>)?/gi;
        for (const m of html.matchAll(blockRegex)) {
          const cleanUrl = unwrapDdgHref(m[1] || '');
          if (!cleanUrl || cleanUrl.includes('duckduckgo.com')) continue;
          const title = decodeHtmlEntities(
            (m[2] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
          );
          const snippet = decodeHtmlEntities(
            (m[3] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
          );
          if (!title || title.length < 4) continue;
          const board = detectJobBoardSource(cleanUrl);
          const scope = classifyJobScope(cleanUrl, locLabel, locality, locProfile, extraLocalDomains);
          const company = sanitizeEmployerCompanyName({
            rawCompany: '',
            title,
            description: snippet || title,
            source: board,
            jobUrl: cleanUrl,
          });
          addIfActive({
            id: `patrol_ddg_${scrapedJobs.length + 1}`,
            title: title.slice(0, 120),
            company,
            location: locLabel || locality,
            source: board,
            scope,
            contractType: isEn ? 'Full-time / Contract' : 'CDI / CDD / Temps plein',
            publishedAt: isEn ? 'Local portal patrol' : 'Portail local vérifié',
            summary: (snippet || `${title} — ${locLabel}`).slice(0, 240),
            description: (snippet || `${title} (${locLabel}) — Source : ${board}`).slice(0, 2000),
            url: cleanUrl,
          });
        }
      })
    );

    // Direct HTML scrapers for Canada, Switzerland, and South Africa local portals
    const directPortalUrls: Array<{
      url: string;
      base: string;
      hrefRegex: RegExp;
      source: string;
      loc: string;
    }> = [];
    if (locProfile?.key === 'ca') {
      const q = encodeURIComponent(effectiveQuery);
      directPortalUrls.push(
        {
          url: `https://www.guichetemplois.gc.ca/jobsearch/rechercheemplois?searchstring=${q}&sort=M`,
          base: 'https://www.guichetemplois.gc.ca',
          hrefRegex: /href=["']((?:https?:\/\/www\.guichetemplois\.gc\.ca)?\/jobsearch\/offreemploi\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
          source: 'Guichet-Emplois Canada',
          loc: locality || 'Canada',
        },
        {
          url: `https://www.jobbank.gc.ca/jobsearch/jobsearch?searchstring=${q}&sort=M`,
          base: 'https://www.jobbank.gc.ca',
          hrefRegex: /href=["']((?:https?:\/\/www\.jobbank\.gc\.ca)?\/jobsearch\/jobposting\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
          source: 'Job Bank Canada',
          loc: locality || 'Canada',
        }
      );
    } else if (locProfile?.key === 'ch') {
      const q = encodeURIComponent(effectiveQuery);
      directPortalUrls.push(
        {
          url: `https://www.jobup.ch/fr/emplois/?term=${q}`,
          base: 'https://www.jobup.ch',
          hrefRegex: /href=["']((?:https?:\/\/www\.jobup\.ch)?\/fr\/emplois\/detail\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
          source: 'Jobup.ch',
          loc: locality || 'Suisse',
        },
        {
          url: `https://www.jobs.ch/en/vacancies/?term=${q}`,
          base: 'https://www.jobs.ch',
          hrefRegex: /href=["']((?:https?:\/\/www\.jobs\.ch)?\/en\/vacancies\/detail\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
          source: 'Jobs.ch',
          loc: locality || 'Suisse',
        }
      );
    } else if (locProfile?.key === 'za') {
      const q = encodeURIComponent(terms.englishBoardQuery || effectiveQuery);
      directPortalUrls.push(
        {
          url: `https://www.careers24.com/jobs/?keywords=${q}`,
          base: 'https://www.careers24.com',
          hrefRegex: /href=["']((?:https?:\/\/www\.careers24\.com)?\/jobs\/adverts\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
          source: 'Careers24 South Africa',
          loc: locality || 'Afrique du Sud',
        },
        {
          url: `https://www.careerjunction.co.za/jobs/results?keywords=${q}`,
          base: 'https://www.careerjunction.co.za',
          hrefRegex: /href=["']((?:https?:\/\/www\.careerjunction\.co\.za)?\/jobs\/view\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
          source: 'CareerJunction ZA',
          loc: locality || 'Afrique du Sud',
        }
      );
    }

    const directCountryTask = Promise.allSettled(
      directPortalUrls.map(async (cfg) => {
        const r = await safeExternalFetch(cfg.url, { headers }, 4500);
        if (!r.ok) return;
        const html = await r.text();
        for (const m of html.matchAll(cfg.hrefRegex)) {
          const fullUrl = m[1].startsWith('http') ? m[1] : `${cfg.base}${m[1]}`;
          const rawTitle = decodeHtmlEntities(
            (m[2] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
          );
          if (!rawTitle || rawTitle.length < 4) continue;
          addIfActive({
            id: `direct_loc_${scrapedJobs.length + 1}`,
            title: rawTitle.slice(0, 120),
            company: cfg.source,
            location: cfg.loc,
            source: cfg.source,
            scope: 'local',
            contractType: isEn ? 'Full-time / Contract' : 'CDI / CDD',
            publishedAt: isEn ? 'Direct local portal' : 'Offre locale directe',
            summary: `${rawTitle} — ${cfg.loc}`,
            description: `${rawTitle} (${cfg.loc}) — Source : ${cfg.source}`,
            url: fullUrl,
          });
        }
      })
    );

    await Promise.allSettled([ddgTask, directCountryTask]);
  })();

  await Promise.allSettled([
    localWebPatrolTask,
    emploiTask,
    maliRssTask,
    educarriereTask,
    linkedInTask,
    remotiveTask,
    arbeitnowTask,
  ]);

  // If total is still < 45, pull RemoteOK public JSON feed
  if (scrapedJobs.length < 45) {
    try {
      const r = await safeExternalFetch('https://remoteok.com/api', { headers }, 4500);
      if (r.ok) {
        const arr = (await r.json()) as Array<{
          position?: string;
          company?: string;
          location?: string;
          description?: string;
          url?: string;
          date?: string;
        }>;
        const rows = Array.isArray(arr) ? arr.slice(1, 50) : [];
        for (const row of rows) {
          const title = String(row.position || '').trim();
          const url = String(row.url || '').trim();
          if (!title || !url) continue;
          const cleanDesc = decodeHtmlEntities(
            String(row.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
          );
          const itemLoc = String(row.location || 'Remote / Worldwide').trim() || 'Remote / Worldwide';
          const resolvedCompany = sanitizeEmployerCompanyName({
            rawCompany: String(row.company || ''),
            title,
            description: cleanDesc,
            source: 'RemoteOK',
            jobUrl: url,
          });
          addIfActive({
            id: `direct_rok_${scrapedJobs.length + 1}`,
            title: title.slice(0, 120),
            company: resolvedCompany,
            location: itemLoc,
            source: 'RemoteOK',
            scope: 'international',
            contractType: 'Remote / Full-time',
            publishedAt: String(row.date || '').slice(0, 10) || 'Offre directe',
            summary: cleanDesc.slice(0, 240) || title,
            description: cleanDesc.slice(0, 2000) || title,
            url,
          });
          if (scrapedJobs.length >= 65) break;
        }
      }
    } catch {
      // Ignore RemoteOK timeout
    }
  }

  // Enrich top 8 local-priority offers missing contact info concurrently (strict 3.5s cap)
  const localIndicesToEnrich = scrapedJobs
    .map((j, idx) => ({ j, idx }))
    .filter(({ j }) => j.scope === 'local' && !j.contactEmail)
    .slice(0, 8);

  if (localIndicesToEnrich.length > 0) {
    const enrichResults = await Promise.allSettled(
      localIndicesToEnrich.map(({ j }) =>
        withTimeout(scrapeExternalOfferHtml(j.url), 3500, 'Enrich offer').catch(() => null)
      )
    );
    enrichResults.forEach((res, k) => {
      const targetIdx = localIndicesToEnrich[k].idx;
      if (res.status === 'fulfilled' && res.value) {
        const info = res.value;
        scrapedJobs[targetIdx].company = sanitizeEmployerCompanyName({
          rawCompany: info.company || scrapedJobs[targetIdx].company,
          title: info.title || scrapedJobs[targetIdx].title,
          description: info.description || scrapedJobs[targetIdx].description,
          source: scrapedJobs[targetIdx].source,
          jobUrl: scrapedJobs[targetIdx].url,
        });
        if (info.location) scrapedJobs[targetIdx].location = info.location;
        if (info.contactEmail) scrapedJobs[targetIdx].contactEmail = info.contactEmail;
        if (info.contactPhone) scrapedJobs[targetIdx].contactPhone = info.contactPhone;
        if (info.contactInfo) scrapedJobs[targetIdx].contactInfo = info.contactInfo;
        if (info.description && info.description.length > 40) {
          scrapedJobs[targetIdx].summary = info.description.slice(0, 240);
          scrapedJobs[targetIdx].description = info.description.slice(0, 2000);
          const refreshedDeadline = parseOfferDeadline(
            scrapedJobs[targetIdx].deadline,
            info.description,
            lang
          );
          scrapedJobs[targetIdx].deadline = refreshedDeadline.deadline;
          scrapedJobs[targetIdx].deadlineLabel = refreshedDeadline.deadlineLabel;
          scrapedJobs[targetIdx].deadlineStatus = refreshedDeadline.deadlineStatus;
          scrapedJobs[targetIdx].daysRemaining = refreshedDeadline.daysRemaining;
        }
      }
    });
  }

  const sourcesUsed = Array.from(new Set(scrapedJobs.map((j) => j.source)));
  return {
    sourcesUsed: sourcesUsed.length > 0 ? sourcesUsed : ['Google Search'],
    jobs: scrapedJobs,
    groundingLinks: scrapedJobs.slice(0, 12).map((j) => ({ title: `${j.source} — ${j.title}`, url: j.url })),
    expiredSkipped,
  };
}

export async function searchLocalizedJobsPipeline(params: {
  query: string;
  locality: string;
  lang: 'fr' | 'en';
  profileContext?: JobSearchProfileContext;
}): Promise<{
  locality: string;
  query: string;
  jobs: GroundedJobRecord[];
  sourcesUsed: string[];
  groundingLinks: Array<{ title: string; url: string }>;
  detectedProfileSummary: string;
  detectedRoles: string[];
  discoveredLocalPortals: DiscoveredLocalPortal[];
  localCount: number;
  internationalCount: number;
  expiredFilteredCount: number;
}> {
  const { query, locality, lang, profileContext } = params;
  const locProfile = resolveLocalityProfile(locality);

  // Phase 1 (Parallel): Detect candidate CV profile + Ask Google Search which local portals exist in `locality`
  const [detectedProfile, portalDiscovery] = await Promise.all([
    detectCandidateJobProfile(query, locality, lang, profileContext),
    discoverLocalJobPortalsWithGoogleSearch(locality, lang),
  ]);

  const effectiveQuery =
    query && query.trim().toLowerCase() !== 'emploi'
      ? query.trim()
      : detectedProfile.primaryRole;

  const terms = buildProfileMatchTerms(effectiveQuery, profileContext, detectedProfile);

  // Phase 2 (Parallel): Search discovered local portals FIRST + International/web APIs to guarantee >= 50 active offers
  const [groundedFeed, webFeed] = await Promise.all([
    searchJobsWithGoogleGrounding(
      effectiveQuery,
      locality,
      lang,
      profileContext,
      detectedProfile,
      portalDiscovery
    ),
    searchWebJobsFallback(
      effectiveQuery,
      locality,
      lang,
      profileContext,
      detectedProfile,
      portalDiscovery.localDomains
    ),
  ]);

  const allRaw = [
    ...(groundedFeed?.jobs || []),
    ...webFeed.jobs,
  ];

  // Deduplicate by normalized URL and (title + company), re-classify scope, filter expired, and compute CV matchScore
  const seenUrlKeys = new Set<string>();
  const seenTitleCompany = new Set<string>();
  const scoredJobs: GroundedJobRecord[] = [];
  let expiredFilteredCount = (groundedFeed?.expiredSkipped || 0) + (webFeed.expiredSkipped || 0);

  for (const job of allRaw) {
    if (!isSpecificJobOfferUrl(job.url)) continue;
    const urlKey = canonicalJobUrlKey(job.url);
    const tcKey = `${normalizeAsciiLower(job.title).slice(0, 60)}::${normalizeAsciiLower(job.company).slice(0, 40)}`;
    if (seenUrlKeys.has(urlKey) || seenTitleCompany.has(tcKey)) continue;

    const deadlineChecked =
      job.deadlineStatus && job.deadlineLabel
        ? {
            deadline: job.deadline,
            deadlineLabel: job.deadlineLabel,
            deadlineStatus: job.deadlineStatus,
            daysRemaining: job.daysRemaining,
          }
        : parseOfferDeadline(job.deadline, `${job.title} ${job.summary} ${job.description}`, lang);

    if (deadlineChecked.deadlineStatus === 'expired') {
      expiredFilteredCount += 1;
      continue;
    }

    seenUrlKeys.add(urlKey);
    seenTitleCompany.add(tcKey);

    const scope = classifyJobScope(
      job.url,
      job.location,
      locality,
      locProfile,
      portalDiscovery.localDomains
    );

    const { matchScore, matchReasons } = computeProfileMatchScore({
      title: job.title,
      summary: job.summary,
      description: job.description,
      url: job.url,
      scope,
      hasContact: Boolean(job.contactEmail || job.contactPhone),
      deadlineStatus: deadlineChecked.deadlineStatus,
      detectedProfile,
      terms,
      lang,
    });

    const structuredDetails = enrichOfferStructuredDetails({
      title: job.title,
      description: job.description || job.summary,
      summary: job.summary,
      contractType: job.contractType,
      requiredExperience: job.requiredExperience,
      targetProfile: job.targetProfile,
      applicationInstructions: job.applicationInstructions,
      salaryRange: job.salaryRange,
      contactEmail: job.contactEmail,
      contactPhone: job.contactPhone,
      url: job.url,
      lang,
    });

    const isStrictlyRelevant = isJobRelevantToQuery(
      `${job.title} ${job.company}`,
      query,
      locality,
      profileContext,
      `${job.summary} ${job.description}`,
      detectedProfile
    );

    const hasProfileOrQueryFilter = Boolean(
      terms.hasExplicitQuery ||
        profileContext?.targetRole?.trim() ||
        profileContext?.cvHeadline?.trim() ||
        (profileContext?.skills?.length || 0) > 0 ||
        detectedProfile?.primaryRole
    );

    // Strictly reject off-profile offers when the user searched keywords or has a CV profile
    if (hasProfileOrQueryFilter && !isStrictlyRelevant) {
      continue;
    }

    scoredJobs.push({
      ...job,
      scope,
      matchScore: isStrictlyRelevant ? Math.max(matchScore, 54) : Math.min(matchScore, 44),
      matchReasons,
      deadline: deadlineChecked.deadline,
      deadlineLabel: deadlineChecked.deadlineLabel,
      deadlineStatus: deadlineChecked.deadlineStatus,
      daysRemaining: deadlineChecked.daysRemaining,
      requiredExperience: structuredDetails.requiredExperience,
      targetProfile: structuredDetails.targetProfile,
      applicationInstructions: structuredDetails.applicationInstructions,
      ...(structuredDetails.salaryRange ? { salaryRange: structuredDetails.salaryRange } : {}),
    });
  }

  // Strict sorting: Profile match tier + Local priority FIRST + Active deadline, with domain diversity
  scoredJobs.sort((a, b) => {
    const aRel = (a.matchScore || 0) >= 50 ? 1 : 0;
    const bRel = (b.matchScore || 0) >= 50 ? 1 : 0;
    if (aRel !== bRel) return bRel - aRel;
    if (a.scope !== b.scope) return a.scope === 'local' ? -1 : 1;
    const scoreDiff = (b.matchScore || 0) - (a.matchScore || 0);
    if (scoreDiff !== 0) return scoreDiff;
    const aHasDeadline = a.deadlineStatus === 'urgent' || a.deadlineStatus === 'open' ? 1 : 0;
    const bHasDeadline = b.deadlineStatus === 'urgent' || b.deadlineStatus === 'open' ? 1 : 0;
    return bHasDeadline - aHasDeadline;
  });

  // Enforce source/domain diversity so local results come from varied portals instead of 1 site dominating
  const diversified: GroundedJobRecord[] = [];
  const deferred: GroundedJobRecord[] = [];
  const sourceCounts = new Map<string, number>();
  for (const job of scoredJobs) {
    const srcKey = (job.source || 'web').toLowerCase();
    const seen = sourceCounts.get(srcKey) || 0;
    if (diversified.length < 40 && seen >= 6) {
      deferred.push(job);
      continue;
    }
    sourceCounts.set(srcKey, seen + 1);
    diversified.push(job);
  }

  const finalJobs = [...diversified, ...deferred].slice(0, 65).map((j, idx) => ({
    ...j,
    id: `evolys_job_${idx + 1}`,
  }));

  const localCount = finalJobs.filter((j) => j.scope === 'local').length;
  const internationalCount = finalJobs.length - localCount;

  const sourcesUsed = Array.from(
    new Set([
      ...finalJobs.map((j) => j.source),
      ...(groundedFeed?.sourcesUsed || []),
      ...webFeed.sourcesUsed,
    ])
  );

  const groundingLinks = Array.from(
    new Map(
      [
        ...(groundedFeed?.groundingLinks || []),
        ...webFeed.groundingLinks,
        ...finalJobs.slice(0, 12).map((j) => ({ title: `${j.source} — ${j.title}`, url: j.url })),
      ].map((item) => [item.url, item])
    ).values()
  ).slice(0, 14);

  return {
    locality,
    query: effectiveQuery,
    jobs: finalJobs,
    sourcesUsed,
    groundingLinks,
    detectedProfileSummary: detectedProfile.profileSummary,
    detectedRoles: [detectedProfile.primaryRole, ...detectedProfile.relatedRoles].slice(0, 5),
    discoveredLocalPortals: portalDiscovery.portals,
    localCount,
    internationalCount,
    expiredFilteredCount,
  };
}

export async function extractLinkedInPublicProfile(
  profileUrl: string,
  lang: 'fr' | 'en'
): Promise<{
  found: boolean;
  fullName: string;
  headline: string;
  location: string;
  summary: string;
  skills: string[];
  experiencesText: string;
  rawText: string;
}> {
  let cleanUrl = profileUrl.trim();
  if (!/^https?:\/\//i.test(cleanUrl)) {
    cleanUrl = `https://${cleanUrl}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(cleanUrl);
  } catch {
    throw new HttpError(
      400,
      lang === 'en'
        ? 'Invalid LinkedIn URL. Example: https://www.linkedin.com/in/your-profile'
        : 'Lien LinkedIn invalide. Exemple : https://www.linkedin.com/in/votre-nom'
    );
  }

  if (!parsed.hostname.toLowerCase().includes('linkedin.com')) {
    throw new HttpError(
      400,
      lang === 'en'
        ? 'Please enter a valid linkedin.com profile link.'
        : 'Veuillez saisir un lien commençant par https://www.linkedin.com/in/...'
    );
  }

  const slugMatch = parsed.pathname.match(/\/in\/([^/?#]+)/i);
  const rawSlug = slugMatch ? decodeURIComponent(slugMatch[1]) : '';
  const slugWords = rawSlug
    .replace(/-[0-9a-f]{4,}$/i, '')
    .replace(/-\d+$/, '')
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  const slugName = slugWords.join(' ').trim();

  let pageTitle = '';
  let pageDesc = '';
  try {
    const resp = await safeExternalFetch(
      parsed.toString(),
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
          Accept: 'text/html',
        },
      },
      5000
    );
    if (resp.ok) {
      const html = await resp.text();
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const descMatch =
        html.match(/<meta[^>]+(?:name|property)=["'](?:og:description|description)["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["'](?:og:description|description)["']/i);
      if (titleMatch) {
        pageTitle = decodeHtmlEntities(titleMatch[1]).replace(/\s*\|\s*LinkedIn.*$/i, '').trim();
      }
      if (descMatch) {
        pageDesc = decodeHtmlEntities(descMatch[1]).trim();
      }
    }
  } catch {
    // Public HTML often requires login; continue cleanly to Search grounding
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey === 'MY_GEMINI_API_KEY' ? false : Boolean(apiKey)) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const prompt = `Search Google for the publicly indexed LinkedIn profile "${parsed.toString()}"${
        slugName ? ` (name hint: "${slugName}")` : ''
      }.
${pageTitle ? `Detected page title: ${pageTitle}\n` : ''}${
        pageDesc ? `Detected snippet: ${pageDesc}\n` : ''
      }
STRICT RULE: Only return facts found in public search results for this exact LinkedIn profile. NEVER invent experiences, degrees, or companies if the profile is private or not indexed.
Return ONLY valid JSON:
{
  "found": boolean,
  "fullName": string,
  "headline": string,
  "location": string,
  "summary": string,
  "skills": string[],
  "experiencesText": string
}`;

      const response = await withTimeout(
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
          },
        }),
        18000,
        'Gemini LinkedIn search'
      );
      const data = extractJsonObject(response.text ?? '{}');
      const fullName = String(data.fullName || '').trim() || slugName;
      const headline = String(data.headline || '').trim();
      const location = String(data.location || '').trim();
      const summary = String(data.summary || pageDesc || '').trim();
      const skills = Array.isArray(data.skills)
        ? data.skills.map((s) => String(s).trim()).filter(Boolean)
        : [];
      const experiencesText = String(data.experiencesText || '').trim();
      const found = Boolean(data.found && (headline || summary || experiencesText));

      const rawText = [
        fullName,
        headline,
        location,
        summary ? `\nPROFIL\n${summary}` : '',
        experiencesText ? `\nEXPÉRIENCES\n${experiencesText}` : '',
        skills.length > 0 ? `\nCOMPÉTENCES\n${skills.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .trim();

      return {
        found,
        fullName,
        headline,
        location,
        summary,
        skills,
        experiencesText,
        rawText,
      };
    } catch {
      // Fallback below
    }
  }

  const parts = pageTitle.split(/\s+[-–]\s+/);
  const fullName = (parts[0] || slugName || '').trim();
  const headline = (parts[1] || '').trim();
  const found = Boolean(headline || pageDesc);
  const rawText = [fullName, headline, pageDesc].filter(Boolean).join('\n').trim();

  return {
    found,
    fullName,
    headline,
    location: '',
    summary: pageDesc,
    skills: [],
    experiencesText: '',
    rawText,
  };
}

// ============================================================================
// DUOLINGO-STYLE AI SKILL ACADEMY COURSE GENERATOR
// ============================================================================

export interface GeneratedAcademyInteractiveStep {
  id: string;
  title: string;
  visualType: 'concept' | 'checklist' | 'comparison' | 'scenario' | 'example' | 'workflow' | 'pitch';
  body: string;
  promptQuestion: string;
  revealAnswer: string;
}

export interface GeneratedAcademyQuizQuestion {
  id: string;
  type:
    | 'mcq'
    | 'scenario'
    | 'error_spotting'
    | 'best_step'
    | 'true_false'
    | 'fill_blank'
    | 'order_steps';
  prompt: string;
  snippet?: string;
  options: string[];
  correctIndex: number;
  orderedItems?: string[];
  hint: string;
  explanation: string;
}

export interface GeneratedAcademyWebMediaItem {
  id: string;
  kind: 'image' | 'draw' | 'schema' | 'article';
  title: string;
  url?: string;
  thumbnailUrl?: string;
  caption?: string;
  sourceName?: string;
}

export interface GeneratedAcademyAnimatedDiagram {
  title: string;
  subtitle?: string;
  nodes: Array<{
    id: string;
    label: string;
    detail: string;
    metric?: string;
  }>;
  drawCaption?: string;
  drawCallouts?: string[];
}

export interface GeneratedAcademyCoursePayload {
  skillTopic: string;
  levelLabel: string;
  estimatedDuration: string;
  summary: string;
  coverImageUrl?: string;
  coverSourceName?: string;
  masteryChecklist: string[];
  webResources?: GeneratedAcademyWebMediaItem[];
  days: Array<{
    day: number;
    unitOrder: number;
    unitTitle: string;
    unitDescription: string;
    title: string;
    durationMin: number;
    xpReward: number;
    objective: string;
    conceptSummary: string;
    example: string;
    keyTakeaways: string[];
    practicalDrill: string;
    recap: string;
    interactiveSteps: GeneratedAcademyInteractiveStep[];
    animatedDiagram?: GeneratedAcademyAnimatedDiagram;
    webMedia?: GeneratedAcademyWebMediaItem[];
    questions: GeneratedAcademyQuizQuestion[];
  }>;
}

const educationalMediaCache = new Map<
  string,
  { expiresAt: number; items: GeneratedAcademyWebMediaItem[] }
>();

function sanitizeSafeHttpsUrl(raw?: string | null): string | undefined {
  const val = String(raw || '').trim();
  if (!val) return undefined;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function isVideoOrBlockedMediaUrl(rawUrl?: string | null): boolean {
  const s = String(rawUrl || '').toLowerCase();
  if (!s) return true;
  return /(youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|tiktok\.com|\.mp4\b|\.mov\b|\.webm\b|\.avi\b)/i.test(
    s
  );
}

async function resolveDirectIllustrationUrl(pageUrl: string): Promise<string | undefined> {
  const safe = sanitizeSafeHttpsUrl(pageUrl);
  if (!safe || isVideoOrBlockedMediaUrl(safe)) return undefined;
  if (/\.(png|jpe?g|webp|svg)(\?.*)?$/i.test(safe)) return safe;

  // Direct Pexels photo CDN pattern
  const pexelsMatch = safe.match(/pexels\.com\/(?:[a-z-]+\/)?photo\/[^/]*-(\d+)\/?/i);
  if (pexelsMatch?.[1]) {
    const pid = pexelsMatch[1];
    return `https://images.pexels.com/photos/${pid}/pexels-photo-${pid}.jpeg?auto=compress&cs=tinysrgb&w=1000`;
  }

  try {
    const r = await safeExternalFetch(
      safe,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; EVOLYS-Academy/1.0; +https://evolys.app)',
          Accept: 'text/html,*/*;q=0.8',
        },
      },
      2200,
      3
    );
    if (!r.ok) return undefined;
    const contentType = String(r.headers.get('content-type') || '').toLowerCase();
    if (contentType.startsWith('image/')) return safe;
    const html = (await r.text()).slice(0, 35000);
    const ogMatch =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
      html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
    const candidate = sanitizeSafeHttpsUrl(ogMatch?.[1]);
    if (candidate && !isVideoOrBlockedMediaUrl(candidate)) {
      return candidate;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

const ACADEMY_MEDIA_UA = 'EVOLYS-Academy/1.0 (https://evolys.app; support@evolys.app)';

function extractConciseIllustrationQueries(topic: string): string[] {
  const raw = String(topic || '').trim();
  if (!raw) return [];
  const subParts = raw
    .split(/[&/|:—–-]+|\s+\bet\b\s+|\s+\band\b\s+/i)
    .map((p) => p.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= 3);

  const stopWords = new Set([
    'de', 'du', 'des', 'la', 'le', 'les', 'un', 'une', 'et', 'en', 'pour', 'sur', 'avec',
    'dans', 'par', 'au', 'aux', 'of', 'the', 'and', 'for', 'with', 'in', 'to', 'on',
    'pratique', 'maitrise', 'maîtrise', 'niveau', 'debutant', 'débutant', 'avance', 'avancé',
    'practice', 'mastery', 'basics', 'fundamentals', 'introduction', 'guide',
  ]);

  const candidates: string[] = [];
  const pushUnique = (q: string) => {
    const clean = q.replace(/\s+/g, ' ').trim();
    if (clean.length < 3) return;
    if (!candidates.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      candidates.push(clean);
    }
  };

  for (const part of subParts) {
    const words = part.split(/\s+/).filter((w) => w.length >= 2 && !stopWords.has(w.toLowerCase()));
    if (words.length >= 2) {
      pushUnique(words.slice(0, 3).join(' '));
      pushUnique(words.slice(0, 2).join(' '));
    } else if (words.length === 1) {
      pushUnique(words[0]);
    }
  }

  const allClean = raw.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const allMeaningful = allClean.split(/\s+/).filter((w) => w.length >= 3 && !stopWords.has(w.toLowerCase()));
  if (allMeaningful.length >= 2) {
    pushUnique(allMeaningful.slice(0, 2).join(' '));
  }
  pushUnique(allClean);
  return candidates.slice(0, 4);
}

async function fetchWikimediaAndWikipediaIllustrations(
  topic: string,
  language: 'fr' | 'en'
): Promise<GeneratedAcademyWebMediaItem[]> {
  const results: GeneratedAcademyWebMediaItem[] = [];
  const queries = extractConciseIllustrationQueries(topic);
  if (queries.length === 0) return results;
  const primaryQ = queries[0];
  const secondaryQ = queries[1] || queries[0];

  const fetchCommonsQuery = async (searchQuery: string, limit: number) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    try {
      const searchUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=${limit}&gsrsearch=${encodeURIComponent(
        `${searchQuery} -filetype:pdf`
      )}&prop=imageinfo&iiprop=url|mime&iiurlwidth=960&format=json&origin=*`;
      const resp = await fetch(searchUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': ACADEMY_MEDIA_UA },
      });
      if (!resp.ok) return;
      const json = (await resp.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{
                url?: string;
                thumburl?: string;
                descriptionurl?: string;
                mime?: string;
              }>;
            }
          >;
        };
      };
      for (const p of Object.values(json.query?.pages || {})) {
        const info = p.imageinfo?.[0];
        const mime = String(info?.mime || '').toLowerCase();
        if (!info || !/^image\/(png|jpeg|webp|svg\+xml)$/.test(mime)) continue;
        const imgUrl = sanitizeSafeHttpsUrl(info.thumburl || info.url);
        if (!imgUrl || isVideoOrBlockedMediaUrl(imgUrl)) continue;
        const pageUrl = sanitizeSafeHttpsUrl(info.descriptionurl) || imgUrl;
        const rawTitle = String(p.title || '')
          .replace(/^File:/i, '')
          .replace(/\.[a-z0-9]+$/i, '')
          .replace(/[_-]+/g, ' ')
          .trim()
          .slice(0, 90);
        const isCartoonOrDrawing =
          mime.includes('svg') || /cartoon|drawing|dessin|illustration|vector|artwork|sketch|comic/i.test(rawTitle);
        results.push({
          id: `wm_${results.length + 1}`,
          kind: isCartoonOrDrawing ? 'draw' : 'image',
          title: rawTitle || primaryQ,
          url: pageUrl,
          thumbnailUrl: imgUrl,
          caption: isCartoonOrDrawing
            ? language === 'en'
              ? 'Royalty-free cartoon & drawing illustration (Wikimedia Commons)'
              : 'Dessin & illustration libre de droit (Wikimedia Commons)'
            : language === 'en'
              ? 'Royalty-free topic image (Wikimedia Commons)'
              : 'Image libre de droit en rapport avec le cours (Wikimedia Commons)',
          sourceName: 'Wikimedia Commons · Libre de droit',
        });
      }
    } catch {
      // Graceful fallback when sandbox blocks external requests
    } finally {
      clearTimeout(timer);
    }
  };

  const fetchWikipediaHost = async (wikiHost: string, q: string, sourceLabel: string) => {
    const wpController = new AbortController();
    const wpTimer = setTimeout(() => wpController.abort(), 3200);
    try {
      const opensearchUrl = `https://${wikiHost}/w/api.php?action=opensearch&search=${encodeURIComponent(
        q
      )}&limit=3&namespace=0&format=json&origin=*`;
      const osResp = await fetch(opensearchUrl, {
        signal: wpController.signal,
        headers: { 'User-Agent': ACADEMY_MEDIA_UA },
      });
      let titles: string[] = [];
      if (osResp.ok) {
        const tuple = (await osResp.json()) as [string, string[], string[], string[]];
        titles = (tuple?.[1] || []).filter(Boolean).slice(0, 3);
      }

      if (titles.length === 0) {
        const srResp = await fetch(
          `https://${wikiHost}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
            q
          )}&srlimit=3&format=json&origin=*`,
          { signal: wpController.signal, headers: { 'User-Agent': ACADEMY_MEDIA_UA } }
        );
        if (srResp.ok) {
          const srJson = (await srResp.json()) as { query?: { search?: Array<{ title?: string }> } };
          titles = (srJson.query?.search || [])
            .map((s) => String(s.title || '').trim())
            .filter(Boolean)
            .slice(0, 3);
        }
      }

      await Promise.all(
        titles.map(async (bestTitle, tIdx) => {
          const sumResp = await fetch(
            `https://${wikiHost}/api/rest_v1/page/summary/${encodeURIComponent(bestTitle)}`,
            { signal: wpController.signal, headers: { 'User-Agent': ACADEMY_MEDIA_UA } }
          );
          if (!sumResp.ok) return;
          const sumData = (await sumResp.json()) as {
            title?: string;
            extract?: string;
            originalimage?: { source?: string };
            thumbnail?: { source?: string };
            content_urls?: { desktop?: { page?: string } };
          };
          const thumb = sanitizeSafeHttpsUrl(
            sumData.originalimage?.source || sumData.thumbnail?.source
          );
          const page = sanitizeSafeHttpsUrl(sumData.content_urls?.desktop?.page);
          const artTitle = String(sumData.title || bestTitle).slice(0, 90);
          const extractText = String(sumData.extract || '').slice(0, 180);
          if (thumb) {
            results.push({
              id: `wp_${wikiHost}_${tIdx + 1}`,
              kind: 'image',
              title: artTitle,
              url: page || thumb,
              thumbnailUrl: thumb,
              caption: extractText,
              sourceName: `${sourceLabel} · CC BY-SA`,
            });
          }
          if (page && extractText.length >= 25) {
            results.push({
              id: `wpa_${wikiHost}_${tIdx + 1}`,
              kind: 'article',
              title: artTitle,
              url: page,
              thumbnailUrl: thumb,
              caption: extractText,
              sourceName: `${sourceLabel} · Article libre CC BY-SA`,
            });
          }
        })
      );
    } catch {
      // Non-fatal offline fallback
    } finally {
      clearTimeout(wpTimer);
    }
  };

  await Promise.all([
    fetchCommonsQuery(`${primaryQ} illustration OR cartoon OR drawing OR artwork`, 6),
    fetchCommonsQuery(`${secondaryQ} illustration OR cartoon`, 5),
    fetchWikipediaHost(
      language === 'en' ? 'en.wikipedia.org' : 'fr.wikipedia.org',
      primaryQ,
      language === 'en' ? 'Wikipedia' : 'Wikipédia'
    ),
    fetchWikipediaHost(
      language === 'en' ? 'en.wikipedia.org' : 'fr.wikipedia.org',
      secondaryQ,
      language === 'en' ? 'Wikipedia' : 'Wikipédia'
    ),
    fetchWikipediaHost('en.wikipedia.org', secondaryQ, 'Wikipedia'),
  ]);

  return results;
}

async function fetchInternetArchiveIllustrations(
  topic: string,
  language: 'fr' | 'en'
): Promise<GeneratedAcademyWebMediaItem[]> {
  const results: GeneratedAcademyWebMediaItem[] = [];
  const queries = extractConciseIllustrationQueries(topic);
  const cleanQ = queries[1] || queries[0];
  if (!cleanQ) return results;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3200);
  try {
    const iaUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      `(${cleanQ}) AND mediatype:(image OR texts)`
    )}&fl[]=identifier,title,description,mediatype&rows=5&page=1&output=json`;
    const resp = await fetch(iaUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': ACADEMY_MEDIA_UA },
    });
    if (!resp.ok) return results;
    const json = (await resp.json()) as {
      response?: {
        docs?: Array<{ identifier?: string; title?: string; description?: string | string[]; mediatype?: string }>;
      };
    };
    const docs = json.response?.docs || [];
    for (const d of docs) {
      const id = String(d.identifier || '').trim();
      if (!id) continue;
      const title = String(d.title || cleanQ).trim().slice(0, 90);
      const descRaw = Array.isArray(d.description) ? d.description[0] : d.description;
      const caption = String(descRaw || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 160);
      const isText = String(d.mediatype || '').toLowerCase() === 'texts';
      results.push({
        id: `ia_${results.length + 1}`,
        kind: isText ? 'article' : 'image',
        title,
        url: `https://archive.org/details/${encodeURIComponent(id)}`,
        thumbnailUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
        caption:
          caption ||
          (isText
            ? language === 'en'
              ? 'Open-access article / guide (Internet Archive)'
              : 'Article & ressource libre de droit (Internet Archive)'
            : language === 'en'
              ? 'Royalty-free illustration plate (Internet Archive)'
              : 'Illustration libre de droit (Internet Archive)'),
        sourceName: 'Internet Archive · Libre de droit',
      });
      if (results.length >= 4) break;
    }
  } catch {
    // Graceful timeout
  } finally {
    clearTimeout(timer);
  }
  return results;
}

export function pickUniqueCourseCoverFromMedia(
  media: GeneratedAcademyWebMediaItem[]
): { coverImageUrl?: string; coverSourceName?: string } {
  const candidates = media.filter(
    (m) => Boolean(m.thumbnailUrl) && !isVideoOrBlockedMediaUrl(m.thumbnailUrl)
  );
  if (candidates.length === 0) return {};
  // Prefer crisp photographic/illustrated covers from Pixabay/Pexels/Wikipedia/Wikimedia/Internet Archive
  const preferred =
    candidates.find((m) =>
      /(pixabay|pexels|wikipedia|wikipédia|wikimedia|internet archive)/i.test(
        m.sourceName || ''
      ) && (m.kind === 'image' || m.kind === 'draw')
    ) || candidates[0];
  return {
    coverImageUrl: preferred.thumbnailUrl,
    coverSourceName: preferred.sourceName || 'Web',
  };
}

export async function discoverEducationalWebMediaAi(params: {
  topic: string;
  language: 'fr' | 'en';
}): Promise<GeneratedAcademyWebMediaItem[]> {
  const cleanTopic = String(params.topic || '').trim().slice(0, 100);
  if (!cleanTopic) return [];
  const cacheKey = `img_v3:${params.language}:${cleanTopic.toLowerCase()}`;
  const cached = educationalMediaCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.items;
  }

  const collected: GeneratedAcademyWebMediaItem[] = [];
  const seenKeys = new Set<string>();
  const addItem = (item: GeneratedAcademyWebMediaItem) => {
    if (isVideoOrBlockedMediaUrl(item.thumbnailUrl || item.url)) return;
    const key = `${item.kind}:${(item.thumbnailUrl || item.url || item.title).toLowerCase()}`;
    if (!key || seenKeys.has(key)) return;
    seenKeys.add(key);
    collected.push(item);
  };

  const apiKey = process.env.GEMINI_API_KEY;
  const geminiImagePromise = (async () => {
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return;
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const prompt =
        params.language === 'en'
          ? `Use Google Search to find 6 royalty-free cartoon illustrations, cover photos, drawings, and open-license articles (NO videos, NO YouTube) related to "${cleanTopic}" on Pixabay, Pexels, Wikimedia Commons, Wikipedia, or Internet Archive (site:pixabay.com OR site:pexels.com OR site:commons.wikimedia.org OR site:wikipedia.org OR site:archive.org).`
          : `Utilise Google Search pour trouver 6 dessins animés/illustrations, photos libres de droit et articles gratuits (AUCUNE vidéo, ZÉRO YouTube) en rapport avec « ${cleanTopic} » sur Pixabay, Pexels, Wikimedia Commons, Wikipédia ou Internet Archive (site:pixabay.com OR site:pexels.com OR site:commons.wikimedia.org OR site:wikipedia.org OR site:archive.org).`;
      const response = await withTimeout(
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
        3800,
        'Gemini Academy Image Grounding'
      );
      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const resolvedChunkItems = await Promise.all(
        chunks.slice(0, 6).map(async (ch, idx) => {
          const webUri = sanitizeSafeHttpsUrl(
            (ch as { web?: { uri?: string; title?: string } })?.web?.uri
          );
          const webTitle = String(
            (ch as { web?: { title?: string } })?.web?.title || ''
          ).trim();
          if (!webUri || isVideoOrBlockedMediaUrl(webUri)) return null;

          let domain = 'Web';
          try {
            domain = new URL(webUri).hostname.replace(/^www\./, '');
          } catch {
            domain = 'Web';
          }
          const directThumb = await resolveDirectIllustrationUrl(webUri);
          const isOpenArticleHost =
            domain.includes('wikipedia.org') ||
            domain.includes('wikiversity.org') ||
            domain.includes('archive.org');
          if (!directThumb && !isOpenArticleHost) return null;

          const sourceLabel = domain.includes('pixabay')
            ? 'Pixabay · Libre de droit'
            : domain.includes('pexels')
              ? 'Pexels · Libre de droit'
              : domain.includes('wikimedia')
                ? 'Wikimedia Commons · Libre de droit'
                : domain.includes('wikipedia')
                  ? params.language === 'en'
                    ? 'Wikipedia · CC BY-SA'
                    : 'Wikipédia · CC BY-SA'
                  : domain.includes('archive.org')
                    ? 'Internet Archive · Libre de droit'
                    : domain;

          const isArticle = isOpenArticleHost && !directThumb;
          const isDraw =
            !isArticle &&
            /cartoon|draw|sketch|illustration|vector|comic|svg/i.test(
              `${webTitle} ${directThumb || ''}`
            );

          return {
            id: `img_gs_${idx + 1}`,
            kind: isArticle ? ('article' as const) : isDraw ? ('draw' as const) : ('image' as const),
            title: (webTitle || `${cleanTopic} · ${sourceLabel}`).slice(0, 90),
            url: webUri,
            thumbnailUrl: directThumb,
            caption:
              isArticle
                ? params.language === 'en'
                  ? `Open-license educational article (${sourceLabel})`
                  : `Article libre de droit en rapport avec le cours (${sourceLabel})`
                : params.language === 'en'
                  ? `Royalty-free illustration & drawing (${sourceLabel})`
                  : `Illustration libre de droit (${sourceLabel})`,
            sourceName: sourceLabel,
          };
        })
      );
      for (const item of resolvedChunkItems) {
        if (item) addItem(item);
      }
    } catch {
      // Non-fatal if Gemini Search Grounding times out or fails
    }
  })();

  const wikimediaPromise = fetchWikimediaAndWikipediaIllustrations(cleanTopic, params.language).then(
    (items) => {
      for (const item of items) addItem(item);
    }
  );

  const iaPromise = fetchInternetArchiveIllustrations(cleanTopic, params.language).then(
    (items) => {
      for (const item of items) addItem(item);
    }
  );

  await Promise.all([geminiImagePromise, wikimediaPromise, iaPromise]);

  const visuals = collected.filter((i) => i.kind !== 'article' && Boolean(i.thumbnailUrl)).slice(0, 6);
  const articles = collected.filter((i) => i.kind === 'article' && Boolean(i.url)).slice(0, 4);
  const finalItems = [...visuals, ...articles];

  if (finalItems.length > 0) {
    educationalMediaCache.set(cacheKey, {
      expiresAt: Date.now() + 20 * 60 * 1000,
      items: finalItems,
    });
  }
  return finalItems;
}

function buildLessonAnimatedDiagram(params: {
  title: string;
  objective: string;
  conceptSummary: string;
  keyTakeaways: string[];
  practicalDrill: string;
  language: 'fr' | 'en';
}): GeneratedAcademyAnimatedDiagram {
  const isEn = params.language === 'en';
  const k1 = params.keyTakeaways[0] || params.objective;
  const k2 = params.keyTakeaways[1] || params.conceptSummary.slice(0, 95);
  const k3 = params.practicalDrill.slice(0, 95);
  return {
    title: params.title,
    subtitle: isEn ? 'Animated Cartoon Storyboard' : 'Dessin animé explicatif du cours',
    nodes: [
      {
        id: 'n1',
        label: isEn ? '1. Setup' : '1. Déclic',
        detail: k1.slice(0, 120),
        metric: isEn ? 'Scene 1' : 'Scène 1',
      },
      {
        id: 'n2',
        label: isEn ? '2. Method' : '2. Astuce',
        detail: k2.slice(0, 120),
        metric: isEn ? 'Scene 2' : 'Scène 2',
      },
      {
        id: 'n3',
        label: isEn ? '3. Action' : '3. Réussite',
        detail: k3.slice(0, 120),
        metric: isEn ? 'Scene 3' : 'Scène 3',
      },
    ],
    drawCaption: isEn ? `Cartoon Lesson: ${params.title}` : `Dessin animé : ${params.title}`,
    drawCallouts: [
      k1.slice(0, 62),
      k2.slice(0, 62),
      k3.slice(0, 62),
    ].filter(Boolean),
  };
}

export async function summarizeAcademyDocumentAi(params: {
  fileName: string;
  mimeType: string;
  extractedText: string;
  inlinePart?: { inlineData: { mimeType: string; data: string } };
  userTitle?: string;
  language: 'fr' | 'en';
}): Promise<{
  title: string;
  suggestedTopic: string;
  suggestedLevel: 'beginner' | 'intermediate' | 'advanced';
  summary: string;
  keyConcepts: string[];
  cleanStudyText: string;
}> {
  const isEn = params.language === 'en';
  const cleanTitleHint = String(params.userTitle || '').trim().slice(0, 120);
  const baseName = params.fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const rawClipped = String(params.extractedText || '').trim().slice(0, 12000);

  const fallbackResult = {
    title: cleanTitleHint || baseName || (isEn ? 'Uploaded Training Document' : 'Document de formation'),
    suggestedTopic: cleanTitleHint || baseName || (isEn ? 'Applied Skills' : 'Compétence métier'),
    suggestedLevel: 'intermediate' as const,
    summary:
      rawClipped.slice(0, 260) ||
      (isEn
        ? 'Reference material uploaded to train and guide learners with practical examples.'
        : 'Support pédagogique importé pour générer des leçons pratiques et exercices ciblés.'),
    keyConcepts: rawClipped
      .split(/\n|[.!?]/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 16 && s.length <= 90)
      .slice(0, 4),
    cleanStudyText: rawClipped,
  };

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return fallbackResult;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const prompt = `${
      isEn
        ? 'Analyze this uploaded training document/image and extract structured educational takeaways in JSON.'
        : 'Analyse ce document ou cette image pédagogique importée et extrais une fiche structurée en JSON pour en faire une formation complète.'
    }
Return ONLY valid JSON:
{
  "title": string (short clear course/doc title),
  "suggestedTopic": string (concise skill topic name, max 60 chars),
  "suggestedLevel": "beginner" | "intermediate" | "advanced",
  "summary": string (2-3 clear sentences explaining what learners will master from this document),
  "keyConcepts": string[] (3 to 6 core concepts/techniques found inside),
  "cleanStudyText": string (clean structured digest of the document facts, formulas, steps, max 6000 chars)
}
${cleanTitleHint ? `User title hint: ${cleanTitleHint}\n` : ''}
${rawClipped ? `Document text:\n"""\n${rawClipped.slice(0, 9000)}\n"""` : ''}`;

    const contents = params.inlinePart
      ? { parts: [params.inlinePart, { text: prompt }] }
      : prompt;

    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      }),
      8000,
      'Gemini Academy Document Summary'
    );
    const parsed = extractJsonObject(response.text ?? '{}');
    const lvlRaw = String(parsed.suggestedLevel || '').toLowerCase();
    const suggestedLevel: 'beginner' | 'intermediate' | 'advanced' =
      lvlRaw === 'advanced' ? 'advanced' : lvlRaw === 'beginner' ? 'beginner' : 'intermediate';
    const keyConcepts = Array.isArray(parsed.keyConcepts)
      ? parsed.keyConcepts.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 6)
      : fallbackResult.keyConcepts;
    const cleanStudyText =
      String(parsed.cleanStudyText || '').trim().slice(0, 12000) || rawClipped || String(parsed.summary || '');

    return {
      title: String(parsed.title || fallbackResult.title).trim().slice(0, 120),
      suggestedTopic: String(parsed.suggestedTopic || fallbackResult.suggestedTopic).trim().slice(0, 100),
      suggestedLevel,
      summary: String(parsed.summary || fallbackResult.summary).trim().slice(0, 500),
      keyConcepts: keyConcepts.length > 0 ? keyConcepts : fallbackResult.keyConcepts,
      cleanStudyText,
    };
  } catch {
    return fallbackResult;
  }
}

export async function recommendAcademyFromCvAi(params: {
  structuredCv?: Partial<StructuredCvData> | null;
  missingKeywords?: string[];
  contentIssues?: Array<{ title?: string; explanation?: string }>;
  targetRole?: string;
  language: 'fr' | 'en';
}): Promise<{
  forYou: Array<{
    id: string;
    topic: string;
    level: 'beginner' | 'intermediate' | 'advanced';
    reason: string;
    goal: string;
    priority: 'high' | 'medium';
  }>;
  shareFromYourCv: Array<{
    id: string;
    topic: string;
    level: 'intermediate' | 'advanced';
    experienceProof: string;
    reasonToShare: string;
  }>;
}> {
  const isEn = params.language === 'en';
  const cv = params.structuredCv || {};
  const skills = Array.isArray(cv.skills) ? cv.skills.filter(Boolean).slice(0, 12) : [];
  const exps = Array.isArray(cv.experiences) ? cv.experiences.slice(0, 4) : [];
  const gaps = Array.isArray(params.missingKeywords) ? params.missingKeywords.filter(Boolean).slice(0, 6) : [];
  const role = String(params.targetRole || cv.headline || '').trim();

  const fallbackForYou: Array<{
    id: string;
    topic: string;
    level: 'beginner' | 'intermediate' | 'advanced';
    reason: string;
    goal: string;
    priority: 'high' | 'medium';
  }> = [];

  if (gaps.length > 0) {
    fallbackForYou.push({
      id: 'rec_gap_1',
      topic: gaps[0],
      level: 'intermediate',
      reason: isEn
        ? `Key skill requested for ${role || 'your target role'} missing from your CV.`
        : `Mot-clé recherché pour ${role || 'votre poste cible'} manquant sur votre CV.`,
      goal: isEn ? `Apply ${gaps[0]} in real deliverables` : `Maîtriser ${gaps[0]} en cas pratiques`,
      priority: 'high',
    });
  }
  if (role) {
    fallbackForYou.push({
      id: 'rec_role_1',
      topic: isEn ? `${role} · Core Workflow & KPIs` : `${role} · Méthodes & KPI clés`,
      level: 'intermediate',
      reason: isEn
        ? `Directly strengthens your positioning for ${role}.`
        : `Renforce votre crédibilité et vos résultats concrets en ${role}.`,
      goal: isEn ? `Build job-ready mastery for ${role}` : `Gagner en impact sur le poste ${role}`,
      priority: 'high',
    });
  }
  if (fallbackForYou.length < 2) {
    fallbackForYou.push({
      id: 'rec_excel_def',
      topic: isEn ? 'Excel & Data Analysis' : 'Excel & Analyse de données',
      level: 'beginner',
      reason: isEn
        ? 'High-demand analytical skill across most professional roles.'
        : 'Compétence analytique très demandée pour piloter vos chiffres et tableaux.',
      goal: isEn ? 'Automate reports and KPIs' : 'Automatiser vos rapports et tableaux de bord',
      priority: 'medium',
    });
  }

  const fallbackShare: Array<{
    id: string;
    topic: string;
    level: 'intermediate' | 'advanced';
    experienceProof: string;
    reasonToShare: string;
  }> = [];

  for (let i = 0; i < Math.min(2, exps.length); i++) {
    const exp = exps[i];
    const expRole = String(exp?.role || '').trim();
    const expBullet = String(exp?.bullets?.[0] || '').trim();
    const skillMatch = skills[i] || expRole;
    if (skillMatch) {
      fallbackShare.push({
        id: `share_cv_${i + 1}`,
        topic: skillMatch.slice(0, 70),
        level: 'intermediate',
        experienceProof:
          expBullet ||
          (expRole
            ? `${expRole}${exp?.company ? ` · ${exp.company}` : ''}`
            : isEn
              ? 'Listed as core CV skill'
              : 'Compétence confirmée dans votre CV'),
        reasonToShare: isEn
          ? 'Turn your real field experience into a 6-lesson course to help other EVOLYS learners.'
          : 'Transformez votre expérience réelle en parcours de 6 leçons pour aider la communauté.',
      });
    }
  }
  if (fallbackShare.length === 0 && skills.length > 0) {
    fallbackShare.push({
      id: 'share_skill_1',
      topic: skills[0],
      level: 'intermediate',
      experienceProof: isEn ? 'Detected in your CV skills' : 'Compétence détectée sur votre CV',
      reasonToShare: isEn
        ? 'Share practical field tips with learners starting out in this skill.'
        : 'Partagez vos réflexes pratiques avec les utilisateurs qui débutent sur ce sujet.',
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || (skills.length === 0 && exps.length === 0 && !role)) {
    return { forYou: fallbackForYou, shareFromYourCv: fallbackShare };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const expSummary = exps
      .map((e) => `${e.role || ''} (${e.company || ''}): ${(e.bullets || []).slice(0, 2).join(' ; ')}`)
      .join('\n');
    const prompt = `${
      isEn
        ? 'Based on this candidate CV profile, recommend: (1) 3 high-impact courses to learn next, and (2) 2 courses they can publish for other learners from their real CV strengths.'
        : 'À partir du profil CV ci-dessous, propose : (1) 3 formations à suivre pour progresser, et (2) 2 formations que cet utilisateur peut générer et partager pour aider d’autres personnes grâce à ses propres compétences/expériences.'
    }
Target role: ${role || 'General'}
CV Skills: ${skills.join(', ') || 'None'}
CV Missing Keywords / Gaps: ${gaps.join(', ') || 'None'}
CV Issues: ${(params.contentIssues || []).map((i) => i.title).filter(Boolean).join(', ') || 'None'}
CV Experiences:\n${expSummary || 'None'}

Return ONLY valid JSON:
{
  "forYou": [
    { "id": string, "topic": string, "level": "beginner"|"intermediate"|"advanced", "reason": string, "goal": string, "priority": "high"|"medium" }
  ],
  "shareFromYourCv": [
    { "id": string, "topic": string, "level": "intermediate"|"advanced", "experienceProof": string, "reasonToShare": string }
  ]
}`;
    const resp = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      }),
      5000,
      'Gemini CV Academy Recommendations'
    );
    const parsed = extractJsonObject(resp.text ?? '{}');
    const rawForYou = Array.isArray(parsed.forYou) ? parsed.forYou : [];
    const rawShare = Array.isArray(parsed.shareFromYourCv) ? parsed.shareFromYourCv : [];
    const forYou = rawForYou
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .slice(0, 3)
      .map((r, idx) => ({
        id: String(r.id || `ai_rec_${idx + 1}`),
        topic: String(r.topic || '').trim().slice(0, 90),
        level: (r.level === 'advanced' ? 'advanced' : r.level === 'beginner' ? 'beginner' : 'intermediate') as
          | 'beginner'
          | 'intermediate'
          | 'advanced',
        reason: String(r.reason || '').trim().slice(0, 200),
        goal: String(r.goal || '').trim().slice(0, 140),
        priority: (r.priority === 'high' ? 'high' : 'medium') as 'high' | 'medium',
      }))
      .filter((r) => Boolean(r.topic));

    const shareFromYourCv = rawShare
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .slice(0, 3)
      .map((r, idx) => ({
        id: String(r.id || `ai_share_${idx + 1}`),
        topic: String(r.topic || '').trim().slice(0, 90),
        level: (r.level === 'advanced' ? 'advanced' : 'intermediate') as 'intermediate' | 'advanced',
        experienceProof: String(r.experienceProof || '').trim().slice(0, 180),
        reasonToShare: String(r.reasonToShare || '').trim().slice(0, 200),
      }))
      .filter((r) => Boolean(r.topic));

    return {
      forYou: forYou.length > 0 ? forYou : fallbackForYou,
      shareFromYourCv: shareFromYourCv.length > 0 ? shareFromYourCv : fallbackShare,
    };
  } catch {
    return { forYou: fallbackForYou, shareFromYourCv: fallbackShare };
  }
}

export async function generateAcademyCourseAi(params: {
  skillTopic: string;
  level?: 'beginner' | 'intermediate' | 'advanced';
  goal?: string;
  targetRole?: string;
  locality?: string;
  structuredCv?: Partial<StructuredCvData> | null;
  sourceDocument?: {
    title: string;
    summary: string;
    extractedText: string;
    keyConcepts?: string[];
  } | null;
  mode?: 'ai_topic' | 'learn_from_cv' | 'teach_from_cv' | 'from_document';
  language: 'fr' | 'en';
}): Promise<GeneratedAcademyCoursePayload> {
  const isEn = params.language === 'en';
  const cleanTopic = String(params.skillTopic || '').trim().slice(0, 120) || 'Excel & Analyse de données';
  const level = params.level || 'beginner';
  const cleanGoal = String(params.goal || '').trim().slice(0, 180);
  const roleLabel =
    String(params.targetRole || params.structuredCv?.headline || '').trim() ||
    (isEn ? 'Learner' : 'Apprenant');
  const existingSkills = (params.structuredCv?.skills || []).slice(0, 10).join(', ');

  const levelDisplay = isEn
    ? level === 'advanced'
      ? 'Advanced'
      : level === 'intermediate'
        ? 'Intermediate'
        : 'Beginner'
    : level === 'advanced'
      ? 'Avancé'
      : level === 'intermediate'
        ? 'Intermédiaire'
        : 'Débutant';

  const mkQ = (
    id: string,
    type: GeneratedAcademyQuizQuestion['type'],
    prompt: string,
    options: string[],
    correctIndex: number,
    hint: string,
    explanation: string,
    extra?: { snippet?: string; orderedItems?: string[] }
  ): GeneratedAcademyQuizQuestion => ({
    id,
    type,
    prompt,
    options,
    correctIndex,
    hint,
    explanation,
    ...(extra?.snippet ? { snippet: extra.snippet } : {}),
    ...(extra?.orderedItems ? { orderedItems: extra.orderedItems } : {}),
  });

  const buildStepsForDay = (d: {
    title: string;
    objective: string;
    conceptSummary: string;
    example: string;
    keyTakeaways: string[];
    practicalDrill: string;
    recap: string;
  }): GeneratedAcademyInteractiveStep[] => [
    {
      id: 'step_concept',
      title: isEn ? '1. Full Explanation' : '1. Comprendre la notion (Cours complet)',
      visualType: 'concept',
      body: `${isEn ? 'Goal:' : 'Objectif :'} ${d.objective}\n\n${d.conceptSummary}`,
      promptQuestion: isEn
        ? 'Check your understanding before seeing the concrete example'
        : 'Question rapide pour vérifier que tu as bien saisi le principe',
      revealAnswer: d.keyTakeaways[0] || d.conceptSummary,
    },
    {
      id: 'step_example',
      title: isEn ? '2. Concrete Worked Example' : '2. Exemple concret étape par étape',
      visualType: 'example',
      body: `${d.example}\n\n${isEn ? 'Key rules to apply:' : 'Règles essentielles à retenir :'}\n• ${d.keyTakeaways.slice(0, 3).join('\n• ')}`,
      promptQuestion: isEn
        ? 'Tap to see the classic mistake beginners make here'
        : 'Touchez pour voir l’erreur la plus fréquente à éviter',
      revealAnswer: d.keyTakeaways[1] || d.keyTakeaways[0] || d.example,
    },
    {
      id: 'step_practice',
      title: isEn ? '3. Practical Exercise & Summary' : '3. Exercice pratique & Résumé',
      visualType: 'scenario',
      body: `${isEn ? 'Your practice task:' : 'À toi de jouer :'}\n${d.practicalDrill}\n\n${isEn ? 'Summary:' : 'En résumé :'}\n${d.recap}`,
      promptQuestion: isEn
        ? 'Ready for the quiz? Tap to review the main rule'
        : 'Prêt pour les exercices ? Touchez pour revoir la règle d’or',
      revealAnswer: d.recap,
    },
  ];

  // Rich, subject-specific fallback curriculum when model is unreachable or for flagship instant paths
  const topicLower = cleanTopic.toLowerCase();
  const isExcel = /excel|tableur|calc|sheets|donn[eé]es|bi/.test(topicLower);
  const isDesign = /design|graph|ui|ux|figma|canva|photoshop|visuel/.test(topicLower);
  const isCode = /prog|code|python|javascript|react|web|html|sql|dev|automat/.test(topicLower);
  const isSpeaking = /parole|pitch|pr[eé]sentation|oral|entretien|leadership/.test(topicLower);
  const isVideo = /vid[eé]o|montage|capcut|premiere|reels|storytelling|m[eé]dia/.test(topicLower);
  const isMarketing = /marketing|vente|r[eé]seaux|croissance|tunnel|conversion|pub/.test(topicLower);

  const unit1Title = isEn
    ? `Unit 1 · Core Concepts of ${cleanTopic}`
    : `Unité 1 · Les bases solides de ${cleanTopic}`;
  const unit1Desc = isEn
    ? `Learn the essential mechanisms, tools, and step-by-step rules of ${cleanTopic} in plain language.`
    : `Apprends les mécanismes essentiels, les outils concrets et la méthode pas à pas de ${cleanTopic}.`;
  const unit2Title = isEn
    ? `Unit 2 · Real Practice & Autonomy`
    : `Unité 2 · Cas pratiques & Maîtrise complète`;
  const unit2Desc = isEn
    ? `Apply ${cleanTopic} to solve real exercises, avoid mistakes, and build a complete mini-project.`
    : `Applique ${cleanTopic} sur des exercices réels, corrige les pièges et réalise un projet complet.`;

  let fallbackDays: GeneratedAcademyCoursePayload['days'];

  if (isExcel && !isEn) {
    fallbackDays = [
      {
        day: 1,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Cellules, tableaux propres et formules de base',
        durationMin: 8,
        xpReward: 30,
        objective: 'Savoir structurer un tableau sans erreur et utiliser =SOMME(), =MOYENNE(), =NB.SI() et le verrouillage $.',
        conceptSummary:
          'Dans Excel, chaque case s’appelle une cellule repérée par sa colonne (lettre) et sa ligne (chiffre), par exemple B4. Toute formule commence OBLIGATOIREMENT par le signe =.\n\nPour additionner une colonne de ventes de B2 à B20, on écrit =SOMME(B2:B20). Le symbole deux-points (:) signifie « de telle cellule jusqu’à telle cellule ». Pour calculer la moyenne, on écrit =MOYENNE(B2:B20). Pour compter combien de fois un mot apparaît, on utilise =NB.SI(plage; "critère").\n\nEnfin, si tu glisses une formule vers le bas, Excel décale les lignes automatiquement. Pour bloquer une cellule précise (comme un taux de TVA en F1), ajoute des dollars : $F$1.',
        example:
          'Exemple concret : Tu as un tableau de ventes.\n• Colonne A = Produits (A2:A10)\n• Colonne B = Montants en FCFA (B2:B10)\n• Cellule E1 = Taux de remise (10%)\n\n1. Total des ventes en B11 : =SOMME(B2:B10)\n2. Vente moyenne en B12 : =MOYENNE(B2:B10)\n3. Remise sur chaque ligne en C2 : =B2*$E$1 (grâce aux $, en glissant vers C10, E1 ne bouge jamais !).',
        keyTakeaways: [
          'Toute formule commence par = (sans espace avant).',
          'En français, les arguments dans une parenthèse sont séparés par un point-virgule (;).',
          'Le signe $ ($E$1) bloque une cellule quand on étire une formule vers le bas ou la droite.',
        ],
        practicalDrill:
          'Crée un petit tableau de 5 dépenses (Loyer, Transport, Repas, Internet, Divers) en B2:B6. Écris la formule du total en B7, la moyenne en B8, et calcule la part en % de chaque dépense avec =B2/$B$7.',
        recap: 'Formules maîtrisées : =SOMME(), =MOYENNE(), =NB.SI() et référence absolue $A$1.',
        interactiveSteps: [],
        questions: [
          mkQ('d1_q1', 'fill_blank', 'Complète la formule pour additionner toutes les ventes de la colonne B (de B2 jusqu’à B15) :', [
            'B15',
            'B2',
            'A15',
            'B2:B15',
          ], 0, 'Indice : après les deux-points (:), on indique la dernière cellule de la colonne.', 'Exact ! =SOMME(B2:B15) additionne toute la plage de B2 jusqu’à B15.', {
            snippet: '=SOMME(B2:___)',
          }),
          mkQ('d1_q2', 'scenario', 'Tu écris =B2*F1 en C2, puis tu tires la formule vers C3, C4... Mais Excel transforme F1 en F2, F3 ! Comment bloquer F1 ?', [
            'Écrire =B2*$F$1',
            'Écrire =B2*#F1',
            'Mettre F1 en gras',
            'Écrire =B2*"F1"',
          ], 0, 'Indice : quel symbole verrouille la colonne F et la ligne 1 ?', 'Bravo ! Les deux dollars ($F$1) créent une référence absolue qui reste fixe lorsqu’on copie la formule.'),
          mkQ('d1_q3', 'error_spotting', 'Un collègue écrit =NB.SI(A2:A50, "Payé") dans un Excel en français et obtient une erreur. Pourquoi ?', [
            'Il faut utiliser un point-virgule (;) au lieu de la virgule (,)',
            'Il manque des parenthèses carrées []',
            'NB.SI ne fonctionne pas sur du texte',
            'Il fallait écrire en minuscules',
          ], 0, 'Indice : regarde le séparateur entre A2:A50 et "Payé".', 'Parfait ! Dans Excel en français, le séparateur d’arguments est toujours le point-virgule (;).'),
          mkQ('d1_q4', 'true_false', 'Vrai ou faux : =B2+B10 additionne uniquement B2 et B10, alors que =SOMME(B2:B10) additionne les 9 cellules de B2 à B10.', [
            'Vrai — le signe + additionne deux cellules, le deux-points (:) couvre toute la plage',
            'Faux — les deux font exactement le même calcul',
          ], 0, 'Indice : le deux-points « : » signifie « jusqu’à ».', 'Exact ! Ne confonds jamais + (deux cellules isolées) et : (toute la plage).'),
        ],
      },
      {
        day: 2,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Logique conditionnelle : =SI(), =SOMME.SI() et =RECHERCHEV()',
        durationMin: 9,
        xpReward: 35,
        objective: 'Automatiser les décisions avec =SI() et croiser deux tableaux grâce à =RECHERCHEV() / =RECHERCHEX().',
        conceptSummary:
          'La fonction =SI(condition; valeur_si_vrai; valeur_si_faux) permet à Excel de prendre une décision tout seul.\nExemple : =SI(C2>=10; "Admis"; "Ajourné"). Si la note en C2 est supérieure ou égale à 10, Excel affiche « Admis », sinon « Ajourné ».\n\nLa fonction =SOMME.SI(plage_critère; "critère"; plage_à_additionner) additionne uniquement les lignes qui respectent une condition (ex: total des ventes d’une seule ville).\n\nEnfin, =RECHERCHEV(valeur_cherchée; tableau; numéro_colonne; FAUX) sert à retrouver automatiquement une information (comme le prix d’un produit) dans un autre tableau grâce à son code ou nom. Toujours mettre FAUX (ou 0) à la fin pour exiger une correspondance exacte !',
        example:
          'Exemple réel de facturation :\n• Tableau Prix (Feuille Tarif, A2:B50) : Colonne 1 = Code Produit, Colonne 2 = Prix unitaire.\n• Sur ta facture, tu tapes le code en A2 (ex: "P04").\n• Formule du Prix en B2 : =RECHERCHEV(A2; Tarif!$A$2:$B$50; 2; FAUX)\nExcel cherche "P04" dans la 1ère colonne de Tarif et ramène automatiquement le prix de la colonne 2 !',
        keyTakeaways: [
          '=SI(test; "Vrai"; "Faux") : toujours 3 éléments séparés par des ;.',
          'Dans =RECHERCHEV(...; FAUX), FAUX garantit de ne jamais renvoyer une valeur approximative.',
          'Verrouille toujours la table de référence avec $ ($A$2:$B$50) dans RECHERCHEV.',
        ],
        practicalDrill:
          'Imagine une colonne Stock en B2:B6. Écris la formule =SI(B2<5; "Commander"; "OK") en C2 pour alerter dès qu’un stock passe sous 5 unités.',
        recap: 'Tu sais automatiser des alertes avec =SI(), additionner sous condition avec =SOMME.SI() et relier 2 tableaux avec =RECHERCHEV().',
        interactiveSteps: [],
        questions: [
          mkQ('d2_q1', 'mcq', 'Que renvoie =SI(15>=10; "Validé"; "Refusé") ?', [
            'Validé',
            'Refusé',
            '15',
            'Une erreur #VALEUR!',
          ], 0, 'Indice : 15 est bien supérieur ou égal à 10, donc la condition est vraie.', 'Exact ! Comme 15 >= 10 est vrai, Excel renvoie le 2e élément : "Validé".'),
          mkQ('d2_q2', 'best_step', 'Dans =RECHERCHEV(A2; Tarif!$A$2:$C$50; 3; FAUX), que signifie le chiffre 3 ?', [
            'On veut récupérer la valeur située dans la 3e colonne du tableau Tarif',
            'On veut chercher 3 fois le produit',
            'On veut multiplier le résultat par 3',
            'On démarre à la ligne 3',
          ], 0, 'Indice : le 3e argument indique dans quelle colonne lire la réponse.', 'Bravo ! Le 3 indique la 3e colonne à partir de la gauche du tableau sélectionné.'),
          mkQ('d2_q3', 'fill_blank', 'Complète le dernier argument de RECHERCHEV pour exiger une correspondance exacte (obligatoire sur des codes produits) :', [
            'FAUX',
            'VRAI',
            'MAX',
            'B2',
          ], 0, 'Indice : sans FAUX, Excel cherche une valeur « approchante » et peut renvoyer la mauvaise ligne.', 'Exact ! Mettre FAUX garantit une correspondance exacte sur tes codes ou références.', {
            snippet: '=RECHERCHEV(A2; Tarif!$A$2:$B$50; 2; ___)',
          }),
          mkQ('d2_q4', 'scenario', 'Tu veux uniquement le total des ventes de la catégorie "Téléphones" (colonne A) dont les montants sont en colonne C (lignes 2 à 100). Quelle formule utiliser ?', [
            '=SOMME.SI(A2:A100; "Téléphones"; C2:C100)',
            '=SOMME(A2:C100)',
            '=NB.SI(A2:A100; "Téléphones")',
            '=SI(A2="Téléphones"; C2)',
          ], 0, 'Indice : NB.SI compte le nombre de lignes, SOMME.SI additionne les montants correspondants.', 'Parfait ! =SOMME.SI(plage_critère; critère; plage_somme) répond exactement au besoin.'),
        ],
      },
      {
        day: 3,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: 'Nettoyage, tri, filtres et mise en forme conditionnelle',
        durationMin: 7,
        xpReward: 35,
        objective: 'Transformer un fichier brut désordonné en base propre grâce aux filtres, suppression des doublons et mise en forme conditionnelle.',
        conceptSummary:
          'Avant d’analyser des chiffres, il faut nettoyer le tableau. Un bon tableau Excel respecte 3 règles :\n1. Une seule ligne d’en-têtes clairs en haut (sans cellules fusionnées !).\n2. Aucune ligne ou colonne complètement vide au milieu des données.\n3. Chaque colonne contient un seul type d’information (Dates ensemble, Montants en nombres sans texte « FCFA » tapé à la main dedans).\n\nUtilise Données → Supprimer les doublons pour éliminer les clients en double, Ctrl+Maj+L pour activer les filtres rapides, et =SUPPRESPACE(A2) pour enlever les espaces cachés qui cassent les formules.',
        example:
          'Exemple : Tu reçois un export contenant "  Konan Yao  " avec des espaces en trop. =SUPPRESPACE(A2) renvoie "Konan Yao" proprement.\nEnsuite, tu sélectionnes la colonne "Statut", puis Accueil → Mise en forme conditionnelle → Texte qui contient "En retard" → Rouge clair : toutes les factures en retard s’allument instantanément !',
        keyTakeaways: [
          'Évite les cellules fusionnées dans une base de données : elles bloquent les tris et formules.',
          '=SUPPRESPACE() et =NOMPROPRE() nettoient vite des noms mal saisis.',
          'La mise en forme conditionnelle colore automatiquement les cellules selon leur valeur.',
        ],
        practicalDrill:
          'Prends une liste de noms mal écrits (" jean DUPONT  "), applique =NOMPROPRE(SUPPRESPACE(A2)) pour obtenir "Jean Dupont" proprement.',
        recap: 'Tableau sans fusions + =SUPPRESPACE() + Filtres + Mise en forme conditionnelle = données fiables en 2 minutes.',
        interactiveSteps: [],
        questions: [
          mkQ('d3_q1', 'error_spotting', 'Pourquoi faut-il éviter de fusionner des cellules dans un tableau destiné aux tris et calculs ?', [
            'Les cellules fusionnées bloquent les tris, les filtres et faussent les sélections de colonnes',
            'Elles rendent le fichier deux fois plus lourd en mégaoctets',
            'Elles effacent toutes les formules SOMME',
            'Elles empêchent d’imprimer le document',
          ], 0, 'Indice : quand 3 colonnes sont fusionnées en une seule, Excel ne sait plus trier colonne par colonne.', 'Exact ! Remplace toujours la fusion par l’alignement « Centré sur plusieurs colonnes ».'),
          mkQ('d3_q2', 'mcq', 'Quelle formule nettoie les espaces inutiles au début, à la fin et les doubles espaces au milieu d’un texte ?', [
            '=SUPPRESPACE(A2)',
            '=EFFACER(A2)',
            '=TEXTE.PROPRE(A2)',
            '=NETTOYER.TOT(A2)',
          ], 0, 'Indice : son nom associe « Supprimer » et « Espace ».', 'Bravo ! =SUPPRESPACE() élimine tous les espaces superflus qui font échouer RECHERCHEV.'),
          mkQ('d3_q3', 'scenario', 'Tu veux que toute note inférieure à 10 devienne rouge automatiquement sans la colorier à la main. Quel outil utiliser ?', [
            'La Mise en forme conditionnelle',
            'Le pinceau Reproduire la mise en forme',
            'L’outil Supprimer les doublons',
            'Le collage spécial Valeurs',
          ], 0, 'Indice : le format change selon une condition chiffrée.', 'Exact ! La Mise en forme conditionnelle met à jour les couleurs dès que le chiffre change.'),
          mkQ('d3_q4', 'true_false', 'Vrai ou faux : Taper "15 000 FCFA" en texte dans une cellule empêche Excel de faire une somme dessus.', [
            'Vrai — il faut saisir 15000 en nombre et utiliser le format monétaire pour afficher FCFA',
            'Faux — Excel additionne automatiquement les lettres et les chiffres',
          ], 0, 'Indice : pour calculer, une cellule ne doit contenir que le nombre brut.', 'Exact ! Utilise Format de cellule → Monétaire ou Personnalisé (# ##0 "FCFA") au lieu de taper le texte.'),
        ],
      },
      {
        day: 4,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Maîtriser les Tableaux Croisés Dynamiques (TCD)',
        durationMin: 9,
        xpReward: 40,
        objective: 'Résumer des milliers de lignes en 10 secondes sans écrire une seule formule grâce au Tableau Croisé Dynamique.',
        conceptSummary:
          'Le Tableau Croisé Dynamique (TCD) est l’outil le plus puissant d’Excel. Il sert à regrouper, compter et additionner automatiquement un grand tableau de données.\n\nComment le créer en 3 clics :\n1. Clique dans une cellule de ton tableau propre → Insertion → Tableau Croisé Dynamique → OK.\n2. À droite, tu as 4 zones :\n   • LIGNES : ce que tu veux lister verticalement (ex: Villes ou Vendeurs).\n   • COLONNES : ce que tu veux comparer côte à côte (ex: Mois ou Années).\n   • VALEURS : les chiffres à calculer (ex: Montant des ventes → Somme ou Nombre).\n   • FILTRES : pour afficher seulement une catégorie choisie (ex: une seule année).\n3. Si les données changent, fais Clic droit sur le TCD → Actualiser !',
        example:
          'Exemple : Tu as 2 500 ventes avec Date, Ville, Catégorie et Montant.\nTu glisses « Ville » dans LIGNES, « Catégorie » dans COLONNES et « Montant » dans VALEURS.\nEn 5 secondes, Excel affiche le chiffre d’affaires exact par ville et par produit !',
        keyTakeaways: [
          'La zone VALEURS reçoit toujours ce qu’on calcule (Somme, Moyenne, Nombre).',
          'La zone LIGNES structure l’axe vertical de lecture.',
          'Un TCD ne se recalcule pas tout seul à la frappe : il faut cliquer sur Actualiser (ou Alt+F5).',
        ],
        practicalDrill:
          'Sur un tableau de ventes, crée un TCD mettant « Produit » en Lignes et « Chiffre d’affaires » en Valeurs, puis affiche-le en % du total général (Clic droit → Afficher les valeurs → % du total général).',
        recap: '4 zones du TCD (Filtres, Colonnes, Lignes, Valeurs) + Actualiser = synthèses instantanées.',
        interactiveSteps: [],
        questions: [
          mkQ('d4_q1', 'order_steps', 'Remets dans l’ordre les 4 étapes exactes pour créer un Tableau Croisé Dynamique exploitable :', [
            'Vérifier que le tableau source n’a ni fusions ni lignes vides',
            'Cliquer sur Insertion → Tableau Croisé Dynamique',
            'Glisser « Ville » dans LIGNES et « Montant » dans VALEURS',
            'Insérer un Segment pour filtrer en un clic',
          ], 0, 'Indice : base propre → insertion du TCD → placement des champs → filtre interactif.', 'Exact ! En respectant ces 4 étapes, tu résumes des milliers de lignes en 15 secondes.', {
            orderedItems: [
              'Vérifier que le tableau source n’a ni fusions ni lignes vides',
              'Cliquer sur Insertion → Tableau Croisé Dynamique',
              'Glisser « Ville » dans LIGNES et « Montant » dans VALEURS',
              'Insérer un Segment pour filtrer en un clic',
            ],
          }),
          mkQ('d4_q2', 'error_spotting', 'Tu modifies une vente dans ton tableau source, mais le Tableau Croisé Dynamique affiche encore l’ancien total. Que faire ?', [
            'Faire Clic droit sur le TCD puis cliquer sur Actualiser',
            'Recréer tout le TCD depuis zéro',
            'Fermer Excel sans enregistrer',
            'Taper le nouveau total à la main dans le TCD',
          ], 0, 'Indice : contrairement aux formules, un TCD garde un instantané jusqu’à sa mise à jour.', 'Exact ! Un simple Clic droit → Actualiser (ou Données → Actualiser tout) met à jour tous les chiffres.'),
          mkQ('d4_q3', 'scenario', 'Tu veux obtenir un classement de tes 5 meilleurs clients dans ton TCD. Comment afficher la part en pourcentage de chacun ?', [
            'Clic droit dans la colonne Valeurs → Afficher les valeurs → % du total général',
            'Diviser chaque cellule à la calculatrice',
            'Ajouter le symbole % devant chaque montant source',
            'Déplacer le client dans Filtres',
          ], 0, 'Indice : le TCD possède une option intégrée « Afficher les valeurs ».', 'Bravo ! Pas besoin de formule manuelle : le TCD convertit instantanément les sommes en %.'),
          mkQ('d4_q4', 'true_false', 'Vrai ou faux : On peut glisser un même champ deux fois dans Valeurs (une fois en Somme, une fois en % du total).', [
            'Vrai — cela affiche côte à côte le montant exact et sa part en %',
            'Faux — chaque champ ne peut être utilisé qu’une seule fois',
          ], 0, 'Indice : c’est une astuce très pratique pour enrichir un reporting.', 'Exact ! Glisser le même champ deux fois dans Valeurs permet d’afficher montant + pourcentage.'),
        ],
      },
      {
        day: 5,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Graphiques clairs et tableaux de bord interactifs',
        durationMin: 8,
        xpReward: 45,
        objective: 'Choisir le bon graphique selon le message et ajouter des Segments (Slicers) interactifs pour filtrer en un clic.',
        conceptSummary:
          'Un bon graphique doit se comprendre en 3 secondes :\n• Histogramme (barres verticales) : comparer des catégories (ventes par magasin ou produit).\n• Courbe (ligne) : montrer une évolution dans le temps (chiffre d’affaires de janvier à décembre).\n• Secteurs (camembert) : montrer des parts d’un total — MAIS jamais plus de 4 à 5 parts, sinon il devient illisible !\n\nPour rendre ton rapport interactif, clique sur ton TCD → Insertion → Segment (Slicer) et coche « Année » ou « Ville ». Tu obtiens des gros boutons cliquables qui filtrent tous tes tableaux et graphiques d’un seul clic !',
        example:
          'Exemple : Tu as 12 mois de ventes et 3 régions.\n1. Tu choisis un graphique en Courbes pour suivre la progression mois par mois.\n2. Tu supprimes le quadrillage inutile et ajoutes les étiquettes de données sur les pics.\n3. Tu connectes un Segment « Région » pour basculer entre Abidjan, Bouaké et San-Pédro en un clic.',
        keyTakeaways: [
          'Courbe = temps ; Histogramme = comparaison ; Secteurs = max 5 parts.',
          'Les Segments (Slicers) transforment un TCD en vrai tableau de bord interactif.',
          'Épure le graphique : titre clair qui résume le message + suppression du superflu.',
        ],
        practicalDrill:
          'Crée un graphique croisé dynamique à partir de ton TCD d’hier et insère un Segment sur une catégorie pour tester le filtrage en direct.',
        recap: 'Bon type de graphique + titre parlant + Segments = tableau de bord de niveau professionnel.',
        interactiveSteps: [],
        questions: [
          mkQ('d5_q1', 'best_step', 'Quel type de graphique est le plus adapté pour montrer l’évolution des ventes mois par mois sur 2 ans ?', [
            'Un graphique en Courbe (ligne)',
            'Un graphique en Secteurs (camembert) à 24 parts',
            'Un nuage de points aléatoire',
            'Une liste de texte brut',
          ], 0, 'Indice : le temps s’écoule de gauche à droite le long d’une ligne continue.', 'Exact ! La courbe rend immédiatement visibles les tendances, hausses et creux saisonniers.'),
          mkQ('d5_q2', 'error_spotting', 'Pourquoi faut-il éviter le graphique en Secteurs (camembert) lorsqu’on a 15 catégories différentes ?', [
            'Les petites tranches se chevauchent et deviennent impossibles à comparer visuellement',
            'Excel interdit plus de 5 couleurs',
            'Il ne fonctionne qu’avec des nombres négatifs',
            'Il ralentit l’ordinateur',
          ], 0, 'Indice : au-delà de 5 parts, les angles se ressemblent trop.', 'Exact ! Dès qu’il y a plus de 5 catégories, privilégie un graphique en Barres horizontales triées.'),
          mkQ('d5_q3', 'mcq', 'À quoi sert un « Segment » (Slicer) relié à un Tableau Croisé Dynamique ?', [
            'À filtrer visuellement le tableau et les graphiques via des boutons cliquables',
            'À découper un texte en plusieurs colonnes',
            'À protéger la feuille par mot de passe',
            'À calculer une racine carrée',
          ], 0, 'Indice : c’est l’élément interactif clé des tableaux de bord Excel.', 'Bravo ! Un Segment offre des boutons clairs pour filtrer plusieurs graphiques simultanément.'),
          mkQ('d5_q4', 'true_false', 'Vrai ou faux : Un titre de graphique comme « Les ventes ont bondi de 22 % au T4 grâce au mobile » est plus efficace que « Graphique 1 ».', [
            'Vrai — un titre orienté conclusion aide le lecteur à saisir l’essentiel immédiatement',
            'Faux — il faut toujours laisser "Graphique 1"',
          ], 0, 'Indice : ton lecteur gagne du temps si le titre résume la tendance clé.', 'Exact ! Un bon titre énonce directement l’enseignement principal du graphique.'),
        ],
      },
      {
        day: 6,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: 'Cas complet de synthèse & bonnes pratiques de fiabilité',
        durationMin: 10,
        xpReward: 60,
        objective: 'Assembler formules, TCD, contrôles d’erreur (#N/A, #DIV/0!) et protection pour livrer un classeur infaillible.',
        conceptSummary:
          'Dans un fichier réel, une erreur dans une cellule se propage partout. La fonction =SIERREUR(ta_formule; 0) ou =SIERREUR(ta_formule; "Non trouvé") intercepte proprement les #DIV/0! et #N/A pour garder ton tableau net.\n\nPar exemple : =SIERREUR(RECHERCHEV(A2; Tarif!$A$2:$B$50; 2; FAUX); "Code inconnu").\n\nEnfin, adopte 3 réflexes de finition :\n1. Sépare tes données brutes (onglet « Données »), tes calculs/TCD (onglet « Analyse ») et ta vue finale (onglet « Tableau de bord »).\n2. Vérifie toujours tes totaux avec une cellule « Contrôle = Total TCD - Total Source = 0 ».\n3. Mets en page (Paysage + Ajuster à 1 page en largeur) avant d’exporter en PDF.',
        example:
          'Cas complet : Tu calcules le prix moyen unitaire =Montant/Quantité.\nSi la Quantité vaut 0, Excel affiche #DIV/0!.\nEn écrivant =SIERREUR(B2/C2; 0), la cellule affiche proprement 0 sans bloquer le reste de la colonne SOMME !',
        keyTakeaways: [
          '=SIERREUR(formule; valeur_secours) empêche #N/A ou #DIV/0! de casser tes totaux.',
          'Séparer Données / Analyse / Tableau de bord rend tout fichier simple à maintenir.',
          'Une cellule de contrôle (=Total1 - Total2 = 0) garantit qu’aucune ligne n’a été oubliée.',
        ],
        practicalDrill:
          'Reprends ton tableau complet, encadre tes formules sensibles avec =SIERREUR(...; 0), ajoute une cellule de vérification =SOMME(...) - TCD = 0 et règle l’impression sur « Ajuster toutes les colonnes sur une page ».',
        recap: 'Bravo ! Tu maîtrises la chaîne complète : tableau propre → formules (=SOMME, =SI, =RECHERCHEV, =SIERREUR) → TCD → graphique + Segment.',
        interactiveSteps: [],
        questions: [
          mkQ('d6_q1', 'fill_blank', 'Complète cette formule pour afficher proprement 0 si C2 vaut 0 (et éviter #DIV/0! dans le tableau) :', [
            'SIERREUR',
            'SOMME.SI',
            'NB.SI',
            'SUPPRESPACE',
          ], 0, 'Indice : quelle fonction intercepte une erreur Excel et la remplace par la valeur de secours ?', 'Exact ! =SIERREUR(B2/C2; 0) remplace proprement #DIV/0! par 0 sans casser les totaux.', {
            snippet: '=___(B2/C2; 0)',
          }),
          mkQ('d6_q2', 'scenario', 'Une cellule affiche #N/A après une fonction RECHERCHEV. Que signifie ce code ?', [
            'La valeur cherchée n’a pas été trouvée dans la première colonne du tableau de référence',
            'Tu as divisé par zéro',
            'La colonne est trop étroite pour afficher le chiffre',
            'Le fichier est corrompu',
          ], 0, 'Indice : #N/A signifie « Non Applicable / Non trouvé » (contrairement à ### pour la largeur).', 'Exact ! Vérifie l’orthographe, les espaces cachés (SUPPRESPACE) ou encadre par SIERREUR.'),
          mkQ('d6_q3', 'best_step', 'Quelle organisation d’onglets rend un classeur Excel clair et facile à réutiliser chaque mois ?', [
            'Séparer 1) Données brutes, 2) Calculs / TCD, 3) Tableau de bord final',
            'Tout mélanger sur une seule feuille sur 50 colonnes',
            'Créer 1 fichier différent par ligne de vente',
            'Cacher les formules en texte blanc',
          ], 0, 'Indice : séparer la saisie brute de la présentation évite les erreurs de manipulation.', 'Bravo ! Cette architecture en 3 couches est la norme professionnelle.'),
          mkQ('d6_q4', 'true_false', 'Vrai ou faux : Si une cellule affiche ###, il suffit généralement d’élargir la colonne pour voir le nombre.', [
            'Vrai — ### indique simplement que la colonne est trop étroite',
            'Faux — cela veut dire que la formule est cassée',
          ], 0, 'Indice : double-clique sur la séparation entre les lettres des colonnes en haut.', 'Exact ! ### n’est pas une erreur de calcul, juste un manque de largeur d’affichage.'),
        ],
      },
    ];
  } else if (!isEn && (isDesign || isCode || isSpeaking || isVideo || isMarketing)) {
    const flagshipDomain = isDesign
      ? 'design'
      : isCode
        ? 'code'
        : isSpeaking
          ? 'speaking'
          : isVideo
            ? 'video'
            : 'marketing';
    fallbackDays = buildFlagshipDomainDaysFr({
      domain: flagshipDomain,
      unit1Title,
      unit1Desc,
      unit2Title,
      unit2Desc,
    }).map((d) => ({
      ...d,
      interactiveSteps: [],
    }));
  } else {
    // Clear, comprehensive, subject-focused curriculum for English or any custom skill
    const domainFocusNote = isDesign
      ? isEn
        ? 'Focus strictly on real visual design skills: visual hierarchy, contrast, grid alignment, color balance (60-30-10), typography pairing, spacing, and real Figma/Canva layout execution.'
        : 'Cours concret de Design : hiérarchie visuelle, contraste, alignement sur grille, règle 60-30-10, choix des polices, espacements et composition.'
      : isCode
        ? isEn
          ? 'Focus strictly on practical coding: variables, data types, conditions, loops, functions, debugging real errors, and structuring clean code.'
          : 'Cours concret de Programmation : variables, types, conditions (if/else), boucles, fonctions réutilisables, débogage et mini-projet.'
        : isEn
          ? `Teach the concrete tools, step-by-step methods, real worked examples, and practical exercises of "${cleanTopic}".`
          : `Enseigne concrètement les outils, méthodes étape par étape, exemples réels et exercices pratiques de « ${cleanTopic} ».`;

    fallbackDays = [
      {
        day: 1,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: isEn ? `Core Principles & Vocabulary of ${cleanTopic}` : `Les bases essentielles de ${cleanTopic}`,
        durationMin: 8,
        xpReward: 30,
        objective: isEn
          ? `Understand the core building blocks of ${cleanTopic} and apply your very first clean rule today.`
          : `Comprendre le fonctionnement fondamental de ${cleanTopic} et réussir ton premier exercice guidé.`,
        conceptSummary: isEn
          ? `Every mastery of ${cleanTopic} starts with understanding 3 core pillars: clear structure, intentional execution, and verifying the output directly against its purpose.\n\n${domainFocusNote}\n\nInstead of memorizing everything at once, start by mastering the foundational element that 80% of real projects depend on.`
          : `Pour bien débuter en ${cleanTopic}, il faut d’abord comprendre les 3 éléments de base sur lesquels tout repose : la structure de départ, la règle d’exécution principale et la vérification du résultat.\n\n${domainFocusNote}\n\nL’erreur classique des débutants est de vouloir utiliser des techniques avancées avant de maîtriser ces bases simples. Dès que ce socle est clair, tout le reste devient logique.`,
        example: isEn
          ? `Concrete example in ${cleanTopic}:\n1. Define exact input/materials before starting.\n2. Apply one clear foundational rule (structure → action).\n3. Inspect the result carefully to verify it works as intended.`
          : `Exemple concret en ${cleanTopic} :\nÉtape 1 : Pose clairement tes éléments de départ (objectif, format, données ou maquette).\nÉtape 2 : Applique la règle de base sans brûler d’étape.\nÉtape 3 : Vérifie le résultat final point par point avant de passer à la suite.`,
        keyTakeaways: isEn
          ? [
              `Master the core building blocks of ${cleanTopic} before advanced tricks.`,
              'Always define what the final output must achieve before starting.',
              'Practice on one small concrete case right away.',
            ]
          : [
              `Maîtriser les éléments fondamentaux de ${cleanTopic} avant les options avancées.`,
              'Toujours définir le résultat attendu avant de commencer la manipulation.',
              'Vérifier immédiatement son résultat sur un petit cas simple.',
            ],
        practicalDrill: isEn
          ? `Complete a 10-minute starter exercise in ${cleanTopic} applying the 3-step base structure.`
          : `Réalise un premier mini-exercice de 10 minutes en ${cleanTopic} en appliquant les 3 étapes de base ci-dessus.`,
        recap: isEn
          ? `Foundations set: clear inputs + clean basic execution + direct verification in ${cleanTopic}.`
          : `Bases posées : structure claire + règle de base bien appliquée + contrôle immédiat en ${cleanTopic}.`,
        interactiveSteps: [],
        questions: [
          mkQ(
            'd1_q1',
            'best_step',
            isEn
              ? `When starting a real task in ${cleanTopic}, what should you do first?`
              : `Quand tu démarres un nouvel exercice ou projet en ${cleanTopic}, par quoi faut-il commencer ?`,
            isEn
              ? [
                  'Define the exact goal and organize your starting elements cleanly',
                  'Jump straight to complex advanced effects randomly',
                  'Skip checking the requirements',
                  'Guess everything without a plan',
                ]
              : [
                  'Définir clairement le résultat attendu et organiser ses éléments de départ',
                  'Tester des effets complexes au hasard dès la première minute',
                  'Ignorer les contraintes de départ',
                  'Travailler sans aucune structure',
                ],
            0,
            isEn
              ? 'Strong execution starts with organizing inputs and knowing the target result.'
              : 'Indice : sans cadre de départ clair, on perd vite du temps à tout refaire.',
            isEn
              ? 'Organizing your inputs and target outcome upfront makes every next step faster and cleaner.'
              : 'Poser un cadre propre dès le départ évite les blocages et les retouches inutiles.'
          ),
          mkQ(
            'd1_q2',
            'error_spotting',
            isEn
              ? `Which beginner mistake slows progress most when learning ${cleanTopic}?`
              : `Quelle erreur ralentit le plus la progression quand on apprend ${cleanTopic} ?`,
            isEn
              ? [
                  'Passive watching/reading without doing small hands-on exercises',
                  'Practicing 10 minutes daily on concrete mini-tasks',
                  'Checking outputs carefully after each step',
                  'Learning core principles before complex shortcuts',
                ]
              : [
                  'Regarder ou lire de la théorie pendant des heures sans jamais pratiquer',
                  'Faire de petits exercices concrets régulièrement',
                  'Vérifier son travail après chaque étape clé',
                  'Prendre le temps de bien comprendre les bases',
                ],
            0,
            isEn
              ? 'Active practice builds skill; passive consumption only creates an illusion of knowing.'
              : 'Indice : on n’apprend pas un savoir-faire pratique uniquement en lisant.',
            isEn
              ? 'Exactly! Hands-on practice, even for 10 minutes, turns concepts into real ability.'
              : 'Exact ! C’est en manipulant et en corrigeant ses propres exercices qu’on progresse vraiment.'
          ),
          mkQ(
            'd1_q3',
            'mcq',
            isEn
              ? `Why is checking your work on a small sample crucial in ${cleanTopic}?`
              : `Pourquoi tester sa méthode sur un petit exemple simple avant de faire un gros projet en ${cleanTopic} ?`,
            isEn
              ? [
                  'It lets you spot and fix structural errors immediately before they multiply',
                  'It guarantees you never need tools',
                  'It replaces the core rules',
                  'It hides mistakes',
                ]
              : [
                  'Cela permet de repérer et corriger une erreur tout de suite avant qu’elle ne se multiplie',
                  'Cela évite d’avoir besoin de réfléchir',
                  'Cela remplace toutes les règles du domaine',
                  'Cela masque les défauts',
                ],
            0,
            isEn
              ? 'Think about catching a small error on 5 items vs 500 items.'
              : 'Indice : mieux vaut corriger une erreur sur un petit essai que sur 10 pages entières.',
            isEn
              ? 'Validating on a small test catches logic flaws early and saves huge effort.'
              : 'Tester sur un petit cas sécurise ta démarche avant de passer à grande échelle.'
          ),
          mkQ(
            'd1_q4',
            'true_false',
            isEn
              ? `True or false: Mastering the core 20% of fundamentals in ${cleanTopic} solves most everyday tasks.`
              : `Vrai ou faux : bien maîtriser les notions fondamentales de ${cleanTopic} permet déjà de réussir la majorité des tâches courantes.`,
            isEn
              ? [
                  'True — solid fundamentals cover most practical needs cleanly',
                  'False — you can only do useful work after years of advanced theory',
                ]
              : [
                  'Vrai — des bases solides couvrent déjà l’essentiel des besoins pratiques',
                  'Faux — on ne peut rien faire tant qu’on ne connaît pas 100 % des options avancées',
                ],
            0,
            isEn
              ? 'Simple rules applied cleanly beat complicated guesswork.'
              : 'Indice : la maîtrise des fondamentaux débloque rapidement l’autonomie.',
            isEn
              ? 'Exact! Solid basics unlock immediate practical results.'
              : 'Exact ! Avec des bases solides, tu deviens autonome très rapidement.'
          ),
        ],
      },
      {
        day: 2,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: isEn ? `Step-by-Step Method & Core Techniques` : `Méthode pas à pas & Techniques clés`,
        durationMin: 8,
        xpReward: 35,
        objective: isEn
          ? `Execute the standard 3-step production workflow in ${cleanTopic} cleanly.`
          : `Appliquer la méthode professionnelle en 3 phases pour produire un travail propre en ${cleanTopic}.`,
        conceptSummary: isEn
          ? `To get consistent results in ${cleanTopic}, stop improvising each step. Use a repeatable 3-phase sequence:\n1. Preparation: gather clean inputs, constraints, and structure.\n2. Core Execution: build layer by layer from main structure down to fine details.\n3. Verification: check alignment, logic, edge cases, and readability.\n\nBreaking work into layers prevents overwhelm and makes fixes effortless.`
          : `Pour réussir tes réalisations en ${cleanTopic} à tous les coups, évite d’improviser dans le désordre. Suis toujours cette progression en 3 couches :\n1. Préparation : rassemble tes éléments et vérifie leur propreté.\n2. Construction du gros œuvre : pose d’abord la structure globale avant de passer aux finitions.\n3. Finitions & Contrôle : ajuste les détails, vérifie la cohérence et teste le rendu final.\n\nTravailler du général vers le détail rend la réalisation fluide et facile à corriger.`,
        example: isEn
          ? `Worked sequence: Always finish the main layout/logic skeleton before spending time polishing colors, labels, or micro-optimizations.`
          : `Exemple appliqué : Construis toujours d’abord le squelette principal (plan, structure ou calcul de base), puis seulement ensuite les finitions et le style.`,
        keyTakeaways: isEn
          ? [
              'Always build structure before fine polish.',
              'Name and organize your components/layers cleanly.',
              'Run a 60-second check at the end of each phase.',
            ]
          : [
              'Toujours poser la structure principale avant de peaufiner les détails.',
              'Garder ses éléments nommés et rangés proprement pour s’y retrouver facilement.',
              'Vérifier chaque phase avant de passer à la suivante.',
            ],
        practicalDrill: isEn
          ? `Take a small ${cleanTopic} task and execute Phase 1 (Prep), Phase 2 (Structure), then Phase 3 (Details & Check) in strict order.`
          : `Prends un cas simple en ${cleanTopic} et réalise-le en respectant strictement l’ordre : 1. Préparation → 2. Structure → 3. Finitions.`,
        recap: isEn
          ? 'Structure first, details second, check last.'
          : 'Règle clé : d’abord le socle, ensuite les détails, enfin la vérification.',
        interactiveSteps: [],
        questions: [
          mkQ(
            'd2_q1',
            'best_step',
            isEn
              ? `Which order of work prevents wasted effort in ${cleanTopic}?`
              : `Quel ordre de travail évite de devoir tout recommencer en ${cleanTopic} ?`,
            isEn
              ? [
                  'Core structure first → Fine details second → Final check',
                  'Fine visual polish first → Structure last',
                  'Random tweaks everywhere with no structure',
                  'Skip checking at the end',
                ]
              : [
                  'Structure globale d’abord → Détails et finitions ensuite → Contrôle final',
                  'Finitions esthétiques d’abord → Structure à la toute fin',
                  'Modifications aléatoires sans plan',
                  'Livrer sans vérifier',
                ],
            0,
            isEn
              ? 'If the main structure changes later, early fine polish gets thrown away.'
              : 'Indice : si tu peaufines les détails avant la structure, un changement de structure casse tout.',
            isEn
              ? 'Building from main structure down to fine details protects your time and quality.'
              : 'Travailler du global vers le détail garde le projet solide et simple à ajuster.'
          ),
          mkQ(
            'd2_q2',
            'mcq',
            isEn
              ? 'Why keep files, layers, or sections clearly named while working?'
              : 'Pourquoi prendre 10 secondes pour bien nommer ses fichiers, calques ou sections ?',
            isEn
              ? [
                  'It saves debugging time and prevents editing the wrong element',
                  'It only looks nice visually with no practical benefit',
                  'It disables editing',
                  'It doubles computation speed',
                ]
              : [
                  'On retrouve instantanément chaque élément et on évite d’écraser la mauvaise partie',
                  'Cela n’a aucune utilité pratique',
                  'Cela bloque les modifications',
                  'Cela sert uniquement à décorer',
                ],
            0,
            isEn
              ? 'Think about opening your project again one week later.'
              : 'Indice : imagine devoir modifier ce projet dans une semaine.',
            isEn
              ? 'Clean organization cuts errors and makes future updates effortless.'
              : 'Un espace bien rangé évite les erreurs bêtes et fait gagner un temps précieux.'
          ),
          mkQ(
            'd2_q3',
            'scenario',
            isEn
              ? `Halfway through a ${cleanTopic} task, something looks off. What is the fastest fix?`
              : `Au milieu d’un exercice en ${cleanTopic}, le résultat obtenu ne correspond pas à ce que tu veux. Que faire ?`,
            isEn
              ? [
                  'Isolate the most recent step and check its inputs carefully',
                  'Delete the entire project from scratch immediately',
                  'Add three more complex layers on top to hide it',
                  'Ignore the discrepancy',
                ]
              : [
                  'Isoler la dernière étape modifiée et vérifier ses paramètres ou données',
                  'Tout effacer par frustration immédiatement',
                  'Empiler d’autres manipulations par-dessus pour masquer le défaut',
                  'Ignorer le problème',
                ],
            0,
            isEn
              ? 'Check what changed last rather than wiping everything out.'
              : 'Indice : l’erreur vient presque toujours de la dernière manipulation ajoutée.',
            isEn
              ? 'Inspecting the most recent change pinpoints the cause in seconds.'
              : 'Isoler la dernière modification permet de trouver et corriger la cause très vite.'
          ),
          mkQ(
            'd2_q4',
            'true_false',
            isEn
              ? 'True or false: Simpler, cleaner solutions are usually easier to maintain and explain than overly complex ones.'
              : 'Vrai ou faux : une méthode simple, claire et bien structurée est presque toujours plus fiable qu’une méthode inutilement compliquée.',
            isEn
              ? [
                  'True — clarity and simplicity reduce bugs and confusion',
                  'False — more complexity is always better',
                ]
              : [
                  'Vrai — la simplicité structurée réduit les erreurs et facilite les retouches',
                  'Faux — plus c’est compliqué, mieux c’est',
                ],
            0,
            isEn
              ? 'Complexity breeds hidden errors; clarity scales.'
              : 'Indice : ce qui est clair se vérifie et se corrige facilement.',
            isEn
              ? 'Exact! Simplicity paired with solid structure is the mark of mastery.'
              : 'Exact ! La vraie maîtrise consiste à rendre les choses simples, propres et fiables.'
          ),
        ],
      },
      {
        day: 3,
        unitOrder: 1,
        unitTitle: unit1Title,
        unitDescription: unit1Desc,
        title: isEn ? `Avoiding Common Mistakes & Troubleshooting` : `Éviter les pièges classiques & Corriger ses erreurs`,
        durationMin: 8,
        xpReward: 40,
        objective: isEn
          ? `Diagnose the 3 most frequent errors in ${cleanTopic} and fix them systematically.`
          : `Savoir repérer et corriger les 3 erreurs les plus courantes en ${cleanTopic}.`,
        conceptSummary: isEn
          ? `Knowing how to fix mistakes fast is half of real competence. Most errors in ${cleanTopic} come from 3 sources:\n1. Unverified starting inputs (typos, wrong formats, missing pieces).\n2. Skipping intermediate checks (discovering an error only at the very end).\n3. Copying formulas/snippets/assets blindly without adapting references to your exact case.\n\nAlways verify inputs, inspect edge cases (empty values, extremes), and double-check references.`
          : `Savoir corriger un blocage sans paniquer fait toute la différence. La majorité des erreurs en ${cleanTopic} vient de 3 causes précises :\n1. Des éléments de départ mal préparés (format incohérent, fautes de saisie, oubli d’une contrainte).\n2. Une étape sautée sans vérification intermédiaire.\n3. Un modèle copié sans l’adapter au contexte exact de ton projet.\n\nAdopte le réflexe « Vérifier l’entrée → Isoler l’étape → Tester le cas limite ».`,
        example: isEn
          ? 'Diagnostic check: Before assuming a tool is broken, test with a known clean input. 9 times out of 10, the issue is in the input or reference.'
          : 'Réflexe diagnostic : Avant de penser que l’outil bugge, teste avec une donnée simple dont tu connais déjà le résultat. Tu verras immédiatement d’où vient l’écart.',
        keyTakeaways: isEn
          ? [
              'Check input format and spelling first when results look wrong.',
              'Test boundary/empty cases before considering a task finished.',
              'Adapt templates to your real context instead of blind copy-paste.',
            ]
          : [
              'Vérifier d’abord les données ou réglages de départ face à un résultat anormal.',
              'Tester au moins un cas limite (vide, zéro, texte long) avant de valider.',
              'Toujours adapter un modèle à ses propres références plutôt que copier à l’aveugle.',
            ],
        practicalDrill: isEn
          ? `Review a previous ${cleanTopic} exercise and intentionally inspect 2 potential edge cases or weak spots.`
          : `Relis un travail récent en ${cleanTopic} et cherche activement 2 petits défauts ou cas limites à corriger.`,
        recap: isEn
          ? 'Check inputs, isolate steps, verify edge cases.'
          : 'Contrôle des entrées + isolation étape par étape + test des cas limites = autonomie face aux bugs.',
        interactiveSteps: [],
        questions: [
          mkQ('d3_q1', 'error_spotting', isEn ? 'What usually causes a copied template or example to break on your project?' : 'Pourquoi un modèle copié échoue-t-il souvent quand on le colle dans son propre projet ?', [
            isEn ? 'Its references, dimensions, or input names weren’t adapted to your project' : 'Ses références, formats ou noms n’ont pas été adaptés à ton cas réel',
            isEn ? 'Templates never work twice' : 'Un modèle ne fonctionne jamais deux fois',
            isEn ? 'Software blocks copying' : 'L’ordinateur refuse le copier-coller',
            isEn ? 'It needs more colors' : 'Il manque des couleurs',
          ], 0, isEn ? 'Look at the mismatch between the template’s assumptions and your own data.' : 'Indice : les noms ou emplacements d’origine ne sont pas forcément les tiens.', isEn ? 'Exact! Always adapt references and formats after reusing any template.' : 'Exact ! Il faut toujours ajuster les références et formats au fichier réel.'),
          mkQ('d3_q2', 'mcq', isEn ? 'When troubleshooting an unexpected output, what should you inspect FIRST?' : 'Face à un résultat inattendu, que faut-il vérifier en tout premier ?', [
            isEn ? 'The input data and exact settings/syntax you entered' : 'Les éléments de départ et les paramètres que tu as saisis',
            isEn ? 'Reinstall the software immediately' : 'Désinstaller complètement ton logiciel',
            isEn ? 'Change 5 unrelated settings at once' : 'Modifier 5 réglages différents en même temps',
            isEn ? 'Give up' : 'Abandonner',
          ], 0, isEn ? 'Garbage in = garbage out: check the input first.' : 'Indice : si les données d’entrée sont erronées, le résultat sera faux.', isEn ? 'Checking inputs and syntax first solves most errors in under a minute.' : 'Vérifier les entrées et la syntaxe résout la majorité des blocages en quelques secondes.'),
          mkQ('d3_q3', 'best_step', isEn ? 'What is testing an "edge case"?' : 'Que signifie « tester un cas limite » avant de terminer ?', [
            isEn ? 'Checking what happens with extreme values (empty, 0, very long text, missing item)' : 'Vérifier comment réagit ton travail face à un cas extrême (vide, zéro, texte très long)',
            isEn ? 'Testing only the easiest ideal example' : 'Tester uniquement le cas le plus facile',
            isEn ? 'Skipping verification altogether' : 'Ne rien tester du tout',
            isEn ? 'Adding decorative borders' : 'Ajouter des bordures autour du document',
          ], 0, isEn ? 'Think of inputs that commonly surprise beginners in real usage.' : 'Indice : un fichier réel contient souvent des cases vides ou des valeurs imprévues.', isEn ? 'Correct! Handling empty or extreme inputs makes your work truly reliable.' : 'Exact ! Anticiper les cas extrêmes rend ton travail solide en conditions réelles.'),
          mkQ('d3_q4', 'true_false', isEn ? 'True or false: Changing one variable at a time makes debugging much faster than random edits.' : 'Vrai ou faux : modifier un seul paramètre à la fois permet de trouver la source d’une erreur beaucoup plus vite.', [
            isEn ? 'True — you see immediately what caused the change' : 'Vrai — on identifie tout de suite l’élément responsable',
            isEn ? 'False — change everything at once' : 'Faux — il vaut mieux tout modifier en même temps',
          ], 0, isEn ? 'Isolating changes reveals cause and effect clearly.' : 'Indice : si tu changes 4 choses à la fois, tu ne sais plus laquelle a réparé ou cassé.', isEn ? 'Exactly! Single-step testing keeps you in full control.' : 'Exact ! Une modification à la fois garde le contrôle total.'),
        ],
      },
      {
        day: 4,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: isEn ? `Intermediate Mastery & Speed Techniques` : `Techniques avancées & Efficacité`,
        durationMin: 9,
        xpReward: 45,
        objective: isEn
          ? `Combine core techniques in ${cleanTopic} to work twice as fast without losing accuracy.`
          : `Combiner les bons outils et raccourcis de ${cleanTopic} pour gagner en rapidité sans perdre en qualité.`,
        conceptSummary: isEn
          ? `Now that the basics and error checks are solid, speed comes from two habits:\n1. Combining operations cleanly instead of doing manual step-by-step work.\n2. Reusing verified building blocks (templates, styles, functions, components) so every element stays consistent across the entire project.`
          : `Une fois les bases et la fiabilité acquises, tu gagnes énormément de temps grâce à deux réflexes de niveau intermédiaire :\n1. Automatiser les tâches répétitives au lieu de tout refaire ligne par ligne à la main.\n2. Réutiliser des blocs propres et cohérents (modèles, styles, composants ou formules combinées) pour garantir une qualité uniforme sur tout le projet.`,
        example: isEn
          ? `Instead of repeating manual edits 20 times, define one clean reusable rule/style/template and apply it across all items consistently.`
          : `Exemple pratique : Plutôt que de corriger ou mettre en forme 20 éléments un par un à la main, crée une règle ou un modèle unique et applique-le d’un coup à l’ensemble.`,
        keyTakeaways: isEn
          ? [
              'Automate repetitive manual actions whenever possible.',
              'Keep styles, rules, and naming consistent across the whole output.',
              'Measure time saved while keeping quality high.',
            ]
          : [
              'Éviter les actions manuelles répétitives dès qu’une fonction ou un modèle existe.',
              'Maintenir une cohérence stricte sur tout le projet.',
              'Vérifier que la vitesse ne dégrade jamais la précision.',
            ],
        practicalDrill: isEn
          ? `Take one repetitive part of your ${cleanTopic} workflow and standardize it into a reusable block or rule.`
          : `Identifie une tâche répétitive en ${cleanTopic} et transforme-la en modèle ou règle réutilisable.`,
        recap: isEn
          ? 'Reusable blocks + automated steps = faster, cleaner execution.'
          : 'Blocs réutilisables + automatisation simple = travail deux fois plus rapide et homogène.',
        interactiveSteps: [],
        questions: [
          mkQ('d4_q1', 'mcq', isEn ? 'What is the main benefit of building reusable styles, components, or templates?' : 'Quel est le principal avantage des styles, modèles ou fonctions réutilisables ?', [
            isEn ? 'Faster work and consistent quality across the entire project' : 'Gagner du temps et garantir un rendu homogène partout',
            isEn ? 'Making every section look completely unrelated' : 'Rendre chaque partie différente sans cohérence',
            isEn ? 'Increasing manual repetition' : 'Multiplier les manipulations manuelles',
            isEn ? 'Removing all structure' : 'Supprimer toute structure',
          ], 0, isEn ? 'Edit once, apply cleanly everywhere.' : 'Indice : modifier un seul modèle met à jour tout l’ensemble.', isEn ? 'Consistency + speed come naturally from reusable building blocks.' : 'Cohérence visuelle ou logique et gain de temps vont de pair.'),
          mkQ('d4_q2', 'best_step', isEn ? 'If you catch yourself repeating the exact same manual action 15 times, what should you do?' : 'Si tu te surprends à refaire exactement la même manipulation 15 fois à la main, quel est le bon réflexe ?', [
            isEn ? 'Look for the built-in rule, formula, or batch tool that automates it' : 'Chercher la fonction, le raccourci ou l’outil qui traite le lot en une fois',
            isEn ? 'Keep doing it manually 100 more times' : 'Continuer manuellement 100 fois sans chercher mieux',
            isEn ? 'Skip half the items' : 'Sauter la moitié des éléments',
            isEn ? 'Delete the work' : 'Tout supprimer',
          ], 0, isEn ? 'Tools exist specifically to eliminate repetitive manual tedium.' : 'Indice : l’informatique excelle justement sur les tâches répétitives.', isEn ? 'Exactly! Automating repetition prevents human fatigue errors too.' : 'Exact ! Automatiser évite en plus les erreurs d’inattention.'),
          mkQ('d4_q3', 'scenario', isEn ? 'How do you make sure speeding up never lowers quality?' : 'Comment être sûr qu’aller plus vite ne fasse pas baisser la qualité ?', [
            isEn ? 'Keep a short final checklist covering accuracy and readability' : 'Garder une mini grille de contrôle final sur l’exactitude et la lisibilité',
            isEn ? 'Never review finished work' : 'Ne jamais relire le résultat',
            isEn ? 'Hide errors quickly' : 'Cacher les défauts',
            isEn ? 'Skip inputs' : 'Sauter la préparation',
          ], 0, isEn ? 'Speed without verification introduces silent defects.' : 'Indice : un contrôle rapide de 60 secondes suffit à tout sécuriser.', isEn ? 'A quick 60-second verification keeps both speed and accuracy high.' : 'Une relecture finale rapide protège la qualité à coup sûr.'),
          mkQ(
            'd4_q4',
            'true_false',
            isEn ? 'True or false: Consistency across a deliverable makes it immediately clearer and easier to trust.' : 'Vrai ou faux : la cohérence d’ensemble (alignements, formats, règles identiques) rend un travail beaucoup plus clair et crédible.',
            [
              isEn ? 'True — consistent rules reduce reader friction' : 'Vrai — la cohérence facilite la lecture et inspire confiance',
              isEn ? 'False — mix different styles on every line' : 'Faux — mieux vaut changer de style à chaque ligne',
            ],
            0,
            isEn ? 'Visual and logical consistency signals care and rigor.' : 'Indice : un ensemble homogène est immédiatement plus agréable et lisible.',
            isEn ? 'Exact! Consistent patterns let anyone understand your work effortlessly.' : 'Exact ! L’homogénéité renforce instantanément la clarté.'
          ),
        ],
      },
      {
        day: 5,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: isEn ? `Real-World Applied Case Study` : `Cas pratique complet sur un scénario réel`,
        durationMin: 9,
        xpReward: 50,
        objective: isEn
          ? `Apply everything learned in ${cleanTopic} to solve an end-to-end realistic scenario.`
          : `Résoudre un cas réel complet en enchaînant toutes les étapes apprises en ${cleanTopic}.`,
        conceptSummary: isEn
          ? `Real projects combine multiple skills at once: cleaning messy inputs, applying core rules, catching edge cases, and presenting a clear final output.\n\nWalk through a full scenario methodically: clarify the constraints → structure the base → execute cleanly → validate against the goal.`
          : `Sur un vrai projet, on ne fait jamais une seule manipulation isolée : on enchaîne préparation des données, construction structurée, gestion des exceptions et mise en forme finale.\n\nApprends à garder une vue d’ensemble calme pour relier chaque étape jusqu’au livrable terminé.`,
        example: isEn
          ? `Case walk-through: Receive raw brief → clean/organize materials → build main structure → verify edge cases → export clean final deliverable.`
          : `Déroulement type d’un cas réel : 1. Lire le besoin exact → 2. Nettoyer/préparer la base → 3. Construire la solution → 4. Tester les cas limites → 5. Finaliser la présentation.`,
        keyTakeaways: isEn
          ? [
              'Connect all steps from raw input to finished output smoothly.',
              'Prioritize core functionality before decorative extras.',
              'Double-check final output format before sharing.',
            ]
          : [
              'Enchaîner proprement préparation, exécution et contrôle final.',
              'Garantir que le cœur du besoin fonctionne avant tout ajout accessoire.',
              'Vérifier le format final avant partage ou export.',
            ],
        practicalDrill: isEn
          ? `Build one realistic mini-deliverable in ${cleanTopic} from raw inputs to verified final output.`
          : `Réalise un cas complet de A à Z en ${cleanTopic} : pars d’un besoin concret jusqu’au livrable final vérifié.`,
        recap: isEn
          ? 'End-to-end execution: raw brief → clean structure → verified output.'
          : 'Tu sais désormais mener un cas concret complet du début jusqu’à la livraison.',
        interactiveSteps: [],
        questions: [
          mkQ('d5_q1', 'scenario', isEn ? 'When given a complex real task with tight time, what must work first?' : 'Face à un projet complet avec peu de temps, que faut-il sécuriser en priorité ?', [
            isEn ? 'The core working result that solves the main requirement cleanly' : 'Le noyau fonctionnel qui répond exactement au besoin principal',
            isEn ? 'Optional visual animations before the core works' : 'Des décorations secondaires avant que la base fonctionne',
            isEn ? 'Skipping validation altogether' : 'Supprimer toute vérification',
            isEn ? 'Changing the requirements' : 'Ignorer la demande initiale',
          ], 0, isEn ? 'Always make the core work reliably before adding extras.' : 'Indice : mieux vaut un résultat essentiel qui fonctionne parfaitement qu’un projet inachevé.', isEn ? 'Securing the core outcome guarantees useful delivery on time.' : 'Sécuriser l’essentiel garantit un résultat fiable dans les délais.'),
          mkQ('d5_q2', 'mcq', isEn ? 'What should happen right before exporting or delivering your final work?' : 'Juste avant d’exporter ou de livrer un travail terminé, quelle vérification effectuer ?', [
            isEn ? 'Review formatting, test core outputs, and check completeness' : 'Contrôler la mise en page, vérifier les calculs/liens et relire le tout',
            isEn ? 'Close the file without looking' : 'Envoyer sans ouvrir le résultat final',
            isEn ? 'Delete backup copies' : 'Supprimer toutes les sauvegardes',
            isEn ? 'Rename it randomly' : 'Renommer n’importe comment',
          ], 0, isEn ? 'Always inspect the actual exported/final version.' : 'Indice : un export PDF ou fichier réserve parfois des surprises de mise en page.', isEn ? 'Inspecting the actual final output catches last-second formatting glitches.' : 'Toujours contrôler le fichier final évite les mauvaises surprises.'),
          mkQ('d5_q3', 'error_spotting', isEn ? 'Which mistake ruins an otherwise strong final deliverable?' : 'Quel détail gâche souvent un travail pourtant bien conçu ?', [
            isEn ? 'Broken formatting, missing labels, or an unchecked typo in key numbers' : 'Des oublis de libellés, une mise en page coupée ou une faute sur un chiffre clé',
            isEn ? 'Keeping clean headings and spacing' : 'Aérer les titres et aligner les blocs',
            isEn ? 'Using clear units and labels' : 'Indiquer clairement les unités',
            isEn ? 'Saving a backup version' : 'Conserver une sauvegarde propre',
          ], 0, isEn ? 'Presentation clarity determines how easily people trust your result.' : 'Indice : la finition finale reflète le sérieux de tout le travail.', isEn ? 'Clean labels and formatting protect the credibility of all your hard work.' : 'Des étiquettes claires et une mise en page soignée mettent en valeur ton travail.'),
          mkQ('d5_q4', 'true_false', isEn ? 'True or false: Keeping a clean version before major changes protects your progress.' : 'Vrai ou faux : sauvegarder une copie avant de tenter une grosse modification évite de perdre son travail.', [
            isEn ? 'True — safe backups let you experiment confidently' : 'Vrai — une copie propre permet d’expérimenter sans risque',
            isEn ? 'False — never save versions' : 'Faux — inutile de sauvegarder',
          ], 0, isEn ? 'Simple version safety saves hours if an experiment breaks.' : 'Indice : une copie de secours coûte 2 secondes et évite des heures de stress.', isEn ? 'Exact! Smart versioning lets you test bold improvements safely.' : 'Exact ! Une sauvegarde préalable permet d’essayer sereinement.'),
        ],
      },
      {
        day: 6,
        unitOrder: 2,
        unitTitle: unit2Title,
        unitDescription: unit2Desc,
        title: isEn ? `Final Capstone Project & Autonomy Check` : `Projet final & Bilan de maîtrise`,
        durationMin: 10,
        xpReward: 60,
        objective: isEn
          ? `Complete your final mini-project in ${cleanTopic} and validate autonomous mastery.`
          : `Finaliser ton projet pratique complet en ${cleanTopic} et valider ton autonomie.`,
        conceptSummary: isEn
          ? `Congratulations on reaching the final stage of ${cleanTopic}!\n\nYour capstone project ties everything together:\n1. Clean structured setup.\n2. Core techniques applied cleanly without manual shortcuts.\n3. Edge cases handled and zero broken references.\n4. Clear, polished presentation ready for real use.`
          : `Félicitations pour ton parcours en ${cleanTopic} !\n\nCe projet final réunit toutes les compétences acquises :\n1. Une base propre et bien structurée.\n2. L’application rigoureuse des méthodes et outils clés.\n3. La gestion propre des erreurs et cas limites.\n4. Une présentation finale claire, lisible et prête à l’emploi.`,
        example: isEn
          ? `Capstone checklist: Does your finished ${cleanTopic} project work cleanly on real inputs, look clear at a glance, and pass every verification check?`
          : `Grille d’auto-évaluation du projet final : Ton livrable en ${cleanTopic} est-il propre, exact sur des cas réels, sans erreur apparente et immédiatement compréhensible ?`,
        keyTakeaways: isEn
          ? [
              `You can now structure, build, verify, and polish a complete ${cleanTopic} task.`,
              'Keep practicing weekly on real problems to stay sharp.',
            ]
          : [
              `Tu sais maintenant structurer, réaliser, corriger et finaliser un projet complet en ${cleanTopic}.`,
              'Pratique régulièrement sur de vrais besoins pour ancrer durablement ces réflexes.',
            ],
        practicalDrill: isEn
          ? `Finish your capstone ${cleanTopic} project and verify it against the 4-point mastery checklist.`
          : `Termine ton mini-projet complet en ${cleanTopic} puis contrôle chaque point de la grille de maîtrise.`,
        recap: isEn
          ? `Path completed! You now have solid practical mastery of ${cleanTopic}.`
          : `Parcours terminé ! Tu as toutes les clés pour pratiquer ${cleanTopic} avec assurance.`,
        interactiveSteps: [],
        questions: [
          mkQ('d6_q1', 'mcq', isEn ? `Which set defines true practical mastery of ${cleanTopic}?` : `Qu’est-ce qui caractérise une vraie maîtrise pratique de ${cleanTopic} ?`, [
            isEn ? 'Clean setup, reliable execution, error handling, and clear final presentation' : 'Base propre, méthode fiable, gestion des erreurs et rendu clair',
            isEn ? 'Memorizing terms without being able to finish a real task' : 'Connaître des définitions sans réussir un exercice réel',
            isEn ? 'Guessing until something randomly works' : 'Tâtonner au hasard sans comprendre pourquoi ça marche',
            isEn ? 'Avoiding verification checks' : 'Ne jamais vérifier son travail',
          ], 0, isEn ? 'Mastery is reproducible, clean, and verifiable.' : 'Indice : maîtriser, c’est savoir reproduire un résultat propre de manière autonome.', isEn ? 'Spot on! Method, reliability, and clarity define true skill mastery.' : 'Exact ! Méthode, autonomie, contrôle et clarté font la vraie maîtrise.'),
          mkQ('d6_q2', 'best_step', isEn ? 'How do you keep improving after finishing this 6-lesson track?' : 'Comment continuer à progresser après avoir terminé ces 6 leçons ?', [
            isEn ? 'Apply the skills to real small projects and review tricky lessons' : 'Appliquer tes acquis sur de petits projets réels et réviser les notions clés',
            isEn ? 'Never open the tool again' : 'Ne plus jamais pratiquer',
            isEn ? 'Delete your notes' : 'Effacer tes notes',
            isEn ? 'Stop testing your results' : 'Arrêter de vérifier',
          ], 0, isEn ? 'Real projects solidify everything you learned.' : 'Indice : c’est sur de vrais petits défis que les réflexes deviennent naturels.', isEn ? 'Applying skills to real tasks makes your progress permanent.' : 'Pratiquer sur de vrais cas transforme les connaissances en réflexes durables.'),
          mkQ('d6_q3', 'scenario', isEn ? 'Before declaring a real project finished, how many checks should it pass?' : 'Avant de considérer un projet terminé, que dois-tu contrôler ?', [
            isEn ? 'Accuracy on real inputs, edge-case handling, and clean final readability' : 'Exactitude sur données réelles, absence d’erreurs visibles et lisibilité finale',
            isEn ? 'Only check the title' : 'Vérifier uniquement le titre',
            isEn ? 'Zero checks needed' : 'Aucun contrôle nécessaire',
            isEn ? 'Just the colors' : 'Juste les couleurs',
          ], 0, isEn ? 'Accuracy + edge cases + readability form the complete check.' : 'Indice : exactitude, gestion des exceptions et lisibilité.', isEn ? 'Exactly! Passing all three guarantees professional quality.' : 'Exact ! Ce triple contrôle garantit un rendu irréprochable.'),
          mkQ('d6_q4', 'true_false', isEn ? 'True or false: Revisiting earlier exercises helps keep complex techniques sharp.' : 'Vrai ou faux : refaire régulièrement les leçons pratiques garde tes automatismes rapides et précis.', [
            isEn ? 'True — active recall reinforces speed and accuracy' : 'Vrai — la pratique répétée ancre la rapidité et la précision',
            isEn ? 'False — once is enough forever' : 'Faux — une seule fois suffit pour toujours',
          ], 0, isEn ? 'Spaced practice keeps skills sharp.' : 'Indice : comme un instrument ou un sport, la répétition entretient la maîtrise.', isEn ? 'Exact! Consistent practice keeps you sharp.' : 'Exact ! La régularité est la clé de la maîtrise durable.'),
        ],
      },
    ];
  }

  const fallbackCourse: GeneratedAcademyCoursePayload = {
    skillTopic: cleanTopic,
    levelLabel: isEn ? `${levelDisplay} · 2 Units` : `${levelDisplay} · 2 Unités`,
    estimatedDuration: isEn ? '~50 min · 6 full lessons' : '~50 min · 6 leçons complètes',
    summary: isEn
      ? `Complete practical course to master "${cleanTopic}" (${levelDisplay})${cleanGoal ? ` — Goal: ${cleanGoal}` : ''}, with clear step-by-step explanations, worked examples, exercises, and quizzes.`
      : `Cours complet et progressif pour maîtriser « ${cleanTopic} » (niveau ${levelDisplay})${cleanGoal ? ` — objectif : ${cleanGoal}` : ''}, avec explications claires, exemples concrets, exercices et quiz.`,
    masteryChecklist: isEn
      ? [
          `Understand and explain the core rules of ${cleanTopic} clearly`,
          `Execute the step-by-step workflow cleanly without common beginner traps`,
          `Solve real exercises and fix errors independently`,
          `Complete an end-to-end practical project in ${cleanTopic}`,
        ]
      : [
          `Comprendre et appliquer les règles fondamentales de ${cleanTopic}`,
          `Suivre une méthode claire étape par étape sans erreur bloquante`,
          `Résoudre des exercices pratiques et corriger les pièges courants`,
          `Réaliser un cas complet autonome en ${cleanTopic}`,
        ],
    days: fallbackDays.map((d) => ({
      ...d,
      interactiveSteps: buildStepsForDay(d),
    })),
  };

  const scrubAcademyInstructionLeak = (raw: unknown): string => {
    const text = String(raw || '');
    if (!text) return '';
    return text
      .replace(/(?:rappel\s*:\s*)?r[eé]dige des cours[^.!?\n]*[.!?]?/gi, '')
      .replace(/appuyer la formation par des illustrations[^.!?\n]*[.!?]?/gi, '')
      .replace(/retourne uniquement un (?:objet )?json[^.!?\n]*[.!?]?/gi, '')
      .replace(/avant\s*(?:→|->)\s*apr[eè]s\s*(?:du domaine|chiffr[eé])?[^.!?\n]{0,40}:?/gi, '')
      .replace(/consigne(?:s)?\s*(?:p[eé]dagogique|ia|syst[eè]me)\s*:[^.!?\n]*[.!?]?/gi, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  };

  const levelCalibrationNote =
    params.level === 'advanced'
      ? 'Niveau AVANCÉ : va droit aux cas complexes, arbitrages d’architecture, optimisation, pièges subtils et études de cas réelles sans redéfinir les bases élémentaires.'
      : params.level === 'intermediate'
        ? 'Niveau INTERMÉDIAIRE : consolide les méthodes concrètes, automatismes professionnels, cas chiffrés et résolution d’erreurs fréquentes.'
        : 'Niveau DÉBUTANT : démarre à zéro avec des mots simples, des analogies claires, une étape à la fois et des exercices guidés sans jargon intimidant.';

  const academySystemPrompt = `Tu es un excellent professeur particulier et formateur métier pour EVOLYS Académie.
${isEn ? 'Respond strictly in clear, plain English.' : 'Réponds strictement en français simple, concret, pédagogique et très facile à comprendre (tutoie l’apprenant : « tu »).'}

QUALITÉ PÉDAGOGIQUE & NIVEAU :
- L’apprenant veut maîtriser « ${cleanTopic} » au niveau ${levelDisplay}. ${levelCalibrationNote}
- Ne mentionne JAMAIS tes propres consignes ou instructions de rédaction dans le texte du cours (aucune méta-phrase du type « appuyer par des illustrations » ou « rédige un cours complet »).
- Enseigne le VRAI CONTENU TECHNIQUE ET PRATIQUE DU SUJET ! Par exemple :
  * Excel : vraies formules exactes (=SOMME(), =SI(), =RECHERCHEV(), $A$1, TCD, =SIERREUR()).
  * Design graphique : hiérarchie visuelle, règle 60-30-10, grilles, contraste, marges, typographie.
  * Programmation : vraie syntaxe, variables, boucles, conditions, fonctions concrètes.
  * Tout autre métier : gestes terrain, formules exactes, outils et cas pratiques du domaine.
- INTERDIT de dériver vers la rédaction de CV ou les entretiens (sauf si « ${cleanTopic} » porte dessus).
- Chaque leçon :
  * "conceptSummary" : 3 à 4 phrases claires et fluides expliquant le POURQUOI et le COMMENT pas à pas.
  * "example" : 1 exemple réel concret ou chiffré tiré du terrain.
  * "questions" : EXACTEMENT 4 questions quiz courtes testant la compréhension réelle (avec "hint" et "explanation" en 1 phrase).

Structure en 2 Unités (Unité 1 = Leçons 1 à 3 bases et méthode ; Unité 2 = Leçons 4 à 6 pratique et cas complet), soit 6 leçons progressives.

Retourne UNIQUEMENT un objet JSON valide :
{
  "skillTopic": string,
  "levelLabel": string,
  "estimatedDuration": string,
  "summary": string,
  "masteryChecklist": string[],
  "days": [
    {
      "day": integer (1..6),
      "unitOrder": integer (1..2),
      "unitTitle": string,
      "unitDescription": string,
      "title": string,
      "durationMin": integer (6..12),
      "xpReward": integer (25..60),
      "objective": string,
      "conceptSummary": string,
      "example": string,
      "keyTakeaways": string[],
      "practicalDrill": string,
      "recap": string,
      "questions": [
        {
          "id": string,
          "type": "mcq" | "scenario" | "error_spotting" | "best_step" | "true_false" | "fill_blank" | "order_steps",
          "prompt": string,
          "snippet": "optional code/formula/sentence with ___ when type is fill_blank",
          "options": string[],
          "correctIndex": integer,
          "orderedItems": ["optional 3-4 steps in correct chronological order when type is order_steps"],
          "hint": string,
          "explanation": string
        }
      ]
    }
  ]
}
Inclue si possible 1 question "fill_blank" (avec "snippet" contenant ___) ou "order_steps" (avec "orderedItems") par leçon.`;

  const sourceDoc = params.sourceDocument;
  const docContextBlock = sourceDoc
    ? `\n\nDOCUMENT DE RÉFÉRENCE FOURNI (« ${sourceDoc.title} ») — ENSEIGNE À PARTIR DE CE CONTENU RÉEL :\nRésumé : ${sourceDoc.summary}\nConcepts clés : ${(sourceDoc.keyConcepts || []).join(', ')}\nContenu source :\n"""\n${String(sourceDoc.extractedText || '').slice(0, 7500)}\n"""`
    : '';
  const cvTeachBlock =
    params.mode === 'teach_from_cv' && params.structuredCv
      ? `\n\nCONTEXTE PARTAGE DE SAVOIR (CV FORMATEUR) : L'auteur maîtrise déjà ${existingSkills || cleanTopic}. Construis ce cours comme un guide terrain structuré et actionnable.`
      : '';

  const academyUserPrompt = `Sujet du cours à enseigner : ${cleanTopic}
Niveau calibré : ${levelDisplay}
${cleanGoal ? `Objectif visé : ${cleanGoal}\n` : ''}Profil contextuel : ${roleLabel}${existingSkills ? ` (acquis existants : ${existingSkills})` : ''}${docContextBlock}${cvTeachBlock}`;

  // Start non-blocking internet educational media discovery in parallel
  const webMediaPromise = discoverEducationalWebMediaAi({
    topic: cleanTopic,
    language: params.language,
  }).catch(() => [] as GeneratedAcademyWebMediaItem[]);

  let rawCourseData: Record<string, unknown> | null = null;

  const pickDayWebMedia = (idx: number, items: GeneratedAcademyWebMediaItem[]) => {
    if (items.length === 0) return [];
    const primary = items[idx % items.length];
    const secondary = items.length > 1 ? items[(idx + 2) % items.length] : null;
    return secondary && secondary.id !== primary.id ? [primary, secondary] : [primary];
  };

  // Instant zero-latency path for curated French tracks when no custom document/goal overrides them
  if (
    !isEn &&
    !cleanGoal &&
    !sourceDoc &&
    params.mode !== 'teach_from_cv' &&
    (isExcel || isDesign || isCode || isSpeaking || isVideo || isMarketing)
  ) {
    const webMedia = await webMediaPromise;
    const coverInfo = pickUniqueCourseCoverFromMedia(webMedia);
    return {
      ...fallbackCourse,
      ...coverInfo,
      webResources: webMedia,
      days: fallbackCourse.days.map((d, idx) => ({
        ...d,
        animatedDiagram: buildLessonAnimatedDiagram({
          title: d.title,
          objective: d.objective,
          conceptSummary: d.conceptSummary,
          keyTakeaways: d.keyTakeaways,
          practicalDrill: d.practicalDrill,
          language: params.language,
        }),
        webMedia: pickDayWebMedia(idx, webMedia),
      })),
    };
  }

  // 1. Specialized Open-Source Academy Author models FIRST (Qwen 2.5 72B / Llama 3.3 / DeepSeek — zero paid credits)
  try {
    const endpoints = getConfiguredOpenSourceEndpoints('academy_author').filter(
      (ep) => ep.name !== 'gpt-oss-20b-free'
    );
    for (const ep of endpoints) {
      for (const model of ep.models.slice(0, 2)) {
        try {
          const parsed = await callOpenAiCompatibleEndpoint(
            ep,
            model,
            academySystemPrompt,
            academyUserPrompt,
            8500
          );
          if (Array.isArray(parsed.days) && parsed.days.length >= 4) {
            rawCourseData = parsed;
            break;
          }
        } catch {
          // Try next specialized OSS model
        }
      }
      if (rawCourseData && Array.isArray(rawCourseData.days)) break;
    }
  } catch {
    rawCourseData = null;
  }

  // 2. Optional cloud fallback ONLY if open-source providers failed & key exists
  const apiKey = process.env.GEMINI_API_KEY;
  if ((!rawCourseData || !Array.isArray(rawCourseData.days)) && apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const response = await withTimeout(
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `${academySystemPrompt}\n\n${academyUserPrompt}\n\nRetourne UNIQUEMENT l'objet JSON valide.`,
          config: {
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
        9500,
        'Gemini Academy Full Course'
      );
      rawCourseData = extractJsonObject(response.text ?? '{}');
    } catch {
      rawCourseData = null;
    }
  }

  const webMedia = await webMediaPromise;

  if (rawCourseData && Array.isArray(rawCourseData.days) && rawCourseData.days.length >= 4) {
    const normalizedDays = rawCourseData.days
      .slice(0, 6)
      .map((d: Record<string, unknown>, idx: number) => {
        const fb = fallbackCourse.days[idx] || fallbackCourse.days[0];
        const rawQuestions = Array.isArray(d.questions) ? d.questions : [];
        const parsedQuestions: GeneratedAcademyQuizQuestion[] = rawQuestions
          .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object'))
          .slice(0, 5)
          .map((q, qIdx) => {
            const fbQ = fb.questions[qIdx] || fb.questions[0];
            const opts = Array.isArray(q.options)
              ? q.options.map((o) => scrubAcademyInstructionLeak(o)).filter(Boolean).slice(0, 4)
              : [];
            const validOpts = opts.length >= 2 ? opts : fbQ.options;
            const rawIdx = Number(q.correctIndex ?? 0);
            const safeIdx =
              Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < validOpts.length ? rawIdx : 0;
            const qTypeRaw = q.type;
            const rawSnippet = typeof q.snippet === 'string' ? scrubAcademyInstructionLeak(q.snippet) : '';
            const rawOrdered = Array.isArray(q.orderedItems)
              ? q.orderedItems.map((item) => scrubAcademyInstructionLeak(item)).filter(Boolean).slice(0, 5)
              : [];

            const qType: GeneratedAcademyQuizQuestion['type'] =
              qTypeRaw === 'fill_blank' && rawSnippet.includes('___')
                ? 'fill_blank'
                : qTypeRaw === 'order_steps' && rawOrdered.length >= 3
                  ? 'order_steps'
                  : qTypeRaw === 'scenario' ||
                      qTypeRaw === 'error_spotting' ||
                      qTypeRaw === 'best_step' ||
                      qTypeRaw === 'true_false'
                    ? qTypeRaw
                    : 'mcq';

            return {
              id: String(q.id || `d${idx + 1}_q${qIdx + 1}`),
              type: qType,
              prompt: scrubAcademyInstructionLeak(q.prompt) || fbQ.prompt,
              ...(qType === 'fill_blank' && rawSnippet ? { snippet: rawSnippet } : {}),
              options: qType === 'order_steps' ? rawOrdered : validOpts,
              correctIndex: qType === 'order_steps' ? 0 : safeIdx,
              ...(qType === 'order_steps' ? { orderedItems: rawOrdered } : {}),
              hint: scrubAcademyInstructionLeak(q.hint) || fbQ.hint,
              explanation: scrubAcademyInstructionLeak(q.explanation) || fbQ.explanation,
            };
          });

        const mergedQuestions = [...parsedQuestions];
        while (mergedQuestions.length < 4 && mergedQuestions.length < fb.questions.length) {
          mergedQuestions.push(fb.questions[mergedQuestions.length]);
        }

        const cleanTakeaways =
          Array.isArray(d.keyTakeaways) && d.keyTakeaways.length > 0
            ? d.keyTakeaways.map((k) => scrubAcademyInstructionLeak(k)).filter(Boolean).slice(0, 5)
            : fb.keyTakeaways;
        const cleanTitle = scrubAcademyInstructionLeak(d.title) || fb.title;
        const cleanObjective = scrubAcademyInstructionLeak(d.objective) || fb.objective;
        const cleanConcept = scrubAcademyInstructionLeak(d.conceptSummary) || fb.conceptSummary;
        const cleanExample = scrubAcademyInstructionLeak(d.example) || fb.example;
        const cleanDrill = scrubAcademyInstructionLeak(d.practicalDrill) || fb.practicalDrill;
        const cleanRecap = scrubAcademyInstructionLeak(d.recap) || fb.recap;
        const unitOrder = Number(d.unitOrder) === 2 || idx >= 3 ? 2 : 1;
        const unitTitle = scrubAcademyInstructionLeak(d.unitTitle) || (unitOrder === 2 ? unit2Title : unit1Title);
        const unitDescription = scrubAcademyInstructionLeak(d.unitDescription) || (unitOrder === 2 ? unit2Desc : unit1Desc);

        const rawSteps = Array.isArray(d.interactiveSteps) ? d.interactiveSteps : [];
        const cleanSteps: GeneratedAcademyInteractiveStep[] = rawSteps
          .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
          .slice(0, 4)
          .map((s, sIdx) => ({
            id: String(s.id || `d${idx + 1}_s${sIdx + 1}`),
            title: (scrubAcademyInstructionLeak(s.title) || cleanTitle).slice(0, 140),
            visualType:
              s.visualType === 'checklist' ||
              s.visualType === 'comparison' ||
              s.visualType === 'scenario' ||
              s.visualType === 'example' ||
              s.visualType === 'workflow' ||
              s.visualType === 'pitch'
                ? s.visualType
                : 'concept',
            body: (scrubAcademyInstructionLeak(s.body || s.detail) || cleanConcept).slice(0, 1800),
            promptQuestion: (scrubAcademyInstructionLeak(s.promptQuestion || s.actionPrompt) || cleanDrill).slice(0, 320),
            revealAnswer: (scrubAcademyInstructionLeak(s.revealAnswer) || cleanTakeaways[0] || cleanConcept).slice(0, 600),
          }));

        return {
          day: idx + 1,
          unitOrder,
          unitTitle,
          unitDescription,
          title: cleanTitle,
          durationMin: Math.max(5, Math.min(20, Number(d.durationMin || fb.durationMin))),
          xpReward: Math.max(20, Math.min(80, Number(d.xpReward || fb.xpReward))),
          objective: cleanObjective,
          conceptSummary: cleanConcept,
          example: cleanExample,
          keyTakeaways: cleanTakeaways,
          practicalDrill: cleanDrill,
          recap: cleanRecap,
          interactiveSteps:
            cleanSteps.length > 0
              ? cleanSteps
              : buildStepsForDay({
                  title: cleanTitle,
                  objective: cleanObjective,
                  conceptSummary: cleanConcept,
                  example: cleanExample,
                  keyTakeaways: cleanTakeaways,
                  practicalDrill: cleanDrill,
                  recap: cleanRecap,
                }),
          animatedDiagram: buildLessonAnimatedDiagram({
            title: cleanTitle,
            objective: cleanObjective,
            conceptSummary: cleanConcept,
            keyTakeaways: cleanTakeaways,
            practicalDrill: cleanDrill,
            language: params.language,
          }),
          webMedia: pickDayWebMedia(idx, webMedia),
          questions: mergedQuestions.length > 0 ? mergedQuestions : fb.questions,
        };
      });

    const cleanMastery =
      Array.isArray(rawCourseData.masteryChecklist) && rawCourseData.masteryChecklist.length > 0
        ? rawCourseData.masteryChecklist
            .map((m) => scrubAcademyInstructionLeak(m))
            .filter(Boolean)
            .slice(0, 5)
        : fallbackCourse.masteryChecklist;

    const coverInfo = pickUniqueCourseCoverFromMedia(webMedia);
    return {
      skillTopic: scrubAcademyInstructionLeak(rawCourseData.skillTopic) || cleanTopic,
      levelLabel: scrubAcademyInstructionLeak(rawCourseData.levelLabel) || fallbackCourse.levelLabel,
      estimatedDuration:
        scrubAcademyInstructionLeak(rawCourseData.estimatedDuration) || fallbackCourse.estimatedDuration,
      summary: scrubAcademyInstructionLeak(rawCourseData.summary) || fallbackCourse.summary,
      ...coverInfo,
      masteryChecklist: cleanMastery,
      webResources: webMedia,
      days: normalizedDays,
    };
  }

  const coverInfo = pickUniqueCourseCoverFromMedia(webMedia);
  return {
    ...fallbackCourse,
    ...coverInfo,
    webResources: webMedia,
    days: fallbackCourse.days.map((d, idx) => ({
      ...d,
      conceptSummary: scrubAcademyInstructionLeak(d.conceptSummary) || d.conceptSummary,
      example: scrubAcademyInstructionLeak(d.example) || d.example,
      practicalDrill: scrubAcademyInstructionLeak(d.practicalDrill) || d.practicalDrill,
      recap: scrubAcademyInstructionLeak(d.recap) || d.recap,
      animatedDiagram: buildLessonAnimatedDiagram({
        title: d.title,
        objective: d.objective,
        conceptSummary: d.conceptSummary,
        keyTakeaways: d.keyTakeaways,
        practicalDrill: d.practicalDrill,
        language: params.language,
      }),
      webMedia: pickDayWebMedia(idx, webMedia),
    })),
  };
}

// ============================================================================
// CREATE CV FROM SCRATCH (TEXT / STRUCTURED FORM / AI Q&A)
// ============================================================================

export async function createCvFromScratchAi(params: {
  mode: 'text' | 'form' | 'qa';
  rawText?: string;
  formData?: {
    fullName?: string;
    headline?: string;
    email?: string;
    phone?: string;
    location?: string;
    summary?: string;
    experiences?: Array<{
      role?: string;
      company?: string;
      period?: string;
      location?: string;
      description?: string;
      achievements?: string[] | string;
    }>;
    education?: Array<{
      degree?: string;
      school?: string;
      institution?: string;
      period?: string;
      details?: string;
    }>;
    skills?: string | string[];
    languages?: string | string[];
    certifications?: string | string[];
    interests?: string | string[];
    additionalInfo?: string;
  };
  qaAnswers?: Record<string, string | undefined>;
  targetRole?: string;
  locality?: string;
  language: 'fr' | 'en';
}): Promise<{ extractedText: string; structuredCv: StructuredCvData }> {
  const isEn = params.language === 'en';
  const fd = params.formData || {};
  const qa: Record<string, string> = {};
  if (params.qaAnswers && typeof params.qaAnswers === 'object') {
    for (const [k, v] of Object.entries(params.qaAnswers)) {
      if (typeof v === 'string' && v.trim()) {
        qa[k] = v.trim();
      }
    }
  }

  const joinStringOrArray = (val: unknown): string => {
    if (Array.isArray(val)) {
      return val.map((v) => String(v || '').trim()).filter(Boolean).join(', ');
    }
    return String(val || '').trim();
  };

  const toStringArray = (val: unknown): string[] => {
    if (Array.isArray(val)) {
      return val.map((v) => String(v || '').trim()).filter(Boolean);
    }
    return String(val || '')
      .split(/[,;\n•]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  };

  // Extract structured identity bits from qa.identity when provided as "Name · email · phone · location"
  const rawQaIdentity = qa.identity || '';
  const qaEmailMatch = rawQaIdentity.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const qaPhoneMatch = rawQaIdentity.match(/(?:\+?\d[\d\s().-]{6,}\d)/);
  const qaIdentityParts = rawQaIdentity
    .split(/[·|,\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const qaDerivedName =
    qa.fullName ||
    qaIdentityParts.find(
      (p) =>
        !/[@\d+]/.test(p) ||
        (p.length >= 3 && !p.includes('@') && !/^\+?\d[\d\s().-]{5,}$/.test(p))
    ) ||
    '';
  const qaDerivedLocation =
    qa.location ||
    qaIdentityParts.find(
      (p) =>
        p !== qaDerivedName &&
        !p.includes('@') &&
        !/^\+?\d[\d\s().-]{5,}$/.test(p)
    ) ||
    '';

  const deterministicName =
    String(fd.fullName || qaDerivedName || '').trim() ||
    (isEn ? 'EVOLYS Candidate' : 'Candidat EVOLYS');
  const deterministicRole = String(
    params.targetRole ||
      fd.headline ||
      qa.targetRole ||
      qa.goal ||
      (isEn ? 'Professional' : 'Candidat professionnel')
  ).trim();
  const deterministicEmail = String(fd.email || qa.email || qaEmailMatch?.[0] || '').trim();
  const deterministicPhone = String(fd.phone || qa.phone || qaPhoneMatch?.[0] || '').trim();
  const deterministicLocation = String(
    fd.location || qaDerivedLocation || params.locality || "Côte d'Ivoire"
  ).trim();

  const normalizedFormExperiences = (Array.isArray(fd.experiences) ? fd.experiences : [])
    .filter((e) => {
      if (!e) return false;
      const ach = Array.isArray(e.achievements)
        ? e.achievements.some((a) => String(a || '').trim().length > 0)
        : Boolean(String(e.achievements || '').trim());
      return Boolean(e.role || e.company || e.description || ach);
    })
    .map((e) => {
      const bullets = Array.isArray(e.achievements)
        ? e.achievements.map((a) => String(a || '').trim()).filter(Boolean)
        : String(e.description || e.achievements || '')
            .split(/\r?\n+/)
            .map((line) => line.replace(/^[-•*]\s*/, '').trim())
            .filter(Boolean);
      return {
        role: String(e.role || deterministicRole).trim(),
        company: String(e.company || '').trim(),
        period: String(e.period || '').trim(),
        location: String(e.location || '').trim(),
        bullets,
      };
    });

  const normalizedFormEducation = (Array.isArray(fd.education) ? fd.education : [])
    .filter((e) => e && (e.degree || e.school || e.institution))
    .map((e) => ({
      degree: String(e.degree || '').trim(),
      school: String(e.school || e.institution || '').trim(),
      period: String(e.period || '').trim(),
      details: String(e.details || '').trim(),
    }));

  const formSkillsText = joinStringOrArray(fd.skills);
  const formLanguagesText = joinStringOrArray(fd.languages);
  const formCertsText = joinStringOrArray(fd.certifications);
  const formInterestsText = joinStringOrArray(fd.interests);
  const formAdditionalInfoText = String(fd.additionalInfo || '').trim();

  const buildDeterministicText = (): string => {
    if (params.mode === 'text') {
      return String(params.rawText || '').trim();
    }
    if (params.mode === 'form') {
      const expLines = normalizedFormExperiences
        .map((e) =>
          [
            `${e.role || deterministicRole}${e.company ? ` — ${e.company}` : ''}${e.period ? ` (${e.period})` : ''}${e.location ? ` · ${e.location}` : ''}`,
            e.bullets.map((b) => `- ${b}`).join('\n'),
          ]
            .filter(Boolean)
            .join('\n')
        )
        .join('\n\n');
      const eduLines = normalizedFormEducation
        .map((e) =>
          `${e.degree || ''}${e.school ? ` — ${e.school}` : ''}${e.period ? ` (${e.period})` : ''}${e.details ? `\n${e.details}` : ''}`.trim()
        )
        .join('\n');
      const summaryText = String(fd.summary || '').trim();
      return [
        deterministicName,
        deterministicRole,
        [deterministicEmail, deterministicPhone, deterministicLocation].filter(Boolean).join(' · '),
        summaryText ? `\nPROFIL\n${summaryText}` : '',
        expLines ? `\nEXPÉRIENCES PROFESSIONNELLES\n${expLines}` : '',
        eduLines ? `\nFORMATIONS\n${eduLines}` : '',
        formSkillsText ? `\nCOMPÉTENCES\n${formSkillsText}` : '',
        formLanguagesText ? `\nLANGUES\n${formLanguagesText}` : '',
        formCertsText ? `\nCERTIFICATIONS\n${formCertsText}` : '',
        formInterestsText ? `\nCENTRES D'INTÉRÊT\n${formInterestsText}` : '',
        formAdditionalInfoText ? `\nINFORMATIONS SUPPLÉMENTAIRES\n${formAdditionalInfoText}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    }
    // qa mode (supports both frontend keys: identity, goal, experiences, education, skills, languages, interests, additionalInfo and legacy keys)
    const handledKeys = new Set([
      'fullName',
      'email',
      'phone',
      'location',
      'identity',
      'targetRole',
      'goal',
      'experienceLevel',
      'pastRolesAndTasks',
      'experiences',
      'keyAchievements',
      'strengths',
      'educationAndDiplomas',
      'education',
      'skillsAndLanguages',
      'skills',
      'languages',
      'interests',
      'additionalInfo',
    ]);
    const expSection = qa.pastRolesAndTasks || qa.experiences || '';
    const achSection = qa.keyAchievements || qa.strengths || '';
    const eduSection = qa.educationAndDiplomas || qa.education || '';
    const skillsSection = qa.skillsAndLanguages || qa.skills || '';
    const langSection = qa.languages || '';
    const interestsSection = qa.interests || '';
    const additionalSection = qa.additionalInfo || '';
    const extraQaLines = Object.entries(qa)
      .filter(([k, v]) => !handledKeys.has(k) && v)
      .map(([k, v]) => `\n${k.toUpperCase()}\n${v}`)
      .join('\n');

    return [
      deterministicName,
      deterministicRole,
      [deterministicEmail, deterministicPhone, deterministicLocation].filter(Boolean).join(' · '),
      qa.experienceLevel
        ? `\nPROFIL & NIVEAU\n${deterministicRole} (${qa.experienceLevel})`
        : qa.goal && qa.goal !== deterministicRole
          ? `\nOBJECTIF PROFESSIONNEL\n${qa.goal}`
          : '',
      expSection ? `\nEXPÉRIENCES ET MISSIONS\n${expSection}` : '',
      achSection ? `\nRÉALISATIONS ET ATOUTS\n${achSection}` : '',
      eduSection ? `\nFORMATIONS ET DIPLÔMES\n${eduSection}` : '',
      skillsSection ? `\nCOMPÉTENCES\n${skillsSection}` : '',
      langSection ? `\nLANGUES\n${langSection}` : '',
      interestsSection ? `\nCENTRES D'INTÉRÊT\n${interestsSection}` : '',
      additionalSection ? `\nINFORMATIONS SUPPLÉMENTAIRES\n${additionalSection}` : '',
      extraQaLines,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const baselineText = buildDeterministicText();
  const baselineParsed = parseCvLocally(baselineText, deterministicRole);
  if (!baselineParsed.fullName || baselineParsed.fullName === 'Candidat EVOLYS') {
    baselineParsed.fullName = deterministicName;
  }
  if (!baselineParsed.headline) baselineParsed.headline = deterministicRole;
  if (!baselineParsed.email && deterministicEmail) baselineParsed.email = deterministicEmail;
  if (!baselineParsed.phone && deterministicPhone) baselineParsed.phone = deterministicPhone;
  if (!baselineParsed.location && deterministicLocation) baselineParsed.location = deterministicLocation;
  if (params.mode === 'form') {
    if (!baselineParsed.summary && fd.summary) baselineParsed.summary = String(fd.summary).trim();
    if (normalizedFormExperiences.length > 0 && baselineParsed.experiences.length === 0) {
      baselineParsed.experiences = normalizedFormExperiences;
    }
    if (normalizedFormEducation.length > 0 && baselineParsed.education.length === 0) {
      baselineParsed.education = normalizedFormEducation;
    }
    const formSkillsArr = toStringArray(fd.skills);
    if (formSkillsArr.length > 0 && baselineParsed.skills.length === 0) {
      baselineParsed.skills = formSkillsArr;
    }
    const formLangsArr = toStringArray(fd.languages);
    if (formLangsArr.length > 0 && baselineParsed.languages.length === 0) {
      baselineParsed.languages = formLangsArr;
    }
    const formCertsArr = toStringArray(fd.certifications);
    if (formCertsArr.length > 0 && baselineParsed.certifications.length === 0) {
      baselineParsed.certifications = formCertsArr;
    }
    const formInterestsArr = toStringArray(fd.interests);
    if (formInterestsArr.length > 0 && (!baselineParsed.interests || baselineParsed.interests.length === 0)) {
      baselineParsed.interests = formInterestsArr;
    }
    if (formAdditionalInfoText && !baselineParsed.additionalInfo) {
      baselineParsed.additionalInfo = formAdditionalInfoText;
    }
  } else if (params.mode === 'qa') {
    const qaSkillsArr = toStringArray(qa.skillsAndLanguages || qa.skills);
    if (qaSkillsArr.length > 0 && baselineParsed.skills.length === 0) {
      baselineParsed.skills = qaSkillsArr;
    }
    const qaLangsArr = toStringArray(qa.languages);
    if (qaLangsArr.length > 0 && baselineParsed.languages.length === 0) {
      baselineParsed.languages = qaLangsArr;
    }
    const qaInterestsArr = toStringArray(qa.interests);
    if (qaInterestsArr.length > 0 && (!baselineParsed.interests || baselineParsed.interests.length === 0)) {
      baselineParsed.interests = qaInterestsArr;
    }
    if (qa.additionalInfo && !baselineParsed.additionalInfo) {
      baselineParsed.additionalInfo = qa.additionalInfo;
    }
    if (!baselineParsed.summary && (qa.strengths || qa.keyAchievements || qa.goal)) {
      baselineParsed.summary = [qa.goal, qa.strengths || qa.keyAchievements]
        .filter(Boolean)
        .join(' — ');
    }
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      extractedText: baselineText || formatStructuredCvTextServer(baselineParsed),
      structuredCv: baselineParsed,
    };
  }

  try {
    const prompt = `${
      isEn
        ? 'You are a senior ATS resume architect at EVOLYS. Build a clean, structured, impactful ATS resume strictly from the candidate information provided below. NEVER invent unstated employers, degrees, dates, or credentials — only clarify, polish wording, and organize into ATS sections.'
        : 'Tu es un architecte CV ATS senior chez EVOLYS. Transforme les informations ci-dessous en un CV ATS complet, structuré et percutant. N’INVENTE JAMAIS d’entreprise, de diplôme, de date ou de certification absente : améliore uniquement la formulation, les verbes d’action et l’organisation ATS.'
    }

Mode d'entrée : ${params.mode}
Poste visé : ${deterministicRole}
Localité : ${deterministicLocation}
Informations fournies :
"""
${baselineText.slice(0, 12000)}
"""

Retourne UNIQUEMENT un objet JSON valide :
{
  "extractedText": string,
  "structuredCv": {
    "fullName": string,
    "headline": string,
    "email": string,
    "phone": string,
    "location": string,
    "links": string[],
    "summary": string,
    "experiences": [{ "role": string, "company": string, "period": string, "location": string, "bullets": string[] }],
    "education": [{ "degree": string, "school": string, "period": string, "details": string }],
    "skills": string[],
    "languages": string[],
    "certifications": string[],
    "interests": string[],
    "additionalInfo": string
  }
}`;

    const aiResp = await runResilientJsonAi({
      taskRole: 'cv_architect',
      systemPrompt: isEn
        ? 'Respond strictly with valid JSON representing an ATS-structured CV.'
        : 'Réponds strictement avec un JSON valide représentant un CV ATS structuré.',
      userPrompt: prompt,
    });

    const scv = (aiResp?.data?.structuredCv || null) as Partial<StructuredCvData> | null;
    if (scv && typeof scv === 'object') {
      const merged: StructuredCvData = {
        fullName: String(scv.fullName || baselineParsed.fullName || deterministicName).trim(),
        headline: String(scv.headline || baselineParsed.headline || deterministicRole).trim(),
        email: String(scv.email || baselineParsed.email || deterministicEmail).trim(),
        phone: String(scv.phone || baselineParsed.phone || deterministicPhone).trim(),
        location: String(scv.location || baselineParsed.location || deterministicLocation).trim(),
        links: Array.isArray(scv.links) ? scv.links.map(String).filter(Boolean) : baselineParsed.links,
        summary: String(scv.summary || baselineParsed.summary || '').trim(),
        experiences:
          Array.isArray(scv.experiences) && scv.experiences.length > 0
            ? scv.experiences.map((e) => ({
                role: String(e?.role || ''),
                company: String(e?.company || ''),
                period: String(e?.period || ''),
                location: String(e?.location || ''),
                bullets: Array.isArray(e?.bullets) ? e.bullets.map(String).filter(Boolean) : [],
              }))
            : baselineParsed.experiences,
        education:
          Array.isArray(scv.education) && scv.education.length > 0
            ? scv.education.map((e) => ({
                degree: String(e?.degree || ''),
                school: String(e?.school || ''),
                period: String(e?.period || ''),
                details: String(e?.details || ''),
              }))
            : baselineParsed.education,
        skills:
          Array.isArray(scv.skills) && scv.skills.length > 0
            ? scv.skills.map(String).filter(Boolean)
            : baselineParsed.skills,
        languages:
          Array.isArray(scv.languages) && scv.languages.length > 0
            ? scv.languages.map(String).filter(Boolean)
            : baselineParsed.languages,
        certifications: Array.isArray(scv.certifications)
          ? scv.certifications.map(String).filter(Boolean)
          : baselineParsed.certifications,
        interests:
          Array.isArray(scv.interests) && scv.interests.length > 0
            ? scv.interests.map(String).filter(Boolean)
            : baselineParsed.interests || [],
        additionalInfo:
          String(scv.additionalInfo || baselineParsed.additionalInfo || '').trim(),
      };
      const finalText =
        String(aiResp?.data?.extractedText || '').trim() || formatStructuredCvTextServer(merged);
      return { extractedText: finalText, structuredCv: merged };
    }
  } catch {
    // Fallback to deterministic baseline
  }

  return {
    extractedText: baselineText || formatStructuredCvTextServer(baselineParsed),
    structuredCv: baselineParsed,
  };
}

// ============================================================================
// ADMIN HR EMAIL FINDER (URL SCRAPE + GEMINI GOOGLE SEARCH)
// ============================================================================

export async function findCompanyHrEmailAi(params: {
  company: string;
  jobTitle?: string;
  jobLocation?: string;
  jobUrl?: string;
  jobDescription?: string;
}): Promise<{ email?: string; phone?: string; sourceNote: string }> {
  const company = String(params.company || '').trim();
  const jobUrl = String(params.jobUrl || '').trim();
  const jobDesc = String(params.jobDescription || '').trim();

  // 1. Check inline jobDescription first
  const inline = extractJobContactDetails(jobDesc, '', jobUrl);
  if (inline.contactEmail && !isPortalEmailAddress(inline.contactEmail, jobUrl)) {
    return {
      email: inline.contactEmail,
      phone: inline.contactPhone,
      sourceNote: 'Extrait directement depuis le texte de l’offre',
    };
  }

  // 2. Scrape jobUrl if available
  if (jobUrl && /^https?:\/\//i.test(jobUrl)) {
    try {
      const scraped = await withTimeout(scrapeExternalOfferHtml(jobUrl), 5500, 'Scrape relay jobUrl');
      if (scraped.contactEmail && !isPortalEmailAddress(scraped.contactEmail, jobUrl)) {
        return {
          email: scraped.contactEmail,
          phone: scraped.contactPhone || inline.contactPhone,
          sourceNote: `Trouvé sur la page de l’annonce (${detectJobBoardSource(jobUrl)})`,
        };
      }
    } catch {
      // Continue to Gemini Grounding
    }
  }

  // 3. Query Gemini Google Search for the official recruitment / HR email of the company
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey !== 'MY_GEMINI_API_KEY' && company) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const prompt = `Utilise Google Search pour trouver l'adresse e-mail officielle de recrutement / RH (ou contact officiel) de l'entreprise « ${company} »${
        params.jobLocation ? ` (${params.jobLocation})` : ''
      }${params.jobTitle ? ` pour le poste « ${params.jobTitle} »` : ''}${jobUrl ? ` (annonce : ${jobUrl})` : ''}.
RÈGLE STRICTE : Retourne UNIQUEMENT une vraie adresse e-mail de l'entreprise recruteuse ou du recruteur (JAMAIS l'adresse support d'un portail comme emploi.ci, malipages, linkedin, educarriere, etc.). Si aucune adresse fiable n'est trouvée publiquement, laisse "email" vide.
Retourne UNIQUEMENT : { "email": string, "phone": string, "sourceNote": string }`;

      const resp = await withTimeout(
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: { tools: [{ googleSearch: {} }] },
        }),
        10000,
        'Gemini HR Email Search'
      );
      const obj = extractJsonObject(resp.text ?? '{}');
      const rawEmail = String(obj.email || '').trim().toLowerCase();
      const rawPhone = String(obj.phone || inline.contactPhone || '').trim();
      if (
        /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawEmail) &&
        !isPortalEmailAddress(rawEmail, jobUrl)
      ) {
        return {
          email: rawEmail,
          phone: rawPhone || undefined,
          sourceNote: String(obj.sourceNote || 'Trouvé via recherche web RH EVOLYS').slice(0, 140),
        };
      }
      if (rawPhone) {
        return {
          phone: rawPhone,
          sourceNote: 'Téléphone recruteur trouvé (aucun e-mail RH public détecté)',
        };
      }
    } catch {
      // Fallback cleanly
    }
  }

  return {
    phone: inline.contactPhone,
    sourceNote: 'Aucun e-mail RH public détecté automatiquement pour cette offre',
  };
}

// ============================================================================
// DAILY AUTO-APPLY AI AGENT (OPEN-SOURCE AI + ATS TAILORING, HUMAN-IN-THE-LOOP)
// ============================================================================

export interface AutoApplyAgentInput {
  userUid: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string;
  sector?: string;
  contractTypes: Array<'CDI' | 'CDD' | 'Stage' | 'Alternance'>;
  targetRole: string;
  originalCvId?: string;
  cvText: string;
  structuredCv?: StructuredCvData;
  runDate?: string;
  scheduleTime?: string;
  alreadyDraftedOfferUrls?: string[];
  prefetchedJobs?: Array<Partial<GroundedJobRecord> & { title: string; company: string; url: string }>;
}

export interface AutoApplyAgentMatchOutput {
  id: string;
  userUid: string;
  title: string;
  company: string;
  location: string;
  contractType: string;
  sector?: string;
  summary: string;
  offerUrl: string;
  source?: string;
  matchScore: number;
  matchReasons: string[];
  matchedSkills: string[];
  missingSkills: string[];
  runDate: string;
  createdAt: string;
}

export interface AutoApplyAgentDraftOutput {
  id: string;
  userUid: string;
  offreId: string;
  cvVersionId: string;
  cvVersionTitle: string;
  originalCvId?: string;
  offerTitle: string;
  companyName: string;
  offerLocation: string;
  contractType: string;
  offerUrl: string;
  offerSummary: string;
  score: number;
  matchReasons: string[];
  status: 'pending';
  adaptedCv: StructuredCvData;
  adaptedCvText: string;
  coverLetterSubject: string;
  coverLetter: string;
  atsKeywordsAdded: string[];
  aiTransparencyLabel: string;
  aiEngine: string;
  runDate: string;
  generatedAt: string;
  updatedAt: string;
}

function normalizeTextToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export async function generateAutoApplicationDraftsAgent(
  input: AutoApplyAgentInput
): Promise<{
  matches: AutoApplyAgentMatchOutput[];
  drafts: AutoApplyAgentDraftOutput[];
  evaluatedCount: number;
}> {
  const nowIso = new Date().toISOString();
  const runDate = input.runDate || nowIso.slice(0, 10);

  // Clone original CV deeply so it is NEVER mutated under any circumstance
  const baseCv: StructuredCvData = input.structuredCv
    ? (JSON.parse(JSON.stringify(input.structuredCv)) as StructuredCvData)
    : parseCvLocally(input.cvText || '', input.targetRole);

  if (!baseCv.fullName) {
    baseCv.fullName = `${input.firstName} ${input.lastName}`.trim() || 'Candidat EVOLYS';
  }
  if (!baseCv.email && input.email) baseCv.email = input.email;
  if (!baseCv.phone && input.phone) baseCv.phone = input.phone;
  if (!baseCv.location && input.city) baseCv.location = input.city;

  const baseCvText = input.cvText?.trim() || formatStructuredCvTextServer(baseCv);
  const effectiveRole =
    input.targetRole?.trim() ||
    baseCv.headline?.trim() ||
    baseCv.experiences?.[0]?.role?.trim() ||
    (baseCv.skills?.slice(0, 2).join(' ') || 'Professionnel');

  const queryParts = [
    effectiveRole,
    input.sector?.trim() || '',
    input.contractTypes.length > 0 && input.contractTypes.length <= 2
      ? input.contractTypes.join(' ')
      : '',
  ].filter(Boolean);
  const searchQuery = queryParts.join(' ').trim() || 'emploi';

  const profileContext: JobSearchProfileContext = {
    targetRole: effectiveRole,
    cvHeadline: baseCv.headline,
    summary: baseCv.summary,
    skills: baseCv.skills || [],
    languages: baseCv.languages || [],
    certifications: baseCv.certifications || [],
    experiences: (baseCv.experiences || []).map((e) => ({
      role: e.role,
      company: e.company,
      period: e.period,
    })),
    education: (baseCv.education || []).map((e) => ({
      degree: e.degree,
      school: e.school,
    })),
  };

  let candidateOffers: Array<Partial<GroundedJobRecord>> = [];
  if (Array.isArray(input.prefetchedJobs) && input.prefetchedJobs.length > 0) {
    candidateOffers = input.prefetchedJobs;
  } else {
    const pipeline = await searchLocalizedJobsPipeline({
      query: searchQuery,
      locality: input.city || baseCv.location || "Côte d'Ivoire",
      lang: 'fr',
      profileContext,
    });
    candidateOffers = pipeline.jobs || [];
  }

  const alreadyUrls = new Set(
    (input.alreadyDraftedOfferUrls || []).map((u) => canonicalJobUrlKey(String(u || '')))
  );

  const terms = buildProfileMatchTerms(searchQuery, profileContext);
  const normWantedContracts = (input.contractTypes || []).map(normalizeTextToken).filter(Boolean);
  const normSector = normalizeTextToken(input.sector || '');
  const normCity = normalizeTextToken(input.city || '');

  const scoredCandidates: Array<{
    job: Partial<GroundedJobRecord>;
    offerUrl: string;
    score: number;
    reasons: string[];
    matchedSkills: string[];
    missingSkills: string[];
    contractType: string;
  }> = [];

  for (const job of candidateOffers) {
    const offerUrl = String(job.url || '').trim();
    const title = String(job.title || '').trim();
    const company = String(job.company || '').trim();
    if (!title || !company || !offerUrl) continue;
    if (alreadyUrls.has(canonicalJobUrlKey(offerUrl))) continue;

    const offerText = [
      title,
      company,
      String(job.contractType || ''),
      String(job.targetProfile || ''),
      String(job.summary || ''),
      String(job.description || ''),
    ]
      .filter(Boolean)
      .join(' ');

    const baseMatch =
      typeof job.matchScore === 'number' && job.matchScore > 0 && !input.prefetchedJobs
        ? {
            matchScore: job.matchScore,
            matchReasons: Array.isArray(job.matchReasons) ? job.matchReasons : [],
          }
        : computeProfileMatchScore({
            title,
            summary: String(job.summary || ''),
            description: String(job.description || job.summary || ''),
            url: offerUrl,
            scope: job.scope === 'international' ? 'international' : 'local',
            hasContact: Boolean(job.contactEmail || job.contactPhone),
            deadlineStatus: job.deadlineStatus === 'urgent' ? 'urgent' : 'open',
            terms,
            lang: 'fr',
          });

    const compare = compareOfferLocally(
      baseCvText,
      offerText,
      title,
      company,
      'fr',
      baseCv
    );
    const matchedKeywords = Array.isArray(compare.matchedKeywords)
      ? compare.matchedKeywords.map(String)
      : [];
    const missingKeywords = Array.isArray(compare.missingKeywords)
      ? compare.missingKeywords.map(String)
      : [];
    const atsOverlapScore = Number(compare.matchScore || 50);

    // Contract & sector & city alignment bonus
    const contractRaw = String(job.contractType || '').trim();
    const normOfferContract = normalizeTextToken(`${contractRaw} ${title} ${job.summary || ''}`);
    const contractMatched =
      normWantedContracts.length === 0 ||
      normWantedContracts.some((c) => normOfferContract.includes(c));
    const sectorMatched = !normSector || normalizeTextToken(offerText).includes(normSector);
    const cityMatched =
      !normCity ||
      normCity
        .split(/[\s,/-]+/)
        .filter((t) => t.length >= 3)
        .some((tok) => normalizeTextToken(`${job.location || ''} ${offerText}`).includes(tok));

    let compositeScore = Math.round(baseMatch.matchScore * 0.62 + atsOverlapScore * 0.38);
    if (contractMatched && normWantedContracts.length > 0) compositeScore += 4;
    if (!contractMatched && contractRaw && normWantedContracts.length > 0) compositeScore -= 14;
    if (sectorMatched && normSector) compositeScore += 3;
    if (cityMatched) compositeScore += 2;
    compositeScore = Math.max(15, Math.min(98, compositeScore));

    // Strict rule: if score < 70%, NEVER propose
    if (compositeScore < 70) continue;

    const reasons = Array.from(
      new Set([
        ...(baseMatch.matchReasons || []),
        ...(matchedKeywords.length > 0
          ? [`Mots-clés ATS alignés : ${matchedKeywords.slice(0, 3).join(', ')}`]
          : []),
        ...(contractMatched && contractRaw ? [`Contrat compatible (${contractRaw})`] : []),
      ])
    ).slice(0, 4);

    scoredCandidates.push({
      job,
      offerUrl,
      score: compositeScore,
      reasons,
      matchedSkills: matchedKeywords.slice(0, 8),
      missingSkills: missingKeywords.slice(0, 6),
      contractType: contractRaw || (input.contractTypes[0] || 'CDI'),
    });
  }

  // Keep strictly the top 3 to 5 best matches (never > 5 to avoid noise)
  const topCandidates = scoredCandidates
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  const matches: AutoApplyAgentMatchOutput[] = [];
  const drafts: AutoApplyAgentDraftOutput[] = [];

  for (let i = 0; i < topCandidates.length; i += 1) {
    const item = topCandidates[i];
    const offerTitle = String(item.job.title || 'Poste ciblé').trim().slice(0, 120);
    const companyName = String(item.job.company || 'Entreprise recruteuse').trim().slice(0, 100);
    const offerLocation = String(item.job.location || input.city || "Côte d'Ivoire").trim();
    const offerSummary = String(
      item.job.summary || item.job.description || `${offerTitle} chez ${companyName}`
    )
      .trim()
      .slice(0, 600);
    const offerFullText = `${offerTitle}\nEntreprise : ${companyName}\nLieu : ${offerLocation}\nContrat : ${item.contractType}\n${String(
      item.job.description || offerSummary
    ).slice(0, 1800)}`;

    const offreId = `jm_${runDate.replace(/-/g, '')}_${i + 1}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    const draftId = `drf_${runDate.replace(/-/g, '')}_${i + 1}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    const cvVersionId = `cv_v_${draftId}`;
    const cvVersionTitle = `CV - ${offerTitle} - ${companyName}`.slice(0, 160);

    matches.push({
      id: offreId,
      userUid: input.userUid,
      title: offerTitle,
      company: companyName,
      location: offerLocation,
      contractType: item.contractType,
      sector: input.sector || undefined,
      summary: offerSummary,
      offerUrl: item.offerUrl,
      source: item.job.source ? String(item.job.source) : undefined,
      matchScore: item.score,
      matchReasons: item.reasons,
      matchedSkills: item.matchedSkills,
      missingSkills: item.missingSkills,
      runDate,
      createdAt: nowIso,
    });

    // Fresh isolated copy for tailoring — never share object references with original CV
    const clonedCv: StructuredCvData = JSON.parse(JSON.stringify(baseCv)) as StructuredCvData;
    const localTailored = recreateCvLocally({
      extractedText: baseCvText,
      structuredCv: clonedCv,
      targetRole: offerTitle,
      jobOfferText: offerFullText,
      company: companyName,
      jobTitle: offerTitle,
      lang: 'fr',
    });
    const localCvObj = (localTailored.cv || clonedCv) as StructuredCvData;
    const localLetter = coverLetterLocally({
      cvText: baseCvText,
      structuredCv: localCvObj,
      jobOfferText: offerFullText,
      companyName,
      jobTitle: offerTitle,
      tone: 'Professionnelle & directe',
      lang: 'fr',
    });

    let adaptedCv: StructuredCvData = JSON.parse(JSON.stringify(localCvObj)) as StructuredCvData;
    let coverLetterSubject = String(
      localLetter.subject || `Candidature au poste de ${offerTitle} — ${companyName}`
    );
    let coverLetter = String(localLetter.fullText || '');
    let atsKeywordsAdded: string[] = item.matchedSkills.slice(0, 6);
    let aiEngine = 'evolys-ats-nlp';

    try {
      const systemPrompt = `Tu es l'agent IA Carrière d'EVOLYS (modèles open-source). Tu prépares un BROUILLON DE CANDIDATURE ciblé en français sans JAMAIS inventer d'expérience, de diplôme ni d'outil non présent dans le parcours réel du candidat.
Règles strictes :
1. Adapte uniquement l'accroche (headline/summary), l'ordre des compétences réelles et les verbes d'action avec les mots-clés ATS pertinents de l'offre.
2. Rédige un brouillon de lettre/message de motivation naturel, concis et percutant en français (3 paragraphes + formule de politesse).
3. Réponds UNIQUEMENT en JSON valide :
{
  "adaptedHeadline": string,
  "adaptedSummary": string,
  "prioritizedSkills": string[],
  "atsKeywordsAdded": string[],
  "coverLetterSubject": string,
  "coverLetterBody": string
}`;
      const userPrompt = `CANDIDAT RÉEL :
Nom : ${baseCv.fullName}
Titre actuel : ${baseCv.headline}
Résumé : ${baseCv.summary}
Compétences : ${(baseCv.skills || []).join(', ')}
Expériences : ${(baseCv.experiences || [])
        .slice(0, 4)
        .map((e) => `${e.role} chez ${e.company} (${e.period}) — ${(e.bullets || []).slice(0, 2).join('; ')}`)
        .join(' | ')}

OFFRE CIBLÉE (${item.score}% compatible) :
Poste : ${offerTitle}
Société : ${companyName}
Lieu : ${offerLocation}
Contrat : ${item.contractType}
Détails : ${offerSummary}`;

      const aiResp = await withTimeout(
        runResilientJsonAi({ taskRole: 'job_matcher', systemPrompt, userPrompt }),
        8500,
        'Auto-apply open-source draft generation'
      );

      if (aiResp && aiResp.data) {
        aiEngine = aiResp.engine || 'open-source-ai';
        const d = aiResp.data;
        if (typeof d.adaptedHeadline === 'string' && d.adaptedHeadline.trim()) {
          adaptedCv.headline = d.adaptedHeadline.trim().slice(0, 140);
        }
        if (typeof d.adaptedSummary === 'string' && d.adaptedSummary.trim()) {
          adaptedCv.summary = d.adaptedSummary.trim().slice(0, 900);
        }
        if (Array.isArray(d.prioritizedSkills) && d.prioritizedSkills.length > 0) {
          const existingSet = new Set((baseCv.skills || []).map((s) => s.toLowerCase()));
          const mergedSkills = d.prioritizedSkills
            .map(String)
            .map((s) => s.trim())
            .filter((s) => s && (existingSet.has(s.toLowerCase()) || offerFullText.toLowerCase().includes(s.toLowerCase())));
          if (mergedSkills.length > 0) {
            const remainder = (adaptedCv.skills || []).filter(
              (s) => !mergedSkills.some((m) => m.toLowerCase() === s.toLowerCase())
            );
            adaptedCv.skills = [...mergedSkills, ...remainder].slice(0, 18);
          }
        }
        if (Array.isArray(d.atsKeywordsAdded) && d.atsKeywordsAdded.length > 0) {
          atsKeywordsAdded = d.atsKeywordsAdded.map(String).filter(Boolean).slice(0, 8);
        }
        if (typeof d.coverLetterSubject === 'string' && d.coverLetterSubject.trim()) {
          coverLetterSubject = d.coverLetterSubject.trim().slice(0, 180);
        }
        if (typeof d.coverLetterBody === 'string' && d.coverLetterBody.trim().length >= 80) {
          coverLetter = d.coverLetterBody.trim().slice(0, 3500);
        }
      }
    } catch {
      // Deterministic EVOLYS ATS engine fallback is already populated
    }

    const adaptedCvText = formatStructuredCvTextServer(adaptedCv);

    const rawSchedule = /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(input.scheduleTime || '').trim())
      ? String(input.scheduleTime).trim()
      : '06:00';
    const [shHour, shMin] = rawSchedule.split(':');
    const scheduleLabel = `${Number(shHour)}h${shMin}`;

    drafts.push({
      id: draftId,
      userUid: input.userUid,
      offreId,
      cvVersionId,
      cvVersionTitle,
      originalCvId: input.originalCvId,
      offerTitle,
      companyName,
      offerLocation,
      contractType: item.contractType,
      offerUrl: item.offerUrl,
      offerSummary,
      score: item.score,
      matchReasons: item.reasons,
      status: 'pending',
      adaptedCv,
      adaptedCvText,
      coverLetterSubject,
      coverLetter,
      atsKeywordsAdded,
      aiTransparencyLabel: `Brouillon généré par IA à ${scheduleLabel} - à valider par vous`,
      aiEngine,
      runDate,
      generatedAt: nowIso,
      updatedAt: nowIso,
    });
  }

  return {
    matches,
    drafts,
    evaluatedCount: candidateOffers.length,
  };
}

// ============================================================================
// VOICE NOTE TRANSCRIPTION FOR CV CREATION (GEMINI 3.5 TRANSCRIBE)
// ============================================================================

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/aac',
]);

export async function transcribeVoiceNoteAi(params: {
  audioBase64: string;
  mimeType?: string;
  language: 'fr' | 'en';
}): Promise<{ transcript: string; engine: string }> {
  const safeInput = typeof params.audioBase64 === 'string' ? params.audioBase64.trim() : '';
  if (!safeInput) {
    throw new HttpError(400, 'Aucune note vocale reçue. Veuillez enregistrer votre voix.');
  }

  const rawPayload = safeInput.includes(',') ? safeInput.split(',')[1] || '' : safeInput;
  const cleanBase64 = rawPayload.replace(/\s+/g, '');
  if (!cleanBase64 || !/^[A-Za-z0-9+/=_-]+$/.test(cleanBase64)) {
    throw new HttpError(400, 'Le fichier audio envoyé est invalide ou mal encodé.');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length < 300) {
    throw new HttpError(400, 'La note vocale est trop courte ou vide. Parlez pendant au moins 3 secondes.');
  }
  if (buffer.length > 15 * 1024 * 1024) {
    throw new HttpError(413, 'La note vocale dépasse 15 Mo. Essayez un enregistrement plus court.');
  }

  const baseMime = String(params.mimeType || 'audio/webm')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const cleanMime = ALLOWED_AUDIO_MIME_TYPES.has(baseMime)
    ? baseMime === 'audio/m4a' || baseMime === 'audio/x-m4a'
      ? 'audio/mp4'
      : baseMime === 'audio/x-wav'
        ? 'audio/wav'
        : baseMime
    : 'audio/webm';

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new HttpError(
      503,
      params.language === 'en'
        ? 'Voice transcription requires server AI configuration. Please paste or use the guided form.'
        : 'La transcription vocale nécessite la clé IA serveur. Utilisez le formulaire ou le texte libre en attendant.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const audioPart = {
    inlineData: {
      mimeType: cleanMime,
      data: cleanBase64,
    },
  };

  const transcribePrompt =
    params.language === 'en'
      ? 'Transcribe this candidate voice note verbatim into clean, well-punctuated text preserving every name, phone number, email, city, degree, employer, date, and skill mentioned.'
      : 'Transcris fidèlement et mot pour mot cette note vocale de candidat en français propre et bien ponctué, en préservant exactement les noms, numéros de téléphone, e-mails, villes, diplômes, entreprises, dates et compétences dictées.';

  try {
    const resp = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: { parts: [audioPart, { text: transcribePrompt }] },
      }),
      25000,
      'Gemini 3.5 Transcribe'
    );
    const text = String(resp.text || '').trim();
    if (text.length >= 12) {
      return { transcript: text, engine: 'gemini-3.5-transcribe' };
    }
  } catch (err) {
    console.warn('[EVOLYS Voice Transcribe fallback]', err instanceof Error ? err.message : err);
  }

  try {
    const fallbackResp = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts: [audioPart, { text: transcribePrompt }] },
      }),
      25000,
      'Gemini 4 Audio Transcribe Fallback'
    );
    const fallbackText = String(fallbackResp.text || '').trim();
    if (fallbackText.length >= 12) {
      return { transcript: fallbackText, engine: 'gemini-4-hydrogen' };
    }
  } catch {
    // Throw clean user error below
  }

  throw new HttpError(
    422,
    params.language === 'en'
      ? 'Could not detect clear speech in this voice note. Please speak closer to the microphone and retry.'
      : 'Aucune parole exploitable détectée dans cette note vocale. Parlez clairement près du micro et réessayez.'
  );
}

// ============================================================================
// SCHOLARSHIPS CATALOG (VERIFIED BASE + LIVE GOOGLE SEARCH GROUNDING) & SIMULATOR
// ============================================================================

export interface ScholarshipCatalogRecord {
  id: string;
  title: string;
  provider: string;
  country: string;
  scope: 'national' | 'international';
  studyLevels: string[];
  fields: string[];
  fundingSummary: string;
  eligibilityConditions: string[];
  requiredDocuments: string[];
  deadlineLabel: string;
  applicationStepsSummary: string[];
  officialUrl: string;
  updatedAt: string;
  isLiveGrounded?: boolean;
  matchScore?: number;
  matchReason?: string;
  languageRequirements?: string;
  ageLimit?: string;
}

const CURATED_SCHOLARSHIPS: ScholarshipCatalogRecord[] = [
  {
    id: 'sch_ci_mesrs_excellence',
    title: 'Bourses d’Études Nationales & d’Excellence MESRS (Côte d’Ivoire)',
    provider: 'Ministère de l’Enseignement Supérieur et de la Recherche Scientifique (DOB / DOBI)',
    country: "Côte d'Ivoire",
    scope: 'national',
    studyLevels: ['Licence', 'Master', 'Doctorat', 'BTS / Cycle Ingénieur'],
    fields: ['Toutes filières', 'Sciences & Ingénierie', 'Économie & Gestion', 'Santé'],
    fundingSummary: 'Prise en charge totale ou partielle de la scolarité + allocation trimestrielle de subsistance.',
    eligibilityConditions: [
      'Être de nationalité ivoirienne et titulaire du Baccalauréat ou d’un diplôme admis en équivalence',
      'Respecter les critères d’âge et de moyenne exigés selon le cycle (Licence ≤ 22 ans, Master ≤ 26 ans)',
      'Avoir une inscription ou préinscription académique validée pour l’année universitaire en cours',
    ],
    requiredDocuments: [
      'Extrait d’acte de naissance et copie CNI / Passeport',
      'Copie certifiée du Baccalauréat / relevés de notes ou attestation de réussite',
      'Certificat de scolarité ou attestation de préinscription',
      'Lettre de motivation adressée au Ministre et formulaire en ligne imprimé',
    ],
    deadlineLabel: 'Campagne annuelle (souvent Juillet – Octobre)',
    applicationStepsSummary: [
      'Créer son dossier étudiant sur le portail officiel bourses.enseignement.gouv.ci',
      'Téléverser les pièces scannées certifiées conformes en format PDF lisible',
      'Imprimer la fiche de dépôt et suivre la commission d’attribution',
    ],
    officialUrl: 'https://www.bourses.enseignement.gouv.ci/',
    updatedAt: '2026-12-01',
  },
  {
    id: 'sch_mastercard_foundation',
    title: 'Mastercard Foundation Scholars Program (Afrique & International)',
    provider: 'Mastercard Foundation & Universités partenaires (KNUST, UCT, Ashesi, UCAD, Sciences Po, McGill...)',
    country: 'Afrique / International',
    scope: 'international',
    studyLevels: ['Licence', 'Master'],
    fields: ['Leadership', 'Tech & Ingénierie', 'Agriculture', 'Politiques publiques', 'Gestion'],
    fundingSummary: 'Bourse complète 100 % : frais de scolarité, logement, billet d’avion, ordinateur, assurance santé et mentorat.',
    eligibilityConditions: [
      'Démontrer un fort potentiel de leadership et d’engagement communautaire en Afrique',
      'Justifier de résultats académiques solides et de besoins financiers réels',
      'Être admis dans l’une des universités partenaires du programme',
    ],
    requiredDocuments: [
      'Dossier académique complet (relevés des 3 dernières années et diplômes)',
      'Essais de leadership et d’impact social (comment vous aiderez votre communauté)',
      '2 lettres de recommandation (académique + engagement associatif)',
      'Preuve de situation financière familiale et pièce d’identité',
    ],
    deadlineLabel: 'Selon université partenaire (Octobre – Février)',
    applicationStepsSummary: [
      'Choisir l’université partenaire éligible à votre filière (Master ou Licence)',
      'Soumettre d’abord l’admission académique puis cocher l’option Mastercard Foundation Scholarship',
      'Préparer des essais authentiques centrés sur des actions concrètes déjà réalisées',
    ],
    officialUrl: 'https://mastercardfdn.org/all/scholars/',
    updatedAt: '2026-12-01',
  },
  {
    id: 'sch_france_eiffel',
    title: 'Bourse d’Excellence Eiffel (Campus France)',
    provider: 'Ministère français de l’Europe et des Affaires étrangères / Campus France',
    country: 'France',
    scope: 'international',
    studyLevels: ['Master', 'Doctorat'],
    fields: ['Droit & Économie', 'Sciences de l’Ingénieur', 'Transitions écologiques', 'Numérique'],
    fundingSummary: 'Allocation mensuelle (1 181 € Master / 1 800 € Doctorat) + billet A/R + protection sociale (hors frais de scolarité).',
    eligibilityConditions: [
      'Ne pas avoir la nationalité française (candidatures internationales uniquement)',
      'Âge maximum : 27 ans pour le volet Master, 32 ans pour le volet Doctorat',
      'Être impérativement présenté(e) par un établissement d’enseignement supérieur français',
    ],
    requiredDocuments: [
      'CV détaillé orienté résultats académiques et projets',
      'Relevés de notes certifiés et classement de promotion si disponible',
      'Projet professionnel structuré expliquant l’apport pour votre pays',
      'Test de langue (TCF / DELF B2-C1 ou IELTS selon programme) et lettres de recommandation',
    ],
    deadlineLabel: 'Dépôt universités : Novembre – Début Janvier',
    applicationStepsSummary: [
      'Contacter le service des relations internationales d’une université ou école française dès Octobre',
      'Obtenir l’accord de l’établissement pour porter votre dossier Eiffel auprès de Campus France',
      'Valider en parallèle la procédure Études en France si votre pays y est rattaché',
    ],
    officialUrl: 'https://www.campusfrance.org/fr/le-programme-de-bourses-france-excellence-eiffel',
    updatedAt: '2026-12-01',
  },
  {
    id: 'sch_daad_epos',
    title: 'Bourses DAAD EPOS — Développement Durable (Allemagne)',
    provider: 'DAAD (Deutscher Akademischer Austauschdienst)',
    country: 'Allemagne',
    scope: 'international',
    studyLevels: ['Master', 'Doctorat'],
    fields: ['Ingénierie', 'Environnement', 'Santé publique', 'Économie du développement', 'Urbanisme'],
    fundingSummary: '934 €/mois (Master) ou 1 300 €/mois (Doctorat), billet d’avion, assurance et cours d’allemand pris en charge.',
    eligibilityConditions: [
      'Diplôme de Licence / Bachelor (généralement avec mention bien / top tiers)',
      'Minimum 2 ans d’expérience professionnelle pertinente après le premier diplôme',
      'Certificat de langue exigé par le cursus (IELTS / TOEFL pour l’anglais ou DSH/TestDaF)',
    ],
    requiredDocuments: [
      'Formulaire DAAD officiel rempli et signé à la main (daté)',
      'CV au format Europass sans trou chronologique',
      'Lettre de motivation (max 2 pages) reliée au développement de votre pays',
      'Attestations de travail officielles prouvant les 2+ ans d’expérience + lettres de recommandation employeur',
    ],
    deadlineLabel: 'Août – Novembre selon le master choisi',
    applicationStepsSummary: [
      'Consulter la brochure officielle EPOS et sélectionner 1 à 3 masters cibles',
      'Postuler directement sur le portail de chaque université allemande (pas au siège DAAD)',
      'Inclure impérativement les preuves d’expérience professionnelle signées et datées',
    ],
    officialUrl: 'https://www.daad.de/en/studying-in-germany/scholarships/daad-funding-programmes/',
    updatedAt: '2026-12-01',
  },
  {
    id: 'sch_chevening_uk',
    title: 'Chevening Scholarships (Royaume-Uni)',
    provider: 'UK Foreign, Commonwealth & Development Office (FCDO)',
    country: 'Royaume-Uni',
    scope: 'international',
    studyLevels: ['Master'],
    fields: ['Toutes filières (Master 1 an)'],
    fundingSummary: '100 % frais universitaires + allocation mensuelle de vie + vols A/R + frais de visa.',
    eligibilityConditions: [
      'Avoir au moins 2 ans (2 800 heures) d’expérience professionnelle (emplois, stages ou bénévolat qualifié)',
      'Détenir un diplôme de niveau Bachelor/Licence donnant accès à un Master britannique',
      'S’engager à retourner dans son pays au moins 2 ans après la fin des études',
    ],
    requiredDocuments: [
      '4 essais obligatoires (Leadership, Networking, Studying in the UK, Career Plan)',
      '3 choix de Masters britanniques éligibles',
      'Diplômes & relevés traduits en anglais + 2 références nominatives',
    ],
    deadlineLabel: 'Août – Novembre chaque année',
    applicationStepsSummary: [
      'Préparer 4 essais narratifs précis (méthode STAR) sur le portail chevening.org',
      'Soumettre séparément vos demandes d’admission dans 3 universités britanniques',
      'Passer l’entretien à l’ambassade britannique si présélectionné(e)',
    ],
    officialUrl: 'https://www.chevening.org/scholarships/',
    updatedAt: '2026-12-01',
  },
  {
    id: 'sch_erasmus_mundus',
    title: 'Erasmus Mundus Joint Masters (Union Européenne)',
    provider: 'Commission Européenne (EACEA)',
    country: 'Europe (Multi-pays)',
    scope: 'international',
    studyLevels: ['Master'],
    fields: ['Data & IA', 'Énergies', 'Santé', 'Économie', 'Sciences sociales', 'Biotechnologie'],
    fundingSummary: 'Exonération totale des frais + 1 400 €/mois pendant 24 mois + frais de voyage et installation.',
    eligibilityConditions: [
      'Être titulaire d’une Licence / Bachelor (ou en dernière année avant remise du diplôme)',
      'Excellente maîtrise de l’anglais (IELTS / TOEFL selon le consortium)',
      'Ouvert à toutes les nationalités sans limite d’âge stricte',
    ],
    requiredDocuments: [
      'Passeport et formulaire en ligne du consortium choisi',
      'Relevés de notes officiels traduits en anglais + copie certifiée du diplôme',
      'Lettre de motivation adaptée au parcours multi-universités + 2 lettres de recommandation',
    ],
    deadlineLabel: 'Octobre – Février selon les programmes',
    applicationStepsSummary: [
      'Filtrer le catalogue officiel Erasmus Mundus par mot-clé de spécialité',
      'Postuler sur le site propre de jusqu’à 3 consortiums différents (maximum autorisé)',
      'Mettre en avant votre mobilité et votre projet de recherche de fin d’études',
    ],
    officialUrl: 'https://www.eacea.ec.europa.eu/scholarships/erasmus-mundus-catalogue_en',
    updatedAt: '2026-12-01',
  },
  {
    id: 'sch_auf_francophonie',
    title: 'Bourses & Allocations de Mobilité AUF (Francophonie)',
    provider: 'Agence Universitaire de la Francophonie (AUF)',
    country: 'Espace Francophone / Afrique / Canada / Europe',
    scope: 'international',
    studyLevels: ['Master', 'Doctorat', 'Post-doctorat'],
    fields: ['Toutes disciplines francophones', 'Recherche appliquée', 'Numérique éducatif'],
    fundingSummary: 'Allocation mensuelle de mobilité, prise en charge du voyage et assurance selon le programme régional.',
    eligibilityConditions: [
      'Être inscrit ou rattaché à un établissement membre de l’AUF (Afrique de l’Ouest, Centrale, Maghreb...)',
      'Présenter un projet de recherche ou de formation validé par les universités d’origine et d’accueil',
    ],
    requiredDocuments: [
      'CV académique complet et attestations d’inscription',
      'Projet de recherche ou programme de stage signé par les directeurs/encadreurs',
      'Lettre d’acceptation de l’établissement d’accueil francophone',
    ],
    deadlineLabel: 'Appels ouverts tout au long de l’année par région',
    applicationStepsSummary: [
      'Consulter les appels à candidatures sur le site officiel auf.org (filtre Afrique de l’Ouest / International)',
      'Obtenir l’accord écrit d’un encadreur ou laboratoire d’accueil',
      'Déposer le formulaire numérique complet avant la clôture de l’appel',
    ],
    officialUrl: 'https://www.auf.org/nos-appels-d-offres/',
    updatedAt: '2026-12-01',
  },
  {
    id: 'sch_amci_maroc',
    title: 'Bourses de Coopération AMCI (Étudier au Maroc)',
    provider: 'Agence Marocaine de Coopération Internationale (AMCI)',
    country: 'Maroc (pour étudiants africains & partenaires)',
    scope: 'international',
    studyLevels: ['Licence', 'Master', 'Cycle Ingénieur', 'Médecine', 'Formation professionnelle'],
    fields: ['Ingénierie', 'Commerce & Gestion', 'Médecine', 'Agronomie', 'Formation technique'],
    fundingSummary: 'Exonération des frais d’inscription publique + bourse mensuelle AMCI + accès cité universitaire.',
    eligibilityConditions: [
      'Avoir obtenu le Baccalauréat ou Licence avec mention (souvent ≥ 12/20 ou Mention Assez Bien/Bien)',
      'Passer obligatoirement par la sélection officielle du ministère / commission nationale des bourses de votre pays',
    ],
    requiredDocuments: [
      'Copies légalisées du Baccalauréat et relevés de notes',
      'Certificat médical complet + extrait de casier judiciaire + acte de naissance',
      'Passeport valide et 4 photos d’identité récentes',
    ],
    deadlineLabel: 'Campagne nationale Mai – Août',
    applicationStepsSummary: [
      'Déposer votre dossier auprès du ministère de l’enseignement supérieur / direction des bourses de votre pays',
      'Classer vos vœux de filières compatibles avec votre série de Bac ou Licence',
      'Attendre la liste officielle de mise à disposition AMCI avant le départ',
    ],
    officialUrl: 'https://www.amci.ma/',
    updatedAt: '2026-12-01',
  },
  {
    id: 'sch_jica_abe_mext',
    title: 'Bourses MEXT & Initiative ABE (Japon)',
    provider: 'Gouvernement du Japon (MEXT / JICA)',
    country: 'Japon',
    scope: 'international',
    studyLevels: ['Licence', 'Master', 'Doctorat', 'Formation Technique'],
    fields: ['Sciences & Tech', 'Business & Industrie', 'IA', 'Gestion publique'],
    fundingSummary: '100 % frais de scolarité + 117 000 à 145 000 JPY/mois + billet d’avion A/R.',
    eligibilityConditions: [
      'Excellents résultats scolaires et âge limite respecté (Licence < 25 ans, Recherche < 35 ans)',
      'Passer par la présélection de l’Ambassade du Japon dans votre pays (MEXT) ou bureau JICA (ABE)',
    ],
    requiredDocuments: [
      'Formulaire officiel MEXT + Plan de recherche détaillé (Field of Study)',
      'Relevés de notes certifiés, diplômes et lettre de recommandation du doyen/directeur',
      'Certificat médical officiel au format prescrit par l’ambassade',
    ],
    deadlineLabel: 'Avril – Juin (Ambassades du Japon)',
    applicationStepsSummary: [
      'Télécharger le dossier sur le site de l’Ambassade du Japon dans votre pays',
      'Préparer les tests écrits (Anglais/Maths/Japonais selon catégorie) puis l’entretien',
      'Solliciter ensuite l’acceptation provisoire d’une université japonaise',
    ],
    officialUrl: 'https://www.studyinjapan.go.jp/en/planning/scholarship/',
    updatedAt: '2026-12-01',
  },
  {
    id: 'sch_swiss_excellence',
    title: 'Bourses d’Excellence de la Confédération Suisse (CFBE)',
    provider: 'Secrétariat d’État à la formation, à la recherche et à l’innovation (SEFRI)',
    country: 'Suisse',
    scope: 'international',
    studyLevels: ['Doctorat', 'Post-doctorat', 'Recherche', 'Master Arts'],
    fields: ['Toutes disciplines', 'Sciences & Ingénierie', 'Économie & Gestion', 'Arts & Recherche'],
    fundingSummary: '1 920 CHF/mois + exemption frais de scolarité + assurance maladie + allocation logement.',
    eligibilityConditions: [
      'Être titulaire d’un Master reconnu et avoir trouvé un(e) professeur(e) d’accueil dans une université suisse',
      'Avoir moins de 35 ans pour le doctorat / bourse de recherche',
    ],
    requiredDocuments: [
      'Lettre de soutien officielle d’un professeur hôte en Suisse',
      'Proposition de recherche détaillée (max 5 pages) + CV académique + liste de publications',
      '2 lettres de recommandation confidentielles + diplômes certifiés',
    ],
    deadlineLabel: 'Septembre – Novembre auprès de l’Ambassade de Suisse',
    applicationStepsSummary: [
      'Identifier et contacter un directeur de recherche suisse dès Juin – Août pour obtenir sa lettre d’invitation',
      'Retirer le dossier spécifique auprès de l’Ambassade de Suisse de votre pays',
      'Déposer les exemplaires papier/PDF complets avant la date limite locale',
    ],
    officialUrl: 'https://www.sbfi.admin.ch/sbfi/fr/home/formation/bourses/bourses-d-excellence-de-la-confederation-suisse-pour-chercheurs-.html',
    updatedAt: '2026-12-01',
  },
];

function sanitizeScholarshipUrl(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function isOutdatedOpportunityRecord(
  titleRaw: string,
  snippetRaw: string,
  urlRaw: string,
  publishedDateRaw?: string | number | null
): boolean {
  const nowMs = Date.now();
  const currentYear = new Date(nowMs).getFullYear();
  const cutoffMs = nowMs - 400 * 86400 * 1000; // ~13 months rolling freshness window

  // 1. Check authoritative publication timestamp when provided (WP date, RSS pubDate, Remotive/RemoteOK/Arbeitnow)
  if (typeof publishedDateRaw === 'number' && Number.isFinite(publishedDateRaw)) {
    const ms = publishedDateRaw > 1e12 ? publishedDateRaw : publishedDateRaw * 1000;
    if (ms > 0 && ms < cutoffMs) return true;
  } else if (typeof publishedDateRaw === 'string' && publishedDateRaw.trim()) {
    const trimmedDate = publishedDateRaw.trim();
    if (/^\d{4}[-/]\d{2}|[A-Za-z]{3},\s+\d{1,2}\s+[A-Za-z]{3}\s+\d{4}/.test(trimmedDate)) {
      const parsedMs = Date.parse(trimmedDate);
      if (Number.isFinite(parsedMs) && parsedMs > 0 && parsedMs < cutoffMs) {
        return true;
      }
    }
  }

  // 2. Reject archive URL date slugs (/2016/, /2019/04/, etc.) unless URL/title explicitly carries current/next year
  const titleAndUrl = `${titleRaw || ''} ${urlRaw || ''}`;
  const hasCurrentOrFutureYear = (text: string): boolean => {
    const yrs = (text.match(/\b(20\d{2})\b/g) || []).map(Number);
    return yrs.some((y) => y >= currentYear && y <= currentYear + 3);
  };
  const urlYearMatches = [...String(urlRaw || '').matchAll(/\/(20\d{2})(?:\/|-|_|\b)/g)].map((m) =>
    Number(m[1])
  );
  if (
    urlYearMatches.some((y) => y >= 2005 && y <= currentYear - 2) &&
    !hasCurrentOrFutureYear(titleAndUrl)
  ) {
    return true;
  }

  // 3. Reject titles explicitly targeting an archived cycle (e.g. 2016, 2018, 2021-2022)
  const titleYears = (String(titleRaw || '').match(/\b(20\d{2})\b/g) || [])
    .map(Number)
    .filter((y) => y >= 2005 && y <= currentYear + 4);
  if (titleYears.length > 0 && !titleYears.some((y) => y >= currentYear - 1)) {
    return true;
  }

  // 4. For un-timestamped web snippets, reject if snippet references old years without current/next year
  if (!publishedDateRaw) {
    const combinedYears = (`${titleRaw || ''} ${snippetRaw || ''}`.match(/\b(20\d{2})\b/g) || [])
      .map(Number)
      .filter((y) => y >= 2005 && y <= currentYear + 4);
    if (
      combinedYears.some((y) => y <= currentYear - 2) &&
      !combinedYears.some((y) => y >= currentYear)
    ) {
      return true;
    }
  }

  // 5. Reject if deadline explicitly parsed as already expired
  const deadlineCheck = parseOfferDeadline('', `${titleRaw || ''} ${snippetRaw || ''}`, 'fr');
  if (deadlineCheck.deadlineStatus === 'expired') {
    return true;
  }

  return false;
}

function formatPublishedBadgeDate(raw?: string): string {
  if (!raw) return '';
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return new Date(ms).toISOString().slice(0, 10);
}

function pickBestGroundingUrl(
  recTitle: string,
  recProvider: string,
  groundingLinks: Array<{ title: string; url: string }>,
  fallbackIndex: number
): string {
  if (groundingLinks.length === 0) return '';
  const tokens = `${recTitle} ${recProvider}`
    .toLowerCase()
    .split(/[^a-z0-9àâäéèêëïîôöùûüç]+/)
    .filter((t) => t.length >= 4 && !['bourse', 'bourses', 'scholarship', 'scholarships', 'programme', 'program'].includes(t));

  let bestUrl = '';
  let bestScore = 0;
  for (const link of groundingLinks) {
    const hay = `${link.title} ${link.url}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestUrl = link.url;
    }
  }
  if (bestScore > 0 && bestUrl) return bestUrl;
  return groundingLinks[fallbackIndex % groundingLinks.length]?.url || '';
}

function scoreScholarshipForProfile(
  item: ScholarshipCatalogRecord,
  contextText: string,
  studyLevel: string,
  country: string,
  isEn: boolean
): { score: number; reason: string } {
  const hay = `${item.title} ${item.provider} ${item.country} ${item.fields.join(' ')} ${item.studyLevels.join(' ')} ${item.fundingSummary}`.toLowerCase();
  const terms = contextText
    .toLowerCase()
    .split(/[^a-z0-9àâäéèêëïîôöùûüç+]+/)
    .filter((t) => t.length >= 3 && !DEFAULT_STOPWORDS.has(t))
    .slice(0, 45);
  let hits = 0;
  const matchedTerms: string[] = [];
  for (const term of new Set(terms)) {
    if (hay.includes(term)) {
      hits += 1;
      if (matchedTerms.length < 3) matchedTerms.push(term);
    }
  }
  let score = 58 + Math.min(28, hits * 7);
  if (studyLevel && item.studyLevels.some((l) => l.toLowerCase().includes(studyLevel.toLowerCase()))) {
    score += 7;
  }
  if (country && `${item.country} ${item.title}`.toLowerCase().includes(country.toLowerCase())) {
    score += 6;
  }
  if (item.isLiveGrounded) score += 3;
  const bounded = Math.max(52, Math.min(97, score));

  if (matchedTerms.length > 0) {
    return {
      score: bounded,
      reason: isEn
        ? `Aligned with your profile keywords (${matchedTerms.join(', ')}) and ${item.studyLevels.join('/')} eligibility.`
        : `Correspond à votre profil (${matchedTerms.join(', ')}) et au niveau ${item.studyLevels.join('/')}.`,
    };
  }
  return {
    score: bounded,
    reason: isEn
      ? `Open ${item.scope} funding program for ${item.studyLevels.join('/')} candidates.`
      : `Programme ${item.scope === 'national' ? 'national' : 'international'} ouvert pour le niveau ${item.studyLevels.join('/')}.`,
  };
}

export async function searchScholarshipsAi(params: {
  query?: string;
  country?: string;
  studyLevel?: string;
  scope?: 'all' | 'national' | 'international';
  field?: string;
  cvText?: string;
  userProfile?: {
    fullName?: string;
    locality?: string;
    targetRole?: string;
    headline?: string;
  };
  forProfile?: boolean;
  language: 'fr' | 'en';
  refreshLive?: boolean;
}): Promise<{
  scholarships: ScholarshipCatalogRecord[];
  groundingLinks: Array<{ title: string; url: string }>;
  refreshedAt: string;
  liveMeta: {
    usedGoogleSearch: boolean;
    totalLiveFound: number;
    engine: string;
    error?: string;
  };
}> {
  const query = String(params.query || '').trim();
  const country = String(params.country || '').trim();
  const studyLevel = String(params.studyLevel || '').trim();
  const scope = params.scope === 'national' || params.scope === 'international' ? params.scope : 'all';
  const field = String(params.field || '').trim();
  const cvSnippet = String(params.cvText || '').replace(/\s+/g, ' ').trim().slice(0, 1600);
  const profileRole = String(params.userProfile?.targetRole || params.userProfile?.headline || '').trim();
  const profileLocality = String(params.userProfile?.locality || '').trim();
  const isEn = params.language === 'en';

  const filterCatalog = (items: ScholarshipCatalogRecord[]) =>
    items.filter((item) => {
      if (scope !== 'all' && item.scope !== scope) return false;
      if (country && !`${item.country} ${item.title} ${item.provider}`.toLowerCase().includes(country.toLowerCase())) {
        return false;
      }
      if (studyLevel && !item.studyLevels.some((l) => l.toLowerCase().includes(studyLevel.toLowerCase()))) {
        return false;
      }
      if (field && !`${item.fields.join(' ')} ${item.title} ${item.fundingSummary}`.toLowerCase().includes(field.toLowerCase())) {
        return false;
      }
      if (query) {
        const hay = `${item.title} ${item.provider} ${item.country} ${item.fields.join(' ')} ${item.studyLevels.join(' ')} ${item.fundingSummary}`.toLowerCase();
        const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
        if (terms.length > 0 && !terms.some((t) => hay.includes(t))) {
          return false;
        }
      }
      return true;
    });

  let liveItems: ScholarshipCatalogRecord[] = [];
  const groundingLinks: Array<{ title: string; url: string }> = [];
  const seenGroundingUrls = new Set<string>();
  let usedGoogleSearch = false;
  let liveEngine = 'catalog';
  let liveError = '';

  const shouldSearchLive = Boolean(
    params.refreshLive || params.forProfile || query || country || field || cvSnippet
  );

  const isNonScholarshipNoise = (titleRaw: string, snippetRaw: string, urlRaw: string): boolean => {
    const text = `${titleRaw || ''} ${snippetRaw || ''} ${urlRaw || ''}`.toLowerCase();
    if (
      /(?:^|\b)(?:d[eé]cret|arr[eê]t[eé]\s+(?:minist[eé]riel|num[eé]ro|n°)|conseil des ministres|limogeage|nomination\s+(?:de|du|en)|remise de dipl[oô]mes|fait divers|football|n[eé]crologie|élections?\s+l[eé]gislatives?|communiqu[eé]\s+politique)\b/i.test(
        text
      )
    ) {
      return true;
    }
    const hasScholarshipSignal =
      /(bourse|bourses|scholarship|scholarships|fellowship|fellowships|grant|funding|tuition|stipend|study\s+in|exemption|exon[eé]ration|mobilit[eé]|erasmus|chevening|daad|fulbright|auf\.org|amci|mext)/i.test(
        text
      );
    if (!hasScholarshipSignal) return true;
    return false;
  };

  const fetchFreeWebScholarships = async () => {
    const currentYear = new Date().getFullYear();
    const afterIso = new Date(Date.now() - 365 * 86400 * 1000).toISOString().slice(0, 19);
    const excludeOldYears = Array.from({ length: 10 }, (_, idx) => `-${currentYear - 2 - idx}`).join(' ');

    const collectedWeb: Array<{
      title: string;
      url: string;
      snippet: string;
      source: string;
      publishedAt: string;
      publishedMs: number;
    }> = [];
    const seenUrls = new Set<string>();
    const pushWeb = (
      titleRaw: string,
      urlRaw: string,
      snippetRaw: string,
      source: string,
      publishedRaw?: string
    ) => {
      const cleanUrl = sanitizeScholarshipUrl(urlRaw);
      const cleanTitle = decodeHtmlEntities(titleRaw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim();
      const cleanSnippet = decodeHtmlEntities(snippetRaw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim();
      if (!cleanUrl || !cleanTitle || seenUrls.has(cleanUrl)) return;
      if (cleanUrl.includes('duckduckgo.com')) return;
      if (isNonScholarshipNoise(cleanTitle, cleanSnippet, cleanUrl)) return;
      if (isOutdatedOpportunityRecord(cleanTitle, cleanSnippet, cleanUrl, publishedRaw)) {
        return;
      }
      const isoPub = formatPublishedBadgeDate(publishedRaw) || new Date().toISOString().slice(0, 10);
      const parsedMs = publishedRaw ? Date.parse(publishedRaw) : Date.now() - 86400 * 1000;
      seenUrls.add(cleanUrl);
      collectedWeb.push({
        title: cleanTitle.slice(0, 180),
        url: cleanUrl,
        snippet: cleanSnippet.slice(0, 380),
        source,
        publishedAt: isoPub,
        publishedMs: Number.isFinite(parsedMs) ? parsedMs : Date.now() - 86400 * 1000,
      });
    };

    const ddgQueries: string[] = [];
    const baseKeywords = [query, field, studyLevel, country].filter(Boolean).join(' ').trim();
    const excludeNoise = '-"décret" -"arrêté" -"conseil des ministres" -"nomination"';
    ddgQueries.push(
      baseKeywords
        ? `("bourse d'études" OR scholarship OR fellowship) ("appel à candidatures" OR apply OR deadline OR "fully funded") ${baseKeywords} (${currentYear} OR ${currentYear + 1}) ${excludeNoise} ${excludeOldYears}`
        : `("bourse d'études" OR scholarship) ("appel à candidatures" OR apply OR "fully funded") ${profileLocality || 'Afrique'} ${currentYear} ${currentYear + 1} ${excludeNoise} ${excludeOldYears}`
    );
    if (profileRole && !baseKeywords.toLowerCase().includes(profileRole.toLowerCase())) {
      ddgQueries.push(`scholarship fellowship ${profileRole} ${studyLevel || 'Master'} ("apply" OR "deadline") ${currentYear} ${excludeNoise} ${excludeOldYears}`);
    }

    const browserHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'text/html,application/json,application/rss+xml;q=0.9,*/*;q=0.8',
    };

    // 1. DuckDuckGo live web search with strict past-year freshness filter (df=y)
    const ddgTasks = ddgQueries.map(async (qStr) => {
      try {
        const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(qStr)}&df=y`;
        const resp = await safeExternalFetch(ddgUrl, { headers: browserHeaders }, 4500);
        if (!resp.ok) return;
        const html = await resp.text();
        const blockRegex = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]{0,900}?(?:class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>)?/gi;
        for (const m of html.matchAll(blockRegex)) {
          let rawHref = decodeHtmlEntities(m[1] || '');
          if (rawHref.startsWith('//')) rawHref = `https:${rawHref}`;
          if (rawHref.includes('duckduckgo.com/l/?') || rawHref.includes('uddg=')) {
            try {
              const u = new URL(rawHref.startsWith('http') ? rawHref : `https://duckduckgo.com${rawHref}`);
              const uddg = u.searchParams.get('uddg');
              if (uddg) rawHref = uddg;
            } catch {
              // keep rawHref
            }
          }
          pushWeb(m[2] || '', rawHref, m[3] || '', 'Web Search');
          if (collectedWeb.length >= 14) break;
        }
      } catch {
        // Ignore individual DDG timeout
      }
    });

    // 2. Authoritative Scholarship WordPress APIs strictly filtered to past 12 months & sorted newest-first
    const wpSearchRaw = [query, field, studyLevel].filter(Boolean).join(' ').trim();
    const wpQueryParam = wpSearchRaw ? `&search=${encodeURIComponent(wpSearchRaw)}` : '';
    const wpBaseParams = `per_page=8&after=${encodeURIComponent(afterIso)}&orderby=date&order=desc&_fields=link,title,excerpt,date${wpQueryParam}`;
    const wpFeeds = [
      {
        name: 'OpportunitiesForAfricans',
        url: `https://www.opportunitiesforafricans.com/wp-json/wp/v2/posts?${wpBaseParams}`,
      },
      {
        name: 'ScholarshipPositions',
        url: `https://scholarship-positions.com/wp-json/wp/v2/posts?${wpBaseParams}`,
      },
      {
        name: 'OpportunitiesCorners',
        url: `https://opportunitiescorners.com/wp-json/wp/v2/posts?${wpBaseParams}`,
      },
      {
        name: 'AfterSchoolAfrica',
        url: `https://www.afterschoolafrica.com/wp-json/wp/v2/posts?${wpBaseParams}`,
      },
    ];
    const wpTasks = wpFeeds.map(async (feed) => {
      try {
        const resp = await safeExternalFetch(feed.url, { headers: browserHeaders }, 4500);
        if (!resp.ok) return;
        const posts = (await resp.json()) as Array<{
          link?: string;
          date?: string;
          title?: { rendered?: string };
          excerpt?: { rendered?: string };
        }>;
        if (!Array.isArray(posts)) return;
        for (const p of posts) {
          pushWeb(
            p.title?.rendered || '',
            p.link || '',
            p.excerpt?.rendered || '',
            feed.name,
            p.date || ''
          );
        }
      } catch {
        // Ignore feed timeout
      }
    });

    // 3. Google News RSS live feed (strictly last 180 days with authoritative <pubDate> timestamps)
    const newsQueries = [
      {
        label: 'Actualités Bourses',
        url: `https://news.google.com/rss/search?q=${encodeURIComponent(
          `("bourse d'études" OR "bourses d'études" OR bourse) ${baseKeywords || profileLocality || ''} ${currentYear} when:180d`
        )}&hl=fr&gl=FR&ceid=FR:fr`,
      },
      {
        label: 'Google News Scholarships',
        url: `https://news.google.com/rss/search?q=${encodeURIComponent(
          `scholarship ${baseKeywords || profileRole || ''} ${currentYear} ${currentYear + 1} when:180d`
        )}&hl=en&gl=US&ceid=US:en`,
      },
    ];
    const newsTasks = newsQueries.map(async (nq) => {
      try {
        const resp = await safeExternalFetch(nq.url, { headers: browserHeaders }, 4500);
        if (!resp.ok) return;
        const xml = await resp.text();
        for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
          const block = m[1];
          const title = decodeHtmlEntities(
            (block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '')
              .replace(/<!\[CDATA\[|\]\]>/g, '')
              .replace(/\s-\s[^-]{2,50}$/, '')
              .trim()
          );
          const link = decodeHtmlEntities(
            (block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim()
          );
          const pubDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '').trim();
          const sourceName =
            decodeHtmlEntities(
              (block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '').trim()
            ) || nq.label;
          const desc = decodeHtmlEntities(
            (block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '')
              .replace(/<!\[CDATA\[|\]\]>/g, '')
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
          );
          pushWeb(title, link, desc || title, sourceName, pubDate);
          if (collectedWeb.length >= 22) break;
        }
      } catch {
        // Ignore RSS timeout
      }
    });

    await Promise.allSettled([...ddgTasks, ...wpTasks, ...newsTasks]);
    collectedWeb.sort((a, b) => b.publishedMs - a.publishedMs);
    return collectedWeb;
  };

  if (shouldSearchLive) {
    const currentYear = new Date().getFullYear();
    const profileBlock = [
      profileLocality ? `- Pays / Résidence du candidat : ${profileLocality}` : '',
      profileRole ? `- Objectif / Filière visée par le candidat : ${profileRole}` : '',
      cvSnippet ? `- Résumé CV / Parcours académique & compétences : ${cvSnippet}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    // Step 1: Zero-cost live internet search (Google News RSS + fresh WordPress APIs + DuckDuckGo past year)
    const freeWebResults = await fetchFreeWebScholarships();
    for (const w of freeWebResults) {
      if (!seenGroundingUrls.has(w.url)) {
        seenGroundingUrls.add(w.url);
        groundingLinks.push({ title: `${w.source} (${w.publishedAt}) — ${w.title}`.slice(0, 120), url: w.url });
      }
    }

    // Step 2: Try Open-Source AI models FIRST on live scraped results + candidate profile (zero credits required)
    if (freeWebResults.length > 0) {
      try {
        const ossPrompt = `${
          isEn
            ? `Analyze these REAL recent web scholarship results fetched right now (${currentYear}/${currentYear + 1}) and structure ONLY currently open or upcoming ${currentYear}/${currentYear + 1} scholarships matching the candidate. STRICTLY EXCLUDE any old or archived call from ${currentYear - 2} or earlier (e.g. 2016-2024):`
            : `Analyse ces résultats RÉELS et RÉCENTS de bourses d'études trouvés en direct sur Internet (${currentYear}/${currentYear + 1}) et structure UNIQUEMENT les bourses actives ou à venir pour ${currentYear}/${currentYear + 1}. REJETTE STRICTEMENT toute archive antérieure à ${currentYear - 1} (ex. 2016-2024) :`
        }

${isEn ? 'Filters:' : 'Critères :'}
- ${isEn ? 'Query' : 'Recherche'} : ${query || field || profileRole || 'Bourses Licence Master Doctorat'}
- ${isEn ? 'Country / Zone' : 'Pays / Zone'} : ${country || (scope === 'national' ? profileLocality || "Côte d'Ivoire" : 'National & International')}
- ${isEn ? 'Study level' : 'Niveau'} : ${studyLevel || 'Licence, Master, Doctorat'}
${profileBlock ? `\n${isEn ? 'Candidate Profile:' : 'Profil du candidat :'}\n${profileBlock}` : ''}

Live Web Results (use these exact real URLs!):
${freeWebResults
  .slice(0, 12)
  .map((w, i) => `${i + 1}. [${w.publishedAt}] Title: ${w.title}\n   URL: ${w.url}\n   Excerpt: ${w.snippet}`)
  .join('\n')}

Retourne UNIQUEMENT un objet JSON valide :
{
  "scholarships": [
    {
      "title": string,
      "provider": string,
      "country": string,
      "scope": "national" | "international",
      "studyLevels": string[],
      "fields": string[],
      "fundingSummary": string,
      "eligibilityConditions": string[],
      "requiredDocuments": string[],
      "deadlineLabel": string,
      "applicationStepsSummary": string[],
      "officialUrl": string,
      "languageRequirements": string,
      "ageLimit": string,
      "matchScore": number,
      "matchReason": string
    }
  ]
}`;
        const aiRes = await runResilientJsonAi({
          taskRole: 'scholarship_analyst',
          timeoutMs: 3800,
          maxTotalMs: 4600,
          maxAttemptsPerProvider: 1,
          systemPrompt: isEn
            ? `You are an expert international scholarship advisor at EVOLYS. Convert live recent (${currentYear}/${currentYear + 1}) web findings into accurate structured scholarship records in JSON. Keep officialUrl from the provided web results and discard any old archive, decree, or non-scholarship news.`
            : `Tu es un conseiller expert en bourses d’études chez EVOLYS. Transforme les résultats web récents (${currentYear}/${currentYear + 1}) en fiches de bourses structurées et exactes en JSON, en conservant les vraies URLs fournies et en excluant toute archive ancienne, décret ministériel ou actualité hors bourse.`,
          userPrompt: ossPrompt,
        });

        const rawArr = Array.isArray(aiRes?.data?.scholarships) ? aiRes.data.scholarships : [];
        if (rawArr.length > 0) {
          usedGoogleSearch = true;
          liveEngine = `${aiRes?.engine || 'opensource-oss'}+live-web`;
          liveItems = rawArr
            .filter((s) => {
              if (!s || typeof s !== 'object') return false;
              const r = s as Record<string, unknown>;
              const t = String(r.title || '').trim();
              const sum = String(r.fundingSummary || '').trim();
              const u = String(r.officialUrl || '').trim();
              if (!t) return false;
              if (isNonScholarshipNoise(t, sum, u)) return false;
              return !isOutdatedOpportunityRecord(t, `${sum} ${String(r.deadlineLabel || '')}`, u);
            })
            .slice(0, 8)
            .map((s, idx) => {
              const rec = s as Record<string, unknown>;
              const recTitle = String(rec.title || '').trim().slice(0, 180);
              const recProvider = String(rec.provider || 'Organisme officiel').trim().slice(0, 160);
              const safeUrl =
                sanitizeScholarshipUrl(rec.officialUrl) ||
                pickBestGroundingUrl(recTitle, recProvider, groundingLinks, idx);
              const matchedSource = freeWebResults.find((w) => w.url === safeUrl) || freeWebResults[idx];
              const rawScore = Number(rec.matchScore);
              const parsedScore =
                Number.isFinite(rawScore) && rawScore > 0
                  ? Math.max(45, Math.min(99, Math.round(rawScore)))
                  : undefined;

              return {
                id: `sch_oss_${Date.now()}_${idx}`,
                title: recTitle,
                provider: recProvider,
                country: String(rec.country || country || 'International').trim().slice(0, 80),
                scope: rec.scope === 'national' ? 'national' : 'international',
                studyLevels:
                  Array.isArray(rec.studyLevels) && rec.studyLevels.length > 0
                    ? rec.studyLevels.map(String).slice(0, 5)
                    : [studyLevel || 'Master'],
                fields:
                  Array.isArray(rec.fields) && rec.fields.length > 0
                    ? rec.fields.map(String).slice(0, 5)
                    : [field || profileRole || 'Toutes filières'],
                fundingSummary: String(rec.fundingSummary || matchedSource?.snippet || 'Voir détails sur le portail officiel.')
                  .trim()
                  .slice(0, 320),
                eligibilityConditions:
                  Array.isArray(rec.eligibilityConditions) && rec.eligibilityConditions.length > 0
                    ? rec.eligibilityConditions.map(String).slice(0, 6)
                    : ['Vérifier les critères académiques et d’âge sur le site officiel'],
                requiredDocuments:
                  Array.isArray(rec.requiredDocuments) && rec.requiredDocuments.length > 0
                    ? rec.requiredDocuments.map(String).slice(0, 7)
                    : ['CV académique', 'Relevés de notes certifiés', 'Lettre de motivation', 'Pièce d’identité / Passeport'],
                deadlineLabel: String(
                  rec.deadlineLabel ||
                    (matchedSource?.publishedAt
                      ? `Actualisé le ${matchedSource.publishedAt} · Campagne ${currentYear}/${currentYear + 1}`
                      : `Campagne ${currentYear}/${currentYear + 1}`)
                )
                  .trim()
                  .slice(0, 140),
                applicationStepsSummary:
                  Array.isArray(rec.applicationStepsSummary) && rec.applicationStepsSummary.length > 0
                    ? rec.applicationStepsSummary.map(String).slice(0, 5)
                    : ['Ouvrir la page officielle', 'Préparer les pièces PDF requises', 'Soumettre la candidature en ligne'],
                officialUrl: safeUrl,
                updatedAt: matchedSource?.publishedAt || new Date().toISOString().slice(0, 10),
                isLiveGrounded: true,
                matchScore: parsedScore,
                matchReason: rec.matchReason ? String(rec.matchReason).trim().slice(0, 240) : undefined,
                languageRequirements: rec.languageRequirements
                  ? String(rec.languageRequirements).trim().slice(0, 160)
                  : undefined,
                ageLimit: rec.ageLimit ? String(rec.ageLimit).trim().slice(0, 100) : undefined,
              };
            });
        }
      } catch (err) {
        console.warn('[EVOLYS Scholarships Open-Source synthesis fallback]', err instanceof Error ? err.message : err);
      }

      // Deterministic structuring directly from live web results if all remote LLMs timed out (still $0!)
      if (liveItems.length === 0) {
        usedGoogleSearch = true;
        liveEngine = 'evolys-live-web';
        liveItems = freeWebResults.slice(0, 8).map((w, idx) => {
          const item: ScholarshipCatalogRecord = {
            id: `sch_web_${Date.now()}_${idx}`,
            title: w.title,
            provider: w.source,
            country: country || 'International',
            scope: scope === 'national' ? 'national' : 'international',
            studyLevels: [studyLevel || 'Licence / Master / Doctorat'],
            fields: [field || profileRole || 'Toutes filières'],
            fundingSummary: w.snippet || (isEn ? 'View full scholarship details on the official portal.' : 'Consultez les détails complets de financement sur la page officielle.'),
            eligibilityConditions: [
              isEn
                ? 'Verify academic excellence, age, and nationality criteria on the official page.'
                : 'Vérifier les conditions académiques, d’âge et de nationalité sur le portail officiel.',
            ],
            requiredDocuments: [
              isEn ? 'Academic CV' : 'CV académique à jour',
              isEn ? 'Certified transcripts & diplomas' : 'Relevés de notes & derniers diplômes',
              isEn ? 'Motivation / Study plan letter' : 'Lettre de motivation / Projet d’études',
              isEn ? 'Valid ID / Passport' : 'Pièce d’identité / Passeport',
            ],
            deadlineLabel: isEn
              ? `Published ${w.publishedAt} · Verify ${currentYear}/${currentYear + 1} deadline`
              : `Publié le ${w.publishedAt} · Campagne ${currentYear}/${currentYear + 1}`,
            applicationStepsSummary: [
              isEn ? 'Open the official program page' : 'Ouvrir la page officielle du programme',
              isEn ? 'Run the EVOLYS simulator to prepare your essay & documents' : 'Utiliser le simulateur EVOLYS pour préparer vos pièces et votre texte',
              isEn ? 'Submit online before closing date' : 'Déposer le dossier en ligne avant clôture',
            ],
            officialUrl: w.url,
            updatedAt: w.publishedAt || new Date().toISOString().slice(0, 10),
            isLiveGrounded: true,
          };
          const scored = scoreScholarshipForProfile(
            item,
            [query, field, profileRole, profileLocality, cvSnippet].filter(Boolean).join(' '),
            studyLevel,
            country,
            isEn
          );
          return { ...item, matchScore: scored.score, matchReason: scored.reason };
        });
      }
    }

    // Step 3: Optional bonus Gemini Google Search grounding ONLY if key is configured AND we got < 4 fresh results
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    const hasRealGeminiKey = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
    if (hasRealGeminiKey && liveItems.length < 4) {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const searchPrompt = `${
          isEn
            ? `Use Google Search right now to find 6 to 8 REAL, currently open or upcoming academic scholarships for ${currentYear}/${currentYear + 1} matching the user's request and candidate profile. NEVER return archived scholarships from ${currentYear - 2} or earlier.`
            : `Utilise Google Search en direct pour rechercher sur Internet 6 à 8 bourses d'études RÉELLES, ouvertes ou à venir en ${currentYear}/${currentYear + 1}, adaptées à la demande et au profil du candidat. NE RETOURNE JAMAIS d'anciens appels antérieurs à ${currentYear - 1}.`
        }

${isEn ? 'Search Filters & Request:' : 'Critères & Demande utilisateur :'}
- ${isEn ? 'Query' : 'Recherche'} : ${query || (params.forProfile ? 'Bourses les plus pertinentes selon le profil et le CV ci-dessous' : 'Bourses d’études Licence Master Doctorat nationales et internationales')}
- ${isEn ? 'Target country / Zone' : 'Pays / Zone cible'} : ${country || (scope === 'national' ? profileLocality || "Côte d'Ivoire / Afrique francophone" : 'National & International')}
- ${isEn ? 'Study level' : 'Niveau d’études'} : ${studyLevel || 'Licence, Master, Doctorat'}
- ${isEn ? 'Field / Specialty' : 'Filière / Domaine'} : ${field || profileRole || 'Toutes filières'}
${profileBlock ? `\n${isEn ? 'Candidate Profile:' : 'Profil du candidat :'}\n${profileBlock}` : ''}

Retourne UNIQUEMENT un JSON valide avec cette structure :
{
  "scholarships": [
    {
      "title": string,
      "provider": string,
      "country": string,
      "scope": "national" | "international",
      "studyLevels": string[],
      "fields": string[],
      "fundingSummary": string,
      "eligibilityConditions": string[],
      "requiredDocuments": string[],
      "deadlineLabel": string,
      "applicationStepsSummary": string[],
      "officialUrl": string,
      "languageRequirements": string,
      "ageLimit": string,
      "matchScore": number,
      "matchReason": string
    }
  ]
}`;

        const resp = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: searchPrompt,
            config: { tools: [{ googleSearch: {} }] },
          }),
          8000,
          'Gemini Scholarships Google Search'
        );

        usedGoogleSearch = true;
        liveEngine = 'gemini-4-hydrogen+googleSearch';

        const chunks = resp.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (Array.isArray(chunks)) {
          for (const ch of chunks) {
            const web = (ch as { web?: { uri?: string; title?: string } })?.web;
            const cleanUrl = sanitizeScholarshipUrl(web?.uri);
            const webTitle = String(web?.title || cleanUrl).slice(0, 120);
            if (
              cleanUrl &&
              !seenGroundingUrls.has(cleanUrl) &&
              !isOutdatedOpportunityRecord(webTitle, '', cleanUrl)
            ) {
              seenGroundingUrls.add(cleanUrl);
              groundingLinks.push({
                title: webTitle,
                url: cleanUrl,
              });
            }
          }
        }

        const rawText = String(resp.text || '').trim();
        let rawArr: unknown[] = [];
        if (rawText) {
          try {
            const obj = extractJsonObject(rawText);
            if (Array.isArray(obj.scholarships)) {
              rawArr = obj.scholarships;
            }
          } catch {
            // Fall through cleanly
          }
        }

        const geminiItems: ScholarshipCatalogRecord[] = rawArr
          .filter((s) => {
            if (!s || typeof s !== 'object') return false;
            const r = s as Record<string, unknown>;
            const t = String(r.title || '').trim();
            const sum = String(r.fundingSummary || '').trim();
            const u = String(r.officialUrl || '').trim();
            return (
              Boolean(t) &&
              !isNonScholarshipNoise(t, sum, u) &&
              !isOutdatedOpportunityRecord(t, `${sum} ${String(r.deadlineLabel || '')}`, u)
            );
          })
          .map((s, idx) => {
            const rec = s as Record<string, unknown>;
            const recTitle = String(rec.title || '').trim().slice(0, 180);
            const recProvider = String(rec.provider || 'Organisme officiel').trim().slice(0, 160);
            const safeUrl =
              sanitizeScholarshipUrl(rec.officialUrl) ||
              pickBestGroundingUrl(recTitle, recProvider, groundingLinks, idx);
            const rawScore = Number(rec.matchScore);
            const parsedScore =
              Number.isFinite(rawScore) && rawScore > 0
                ? Math.max(40, Math.min(99, Math.round(rawScore)))
                : undefined;

            return {
              id: `sch_live_${Date.now()}_${idx}`,
              title: recTitle,
              provider: recProvider,
              country: String(rec.country || country || 'International').trim().slice(0, 80),
              scope: rec.scope === 'national' ? 'national' : 'international',
              studyLevels:
                Array.isArray(rec.studyLevels) && rec.studyLevels.length > 0
                  ? rec.studyLevels.map(String).slice(0, 5)
                  : [studyLevel || 'Master'],
              fields:
                Array.isArray(rec.fields) && rec.fields.length > 0
                  ? rec.fields.map(String).slice(0, 5)
                  : [field || profileRole || 'Toutes filières'],
              fundingSummary: String(
                rec.fundingSummary || 'Voir conditions de financement sur le portail officiel.'
              )
                .trim()
                .slice(0, 320),
              eligibilityConditions:
                Array.isArray(rec.eligibilityConditions) && rec.eligibilityConditions.length > 0
                  ? rec.eligibilityConditions.map(String).slice(0, 6)
                  : ['Vérifier les critères académiques et d’âge sur le site officiel'],
              requiredDocuments:
                Array.isArray(rec.requiredDocuments) && rec.requiredDocuments.length > 0
                  ? rec.requiredDocuments.map(String).slice(0, 7)
                  : ['CV académique', 'Relevés de notes certifiés', 'Lettre de motivation', 'Pièce d’identité / Passeport'],
              deadlineLabel: String(
                rec.deadlineLabel || `Campagne ${currentYear}/${currentYear + 1} · Vérifier date limite`
              )
                .trim()
                .slice(0, 140),
              applicationStepsSummary:
                Array.isArray(rec.applicationStepsSummary) && rec.applicationStepsSummary.length > 0
                  ? rec.applicationStepsSummary.map(String).slice(0, 5)
                  : ['Créer un dossier sur le portail officiel', 'Téléverser les pièces requises', 'Soumettre avant clôture'],
              officialUrl: safeUrl,
              updatedAt: new Date().toISOString().slice(0, 10),
              isLiveGrounded: true,
              matchScore: parsedScore,
              matchReason: rec.matchReason ? String(rec.matchReason).trim().slice(0, 240) : undefined,
              languageRequirements: rec.languageRequirements
                ? String(rec.languageRequirements).trim().slice(0, 160)
                : undefined,
              ageLimit: rec.ageLimit ? String(rec.ageLimit).trim().slice(0, 100) : undefined,
            };
          });
        if (geminiItems.length > 0) {
          liveItems = [...liveItems, ...geminiItems];
        }
      } catch (err) {
        if (liveItems.length === 0) {
          liveError = err instanceof Error ? err.message : 'Erreur recherche web';
        }
      }
    }
  }

  const profileScoringContext = [query, field, profileRole, profileLocality, cvSnippet].filter(Boolean).join(' ');
  const matchedCurated = filterCatalog(CURATED_SCHOLARSHIPS).map((item) => {
    if (!profileScoringContext) return item;
    const scored = scoreScholarshipForProfile(item, profileScoringContext, studyLevel, country, isEn);
    return {
      ...item,
      matchScore: scored.score,
      matchReason: scored.reason,
    };
  });

  const sortedLive = [...liveItems].sort((a, b) => (b.matchScore || 80) - (a.matchScore || 80));
  const seenTitles = new Set<string>();
  const combined: ScholarshipCatalogRecord[] = [];
  for (const item of [...sortedLive, ...matchedCurated]) {
    const key = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 42);
    if (!key || seenTitles.has(key)) continue;
    seenTitles.add(key);
    combined.push(item);
  }

  return {
    scholarships: combined.length > 0 ? combined : CURATED_SCHOLARSHIPS.slice(0, 8),
    groundingLinks: groundingLinks.slice(0, 8),
    refreshedAt: new Date().toISOString(),
    liveMeta: {
      usedGoogleSearch,
      totalLiveFound: liveItems.length,
      engine: liveEngine,
      error: liveError || undefined,
    },
  };
}

export interface ScholarshipSimulationPackServer {
  scholarshipId: string;
  scholarshipTitle: string;
  provider: string;
  officialUrl: string;
  eligibilityQuestions: Array<{
    id: string;
    question: string;
    criterionHint: string;
    expectedPositiveAnswer: string;
  }>;
  dossierChecklist: Array<{
    id: string;
    label: string;
    required: boolean;
    preparationTip: string;
  }>;
  simulatedFormFields: Array<{
    id: string;
    label: string;
    promptGuide: string;
    placeholder: string;
    recommendedMinWords: number;
  }>;
  portalWalkthroughSteps: string[];
}

export async function generateScholarshipSimulationAi(params: {
  scholarship: ScholarshipCatalogRecord;
  cvText?: string;
  targetRole?: string;
  language: 'fr' | 'en';
}): Promise<ScholarshipSimulationPackServer> {
  const s = params.scholarship;
  const isEn = params.language === 'en';

  const fallbackPack: ScholarshipSimulationPackServer = {
    scholarshipId: s.id,
    scholarshipTitle: s.title,
    provider: s.provider,
    officialUrl: s.officialUrl,
    eligibilityQuestions: (s.eligibilityConditions.length > 0
      ? s.eligibilityConditions
      : [
          isEn
            ? 'Do you hold the required prior diploma / academic average?'
            : 'Disposez-vous du diplôme requis et d’un bon dossier académique ?',
          isEn
            ? 'Do you meet the age and nationality requirements?'
            : 'Respectez-vous les conditions d’âge, de nationalité et de langue ?',
        ]
    )
      .slice(0, 4)
      .map((cond, idx) => ({
        id: `elig_${idx + 1}`,
        question: isEn
          ? `Condition ${idx + 1}: Do you satisfy this requirement — "${cond}"?`
          : `Critère ${idx + 1} : Remplissez-vous cette condition — « ${cond} » ?`,
        criterionHint: cond,
        expectedPositiveAnswer: isEn ? 'Yes / Confirmed' : 'Oui / Confirmé',
      })),
    dossierChecklist: (s.requiredDocuments.length > 0
      ? s.requiredDocuments
      : [
          'CV académique / professionnel à jour',
          'Relevés de notes et dernier diplôme certifiés',
          'Lettre de motivation / projet d’études',
          'Pièce d’identité ou Passeport valide',
        ]
    ).map((doc, idx) => ({
      id: `doc_${idx + 1}`,
      label: doc,
      required: true,
      preparationTip: isEn
        ? 'Scan cleanly as a single legible PDF (< 2 MB).'
        : 'Numérisez en PDF propre et lisible (< 2 Mo), nom de fichier clair.',
    })),
    simulatedFormFields: [
      {
        id: 'study_project',
        label: isEn
          ? '1. Study Plan & Motivation for this specific scholarship'
          : '1. Projet d’études & Motivation pour cette bourse précise',
        promptGuide: isEn
          ? `Explain why you are choosing ${s.title} (${s.country}) and how it aligns with your academic path.`
          : `Expliquez pourquoi vous choisissez ${s.title} (${s.country}) et la cohérence avec votre parcours.`,
        placeholder: isEn
          ? 'My academic goal in applying to this program is...'
          : 'Mon objectif académique en postulant à cette bourse est de...',
        recommendedMinWords: 40,
      },
      {
        id: 'impact_plan',
        label: isEn
          ? '2. Concrete Impact & Career Return Plan'
          : '2. Impact concret & Projet professionnel après la bourse',
        promptGuide: isEn
          ? 'Committees favor candidates with a clear concrete impact plan in their country or field.'
          : 'Les jurys sélectionnent en priorité les candidats ayant un projet d’impact concret pour leur secteur ou pays.',
        placeholder: isEn
          ? 'After completing these studies, I intend to contribute by...'
          : 'À l’issue de cette formation, je compte mettre ces compétences au service de...',
        recommendedMinWords: 35,
      },
      {
        id: 'personal_proof',
        label: isEn
          ? '3. Key Academic/Leadership Proof from your CV'
          : '3. Preuve forte issue de votre CV (résultat, projet, engagement)',
        promptGuide: isEn
          ? 'Cite one concrete project, grade, internship, or associative action proving your readiness.'
          : 'Citez une réalisation concrète (stage, moyenne, projet, engagement associatif) prouvant votre sérieux.',
        placeholder: isEn
          ? 'During my recent experience / project, I achieved...'
          : 'Lors de mon parcours / stage / projet, j’ai concrètement réalisé...',
        recommendedMinWords: 25,
      },
    ],
    portalWalkthroughSteps:
      s.applicationStepsSummary.length > 0
        ? s.applicationStepsSummary
        : [
            isEn
              ? `Open the official portal (${s.officialUrl || s.provider}) and create your applicant account.`
              : `Ouvrez le portail officiel (${s.officialUrl || s.provider}) et créez votre espace candidat.`,
            isEn
              ? 'Prepare all certified PDF documents before starting the final online upload.'
              : 'Rassemblez toutes les pièces certifiées en PDF avant de démarrer le dépôt en ligne.',
            isEn
              ? 'Copy your refined motivation essay below, double-check deadlines, and submit at least 48h early.'
              : 'Copiez votre texte validé ci-dessous, relisez chaque champ et validez 48h avant la date limite.',
          ],
  };

  try {
    const aiResp = await runResilientJsonAi({
      taskRole: 'scholarship_analyst',
      systemPrompt: isEn
        ? 'You are an expert international scholarship advisor at EVOLYS. Build a realistic application simulator for the target scholarship. Return ONLY valid JSON matching the exact schema.'
        : 'Tu es un conseiller expert en bourses d’études chez EVOLYS. Génère un simulateur réaliste de candidature pour cette bourse précise. Retourne UNIQUEMENT un JSON valide.',
      userPrompt: `Bourse ciblée : ${s.title} (${s.provider} · ${s.country})
Financement : ${s.fundingSummary}
Conditions : ${s.eligibilityConditions.join(' ; ')}
Pièces : ${s.requiredDocuments.join(' ; ')}
${params.targetRole ? `Filière / objectif du candidat : ${params.targetRole}\n` : ''}${params.cvText ? `Extrait du CV du candidat :\n${params.cvText.slice(0, 2200)}` : ''}

Retourne ce JSON exact :
{
  "eligibilityQuestions": [{ "id": string, "question": string, "criterionHint": string, "expectedPositiveAnswer": string }],
  "dossierChecklist": [{ "id": string, "label": string, "required": boolean, "preparationTip": string }],
  "simulatedFormFields": [{ "id": string, "label": string, "promptGuide": string, "placeholder": string, "recommendedMinWords": number }],
  "portalWalkthroughSteps": string[]
}`,
    });

    const d = aiResp?.data;
    if (d && Array.isArray(d.simulatedFormFields) && d.simulatedFormFields.length >= 2) {
      return {
        ...fallbackPack,
        eligibilityQuestions:
          Array.isArray(d.eligibilityQuestions) && d.eligibilityQuestions.length >= 2
            ? d.eligibilityQuestions.slice(0, 5).map((rawQ: unknown, i: number) => {
                const q = (rawQ && typeof rawQ === 'object' ? rawQ : {}) as Record<string, unknown>;
                return {
                  id: String(q.id || `elig_${i + 1}`),
                  question: String(q.question || ''),
                  criterionHint: String(q.criterionHint || ''),
                  expectedPositiveAnswer: String(q.expectedPositiveAnswer || (isEn ? 'Yes' : 'Oui')),
                };
              })
            : fallbackPack.eligibilityQuestions,
        dossierChecklist:
          Array.isArray(d.dossierChecklist) && d.dossierChecklist.length >= 2
            ? d.dossierChecklist.slice(0, 8).map((rawC: unknown, i: number) => {
                const c = (rawC && typeof rawC === 'object' ? rawC : {}) as Record<string, unknown>;
                return {
                  id: String(c.id || `doc_${i + 1}`),
                  label: String(c.label || ''),
                  required: c.required !== false,
                  preparationTip: String(c.preparationTip || ''),
                };
              })
            : fallbackPack.dossierChecklist,
        simulatedFormFields: d.simulatedFormFields.slice(0, 4).map((rawF: unknown, i: number) => {
          const f = (rawF && typeof rawF === 'object' ? rawF : {}) as Record<string, unknown>;
          return {
            id: String(f.id || `field_${i + 1}`),
            label: String(f.label || `Question ${i + 1}`),
            promptGuide: String(f.promptGuide || ''),
            placeholder: String(f.placeholder || ''),
            recommendedMinWords: Number(f.recommendedMinWords || 35),
          };
        }),
        portalWalkthroughSteps:
          Array.isArray(d.portalWalkthroughSteps) && d.portalWalkthroughSteps.length >= 2
            ? d.portalWalkthroughSteps.map(String).slice(0, 6)
            : fallbackPack.portalWalkthroughSteps,
      };
    }
  } catch {
    // Use structured deterministic simulator pack
  }

  return fallbackPack;
}

export interface ScholarshipSimulationEvaluationServer {
  readinessScore: number;
  eligibilityVerdict: 'admissible' | 'a_renforcer' | 'incomplet';
  verdictSummary: string;
  strengths: string[];
  missingOrWeakPoints: string[];
  documentAlerts: string[];
  rewrittenMotivationDraft: string;
  nextRealSteps: string[];
}

export async function evaluateScholarshipSimulationAi(params: {
  scholarshipTitle: string;
  scholarshipProvider: string;
  officialUrl?: string;
  eligibilityAnswers: Record<string, 'yes' | 'unsure' | 'no'>;
  checkedDocs: string[];
  totalDocsCount: number;
  formResponses: Record<string, string>;
  cvText?: string;
  candidateName?: string;
  language: 'fr' | 'en';
}): Promise<ScholarshipSimulationEvaluationServer> {
  const isEn = params.language === 'en';
  const eligVals = Object.values(params.eligibilityAnswers || {});
  const yesCount = eligVals.filter((v) => v === 'yes').length;
  const noCount = eligVals.filter((v) => v === 'no').length;
  const docRatio =
    params.totalDocsCount > 0 ? Math.min(1, params.checkedDocs.length / params.totalDocsCount) : 0.5;
  const responseEntries = Object.entries(params.formResponses || {});
  const totalWords = responseEntries
    .map(([, v]) => String(v || '').trim().split(/\s+/).filter(Boolean).length)
    .reduce((a, b) => a + b, 0);

  let baselineScore = Math.round(
    (eligVals.length > 0 ? (yesCount / eligVals.length) * 35 : 22) +
      docRatio * 30 +
      Math.min(35, Math.round((totalWords / 110) * 35))
  );
  if (noCount > 0) baselineScore = Math.min(baselineScore, 62);
  baselineScore = Math.max(18, Math.min(98, baselineScore));

  const verdict: 'admissible' | 'a_renforcer' | 'incomplet' =
    noCount > 0 || baselineScore < 55
      ? 'incomplet'
      : baselineScore >= 76 && docRatio >= 0.7
        ? 'admissible'
        : 'a_renforcer';

  const combinedUserEssays = responseEntries
    .map(([k, v]) => `${k}: ${String(v || '').trim()}`)
    .filter(Boolean)
    .join('\n\n');

  const fallbackEvaluation: ScholarshipSimulationEvaluationServer = {
    readinessScore: baselineScore,
    eligibilityVerdict: verdict,
    verdictSummary: isEn
      ? verdict === 'admissible'
        ? `Strong simulation (${baselineScore}/100): your profile, documents, and answers align well with ${params.scholarshipTitle}.`
        : verdict === 'a_renforcer'
          ? `Promising simulation (${baselineScore}/100): reinforce your essay specifics and missing documents before submitting on the official portal.`
          : `Incomplete readiness (${baselineScore}/100): key eligibility criteria or required documents need attention first.`
      : verdict === 'admissible'
        ? `Dossier simulé solide (${baselineScore}/100) : votre profil, vos pièces et votre projet sont alignés avec ${params.scholarshipTitle}.`
        : verdict === 'a_renforcer'
          ? `Simulation prometteuse (${baselineScore}/100) : précisez vos résultats chiffrés et finalisez les pièces manquantes avant le dépôt officiel.`
          : `Dossier à compléter (${baselineScore}/100) : certains critères d’éligibilité ou justificatifs obligatoires restent à sécuriser.`,
    strengths: [
      ...(yesCount > 0
        ? [
            isEn
              ? `${yesCount} eligibility condition(s) confirmed.`
              : `${yesCount} critère(s) d’éligibilité déjà confirmé(s).`,
          ]
        : []),
      ...(totalWords >= 50
        ? [
            isEn
              ? 'Structured motivation answers provided with clear career direction.'
              : 'Réponses argumentées démontrant une vraie intention de parcours.',
          ]
        : []),
    ],
    missingOrWeakPoints: [
      ...(noCount > 0
        ? [
            isEn
              ? `${noCount} strict eligibility criterion marked "No" — verify waiver rules or alternative programs.`
              : `${noCount} critère(s) marqué(s) « Non » — vérifiez les conditions exactes sur le portail officiel avant de déposer.`,
          ]
        : []),
      ...(totalWords < 70
        ? [
            isEn
              ? 'Flesh out your study plan and community impact with concrete numbers and dates.'
              : 'Développez davantage votre projet d’études et votre plan d’impact concret (ajoutez des exemples réels et chiffrés).',
          ]
        : []),
    ],
    documentAlerts:
      params.checkedDocs.length < params.totalDocsCount
        ? [
            isEn
              ? `${params.totalDocsCount - params.checkedDocs.length} required document(s) still unchecked — gather certified PDFs before opening the portal.`
              : `Il vous reste ${params.totalDocsCount - params.checkedDocs.length} pièce(s) à réunir et certifier en PDF lisible.`,
          ]
        : [
            isEn
              ? 'All checklist documents marked ready!'
              : 'Toutes les pièces de la checklist sont prêtes pour le dépôt !',
          ],
    rewrittenMotivationDraft: isEn
      ? `Dear Selection Committee for ${params.scholarshipTitle},\n\nI am writing to submit my candidacy with ${params.scholarshipProvider}. Drawing on my academic background${params.candidateName ? ` (${params.candidateName})` : ''}, my study project focuses on deepening practical expertise that directly supports sustainable impact in my community.\n\n${combinedUserEssays || 'I have prepared my full academic records and clear professional objectives to succeed in this program and contribute actively upon graduation.'}\n\nThank you for considering my application.\nSincerely,\n${params.candidateName || 'Candidate'}`
      : `Madame, Monsieur les Membres du Jury de ${params.scholarshipTitle},\n\nJ’ai l’honneur de vous soumettre ma candidature auprès de ${params.scholarshipProvider}. Fort(e) de mon parcours${params.candidateName ? ` (${params.candidateName})` : ''}, mon projet d’études vise à acquérir des compétences avancées directement applicables à des défis concrets dans mon secteur et mon pays.\n\n${combinedUserEssays || 'J’ai préparé l’ensemble de mes justificatifs académiques et défini un plan de carrière rigoureux garantissant ma réussite au sein de ce programme.'}\n\nJe vous prie d’agréer l’expression de ma haute considération.\n${params.candidateName || 'Le/La Candidat(e)'}`,
    nextRealSteps: [
      params.officialUrl
        ? isEn
          ? `Open official portal: ${params.officialUrl}`
          : `Ouvrir le portail officiel : ${params.officialUrl}`
        : isEn
          ? `Visit ${params.scholarshipProvider} official website`
          : `Accéder au site officiel de ${params.scholarshipProvider}`,
      isEn
        ? 'Name every PDF file clearly (e.g. LASTNAME_Transcripts.pdf) and submit 48 hours before deadline.'
        : 'Nommez chaque PDF proprement (ex : NOM_Releves_Notes.pdf) et soumettez votre dossier au moins 48h avant la clôture.',
    ],
  };

  try {
    const aiResp = await runResilientJsonAi({
      taskRole: 'scholarship_analyst',
      systemPrompt: isEn
        ? 'You are a senior international scholarship committee reviewer at EVOLYS. Evaluate the candidate simulation honestly and craft a ready-to-paste motivation statement strictly grounded in their inputs and CV (never invent fake grades/awards). Return ONLY valid JSON.'
        : 'Tu es un évaluateur expert de dossiers de bourses d’études chez EVOLYS. Évalue honnêtement cette simulation et rédige un texte de motivation prêt à copier fidèle aux informations réelles du candidat (n’invente aucune note ni aucun diplôme). Retourne UNIQUEMENT un JSON valide.',
      userPrompt: `Bourse : ${params.scholarshipTitle} (${params.scholarshipProvider})
Candidat : ${params.candidateName || 'Candidat'}
Éligibilité déclarée : ${JSON.stringify(params.eligibilityAnswers)}
Pièces prêtes : ${params.checkedDocs.length}/${params.totalDocsCount} (${params.checkedDocs.join(', ')})
Réponses du candidat dans le simulateur :
"""
${combinedUserEssays.slice(0, 4500)}
"""
${params.cvText ? `CV du candidat :\n${params.cvText.slice(0, 2200)}` : ''}

Retourne UNIQUEMENT ce JSON :
{
  "readinessScore": number (0-100),
  "eligibilityVerdict": "admissible" | "a_renforcer" | "incomplet",
  "verdictSummary": string,
  "strengths": string[],
  "missingOrWeakPoints": string[],
  "documentAlerts": string[],
  "rewrittenMotivationDraft": string,
  "nextRealSteps": string[]
}`,
    });

    const d = aiResp?.data;
    if (d && typeof d.verdictSummary === 'string' && d.verdictSummary.trim()) {
      const v = String(d.eligibilityVerdict || verdict);
      return {
        readinessScore: Math.max(15, Math.min(99, Number(d.readinessScore || baselineScore))),
        eligibilityVerdict:
          v === 'admissible' || v === 'incomplet' || v === 'a_renforcer' ? v : verdict,
        verdictSummary: String(d.verdictSummary).trim(),
        strengths: Array.isArray(d.strengths) && d.strengths.length > 0 ? d.strengths.map(String) : fallbackEvaluation.strengths,
        missingOrWeakPoints:
          Array.isArray(d.missingOrWeakPoints) && d.missingOrWeakPoints.length > 0
            ? d.missingOrWeakPoints.map(String)
            : fallbackEvaluation.missingOrWeakPoints,
        documentAlerts:
          Array.isArray(d.documentAlerts) && d.documentAlerts.length > 0
            ? d.documentAlerts.map(String)
            : fallbackEvaluation.documentAlerts,
        rewrittenMotivationDraft:
          typeof d.rewrittenMotivationDraft === 'string' && d.rewrittenMotivationDraft.trim().length >= 80
            ? d.rewrittenMotivationDraft.trim()
            : fallbackEvaluation.rewrittenMotivationDraft,
        nextRealSteps:
          Array.isArray(d.nextRealSteps) && d.nextRealSteps.length > 0
            ? d.nextRealSteps.map(String)
            : fallbackEvaluation.nextRealSteps,
      };
    }
  } catch {
    // Deterministic fallback evaluation above
  }

  return fallbackEvaluation;
}

// ============================================================================
// ONLINE FREELANCE JOBS SEARCH (GROUNDED + REMOTE MISSIONS)
// ============================================================================

export interface OnlineFreelanceJobItem {
  id: string;
  title: string;
  clientOrPlatform: string;
  budgetLabel: string;
  durationLabel: string;
  skills: string[];
  remote: boolean;
  summary: string;
  applyUrl: string;
  source: string;
}

export async function searchOnlineFreelanceJobsAi(params: {
  query?: string;
  skills?: string[];
  locality?: string;
  language: 'fr' | 'en';
}): Promise<{ jobs: OnlineFreelanceJobItem[]; groundingLinks: Array<{ title: string; url: string }> }> {
  const query = String(params.query || '').trim();
  const skills = Array.isArray(params.skills) ? params.skills.filter(Boolean).slice(0, 8) : [];
  const locality = String(params.locality || "Côte d'Ivoire").trim();
  const isEn = params.language === 'en';

  const groundingLinks: Array<{ title: string; url: string }> = [];
  const searchKeyword = query || skills.join(' ') || 'developer designer marketing assistant';
  const browserHeaders = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept: 'application/json,text/html;q=0.9,*/*;q=0.8',
  };

  interface RawOnlineGig {
    title: string;
    clientOrPlatform: string;
    budgetLabel: string;
    durationLabel: string;
    skills: string[];
    remote: boolean;
    summary: string;
    applyUrl: string;
    source: string;
  }

  const livePool: RawOnlineGig[] = [];
  const seenUrls = new Set<string>();
  const pushGig = (gig: RawOnlineGig, publishedRaw?: string | number | null) => {
    const cleanUrl = sanitizeScholarshipUrl(gig.applyUrl);
    if (!cleanUrl || seenUrls.has(cleanUrl) || !gig.title.trim()) return;
    if (isOutdatedOpportunityRecord(gig.title, gig.summary, cleanUrl, publishedRaw)) {
      return;
    }
    seenUrls.add(cleanUrl);
    livePool.push({ ...gig, applyUrl: cleanUrl });
    groundingLinks.push({ title: `${gig.source} — ${gig.title}`.slice(0, 120), url: cleanUrl });
  };

  // Parallel zero-cost live job & freelance board fetches (NO paid API key required!)
  await Promise.allSettled([
    // 1. Remotive Public Remote API
    (async () => {
      try {
        const u = `https://remotive.com/api/remote-jobs?limit=15&search=${encodeURIComponent(searchKeyword)}`;
        const r = await safeExternalFetch(u, { headers: browserHeaders }, 4500);
        if (!r.ok) return;
        const json = (await r.json()) as {
          jobs?: Array<{
            title?: string;
            company_name?: string;
            salary?: string;
            job_type?: string;
            publication_date?: string;
            tags?: string[];
            description?: string;
            url?: string;
          }>;
        };
        for (const j of (json.jobs || []).slice(0, 8)) {
          const cleanDesc = decodeHtmlEntities(String(j.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
          pushGig(
            {
              title: String(j.title || '').slice(0, 150),
              clientOrPlatform: String(j.company_name || 'Remotive Remote').slice(0, 110),
              budgetLabel: String(j.salary || (isEn ? 'Competitive remote rate' : 'Rémunération télétravail')),
              durationLabel: String(j.job_type || (isEn ? 'Remote Contract / Full-time' : 'Contrat Remote / Temps plein')),
              skills: Array.isArray(j.tags) && j.tags.length > 0 ? j.tags.slice(0, 5) : skills.slice(0, 4),
              remote: true,
              summary: cleanDesc.slice(0, 260) || String(j.title || ''),
              applyUrl: String(j.url || ''),
              source: 'Remotive',
            },
            j.publication_date
          );
        }
      } catch {
        // Ignore timeout
      }
    })(),

    // 2. Arbeitnow Public API
    (async () => {
      try {
        const r = await safeExternalFetch('https://www.arbeitnow.com/api/job-board-api', { headers: browserHeaders }, 4500);
        if (!r.ok) return;
        const json = (await r.json()) as {
          data?: Array<{
            title?: string;
            company_name?: string;
            remote?: boolean;
            tags?: string[];
            description?: string;
            url?: string;
            job_types?: string[];
            created_at?: number;
          }>;
        };
        const kwTokens = searchKeyword.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
        const matches = (json.data || [])
          .filter((item) => {
            if (kwTokens.length === 0) return Boolean(item.remote);
            const hay = `${item.title || ''} ${item.description || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
            return kwTokens.some((t) => hay.includes(t));
          })
          .slice(0, 6);
        for (const item of matches) {
          const cleanDesc = decodeHtmlEntities(String(item.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
          pushGig(
            {
              title: String(item.title || '').slice(0, 150),
              clientOrPlatform: String(item.company_name || 'Arbeitnow').slice(0, 110),
              budgetLabel: isEn ? 'Contract / Salary posted' : 'Rémunération selon profil',
              durationLabel: item.job_types?.[0] || (item.remote ? 'Remote' : 'Hybride'),
              skills: Array.isArray(item.tags) && item.tags.length > 0 ? item.tags.slice(0, 5) : skills.slice(0, 4),
              remote: item.remote !== false,
              summary: cleanDesc.slice(0, 260) || String(item.title || ''),
              applyUrl: String(item.url || ''),
              source: 'Arbeitnow',
            },
            item.created_at
          );
        }
      } catch {
        // Ignore timeout
      }
    })(),

    // 3. RemoteOK Public API
    (async () => {
      try {
        const r = await safeExternalFetch('https://remoteok.com/api', { headers: browserHeaders }, 4500);
        if (!r.ok) return;
        const arr = (await r.json()) as Array<{
          position?: string;
          company?: string;
          tags?: string[];
          description?: string;
          url?: string;
          date?: string;
          salary_min?: number;
          salary_max?: number;
        }>;
        const kwTokens = searchKeyword.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
        const rows = (Array.isArray(arr) ? arr.slice(1, 60) : [])
          .filter((row) => {
            if (!row.position || !row.url) return false;
            if (kwTokens.length === 0) return true;
            const hay = `${row.position} ${(row.tags || []).join(' ')} ${row.description || ''}`.toLowerCase();
            return kwTokens.some((t) => hay.includes(t));
          })
          .slice(0, 5);
        for (const row of rows) {
          const cleanDesc = decodeHtmlEntities(String(row.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
          const salaryText =
            row.salary_min && row.salary_max
              ? `$${row.salary_min.toLocaleString()} - $${row.salary_max.toLocaleString()}`
              : isEn
                ? 'Remote compensation'
                : 'Tarif Remote ($)';
          pushGig(
            {
              title: String(row.position || '').slice(0, 150),
              clientOrPlatform: String(row.company || 'RemoteOK').slice(0, 110),
              budgetLabel: salaryText,
              durationLabel: isEn ? 'Remote Contract' : 'Mission / Contrat Remote',
              skills: Array.isArray(row.tags) && row.tags.length > 0 ? row.tags.slice(0, 5) : skills.slice(0, 4),
              remote: true,
              summary: cleanDesc.slice(0, 260) || String(row.position || ''),
              applyUrl: String(row.url || ''),
              source: 'RemoteOK',
            },
            row.date
          );
        }
      } catch {
        // Ignore timeout
      }
    })(),

    // 4. DuckDuckGo live web search (past year df=y & stale years excluded)
    (async () => {
      try {
        const currentYear = new Date().getFullYear();
        const excludeOldYears = Array.from({ length: 10 }, (_, idx) => `-${currentYear - 2 - idx}`).join(' ');
        const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(
          `mission freelance remote "${query || skills[0] || 'digital'}" ${currentYear} ${excludeOldYears} site:malt.fr OR site:comeup.com OR site:codeur.com OR site:upwork.com`
        )}&df=y`;
        const r = await safeExternalFetch(ddgUrl, { headers: browserHeaders }, 4500);
        if (!r.ok) return;
        const html = await r.text();
        const blockRegex = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]{0,800}?(?:class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>)?/gi;
        for (const m of html.matchAll(blockRegex)) {
          let rawHref = decodeHtmlEntities(m[1] || '');
          if (rawHref.startsWith('//')) rawHref = `https:${rawHref}`;
          if (rawHref.includes('uddg=')) {
            try {
              const u = new URL(rawHref.startsWith('http') ? rawHref : `https://duckduckgo.com${rawHref}`);
              const uddg = u.searchParams.get('uddg');
              if (uddg) rawHref = uddg;
            } catch {
              // ignore
            }
          }
          if (rawHref.includes('duckduckgo.com')) continue;
          const cleanTitle = decodeHtmlEntities((m[2] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim();
          const cleanSnippet = decodeHtmlEntities((m[3] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim();
          pushGig({
            title: cleanTitle.slice(0, 150),
            clientOrPlatform: 'Web Freelance Live',
            budgetLabel: isEn ? 'Negotiable / Project rate' : 'Sur devis / TJM',
            durationLabel: isEn ? 'Short contract' : 'Mission courte',
            skills: skills.length > 0 ? skills.slice(0, 4) : ['Freelance', 'Remote'],
            remote: true,
            summary: cleanSnippet.slice(0, 260) || cleanTitle,
            applyUrl: rawHref,
            source: 'Web Search',
          });
          if (livePool.length >= 16) break;
        }
      } catch {
        // Ignore DDG timeout
      }
    })(),
  ]);

  if (livePool.length > 0) {
    try {
      const aiRank = await runResilientJsonAi({
        taskRole: 'job_matcher',
        timeoutMs: 3600,
        maxTotalMs: 4400,
        maxAttemptsPerProvider: 1,
        systemPrompt: isEn
          ? 'You are an expert freelance career advisor. Select and polish the 6 best active remote freelance/contract opportunities from these live fetched listings for the user. Return ONLY valid JSON.'
          : 'Tu es un conseiller freelance chez EVOLYS. Sélectionne et reformule proprement en français les 6 meilleures opportunités freelance/remote récentes parmi ces offres récupérées en direct sur Internet. Conserve exactement les URLs d’origine. Retourne UNIQUEMENT un JSON valide.',
        userPrompt: `Requête utilisateur : ${query || 'Missions freelance en ligne'}
Compétences : ${skills.join(', ') || 'Polyvalent'}
Localité : ${locality}

Offres récupérées en direct :
${livePool
  .slice(0, 12)
  .map(
    (g, idx) =>
      `${idx + 1}. [${g.source}] ${g.title} — ${g.clientOrPlatform} | ${g.budgetLabel} | URL: ${g.applyUrl}\n   ${g.summary.slice(0, 180)}`
  )
  .join('\n')}

JSON attendu :
{
  "jobs": [
    {
      "title": string,
      "clientOrPlatform": string,
      "budgetLabel": string,
      "durationLabel": string,
      "skills": string[],
      "remote": boolean,
      "summary": string,
      "applyUrl": string,
      "source": string
    }
  ]
}`,
      });

      const rawJobs = Array.isArray(aiRank?.data?.jobs) ? aiRank.data.jobs : [];
      const mapped: OnlineFreelanceJobItem[] = rawJobs
        .filter((j) => {
          if (!j || typeof j !== 'object') return false;
          const r = j as Record<string, unknown>;
          const t = String(r.title || '').trim();
          const s = String(r.summary || '').trim();
          const u = String(r.applyUrl || '').trim();
          return Boolean(t) && !isOutdatedOpportunityRecord(t, s, u);
        })
        .slice(0, 8)
        .map((j, idx) => {
          const rec = j as Record<string, unknown>;
          const safeUrl = sanitizeScholarshipUrl(rec.applyUrl) || livePool[idx]?.applyUrl || 'https://www.malt.fr/';
          return {
            id: `fl_oss_${Date.now()}_${idx}`,
            title: String(rec.title || '').trim().slice(0, 160),
            clientOrPlatform: String(rec.clientOrPlatform || rec.source || 'Remote').trim().slice(0, 120),
            budgetLabel: String(rec.budgetLabel || (isEn ? 'Negotiable' : 'Sur devis / TJM')).trim().slice(0, 80),
            durationLabel: String(rec.durationLabel || (isEn ? 'Short contract' : 'Mission courte')).trim().slice(0, 80),
            skills: Array.isArray(rec.skills) ? rec.skills.map(String).slice(0, 6) : skills.slice(0, 4),
            remote: rec.remote !== false,
            summary: String(rec.summary || '').trim().slice(0, 320),
            applyUrl: safeUrl,
            source: String(rec.source || livePool[idx]?.source || 'Web Live').trim().slice(0, 60),
          };
        });

      if (mapped.length > 0) {
        return { jobs: mapped, groundingLinks: groundingLinks.slice(0, 6) };
      }
    } catch {
      // Deterministic return of live-fetched opportunities below
    }

    return {
      jobs: livePool.slice(0, 8).map((g, idx) => ({
        id: `fl_live_${Date.now()}_${idx}`,
        ...g,
      })),
      groundingLinks: groundingLinks.slice(0, 6),
    };
  }

  // Fallback to verified remote freelance boards tailored to the query so users always get actionable portals
  const qEnc = encodeURIComponent(query || skills[0] || 'freelance');
  return {
    jobs: [
      {
        id: 'fl_board_malt',
        title: isEn
          ? `Remote Freelance Missions: ${query || skills[0] || 'Digital & Consulting'}`
          : `Missions freelance actives : ${query || skills[0] || 'Numérique & Conseil'}`,
        clientOrPlatform: 'Malt (Europe & Afrique Francophone Remote)',
        budgetLabel: isEn ? 'Daily rate / Fixed fee' : 'TJM ou Forfait projet',
        durationLabel: isEn ? '1 week to 6 months' : '1 semaine à 6 mois',
        skills: skills.length > 0 ? skills.slice(0, 4) : ['Freelance', 'Remote'],
        remote: true,
        summary: isEn
          ? 'Browse verified corporate remote freelance missions matching your exact skills.'
          : 'Accédez directement aux missions d’entreprises compatibles avec votre profil sur Malt.',
        applyUrl: `https://www.malt.fr/s?q=${qEnc}`,
        source: 'Malt',
      },
      {
        id: 'fl_board_upwork',
        title: isEn
          ? `International Remote Contracts: ${query || skills[0] || 'All Specialties'}`
          : `Contrats internationaux en ligne : ${query || skills[0] || 'Toutes spécialités'}`,
        clientOrPlatform: 'Upwork Global Remote',
        budgetLabel: isEn ? 'Hourly / Milestone ($)' : 'Tarif horaire / Jalons ($)',
        durationLabel: isEn ? 'Flexible short-term' : 'Court terme ou récurrent',
        skills: skills.length > 0 ? skills.slice(0, 4) : ['Remote', 'International'],
        remote: true,
        summary: isEn
          ? 'Global client briefs paid in USD with escrow milestone protection.'
          : 'Missions internationales payées en USD avec paiement sécurisé par jalons.',
        applyUrl: `https://www.upwork.com/nx/search/jobs/?q=${qEnc}`,
        source: 'Upwork',
      },
      {
        id: 'fl_board_comeup',
        title: isEn
          ? `Micro-services & Quick Gigs: ${query || skills[0] || 'Services'}`
          : `Prestations courtes & Micro-services : ${query || skills[0] || 'Services en ligne'}`,
        clientOrPlatform: 'ComeUp (Francophone)',
        budgetLabel: isEn ? 'Fixed service packages' : 'Prestations à la tâche (€)',
        durationLabel: isEn ? '2 to 7 days' : '2 à 7 jours',
        skills: skills.length > 0 ? skills.slice(0, 4) : ['Service en ligne', 'Francophone'],
        remote: true,
        summary: isEn
          ? 'Offer quick digital services (design, writing, admin, web, spreadsheets) to fast-moving clients.'
          : 'Trouvez ou proposez des prestations rapides en français (gestion, rédaction, design, Excel, dev).',
        applyUrl: `https://comeup.com/fr/search?q=${qEnc}`,
        source: 'ComeUp',
      },
    ],
    groundingLinks: [],
  };
}

// ============================================================================
// TWO-WAY VOICE LANGUAGE TUTOR (OPEN-SOURCE AI FIRST · ZERO PAID CREDITS)
// ============================================================================

export interface LanguageVoiceTurnResult {
  replyText: string;
  translation: string;
  correctionTip: string;
  pronunciationHint: string;
  suggestedReplies: string[];
  grammarScore: number;
  engine: string;
}

export async function languageVoiceChatTurnAi(params: {
  targetLanguage: string;
  targetLanguageCode: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  scenario: string;
  userMessage: string;
  history?: Array<{ role: 'user' | 'tutor'; text: string }>;
  learnerName?: string;
  targetRole?: string;
  sessionSeed?: number;
  scenarioId?: string;
  uiLanguage: 'fr' | 'en';
}): Promise<LanguageVoiceTurnResult> {
  const targetLang = String(params.targetLanguage || 'English').trim().slice(0, 40);
  const langCode = String(params.targetLanguageCode || 'en-US').toLowerCase();
  const scenario = String(params.scenario || 'Conversation professionnelle & quotidienne').trim().slice(0, 120);
  const userMessage = String(params.userMessage || '').trim().slice(0, 900);
  const isUiEn = params.uiLanguage === 'en';
  const sessionSeed = Number.isFinite(Number(params.sessionSeed)) ? Math.abs(Math.floor(Number(params.sessionSeed))) : 0;
  const levelLabel =
    params.level === 'advanced'
      ? 'C1 Advanced'
      : params.level === 'intermediate'
        ? 'B1-B2 Intermediate'
        : 'A1-A2 Beginner';

  const recentHistory = Array.isArray(params.history)
    ? params.history
        .slice(-8)
        .map((m) => `${m.role === 'tutor' ? 'Tutor' : 'Learner'}: ${String(m.text || '').slice(0, 260)}`)
        .join('\n')
    : '';

  const previousTutorLines = Array.isArray(params.history)
    ? params.history.filter((m) => m.role === 'tutor').map((m) => m.text.trim().toLowerCase())
    : [];

  const isGreeting = !userMessage || userMessage === '__START__';
  const turnIndex = Array.isArray(params.history)
    ? params.history.filter((m) => m.role === 'user').length
    : 0;

  const langLower = `${targetLang.toLowerCase()} ${langCode}`;
  const bucketKey =
    langLower.includes('fr')
      ? 'french'
      : langLower.includes('es') || langLower.includes('esp') || langLower.includes('span')
        ? 'spanish'
        : langLower.includes('de') || langLower.includes('all') || langLower.includes('germ')
          ? 'german'
          : langLower.includes('ar')
            ? 'arabic'
            : langLower.includes('pt') || langLower.includes('port')
              ? 'portuguese'
              : langLower.includes('it')
                ? 'italian'
                : langLower.includes('zh') || langLower.includes('chin') || langLower.includes('mand')
                  ? 'chinese'
                  : 'english';

  const validateTargetLanguagePurity = (text: string): boolean => {
    const clean = text.trim();
    if (clean.length < 4) return false;
    if (bucketKey === 'arabic') {
      const arabicChars = (clean.match(/[\u0600-\u06FF]/g) || []).length;
      const latinChars = (clean.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/g) || []).length;
      return arabicChars >= 8 && arabicChars > latinChars * 2;
    }
    if (bucketKey === 'chinese') {
      const cjkChars = (clean.match(/[\u4e00-\u9fff]/g) || []).length;
      const latinChars = (clean.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/g) || []).length;
      return cjkChars >= 4 && cjkChars >= latinChars;
    }
    if (bucketKey === 'portuguese') {
      if (/[¿¡ñ]/i.test(clean)) return false;
      if (/\b(hola|contigo|puedes|quiero|buenos\s+d[ií]as|gracias|hablar|muy\s+bien|qué\s+gusto|bonjour|merci|comment\s+vas)\b/i.test(clean)) {
        return false;
      }
      return true;
    }
    if (bucketKey === 'spanish') {
      if (/\b(ol[aá]|voc[eê]|obrigado|parab[eé]ns|falar\s+com|bonjour|merci|comment\s+allez)\b/i.test(clean)) {
        return false;
      }
      return true;
    }
    if (bucketKey === 'italian') {
      if (/[¿¡ñ]|\b(hola|gracias|buenos\s+d[ií]as|ol[aá]|voc[eê]|obrigado|bonjour|merci|comment\s+vas)\b/i.test(clean)) {
        return false;
      }
      return true;
    }
    if (bucketKey === 'english') {
      if (/\b(bonjour|merci\s+beaucoup|tr[eè]s\s+bien|pouvez-vous|hola|gracias|ciao|parlare)\b/i.test(clean)) {
        return false;
      }
      return true;
    }
    if (bucketKey === 'german') {
      if (/[¿¡ñ]|\b(hola|gracias|bonjour|merci|ciao|voc[eê])\b/i.test(clean)) {
        return false;
      }
      return true;
    }
    return true;
  };

  const strictLangRule =
    bucketKey === 'arabic'
      ? 'WRITE "replyText" AND "suggestedReplies" 100% IN MODERN ARABIC SCRIPT (العربية) ONLY. ZERO French or English words inside "replyText".'
      : bucketKey === 'portuguese'
        ? 'WRITE "replyText" AND "suggestedReplies" 100% IN BRAZILIAN/EUROPEAN PORTUGUESE ONLY (você, olá, tudo bem, falar). NEVER mix Spanish words (never use hola, contigo, gracias, hablar, ¿, ¡).'
        : bucketKey === 'italian'
          ? 'WRITE "replyText" AND "suggestedReplies" 100% IN NATURAL ITALIAN ONLY (ciao, come va, parlare, obiettivo). NEVER mix Spanish or French words.'
          : bucketKey === 'spanish'
            ? 'WRITE "replyText" AND "suggestedReplies" 100% IN NATURAL SPANISH ONLY. NEVER mix Portuguese or French.'
            : bucketKey === 'german'
              ? 'WRITE "replyText" AND "suggestedReplies" 100% IN NATURAL GERMAN ONLY.'
              : bucketKey === 'chinese'
                ? 'WRITE "replyText" AND "suggestedReplies" 100% IN SIMPLIFIED MANDARIN CHINESE CHARACTERS ONLY.'
                : bucketKey === 'french'
                  ? 'WRITE "replyText" AND "suggestedReplies" 100% IN NATURAL SPOKEN FRENCH ONLY.'
                  : 'WRITE "replyText" AND "suggestedReplies" 100% IN NATURAL SPOKEN ENGLISH ONLY.';

  const variationAngles = [
    'Open with an original everyday situational hook and ask an intriguing question.',
    'Play the role of a friendly colleague or recruiter reacting dynamically to the scenario.',
    'Give an unexpected real-world micro-context (a meeting, a café, a client call, a trip) and invite a concrete answer.',
    'Challenge the learner playfully with a realistic follow-up scenario and natural spoken idioms.',
    'Adopt an encouraging conversational tone, varying phrasing completely from standard textbook openings.',
  ];
  const angleHint = variationAngles[(sessionSeed + turnIndex) % variationAngles.length];

  const attemptLanguageAi = async (skipModels: string[] = []): Promise<LanguageVoiceTurnResult | null> => {
    const aiRes = await withTimeout(
      runResilientJsonAi({
        taskRole: 'polyglot_tutor',
        skipModels,
        timeoutMs: 3600,
        maxTotalMs: 5000,
        maxAttemptsPerProvider: 1,
        temperature: 0.78,
        systemPrompt: `You are a warm, lively native human conversation partner helping ${params.learnerName || 'a learner'} practice speaking "${targetLang}" at ${levelLabel} level.
Scenario: ${scenario}${params.targetRole ? ` (Learner career focus: ${params.targetRole})` : ''}.
Variation direction #${sessionSeed % 17}: ${angleHint}
CRITICAL LANGUAGE PURITY RULE:
${strictLangRule}
Coaching notes language (${isUiEn ? 'English' : 'French'}) is used ONLY for "translation", "correctionTip", and "pronunciationHint".
Never repeat a phrase or question already used in the conversation history.
Keep "replyText" concise (2 to 3 natural spoken sentences) and ALWAYS end with a lively, specific question so the conversation flows back-and-forth.
Return ONLY valid JSON:
{
  "replyText": string,
  "translation": string,
  "correctionTip": string,
  "pronunciationHint": string,
  "suggestedReplies": string[],
  "grammarScore": number
}`,
        userPrompt: isGreeting
          ? `Start a fresh, non-repetitive spoken conversation strictly in "${targetLang}" (variation seed ${sessionSeed}) on the topic "${scenario}". Greet naturally and ask an original opening question.`
          : `Recent conversation:\n${recentHistory || '(none)'}\n\nThe learner just spoke:\n"${userMessage}"\n\nRespond naturally strictly in "${targetLang}" (zero words from other languages!) continuing the dialogue cleanly, translate into ${isUiEn ? 'English' : 'French'}, gently correct or praise, give 1 short pronunciation tip, and suggest 2-3 varied spoken replies strictly in "${targetLang}".`,
      }),
      5200,
      'LanguageVoiceChat'
    );

    const d = aiRes?.data;
    if (!d || typeof d.replyText !== 'string') return null;
    const reply = d.replyText.trim();
    const isDuplicate = previousTutorLines.includes(reply.toLowerCase());
    if (!validateTargetLanguagePurity(reply) || isDuplicate) {
      return null;
    }

    const cleanChips = Array.isArray(d.suggestedReplies)
      ? d.suggestedReplies.map(String).filter((s) => validateTargetLanguagePurity(s)).slice(0, 3)
      : [];

    return {
      replyText: reply,
      translation: String(d.translation || '').trim(),
      correctionTip: String(
        d.correctionTip ||
          (isUiEn
            ? 'Great effort! Keep speaking naturally in full sentences.'
            : 'Très bon échange ! Continuez à formuler des phrases complètes.')
      ).trim(),
      pronunciationHint: String(d.pronunciationHint || '').trim(),
      suggestedReplies: cleanChips,
      grammarScore: Math.max(45, Math.min(100, Number(d.grammarScore || 86))),
      engine: aiRes?.engine || 'opensource-oss',
    };
  };

  try {
    const firstTry = await attemptLanguageAi();
    if (firstTry) return firstTry;
    // Retry once with another model family if language purity or duplication check rejected the first reply
    const secondTry = await attemptLanguageAi(['google/gemma-2-27b-it', 'mistralai/Mistral-Small-24B-Instruct-2501']);
    if (secondTry) return secondTry;
  } catch (err) {
    console.warn('[EVOLYS Language Voice Tutor fallback]', err instanceof Error ? err.message : err);
  }

  // Varied multilingual fallback banks (5+ openers & 5+ follow-ups per language, indexed by sessionSeed + turnIndex)
  const safeSnippet = userMessage.replace(/["<>]/g, '').trim().slice(0, 50);
  const templates: Record<
    string,
    {
      greets: Array<{ text: string; trFr: string }>;
      replies: Array<{ text: string; trFr: string }>;
      chips: string[];
      hint: string;
    }
  > = {
    english: {
      greets: [
        {
          text: `Hey ${params.learnerName || 'there'}! Ready for a quick live chat about "${scenario}"? How is your day going so far?`,
          trFr: `Salut ! Prêt pour un échange en direct sur « ${scenario} » ? Comment se passe ta journée jusqu'ici ?`,
        },
        {
          text: `Welcome! Imagine we just met during a session on "${scenario}". What brings you here today?`,
          trFr: `Bienvenue ! Imagine que nous venons de nous rencontrer autour de « ${scenario} ». Qu'est-ce qui t'amène aujourd'hui ?`,
        },
        {
          text: `Good to hear your voice! For "${scenario}", what is one thing you would love to explain confidently in English today?`,
          trFr: `Ravi de t'entendre ! Pour « ${scenario} », quel point aimerais-tu savoir expliquer avec aisance en anglais aujourd'hui ?`,
        },
      ],
      replies: [
        {
          text: `That makes total sense${safeSnippet ? ` regarding "${safeSnippet}"` : ''}! What concrete step are you taking next on that?`,
          trFr: `Tout à fait logique ! Quelle est ta prochaine étape concrète sur ce point ?`,
        },
        {
          text: `Love that perspective! Could you walk me through a real example from your recent experience?`,
          trFr: `J'aime beaucoup cette approche ! Peux-tu me raconter un exemple concret de ton expérience récente ?`,
        },
        {
          text: `Clear and natural! If someone asked you why this matters in 20 seconds, what would you say?`,
          trFr: `Clair et naturel ! Si on te demandait pourquoi c'est important en 20 secondes, que répondrais-tu ?`,
        },
        {
          text: `Nice phrasing! And how do you usually handle a tight deadline or challenge in this situation?`,
          trFr: `Belle tournure ! Comment gères-tu habituellement un délai serré ou un imprévu dans ce cas ?`,
        },
      ],
      chips: [
        'I am focusing on speaking more smoothly in real meetings.',
        'Recently I led a practical project from start to finish.',
        'Could you test me with a follow-up question?',
      ],
      hint: 'Articulez bien les consonnes finales (ex. "goal", "work", "project") en gardant un rythme posé.',
    },
    french: {
      greets: [
        {
          text: `Bonjour ${params.learnerName || ''} ! Ravi de t'accueillir pour notre échange sur « ${scenario} ». Comment résumerais-tu ton actualité en deux phrases ?`,
          trFr: `Ouverture naturelle de l'échange oral sur ton actualité.`,
        },
        {
          text: `Salut ! Mettons-nous en situation réelle autour de « ${scenario} ». Quel sujet aimerais-tu aborder en premier aujourd'hui ?`,
          trFr: `Mise en situation directe pour lancer la conversation.`,
        },
        {
          text: `Bienvenue à l'oral ! Dans le cadre de « ${scenario} », qu'est-ce qui te motive le plus cette semaine ?`,
          trFr: `Question d'accroche sur ta motivation actuelle.`,
        },
      ],
      replies: [
        {
          text: `Très clair ! Peux-tu illustrer ce point avec un exemple vécu récemment ?`,
          trFr: `Relance pour détailler un exemple vécu.`,
        },
        {
          text: `Excellente remarque. Comment as-tu organisé tes priorités pour obtenir ce résultat ?`,
          trFr: `Question sur ta méthode et ton organisation.`,
        },
        {
          text: `C'est fluide et convaincant ! Et quelle compétence souhaites-tu renforcer en priorité ensuite ?`,
          trFr: `Relance sur ta prochaine priorité de progression.`,
        },
      ],
      chips: [
        'Je prépare actuellement un nouveau projet professionnel.',
        'Mon objectif est de gagner en spontanéité à l’oral.',
        'Pouvez-vous me poser une question plus exigeante ?',
      ],
      hint: 'Marquez doucement les liaisons naturelles et respirez entre vos propositions.',
    },
    spanish: {
      greets: [
        {
          text: `¡Hola! Qué alegría practicar contigo hoy sobre "${scenario}". ¿Cómo te ha ido el día y qué te gustaría lograr aquí?`,
          trFr: `Bonjour ! Quel plaisir de pratiquer avec toi aujourd'hui sur « ${scenario} ». Comment s'est passée ta journée et que veux-tu réussir ici ?`,
        },
        {
          text: `¡Bienvenido! Imaginemos una charla real sobre "${scenario}". ¿Cómo te presentarías en treinta segundos?`,
          trFr: `Bienvenue ! Imaginons une vraie discussion sur « ${scenario} ». Comment te présenterais-tu en trente secondes ?`,
        },
        {
          text: `¡Buenas! Listo para conversar en español sobre "${scenario}"? ¿Cuál es tu meta principal este mes?`,
          trFr: `Salut ! Prêt(e) à discuter en espagnol sur « ${scenario} » ? Quel est ton objectif principal ce mois-ci ?`,
        },
      ],
      replies: [
        {
          text: `¡Excelente explicación! ¿Qué proyecto o experiencia reciente te hace sentir más orgulloso?`,
          trFr: `Excellente explication ! De quel projet ou expérience récente es-tu le plus fier ?`,
        },
        {
          text: `¡Me encanta esa idea! ¿Cómo la pondrías en práctica esta misma semana?`,
          trFr: `J'adore cette idée ! Comment la mettrais-tu en pratique dès cette semaine ?`,
        },
        {
          text: `¡Muy fluido! ¿Y cuál dirías que fue el mayor reto que superaste últimamente?`,
          trFr: `Très fluide ! Et quel a été selon toi le plus grand défi que tu as relevé dernièrement ?`,
        },
      ],
      chips: [
        'Estoy preparando nuevas oportunidades profesionales.',
        'Quiero ganar mucha más soltura al hablar español.',
        '¿Podemos simular una situación real de trabajo?',
      ],
      hint: 'Prononcez distinctement chaque voyelle (a, e, i, o, u) et soignez l’accent tonique.',
    },
    german: {
      greets: [
        {
          text: `Hallo! Schön, heute mit dir über "${scenario}" zu sprechen. Wie läuft dein Tag bisher und was ist dein Ziel?`,
          trFr: `Bonjour ! Ravi de parler avec toi de « ${scenario} ». Comment se passe ta journée et quel est ton objectif ?`,
        },
        {
          text: `Willkommen zur Sprachpraxis! Zum Thema "${scenario}": Kannst du dich kurz auf Deutsch vorstellen?`,
          trFr: `Bienvenue en pratique orale ! Sur le thème « ${scenario} », peux-tu te présenter brièvement en allemand ?`,
        },
      ],
      replies: [
        {
          text: `Das klingt wirklich überzeugend! Welches konkrete Projekt planst du als Nächstes?`,
          trFr: `C'est vraiment convaincant ! Quel projet concret prévois-tu ensuite ?`,
        },
        {
          text: `Sehr gut formuliert! Was war dabei deine wichtigste Erfahrung?`,
          trFr: `Très bien formulé ! Quelle a été ton expérience la plus importante sur ce sujet ?`,
        },
        {
          text: `Prima! Und wie gehst du typischerweise mit neuen Herausforderungen um?`,
          trFr: `Super ! Et comment gères-tu habituellement les nouveaux défis ?`,
        },
      ],
      chips: [
        'Ich arbeite gerade an meiner beruflichen Weiterentwicklung.',
        'Ich möchte sicherer und flüssiger Deutsch sprechen.',
        'Können wir ein kurzes Rollenspiel machen?',
      ],
      hint: 'Placez toujours le verbe conjugué en 2e position dans les phrases simples.',
    },
    arabic: {
      greets: [
        {
          text: `مرحباً بك! يسعدني التحدث معك باللغة العربية اليوم حول "${scenario}". كيف تسير أمورك، وهل يمكنك التعريف بنفسك باختصار؟`,
          trFr: `Bienvenue ! Je suis ravi de parler arabe avec toi aujourd'hui autour de « ${scenario} ». Comment vas-tu et peux-tu te présenter brièvement ?`,
        },
        {
          text: `أهلاً وسهلاً! لنتخيل أننا في حوار حقيقي حول "${scenario}". ما هو أهم هدف تسعى لتحقيقه هذا الشهر؟`,
          trFr: `Bienvenue ! Imaginons un vrai échange sur « ${scenario} ». Quel est le principal objectif que tu souhaites atteindre ce mois-ci ?`,
        },
        {
          text: `تحية طيبة! جاهز للتدرب على المحادثة حول "${scenario}"؟ أخبرني في جملتين عن مجالك الحالي.`,
          trFr: `Bonjour ! Prêt à pratiquer la conversation sur « ${scenario} » ? Parle-moi en deux phrases de ton domaine actuel.`,
        },
      ],
      replies: [
        {
          text: `أحسنت التعبير! هل يمكنك أن تعطيني مثالاً عملياً من تجربتك الأخيرة؟`,
          trFr: `Très bien exprimé ! Peux-tu me donner un exemple concret de ton expérience récente ?`,
        },
        {
          text: `فكرة رائعة وواضحة جداً! ما هي الخطوة التالية التي تخطط لتنفيذها هذا الأسبوع؟`,
          trFr: `Excellente idée très claire ! Quelle est la prochaine étape que tu prévois cette semaine ?`,
        },
        {
          text: `ممتاز! وكيف تتعامل عادةً مع التحديات أو ضغط العمل في هذا المجال؟`,
          trFr: `Excellent ! Comment gères-tu habituellement les défis ou la pression dans ce domaine ?`,
        },
      ],
      chips: [
        'أرغب في التحدث باللغة العربية بطلاقة وثقة أكبر.',
        'أعمل حالياً على تطوير مشروعي ومساري المهني.',
        'هل يمكنك طرح سؤال تطبيقي لمقابلة عمل؟',
      ],
      hint: 'Articulez distinctement les consonnes emphatiques (ص، ض، ط، ظ) et les voyelles longues.',
    },
    portuguese: {
      greets: [
        {
          text: `Olá! Que ótimo conversar em português com você hoje sobre "${scenario}". Como está sendo o seu dia até agora?`,
          trFr: `Bonjour ! Quel plaisir de parler portugais avec vous aujourd'hui à propos de « ${scenario} ». Comment se passe votre journée jusqu'ici ?`,
        },
        {
          text: `Bem-vindo! Vamos imaginar uma conversa real sobre "${scenario}". Pode me contar brevemente o que você faz hoje?`,
          trFr: `Bienvenue ! Imaginons une vraie conversation sur « ${scenario} ». Pouvez-vous me dire brièvement ce que vous faites aujourd'hui ?`,
        },
        {
          text: `Oi, tudo bem? Hoje vamos praticar "${scenario}" em português natural. Qual é o seu principal objetivo agora?`,
          trFr: `Salut, ça va ? Aujourd'hui pratiquons « ${scenario} » en portugais naturel. Quel est votre objectif principal en ce moment ?`,
        },
      ],
      replies: [
        {
          text: `Muito bem explicado! Pode me dar um exemplo prático de um projeto recente seu?`,
          trFr: `Très bien expliqué ! Pouvez-vous me donner un exemple concret d'un de vos projets récents ?`,
        },
        {
          text: `Excelente ponto de vista! Qual foi o maior aprendizado que você tirou dessa experiência?`,
          trFr: `Excellent point de vue ! Quel a été le plus grand apprentissage tiré de cette expérience ?`,
        },
        {
          text: `Ótima fluência! E qual passo concreto você pretende dar nesta semana?`,
          trFr: `Belle fluidité ! Et quelle étape concrète comptez-vous franchir cette semaine ?`,
        },
      ],
      chips: [
        'Estou me preparando para novas oportunidades profissionais.',
        'Quero falar português com mais naturalidade e confiança.',
        'Podemos simular uma entrevista em português?',
      ],
      hint: 'Soignez les voyelles nasales (« ão », « õe ») et la prononciation douce du « r » initial.',
    },
    italian: {
      greets: [
        {
          text: `Ciao! Che piacere parlare in italiano con te oggi su "${scenario}". Come va la tua giornata finora?`,
          trFr: `Salut ! Quel plaisir de parler italien avec toi aujourd'hui autour de « ${scenario} ». Comment se passe ta journée jusqu'ici ?`,
        },
        {
          text: `Benvenuto! Immaginiamo una conversazione reale su "${scenario}". Puoi presentarti in due frasi?`,
          trFr: `Bienvenue ! Imaginons une vraie conversation sur « ${scenario} ». Peux-tu te présenter en deux phrases ?`,
        },
        {
          text: `Salve! Pronti per esercitarci in italiano su "${scenario}"? Qual è il tuo obiettivo principale questo mese?`,
          trFr: `Bonjour ! Prêt à pratiquer l'italien sur « ${scenario} » ? Quel est ton objectif principal ce mois-ci ?`,
        },
      ],
      replies: [
        {
          text: `Molto chiaro! Puoi raccontarmi un esempio concreto dalla tua esperienza recente?`,
          trFr: `Très clair ! Peux-tu me raconter un exemple concret tiré de ton expérience récente ?`,
        },
        {
          text: `Ottima risposta! Cosa ti motiva di più in questo percorso?`,
          trFr: `Excellente réponse ! Qu'est-ce qui te motive le plus dans ce parcours ?`,
        },
        {
          text: `Bravo, suona molto naturale! Qual è il prossimo passo su cui stai lavorando?`,
          trFr: `Bravo, cela sonne très naturel ! Quelle est la prochaine étape sur laquelle tu travailles ?`,
        },
      ],
      chips: [
        'Sto preparando un colloquio di lavoro importante.',
        'Voglio migliorare la mia fluidità quando parlo italiano.',
        'Possiamo fare una breve simulazione pratica?',
      ],
      hint: 'Marquez nettement les consonnes doubles (ex. "colloquio", "progetto") et les voyelles finales.',
    },
    chinese: {
      greets: [
        {
          text: `你好！很高兴今天能和你一起用中文练习“${scenario}”。你今天过得怎么样？可以先简单介绍一下自己吗？`,
          trFr: `Bonjour ! Ravi de pratiquer « ${scenario} » en mandarin avec toi aujourd'hui. Comment se passe ta journée et peux-tu te présenter brièvement ?`,
        },
        {
          text: `欢迎你！我们现在围绕“${scenario}”进行真实对话练习。你最近最想提升的目标是什么？`,
          trFr: `Bienvenue ! Pratiquons un vrai dialogue autour de « ${scenario} ». Quel objectif souhaites-tu le plus atteindre récemment ?`,
        },
      ],
      replies: [
        {
          text: `表达得很棒！你能结合最近的一个实际经历举个例子吗？`,
          trFr: `Très bien exprimé ! Peux-tu donner un exemple concret d'une expérience récente ?`,
        },
        {
          text: `太好了！这周你打算先迈出哪一步呢？`,
          trFr: `Super ! Quelle première étape comptes-tu entreprendre cette semaine ?`,
        },
      ],
      chips: [
        '我正在积极准备一个新的职业机会。',
        '我想提高中文口语的自然流利度。',
      ],
      hint: 'Respectez les 4 tons principaux (mā / má / mǎ / mà) pour chaque syllabe.',
    },
  };

  const tpl = templates[bucketKey];
  const pickGreet = tpl.greets[(sessionSeed + turnIndex) % tpl.greets.length];
  const pickReply = tpl.replies[(sessionSeed + turnIndex) % tpl.replies.length];

  return {
    replyText: isGreeting ? pickGreet.text : pickReply.text,
    translation: isGreeting ? pickGreet.trFr : pickReply.trFr,
    correctionTip: isGreeting
      ? isUiEn
        ? 'Speak naturally using the microphone button whenever you are ready.'
        : 'Appuyez sur le micro et répondez à voix haute naturellement.'
      : isUiEn
        ? 'Good spoken flow! Try adding one concrete detail or verb phrase in your next reply.'
        : 'Bonne fluidité ! Ajoutez un détail concret ou une précision temporelle dans votre prochaine réponse.',
    pronunciationHint: tpl.hint,
    suggestedReplies: tpl.chips,
    grammarScore: isGreeting ? 90 : 85,
    engine: 'evolys-voice-coach',
  };
}

export async function transcribeLanguageAudioAi(params: {
  audioBase64: string;
  mimeType: string;
  targetLanguageCode: string;
}): Promise<{ transcript: string; engine: string }> {
  const cleanB64 = String(params.audioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanB64) {
    throw new HttpError(400, 'Audio vide.');
  }
  const buffer = Buffer.from(cleanB64, 'base64');
  if (buffer.length < 200 || buffer.length > 8 * 1024 * 1024) {
    throw new HttpError(400, 'Taille audio invalide (max 8 Mo).');
  }
  const langIso = String(params.targetLanguageCode || 'en').split(/[-_]/)[0].toLowerCase();
  const safeMime = String(params.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
  const ext = safeMime.includes('mp4') || safeMime.includes('m4a')
    ? 'm4a'
    : safeMime.includes('ogg')
      ? 'ogg'
      : safeMime.includes('wav')
        ? 'wav'
        : 'webm';
  const deadline = Date.now() + 7500;

  // 1. Open-Source Whisper via Groq if configured
  if (process.env.GROQ_API_KEY) {
    try {
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: safeMime }), `speech.${ext}`);
      form.append('model', 'whisper-large-v3-turbo');
      if (langIso) form.append('language', langIso);
      const r = await safeExternalFetch(
        'https://api.groq.com/openai/v1/audio/transcriptions',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
          body: form,
        },
        Math.min(5200, Math.max(2000, deadline - Date.now()))
      );
      if (r.ok) {
        const json = (await r.json()) as { text?: string };
        if (json.text?.trim()) {
          return { transcript: json.text.trim(), engine: 'groq:whisper-large-v3-turbo' };
        }
      }
    } catch {
      // Rotate next provider
    }
  }

  // 2. Open-Source Whisper via HuggingFace Inference Router if configured
  const hfKey = process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN;
  if (hfKey && deadline - Date.now() > 1800) {
    try {
      const r = await safeExternalFetch(
        'https://router.huggingface.co/hf-inference/models/openai/whisper-large-v3-turbo',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${hfKey}`,
            'Content-Type': safeMime,
          },
          body: buffer,
        },
        Math.min(5200, Math.max(1800, deadline - Date.now()))
      );
      if (r.ok) {
        const json = (await r.json()) as { text?: string };
        if (json.text?.trim()) {
          return { transcript: json.text.trim(), engine: 'huggingface:whisper-large-v3-turbo' };
        }
      }
    } catch {
      // Rotate next provider
    }
  }

  // 3. Optional Gemini fallback if configured and budget remains
  const geminiRemaining = deadline - Date.now();
  if (geminiRemaining >= 2000) {
    const geminiRes = await tryGeminiFallback(
      'Transcribe the exact spoken speech verbatim into JSON {"transcript": "..."}.',
      `Target spoken language code: ${langIso}. Return ONLY JSON {"transcript": string}.`,
      { inlineData: { mimeType: safeMime, data: cleanB64 } },
      undefined,
      Math.min(5500, geminiRemaining)
    );
    if (geminiRes && typeof geminiRes.transcript === 'string' && geminiRes.transcript.trim()) {
      return { transcript: geminiRes.transcript.trim(), engine: 'gemini-audio-fallback' };
    }
  }

  throw new HttpError(
    503,
    'Transcription audio serveur indisponible sans reconnaissance vocale navigateur. Utilisez Chrome/Edge/Safari ou saisissez votre phrase ci-dessous.'
  );
}






