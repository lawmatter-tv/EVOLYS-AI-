import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Globe,
  Headphones,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  Send,
  Square,
  Volume2,
} from 'lucide-react';
import { AppLanguage } from '../types';
import {
  getLanguageTtsAudioUrl,
  languageVoiceChatTurnRequest,
  transcribeLanguageAudioRequest,
} from '../utils/api';

interface LanguageVoiceStudioProps {
  language: AppLanguage;
  bearerToken: string | null;
  targetRole?: string;
}

interface TargetLanguageOption {
  id: string;
  labelFr: string;
  labelEn: string;
  apiName: string;
  bcp47: string;
}

const TARGET_LANGUAGES: TargetLanguageOption[] = [
  { id: 'en', labelFr: 'Anglais', labelEn: 'English', apiName: 'English', bcp47: 'en-US' },
  { id: 'fr', labelFr: 'Français', labelEn: 'French', apiName: 'French', bcp47: 'fr-FR' },
  { id: 'es', labelFr: 'Espagnol', labelEn: 'Spanish', apiName: 'Spanish', bcp47: 'es-ES' },
  { id: 'de', labelFr: 'Allemand', labelEn: 'German', apiName: 'German', bcp47: 'de-DE' },
  { id: 'ar', labelFr: 'Arabe', labelEn: 'Arabic', apiName: 'Arabic', bcp47: 'ar-SA' },
  { id: 'pt', labelFr: 'Portugais', labelEn: 'Portuguese', apiName: 'Portuguese', bcp47: 'pt-BR' },
  { id: 'it', labelFr: 'Italien', labelEn: 'Italian', apiName: 'Italian', bcp47: 'it-IT' },
  { id: 'zh', labelFr: 'Chinois (Mandarin)', labelEn: 'Mandarin Chinese', apiName: 'Chinese Mandarin', bcp47: 'zh-CN' },
];

const SCENARIOS = [
  {
    id: 'interview',
    labelFr: "Entretien d'embauche",
    labelEn: 'Job Interview Practice',
  },
  {
    id: 'daily',
    labelFr: 'Vie quotidienne & Voyage',
    labelEn: 'Daily Life & Travel',
  },
  {
    id: 'business',
    labelFr: 'Réunion client / Business',
    labelEn: 'Client Call & Business',
  },
  {
    id: 'scholarship',
    labelFr: "Soutenance Bourse d'études",
    labelEn: 'Scholarship Oral Defense',
  },
];

