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
  isEn: boolean;
}): VoiceTurnItem {
  const isGreeting = !params.userMessage || params.userMessage === '__START__';
  const map: Record<
    string,
    { greet: string; greetTr: string; replies: Array<{ text: string; tr: string }>; chips: string[]; hint: string }
  > = {
    en: {
      greet: `Hello! Let's practice "${params.scenario}" in English. Can you briefly introduce yourself and your current goal?`,
      greetTr: `Bonjour ! Pratiquons « ${params.scenario} » en anglais. Pouvez-vous vous présenter brièvement et préciser votre objectif ?`,
      replies: [
        {
          text: `Great answer! Can you share one concrete example or project from your recent experience?`,
          tr: `Très bonne réponse ! Pouvez-vous partager un exemple concret ou projet de votre expérience récente ?`,
        },
        {
          text: `Interesting! What is the main skill you want to highlight this week?`,
          tr: `Intéressant ! Quelle compétence principale souhaitez-vous mettre en avant cette semaine ?`,
        },
      ],
      chips: [
        'I am preparing for an international opportunity.',
        'My main goal is to speak more fluently.',
      ],
      hint: 'Articulez bien les consonnes finales et gardez un rythme posé.',
    },
    fr: {
      greet: `Bonjour ! Pratiquons « ${params.scenario} » à l'oral. Pouvez-vous vous présenter en deux phrases ?`,
      greetTr: `Présentez-vous en deux phrases simples.`,
      replies: [
        {
          text: `Très bien ! Pouvez-vous préciser un résultat concret que vous avez obtenu récemment ?`,
          tr: `Développez un résultat concret récent.`,
        },
      ],
      chips: ['Je développe actuellement mon projet professionnel.'],
      hint: 'Marquez clairement les liaisons naturelles.',
    },
    es: {
      greet: `¡Hola! Vamos a practicar "${params.scenario}". ¿Puedes presentarte brevemente y contarme tu objetivo?`,
      greetTr: `Bonjour ! Pratiquons « ${params.scenario} ». Peux-tu te présenter brièvement et expliquer ton objectif ?`,
      replies: [
        {
          text: `¡Muy bien! ¿Qué proyecto o experiencia reciente te gustaría destacar hoy?`,
          tr: `Très bien ! Quel projet ou expérience récente souhaites-tu mettre en avant aujourd'hui ?`,
        },
      ],
      chips: ['Quiero hablar español con más fluidez.'],
      hint: 'Prononcez distinctement chaque voyelle (a, e, i, o, u).',
    },
    de: {
      greet: `Hallo! Lass uns "${params.scenario}" üben. Kannst du dich kurz vorstellen?`,
      greetTr: `Bonjour ! Entraînons-nous sur « ${params.scenario} ». Peux-tu te présenter brièvement ?`,
      replies: [
        {
          text: `Sehr gut! Welches konkrete Ziel möchtest du als Nächstes erreichen?`,
          tr: `Très bien ! Quel objectif concret souhaites-tu atteindre ensuite ?`,
        },
      ],
      chips: ['Ich möchte flüssiger Deutsch sprechen.'],
      hint: 'Placez le verbe conjugué en 2e position.',
    },
    ar: {
      greet: `مرحباً! لنتدرب معاً على "${params.scenario}". هل يمكنك التعريف عن نفسك باختصار؟`,
      greetTr: `Bonjour ! Entraînons-nous sur « ${params.scenario} ». Peux-tu te présenter brièvement ?`,
      replies: [
        {
          text: `أحسنت! ما هو هدفك الأساسي هذا الأسبوع؟`,
          tr: `Bravo ! Quel est ton objectif principal cette semaine ?`,
        },
      ],
      chips: ['أرغب في التحدث بطلاقة وثقة.'],
      hint: 'Marquez bien les voyelles longues (ا / و / ي).',
    },
    pt: {
      greet: `Olá! Vamos praticar "${params.scenario}". Pode se apresentar em poucas palavras?`,
      greetTr: `Bonjour ! Pratiquons « ${params.scenario} ». Pouvez-vous vous présenter en quelques mots ?`,
      replies: [
        {
          text: `Excelente! Qual é o seu principal objetivo profissional este ano?`,
          tr: `Excellent ! Quel est votre principal objectif professionnel cette année ?`,
        },
      ],
      chips: ['Quero falar português com mais fluência.'],
      hint: 'Soignez les sons nasaux (« ão », « õe »).',
    },
    it: {
      greet: `Ciao! Esercitiamoci su "${params.scenario}". Puoi presentarti brevemente?`,
      greetTr: `Bonjour ! Pratiquons « ${params.scenario} ». Peux-tu te présenter brièvement ?`,
      replies: [
        {
          text: `Molto bene! Quale progetto recente vorresti raccontarmi?`,
          tr: `Très bien ! Quel projet récent aimerais-tu me raconter ?`,
        },
      ],
      chips: ['Voglio migliorare il mio italiano parlato.'],
      hint: 'Articulez bien les consonnes doubles et les voyelles finales.',
    },
    zh: {
      greet: `你好！我们来用中文练习“${params.scenario}”。可以简单介绍一下自己吗？`,
      greetTr: `Bonjour ! Pratiquons « ${params.scenario} » en mandarin. Peux-tu te présenter brièvement ?`,
      replies: [
        {
          text: `说得很好！你这周最想提升哪方面的能力呢？`,
          tr: `Très bien dit ! Quelle compétence veux-tu développer cette semaine ?`,
        },
      ],
      chips: ['我想提高中文口语流利度。'],
      hint: 'Veillez à bien prononcer les 4 tons sur chaque syllabe.',
    },
  };
  const tpl = map[params.langId] || map.en;
  const reply = tpl.replies[params.turnCount % tpl.replies.length];
  return {
    id: `t_local_${Date.now()}`,
    role: 'tutor',
    text: isGreeting ? tpl.greet : reply.text,
    translation: isGreeting ? tpl.greetTr : reply.tr,
    correctionTip: params.isEn
      ? 'Keep speaking naturally in full sentences.'
      : 'Continuez à répondre à voix haute en phrases complètes.',
    pronunciationHint: tpl.hint,
    suggestedReplies: tpl.chips,
    grammarScore: isGreeting ? 90 : 85,
  };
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

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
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

  const activeLang =
    TARGET_LANGUAGES.find((l) => l.id === selectedLangId) || TARGET_LANGUAGES[0];
  const activeScenarioLabel =
    customTopic.trim() ||
    (isEn
      ? SCENARIOS.find((s) => s.id === scenarioId)?.labelEn || 'Conversation'
      : SCENARIOS.find((s) => s.id === scenarioId)?.labelFr || 'Conversation');

  const stopAllAudioIo = () => {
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

  const speakTutorText = (text: string, bcp47: string, onDone?: () => void) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
      onDone?.();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = bcp47;
      utter.rate = speechRate;

      const voices = window.speechSynthesis.getVoices();
      const langPrefix = bcp47.split('-')[0].toLowerCase();
      const matchedVoice =
        voices.find((v) => v.lang.toLowerCase() === bcp47.toLowerCase()) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
      if (matchedVoice) {
        utter.voice = matchedVoice;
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
    setIsAiThinking(true);

    try {
      const res = await languageVoiceChatTurnRequest(bearerToken, {
        targetLanguage: activeLang.apiName,
        targetLanguageCode: activeLang.bcp47,
        level,
        scenario: activeScenarioLabel,
        userMessage: '__START__',
        history: [],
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
              onChange={(e) => setScenarioId(e.target.value)}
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
