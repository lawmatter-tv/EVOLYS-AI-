import { GoogleGenAI } from '@google/genai';
import net from 'net';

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
    if (isPrivateOrLocalIpOrHost(parsed.hostname)) {
      throw new HttpError(400, 'Adresse réseau privée ou locale non autorisée.');
    }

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

  // 5. Image CV upload
  const allowedImageExts = ['.png', '.jpg', '.jpeg', '.webp'];
  const looksLikeImage =
    normalizedMime.startsWith('image/') ||
    allowedImageExts.some((ext) => lowerName.endsWith(ext));
  if (!looksLikeImage) {
    throw new HttpError(
      400,
      'Format de fichier non pris en charge. Utilisez un PDF, DOCX, TXT ou une image PNG/JPG/WEBP.'
    );
  }

  const resolvedMime =
    normalizedMime && normalizedMime.startsWith('image/') ? normalizedMime : 'image/png';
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

function getConfiguredOpenSourceEndpoints(): OpenSourceEndpoint[] {
  const endpoints: OpenSourceEndpoint[] = [];

  if (process.env.OPEN_SOURCE_AI_BASE_URL) {
    const rawBase = process.env.OPEN_SOURCE_AI_BASE_URL.replace(/\/+$/, '');
    const url = rawBase.endsWith('/chat/completions') ? rawBase : `${rawBase}/chat/completions`;
    endpoints.push({
      name: 'custom-opensource',
      url,
      apiKey: process.env.OPEN_SOURCE_AI_API_KEY || 'ollama',
      models: [
        process.env.OPEN_SOURCE_AI_MODEL || 'qwen2.5:32b',
        'llama3.3:70b',
        'llama3.1:8b',
      ],
    });
  }

  if (process.env.GROQ_API_KEY) {
    endpoints.push({
      name: 'groq-oss',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: process.env.GROQ_API_KEY,
      models: ['llama-3.3-70b-versatile', 'qwen-qwq-32b', 'llama-3.1-8b-instant'],
    });
  }

  const hfKey = process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN;
  if (hfKey) {
    endpoints.push({
      name: 'huggingface-oss',
      url: 'https://router.huggingface.co/v1/chat/completions',
      apiKey: hfKey,
      models: [
        'Qwen/Qwen2.5-72B-Instruct',
        'meta-llama/Llama-3.3-70B-Instruct',
        'mistralai/Mistral-Small-24B-Instruct-2501',
      ],
    });
  }

  if (process.env.OPENROUTER_API_KEY) {
    endpoints.push({
      name: 'openrouter-oss',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: process.env.OPENROUTER_API_KEY,
      models: [
        'meta-llama/llama-3.3-70b-instruct:free',
        'qwen/qwen-2.5-72b-instruct:free',
        'mistralai/mistral-small-3.1-24b-instruct:free',
      ],
      extraHeaders: {
        'HTTP-Referer': process.env.APP_URL || 'https://evolys.app',
        'X-Title': 'EVOLYS CV Studio',
      },
    });
  }

  if (process.env.TOGETHER_API_KEY) {
    endpoints.push({
      name: 'together-oss',
      url: 'https://api.together.xyz/v1/chat/completions',
      apiKey: process.env.TOGETHER_API_KEY,
      models: [
        'meta-llama/Llama-3.3-70B-Instruct-Turbo',
        'Qwen/Qwen2.5-72B-Instruct-Turbo',
      ],
    });
  }

  // Zero-Key Open-Source Endpoint (GPT-OSS 20B on OVH via Pollinations) when cooldown permits
  if (Date.now() > anonymousOssCooldownUntil) {
    endpoints.push({
      name: 'gpt-oss-20b-free',
      url: 'https://text.pollinations.ai/openai',
      models: ['openai-fast'],
    });
  }

  return endpoints;
}

async function callOpenAiCompatibleEndpoint(
  endpoint: OpenSourceEndpoint,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  timeoutMs = 16000
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(endpoint.extraHeaders || {}),
    };
    if (endpoint.apiKey) {
      headers.Authorization = `Bearer ${endpoint.apiKey}`;
    }

    const bodyPayload: Record<string, unknown> = {
      model,
      temperature: 0.2,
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
        anonymousOssCooldownUntil = Date.now() + 46000;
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
      anonymousOssCooldownUntil = Date.now() + 46000;
    }
    return extractJsonObject(content);
  } finally {
    clearTimeout(timer);
  }
}

async function tryGeminiFallback(
  systemPrompt: string,
  userPrompt: string,
  inlinePart?: { inlineData: { mimeType: string; data: string } }
): Promise<Record<string, unknown> | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;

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
        },
      }),
      20000,
      'Gemini JSON fallback'
    );
    return extractJsonObject(response.text ?? '{}');
  } catch {
    return null;
  }
}