interface VoiceTurnItem {
  id: string;
  role: 'user' | 'tutor';
  text: string;
  translation?: string;
  correctionTip?: string;
  pronunciationHint?: string;
  suggestedReplies?: string[];
  grammarScore?: number;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function buildClientVoiceFallback(params: {
  langId: string;
  scenario: string;
  userMessage: string;
  turnCount: number;
  sessionSeed?: number;
  isEn: boolean;
}): VoiceTurnItem {
  const isGreeting = !params.userMessage || params.userMessage === '__START__';
  const seed = Number.isFinite(Number(params.sessionSeed)) ? Math.abs(Math.floor(Number(params.sessionSeed))) : 0;
  const map: Record<
    string,
    {
      greets: Array<{ text: string; tr: string }>;
      replies: Array<{ text: string; tr: string }>;
      chips: string[];
      hint: string;
    }
  > = {
    en: {
      greets: [
        {
          text: `Hello! Ready for a quick live chat about "${params.scenario}" in English? Can you introduce yourself briefly?`,
          tr: `Bonjour ! Prêt pour un échange en anglais sur « ${params.scenario} » ? Pouvez-vous vous présenter brièvement ?`,
        },
        {
          text: `Welcome! Let's jump into "${params.scenario}". What is your main goal or focus right now?`,
          tr: `Bienvenue ! Plongeons dans « ${params.scenario} ». Quel est votre objectif principal en ce moment ?`,
        },
        {
          text: `Good to hear you! Today we practice "${params.scenario}". How is your week going so far?`,
          tr: `Ravi de vous entendre ! Aujourd'hui pratiquons « ${params.scenario} ». Comment se passe votre semaine jusqu'ici ?`,
        },
      ],
      replies: [
        {
          text: `Great answer! Can you share one concrete example or project from your recent experience?`,
          tr: `Très bonne réponse ! Pouvez-vous partager un exemple concret ou projet de votre expérience récente ?`,
        },
        {
          text: `Interesting! What is the main skill you want to highlight this week?`,
          tr: `Intéressant ! Quelle compétence principale souhaitez-vous mettre en avant cette semaine ?`,
        },
        {
          text: `Clear point! What next step are you taking this month toward your goal?`,
          tr: `Point très clair ! Quelle prochaine étape prévoyez-vous ce mois-ci vers votre objectif ?`,
        },
      ],
      chips: [
        'I am preparing for an international opportunity.',
        'My main goal is to speak more fluently.',
      ],
      hint: 'Articulez bien les consonnes finales et gardez un rythme posé.',
    },
    fr: {
      greets: [
        {
          text: `Bonjour ! Pratiquons « ${params.scenario} » à l'oral. Pouvez-vous vous présenter en deux phrases ?`,
          tr: `Présentez-vous en deux phrases simples.`,
        },
        {
          text: `Bienvenue à l'oral ! Autour de « ${params.scenario} », quel objectif souhaitez-vous travailler en premier ?`,
          tr: `Précisez votre objectif prioritaire pour cette séance.`,
        },
      ],
      replies: [
        {
          text: `Très bien ! Pouvez-vous préciser un résultat concret que vous avez obtenu récemment ?`,
          tr: `Développez un résultat concret récent.`,
        },
        {
          text: `C'est fluide ! Quelle méthode utilisez-vous au quotidien pour progresser ?`,
          tr: `Expliquez votre méthode quotidienne.`,
        },
      ],
      chips: ['Je développe actuellement mon projet professionnel.'],
      hint: 'Marquez clairement les liaisons naturelles.',
    },
    es: {
      greets: [
        {
          text: `¡Hola! Vamos a practicar "${params.scenario}". ¿Puedes presentarte brevemente y contarme tu objetivo?`,
          tr: `Bonjour ! Pratiquons « ${params.scenario} ». Peux-tu te présenter brièvement et expliquer ton objectif ?`,
        },
        {
          text: `¡Bienvenido! Imaginemos una charla real sobre "${params.scenario}". ¿Qué te motiva más esta semana?`,
          tr: `Bienvenue ! Imaginons une vraie discussion sur « ${params.scenario} ». Qu'est-ce qui te motive le plus cette semaine ?`,
        },
      ],
      replies: [
        {
          text: `¡Muy bien! ¿Qué proyecto o experiencia reciente te gustaría destacar hoy?`,
          tr: `Très bien ! Quel projet ou expérience récente souhaites-tu mettre en avant aujourd'hui ?`,
        },
        {
          text: `¡Excelente! ¿Y cuál es el próximo paso concreto que vas a dar este mes?`,
          tr: `Excellent ! Et quelle est la prochaine étape concrète que tu vas franchir ce mois-ci ?`,
        },
      ],
      chips: ['Quiero hablar español con más fluidez.'],
      hint: 'Prononcez distinctement chaque voyelle (a, e, i, o, u).',
    },
    de: {
      greets: [
        {
          text: `Hallo! Lass uns "${params.scenario}" üben. Kannst du dich kurz vorstellen?`,
          tr: `Bonjour ! Entraînons-nous sur « ${params.scenario} ». Peux-tu te présenter brièvement ?`,
        },
        {
          text: `Willkommen! Zum Thema "${params.scenario}": Was ist gerade dein wichtigstes Ziel?`,
          tr: `Bienvenue ! Au sujet de « ${params.scenario} » : quel est ton objectif principal en ce moment ?`,
        },
      ],
      replies: [
        {
          text: `Sehr gut! Welches konkrete Ziel möchtest du als Nächstes erreichen?`,
          tr: `Très bien ! Quel objectif concret souhaites-tu atteindre ensuite ?`,
        },
        {
          text: `Das klingt überzeugend! Kannst du mir ein Beispiel aus deinem Alltag geben?`,
          tr: `Cela semble convaincant ! Peux-tu me donner un exemple de ton quotidien ?`,
        },
      ],
      chips: ['Ich möchte flüssiger Deutsch sprechen.'],
      hint: 'Placez le verbe conjugué en 2e position.',
    },
    ar: {
      greets: [
        {
          text: `مرحباً! لنتدرب معاً على "${params.scenario}". هل يمكنك التعريف عن نفسك باختصار؟`,
          tr: `Bonjour ! Entraînons-nous sur « ${params.scenario} ». Peux-tu te présenter brièvement ?`,
        },
        {
          text: `أهلاً بك! في موضوع "${params.scenario}"، ما هو أهم هدف تعمل عليه حالياً؟`,
          tr: `Bienvenue ! Sur le thème « ${params.scenario} », quel est l'objectif principal sur lequel tu travailles actuellement ?`,
        },
      ],
      replies: [
        {
          text: `أحسنت! ما هو هدفك الأساسي هذا الأسبوع؟`,
          tr: `Bravo ! Quel est ton objectif principal cette semaine ?`,
        },
        {
          text: `ممتاز! هل يمكنك ذكر مثال عملي من تجربتك الأخيرة؟`,
          tr: `Excellent ! Peux-tu citer un exemple concret de ton expérience récente ?`,
        },
      ],
      chips: ['أرغب في التحدث بطلاقة وثقة.'],
      hint: 'Marquez bien les voyelles longues (ا / و / ي).',
    },
    pt: {
      greets: [
        {
          text: `Olá! Vamos praticar "${params.scenario}" em português. Pode se apresentar em poucas palavras?`,
          tr: `Bonjour ! Pratiquons « ${params.scenario} » en portugais. Pouvez-vous vous présenter en quelques mots ?`,
        },
        {
          text: `Bem-vindo! Hoje vamos treinar "${params.scenario}". Qual é o seu principal objetivo agora?`,
          tr: `Bienvenue ! Aujourd'hui travaillons « ${params.scenario} ». Quel est votre principal objectif maintenant ?`,
        },
      ],
      replies: [
        {
          text: `Excelente! Qual é o seu principal objetivo profissional este ano?`,
          tr: `Excellent ! Quel est votre principal objectif professionnel cette année ?`,
        },
        {
          text: `Muito bem! Pode me contar um projeto recente do qual você se orgulha?`,
          tr: `Très bien ! Pouvez-vous me parler d'un projet récent dont vous êtes fier ?`,
        },
      ],
      chips: ['Quero falar português com mais fluência.'],
      hint: 'Soignez les sons nasaux (« ão », « õe »).',
    },
    it: {
      greets: [
        {
          text: `Ciao! Esercitiamoci su "${params.scenario}" in italiano. Puoi presentarti brevemente?`,
          tr: `Bonjour ! Pratiquons « ${params.scenario} » en italien. Peux-tu te présenter brièvement ?`,
        },
        {
          text: `Benvenuto! Oggi pratichiamo "${params.scenario}". Qual è il tuo obiettivo principale questo mese?`,
          tr: `Bienvenue ! Aujourd'hui pratiquons « ${params.scenario} ». Quel est ton objectif principal ce mois-ci ?`,
        },
      ],
      replies: [
        {
          text: `Molto bene! Quale progetto recente vorresti raccontarmi?`,
          tr: `Très bien ! Quel projet récent aimerais-tu me raconter ?`,
        },
        {
          text: `Ottima risposta! Qual è la sfida più interessante del tuo percorso?`,
          tr: `Excellente réponse ! Quel est le défi le plus intéressant de ton parcours ?`,
        },
      ],
      chips: ['Voglio migliorare il mio italiano parlato.'],
      hint: 'Articulez bien les consonnes doubles et les voyelles finales.',
    },
    zh: {
      greets: [
        {
          text: `你好！我们来用中文练习“${params.scenario}”。可以简单介绍一下自己吗？`,
          tr: `Bonjour ! Pratiquons « ${params.scenario} » en mandarin. Peux-tu te présenter brièvement ?`,
        },
        {
          text: `欢迎！今天围绕“${params.scenario}”练习对话。你最近最想实现的目标是什么？`,
          tr: `Bienvenue ! Aujourd'hui pratiquons « ${params.scenario} ». Quel objectif souhaites-tu le plus atteindre récemment ?`,
        },
      ],
      replies: [
        {
          text: `说得很好！你这周最想提升哪方面的能力呢？`,
          tr: `Très bien dit ! Quelle compétence veux-tu développer cette semaine ?`,
        },
        {
          text: `太棒了！能分享一个你最近完成的重要项目吗？`,
          tr: `Super ! Peux-tu partager un projet important que tu as réalisé récemment ?`,
        },
      ],
      chips: ['我想提高中文口语流利度。'],
      hint: 'Veillez à bien prononcer les 4 tons sur chaque syllabe.',
    },
  };
  const tpl = map[params.langId] || map.en;
  const greet = tpl.greets[(seed + params.turnCount) % tpl.greets.length];
  const reply = tpl.replies[(seed + params.turnCount) % tpl.replies.length];
  return {
    id: `t_local_${Date.now()}`,
    role: 'tutor',
    text: isGreeting ? greet.text : reply.text,
    translation: isGreeting ? greet.tr : reply.tr,
    correctionTip: params.isEn
      ? 'Keep speaking naturally in full sentences.'
      : 'Continuez à répondre à voix haute en phrases complètes.',
    pronunciationHint: tpl.hint,
    suggestedReplies: tpl.chips,
    grammarScore: isGreeting ? 90 : 85,
  };
}

function rankBrowserVoicesForLang(voices: SpeechSynthesisVoice[], bcp47: string): SpeechSynthesisVoice[] {
  const targetFull = bcp47.toLowerCase();
  const langPrefix = targetFull.split('-')[0];
  const matching = voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
  const scoreVoice = (v: SpeechSynthesisVoice): number => {
    const n = v.name.toLowerCase();
    let s = 0;
    if (v.lang.toLowerCase() === targetFull) s += 30;
    if (/(natural|neural|online|wavenet|studio)/i.test(n)) s += 50;
    if (/(google|microsoft|siri|enhanced|premium|daniel|am[eé]lie|thomas|monica|luciana|leila|tingting)/i.test(n)) s += 20;
    if (!v.localService) s += 10;
    return s;
  };
  return matching.sort((a, b) => scoreVoice(b) - scoreVoice(a));
}

export const LanguageVoiceStudio: React.FC<LanguageVoiceStudioProps> = ({
  language,
  bearerToken,
  targetRole,
}) => {
  const isEn = language === 'en';

  const [selectedLangId, setSelectedLangId] = useState<string>('en');
  const [level, setLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('intermediate');
  const [scenarioId, setScenarioId] = useState<string>('interview');
  const [customTopic, setCustomTopic] = useState<string>('');
  const [speechRate, setSpeechRate] = useState<0.85 | 1.0>(1.0);
  const [autoHandsFree, setAutoHandsFree] = useState<boolean>(true);
  const [showTranslations, setShowTranslations] = useState<boolean>(true);

  const [turns, setTurns] = useState<VoiceTurnItem[]>([]);
  const [sessionActive, setSessionActive] = useState<boolean>(false);
  const [isAiThinking, setIsAiThinking] = useState<boolean>(false);
  const [isAiSpeaking, setIsAiSpeaking] = useState<boolean>(false);
  const [isListening, setIsListening] = useState<boolean>(false);
  const [isRecordingClip, setIsRecordingClip] = useState<boolean>(false);
  const [liveTranscript, setLiveTranscript] = useState<string>('');
  const [manualInput, setManualInput] = useState<string>('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [sessionSeed, setSessionSeed] = useState<number>(() => Math.floor(Math.random() * 10000));
  const [micPermission, setMicPermission] = useState<'unknown' | 'prompt' | 'granted' | 'denied' | 'unsupported'>('unknown');
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceName, setSelectedVoiceName] = useState<string>('');

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const finalTranscriptBufferRef = useRef<string>('');
  const autoHandsFreeRef = useRef<boolean>(autoHandsFree);
  const sessionActiveRef = useRef<boolean>(sessionActive);
  const turnsRef = useRef<VoiceTurnItem[]>(turns);
  const endScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    autoHandsFreeRef.current = autoHandsFree;
  }, [autoHandsFree]);

