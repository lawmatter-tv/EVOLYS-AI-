import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  Camera,
  CheckCircle2,
  ChevronRight,
  FileText,
  FileUp,
  Globe,
  Linkedin,
  Loader2,
  Lock,
  Mic,
  Plus,
  RotateCcw,
  Square,
  Target,
  Trash2,
  Upload,
} from 'lucide-react';
import { AppLanguage, CandidateApplication, SavedCvHistoryItem, UserAccountProfile } from '../types';
import { SAMPLE_CVS } from '../data/sampleCv';
import {
  connectLinkedInViaOAuthPopup,
  getLinkedInStatusRequest,
  importLinkedInUrlRequest,
  LinkedInProfilePayload,
} from '../utils/api';
import { CollapsibleSection } from './CollapsibleSection';

export interface CreateCvFromScratchPayload {
  mode: 'text' | 'form' | 'qa';
  rawText?: string;
  formData?: {
    fullName?: string;
    email?: string;
    phone?: string;
    location?: string;
    headline?: string;
    summary?: string;
    skills?: string[];
    languages?: string[];
    interests?: string[];
    additionalInfo?: string;
    experiences?: Array<{ role: string; company: string; period: string; achievements: string[] }>;
    education?: Array<{ degree: string; institution: string; period: string }>;
  };
  qaAnswers?: Record<string, string>;
}

interface ImportLandingProps {
  language: AppLanguage;
  targetRole: string;
  onTargetRoleChange: (val: string) => void;
  isAnalyzing: boolean;
  error: string | null;
  onAnalyzeFile: (file: File) => void;
  onAnalyzeText: (text: string, fileName: string) => void;
  onCreateCvFromScratch?: (payload: CreateCvFromScratchPayload) => void;
  onCreateFromVoice?: (payload: { audioBase64: string; mimeType: string }) => void;
  voiceTranscript?: string | null;
  history: SavedCvHistoryItem[];
  onSelectHistory: (item: SavedCvHistoryItem) => void;
  currentUser?: UserAccountProfile | null;
  redeemedLinkedInProfile?: LinkedInProfilePayload | null;
  isBusinessUpgradeRequired?: boolean;
  onOpenBusinessUpgrade?: () => void;
  applications?: CandidateApplication[];
  onOpenApplications?: () => void;
}