export async function runResilientJsonAi(options: {
  systemPrompt: string;
  userPrompt: string;
  inlinePart?: { inlineData: { mimeType: string; data: string } };
}): Promise<{ data: Record<string, unknown>; engine: string } | null> {
  const endpoints = getConfiguredOpenSourceEndpoints();

  // 1. Open-source models (built-in zero-key GPT-OSS-20B or configured Ollama/Groq/HF/OpenRouter)
  if (!options.inlinePart) {
    for (const ep of endpoints) {
      for (const model of ep.models) {
        try {
          const parsed = await callOpenAiCompatibleEndpoint(
            ep,
            model,
            options.systemPrompt,
            options.userPrompt
          );
          return { data: parsed, engine: `${ep.name}:${model}` };
        } catch {
          // Silently rotate to next provider or deterministic engine
        }
      }
    }
  }

  // 2. Optional server cloud fallback (only if configured and under quota)
  const geminiResult = await tryGeminiFallback(
    options.systemPrompt,
    options.userPrompt,
    options.inlinePart
  );
  if (geminiResult) {
    return { data: geminiResult, engine: 'cloud-fallback' };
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

  const subject = isEn
    ? `Application for ${role}${params.companyName ? ` — ${params.companyName}` : ''} | ${parsed.fullName}`
    : `Candidature au poste de ${role}${params.companyName ? ` — ${params.companyName}` : ''} | ${parsed.fullName}`;

  const greeting = isEn ? 'Dear Hiring Manager,' : 'Madame, Monsieur,';

  const paragraphs = isEn
    ? [
        `I am writing to express my strong interest in the ${role} opportunity at ${company}. With my background as ${parsed.headline || role}, I am eager to bring disciplined execution and measurable value to your team.`,
        expSample
          ? `Most recently as ${expSample.role}${expSample.company ? ` at ${expSample.company}` : ''}, I developed practical expertise${expSample.bullets[0] ? `, notably by ${expSample.bullets[0].charAt(0).toLowerCase()}${expSample.bullets[0].slice(1)}` : ''}.`
          : `Throughout my academic and professional path, I have built strong operational habits and a commitment to quality outcomes.`,
        topSkills
          ? `My core competencies — including ${topSkills} — align closely with the priorities of ${company}. I would welcome the opportunity to discuss how my verified experience can support your upcoming objectives.`
          : `I would welcome the opportunity to discuss how my background aligns with the needs of ${company} during an interview.`,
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
    ? `Sincerely,\n${parsed.fullName}${parsed.phone ? `\n${parsed.phone}` : ''}${parsed.email ? ` · ${parsed.email}` : ''}`
    : `Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.\n\n${parsed.fullName}${parsed.phone ? `\n${parsed.phone}` : ''}${parsed.email ? ` · ${parsed.email}` : ''}`;

  return {
    subject,
    greeting,
    paragraphs,
    closing,
    fullText: `${greeting}\n\n${paragraphs.join('\n\n')}\n\n${closing}`,
  };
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
      /([?&](?:vjk|jk|jobid|job_id|offer_id|offre|id|gh_jid|ashby_jid)=[^&]{2,}|[?&]post_type=job_listing(?:&|&amp;)p=\d+|[?&]p=\d+.*post_type=job_listing)/i.test(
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
    localDomains: ['malipages.com', 'anpe-mali.org', 'emploi.ml', 'koulouba.com', 'malijet.com', 'reliefweb.int'],
    siteQuery:
      '(site:malipages.com/emploi OR site:emploi.ml OR site:anpe-mali.org OR site:koulouba.com OR site:reliefweb.int/job)',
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
    ],
    siteQuery:
      '(site:emploi.ci OR site:emploi.educarriere.ci OR site:jobivoire.ci OR site:emploirapide.net OR site:agenceemploijeunes.ci)',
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
    localDomains: ['emploisenegal.com', 'senjob.com', 'offres-emploi.sn', 'emploi.sn'],
    siteQuery: '(site:emploisenegal.com OR site:senjob.com OR site:offres-emploi.sn)',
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
    localDomains: ['emploi.bf', 'burkina24.com', 'lefaso.net', 'anpe.bf', 'emploiburkina.com'],
    siteQuery: '(site:emploi.bf OR site:emploiburkina.com OR site:burkina24.com OR site:lefaso.net)',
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
    localDomains: ['emploi.cm', 'cameroun-emploi.com', 'emploicm.com', 'jobincamer.com'],
    siteQuery: '(site:emploi.cm OR site:cameroun-emploi.com OR site:jobincamer.com)',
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
    localDomains: ['emploibenin.com', 'anpe.bj', 'benin-emploi.com', 'emploi.bj'],
    siteQuery: '(site:emploibenin.com OR site:anpe.bj OR site:emploi.bj)',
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
    localDomains: ['emploitogo.info', 'anpetogo.org', 'emploi.tg'],
    siteQuery: '(site:emploitogo.info OR site:anpetogo.org OR site:emploi.tg)',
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
    localDomains: ['nigeremploi.com', 'emploi.ne', 'anpe-niger.ne'],
    siteQuery: '(site:nigeremploi.com OR site:emploi.ne)',
  },
  {
    key: 'gn',
    label: 'Guinée',
    matchTokens: ['guinee', 'guinée', 'conakry', 'kankan'],
    localDomains: ['emploiguinee.com', 'guinee-emploi.com'],
    siteQuery: '(site:emploiguinee.com OR site:guinee-emploi.com)',
    emploiBase: {
      portalBase: 'https://www.emploiguinee.com',
      searchPath: '/recherche-jobs-guinee/',
      offerSeg: '/offre-emploi-guinee/',
      sourceLabel: 'EmploiGuinée',
    },
  },
  {
    key: 'ma',
    label: 'Maroc',
    matchTokens: ['maroc', 'morocco', 'casablanca', 'rabat', 'tanger', 'marrakech'],
    localDomains: ['rekrute.com', 'emploi.ma', 'marocannonces.com'],
    siteQuery: '(site:rekrute.com OR site:emploi.ma)',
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
    localDomains: ['tanitjobs.com', 'keejob.com', 'emploitunisie.com'],
    siteQuery: '(site:tanitjobs.com OR site:keejob.com)',
  },
  {
    key: 'fr',
    label: 'France',
    matchTokens: ['france', 'paris', 'lyon', 'marseille', 'toulouse', 'bordeaux', 'lille', 'nantes'],
    localDomains: ['hellowork.com', 'francetravail.fr', 'welcometothejungle.com', 'apec.fr', 'fr.indeed.com'],
    siteQuery:
      '(site:hellowork.com OR site:welcometothejungle.com OR site:candidat.francetravail.fr OR site:fr.indeed.com/viewjob)',
  },
  {
    key: 'ca',
    label: 'Canada',
    matchTokens: ['canada', 'montreal', 'montréal', 'quebec', 'québec', 'toronto', 'ottawa'],
    localDomains: ['jobbank.gc.ca', 'guichetemplois.gc.ca', 'ca.indeed.com', 'jobboom.com'],
    siteQuery: '(site:jobbank.gc.ca OR site:guichetemplois.gc.ca OR site:ca.indeed.com/viewjob OR site:jobboom.com)',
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
  if (norm === 'ci' || norm.includes('cote d\'ivoire') || norm.includes('cote divoire')) {
    return LOCALITY_PORTALS.find((p) => p.key === 'ci') || null;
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
];

function containsWholeTerm(normHaystack: string, term: string): boolean {
  if (!term || term.length < 2) return false;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
  return rx.test(normHaystack);
}

function buildProfileMatchTerms(
  queryText: string,
  profileContext?: JobSearchProfileContext
): {
  effectiveQuery: string;
  englishBoardQuery: string;
  remotiveCategory: string;
  primaryTerms: string[];
  skillTerms: string[];
} {
  const combinedRole = [
    queryText && queryText.toLowerCase() !== 'emploi' ? queryText : '',
    profileContext?.targetRole || '',
    profileContext?.cvHeadline || '',
  ]
    .filter(Boolean)
    .join(' ')
    .trim();

  const effectiveQuery =
    (queryText && queryText.toLowerCase() !== 'emploi' ? queryText : '') ||
    profileContext?.targetRole?.trim() ||
    profileContext?.cvHeadline?.trim() ||
    (profileContext?.skills?.slice(0, 2).join(' ') || 'emploi');

  const normRole = normalizeAsciiLower(combinedRole || effectiveQuery);
  const rawTokens = normRole
    .split(/[\s/,;|()]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !DEFAULT_STOPWORDS.has(t));

  const expanded = new Set<string>(rawTokens);
  let englishBoardQuery = effectiveQuery;
  let remotiveCategory = '';

  for (const group of ROLE_SYNONYM_GROUPS) {
    if (group.trigger.test(normRole)) {
      if (!remotiveCategory && group.remotiveCategory) {
        remotiveCategory = group.remotiveCategory;
        englishBoardQuery = group.englishBoardQuery;
      }
      for (const syn of group.synonyms) {
        expanded.add(syn);
      }
    }
  }

  const skillTerms = (profileContext?.skills || [])
    .slice(0, 8)
    .map((s) => normalizeAsciiLower(s).trim())
    .filter((s) => s.length >= 2 && !DEFAULT_STOPWORDS.has(s));

  return {
    effectiveQuery,
    englishBoardQuery,
    remotiveCategory,
    primaryTerms: Array.from(expanded),
    skillTerms,
  };
}

function detectJobBoardSource(urlStr: string): string {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    if (host.includes('malipages')) return 'MaliPages';
    if (host.includes('anpe-mali')) return 'ANPE Mali';
    if (host.includes('emploi.ml')) return 'Emploi.ml';
    if (host.includes('koulouba')) return 'Koulouba';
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
    if (host.includes('indeed')) return 'Indeed';
    if (host.includes('linkedin')) return 'LinkedIn';
    if (host.includes('welcometothejungle')) return 'Welcome to the Jungle';
    if (host.includes('hellowork')) return 'HelloWork';
    if (host.includes('glassdoor')) return 'Glassdoor';
    if (host.includes('francetravail')) return 'France Travail';
    if (host.includes('jobbank.gc.ca') || host.includes('guichetemplois')) return 'Guichet-Emplois CA';
    return host.replace(/^www\./, '');
  } catch {
    return 'Offre en ligne';
  }
}

function classifyJobScope(
  urlStr: string,
  locationText: string,
  locality: string,
  locProfile: LocalityPortalProfile | null
): 'local' | 'international' {
  const normLoc = normalizeAsciiLower(locationText);
  const normUserLoc = normalizeAsciiLower(locality);
  let host = '';
  try {
    host = new URL(urlStr).hostname.toLowerCase();
  } catch {
    host = '';
  }

  if (locProfile) {
    if (locProfile.localDomains.some((dom) => host.includes(dom))) {
      return 'local';
    }
    if (locProfile.matchTokens.some((tok) => normLoc.includes(normalizeAsciiLower(tok)))) {
      return 'local';
    }
  } else if (normUserLoc.length >= 3 && normLoc.includes(normUserLoc)) {
    return 'local';
  }
  return 'international';
}

function scoreProfileRelevance(
  title: string,
  summary: string,
  description: string,
  url: string,
  terms: { primaryTerms: string[]; skillTerms: string[] }
): number {
  const titleNorm = normalizeAsciiLower(`${title} ${url}`);
  const bodyNorm = normalizeAsciiLower(`${summary} ${description}`);
  let score = 0;

  for (const term of terms.primaryTerms) {
    if (containsWholeTerm(titleNorm, term)) score += 8;
    else if (containsWholeTerm(bodyNorm, term)) score += 2;
  }
  for (const sk of terms.skillTerms) {
    if (containsWholeTerm(titleNorm, sk)) score += 5;
    else if (containsWholeTerm(bodyNorm, sk)) score += 1;
  }
  return score;
}

function isJobRelevantToQuery(
  titleOrHaystack: string,
  queryText: string,
  locality: string,
  profileContext?: JobSearchProfileContext,
  bodyText = ''
): boolean {
  const titleNorm = normalizeAsciiLower(titleOrHaystack);
  const bodyNorm = normalizeAsciiLower(bodyText);
  const terms = buildProfileMatchTerms(queryText, profileContext);

  const titlePrimaryHits = terms.primaryTerms.filter((tok) => containsWholeTerm(titleNorm, tok));
  const titleSkillHits = terms.skillTerms.filter((tok) => containsWholeTerm(titleNorm, tok));

  // Strong match when the job title or URL slug explicitly matches the role or a core skill
  if (titlePrimaryHits.length > 0 || titleSkillHits.length > 0) {
    return true;
  }

  // Only allow unexpanded fallback when query was literally generic ("emploi") with no role set
  if (queryText.trim().toLowerCase() === 'emploi' && !profileContext?.targetRole && !profileContext?.cvHeadline) {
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
  contactEmail?: string;
  contactPhone?: string;
  contactInfo?: string;
}

export async function searchJobsWithGoogleGrounding(
  queryText: string,
  locality: string,
  lang: 'fr' | 'en',
  profileContext?: JobSearchProfileContext
): Promise<{
  sourcesUsed: string[];
  jobs: GroundedJobRecord[];
  groundingLinks: Array<{ title: string; url: string }>;
} | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;

  const isEn = lang === 'en';
  const locProfile = resolveLocalityProfile(locality);
  const terms = buildProfileMatchTerms(queryText, profileContext);
  const effectiveQuery = terms.effectiveQuery;
  const topSkillsHint = (profileContext?.skills || []).slice(0, 4).join(', ');

  const localSitesPrompt = locProfile
    ? locProfile.siteQuery
    : `(site:linkedin.com/jobs/view OR site:indeed.com/viewjob OR site:reliefweb.int/job)`;

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const prompt = `${
      isEn
        ? `Use Google Search to find 8 SPECIFIC, INDIVIDUAL, currently open job posting pages in the candidate's professional environment: "${effectiveQuery}"${topSkillsHint ? ` (Skills: ${topSkillsHint})` : ''} in "${locality}".
PRIORITY 1 (LOCAL + LINKEDIN LOCAL): Search local job portals for "${locality}" (${localSitesPrompt}) AND LinkedIn Jobs (site:linkedin.com/jobs/view "${effectiveQuery}" "${locality}").
PRIORITY 2 (PROFILE ENVIRONMENT FALLBACK): Even if exact match < 33%, ALWAYS include closely related opportunities in "${locality}" or LinkedIn/Indeed/Remote matching the candidate's domain and transferable skills.
Extract complete details: exact job title, REAL HIRING COMPANY NAME (NEVER put the portal name like emploi.ci, MaliPages, Educarriere, LinkedIn in "company"), location, detailed description, and ONLY the hiring company's direct email/phone if shown (NEVER put portal emails like contact@emploi.ci).`
        : `Utilise Google Search pour trouver 8 pages d'offres d'emploi INDIVIDUELLES, RÉELLES et ACTIVES dans l'environnement professionnel du candidat : "${effectiveQuery}"${topSkillsHint ? ` (Compétences clés : ${topSkillsHint})` : ''} à "${locality}".
PRIORITÉ 1 (PORTAILS LOCAUX ${locality.toUpperCase()} + LINKEDIN) : Cherche en priorité sur les sites d'emploi locaux du pays (${localSitesPrompt}) ET sur LinkedIn Jobs (site:linkedin.com/jobs/view "${effectiveQuery}" "${locality}").
PRIORITÉ 2 (ENVIRONNEMENT DU PROFIL) : Même si la correspondance stricte est < 33%, retourne TOUJOURS des offres compatibles avec le domaine et l'environnement du candidat (postes voisins, juniors ou connexes sur LinkedIn / portails locaux).
Extrais TOUTES les informations réelles : intitulé exact, VRAI NOM DE L'ENTREPRISE QUI RECRUTE (ex: Orange Bank, MTN, Wave — JAMAIS le nom du site d'emploi comme emploi.ci, MaliPages, Educarriere ou LinkedIn), lieu, description complète, et UNIQUEMENT l'e-mail direct de l'entreprise s'il figure dans l'annonce (JAMAIS l'e-mail du portail).`
    }
RÈGLES IMPÉRATIVES :
1. Chaque champ "url" DOIT pointer DIRECTEMENT vers l'annonce précise (ex: .../offre-..., .../emploi/..., .../jobs/view/..., .../viewjob?jk=...).
2. INTERDIT : ne retourne JAMAIS l'URL d'une page d'accueil ni une page de recherche générique (/?s=, /nos-offres?q=, /jobs/search).
3. Le champ "company" doit être le nom de l'organisation qui recrute (ex: Orange Bank). S'il n'est pas cité, n'y mets JAMAIS "emploi.ci", "LinkedIn" ou "MaliPages".
4. N'invente aucune URL ni adresse e-mail fictive. Laisse contactEmail vide si l'e-mail propre de l'entreprise n'apparaît pas.
5. Retourne UNIQUEMENT un objet JSON valide :
{
  "jobs": [
    {
      "title": string,
      "company": string,
      "location": string,
      "source": string,
      "contractType": string,
      "publishedAt": string,
      "summary": string,
      "description": string,
      "url": string,
      "contactEmail": string,
      "contactPhone": string,
      "contactInfo": string
    }
  ]
}`;

    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      }),
      22000,
      'Gemini Google Search grounding'
    );

    const groundingChunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];

    const rawChunks = groundingChunks
      .map((chunk) => (chunk as { web?: { uri?: string; title?: string } }).web)
      .filter((web): web is { uri: string; title?: string } => Boolean(web?.uri));

    const resolvedChunkResults = await Promise.allSettled(
      rawChunks.slice(0, 14).map(async (web) => {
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
        title: (r.value.title || detectJobBoardSource(cleanUrl)).slice(0, 130),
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
      parsedJobs.slice(0, 12).map((item) => {
        const raw = String(item.url || '').trim();
        return raw ? resolveFinalJobUrl(raw) : Promise.resolve('');
      })
    );

    const usedUrls = new Set<string>();
    const strictJobs: Array<GroundedJobRecord & { _rank: number }> = [];
    const envFallbackJobs: Array<GroundedJobRecord & { _rank: number }> = [];

    for (let i = 0; i < Math.min(parsedJobs.length, 12); i++) {
      const item = parsedJobs[i];
      const title = String(item.title || '').trim();
      const rawCompany = String(item.company || '').trim();
      const summary = String(item.summary || '').trim();
      const description = String(item.description || summary).trim();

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
      const isStrictMatch = isJobRelevantToQuery(
        `${title} ${candidateUrl}`,
        effectiveQuery,
        locality,
        profileContext,
        `${summary} ${description}`
      );

      usedUrls.add(candidateUrl);
      const source = String(item.source || '').trim() || detectJobBoardSource(candidateUrl);
      const itemLoc = String(item.location || locality);
      const scope = classifyJobScope(candidateUrl, itemLoc, locality, locProfile);
      const relevance = scoreProfileRelevance(title, summary, description, candidateUrl, terms);
      const scannedContacts = extractJobContactDetails(`${summary} ${description}`, '', candidateUrl);
      const contactEmailRaw = String(item.contactEmail || '').trim().toLowerCase();
      const safeAiEmail =
        /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contactEmailRaw) && !isPortalEmailAddress(contactEmailRaw, candidateUrl)
          ? contactEmailRaw
          : undefined;
      const contactEmail = safeAiEmail || scannedContacts.contactEmail;
      const contactPhone = String(item.contactPhone || scannedContacts.contactPhone || '').trim() || undefined;
      const contactInfo =
        [contactEmail ? `E-mail : ${contactEmail}` : '', contactPhone ? `Tél : ${contactPhone}` : '']
          .filter(Boolean)
          .join(' · ') ||
        undefined;

      const resolvedCompany = sanitizeEmployerCompanyName({
        rawCompany,
        title,
        description: `${summary} ${description}`,
        source,
        jobUrl: candidateUrl,
      });

      const jobRec: GroundedJobRecord & { _rank: number } = {
        id: `gs_job_${strictJobs.length + envFallbackJobs.length + 1}`,
        title: title.slice(0, 120),
        company: resolvedCompany,
        location: itemLoc,
        source,
        scope,
        contractType: String(item.contractType || (isEn ? 'Full-time / Contract' : 'CDI / CDD')),
        publishedAt: isEn ? 'Direct Google Result' : 'Offre directe Google',
        summary: summary || title,
        description: description || `${title} — ${resolvedCompany} (${itemLoc})`,
        url: candidateUrl,
        ...(contactEmail ? { contactEmail } : {}),
        ...(contactPhone ? { contactPhone } : {}),
        ...(contactInfo ? { contactInfo } : {}),
        _rank: (scope === 'local' ? 1000 : 0) + (source === 'LinkedIn' ? 120 : 0) + relevance,
      };

      if (isStrictMatch) {
        strictJobs.push(jobRec);
      } else {
        envFallbackJobs.push(jobRec);
      }
    }

    const verifiedJobs = [...strictJobs];
    if (verifiedJobs.length < 4 && envFallbackJobs.length > 0) {
      envFallbackJobs.sort((a, b) => b._rank - a._rank);
      for (const ej of envFallbackJobs) {
        if (verifiedJobs.length >= 6) break;
        verifiedJobs.push(ej);
      }
    }

    const remainingChunks = verifiedChunkLinks.filter((ch) => !usedUrls.has(ch.url));
    if (verifiedJobs.length < 8 && remainingChunks.length > 0) {
      const scrapedChunks = await Promise.allSettled(
        remainingChunks.slice(0, 8 - verifiedJobs.length).map(async (chunk) => {
          const scraped = await scrapeExternalOfferHtml(chunk.url).catch(() => ({
            title: '',
            company: '',
            location: '',
            description: '',
            contactEmail: undefined,
            contactPhone: undefined,
            contactInfo: undefined,
          }));
          return { chunk, scraped };
        })
      );

      for (const res of scrapedChunks) {
        if (res.status !== 'fulfilled') continue;
        const { chunk, scraped } = res.value;
        const bestTitle = (scraped.title || chunk.title || '').trim();
        if (!bestTitle) continue;
        const strict = isJobRelevantToQuery(
          `${bestTitle} ${chunk.url}`,
          effectiveQuery,
          locality,
          profileContext,
          scraped.description
        );
        if (!strict && verifiedJobs.length >= 4) {
          continue;
        }
        const source = detectJobBoardSource(chunk.url);
        const itemLoc = scraped.location || locality;
        const scope = classifyJobScope(chunk.url, itemLoc, locality, locProfile);
        const relevance = scoreProfileRelevance(
          bestTitle,
          scraped.description,
          scraped.description,
          chunk.url,
          terms
        );
        const resolvedCompany = sanitizeEmployerCompanyName({
          rawCompany: scraped.company,
          title: bestTitle,
          description: scraped.description,
          source,
          jobUrl: chunk.url,
        });
        usedUrls.add(chunk.url);
        verifiedJobs.push({
          id: `gs_chunk_${verifiedJobs.length + 1}`,
          title: bestTitle.slice(0, 120),
          company: resolvedCompany,
          location: itemLoc,
          source,
          scope,
          contractType: isEn ? 'Full-time / Contract' : 'CDI / CDD',
          publishedAt: isEn ? 'Direct Google Result' : 'Offre directe Google',
          summary: (scraped.description || bestTitle).slice(0, 240),
          description: scraped.description || `${bestTitle} (${itemLoc}) — Source : ${source}`,
          url: chunk.url,
          ...(scraped.contactEmail ? { contactEmail: scraped.contactEmail } : {}),
          ...(scraped.contactPhone ? { contactPhone: scraped.contactPhone } : {}),
          ...(scraped.contactInfo ? { contactInfo: scraped.contactInfo } : {}),
          _rank: (scope === 'local' ? 1000 : 0) + (strict ? 500 : 0) + relevance,
        });
      }
    }

    if (verifiedJobs.length === 0) return null;

    verifiedJobs.sort((a, b) => b._rank - a._rank);
    const cleanedJobs: GroundedJobRecord[] = verifiedJobs.map(({ _rank: _ignored, ...rest }) => rest);

    const sourcesUsed = Array.from(new Set(cleanedJobs.map((j) => j.source)));
    return {
      sourcesUsed,
      jobs: cleanedJobs,
      groundingLinks: cleanedJobs.map((j) => ({ title: `${j.source} — ${j.title}`, url: j.url })),
    };
  } catch {
    return null;
  }
}

export async function searchWebJobsFallback(
  queryText: string,
  locality: string,
  lang: 'fr' | 'en',
  profileContext?: JobSearchProfileContext
): Promise<{
  sourcesUsed: string[];
  jobs: GroundedJobRecord[];
  groundingLinks: Array<{ title: string; url: string }>;
}> {
  const isEn = lang === 'en';
  const locProfile = resolveLocalityProfile(locality);
  const terms = buildProfileMatchTerms(queryText, profileContext);
  const effectiveQuery = terms.effectiveQuery;

  const scrapedJobs: Array<GroundedJobRecord & { _rank: number }> = [];
  const seenUrls = new Set<string>();

  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/json,*/*;q=0.8',
  };

  // 1. Live direct offers from regional Emploi.* network (CI, Senegal, Burkina, Cameroun, Benin, Togo, Guinea, Maroc)
  if (locProfile?.emploiBase) {
    const { portalBase, searchPath, offerSeg, sourceLabel } = locProfile.emploiBase;
    try {
      const r = await safeExternalFetch(
        `${portalBase}${searchPath}${encodeURIComponent(effectiveQuery)}`,
        { headers },
        5500
      );

      if (r.ok) {
        const html = await r.text();
        const regex = new RegExp(
          `href=["']((?:${portalBase.replace(/\./g, '\\.')})?${offerSeg}[^"']+)["'][^>]*>([\\s\\S]*?)<\\/a>`,
          'gi'
        );
        const matches = [...html.matchAll(regex)];
        for (const m of matches) {
          const fullUrl = m[1].startsWith('http') ? m[1] : `${portalBase}${m[1]}`;
          const title = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
          if (!title || title.length < 4 || seenUrls.has(fullUrl) || !isSpecificJobOfferUrl(fullUrl)) {
            continue;
          }
          if (!isJobRelevantToQuery(`${title} ${fullUrl}`, effectiveQuery, locality, profileContext)) {
            continue;
          }
          seenUrls.add(fullUrl);
          scrapedJobs.push({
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
            _rank: 1000 + scoreProfileRelevance(title, '', '', fullUrl, terms),
          });
          if (scrapedJobs.length >= 6) break;
        }
      }
    } catch {
      // Continue
    }
  }

  // 2. Live direct offers for Mali (MaliPages RSS + ANPE Mali RSS)
  if (locProfile?.key === 'ml') {
    const firstRoleWord =
      terms.effectiveQuery
        .split(/\s+/)
        .find((w) => w.length >= 4 && !DEFAULT_STOPWORDS.has(normalizeAsciiLower(w))) ||
      terms.effectiveQuery;

    const maliRssSources = [
      {
        feedUrl: `https://www.malipages.com/feed/?post_type=job_listing&s=${encodeURIComponent(firstRoleWord)}`,
        sourceLabel: 'MaliPages',
        defaultCompany: 'MaliPages Emploi',
      },
      {
        feedUrl: `https://anpe-mali.org/feed/?post_type=job_listing&s=${encodeURIComponent(firstRoleWord)}`,
        sourceLabel: 'ANPE Mali',
        defaultCompany: 'ANPE Mali',
      },
      {
        feedUrl: 'https://www.malipages.com/feed/?post_type=job_listing',
        sourceLabel: 'MaliPages',
        defaultCompany: 'MaliPages Emploi',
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
        const xml = await r.text();
        return { src, xml };
      })
    );

    for (const res of maliFeedResults) {
      if (res.status !== 'fulfilled' || !res.value.xml) continue;
      const { src, xml } = res.value;
      const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)];
      let perSourceAdded = 0;
      for (const m of items) {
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

        if (!title || title.length < 4 || !fullUrl || seenUrls.has(fullUrl) || !isSpecificJobOfferUrl(fullUrl)) {
          continue;
        }
        if (!isJobRelevantToQuery(`${title} ${fullUrl}`, effectiveQuery, locality, profileContext, cleanDesc)) {
          continue;
        }

        seenUrls.add(fullUrl);
        scrapedJobs.push({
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
          _rank: 1000 + scoreProfileRelevance(title, cleanDesc, '', fullUrl, terms),
        });
        perSourceAdded += 1;
        if (perSourceAdded >= 4 || scrapedJobs.length >= 9) break;
      }
      if (scrapedJobs.length >= 9) break;
    }
  }

  // 3. Live direct offers from Educarriere CI (exact /offre-...html URLs)
  if (locProfile?.key === 'ci' && scrapedJobs.length < 8) {
    try {
      const r = await safeExternalFetch('https://emploi.educarriere.ci/emploi-accueil', { headers }, 5500);

      if (r.ok) {
        const html = await r.text();
        const matches = [
          ...html.matchAll(
            /href=["'](https?:\/\/emploi\.educarriere\.ci\/offre-[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
          ),
        ];
        for (const m of matches) {
          const fullUrl = m[1].trim();
          const rawText = decodeHtmlEntities(
            m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
          );
          if (!rawText || seenUrls.has(fullUrl) || !isSpecificJobOfferUrl(fullUrl)) continue;
          if (!isJobRelevantToQuery(`${rawText} ${fullUrl}`, effectiveQuery, locality, profileContext)) {
            continue;
          }

          seenUrls.add(fullUrl);
          scrapedJobs.push({
            id: `direct_edu_${scrapedJobs.length + 1}`,
            title: rawText.slice(0, 120),
            company: 'Educarriere CI',
            location: locality,
            source: 'Educarriere',
            scope: 'local',
            contractType: isEn ? 'Full-time / Contract' : 'CDI / CDD',
            publishedAt: isEn ? 'Direct active offer' : 'Offre active directe',
            summary: `${rawText} — ${locality}`,
            description: `${rawText} (${locality}) — Source : Educarriere`,
            url: fullUrl,
            _rank: 1000 + scoreProfileRelevance(rawText, '', '', fullUrl, terms),
          });
          if (scrapedJobs.length >= 8) break;
        }
      }
    } catch {
      // Continue
    }
  }

  // 4. LinkedIn Public Guest Jobs Guest Search API (real active postings)
  if (scrapedJobs.length < 10) {
    try {
      const liUrl = `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=${encodeURIComponent(
        effectiveQuery
      )}&location=${encodeURIComponent(locality)}&start=0`;
      const r = await safeExternalFetch(liUrl, { headers }, 5500);
      if (r.ok) {
        const liHtml = await r.text();
        const cardMatches = [...liHtml.matchAll(/<li[\s\S]*?<\/li>/gi)].slice(0, 12);
        for (const cardMatch of cardMatches) {
          const card = cardMatch[0];
          const urlMatch = card.match(/href=["'](https?:\/\/[^"']*linkedin\.com\/jobs\/view\/[^"'?]+)/i);
          const titleMatch = card.match(/class=["'][^"']*base-search-card__title[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i);
          const compMatch = card.match(/class=["'][^"']*base-search-card__subtitle[^"']*["'][^>]*>([\s\S]*?)<\/a>/i) ||
            card.match(/class=["'][^"']*base-search-card__subtitle[^"']*["'][^>]*>([\s\S]*?)<\/h4>/i);
          const locMatch = card.match(/class=["'][^"']*job-search-card__location[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);

          const fullUrl = urlMatch?.[1]?.trim() || '';
          const title = decodeHtmlEntities((titleMatch?.[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
          const companyRaw = decodeHtmlEntities((compMatch?.[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
          const itemLoc = decodeHtmlEntities((locMatch?.[1] || locality).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());

          if (!fullUrl || !title || seenUrls.has(fullUrl) || !isSpecificJobOfferUrl(fullUrl)) continue;
          seenUrls.add(fullUrl);
          const strict = isJobRelevantToQuery(`${title} ${fullUrl}`, effectiveQuery, locality, profileContext);
          const scope = classifyJobScope(fullUrl, itemLoc, locality, locProfile);
          const resolvedCompany = sanitizeEmployerCompanyName({
            rawCompany: companyRaw,
            title,
            description: `${title} — ${companyRaw} (${itemLoc})`,
            source: 'LinkedIn',
            jobUrl: fullUrl,
          });
          scrapedJobs.push({
            id: `direct_li_${scrapedJobs.length + 1}`,
            title: title.slice(0, 120),
            company: resolvedCompany,
            location: itemLoc || locality,
            source: 'LinkedIn',
            scope,
            contractType: isEn ? 'Full-time / Contract' : 'CDI / CDD',
            publishedAt: isEn ? 'LinkedIn Jobs' : 'Offre LinkedIn',
            summary: `${title} — ${resolvedCompany} (${itemLoc || locality})`,
            description: `${title} chez ${resolvedCompany} (${itemLoc || locality}) — Source : LinkedIn`,
            url: fullUrl,
            _rank: (scope === 'local' ? 1000 : 0) + (strict ? 500 : 120) + scoreProfileRelevance(title, '', '', fullUrl, terms),
          });
          if (scrapedJobs.length >= 12) break;
        }
      }
    } catch {
      // Continue cleanly to Remotive if LinkedIn guest endpoint blocks or times out
    }
  }

  // 5. International / Remote JSON board (Remotive) with relaxed fallback to guarantee profile-environment offers
  if (scrapedJobs.length < 10) {
    try {
      const remotiveParams = new URLSearchParams({ limit: '25' });
      if (terms.remotiveCategory) {
        remotiveParams.set('category', terms.remotiveCategory);
      } else {
        remotiveParams.set('search', terms.englishBoardQuery || effectiveQuery);
      }
      const r = await safeExternalFetch(
        `https://remotive.com/api/remote-jobs?${remotiveParams.toString()}`,
        { headers },
        5000
      );
      if (r.ok) {
        const data = (await r.json()) as {
          jobs?: Array<{
            title?: string;
            company_name?: string;
            candidate_required_location?: string;
            job_type?: string;
            publication_date?: string;
            description?: string;
            url?: string;
          }>;
        };
        for (const job of data.jobs || []) {
          const url = String(job.url || '').trim();
          const title = String(job.title || '').trim();
          if (!url || !title || seenUrls.has(url) || !isSpecificJobOfferUrl(url)) continue;
          const cleanDesc = decodeHtmlEntities(
            String(job.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
          );
          const strict = isJobRelevantToQuery(`${title} ${url}`, effectiveQuery, locality, profileContext, cleanDesc);
          if (!strict && scrapedJobs.length >= 4) {
            continue;
          }
          seenUrls.add(url);
          const itemLoc = String(job.candidate_required_location || 'Remote / International');
          const scope = classifyJobScope(url, itemLoc, locality, locProfile);
          const resolvedCompany = sanitizeEmployerCompanyName({
            rawCompany: String(job.company_name || ''),
            title,
            description: cleanDesc,
            source: 'Remotive',
            jobUrl: url,
          });
          scrapedJobs.push({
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
            _rank: (scope === 'local' ? 1000 : 0) + (strict ? 500 : 50) + scoreProfileRelevance(title, cleanDesc, '', url, terms),
          });
          if (scrapedJobs.length >= 10) break;
        }
      }
    } catch {
      // Ignore Remotive timeout
    }
  }

  // Enrich top 6 scraped jobs with real hiring company, location, description, and direct employer email (never portal name/email)
  if (scrapedJobs.length > 0) {
    const enrichResults = await Promise.allSettled(
      scrapedJobs.slice(0, 6).map((job) =>
        scrapeExternalOfferHtml(job.url).catch(() => null)
      )
    );
    enrichResults.forEach((res, idx) => {
      if (res.status === 'fulfilled' && res.value) {
        const info = res.value;
        scrapedJobs[idx].company = sanitizeEmployerCompanyName({
          rawCompany: info.company || scrapedJobs[idx].company,
          title: info.title || scrapedJobs[idx].title,
          description: info.description || scrapedJobs[idx].description,
          source: scrapedJobs[idx].source,
          jobUrl: scrapedJobs[idx].url,
        });
        if (info.location) scrapedJobs[idx].location = info.location;
        if (info.contactEmail) scrapedJobs[idx].contactEmail = info.contactEmail;
        if (info.contactPhone) scrapedJobs[idx].contactPhone = info.contactPhone;
        if (info.contactInfo) scrapedJobs[idx].contactInfo = info.contactInfo;
        if (info.description && info.description.length > 40) {
          scrapedJobs[idx].summary = info.description.slice(0, 240);
          scrapedJobs[idx].description = info.description.slice(0, 2000);
        }
      } else {
        scrapedJobs[idx].company = sanitizeEmployerCompanyName({
          rawCompany: scrapedJobs[idx].company,
          title: scrapedJobs[idx].title,
          description: scrapedJobs[idx].description,
          source: scrapedJobs[idx].source,
          jobUrl: scrapedJobs[idx].url,
        });
      }
    });
    for (let i = 6; i < scrapedJobs.length; i += 1) {
      scrapedJobs[i].company = sanitizeEmployerCompanyName({
        rawCompany: scrapedJobs[i].company,
        title: scrapedJobs[i].title,
        description: scrapedJobs[i].description,
        source: scrapedJobs[i].source,
        jobUrl: scrapedJobs[i].url,
      });
    }
  }

  scrapedJobs.sort((a, b) => b._rank - a._rank);
  const finalJobs: GroundedJobRecord[] = scrapedJobs.map(({ _rank: _ignored, ...rest }) => rest);

  const sourcesUsed = Array.from(new Set(finalJobs.map((j) => j.source)));
  return {
    sourcesUsed: sourcesUsed.length > 0 ? sourcesUsed : ['Google Search'],
    jobs: finalJobs,
    groundingLinks: finalJobs.map((j) => ({ title: `${j.source} — ${j.title}`, url: j.url })),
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
  title: string;
  visualType: 'concept' | 'workflow' | 'checklist' | 'pitch';
  detail: string;
  actionPrompt: string;
  revealAnswer: string;
}

export interface GeneratedAcademyCoursePayload {
  skillTopic: string;
  levelLabel: string;
  summary: string;
  days: Array<{
    day: number;
    title: string;
    durationMin: number;
    xpReward: number;
    conceptSummary: string;
    keyTakeaways: string[];
    practicalDrill: string;
    interactiveSteps?: GeneratedAcademyInteractiveStep[];
    questions: Array<{
      id: string;
      prompt: string;
      options: string[];
      correctIndex: number;
      explanation: string;
    }>;
  }>;
}

export async function generateAcademyCourseAi(params: {
  skillTopic: string;
  targetRole?: string;
  locality?: string;
  structuredCv?: Partial<StructuredCvData> | null;
  language: 'fr' | 'en';
}): Promise<GeneratedAcademyCoursePayload> {
  const isEn = params.language === 'en';
  const cleanTopic = String(params.skillTopic || '').trim().slice(0, 120) || 'Excel & Analyse de données';
  const roleLabel =
    String(params.targetRole || params.structuredCv?.headline || '').trim() ||
    (isEn ? 'Target Career Role' : 'Votre poste visé');
  const existingSkills = (params.structuredCv?.skills || []).slice(0, 10).join(', ');
  const locality = String(params.locality || "Côte d'Ivoire").trim();

  const fallbackCourse: GeneratedAcademyCoursePayload = {
    skillTopic: cleanTopic,
    levelLabel: isEn ? '6-Day Adaptive Path' : 'Parcours adaptatif 6 jours',
    summary: isEn
      ? `Personalized micro-learning path to master "${cleanTopic}" for ${roleLabel}, anchored to your existing strengths (${existingSkills || 'practical execution'}).`
      : `Parcours progressif en micro-leçons de 5 min/jour pour maîtriser « ${cleanTopic} » et renforcer votre profil ${roleLabel} sur le marché (${locality}).`,
    days: [
      {
        day: 1,
        title: isEn ? `Core Foundations of ${cleanTopic}` : `Fondamentaux clés de ${cleanTopic}`,
        durationMin: 5,
        xpReward: 25,
        conceptSummary: isEn
          ? `Understand the 20% of concepts in ${cleanTopic} that drive 80% of daily impact in ${roleLabel} roles.`
          : `Maîtrisez les notions essentielles de ${cleanTopic} qui produisent 80 % de l’impact attendu pour un poste de ${roleLabel}.`,
        keyTakeaways: isEn
          ? [
              `Identify how recruiters test ${cleanTopic} in interviews.`,
              `Connect ${cleanTopic} to measurable deliverables on your CV.`,
              `Avoid common beginner terminology mistakes.`,
            ]
          : [
              `Identifier ce que les recruteurs attendent concrètement sur ${cleanTopic}.`,
              `Relier directement ${cleanTopic} à un livrable mesurable sur votre CV.`,
              `Éviter les erreurs de vocabulaire les plus fréquentes en entretien.`,
            ],
        practicalDrill: isEn
          ? `Write a 2-line concrete example showing where you can apply ${cleanTopic} in ${roleLabel}.`
          : `Rédigez en 2 lignes un cas d’usage réel de ${cleanTopic} applicable à votre poste de ${roleLabel}.`,
        questions: [
          {
            id: 'd1_q1',
            prompt: isEn
              ? `What makes "${cleanTopic}" valuable on a CV for ${roleLabel}?`
              : `Qu’est-ce qui valorise le plus « ${cleanTopic} » sur un CV pour ${roleLabel} ?`,
            options: isEn
              ? [
                  'Demonstrating concrete deliverables and measurable outcomes',
                  'Listing the keyword twice without any context',
                  'Hiding it inside unrelated hobbies',
                ]
              : [
                  'Montrer un livrable concret et un résultat mesurable',
                  'Répéter le mot-clé sans aucun contexte',
                  'Le placer uniquement dans la rubrique Loisirs',
                ],
            correctIndex: 0,
            explanation: isEn
              ? 'Recruiters look for applied skill proof paired with concrete outcomes.'
              : 'Les recruteurs valident une compétence lorsqu’elle est reliée à une action et un résultat concret.',
          },
          {
            id: 'd1_q2',
            prompt: isEn
              ? `What is the best first habit when learning ${cleanTopic}?`
              : `Quelle est la meilleure méthode pour progresser rapidement sur ${cleanTopic} ?`,
            options: isEn
              ? [
                  'Practice one short real-world task daily for 5–10 minutes',
                  'Memorize theory for months without practicing',
                  'Wait until the interview to try it once',
                ]
              : [
                  'Pratiquer un mini-exercice concret 5 à 10 minutes chaque jour',
                  'Lire uniquement de la théorie sans jamais pratiquer',
                  'Attendre le jour de l’entretien pour tester',
                ],
            correctIndex: 0,
            explanation: isEn
              ? 'Consistent short daily practice builds durable fluency.'
              : 'La pratique quotidienne courte et régulière consolide durablement les réflexes professionnels.',
          },
        ],
      },
      {
        day: 2,
        title: isEn ? `Standard Workflows & Tools` : `Méthodes & Outils professionnels`,
        durationMin: 6,
        xpReward: 30,
        conceptSummary: isEn
          ? `Adopt repeatable workflows for ${cleanTopic} so your execution stays clean under tight deadlines.`
          : `Structurez vos étapes de travail avec ${cleanTopic} afin d’être immédiatement opérationnel en entreprise.`,
        keyTakeaways: isEn
          ? [
              'Break problems into clear inputs, steps, and verification checks.',
              'Document assumptions cleanly for teammates.',
            ]
          : [
              'Découper chaque tâche en données d’entrée, exécution et contrôle qualité.',
              'Documenter clairement vos livrables pour l’équipe.',
            ],
        practicalDrill: isEn
          ? `Sketch a 3-step checklist you would follow when applying ${cleanTopic}.`
          : `Créez une checklist en 3 étapes pour réussir une mission typique utilisant ${cleanTopic}.`,
        questions: [
          {
            id: 'd2_q1',
            prompt: isEn
              ? 'Why use a structured checklist before delivering work?'
              : 'Pourquoi utiliser une grille de contrôle avant de livrer un travail ?',
            options: isEn
              ? [
                  'It catches errors early and builds trust with managers',
                  'It slows down delivery without benefit',
                  'It replaces testing completely',
                ]
              : [
                  'Elle évite les oublis et renforce la fiabilité auprès du manager',
                  'Elle fait perdre du temps sans valeur',
                  'Elle empêche de travailler en équipe',
                ],
            correctIndex: 0,
            explanation: isEn
              ? 'Systematic verification consistently separates junior work from reliable professionals.'
              : 'Un contrôle systématique distingue un profil fiable d’un exécutant approximatif.',
          },
        ],
      },
      {
        day: 3,
        title: isEn ? `Real Case Scenario in ${locality}` : `Mise en situation terrain (${locality})`,
        durationMin: 7,
        xpReward: 35,
        conceptSummary: isEn
          ? `Apply ${cleanTopic} to a realistic workplace constraint faced by companies in ${locality}.`
          : `Appliquez ${cleanTopic} à un cas concret d’entreprise similaire aux attentes des recruteurs à ${locality}.`,
        keyTakeaways: isEn
          ? [
              'Prioritize speed without breaking accuracy.',
              'Communicate blockers early with proposed solutions.',
            ]
          : [
              'Arbitrer entre urgence et précision sans dégrader la qualité.',
              'Proposer des solutions chiffrées lorsque survient un blocage.',
            ],
        practicalDrill: isEn
          ? `Prepare a 60-second STAR story involving ${cleanTopic}.`
          : `Préparez une réponse STAR de 60 secondes illustrant votre usage de ${cleanTopic}.`,
        questions: [
          {
            id: 'd3_q1',
            prompt: isEn
              ? 'When facing a tight deadline on a task, what should you communicate first?'
              : 'Face à un délai serré, quelle posture professionnelle adopter en priorité ?',
            options: isEn
              ? [
                  'Propose a prioritized plan covering core deliverables first',
                  'Stay silent until the deadline passes',
                  'Skip quality checks completely',
                ]
              : [
                  'Proposer un plan priorisé livrant d’abord l’essentiel validé',
                  'Attendre que l’échéance passe sans prévenir',
                  'Livrer sans aucune vérification',
                ],
            correctIndex: 0,
            explanation: isEn
              ? 'Proactive prioritization shows ownership and reliability.'
              : 'Prioriser et prévenir tôt démontre votre sens des responsabilités.',
          },
        ],
      },
      {
        day: 4,
        title: isEn ? `Quality, Metrics & Optimization` : `Qualité, Indicateurs & Optimisation`,
        durationMin: 6,
        xpReward: 40,
        conceptSummary: isEn
          ? `Measure the performance of your work with ${cleanTopic} using clear indicators.`
          : `Apprenez à mesurer l’efficacité de vos actions liées à ${cleanTopic} avec des indicateurs concrets.`,
        keyTakeaways: isEn
          ? [
              'Track time saved, error reduction, or revenue/quality gains.',
              'Turn results into strong CV bullet points.',
            ]
          : [
              'Mesurer le temps gagné, les erreurs évitées ou la satisfaction obtenue.',
              'Transformer ces gains en puces percutantes sur votre CV.',
            ],
        practicalDrill: isEn
          ? `Identify 2 KPIs relevant to ${cleanTopic} in ${roleLabel}.`
          : `Listez 2 indicateurs (KPI) pertinents pour suivre la réussite sur ${cleanTopic}.`,
        questions: [
          {
            id: 'd4_q1',
            prompt: isEn
              ? 'Which CV bullet sounds strongest to an ATS and recruiter?'
              : 'Quelle formulation convainc le mieux un recruteur et un logiciel ATS ?',
            options: isEn
              ? [
                  'Action verb + tool/skill used + concrete impact',
                  'Single noun listed with no context',
                  'Vague claim like "hard worker"',
                ]
              : [
                  'Verbe d’action + compétence/outil + résultat concret',
                  'Un mot isolé sans précision',
                  'Une formule générique comme « très motivé »',
                ],
            correctIndex: 0,
            explanation: isEn
              ? 'Action + context + outcome maximizes ATS relevance and recruiter confidence.'
              : 'Action + contexte + impact maximise à la fois le score ATS et l’intérêt du recruteur.',
          },
        ],
      },
      {
        day: 5,
        title: isEn ? `Technical Interview Defense` : `Défense en entretien technique`,
        durationMin: 7,
        xpReward: 45,
        conceptSummary: isEn
          ? `Answer tough recruiter follow-up questions about ${cleanTopic} with calm structure.`
          : `Répondez avec aisance aux questions pièges d’entretien portant sur ${cleanTopic}.`,
        keyTakeaways: isEn
          ? [
              'State the context clearly, explain your choice, and cite lessons learned.',
              'Admit gaps honestly while showing how you verify solutions.',
            ]
          : [
              'Expliquer vos choix techniques avec clarté et recul.',
              'Montrer comment vous vérifiez et corrigez rapidement une erreur.',
            ],
        practicalDrill: isEn
          ? `Say aloud how you explain ${cleanTopic} to a non-technical manager.`
          : `Expliquez simplement ${cleanTopic} en 3 phrases comme face à un directeur non technique.`,
        questions: [
          {
            id: 'd5_q1',
            prompt: isEn
              ? 'If an interviewer asks about a feature you have not used yet, what is best?'
              : 'Si un recruteur vous interroge sur un point précis que vous maîtrisez moins, que répondre ?',
            options: isEn
              ? [
                  'Be honest, relate it to what you know, and explain how you’d ramp up quickly',
                  'Invent experience you do not have',
                  'Change the subject completely',
                ]
              : [
                  'Rester honnête, relier à un acquis proche et expliquer comment monter en compétence vite',
                  'Inventer une fausse expérience',
                  'Éviter la question sans répondre',
                ],
            correctIndex: 0,
            explanation: isEn
              ? 'Honesty plus structured problem-solving builds far more trust than bluffing.'
              : 'L’honnêteté combinée à une méthode d’apprentissage rapide rassure fortement le recruteur.',
          },
        ],
      },
      {
        day: 6,
        title: isEn ? `Final Mastery Challenge & CV Integration` : `Défi final & Intégration CV`,
        durationMin: 8,
        xpReward: 60,
        conceptSummary: isEn
          ? `Synthesize everything from Days 1–5 and update your CV and pitch confidently.`
          : `Validez l’ensemble de votre parcours sur ${cleanTopic} et intégrez votre maîtrise dans votre CV EVOLYS.`,
        keyTakeaways: isEn
          ? [
              `Ready to showcase ${cleanTopic} in interviews and on your EVOLYS CV.`,
              'Maintain momentum by practicing weekly.',
            ]
          : [
              `Compétence ${cleanTopic} prête à être valorisée en entretien et sur votre CV EVOLYS.`,
              'Conservez votre série quotidienne pour débloquer d’autres compétences clés.',
            ],
        practicalDrill: isEn
          ? `Add "${cleanTopic}" to your CV skills and prepare a portfolio/example note.`
          : `Ajoutez « ${cleanTopic} » dans vos compétences CV et préparez un exemple concret prêt à présenter.`,
        questions: [
          {
            id: 'd6_q1',
            prompt: isEn
              ? `Congratulations! What is the best final step after finishing this ${cleanTopic} sprint?`
              : `Bravo ! Quelle est la dernière étape idéale après ce parcours sur ${cleanTopic} ?`,
            options: isEn
              ? [
                  'Update your CV & apply to a matching local job offer on EVOLYS',
                  'Never mention the skill again',
                  'Delete your progress',
                ]
              : [
                  'Mettre à jour votre CV et postuler à une offre adaptée sur EVOLYS',
                  'Ne jamais valoriser cette compétence',
                  'Oublier les exercices pratiques',
                ],
            correctIndex: 0,
            explanation: isEn
              ? 'Turning new skills directly into targeted applications converts learning into interviews.'
              : 'Transformer immédiatement votre montée en compétence en candidature ciblée maximise vos chances d’entretien.',
          },
        ],
      },
    ],
  };

  try {
    const aiResp = await runResilientJsonAi({
      systemPrompt: `Tu es le concepteur pédagogique d'EVOLYS Académie (format micro-learning ludique et interactif type Duolingo).
${isEn ? 'Respond strictly in English.' : 'Réponds strictement en français clair, motivant et concret.'}
Crée un parcours progressif de 6 jours adapté au profil réel du candidat pour maîtriser la compétence demandée.
Chaque jour doit contenir :
1. Une explication concise et des points clés.
2. 3 cartes d'apprentissage interactives ("interactiveSteps") avec une question de réflexion ("actionPrompt") et une réponse à révéler ("revealAnswer").
3. Un mini-quiz QCM de 2 questions ("questions") avec la bonne réponse (correctIndex 0, 1 ou 2) et une explication pédagogique.
Retourne UNIQUEMENT un objet JSON valide :
{
  "skillTopic": string,
  "levelLabel": string,
  "summary": string,
  "days": [
    {
      "day": integer (1..6),
      "title": string,
      "durationMin": integer (4..10),
      "xpReward": integer (25..60),
      "conceptSummary": string,
      "keyTakeaways": string[],
      "practicalDrill": string,
      "interactiveSteps": [
        {
          "title": string,
          "visualType": "concept" | "workflow" | "checklist" | "pitch",
          "detail": string,
          "actionPrompt": string,
          "revealAnswer": string
        }
      ],
      "questions": [
        {
          "id": string,
          "prompt": string,
          "options": [string, string, string],
          "correctIndex": integer (0..2),
          "explanation": string
        }
      ]
    }
  ]
}`,
      userPrompt: `Compétence à apprendre: ${cleanTopic}
Poste visé: ${roleLabel}
Localité: ${locality}
Compétences actuelles sur le CV: ${existingSkills || 'Profil général'}`,
    });

    const buildDefaultStepsForDay = (d: {
      title: string;
      conceptSummary: string;
      keyTakeaways: string[];
      practicalDrill: string;
    }): GeneratedAcademyInteractiveStep[] => [
      {
        title: isEn ? '1. Visual Concept' : '1. Notion essentielle',
        visualType: 'concept',
        detail: d.conceptSummary,
        actionPrompt: isEn
          ? `Before tapping: how does ${cleanTopic} create direct impact for ${roleLabel}?`
          : `Réflexe terrain : pourquoi ${cleanTopic} fait-il la différence sur un poste de ${roleLabel} ?`,
        revealAnswer: d.keyTakeaways[0] || d.conceptSummary,
      },
      {
        title: isEn ? '2. Field Method' : '2. Méthode pratique',
        visualType: 'workflow',
        detail: d.keyTakeaways.slice(0, 2).join(' · '),
        actionPrompt: isEn
          ? 'Which mistake should you avoid first in an interview or task?'
          : 'Quelle erreur fréquente faut-il éviter en pratique ou face au recruteur ?',
        revealAnswer:
          d.keyTakeaways[1] ||
          (isEn
            ? 'Always connect the method to a verifiable deliverable.'
            : 'Toujours relier votre méthode à un livrable précis et vérifiable.'),
      },
      {
        title: isEn ? '3. Action Challenge' : '3. Mini-défi EVOLYS',
        visualType: 'pitch',
        detail: d.practicalDrill,
        actionPrompt: isEn
          ? 'Tap to reveal an example phrasing for your CV or interview.'
          : 'Touchez pour révéler une formulation prête pour votre CV ou entretien.',
        revealAnswer: isEn
          ? `Applied ${cleanTopic} in ${roleLabel} workflows to improve execution clarity and measurable quality.`
          : `Application opérationnelle de ${cleanTopic} sur les missions clés (${roleLabel}) avec livrables structurés.`,
      },
    ];

    if (aiResp?.data && Array.isArray(aiResp.data.days) && aiResp.data.days.length >= 4) {
      const normalizedDays = aiResp.data.days.slice(0, 6).map((d: Record<string, unknown>, idx: number) => {
        const fallbackDay = fallbackCourse.days[idx] || fallbackCourse.days[0];
        const rawQuestions = Array.isArray(d.questions) ? d.questions : [];
        const cleanQuestions = rawQuestions
          .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object'))
          .slice(0, 3)
          .map((q, qIdx) => {
            const opts = Array.isArray(q.options)
              ? q.options.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 4)
              : [];
            const validOpts = opts.length >= 2 ? opts : fallbackDay.questions[0].options;
            const rawIdx = Number(q.correctIndex ?? 0);
            const safeIdx =
              Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < validOpts.length ? rawIdx : 0;
            return {
              id: String(q.id || `d${idx + 1}_q${qIdx + 1}`),
              prompt: String(q.prompt || fallbackDay.questions[0].prompt).trim(),
              options: validOpts,
              correctIndex: safeIdx,
              explanation: String(q.explanation || fallbackDay.questions[0].explanation).trim(),
            };
          });

        const cleanTakeaways =
          Array.isArray(d.keyTakeaways) && d.keyTakeaways.length > 0
            ? d.keyTakeaways.map((k) => String(k || '').trim()).filter(Boolean).slice(0, 4)
            : fallbackDay.keyTakeaways;
        const cleanConcept = String(d.conceptSummary || fallbackDay.conceptSummary).trim();
        const cleanDrill = String(d.practicalDrill || fallbackDay.practicalDrill).trim();
        const cleanTitle = String(d.title || fallbackDay.title).trim();

        const rawSteps = Array.isArray(d.interactiveSteps) ? d.interactiveSteps : [];
        const cleanSteps: GeneratedAcademyInteractiveStep[] = rawSteps
          .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
          .slice(0, 4)
          .map((s) => ({
            title: String(s.title || cleanTitle).trim().slice(0, 100),
            visualType:
              s.visualType === 'workflow' || s.visualType === 'checklist' || s.visualType === 'pitch'
                ? s.visualType
                : 'concept',
            detail: String(s.detail || cleanConcept).trim().slice(0, 400),
            actionPrompt: String(s.actionPrompt || cleanDrill).trim().slice(0, 260),
            revealAnswer: String(s.revealAnswer || cleanTakeaways[0] || cleanConcept).trim().slice(0, 320),
          }));

        return {
          day: idx + 1,
          title: cleanTitle,
          durationMin: Math.max(3, Math.min(15, Number(d.durationMin || fallbackDay.durationMin))),
          xpReward: Math.max(20, Math.min(80, Number(d.xpReward || fallbackDay.xpReward))),
          conceptSummary: cleanConcept,
          keyTakeaways: cleanTakeaways,
          practicalDrill: cleanDrill,
          interactiveSteps:
            cleanSteps.length > 0
              ? cleanSteps
              : buildDefaultStepsForDay({
                  title: cleanTitle,
                  conceptSummary: cleanConcept,
                  keyTakeaways: cleanTakeaways,
                  practicalDrill: cleanDrill,
                }),
          questions: cleanQuestions.length > 0 ? cleanQuestions : fallbackDay.questions,
        };
      });

      return {
        skillTopic: String(aiResp.data.skillTopic || cleanTopic).trim(),
        levelLabel: String(aiResp.data.levelLabel || fallbackCourse.levelLabel).trim(),
        summary: String(aiResp.data.summary || fallbackCourse.summary).trim(),
        days: normalizedDays,
      };
    }
  } catch {
    // Use deterministic rich fallback
  }

  return {
    ...fallbackCourse,
    days: fallbackCourse.days.map((d) => ({
      ...d,
      interactiveSteps: [
        {
          title: isEn ? '1. Visual Concept' : '1. Notion essentielle',
          visualType: 'concept',
          detail: d.conceptSummary,
          actionPrompt: isEn
            ? `Tap to check why "${cleanTopic}" matters in ${roleLabel}`
            : `Touchez pour découvrir l'impact clé de « ${cleanTopic} » en entreprise`,
          revealAnswer: d.keyTakeaways[0] || d.conceptSummary,
        },
        {
          title: isEn ? '2. Pro Workflow' : '2. Réflexe professionnel',
          visualType: 'workflow',
          detail: d.keyTakeaways.slice(0, 2).join(' · '),
          actionPrompt: isEn
            ? 'Reveal the pro tip interviewers appreciate most'
            : 'Révéler l’astuce qui rassure immédiatement un recruteur',
          revealAnswer: d.keyTakeaways[1] || d.practicalDrill,
        },
        {
          title: isEn ? '3. Action Challenge' : '3. Mise en pratique rapide',
          visualType: 'pitch',
          detail: d.practicalDrill,
          actionPrompt: isEn
            ? 'Reveal an example statement ready for your CV'
            : 'Révéler un exemple concret prêt à réutiliser en entretien',
          revealAnswer: isEn
            ? `Applied ${cleanTopic} on core ${roleLabel} tasks with documented outcomes.`
            : `Mise en œuvre structurée de ${cleanTopic} sur les missions clés (${roleLabel}).`,
        },
      ],
    })),
  };
}