  useEffect(() => {
    sessionActiveRef.current = sessionActive;
  }, [sessionActive]);

  useEffect(() => {
    turnsRef.current = turns;
    endScrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [turns]);

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicPermission('unsupported');
      return;
    }
    let mounted = true;
    const checkMic = async () => {
      try {
        const perm = await navigator.permissions?.query({ name: 'microphone' as PermissionName });
        if (perm && mounted) {
          setMicPermission(perm.state === 'granted' ? 'granted' : perm.state === 'denied' ? 'denied' : 'prompt');
          perm.onchange = () => {
            if (!mounted) return;
            setMicPermission(perm.state === 'granted' ? 'granted' : perm.state === 'denied' ? 'denied' : 'prompt');
          };
        } else if (mounted) {
          setMicPermission('prompt');
        }
      } catch {
        if (mounted) setMicPermission('prompt');
      }
    };
    void checkMic();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      const all = window.speechSynthesis.getVoices();
      if (all.length > 0) setAvailableVoices(all);
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const activeLang =
    TARGET_LANGUAGES.find((l) => l.id === selectedLangId) || TARGET_LANGUAGES[0];
  const rankedVoicesForLang = rankBrowserVoicesForLang(availableVoices, activeLang.bcp47);

  const activeScenarioLabel =
    customTopic.trim() ||
    (isEn
      ? SCENARIOS.find((s) => s.id === scenarioId)?.labelEn || 'Conversation'
      : SCENARIOS.find((s) => s.id === scenarioId)?.labelFr || 'Conversation');