export const ImportLanding: React.FC<ImportLandingProps> = ({
  language,
  targetRole,
  onTargetRoleChange,
  isAnalyzing,
  error,
  onAnalyzeFile,
  onAnalyzeText,
  onCreateCvFromScratch,
  onCreateFromVoice,
  voiceTranscript,
  history,
  onSelectHistory,
  currentUser,
  redeemedLinkedInProfile,
  isBusinessUpgradeRequired,
  onOpenBusinessUpgrade,
  applications = [],
  onOpenApplications,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoUploadInputRef = useRef<HTMLInputElement | null>(null);
  const audioUploadInputRef = useRef<HTMLInputElement | null>(null);
  const liUrlInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const voiceTimerRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const [inputMode, setInputMode] = useState<'file' | 'photo' | 'voice' | 'paste' | 'linkedin' | 'create'>('file');
  const [pastedText, setPastedText] = useState('');
  const [pastedTitle, setPastedTitle] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [analysisStep, setAnalysisStep] = useState(0);

  // Photo CV capture state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedPhotoUrl, setCapturedPhotoUrl] = useState<string | null>(null);
  const [capturedPhotoFile, setCapturedPhotoFile] = useState<File | null>(null);

  // Voice Note CV state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioMimeType, setAudioMimeType] = useState<string>('audio/webm');
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Create CV From Scratch state (for users without an existing CV)
  const [createSubMode, setCreateSubMode] = useState<'form' | 'qa' | 'text'>('form');
  const [scratchName, setScratchName] = useState('');
  const [scratchEmail, setScratchEmail] = useState('');
  const [scratchPhone, setScratchPhone] = useState('');
  const [scratchLocation, setScratchLocation] = useState('');
  const [scratchHeadline, setScratchHeadline] = useState('');
  const [scratchSummary, setScratchSummary] = useState('');
  const [scratchSkills, setScratchSkills] = useState('');
  const [scratchLanguages, setScratchLanguages] = useState('Français');
  const [scratchInterests, setScratchInterests] = useState('');
  const [scratchAdditionalInfo, setScratchAdditionalInfo] = useState('');
  const [scratchExps, setScratchExps] = useState<
    Array<{ role: string; company: string; period: string; achievementsText: string }>
  >([{ role: '', company: '', period: '', achievementsText: '' }]);
  const [scratchEdus, setScratchEdus] = useState<
    Array<{ degree: string; institution: string; period: string }>
  >([{ degree: '', institution: '', period: '' }]);
  const [scratchRawNotes, setScratchRawNotes] = useState('');
  const [qaStep, setQaStep] = useState(0);
  const [qaAnswers, setQaAnswers] = useState<Record<string, string>>({
    identity: '',
    goal: '',
    experiences: '',
    education: '',
    skills: '',
    languages: '',
    interests: '',
    additionalInfo: '',
  });
  const [scratchError, setScratchError] = useState<string | null>(null);

  const [liStatus, setLiStatus] = useState<{
    configured: boolean;
    redirectUri: string;
  } | null>(null);
  const [liLoading, setLiLoading] = useState(false);
  const [liUrl, setLiUrl] = useState('');
  const [liUrlLoading, setLiUrlLoading] = useState(false);
  const [liNotice, setLiNotice] = useState<string | null>(null);
  const [liError, setLiError] = useState<string | null>(null);
  const [liProfile, setLiProfile] = useState<LinkedInProfilePayload | null>(null);
  const [liName, setLiName] = useState('');
  const [liEmail, setLiEmail] = useState('');
  const [liHeadline, setLiHeadline] = useState('');
  const [liLocation, setLiLocation] = useState('');
  const [liBodyText, setLiBodyText] = useState('');

  const isEn = language === 'en';

  useEffect(() => {
    if (!isAnalyzing) {
      setAnalysisStep(0);
      return;
    }
    setAnalysisStep(1);
    const t1 = setTimeout(() => setAnalysisStep(2), 1800);
    const t2 = setTimeout(() => setAnalysisStep(3), 4000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [isAnalyzing]);

  const analysisSteps = isEn
    ? [
        'Extracting readable text and sections...',
        'Running 10 ATS formatting & structure checks...',
        'Auditing content impact without inventing facts...',
      ]
    : [
        'Extraction fidèle du texte et des sections...',
        'Audit technique ATS sur 10 critères de structure...',
        'Analyse rédactionnelle et pistes sans rien inventer...',
      ];

  const stopCameraStream = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  const stopVoiceRecordingTracks = () => {
    if (voiceTimerRef.current !== null) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }
  };

  useEffect(() => {
    if (inputMode !== 'photo') {
      stopCameraStream();
    }
    if (inputMode !== 'voice' && isRecording) {
      try {
        mediaRecorderRef.current?.stop();
      } catch {
        // Ignore stop error
      }
      stopVoiceRecordingTracks();
      setIsRecording(false);
    }
  }, [inputMode, isRecording]);

  useEffect(() => {
    return () => {
      stopCameraStream();
      stopVoiceRecordingTracks();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl);
    };
  }, [capturedPhotoUrl]);

  useEffect(() => {
    return () => {
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    };
  }, [audioPreviewUrl]);

  const startCamera = async () => {
    setCameraError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraError(
        isEn
          ? 'Live camera access is unavailable in this browser. Use the "Take / Choose Photo" button below.'
          : 'L’accès direct à la caméra n’est pas disponible sur ce navigateur. Utilisez le bouton « Prendre photo / Galerie » ci-dessous.'
      );
      return;
    }
    try {
      stopCameraStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 }, height: { ideal: 1200 } },
        audio: false,
      });
      cameraStreamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError(
        isEn
          ? 'Camera permission denied or unavailable. Use "Take / Choose Photo" to capture from your device.'
          : 'Permission caméra refusée ou indisponible. Utilisez « Prendre photo / Galerie » ci-dessous.'
      );
      setCameraActive(false);
    }
  };

  const handleCaptureCameraFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 960;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `Photo_CV_${Date.now()}.jpg`, { type: 'image/jpeg' });
        if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl);
        setCapturedPhotoFile(file);
        setCapturedPhotoUrl(URL.createObjectURL(blob));
        stopCameraStream();
      },
      'image/jpeg',
      0.92
    );
  };

  const handlePhotoFileChosen = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setCameraError(null);
    if (!file.type.startsWith('image/')) {
      setCameraError(
        isEn ? 'Please select an image file (JPG, PNG, WEBP).' : 'Veuillez sélectionner une image (JPG, PNG, WEBP).'
      );
      return;
    }
    if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl);
    setCapturedPhotoFile(file);
    setCapturedPhotoUrl(URL.createObjectURL(file));
    stopCameraStream();
  };

  const handleStartVoiceRecording = async () => {
    setVoiceError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError(
        isEn
          ? 'Microphone recording is unsupported here. Import an audio file below instead.'
          : 'L’enregistrement micro n’est pas pris en charge ici. Importez un fichier audio ci-dessous.'
      );
      return;
    }
    try {
      stopVoiceRecordingTracks();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const candidateMimes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg',
      ];
      const chosenMime =
        candidateMimes.find((m) => {
          try {
            return MediaRecorder.isTypeSupported(m);
          } catch {
            return false;
          }
        }) || '';
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        const finalMime = (recorder.mimeType || chosenMime || 'audio/webm').split(';')[0];
        const blob = new Blob(audioChunksRef.current, { type: finalMime });
        if (blob.size < 300) {
          setVoiceError(
            isEn
              ? 'Recording too short. Speak clearly for a few seconds and try again.'
              : 'Note vocale trop courte. Parlez quelques secondes puis réessayez.'
          );
        } else {
          if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
          setAudioBlob(blob);
          setAudioMimeType(finalMime);
          setAudioPreviewUrl(URL.createObjectURL(blob));
        }
        stopVoiceRecordingTracks();
        setIsRecording(false);
      };
      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setAudioBlob(null);
      setRecordingSeconds(0);
      setIsRecording(true);
      voiceTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((sec) => sec + 1);
      }, 1000);
    } catch {
      setVoiceError(
        isEn
          ? 'Microphone permission denied or unavailable. You can import an audio file instead.'
          : 'Accès au micro refusé ou indisponible. Vous pouvez importer un fichier audio ci-dessous.'
      );
      stopVoiceRecordingTracks();
      setIsRecording(false);
    }
  };

  const handleStopVoiceRecording = () => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      stopVoiceRecordingTracks();
      setIsRecording(false);
    }
  };

  const handleVoiceFileUpload = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setVoiceError(null);
    if (file.size > 15 * 1024 * 1024) {
      setVoiceError(
        isEn ? 'Audio file must be under 15 MB.' : 'Le fichier audio doit faire moins de 15 Mo.'
      );
      return;
    }
    const cleanMime = (file.type || 'audio/mpeg').split(';')[0];
    if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    setAudioBlob(file);
    setAudioMimeType(cleanMime.startsWith('audio/') ? cleanMime : 'audio/mpeg');
    setAudioPreviewUrl(URL.createObjectURL(file));
  };

  const handleSubmitVoiceNote = () => {
    if (!audioBlob || !onCreateFromVoice) return;
    setVoiceError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      if (!base64) {
        setVoiceError(
          isEn ? 'Unable to read audio data.' : 'Impossible de lire les données audio.'
        );
        return;
      }
      onCreateFromVoice({
        audioBase64: base64,
        mimeType: audioMimeType || 'audio/webm',
      });
    };
    reader.onerror = () => {
      setVoiceError(isEn ? 'Failed to process audio file.' : 'Erreur de lecture du fichier audio.');
    };
    reader.readAsDataURL(audioBlob);
  };

  const formatTimer = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onAnalyzeFile(files[0]);
  };

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pastedText.trim()) return;
    const title = pastedTitle.trim() || 'CV_Saisie_Manuelle.txt';
    onAnalyzeText(pastedText.trim(), title);
  };

  useEffect(() => {
    getLinkedInStatusRequest()
      .then((res) => setLiStatus({ configured: res.configured, redirectUri: res.redirectUri }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (redeemedLinkedInProfile) {
      setInputMode('linkedin');
      setLiProfile(redeemedLinkedInProfile);
      setLiName((prev) => prev || redeemedLinkedInProfile.fullName || '');
      setLiEmail((prev) => prev || redeemedLinkedInProfile.email || '');
      if (redeemedLinkedInProfile.locale) {
        setLiLocation((prev) => prev || redeemedLinkedInProfile.locale || '');
      }
      if (targetRole.trim()) {
        setLiHeadline((prev) => prev || targetRole.trim());
      }
      setLiNotice(
        isEn
          ? `LinkedIn profile connected for ${redeemedLinkedInProfile.fullName}. Add your experiences or import your LinkedIn PDF below to analyze.`
          : `Profil LinkedIn récupéré pour ${redeemedLinkedInProfile.fullName}. Complétez ou importez votre PDF LinkedIn ci-dessous puis analysez.`
      );
    }
  }, [redeemedLinkedInProfile, isEn, targetRole]);

  useEffect(() => {
    if (!currentUser) return;
    const full = `${currentUser.firstName} ${currentUser.lastName}`.trim();
    if (full) {
      setLiName((prev) => prev || full);
      setScratchName((prev) => prev || full);
    }
    if (currentUser.email) {
      setLiEmail((prev) => prev || currentUser.email);
      setScratchEmail((prev) => prev || currentUser.email);
    }
    if (currentUser.phone) {
      setScratchPhone((prev) => prev || currentUser.phone);
    }
    if (currentUser.locality) {
      setLiLocation((prev) => prev || currentUser.locality);
      setScratchLocation((prev) => prev || currentUser.locality);
    }
    if (currentUser.targetRole) {
      setScratchHeadline((prev) => prev || currentUser.targetRole || '');
    }
  }, [currentUser]);

  const handleConnectLinkedIn = async () => {
    setInputMode('linkedin');
    setLiError(null);
    setLiNotice(null);

    if (!liStatus?.configured) {
      setTimeout(() => liUrlInputRef.current?.focus(), 80);
      setLiNotice(
        isEn
          ? 'Direct 1-click import: paste your LinkedIn profile link below (e.g. linkedin.com/in/your-name) or upload your LinkedIn PDF (More → Save to PDF).'
          : 'Import direct en 1 clic : collez votre lien LinkedIn ci-dessous (ex : linkedin.com/in/votre-nom) ou importez votre PDF LinkedIn (Plus → Enregistrer au format PDF).'
      );
      return;
    }

    setLiLoading(true);
    try {
      const profile = await connectLinkedInViaOAuthPopup();
      if (!profile) {
        // Mobile redirect flow initiated cleanly
        return;
      }
      setLiProfile(profile);
      setLiName(profile.fullName || '');
      setLiEmail(profile.email || '');
      if (!liLocation && profile.locale) {
        setLiLocation(profile.locale);
      }
      if (!liHeadline && targetRole.trim()) {
        setLiHeadline(targetRole.trim());
      }
      setLiNotice(
        isEn
          ? `LinkedIn identity retrieved for ${profile.fullName}. Complete with your profile URL or LinkedIn PDF.`
          : `Compte LinkedIn récupéré pour ${profile.fullName}. Vous pouvez aussi extraire votre URL LinkedIn ci-dessous.`
      );
    } catch (err) {
      setLiError(err instanceof Error ? err.message : 'Erreur de connexion LinkedIn.');
    } finally {
      setLiLoading(false);
    }
  };

  const handleImportLinkedInUrl = async () => {
    if (!liUrl.trim()) {
      setLiError(
        isEn
          ? 'Please enter a valid LinkedIn profile URL (e.g. https://www.linkedin.com/in/...).'
          : 'Saisissez le lien de votre profil LinkedIn (ex : https://www.linkedin.com/in/...).'
      );
      return;
    }
    setLiUrlLoading(true);
    setLiError(null);
    setLiNotice(null);
    try {
      const res = await importLinkedInUrlRequest({
        profileUrl: liUrl.trim(),
        language,
      });
      if (res.fullName) setLiName(res.fullName);
      if (res.headline) {
        setLiHeadline(res.headline);
        if (!targetRole.trim()) onTargetRoleChange(res.headline);
      }
      if (res.location) setLiLocation(res.location);
      const combinedBody = [
        res.summary,
        res.experiencesText,
        res.skills.length > 0 ? `Compétences : ${res.skills.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n')
        .trim();
      if (combinedBody) {
        setLiBodyText(combinedBody);
      }
      setLiNotice(
        res.found
          ? isEn
            ? `LinkedIn profile data imported for ${res.fullName || 'your account'}. Review or complete before analyzing.`
            : `Données LinkedIn importées pour ${res.fullName || 'votre profil'}. Vérifiez ou complétez ci-dessous avant d’analyser.`
          : isEn
            ? 'LinkedIn limits automated reading on private profiles — name pre-filled! Upload your LinkedIn PDF in 1 click or paste your summary below.'
            : 'LinkedIn protège ce profil privé : nom pré-rempli ! Importez votre PDF LinkedIn en 1 clic ou collez votre résumé ci-dessous.'
      );
    } catch (err) {
      setLiError(err instanceof Error ? err.message : 'Impossible de lire ce lien LinkedIn.');
    } finally {
      setLiUrlLoading(false);
    }
  };

  const handleLinkedInAnalyzeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedName = (liName || liProfile?.fullName || '').trim();
    const resolvedHeadline = (liHeadline || targetRole || '').trim();
    const sections = [
      resolvedName || (isEn ? 'LinkedIn Candidate' : 'Candidat LinkedIn'),
      resolvedHeadline,
      [liEmail || liProfile?.email, liLocation].filter(Boolean).join(' · '),
      '',
      liBodyText.trim(),
    ]
      .filter((line, idx) => idx < 3 ? Boolean(line) : true)
      .join('\n')
      .trim();

    if (sections.length < 20) {
      setLiError(
        isEn
          ? 'Please connect LinkedIn or add your headline/experience summary before analyzing.'
          : 'Connectez votre compte LinkedIn ou ajoutez votre titre et résumé d’expérience avant de lancer l’analyse.'
      );
      return;
    }

    const safeFileName = `LinkedIn_${(resolvedName || 'Profil').replace(/\s+/g, '_')}.txt`;
    onAnalyzeText(sections, safeFileName);
  };

  const handleScratchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setScratchError(null);
    if (createSubMode === 'text') {
      const txt = scratchRawNotes.trim();
      if (txt.length < 15) {
        setScratchError(
          isEn
            ? 'Write a few sentences about your background, skills, or target job first.'
            : 'Décrivez en quelques lignes votre parcours, vos compétences ou le poste souhaité.'
        );
        return;
      }
      if (onCreateCvFromScratch) {
        onCreateCvFromScratch({ mode: 'text', rawText: txt });
      } else {
        onAnalyzeText(txt, 'Nouveau_CV_EVOLYS.txt');
      }
      return;
    }

    if (createSubMode === 'qa') {
      const hasAny = Object.values(qaAnswers).some((v) => v.trim().length > 0);
      if (!hasAny) {
        setScratchError(
          isEn
            ? 'Answer at least 2 questions so the AI can build your complete CV.'
            : 'Répondez à au moins 2 questions pour que l’IA construise votre CV complet.'
        );
        return;
      }
      const enrichedQa = {
        ...qaAnswers,
        identity:
          qaAnswers.identity.trim() ||
          [scratchName, scratchEmail, scratchPhone, scratchLocation].filter(Boolean).join(' · '),
        goal: qaAnswers.goal.trim() || targetRole || scratchHeadline,
      };
      if (onCreateCvFromScratch) {
        onCreateCvFromScratch({ mode: 'qa', qaAnswers: enrichedQa });
      } else {
        onAnalyzeText(
          Object.entries(enrichedQa)
            .filter(([, v]) => v.trim())
            .map(([k, v]) => `${k}: ${v}`)
            .join('\n'),
          'Nouveau_CV_Guide.txt'
        );
      }
      return;
    }

    // Guided Form mode
    if (!scratchName.trim() && !scratchHeadline.trim() && !targetRole.trim()) {
      setScratchError(
        isEn
          ? 'Please enter at least your name or target position.'
          : 'Renseignez au minimum votre nom complet ou le poste recherché.'
      );
      return;
    }
    const cleanExps = scratchExps
      .filter((x) => x.role.trim() || x.company.trim() || x.achievementsText.trim())
      .map((x) => ({
        role: x.role.trim() || scratchHeadline.trim() || targetRole.trim() || 'Collaborateur',
        company: x.company.trim() || 'Projet / Structure',
        period: x.period.trim() || 'Récent',
        achievements: x.achievementsText
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean),
      }));
    const cleanEdus = scratchEdus
      .filter((ed) => ed.degree.trim() || ed.institution.trim())
      .map((ed) => ({
        degree: ed.degree.trim(),
        institution: ed.institution.trim(),
        period: ed.period.trim(),
      }));
    const payload: CreateCvFromScratchPayload = {
      mode: 'form',
      formData: {
        fullName: scratchName.trim(),
        email: scratchEmail.trim(),
        phone: scratchPhone.trim(),
        location: scratchLocation.trim(),
        headline: scratchHeadline.trim() || targetRole.trim(),
        summary: scratchSummary.trim(),
        skills: scratchSkills
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        languages: scratchLanguages
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        interests: scratchInterests
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        additionalInfo: scratchAdditionalInfo.trim(),
        experiences: cleanExps,
        education: cleanEdus,
      },
    };
    if (onCreateCvFromScratch) {
      onCreateCvFromScratch(payload);
    } else {
      onAnalyzeText(JSON.stringify(payload.formData), 'Nouveau_CV_Formulaire.txt');
    }
  };

  const capabilities = isEn
    ? [
        'ATS Format Score & 10 technical checks',
        'Line-by-line AI rewrites (nothing fabricated)',
        'One-click CV recreation & vector ATS PDF',
        'Job offer keyword match, 5 Giants & Cover letter',
      ]
    : [
        'Score ATS & 10 vérifications de lisibilité',
        'Retour IA ligne par ligne (rien d’inventé)',
        'Recréation complète du CV + export PDF ATS',
        'Comparaison d’offres, 5 géants, lettre & entretien',
      ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 lg:py-10 space-y-6 sm:space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-7 items-start">
        {/* Primary Action Column */}
        <section className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[22px] shadow-[var(--shadow-soft)] p-5 sm:p-8 space-y-5 sm:space-y-6">
          <div className="space-y-2">
            <p className="text-[11px] font-semibold tracking-wider text-[var(--accent-text)] uppercase">
              {isEn
                ? 'EVOLYS · Training · Employability · Digital Solutions'
                : 'EVOLYS · Formation · Employabilité · Solutions Numériques'}
            </p>
            <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)] text-balance leading-[1.15]">
              {isEn
                ? 'See your CV through the eyes of an ATS'
                : 'Voyez votre CV avec les yeux d’un ATS'}
            </h1>
            <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] max-w-2xl leading-relaxed">
              {isEn
                ? 'Inspect how recruiter software reads your CV, fix weak phrasing without fabricating facts, and recreate a clean ATS-ready PDF.'
                : 'Découvrez comment les logiciels de recrutement lisent votre CV, corrigez-le sans rien inventer et recréez un PDF propre prêt pour l’ATS.'}
            </p>
          </div>

          {/* Target Role */}
          <div>
            <label
              htmlFor="target-role-input"
              className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5"
            >
              {isEn
                ? 'Target job title (optional)'
                : 'Poste visé (optionnel — affine les mots-clés et la recréation)'}
            </label>
            <div className="relative">
              <Target className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="target-role-input"
                type="text"
                value={targetRole}
                onChange={(e) => onTargetRoleChange(e.target.value)}
                placeholder={
                  isEn
                    ? 'e.g., Digital Project Manager, Nurse, Accountant...'
                    : 'Ex : Chef de projet numérique, Infirmière auxiliaire, Comptable...'
                }
                className="w-full min-h-[44px] pl-10 pr-4 py-2.5 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
              />
            </div>
            {currentUser?.profileLocked && (
              <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--accent-text)]">
                <Lock className="w-3 h-3 shrink-0" />
                {isEn
                  ? `Personal profile (${currentUser.firstName} ${currentUser.lastName}) stays protected even when analyzing another person's CV.`
                  : `Votre profil personnel (${currentUser.firstName} ${currentUser.lastName}) reste protégé même si vous analysez le CV d’un tiers.`}
              </p>
            )}
          </div>

          {/* Segmented Input Mode + Direct Fetch LinkedIn Profile CTA */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1 p-1.5 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl">
              <button
                type="button"
                onClick={() => setInputMode('file')}
                className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  inputMode === 'file'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {isEn ? 'Import File' : 'Importer fichier'}
              </button>
              <button
                type="button"
                onClick={() => setInputMode('photo')}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  inputMode === 'photo'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                {isEn ? 'Photo CV' : 'Photo CV'}
              </button>
              <button
                type="button"
                onClick={() => setInputMode('voice')}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  inputMode === 'voice'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Mic className="w-3.5 h-3.5 shrink-0" />
                {isEn ? 'Voice Note' : 'Note vocale'}
              </button>
              <button
                type="button"
                onClick={() => setInputMode('paste')}
                className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  inputMode === 'paste'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {isEn ? 'Paste Text' : 'Coller texte'}
              </button>
              <button
                type="button"
                onClick={() => setInputMode('linkedin')}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  inputMode === 'linkedin'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Linkedin className="w-3.5 h-3.5 shrink-0" />
                LinkedIn
              </button>
              <button
                type="button"
                onClick={() => setInputMode('create')}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  inputMode === 'create'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                {isEn ? 'Create (0 CV)' : 'Créer (0 CV)'}
              </button>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={liLoading}
                onClick={handleConnectLinkedIn}
                aria-label="Fetch LinkedIn Profile"
                className="w-full sm:w-auto min-h-[36px] inline-flex items-center justify-center gap-2 px-4 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] disabled:opacity-60 rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                {liLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Linkedin className="w-3.5 h-3.5" />
                )}
                {isEn ? 'Fetch LinkedIn Profile' : 'Récupérer profil LinkedIn'}
              </button>
            </div>
          </div>

          {/* Shared hidden file inputs */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.doc,.txt,.md,.png,.jpg,.jpeg,.webp"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={photoUploadInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handlePhotoFileChosen(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={audioUploadInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm"
            className="hidden"
            onChange={(e) => {
              handleVoiceFileUpload(e.target.files);
              e.target.value = '';
            }}
          />

          {inputMode === 'file' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFiles(e.dataTransfer.files);
              }}
              className={`border border-dashed rounded-[18px] p-7 text-center transition-colors ${
                isDragging
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-strong)] bg-[var(--bg-grouped)] hover:border-[var(--accent)]'
              }`}
            >
              <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center mx-auto">
                {isAnalyzing ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : (
                  <FileUp className="w-6 h-6" />
                )}
              </div>

              {isAnalyzing ? (
                <div className="mt-4 max-w-sm mx-auto space-y-2.5">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {analysisSteps[Math.max(0, analysisStep - 1)]}
                  </p>
                  <div className="h-1.5 w-full bg-[var(--bg-elevated)] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-500 rounded-full"
                      style={{ width: `${Math.min(92, analysisStep * 32)}%` }}
                    />
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                    {isEn ? `Step ${analysisStep}/3` : `Étape ${analysisStep}/3`}
                  </p>
                </div>
              ) : (
                <>
                  <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
                    {isEn
                      ? 'Drop your CV here or choose a file'
                      : 'Déposez votre CV ici ou sélectionnez un fichier'}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {isEn
                      ? 'PDF, DOCX, DOC, TXT or clear image · ATS score in seconds'
                      : 'PDF, DOCX, DOC, TXT ou image · Score ATS en quelques secondes'}
                  </p>
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-5 min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] disabled:opacity-60 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    {isEn ? 'Import CV' : 'Importer votre CV'}
                  </button>
                </>
              )}
            </div>
          ) : inputMode === 'photo' ? (
            <div className="p-4 sm:p-5 rounded-[18px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-4">
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {isEn
                    ? 'Take a photo of a printed or handwritten CV'
                    : 'Prendre en photo un CV papier ou manuscrit'}
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {isEn
                    ? 'Place the page flat in good lighting. AI reads and converts it into a clean ATS CV.'
                    : 'Placez le document bien à plat sous une bonne lumière. L’IA lit le texte et crée l’audit ATS.'}
                </p>
              </div>

              <canvas ref={canvasRef} className="hidden" />

              {cameraActive ? (
                <div className="space-y-3">
                  <div className="relative overflow-hidden rounded-[14px] border border-[var(--border-strong)] bg-black">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full max-h-[340px] object-contain mx-auto"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleCaptureCameraFrame}
                      className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl transition-all whitespace-nowrap cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      {isEn ? 'Capture Photo' : 'Capturer le CV'}
                    </button>
                    <button
                      type="button"
                      onClick={stopCameraStream}
                      className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl cursor-pointer"
                    >
                      {isEn ? 'Cancel' : 'Fermer la caméra'}
                    </button>
                  </div>
                </div>
              ) : capturedPhotoUrl && capturedPhotoFile ? (
                <div className="space-y-3">
                  <div className="overflow-hidden rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2">
                    <img
                      src={capturedPhotoUrl}
                      alt={isEn ? 'Captured CV preview' : 'Aperçu photo du CV'}
                      className="w-full max-h-[320px] object-contain rounded-[10px]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={isAnalyzing}
                      onClick={() => onAnalyzeFile(capturedPhotoFile)}
                      className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl transition-all whitespace-nowrap cursor-pointer"
                    >
                      {isAnalyzing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ArrowRight className="w-4 h-4" />
                      )}
                      {isAnalyzing
                        ? isEn
                          ? 'Reading CV photo...'
                          : 'Lecture de la photo...'
                        : isEn
                          ? 'Analyze CV Photo'
                          : 'Analyser cette photo CV'}
                    </button>
                    <button
                      type="button"
                      disabled={isAnalyzing}
                      onClick={() => {
                        setCapturedPhotoFile(null);
                        setCapturedPhotoUrl(null);
                        void startCamera();
                      }}
                      className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {isEn ? 'Retake' : 'Reprendre'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    {isEn ? 'Open Live Camera' : 'Ouvrir la caméra'}
                  </button>
                  <button
                    type="button"
                    onClick={() => photoUploadInputRef.current?.click()}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-strong)] hover:border-[var(--accent)] rounded-xl transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Upload className="w-4 h-4 text-[var(--accent-text)]" />
                    {isEn ? 'Take / Choose Photo' : 'Prendre photo / Galerie'}
                  </button>
                </div>
              )}

              {cameraError && (
                <p className="text-xs font-medium" style={{ color: 'var(--status-err)' }}>
                  {cameraError}
                </p>
              )}
            </div>
          ) : inputMode === 'voice' ? (
            <div className="p-4 sm:p-5 rounded-[18px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-4">
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {isEn
                    ? 'Create your CV by speaking (Voice Note)'
                    : 'Dicter vos informations par note vocale'}
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {isEn
                    ? 'No CV file, camera, or typing needed — explain your background naturally and AI builds your ATS CV.'
                    : 'Pas de fichier ni de clavier requis : racontez simplement votre parcours à voix haute, l’IA le transcrit et crée votre CV ATS.'}
                </p>
              </div>

              <div className="p-3.5 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-1.5">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {isEn ? 'What to mention in your voice note:' : 'Points utiles à mentionner dans votre audio :'}
                </p>
                <ul className="text-xs text-[var(--text-secondary)] space-y-1 list-disc pl-4">
                  <li>{isEn ? 'Full name, city, phone number & e-mail' : 'Nom complet, ville/pays, téléphone et e-mail'}</li>
                  <li>{isEn ? 'Target job or training field' : 'Poste ou domaine recherché'}</li>
                  <li>{isEn ? 'Diplomas, schools & training years' : 'Diplômes, formations ou niveau scolaire'}</li>
                  <li>{isEn ? 'Jobs, internships, odd jobs or community work' : 'Expériences, stages, petits boulots ou projets'}</li>
                  <li>{isEn ? 'Key skills & spoken languages' : 'Compétences pratiques et langues parlées'}</li>
                </ul>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {!isRecording ? (
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => void handleStartVoiceRecording()}
                    className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Mic className="w-4 h-4" />
                    {audioBlob
                      ? isEn
                        ? 'Record Again'
                        : 'Réenregistrer une note'
                      : isEn
                        ? 'Start Voice Recording'
                        : 'Démarrer la note vocale'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStopVoiceRecording}
                    className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#D92D20] hover:opacity-90 rounded-xl transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    {isEn ? 'Stop Recording' : 'Arrêter l’enregistrement'}
                  </button>
                )}

                {!isRecording && (
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => audioUploadInputRef.current?.click()}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-strong)] hover:border-[var(--accent)] rounded-xl transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Upload className="w-4 h-4 text-[var(--accent-text)]" />
                    {isEn ? 'Import Audio File' : 'Importer un audio (.mp3, .m4a, .ogg)'}
                  </button>
                )}

                {isRecording && (
                  <span
                    className="text-xs font-semibold font-mono-tabular"
                    style={{ color: 'var(--status-err)' }}
                  >
                    ● {isEn ? 'Recording' : 'Enregistrement'} · {formatTimer(recordingSeconds)}
                  </span>
                )}
              </div>

              {audioPreviewUrl && audioBlob && !isRecording && (
                <div className="p-3.5 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {isEn ? 'Voice note ready' : 'Note vocale prête'}
                    </span>
                    <span className="font-mono-tabular text-[var(--text-secondary)]">
                      {recordingSeconds > 0 ? `${formatTimer(recordingSeconds)} · ` : ''}
                      {Math.max(1, Math.round(audioBlob.size / 1024))} Ko
                    </span>
                  </div>
                  <audio controls src={audioPreviewUrl} className="w-full h-10" />
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={isAnalyzing || !onCreateFromVoice}
                      onClick={handleSubmitVoiceNote}
                      className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl transition-all whitespace-nowrap cursor-pointer"
                    >
                      {isAnalyzing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ArrowRight className="w-4 h-4" />
                      )}
                      {isAnalyzing
                        ? isEn
                          ? 'Transcribing & Building CV...'
                          : 'Transcription & création du CV...'
                        : isEn
                          ? 'Transcribe & Build ATS CV'
                          : 'Transcrire & Créer mon CV ATS'}
                    </button>
                  </div>
                </div>
              )}

              {voiceTranscript && (
                <div className="p-3 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs space-y-1">
                  <p className="font-semibold text-[var(--text-primary)]">
                    {isEn ? 'Last transcribed voice note:' : 'Dernière transcription vocale :'}
                  </p>
                  <p className="text-[var(--text-secondary)] line-clamp-3">{voiceTranscript}</p>
                </div>
              )}

              {voiceError && (
                <p className="text-xs font-medium" style={{ color: 'var(--status-err)' }}>
                  {voiceError}
                </p>
              )}
            </div>
          ) : inputMode === 'paste' ? (
            <form onSubmit={handlePasteSubmit} className="space-y-3">
              <input
                type="text"
                value={pastedTitle}
                onChange={(e) => setPastedTitle(e.target.value)}
                placeholder={
                  isEn ? 'Candidate or file label (optional)' : 'Nom du candidat ou libellé (optionnel)'
                }
                className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
              />
              <textarea
                rows={7}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder={
                  isEn
                    ? 'Paste the full CV text here...'
                    : 'Collez ici le texte intégral du CV à analyser et recréer...'
                }
                className="w-full p-3.5 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] resize-y"
              />
              <div className="flex items-center justify-between gap-4">
                <button
                  type="submit"
                  disabled={isAnalyzing || !pastedText.trim()}
                  className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] disabled:opacity-60 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isAnalyzing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ArrowRight className="w-4 h-4" />
                  )}
                  {isAnalyzing
                    ? analysisSteps[Math.max(0, analysisStep - 1)]
                    : isEn
                      ? 'Analyze CV'
                      : 'Analyser ce CV'}
                </button>
              </div>
            </form>
          ) : inputMode === 'linkedin' ? (
            <form onSubmit={handleLinkedInAnalyzeSubmit} className="space-y-4">
              <div className="p-4 rounded-[18px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {isEn
                        ? 'Import from LinkedIn (URL, PDF or OAuth)'
                        : 'Importer depuis LinkedIn (Lien, PDF ou Connexion)'}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {isEn
                        ? 'Paste your LinkedIn profile URL or upload the PDF exported from LinkedIn (More → Save to PDF).'
                        : 'Collez votre lien LinkedIn ou importez directement le PDF LinkedIn (Plus → Enregistrer au format PDF).'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isAnalyzing}
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-full transition-all whitespace-nowrap cursor-pointer"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                      {isEn ? 'Upload LinkedIn PDF' : 'Importer PDF LinkedIn'}
                    </button>
                    {liStatus?.configured && (
                      <button
                        type="button"
                        disabled={liLoading}
                        onClick={handleConnectLinkedIn}
                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] disabled:opacity-60 rounded-full transition-all whitespace-nowrap cursor-pointer"
                      >
                        {liLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Linkedin className="w-3.5 h-3.5" />
                        )}
                        {liProfile
                          ? isEn
                            ? 'Reconnect'
                            : 'Reconnecter'
                          : 'OAuth LinkedIn'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Zero-config LinkedIn URL Extraction */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Globe className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      ref={liUrlInputRef}
                      type="url"
                      value={liUrl}
                      onChange={(e) => setLiUrl(e.target.value)}
                      placeholder="https://www.linkedin.com/in/votre-profil"
                      className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={liUrlLoading}
                    onClick={handleImportLinkedInUrl}
                    className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] disabled:opacity-60 rounded-[12px] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {liUrlLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Linkedin className="w-3.5 h-3.5" />
                    )}
                    {isEn ? 'Fetch Profile URL' : 'Extraire ce profil'}
                  </button>
                </div>

                {liProfile && (
                  <div
                    className="flex items-center gap-3 p-3 rounded-[14px] border border-[var(--border-hairline)]"
                    style={{ backgroundColor: 'var(--status-ok-bg)' }}
                  >
                    {liProfile.picture ? (
                      <img
                        src={liProfile.picture}
                        alt={liProfile.fullName}
                        className="w-10 h-10 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[var(--accent)] text-white flex items-center justify-center text-xs font-bold shrink-0">
                        <Linkedin className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {liProfile.fullName}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] truncate">
                        {liProfile.email || (isEn ? 'LinkedIn verified account' : 'Compte LinkedIn vérifié')}
                      </p>
                    </div>
                  </div>
                )}

                {liNotice && (
                  <p className="text-xs font-medium" style={{ color: 'var(--status-ok)' }}>
                    {liNotice}
                  </p>
                )}

                {liError && (
                  <p className="text-xs font-medium" style={{ color: 'var(--status-err)' }}>
                    {liError}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={liName}
                  onChange={(e) => setLiName(e.target.value)}
                  placeholder={isEn ? 'Full Name (LinkedIn)' : 'Nom complet (LinkedIn)'}
                  className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px] text-[var(--text-primary)]"
                />
                <input
                  type="email"
                  value={liEmail}
                  onChange={(e) => setLiEmail(e.target.value)}
                  placeholder="E-mail"
                  className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px] text-[var(--text-primary)]"
                />
                <input
                  type="text"
                  value={liHeadline}
                  onChange={(e) => setLiHeadline(e.target.value)}
                  placeholder={
                    isEn ? 'LinkedIn Headline / Current Role' : 'Titre du profil LinkedIn / Poste'
                  }
                  className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px] text-[var(--text-primary)]"
                />
                <input
                  type="text"
                  value={liLocation}
                  onChange={(e) => setLiLocation(e.target.value)}
                  placeholder={isEn ? 'City / Country' : 'Ville / Pays'}
                  className="min-h-[42px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px] text-[var(--text-primary)]"
                />
              </div>

              <textarea
                rows={5}
                value={liBodyText}
                onChange={(e) => setLiBodyText(e.target.value)}
                placeholder={
                  isEn
                    ? 'Paste your LinkedIn About, Experiences, Education & Skills (or leave brief notes to build your CV)...'
                    : 'Collez ici vos rubriques LinkedIn (À propos, Expériences, Formation, Compétences) pour pré-remplir la recréation de votre CV...'
                }
                className="w-full p-3.5 text-sm bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] resize-y"
              />

              <button
                type="submit"
                disabled={isAnalyzing}
                className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] disabled:opacity-60 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAnalyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowRight className="w-4 h-4" />
                )}
                {isEn ? 'Build & Analyze CV from LinkedIn' : 'Créer & Analyser le CV LinkedIn'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleScratchSubmit} className="space-y-4">
              <div className="p-4 rounded-[18px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {isEn
                        ? 'No CV yet? Build an ATS-ready CV from scratch'
                        : 'Pas encore de CV ? Créez un CV complet aux normes ATS'}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {isEn
                        ? 'Choose guided form, quick AI Q&A, or paste rough notes — AI formats and scores it.'
                        : 'Choisissez le formulaire guidé, les questions-réponses IA ou un texte libre en vrac.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 p-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-full shrink-0">
                    {(
                      [
                        { id: 'form' as const, label: isEn ? 'Form' : 'Formulaire' },
                        { id: 'qa' as const, label: isEn ? 'AI Q&A' : 'Questions IA' },
                        { id: 'text' as const, label: isEn ? 'Rough Notes' : 'Texte libre' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setScratchError(null);
                          setCreateSubMode(m.id);
                        }}
                        className={`min-h-[30px] px-3 py-1 text-[11px] font-semibold rounded-full cursor-pointer transition-colors ${
                          createSubMode === m.id
                            ? 'bg-[var(--accent)] text-white'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {createSubMode === 'form' && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={scratchName}
                        onChange={(e) => setScratchName(e.target.value)}
                        placeholder={isEn ? 'Full Name *' : 'Nom complet *'}
                        className="min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                      />
                      <input
                        type="text"
                        value={scratchHeadline}
                        onChange={(e) => setScratchHeadline(e.target.value)}
                        placeholder={isEn ? 'Target Title (e.g. Junior Accountant)' : 'Titre / Métier visé *'}
                        className="min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                      />
                      <input
                        type="email"
                        value={scratchEmail}
                        onChange={(e) => setScratchEmail(e.target.value)}
                        placeholder="E-mail"
                        className="min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                      />
                      <input
                        type="text"
                        value={scratchPhone}
                        onChange={(e) => setScratchPhone(e.target.value)}
                        placeholder={isEn ? 'Phone' : 'Téléphone'}
                        className="min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                      />
                      <input
                        type="text"
                        value={scratchLocation}
                        onChange={(e) => setScratchLocation(e.target.value)}
                        placeholder={isEn ? 'City / Country' : 'Ville / Pays'}
                        className="min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px] sm:col-span-2"
                      />
                    </div>

                    <textarea
                      rows={2}
                      value={scratchSummary}
                      onChange={(e) => setScratchSummary(e.target.value)}
                      placeholder={
                        isEn
                          ? 'Short career objective or strengths (AI will polish it professionally)...'
                          : 'Résumé rapide ou objectif professionnel (ex : Jeune diplômé motivé en gestion...)'
                      }
                      className="w-full p-2.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                    />

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                          {isEn ? 'Experiences / Internships / Projects' : 'Expériences, Stages ou Projets'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setScratchExps((prev) => [
                              ...prev,
                              { role: '', company: '', period: '', achievementsText: '' },
                            ])
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          {isEn ? 'Add row' : 'Ajouter'}
                        </button>
                      </div>
                      {scratchExps.map((exp, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-2"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="text"
                              value={exp.role}
                              onChange={(e) =>
                                setScratchExps((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, role: e.target.value } : row))
                                )
                              }
                              placeholder={isEn ? 'Role / Position' : 'Poste / Rôle'}
                              className="min-h-[36px] px-2.5 py-1 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] rounded-lg outline-none focus:border-[var(--accent)]"
                            />
                            <input
                              type="text"
                              value={exp.company}
                              onChange={(e) =>
                                setScratchExps((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, company: e.target.value } : row
                                  )
                                )
                              }
                              placeholder={isEn ? 'Company / Organization' : 'Entreprise / Structure'}
                              className="min-h-[36px] px-2.5 py-1 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] rounded-lg outline-none focus:border-[var(--accent)]"
                            />
                            <div className="flex gap-1.5">
                              <input
                                type="text"
                                value={exp.period}
                                onChange={(e) =>
                                  setScratchExps((prev) =>
                                    prev.map((row, i) =>
                                      i === idx ? { ...row, period: e.target.value } : row
                                    )
                                  )
                                }
                                placeholder="2023 - 2025"
                                className="flex-1 min-h-[36px] px-2.5 py-1 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] rounded-lg outline-none focus:border-[var(--accent)]"
                              />
                              {scratchExps.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setScratchExps((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="px-2 text-[var(--text-secondary)] hover:text-[var(--status-err)] cursor-pointer"
                                  aria-label="Remove"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          <textarea
                            rows={2}
                            value={exp.achievementsText}
                            onChange={(e) =>
                              setScratchExps((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, achievementsText: e.target.value } : row
                                )
                              )
                            }
                            placeholder={
                              isEn
                                ? 'Tasks & achievements (one per line)...'
                                : 'Missions réalisées (1 par ligne)...'
                            }
                            className="w-full p-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] rounded-lg outline-none focus:border-[var(--accent)]"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                          {isEn ? 'Education / Training' : 'Formation & Diplômes'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setScratchEdus((prev) => [...prev, { degree: '', institution: '', period: '' }])
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          {isEn ? 'Add row' : 'Ajouter'}
                        </button>
                      </div>
                      {scratchEdus.map((edu, idx) => (
                        <div key={idx} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={edu.degree}
                            onChange={(e) =>
                              setScratchEdus((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, degree: e.target.value } : row))
                              )
                            }
                            placeholder={isEn ? 'Degree / Certificate' : 'Diplôme / Formation'}
                            className="min-h-[36px] px-2.5 py-1 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg outline-none focus:border-[var(--accent)]"
                          />
                          <input
                            type="text"
                            value={edu.institution}
                            onChange={(e) =>
                              setScratchEdus((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, institution: e.target.value } : row
                                )
                              )
                            }
                            placeholder={isEn ? 'School / University' : 'École / Université'}
                            className="min-h-[36px] px-2.5 py-1 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg outline-none focus:border-[var(--accent)]"
                          />
                          <input
                            type="text"
                            value={edu.period}
                            onChange={(e) =>
                              setScratchEdus((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, period: e.target.value } : row))
                              )
                            }
                            placeholder="2020 - 2023"
                            className="min-h-[36px] px-2.5 py-1 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg outline-none focus:border-[var(--accent)]"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-[var(--text-primary)] mb-1">
                          {isEn ? 'Skills (comma separated)' : 'Compétences (séparées par virgule)'}
                        </label>
                        <input
                          type="text"
                          value={scratchSkills}
                          onChange={(e) => setScratchSkills(e.target.value)}
                          placeholder={
                            isEn
                              ? 'Excel, Python, Sales, Accounting...'
                              : 'Excel, Vente, Comptabilité, Gestion...'
                          }
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[var(--text-primary)] mb-1">
                          {isEn ? 'Languages (comma separated)' : 'Langues parlées & niveau'}
                        </label>
                        <input
                          type="text"
                          value={scratchLanguages}
                          onChange={(e) => setScratchLanguages(e.target.value)}
                          placeholder={
                            isEn ? 'French (Fluent), English (Intermediate)...' : 'Français (Courant), Anglais (Intermédiaire)...'
                          }
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[var(--text-primary)] mb-1">
                          {isEn ? 'Interests (comma separated)' : "Centres d'intérêt"}
                        </label>
                        <input
                          type="text"
                          value={scratchInterests}
                          onChange={(e) => setScratchInterests(e.target.value)}
                          placeholder={
                            isEn ? 'Reading, Volunteering, Football, Tech watch...' : 'Lecture, Sport, Bénévolat, Veille tech...'
                          }
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[var(--text-primary)] mb-1">
                          {isEn ? 'Additional Information' : 'Informations supplémentaires'}
                        </label>
                        <input
                          type="text"
                          value={scratchAdditionalInfo}
                          onChange={(e) => setScratchAdditionalInfo(e.target.value)}
                          placeholder={
                            isEn
                              ? 'Driver license B, immediate availability, mobility...'
                              : 'Permis B, disponibilité immédiate, mobilité...'
                          }
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {createSubMode === 'qa' && (() => {
                  const questions = isEn
                    ? [
                        { key: 'identity', q: '1/8 · Full name, city/country, e-mail & phone?', ph: 'e.g. Amina Koné, Abidjan, amina@mail.com, +225 07...' },
                        { key: 'goal', q: '2/8 · What job position are you aiming for and what is your current level?', ph: 'e.g. Junior Marketing Officer with 1 year internship experience...' },
                        { key: 'experiences', q: '3/8 · What jobs, internships, volunteering, or practical projects have you done?', ph: 'e.g. Sales intern at Orange CI (2024): customer reception, CRM tracking...' },
                        { key: 'education', q: '4/8 · What degrees, certifications, or training did you complete?', ph: 'e.g. Bachelor in Management, University Félix Houphouët-Boigny (2023)...' },
                        { key: 'skills', q: '5/8 · Which technical skills, software, and tools do you master?', ph: 'e.g. Excel, Canva, Meta Ads, Sage Saari, Customer Care...' },
                        { key: 'languages', q: '6/8 · Which languages do you speak and at what proficiency level?', ph: 'e.g. French (Native), English (Upper-intermediate), Dioula...' },
                        { key: 'interests', q: '7/8 · What are your personal interests, associations, or hobbies?', ph: 'e.g. Football, community volunteering, reading, digital creation...' },
                        { key: 'additionalInfo', q: '8/8 · Any additional details (driver license, availability, mobility, achievements)?', ph: 'e.g. Driver license B, available immediately, ready to relocate, Top intern award...' },
                      ]
                    : [
                        { key: 'identity', q: '1/8 · Quel est votre nom complet, ville/pays, e-mail et téléphone ?', ph: 'Ex : Amadou Diallo, Bamako, amadou@mail.com, +223 70...' },
                        { key: 'goal', q: '2/8 · Quel poste recherchez-vous et quel est votre niveau ?', ph: 'Ex : Assistant Comptable junior ou Commercial terrain...' },
                        { key: 'experiences', q: '3/8 · Quels emplois, stages, projets scolaires ou bénévolats avez-vous faits ?', ph: 'Ex : Stage 6 mois au Cabinet Alpha (2024) : saisie factures, relance clients...' },
                        { key: 'education', q: '4/8 · Quels diplômes, formations ou certificats avez-vous obtenus ?', ph: 'Ex : Licence Gestion, Université de Bamako (2023) ; Certificat Excel...' },
                        { key: 'skills', q: '5/8 · Quelles compétences techniques, logiciels et savoir-faire maîtrisez-vous ?', ph: 'Ex : Sage Saari, Excel, Word, Prospection, Gestion de stock...' },
                        { key: 'languages', q: '6/8 · Quelles langues parlez-vous et quel est votre niveau dans chacune ?', ph: 'Ex : Français (Courant), Anglais (Intermédiaire), Bambara (Natif)...' },
                        { key: 'interests', q: '7/8 · Quels sont vos centres d’intérêt, passions ou activités associatives ?', ph: 'Ex : Lecture, Sport collectif, Bénévolat associatif, Veille technologique...' },
                        { key: 'additionalInfo', q: '8/8 · Avez-vous des informations supplémentaires (permis, disponibilité, mobilité, atouts) ?', ph: 'Ex : Permis B, disponibilité immédiate, mobile sur toute la sous-région, 150 dossiers/mois...' },
                      ];
                  const activeQ = questions[qaStep] || questions[0];
                  return (
                    <div className="space-y-3 pt-1">
                      <div className="flex items-center gap-1">
                        {questions.map((item, idx) => (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => setQaStep(idx)}
                            className={`flex-1 h-2 rounded-full cursor-pointer transition-colors ${
                              idx === qaStep
                                ? 'bg-[var(--accent)]'
                                : qaAnswers[item.key]?.trim()
                                  ? 'bg-[#34C759]/60'
                                  : 'bg-[var(--border-strong)]'
                            }`}
                            aria-label={`Question ${idx + 1}`}
                          />
                        ))}
                      </div>
                      <div className="p-3.5 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-2">
                        <p className="text-xs font-semibold text-[var(--text-primary)]">{activeQ.q}</p>
                        <textarea
                          rows={4}
                          value={qaAnswers[activeQ.key] || ''}
                          onChange={(e) =>
                            setQaAnswers((prev) => ({ ...prev, [activeQ.key]: e.target.value }))
                          }
                          placeholder={activeQ.ph}
                          className="w-full p-2.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                        />
                        <div className="flex items-center justify-between pt-1">
                          <button
                            type="button"
                            disabled={qaStep === 0}
                            onClick={() => setQaStep((s) => Math.max(0, s - 1))}
                            className="min-h-[32px] px-3.5 py-1 text-xs font-semibold rounded-full border border-[var(--border-hairline)] disabled:opacity-40 cursor-pointer"
                          >
                            {isEn ? 'Previous' : 'Précédent'}
                          </button>
                          {qaStep < questions.length - 1 && (
                            <button
                              type="button"
                              onClick={() => setQaStep((s) => Math.min(questions.length - 1, s + 1))}
                              className="min-h-[32px] px-3.5 py-1 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-full cursor-pointer"
                            >
                              {isEn ? 'Next question' : 'Question suivante'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {createSubMode === 'text' && (
                  <textarea
                    rows={6}
                    value={scratchRawNotes}
                    onChange={(e) => setScratchRawNotes(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Write your background freely in rough notes (name, phone, studies, internships, jobs, skills, languages)... AI will turn it into a clean structured ATS CV.'
                        : 'Écrivez ou collez vos informations même en vrac (nom, téléphone, études, stages, petits boulots, compétences, langues)... L’IA structure automatiquement votre CV ATS.'
                    }
                    className="w-full p-3 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[14px]"
                  />
                )}

                {scratchError && (
                  <p className="text-xs font-semibold" style={{ color: 'var(--status-err)' }}>
                    {scratchError}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isAnalyzing}
                className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] disabled:opacity-60 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAnalyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {isAnalyzing
                  ? isEn
                    ? 'Building your ATS CV...'
                    : 'Création du CV ATS par l’IA...'
                  : isEn
                    ? 'Generate My EVOLYS ATS CV'
                    : 'Générer mon CV ATS EVOLYS'}
              </button>
            </form>
          )}

          {error && (
            <div
              role="alert"
              className="p-4 rounded-[16px] text-sm space-y-3"
              style={{
                backgroundColor: 'var(--status-err-bg)',
                color: 'var(--status-err)',
              }}
            >
              <p>{error}</p>
              {isBusinessUpgradeRequired && onOpenBusinessUpgrade && (
                <button
                  type="button"
                  onClick={onOpenBusinessUpgrade}
                  className="min-h-[38px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] rounded-full transition-all cursor-pointer"
                >
                  {isEn
                    ? 'Upgrade to Business Plan ($2.99/mo)'
                    : 'Passer au compte Business (2,99 $/mois)'}
                </button>
              )}
            </div>
          )}

          {/* Quick-Test Samples */}
          <div className="pt-4 border-t border-[var(--border-hairline)]">
            <p className="text-xs font-semibold text-[var(--text-secondary)] mb-2.5">
              {isEn ? 'Test with a sample CV:' : 'Tester avec un CV exemple :'}
            </p>
            <div className="flex flex-wrap gap-2">
              {SAMPLE_CVS.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => {
                    onTargetRoleChange(sample.targetRole);
                    onAnalyzeText(sample.text, sample.fileName);
                  }}
                  className="min-h-[36px] inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] active:scale-[0.985] rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  {sample.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Secondary Column: Applications Dashboard, How it works & Recent Sessions */}
        <aside className="lg:col-span-5 space-y-5">
          {(() => {
            const appliedList = applications.filter((a) => a.status !== 'a_envoyer');
            const retainedList = applications.filter(
              (a) =>
                a.status === 'retenu' ||
                a.status === 'entretien' ||
                a.status === 'offre' ||
                a.recruiterFeedback?.decision === 'yes' ||
                a.relayStatus === 'interview_invited'
            );
            const recentHighlight = [...retainedList, ...appliedList.filter((a) => !retainedList.includes(a))].slice(0, 3);
            return (
              <div className="tg-group p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="tg-icon-tile bg-[var(--accent)]">
                      <Briefcase className="w-[16px] h-[16px]" />
                    </div>
                    <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                      {isEn ? 'My Applications Dashboard' : 'Tableau de bord candidatures'}
                    </h2>
                  </div>
                  {onOpenApplications && (
                    <button
                      type="button"
                      onClick={onOpenApplications}
                      className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      {isEn ? 'Open' : 'Ouvrir'}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3.5 rounded-[14px] bg-[var(--accent-soft)]">
                    <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                      {isEn ? 'Applied Offers' : 'Offres postulées'}
                    </p>
                    <p className="text-xl font-bold font-mono-tabular text-[var(--accent-text)] mt-0.5">
                      {appliedList.length}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-[14px] bg-[#34C759]/12">
                    <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                      {isEn ? 'Shortlisted' : 'Offres retenues'}
                    </p>
                    <p className="text-xl font-bold font-mono-tabular text-[#28A745] dark:text-[#30D158] mt-0.5">
                      {retainedList.length}
                    </p>
                  </div>
                </div>

                {recentHighlight.length > 0 && (
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {recentHighlight.map((app) => {
                      const retained = retainedList.includes(app);
                      return (
                        <div key={app.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-[var(--text-primary)] truncate">
                              {app.jobTitle}
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)] truncate">
                              {app.company} · {app.appliedDate}
                            </p>
                          </div>
                          <span
                            className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full shrink-0 ${
                              retained
                                ? 'bg-[#34C759]/15 text-[#28A745] dark:text-[#30D158]'
                                : 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                            }`}
                          >
                            {retained
                              ? isEn
                                ? 'Shortlisted'
                                : 'Retenue'
                              : isEn
                                ? 'Applied'
                                : 'Postulée'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {onOpenApplications && (
                  <button
                    type="button"
                    onClick={onOpenApplications}
                    className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] hover:opacity-90 active:scale-[0.99] rounded-[12px] transition-all cursor-pointer"
                  >
                    {isEn ? 'Track Applied & Shortlisted Offers' : 'Suivre mes offres postulées & retenues'}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })()}

          <CollapsibleSection
            title={isEn ? 'How it works' : 'Comment ça marche'}
            metaText="3 étapes"
            defaultOpen={false}
            hideLabel={isEn ? 'Hide' : 'Masquer'}
            showLabel={isEn ? 'Show' : 'Afficher'}
          >
            <ol className="mt-3 divide-y divide-[var(--border-hairline)]">
              {[
                {
                  step: '1',
                  title: isEn ? 'Import your CV (PDF, DOCX or DOC)' : 'Importez votre CV (PDF, DOCX ou DOC)',
                  detail: isEn
                    ? 'Upload any file or paste text directly.'
                    : 'Importez un fichier ou collez le texte brut.',
                },
                {
                  step: '2',
                  title: isEn ? 'Get Format & Content ATS scores' : 'Obtenez le double score Format & Contenu',
                  detail: isEn
                    ? '10 technical checks plus writing impact diagnostics.'
                    : '10 critères ATS techniques et analyse rédactionnelle.',
                },
                {
                  step: '3',
                  title: isEn
                    ? 'Fix, recreate PDF, match offers & prep'
                    : 'Corrigez, recréez en PDF et préparez l’entretien',
                  detail: isEn
                    ? 'Everything stays strictly faithful to your real background.'
                    : 'Rien n’est inventé : 100 % fidèle au parcours réel.',
                },
              ].map((item) => (
                <li key={item.step} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3.5">
                  <span className="w-7 h-7 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] font-mono-tabular text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    {item.step}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">{item.title}</p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">{item.detail}</p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-4 pt-3 border-t border-[var(--border-hairline)] space-y-2">
              {capabilities.map((cap) => (
                <div key={cap} className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)]">
                  <CheckCircle2 className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span>{cap}</span>
                </div>
              ))}
            </div>
          </CollapsibleSection>

          {/* Saved Sessions (Telegram Chat List style) */}
          {history.length > 0 && (
            <CollapsibleSection
              title={isEn ? 'Recent CV Sessions' : 'CV récents'}
              metaText={`${history.length}`}
              defaultOpen
              hideLabel={isEn ? 'Hide' : 'Masquer'}
              showLabel={isEn ? 'Show' : 'Afficher'}
            >
              <div className="divide-y divide-[var(--border-hairline)] pt-2">
                {history.slice(0, 4).map((item) => {
                  const initials = item.candidateName
                    .split(/\s+/)
                    .map((w) => w[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase() || 'CV';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectHistory(item)}
                      className="w-full min-h-[56px] py-2.5 flex items-center justify-between gap-3 text-left hover:opacity-80 transition-opacity cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#2AABEE] to-[#007AFF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                            {item.candidateName}
                          </p>
                          <p className="text-xs text-[var(--text-secondary)] font-mono-tabular mt-0.5 truncate">
                            Format {item.formatScore} · Contenu {item.contentScore}
                            {item.recreated ? (isEn ? ' · Recreated' : ' · Recréé') : ''}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
                    </button>
                  );
                })}
              </div>
            </CollapsibleSection>
          )}
        </aside>
      </div>
    </div>
  );
};