  const requestNativeMicPermission = async (): Promise<boolean> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicPermission('unsupported');
      setVoiceError(
        isEn
          ? 'Microphone hardware access is not supported on this device/browser.'
          : "L'accès micro matériel n'est pas supporté sur ce navigateur."
      );
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicPermission('granted');
      setVoiceError(null);
      return true;
    } catch {
      setMicPermission('denied');
      setVoiceError(
        isEn
          ? 'Microphone access denied. Enable microphone permission in your phone or browser settings.'
          : "Autorisation du microphone refusée. Activez le micro dans les réglages de votre téléphone ou navigateur."
      );
      return false;
    }
  };

  const stopAllAudioIo = () => {
    if (audioPlayerRef.current) {
      try {
        audioPlayerRef.current.pause();
        audioPlayerRef.current.src = '';
      } catch {
        // ignore
      }
      audioPlayerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsAiSpeaking(false);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setIsListening(false);
    setIsRecordingClip(false);
  };

  useEffect(() => {
    return () => {
      stopAllAudioIo();
    };
  }, []);

  const speakWithBrowserFallback = (text: string, bcp47: string, onDone?: () => void) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
      setIsAiSpeaking(false);
      onDone?.();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = bcp47;
      utter.rate = speechRate;

      const ranked = rankBrowserVoicesForLang(window.speechSynthesis.getVoices(), bcp47);
      const preferredVoice =
        (selectedVoiceName && ranked.find((v) => v.name === selectedVoiceName)) || ranked[0];
      if (preferredVoice) {
        utter.voice = preferredVoice;
      }

      utter.onstart = () => setIsAiSpeaking(true);
      utter.onend = () => {
        setIsAiSpeaking(false);
        onDone?.();
      };
      utter.onerror = () => {
        setIsAiSpeaking(false);
        onDone?.();
      };

      setIsAiSpeaking(true);
      window.speechSynthesis.speak(utter);
    } catch {
      setIsAiSpeaking(false);
      onDone?.();
    }
  };

  const speakTutorText = (text: string, bcp47: string, onDone?: () => void) => {
    const trimmed = text.trim();
    if (typeof window === 'undefined' || !trimmed) {
      onDone?.();
      return;
    }
    if (audioPlayerRef.current) {
      try {
        audioPlayerRef.current.pause();
      } catch {
        // ignore
      }
      audioPlayerRef.current = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    // Prefer natural neural TTS stream for natural human-like pronunciation, with smooth browser voice fallback
    if (trimmed.length <= 320 && !selectedVoiceName) {
      try {
        const audio = new Audio(getLanguageTtsAudioUrl(trimmed, bcp47));
        audio.playbackRate = speechRate;
        audioPlayerRef.current = audio;
        let finished = false;
        const cleanup = (cb?: () => void) => {
          if (finished) return;
          finished = true;
          if (audioPlayerRef.current === audio) audioPlayerRef.current = null;
          setIsAiSpeaking(false);
          cb?.();
        };
        audio.onplaying = () => setIsAiSpeaking(true);
        audio.onended = () => cleanup(onDone);
        audio.onerror = () => {
          if (finished) return;
          finished = true;
          if (audioPlayerRef.current === audio) audioPlayerRef.current = null;
          speakWithBrowserFallback(trimmed, bcp47, onDone);
        };
        setIsAiSpeaking(true);
        void audio.play().catch(() => {
          if (finished) return;
          finished = true;
          if (audioPlayerRef.current === audio) audioPlayerRef.current = null;
          speakWithBrowserFallback(trimmed, bcp47, onDone);
        });
        return;
      } catch {
        // Fall through cleanly to ranked browser voice
      }
    }

    speakWithBrowserFallback(trimmed, bcp47, onDone);
  };

  const sendUserUtterance = async (spokenText: string) => {
    const clean = spokenText.trim();
    if (!clean || isAiThinking) return;

    setVoiceError(null);
    setLiveTranscript('');
    setManualInput('');

    const userTurn: VoiceTurnItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: clean,
    };
    const nextHistory = [...turnsRef.current, userTurn];
    setTurns(nextHistory);
    setIsAiThinking(true);

    try {
      const res = await languageVoiceChatTurnRequest(bearerToken, {
        targetLanguage: activeLang.apiName,
        targetLanguageCode: activeLang.bcp47,
        level,
        scenario: activeScenarioLabel,
        userMessage: clean,
        history: nextHistory.slice(-8).map((t) => ({ role: t.role, text: t.text })),
        sessionSeed,
        scenarioId,
        uiLanguage: language,
      });

      const tutorTurn: VoiceTurnItem = {
        id: `t_${Date.now()}`,
        role: 'tutor',
        text: res.replyText,
        translation: res.translation,
        correctionTip: res.correctionTip,
        pronunciationHint: res.pronunciationHint,
        suggestedReplies: res.suggestedReplies,
        grammarScore: res.grammarScore,
      };
      setTurns((prev) => [...prev, tutorTurn]);
      setIsAiThinking(false);

      speakTutorText(res.replyText, activeLang.bcp47, () => {
        if (autoHandsFreeRef.current && sessionActiveRef.current) {
          startMicrophoneCapture();
        }
      });
    } catch {
      const fallbackTurn = buildClientVoiceFallback({
        langId: activeLang.id,
        scenario: activeScenarioLabel,
        userMessage: clean,
        turnCount: nextHistory.length,
        sessionSeed,
        isEn,
      });
      setTurns((prev) => [...prev, fallbackTurn]);
      setIsAiThinking(false);
      speakTutorText(fallbackTurn.text, activeLang.bcp47, () => {
        if (autoHandsFreeRef.current && sessionActiveRef.current) {
          startMicrophoneCapture();
        }
      });
    }
  };

  const startMicrophoneCapture = () => {
    setVoiceError(null);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setIsAiSpeaking(false);
    }

    const RecognitionCtor = getSpeechRecognitionCtor();
    if (RecognitionCtor) {
      try {
        if (recognitionRef.current) {
          recognitionRef.current.abort();
        }
        const rec = new RecognitionCtor();
        rec.lang = activeLang.bcp47;
        rec.interimResults = true;
        rec.continuous = false;
        rec.maxAlternatives = 1;
        finalTranscriptBufferRef.current = '';
        setLiveTranscript('');

        rec.onresult = (ev: BrowserSpeechRecognitionEvent) => {
          let interim = '';
          let finals = finalTranscriptBufferRef.current;
          for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
            const chunk = ev.results[i][0]?.transcript || '';
            if (ev.results[i].isFinal) {
              finals = `${finals} ${chunk}`.trim();
            } else {
              interim = `${interim} ${chunk}`.trim();
            }
          }
          finalTranscriptBufferRef.current = finals;
          setLiveTranscript(`${finals} ${interim}`.trim());
        };

        rec.onerror = (ev) => {
          setIsListening(false);
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            setVoiceError(
              isEn
                ? 'Microphone access blocked. Allow microphone permission or type below.'
                : 'Accès micro refusé. Autorisez le microphone dans votre navigateur ou saisissez votre phrase ci-dessous.'
            );
          } else if (ev.error && ev.error !== 'no-speech' && ev.error !== 'aborted') {
            setVoiceError(
              isEn
                ? `Voice recognition error (${ev.error}). Try speaking closer or type below.`
                : `Capture vocale interrompue (${ev.error}). Réessayez ou saisissez ci-dessous.`
            );
          }
        };

        rec.onend = () => {
          setIsListening(false);
          const captured = finalTranscriptBufferRef.current.trim();
          finalTranscriptBufferRef.current = '';
          if (captured) {
            void sendUserUtterance(captured);
          }
        };

        recognitionRef.current = rec;
        rec.start();
        setIsListening(true);
        return;
      } catch {
        setIsListening(false);
      }
    }

    // Fallback for browsers without SpeechRecognition: MediaRecorder -> Open-source Whisper transcription
    void startAudioClipFallback();
  };

  const startAudioClipFallback = async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError(
        isEn
          ? 'Browser voice capture unavailable here. Type your sentence below to hear the AI reply.'
          : "La capture micro n'est pas supportée sur ce navigateur. Saisissez votre phrase ci-dessous pour écouter la réponse de l'IA."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        setIsRecordingClip(false);
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size < 300) return;

        setIsAiThinking(true);
        try {
          const base64Data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Audio read error'));
            reader.readAsDataURL(blob);
          });
          const tr = await transcribeLanguageAudioRequest(bearerToken, {
            audioBase64: base64Data,
            mimeType: blob.type || 'audio/webm',
            targetLanguageCode: activeLang.bcp47,
          });
          setIsAiThinking(false);
          if (tr.transcript?.trim()) {
            void sendUserUtterance(tr.transcript.trim());
          }
        } catch (err) {
          setIsAiThinking(false);
          setVoiceError(
            err instanceof Error
              ? err.message
              : isEn
                ? 'Could not transcribe audio clip. Please type below.'
                : 'Impossible de transcrire ce clip audio. Saisissez votre phrase ci-dessous.'
          );
        }
      };

      recorder.start();
      setIsRecordingClip(true);
    } catch {
      setVoiceError(
        isEn
          ? 'Microphone permission denied. Enable microphone or type below.'
          : 'Autorisation microphone refusée. Vous pouvez aussi écrire votre réponse ci-dessous.'
      );
    }
  };

  const stopMicrophoneCapture = () => {
    if (recognitionRef.current && isListening) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
    }
    if (mediaRecorderRef.current && isRecordingClip && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
      setIsRecordingClip(false);
    }
  };

  const handleStartConversation = async () => {
    stopAllAudioIo();
    setVoiceError(null);
    setTurns([]);
    setSessionActive(true);
    sessionActiveRef.current = true;
    const nextSeed = sessionSeed + Math.floor(1 + Math.random() * 19);
    setSessionSeed(nextSeed);
    if (micPermission === 'prompt' || micPermission === 'unknown') {
      void requestNativeMicPermission();
    }
    setIsAiThinking(true);

    try {
      const res = await languageVoiceChatTurnRequest(bearerToken, {
        targetLanguage: activeLang.apiName,
        targetLanguageCode: activeLang.bcp47,
        level,
        scenario: activeScenarioLabel,
        userMessage: '__START__',
        history: [],
        sessionSeed: nextSeed,
        scenarioId,
        uiLanguage: language,
      });

      const openingTurn: VoiceTurnItem = {
        id: `t_init_${Date.now()}`,
        role: 'tutor',
        text: res.replyText,
        translation: res.translation,
        correctionTip: res.correctionTip,
        pronunciationHint: res.pronunciationHint,
        suggestedReplies: res.suggestedReplies,
        grammarScore: res.grammarScore,
      };
      setTurns([openingTurn]);
      setIsAiThinking(false);

      speakTutorText(res.replyText, activeLang.bcp47, () => {
        if (autoHandsFreeRef.current && sessionActiveRef.current) {
          startMicrophoneCapture();
        }
      });
    } catch {
      const fallbackOpening = buildClientVoiceFallback({
        langId: activeLang.id,
        scenario: activeScenarioLabel,
        userMessage: '__START__',
        turnCount: 0,
        sessionSeed: nextSeed,
        isEn,
      });
      setTurns([fallbackOpening]);
      setIsAiThinking(false);
      speakTutorText(fallbackOpening.text, activeLang.bcp47, () => {
        if (autoHandsFreeRef.current && sessionActiveRef.current) {
          startMicrophoneCapture();
        }
      });
    }
  };

  const lastTutorTurn = [...turns].reverse().find((t) => t.role === 'tutor');

  return (
    <div className="max-w-4xl space-y-5 animate-evolys-enter">
      {/* Header & Language Configuration */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--accent-text)]">
              <Headphones className="w-4 h-4" />
              <span>
                {isEn
                  ? 'Live Two-Way Audio Language Tutor (Open-Source)'
                  : 'Échange Audio Bilingue en Direct (Modèle Open Source)'}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
              {isEn
                ? 'Speak & Practice Languages Face-to-Face'
                : 'Pratiquer une langue à l’oral avec l’IA'}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
              {isEn
                ? 'Speak aloud in your target language. Your tutor listens, replies out loud naturally, corrects your phrasing, and guides your pronunciation.'
                : 'Parlez à voix haute dans la langue choisie : l’IA vous répond à l’oral, corrige vos tournures, traduit si besoin et entraîne votre prononciation.'}
            </p>
          </div>

          {targetRole && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <Globe className="w-3.5 h-3.5" />
              {targetRole}
            </span>
          )}
        </div>

        {/* Language, Level, Scenario Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[var(--text-secondary)]">
              {isEn ? 'Language to speak' : 'Langue à pratiquer'}
            </label>
            <select
              value={selectedLangId}
              onChange={(e) => {
                setSelectedLangId(e.target.value);
                setSelectedVoiceName('');
                setSessionSeed((s) => s + 1);
                stopAllAudioIo();
                setSessionActive(false);
              }}
              className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
            >
              {TARGET_LANGUAGES.map((langOpt) => (
                <option key={langOpt.id} value={langOpt.id}>
                  {isEn ? langOpt.labelEn : langOpt.labelFr}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[var(--text-secondary)]">
              {isEn ? 'Your speaking level' : 'Votre niveau'}
            </label>
            <select
              value={level}
              onChange={(e) =>
                setLevel(e.target.value as 'beginner' | 'intermediate' | 'advanced')
              }
              className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
            >
              <option value="beginner">
                {isEn ? 'Beginner (A1–A2)' : 'Débutant (A1–A2)'}
              </option>
              <option value="intermediate">
                {isEn ? 'Intermediate (B1–B2)' : 'Intermédiaire (B1–B2)'}
              </option>
              <option value="advanced">
                {isEn ? 'Advanced (C1)' : 'Avancé (C1)'}
              </option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[var(--text-secondary)]">
              {isEn ? 'Conversation scenario' : 'Contexte de dialogue'}
            </label>
            <select
              value={scenarioId}
              onChange={(e) => {
                setScenarioId(e.target.value);
                setSessionSeed((s) => s + 1);
              }}
              className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
            >
              {SCENARIOS.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {isEn ? sc.labelEn : sc.labelFr}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Native Device Microphone Authorization & Voice Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-[16px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)]">
          <div className="flex items-center gap-2.5 text-xs">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                micPermission === 'granted'
                  ? 'bg-emerald-500/15 text-emerald-600'
                  : micPermission === 'denied'
                    ? 'bg-rose-500/15 text-rose-600'
                    : 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
              }`}
            >
              <Mic className="w-4 h-4" />
            </div>
            <div>
              <p className="font-semibold text-[var(--text-primary)]">
                {micPermission === 'granted'
                  ? isEn
                    ? 'Device microphone authorized'
                    : 'Microphone natif autorisé'
                  : micPermission === 'denied'
                    ? isEn
                      ? 'Microphone blocked in browser settings'
                      : 'Micro bloqué dans les réglages navigateur'
                    : micPermission === 'unsupported'
                      ? isEn
                        ? 'Microphone unavailable — use text input'
                        : 'Micro non disponible — saisie texte active'
                      : isEn
                        ? 'Authorize your phone/PC microphone before speaking'
                        : 'Autorisez le microphone natif de votre appareil pour parler en direct'}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {micPermission === 'granted'
                  ? isEn
                    ? 'Ready for live two-way voice exchange.'
                    : 'Prêt pour une conversation vocale bidirectionnelle fluide.'
                  : isEn
                    ? 'Grants clean audio capture for automatic speech recognition.'
                    : 'Facilite la détection vocale naturelle dès votre prise de parole.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {micPermission !== 'granted' && micPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={() => void requestNativeMicPermission()}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>{isEn ? 'Allow Microphone' : 'Autoriser le micro natif'}</span>
              </button>
            )}

            {rankedVoicesForLang.length > 0 && (
              <select
                value={selectedVoiceName}
                onChange={(e) => setSelectedVoiceName(e.target.value)}
                aria-label={isEn ? 'Preferred Voice' : 'Voix préférée'}
                className="min-h-[36px] max-w-[200px] px-2.5 py-1 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl text-[var(--text-primary)] outline-none"
              >
                <option value="">
                  {isEn ? 'Natural Audio Voice (Auto)' : 'Voix naturelle (Auto)'}
                </option>
                {rankedVoicesForLang.slice(0, 8).map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name.replace(/Microsoft |Google /i, '').slice(0, 28)}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <input
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder={
              isEn
                ? 'Optional custom topic (e.g. Negotiating salary, Ordering at a cafe...)'
                : 'Sujet personnalisé optionnel (ex : Négocier un contrat, Hôtel, Présentation projet...)'
            }
            className="flex-1 min-w-[220px] min-h-[40px] px-3.5 py-2 text-xs sm:text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
          />

          <button
            type="button"
            disabled={isAiThinking}
            onClick={() => void handleStartConversation()}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-all whitespace-nowrap"
          >
            {isAiThinking && !sessionActive ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : sessionActive ? (
              <RefreshCw className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            <span>
              {sessionActive
                ? isEn
                  ? 'Restart Audio Session'
                  : 'Nouvelle session audio'
                : isEn
                  ? 'Start Voice Conversation'
                  : 'Démarrer l’échange vocal'}
            </span>
          </button>
        </div>

        {/* Voice Controls Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoHandsFree}
                onChange={(e) => setAutoHandsFree(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)] rounded"
              />
              <span className="font-medium text-[var(--text-primary)]">
                {isEn
                  ? 'Continuous hands-free turn-taking'
                  : 'Dialogue continu (réactive mon micro après chaque réponse)'}
              </span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showTranslations}
                onChange={(e) => setShowTranslations(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)] rounded"
              />
              <span>{isEn ? 'Show translations' : 'Afficher traduction'}</span>
            </label>
          </div>

          <div className="inline-flex items-center gap-1.5">
            <span>{isEn ? 'Voice speed:' : 'Vitesse audio :'}</span>
            {([0.85, 1.0] as const).map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => setSpeechRate(rate)}
                className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer ${
                  speechRate === rate
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-grouped)] text-[var(--text-secondary)]'
                }`}
              >
                {rate === 0.85 ? (isEn ? '0.85x Slow' : '0.85x Lent') : '1.0x Normal'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {voiceError && (
        <div
          role="alert"
          className="p-3.5 rounded-[16px] text-xs sm:text-sm border border-[var(--border-hairline)]"
          style={{ backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }}
        >
          {voiceError}
        </div>
      )}

      {/* Active Dialogue Arena */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-6 space-y-4">
        {/* Live Voice Status & Big Mic Button */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 rounded-[18px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)]">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              disabled={isAiThinking}
              onClick={() => {
                if (!sessionActive) {
                  void handleStartConversation();
                  return;
                }
                if (isListening || isRecordingClip) {
                  stopMicrophoneCapture();
                } else {
                  startMicrophoneCapture();
                }
              }}
              className={`w-14 h-14 rounded-full flex items-center justify-center transition-all cursor-pointer shrink-0 ${
                isListening || isRecordingClip
                  ? 'bg-rose-600 text-white animate-pulse shadow-md'
                  : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white shadow-sm'
              }`}
              aria-label={
                isListening || isRecordingClip
                  ? isEn
                    ? 'Stop speaking'
                    : 'Arrêter le micro'
                  : isEn
                    ? 'Speak now'
                    : 'Parler maintenant'
              }
            >
              {isListening || isRecordingClip ? (
                <MicOff className="w-6 h-6" />
              ) : (
                <Mic className="w-6 h-6" />
              )}
            </button>

            <div className="space-y-0.5">
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {isAiThinking
                  ? isEn
                    ? 'Tutor is preparing a reply...'
                    : 'Le tuteur prépare sa réponse...'
                  : isAiSpeaking
                    ? isEn
                      ? `Speaking in ${activeLang.labelEn}...`
                      : `L'IA vous parle en ${activeLang.labelFr}...`
                    : isListening || isRecordingClip
                      ? isEn
                        ? 'Listening to you — speak aloud!'
                        : 'À vous ! Parlez clairement dans votre micro...'
                      : sessionActive
                        ? isEn
                          ? 'Tap the microphone to reply out loud'
                          : 'Appuyez sur le micro pour répondre à voix haute'
                        : isEn
                          ? 'Press Start to hear your first spoken prompt'
                          : 'Cliquez sur Démarrer pour entendre la première question'}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {liveTranscript ? (
                  <span className="italic text-[var(--text-primary)]">« {liveTranscript} »</span>
                ) : (
                  <span>
                    {activeLang.labelFr} ({activeLang.bcp47}) ·{' '}
                    {activeScenarioLabel}
                  </span>
                )}
              </p>
            </div>
          </div>

          {isAiSpeaking && (
            <button
              type="button"
              onClick={() => {
                if (audioPlayerRef.current) {
                  try {
                    audioPlayerRef.current.pause();
                    audioPlayerRef.current.src = '';
                  } catch {
                    // ignore
                  }
                  audioPlayerRef.current = null;
                }
                if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                  window.speechSynthesis.cancel();
                }
                setIsAiSpeaking(false);
              }}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              <span>{isEn ? 'Stop Audio' : 'Couper la voix'}</span>
            </button>
          )}
        </div>

        {/* Conversation Feed */}
        {turns.length === 0 ? (
          <div className="py-10 text-center space-y-2 text-xs sm:text-sm text-[var(--text-secondary)]">
            <MessageSquare className="w-7 h-7 mx-auto text-[var(--accent-text)] opacity-80" />
            <p className="font-medium text-[var(--text-primary)]">
              {isEn
                ? 'Ready for your live audio dialogue.'
                : 'Prêt pour votre échange audio interactif.'}
            </p>
            <p className="max-w-md mx-auto">
              {isEn
                ? 'Choose your language above and tap Start Voice Conversation. You and the AI tutor will speak naturally turn by turn.'
                : 'Choisissez la langue souhaitée puis lancez la session : vous et le tuteur IA vous parlez chacun à votre tour.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3 max-h-[430px] overflow-y-auto pr-1">
            {turns.map((turn) => (
              <div
                key={turn.id}
                className={`p-4 rounded-[18px] border space-y-2 ${
                  turn.role === 'tutor'
                    ? 'bg-[var(--bg-grouped)] border-[var(--border-hairline)]'
                    : 'bg-[var(--accent-soft)] border-[var(--accent)]/30 ml-6 sm:ml-14'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--accent-text)]">
                    {turn.role === 'tutor'
                      ? isEn
                        ? `Tutor · ${activeLang.labelEn}`
                        : `Tuteur · ${activeLang.labelFr}`
                      : isEn
                        ? 'You (Spoken)'
                        : 'Vous (Oral)'}
                  </span>

                  <div className="flex items-center gap-2">
                    {turn.role === 'tutor' && typeof turn.grammarScore === 'number' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold font-mono-tabular text-[var(--status-ok)]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {turn.grammarScore}/100
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => speakTutorText(turn.text, activeLang.bcp47)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      <span>{isEn ? 'Listen' : 'Écouter'}</span>
                    </button>
                  </div>
                </div>

                <p className="text-sm font-medium text-[var(--text-primary)] leading-relaxed">
                  {turn.text}
                </p>

                {turn.role === 'tutor' && showTranslations && turn.translation && (
                  <p className="text-xs text-[var(--text-secondary)] italic">
                    {turn.translation}
                  </p>
                )}

                {turn.role === 'tutor' && (turn.correctionTip || turn.pronunciationHint) && (
                  <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {turn.correctionTip && (
                      <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                        <p className="font-semibold text-[var(--accent-text)] mb-0.5">
                          {isEn ? 'Coach Feedback' : 'Conseil & Correction'}
                        </p>
                        <p className="text-[var(--text-secondary)]">{turn.correctionTip}</p>
                      </div>
                    )}
                    {turn.pronunciationHint && (
                      <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                        <p className="font-semibold text-[var(--text-primary)] mb-0.5">
                          {isEn ? 'Pronunciation Tip' : 'Astuce prononciation'}
                        </p>
                        <p className="text-[var(--text-secondary)]">{turn.pronunciationHint}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            <div ref={endScrollRef} />
          </div>
        )}

        {/* Helpful Suggested Spoken Replies */}
        {lastTutorTurn?.suggestedReplies && lastTutorTurn.suggestedReplies.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
              {isEn
                ? 'Need inspiration? Tap a phrase to listen or reply directly:'
                : 'Idées de réponses (cliquez pour envoyer ou répétez-les au micro) :'}
            </p>
            <div className="flex flex-wrap gap-2">
              {lastTutorTurn.suggestedReplies.map((chip, idx) => (
                <div
                  key={idx}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-grouped)] px-2.5 py-1.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => speakTutorText(chip, activeLang.bcp47)}
                    className="p-0.5 text-[var(--accent-text)] hover:opacity-80 cursor-pointer"
                    title={isEn ? 'Hear pronunciation' : 'Écouter la prononciation'}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isAiThinking}
                    onClick={() => void sendUserUtterance(chip)}
                    className="text-left font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] cursor-pointer"
                  >
                    {chip}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Text Backup Input (usable if in quiet room) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (manualInput.trim()) {
              if (!sessionActive) setSessionActive(true);
              void sendUserUtterance(manualInput);
            }
          }}
          className="flex items-center gap-2 pt-2 border-t border-[var(--border-hairline)]"
        >
          <input
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder={
              isEn
                ? `Or type a reply in ${activeLang.labelEn}...`
                : `Ou écrivez votre phrase en ${activeLang.labelFr} (l'IA vous répondra à l'oral)...`
            }
            className="flex-1 min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl text-[var(--text-primary)]"
          />
          <button
            type="submit"
            disabled={isAiThinking || !manualInput.trim()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {isAiThinking ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span>{isEn ? 'Send' : 'Envoyer'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
