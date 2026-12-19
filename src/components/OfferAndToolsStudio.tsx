import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileEdit,
  FileText,
  Globe,
  Link2,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  PenLine,
  Plus,
  Search,
  Send,
  Target,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  AppLanguage,
  ApplicationStatus,
  CandidateApplication,
  CompanyCompatibilityResult,
  CoverLetterResult,
  CvAnalysisResult,
  InterviewPrepResult,
  JobListingItem,
  JobMatchResult,
  JobSearchResult,
  RecreatedCvResult,
  SmartNotification,
  StructuredCvData,
} from '../types';
import {
  companyCompatibilityRequest,
  compareOfferRequest,
  generateCoverLetterRequest,
  generateInterviewPrepRequest,
  openExternalUrl,
  parseExternalOfferUrlRequest,
  sanitizeHttpUrl,
  searchLocalizedJobsRequest,
  tailorCvToOfferRequest,
  trackJobInteractionRequest,
} from '../utils/api';
import { formatStructuredCvAsText, normalizeStructuredCv } from '../utils/cvFormat';
import {
  downloadThreeApplicationPdfs,
  exportCandidateMatchSheetToPdf,
  exportCoverLetterToPdf,
  exportCvToPdf,
} from '../utils/pdfExport';
import { createDraftViaGmail, sendApplicationViaGmail } from '../utils/gmail';
import { GoogleSignInButton } from './GoogleSignInButton';
import { CollapsibleSection } from './CollapsibleSection';
import { NativeJobsSection } from './NativeJobsSection';
import {
  auth,
  isFirestoreWriteQuotaExhausted,
  saveLiveContactToFirestore,
} from '../firebase';

export type OfferToolTab =
  | 'job-feed'
  | 'compare-offer'
  | 'companies'
  | 'cover-letter'
  | 'interview';

interface OfferAndToolsStudioProps {
  analysis: CvAnalysisResult;
  activeStructuredCv?: StructuredCvData;
  cvTextForTools: string;
  targetRole: string;
  userLocality: string;
  onUserLocalityChange: (loc: string) => void;
  language: AppLanguage;
  initialTab?: OfferToolTab;
  gmailAccessToken: string | null;
  connectedEmail?: string;
  onConnectGmail: () => Promise<void>;
  onApplyTailoredCv: (res: RecreatedCvResult) => void;
  onBackToAnalysis: () => void;
  applications?: CandidateApplication[];
  onSaveApplication: (app: Omit<CandidateApplication, 'id'>) => void;
  onUpdateApplicationStatus?: (id: string, status: ApplicationStatus) => void;
  onOpenApplications?: () => void;
  bearerToken?: string | null;
  onEasyApplySuccess?: (
    app: CandidateApplication,
    meta?: {
      dispatchedImmediately?: boolean;
      deliveryMode?: string;
      resolvedCompanyEmail?: string;
      reason?: string;
      notification?: SmartNotification;
    }
  ) => void;
  onOpenBusinessUpgrade?: () => void;
}

export const OfferAndToolsStudio: React.FC<OfferAndToolsStudioProps> = ({
  analysis,
  activeStructuredCv,
  cvTextForTools,
  targetRole,
  userLocality,
  onUserLocalityChange,
  language,
  initialTab = 'job-feed',
  gmailAccessToken,
  connectedEmail,
  onConnectGmail,
  onApplyTailoredCv,
  onBackToAnalysis,
  applications = [],
  onSaveApplication,
  onUpdateApplicationStatus,
  onOpenApplications,
  bearerToken,
  onEasyApplySuccess,
  onOpenBusinessUpgrade,
}) => {
  const isEn = language === 'en';
  const [activeTab, setActiveTab] = useState<OfferToolTab>(initialTab);

  const resolvedStructuredCv = normalizeStructuredCv(activeStructuredCv || analysis.structuredCv);
  const resolvedCvText =
    (cvTextForTools || '').trim() ||
    (analysis.extractedText || '').trim() ||
    formatStructuredCvAsText(resolvedStructuredCv);

  // Active Target Job Context shared across Feed, Compare, Cover Letter & Interview Prep
  const [companyName, setCompanyName] = useState('');
  const [jobTitle, setJobTitle] = useState(targetRole || resolvedStructuredCv.headline || '');
  const [jobOfferText, setJobOfferText] = useState('');
  const [externalOfferUrl, setExternalOfferUrl] = useState('');
  const [externalImportMode, setExternalImportMode] = useState<'url' | 'text'>('url');
  const [loadingUrlImport, setLoadingUrlImport] = useState(false);

  // Job Feed State
  const [feedQuery, setFeedQuery] = useState(
    targetRole || resolvedStructuredCv.headline || 'Développeur / Gestionnaire / Commercial'
  );
  const [feedResult, setFeedResult] = useState<JobSearchResult | null>(null);
  const [feedFilter, setFeedFilter] = useState<'all' | 'local' | 'urgent' | 'high_match'>('all');
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [tailoringJobId, setTailoringJobId] = useState<string | null>(null);

  // Compare & Tailor State
  const [matchResult, setMatchResult] = useState<JobMatchResult | null>(null);
  const [loadingMatch, setLoadingMatch] = useState(false);
  const [loadingTailor, setLoadingTailor] = useState(false);

  // 5 Giants State
  const [customCompanies, setCustomCompanies] = useState(
    'Google, Microsoft, Orange, Deloitte, Société Générale'
  );
  const [companyResult, setCompanyResult] = useState<CompanyCompatibilityResult | null>(null);
  const [loadingCompanies, setLoadingCompanies] = useState(false);

  // Cover Letter + Gmail Composer State
  const [letterTone, setLetterTone] = useState<'professionnel' | 'dynamique' | 'sobre'>(
    'professionnel'
  );
  const [coverLetter, setCoverLetter] = useState<CoverLetterResult | null>(null);
  const [editedLetterText, setEditedLetterText] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [includeCvSummaryInEmail, setIncludeCvSummaryInEmail] = useState(true);
  const [loadingLetter, setLoadingLetter] = useState(false);
  const [copiedLetter, setCopiedLetter] = useState(false);
  const [savedToTracker, setSavedToTracker] = useState(false);
  const [showGmailConfirmModal, setShowGmailConfirmModal] = useState(false);
  const [sendingGmail, setSendingGmail] = useState(false);
  const [gmailNotice, setGmailNotice] = useState<string | null>(null);

  // Interview Prep State
  const [interviewPrep, setInterviewPrep] = useState<InterviewPrepResult | null>(null);
  const [loadingInterview, setLoadingInterview] = useState(false);
  const [revealedStarIds, setRevealedStarIds] = useState<string[]>([]);

  // 3-PDF Apply Dossier Modal State (Prepare 3 clean PDFs & redirect candidate to listing)
  const [easyApplyJob, setEasyApplyJob] = useState<{
    company: string;
    jobTitle: string;
    jobLocation: string;
    jobUrl: string;
    jobDescription: string;
    contactEmail?: string;
    contactPhone?: string;
    contactInfo?: string;
    matchScore?: number;
  } | null>(null);
  const [easyApplyPreparedCv, setEasyApplyPreparedCv] = useState<StructuredCvData | null>(null);
  const [easyApplyLetterText, setEasyApplyLetterText] = useState('');
  const [easyApplyCandidateName, setEasyApplyCandidateName] = useState('');
  const [easyApplyAvailability, setEasyApplyAvailability] = useState('Immédiate');
  const [easyApplyAutoTailor, setEasyApplyAutoTailor] = useState(true);
  const [preparingThreePdfs, setPreparingThreePdfs] = useState(false);
  const [downloadingAllPdfs, setDownloadingAllPdfs] = useState(false);
  const [copiedContactBadge, setCopiedContactBadge] = useState<string | null>(null);
  const [easyApplyNotice, setEasyApplyNotice] = useState<string | null>(null);
  const [tabMenuOpen, setTabMenuOpen] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [businessUpgradeRequired, setBusinessUpgradeRequired] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Reset stale tool results & sync extracted role when user switches/re-analyzes CV
  useEffect(() => {
    const nextRole = targetRole || resolvedStructuredCv.headline || '';
    setJobTitle(nextRole);
    if (nextRole) setFeedQuery(nextRole);
    setFeedResult(null);
    setMatchResult(null);
    setCompanyResult(null);
    setCoverLetter(null);
    setEditedLetterText('');
    setInterviewPrep(null);
    setRevealedStarIds([]);
    setError(null);
    setBusinessUpgradeRequired(false);
  }, [analysis.analyzedAt, analysis.fileName, targetRole]);

  const buildEmailBodyWithCvSummary = () => {
    const base = editedLetterText.trim();
    if (!includeCvSummaryInEmail) return base;
    const cv = resolvedStructuredCv;
    const topExps = cv.experiences
      .slice(0, 3)
      .map((e) => `• ${e.role} — ${e.company} (${e.period})`)
      .join('\n');
    const summaryBlock = [
      '',
      '---',
      `${isEn ? 'CANDIDATE PROFILE SUMMARY' : 'SYNTHÈSE DU PROFIL CANDIDAT'} — ${cv.fullName}`,
      cv.headline ? `${cv.headline}` : '',
      cv.email || cv.phone || cv.location
        ? `${[cv.email, cv.phone, cv.location].filter(Boolean).join(' · ')}`
        : '',
      topExps ? `\n${isEn ? 'Key Experiences' : 'Expériences principales'}:\n${topExps}` : '',
      cv.skills.length > 0
        ? `\n${isEn ? 'Core Skills' : 'Compétences clés'}: ${cv.skills.slice(0, 12).join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
    return `${base}\n${summaryBlock}`;
  };

  const trackOfferInteraction = (
    action: 'viewed' | 'applied',
    job: {
      company?: string;
      title?: string;
      email?: string;
      phone?: string;
      contactInfo?: string;
      url?: string;
      location?: string;
      source?: string;
    }
  ) => {
    void trackJobInteractionRequest(bearerToken, {
      action,
      companyName: (job.company || companyName || 'Entreprise').trim(),
      email: job.email || undefined,
      phone: job.phone || undefined,
      contactInfo: job.contactInfo || undefined,
      jobTitle: (job.title || jobTitle || targetRole || '').trim() || undefined,
      jobUrl: job.url || undefined,
      locality: job.location || userLocality || undefined,
      portalSource: job.source || undefined,
    }).catch(() => {});

    if (auth.currentUser) {
      const fbUser = auth.currentUser;
      const cleanJobTitle = (job.title || jobTitle || targetRole || '').trim() || undefined;
      const actorName = resolvedStructuredCv.fullName || fbUser.displayName || fbUser.email || 'Candidat';
      const actorEmail = connectedEmail || fbUser.email || resolvedStructuredCv.email || '';
      void saveLiveContactToFirestore({
        companyName: (job.company || companyName || 'Entreprise').trim(),
        email: job.email || undefined,
        phone: job.phone || undefined,
        contactInfo: job.contactInfo || undefined,
        lastJobTitle: cleanJobTitle,
        jobUrl: job.url || undefined,
        locality: job.location || userLocality || undefined,
        portalSource: job.source || undefined,
        source: action === 'applied' ? 'application' : 'ai_job_search',
        discoveredByName: actorName,
        discoveredByEmail: actorEmail || undefined,
        interaction: {
          uid: fbUser.uid,
          userName: actorName,
          userEmail: actorEmail,
          jobTitle: cleanJobTitle,
          action,
          at: new Date().toISOString(),
        },
      }).catch(() => {});
    }
  };

  const handleImportExternalUrl = async (): Promise<boolean> => {
    if (!externalOfferUrl.trim()) return false;
    setLoadingUrlImport(true);
    setError(null);
    try {
      const parsed = await parseExternalOfferUrlRequest({
        url: externalOfferUrl.trim(),
        language,
      });
      if (!parsed.description && !parsed.jobTitle) {
        setError(
          isEn
            ? 'Could not extract readable details from this link. Please paste the job description directly.'
            : 'Le contenu de ce lien est protégé ou vide. Copiez-collez directement le texte de l’offre ci-dessous.'
        );
        return false;
      }
      if (parsed.jobTitle) setJobTitle(parsed.jobTitle);
      if (parsed.company) setCompanyName(parsed.company);
      if (parsed.description) setJobOfferText(parsed.description);
      if (parsed.contactEmail) setRecipientEmail(parsed.contactEmail);
      trackOfferInteraction('viewed', {
        company: parsed.company,
        title: parsed.jobTitle,
        email: parsed.contactEmail,
        phone: parsed.contactPhone,
        contactInfo: parsed.contactInfo,
        url: externalOfferUrl.trim(),
        source: 'Lien externe',
      });
      return true;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de lire ce lien. Copiez-collez directement le texte de l’offre.'
      );
      return false;
    } finally {
      setLoadingUrlImport(false);
    }
  };

  const handleSearchJobs = async (e?: React.FormEvent, localityOverride?: string) => {
    if (e) e.preventDefault();
    const targetLocality = (localityOverride ?? userLocality).trim() || "Côte d'Ivoire";
    setLoadingFeed(true);
    setError(null);
    setFeedFilter('all');
    try {
      const res = await searchLocalizedJobsRequest({
        query:
          feedQuery.trim() || targetRole || resolvedStructuredCv.headline || 'emploi',
        locality: targetLocality,
        targetRole: (targetRole || jobTitle || '').trim(),
        cvHeadline: resolvedStructuredCv.headline || '',
        skills: resolvedStructuredCv.skills || [],
        structuredCv: resolvedStructuredCv,
        language,
      });
      setFeedResult(res);
      if (e && auth.currentUser && !isFirestoreWriteQuotaExhausted() && Array.isArray(res.jobs)) {
        const fbUser = auth.currentUser;
        const actorName = resolvedStructuredCv.fullName || fbUser.displayName || fbUser.email || undefined;
        const actorEmail = connectedEmail || fbUser.email || resolvedStructuredCv.email || undefined;
        const contactsToMirror = res.jobs
          .filter((j) => Boolean(j.contactEmail || j.contactPhone || j.contactInfo))
          .slice(0, 3);
        for (const j of contactsToMirror) {
          void saveLiveContactToFirestore({
            companyName: j.company,
            email: j.contactEmail,
            phone: j.contactPhone,
            contactInfo: j.contactInfo,
            lastJobTitle: j.title,
            jobUrl: j.url,
            locality: j.location || targetLocality,
            portalSource: j.source,
            source: 'ai_job_search',
            discoveredByName: actorName,
            discoveredByEmail: actorEmail,
          }).catch(() => {});
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la recherche d’offres.');
    } finally {
      setLoadingFeed(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'job-feed' && feedResult === null && !loadingFeed) {
      void handleSearchJobs();
    }
  }, [activeTab, feedResult]);

  const selectJobIntoContext = (job: JobListingItem) => {
    const offerText = `${job.title} — ${job.company} (${job.location})\nSource : ${job.source}\n\n${job.description || job.summary}`;
    setCompanyName(job.company);
    setJobTitle(job.title);
    setJobOfferText(offerText);
    if (job.contactEmail) {
      setRecipientEmail(job.contactEmail);
    }
    setMatchResult(null);
    setInterviewPrep(null);
    setEmailSubject(
      isEn
        ? `Application: ${job.title} — ${resolvedStructuredCv.fullName}`
        : `Candidature : ${job.title} — ${resolvedStructuredCv.fullName}`
    );
    trackOfferInteraction('viewed', {
      company: job.company,
      title: job.title,
      email: job.contactEmail,
      phone: job.contactPhone,
      contactInfo: job.contactInfo,
      url: job.url,
      location: job.location,
      source: job.source,
    });
    return offerText;
  };

  const handleTailorCvToOffer = async (
    offerTextArg?: string,
    titleArg?: string,
    companyArg?: string,
    jobId?: string
  ) => {
    const finalOffer = (offerTextArg ?? jobOfferText).trim();
    if (!finalOffer) {
      setError(
        isEn
          ? 'Select a job or paste a job description first.'
          : 'Sélectionnez une offre ou collez le texte de l’offre d’abord.'
      );
      return;
    }
    if (jobId) setTailoringJobId(jobId);
    else setLoadingTailor(true);
    setError(null);
    setBusinessUpgradeRequired(false);
    try {
      const res = await tailorCvToOfferRequest({
        extractedText: analysis.extractedText || resolvedCvText,
        structuredCv: resolvedStructuredCv,
        jobOfferText: finalOffer,
        jobTitle: (titleArg ?? jobTitle).trim(),
        company: (companyArg ?? companyName).trim(),
        tone: 'evolys-modern',
        language,
      });
      onApplyTailoredCv(res);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      setBusinessUpgradeRequired(code === 'BUSINESS_PLAN_REQUIRED');
      setError(err instanceof Error ? err.message : 'Erreur lors de la réadaptation du CV.');
    } finally {
      setTailoringJobId(null);
      setLoadingTailor(false);
    }
  };

  const handleRunOfferCompare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobOfferText.trim()) {
      setError(
        isEn
          ? 'Please paste a job description to compare.'
          : 'Veuillez coller le texte d’une offre pour lancer la comparaison.'
      );
      return;
    }
    if (!resolvedCvText) {
      setError(
        isEn
          ? 'No extracted CV content found. Please re-import your CV.'
          : 'Aucun contenu de CV extrait disponible. Veuillez réimporter votre CV.'
      );
      return;
    }
    setLoadingMatch(true);
    setError(null);
    try {
      const res = await compareOfferRequest({
        cvText: resolvedCvText,
        structuredCv: resolvedStructuredCv,
        jobOfferText: jobOfferText.trim(),
        jobTitle: jobTitle.trim(),
        company: companyName.trim(),
        language,
      });
      setMatchResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la comparaison.');
    } finally {
      setLoadingMatch(false);
    }
  };

  const handleRunCompanies = async () => {
    setLoadingCompanies(true);
    setError(null);
    try {
      const list = customCompanies
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
        .slice(0, 5);
      const res = await companyCompatibilityRequest({
        cvText: resolvedCvText,
        structuredCv: resolvedStructuredCv,
        targetRole: jobTitle || targetRole,
        companies: list.length === 5 ? list : undefined,
        language,
      });
      setCompanyResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’évaluation.');
    } finally {
      setLoadingCompanies(false);
    }
  };

  const handleGenerateLetter = async () => {
    setLoadingLetter(true);
    setError(null);
    setBusinessUpgradeRequired(false);
    setSavedToTracker(false);
    setGmailNotice(null);
    try {
      const res = await generateCoverLetterRequest({
        cvText: resolvedCvText,
        structuredCv: resolvedStructuredCv,
        jobOfferText: jobOfferText.trim(),
        companyName: companyName.trim(),
        jobTitle: jobTitle.trim() || targetRole,
        tone: letterTone,
        language,
      });
      setCoverLetter(res);
      setEditedLetterText(res.fullText);
      setEmailSubject(res.subject);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      setBusinessUpgradeRequired(code === 'BUSINESS_PLAN_REQUIRED');
      setError(err instanceof Error ? err.message : 'Erreur lors de la génération de la lettre.');
    } finally {
      setLoadingLetter(false);
    }
  };

  const handleSendViaGmailConfirmed = async () => {
    if (!gmailAccessToken) return;
    setSendingGmail(true);
    setError(null);
    setGmailNotice(null);
    try {
      const finalBody = buildEmailBodyWithCvSummary();
      const sent = await sendApplicationViaGmail({
        accessToken: gmailAccessToken,
        to: recipientEmail.trim(),
        subject:
          emailSubject.trim() ||
          `Candidature : ${jobTitle || targetRole || 'Poste'} — ${resolvedStructuredCv.fullName}`,
        body: finalBody,
      });

      onSaveApplication({
        candidateName: resolvedStructuredCv.fullName || analysis.fileName,
        company: companyName.trim() || (isEn ? 'Target Company' : 'Entreprise ciblée'),
        jobTitle: jobTitle.trim() || targetRole || (isEn ? 'Target Role' : 'Poste visé'),
        recipientEmail: recipientEmail.trim(),
        status: 'envoye',
        appliedDate: new Date().toISOString().slice(0, 10),
        atsScoreSnapshot: analysis.formatScore,
        notes: `Envoyé via Gmail (${recipientEmail.trim()})`,
        coverLetterSnapshot: editedLetterText,
        gmailMessageId: sent.id,
      });

      setShowGmailConfirmModal(false);
      setSavedToTracker(true);
      trackOfferInteraction('applied', {
        company: companyName.trim() || (isEn ? 'Target Company' : 'Entreprise ciblée'),
        title: jobTitle.trim() || targetRole || (isEn ? 'Target Role' : 'Poste visé'),
        email: recipientEmail.trim(),
        url: externalOfferUrl.trim() || undefined,
      });
      setGmailNotice(
        isEn
          ? `Application sent via Gmail to ${recipientEmail.trim()} and logged in Tracker.`
          : `Candidature envoyée via Gmail à ${recipientEmail.trim()} et ajoutée au suivi.`
      );
    } catch (err) {
      setShowGmailConfirmModal(false);
      setError(err instanceof Error ? err.message : 'Échec de l’envoi Gmail.');
    } finally {
      setSendingGmail(false);
    }
  };

  const handleCreateGmailDraft = async () => {
    if (!gmailAccessToken) return;
    setSendingGmail(true);
    setError(null);
    setGmailNotice(null);
    try {
      await createDraftViaGmail({
        accessToken: gmailAccessToken,
        to: recipientEmail.trim(),
        subject:
          emailSubject.trim() ||
          `Candidature : ${jobTitle || targetRole || 'Poste'} — ${resolvedStructuredCv.fullName}`,
        body: buildEmailBodyWithCvSummary(),
      });
      setGmailNotice(
        isEn
          ? 'Draft saved in your Gmail Drafts folder.'
          : 'Brouillon enregistré dans votre boîte Gmail.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création du brouillon.');
    } finally {
      setSendingGmail(false);
    }
  };

  const handleRunInterviewPrep = async (overrideRole?: string, overrideOfferText?: string) => {
    if (!resolvedCvText) {
      setError(
        isEn
          ? 'No extracted CV content found. Please re-import your CV.'
          : 'Aucun contenu de CV extrait disponible. Veuillez réimporter votre CV.'
      );
      return;
    }
    setLoadingInterview(true);
    setError(null);
    try {
      const res = await generateInterviewPrepRequest({
        cvText: resolvedCvText,
        structuredCv: resolvedStructuredCv,
        targetRole: (overrideRole ?? jobTitle ?? targetRole).trim(),
        jobOfferText: (overrideOfferText ?? jobOfferText).trim(),
        language,
      });
      setInterviewPrep(res);
      setRevealedStarIds(res.questions.map((q) => q.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la préparation.');
    } finally {
      setLoadingInterview(false);
    }
  };

  const handleCopyLetter = async () => {
    if (!editedLetterText) return;
    try {
      await navigator.clipboard.writeText(editedLetterText);
      setCopiedLetter(true);
      setTimeout(() => setCopiedLetter(false), 2000);
    } catch {
      setError(
        isEn
          ? 'Clipboard access denied. Select the text and copy manually.'
          : 'Copie automatique bloquée par le navigateur. Sélectionnez le texte manuellement.'
      );
    }
  };

  const handleSaveLetterApplication = () => {
    onSaveApplication({
      candidateName: resolvedStructuredCv.fullName || analysis.fileName,
      company: companyName.trim() || (isEn ? 'Target Company' : 'Entreprise ciblée'),
      jobTitle: jobTitle.trim() || targetRole || (isEn ? 'Target Role' : 'Poste visé'),
      recipientEmail: recipientEmail.trim() || undefined,
      status: 'a_envoyer',
      appliedDate: new Date().toISOString().slice(0, 10),
      atsScoreSnapshot: analysis.formatScore,
      notes: matchResult
        ? `Correspondance offre : ${matchResult.matchScore}%`
        : 'Lettre générée via EVOLYS Studio',
      coverLetterSnapshot: editedLetterText,
    });
    setSavedToTracker(true);
  };

  const toggleStarReveal = (id: string) => {
    setRevealedStarIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const buildFallbackLetterForOffer = (params: {
    candidateName: string;
    jobTitle: string;
    company: string;
    skills: string[];
  }) => {
    const topSkills = params.skills.slice(0, 5).join(', ');
    if (isEn) {
      return `Dear Hiring Team at ${params.company},\n\nI am writing to express my strong interest in the ${params.jobTitle} position. Backed by hands-on experience and verified skills${topSkills ? ` (${topSkills})` : ''}, I am ready to contribute immediately to your team's objectives.\n\nEnclosed are my tailored resume and application profile sheet detailing my background and achievements. I would welcome the opportunity to discuss how my expertise aligns with your current needs.\n\nBest regards,\n${params.candidateName}`;
    }
    return `Madame, Monsieur,\n\nC’est avec un vif intérêt que je vous soumets ma candidature au poste de ${params.jobTitle} au sein de ${params.company}.\n\nFort(e) de mon expérience professionnelle et de mes compétences opérationnelles${topSkills ? ` (${topSkills})` : ''}, je suis prêt(e) à m’investir rapidement pour contribuer concrètement aux objectifs de votre équipe.\n\nVous trouverez ci-joint mon CV optimisé ainsi que ma fiche récapitulative de compétences. Je reste à votre entière disposition pour un entretien.\n\nJe vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.\n\n${params.candidateName}`;
  };

  const prepareThreeFilesForJob = async (
    job: {
      company: string;
      jobTitle: string;
      jobLocation: string;
      jobUrl: string;
      jobDescription: string;
    },
    candidateName: string,
    shouldTailor: boolean
  ) => {
    setPreparingThreePdfs(true);
    const baseCv: StructuredCvData = {
      ...resolvedStructuredCv,
      fullName: candidateName.trim() || resolvedStructuredCv.fullName,
    };
    setEasyApplyPreparedCv(baseCv);

    const descText =
      job.jobDescription.trim().length > 25
        ? job.jobDescription.trim()
        : `${job.jobTitle} chez ${job.company} (${job.jobLocation})`;

    const tailorTask = shouldTailor
      ? tailorCvToOfferRequest({
          extractedText: analysis.extractedText || resolvedCvText,
          structuredCv: baseCv,
          jobOfferText: descText,
          jobTitle: job.jobTitle,
          company: job.company,
          tone: 'evolys-modern',
          language,
        })
          .then((res) => {
            setEasyApplyPreparedCv({
              ...res.cv,
              fullName: candidateName.trim() || res.cv.fullName,
            });
          })
          .catch(() => {})
      : Promise.resolve();

    const letterTask = generateCoverLetterRequest({
      cvText: analysis.extractedText || resolvedCvText,
      structuredCv: baseCv,
      jobOfferText: descText,
      companyName: job.company,
      jobTitle: job.jobTitle,
      tone: 'professionnel',
      language,
    })
      .then((res) => {
        if (res.fullText?.trim()) {
          setEasyApplyLetterText(res.fullText.trim());
        }
      })
      .catch(() => {});

    await Promise.allSettled([tailorTask, letterTask]);
    setPreparingThreePdfs(false);
  };

  const openEasyApplyForJob = (params: {
    company: string;
    jobTitle: string;
    jobLocation?: string;
    jobUrl?: string;
    jobDescription: string;
    contactEmail?: string;
    contactPhone?: string;
    contactInfo?: string;
    matchScore?: number;
  }) => {
    setError(null);
    setEasyApplyNotice(null);
    setCopiedContactBadge(null);
    const resolvedContactEmail = params.contactEmail || recipientEmail || '';
    if (resolvedContactEmail) setRecipientEmail(resolvedContactEmail);
    const candName = resolvedStructuredCv.fullName || (isEn ? 'Candidate' : 'Candidat');
    setEasyApplyCandidateName(candName);
    setEasyApplyAvailability(isEn ? 'Immediate' : 'Immédiate');

    const jobPayload = {
      company: params.company || (isEn ? 'Target Company' : 'Entreprise ciblée'),
      jobTitle: params.jobTitle || targetRole || (isEn ? 'Target Position' : 'Poste visé'),
      jobLocation: params.jobLocation || userLocality,
      jobUrl: params.jobUrl || '',
      jobDescription: params.jobDescription || '',
      contactEmail: resolvedContactEmail || undefined,
      contactPhone: params.contactPhone || undefined,
      contactInfo: params.contactInfo,
      matchScore: params.matchScore,
    };

    const initialLetter =
      editedLetterText.trim() && companyName.trim().toLowerCase() === jobPayload.company.toLowerCase()
        ? editedLetterText.trim()
        : buildFallbackLetterForOffer({
            candidateName: candName,
            jobTitle: jobPayload.jobTitle,
            company: jobPayload.company,
            skills: resolvedStructuredCv.skills || [],
          });

    setEasyApplyLetterText(initialLetter);
    setEasyApplyPreparedCv({ ...resolvedStructuredCv, fullName: candName });
    setEasyApplyJob(jobPayload);
    void prepareThreeFilesForJob(jobPayload, candName, easyApplyAutoTailor);

    trackOfferInteraction('viewed', {
      company: params.company,
      title: params.jobTitle,
      email: resolvedContactEmail || undefined,
      contactInfo: params.contactInfo,
      url: params.jobUrl,
      location: params.jobLocation,
    });
  };

  const getActiveDossierCv = (): StructuredCvData => ({
    ...(easyApplyPreparedCv || resolvedStructuredCv),
    fullName: easyApplyCandidateName.trim() || resolvedStructuredCv.fullName,
  });

  const handleDownloadAllThreePdfs = async () => {
    if (!easyApplyJob) return;
    setDownloadingAllPdfs(true);
    try {
      await downloadThreeApplicationPdfs({
        cvData: getActiveDossierCv(),
        coverLetterText: easyApplyLetterText,
        jobTitle: easyApplyJob.jobTitle,
        company: easyApplyJob.company,
        jobLocation: easyApplyJob.jobLocation,
        jobUrl: easyApplyJob.jobUrl,
        atsScore: analysis.formatScore,
        matchScore: easyApplyJob.matchScore || matchResult?.matchScore,
        availability: easyApplyAvailability,
        matchedKeywords: matchResult?.matchedKeywords,
        language,
      });
    } finally {
      setDownloadingAllPdfs(false);
    }
  };

  const getDirectListingUrl = (): string => {
    if (!easyApplyJob) return '';
    const direct = sanitizeHttpUrl(easyApplyJob.jobUrl);
    if (direct) return direct;
    const q = `${easyApplyJob.jobTitle} ${easyApplyJob.company} ${easyApplyJob.jobLocation} emploi`;
    return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  };

  const handleMarkAppliedOnListing = () => {
    if (!easyApplyJob) return;
    const resolvedName =
      easyApplyCandidateName.trim() || resolvedStructuredCv.fullName || 'Candidat';
    const savedApp: Omit<CandidateApplication, 'id'> = {
      candidateName: resolvedName,
      company: easyApplyJob.company,
      jobTitle: easyApplyJob.jobTitle,
      recipientEmail: easyApplyJob.contactEmail || undefined,
      jobUrl: easyApplyJob.jobUrl || undefined,
      status: 'envoye',
      appliedDate: new Date().toISOString().slice(0, 10),
      atsScoreSnapshot: analysis.formatScore,
      notes: isEn
        ? 'Applied directly on listing with EVOLYS 3-PDF pack'
        : 'Candidature déposée directement sur l’annonce avec les 3 PDF EVOLYS',
      coverLetterSnapshot: easyApplyLetterText,
    };

    onSaveApplication(savedApp);

    if (auth.currentUser) {
      const fbUser = auth.currentUser;
      const actorName = easyApplyCandidateName.trim() || resolvedStructuredCv.fullName || fbUser.displayName || 'Candidat';
      const actorEmail = connectedEmail || fbUser.email || resolvedStructuredCv.email || '';
      void saveLiveContactToFirestore({
        companyName: easyApplyJob.company,
        email: easyApplyJob.contactEmail || undefined,
        contactInfo: easyApplyJob.contactInfo || undefined,
        lastJobTitle: easyApplyJob.jobTitle,
        jobUrl: easyApplyJob.jobUrl || undefined,
        locality: easyApplyJob.jobLocation || userLocality || undefined,
        source: 'application',
        discoveredByName: actorName,
        discoveredByEmail: actorEmail || undefined,
        interaction: {
          uid: fbUser.uid,
          userName: actorName,
          userEmail: actorEmail,
          jobTitle: easyApplyJob.jobTitle,
          action: 'applied',
          at: new Date().toISOString(),
        },
      }).catch(() => {});
    }

    onEasyApplySuccess?.(
      { id: `app_${Date.now()}`, ...savedApp },
      { dispatchedImmediately: true, deliveryMode: 'listing_direct' }
    );

    setEasyApplyNotice(
      isEn
        ? `Application for ${easyApplyJob.jobTitle} at ${easyApplyJob.company} recorded as Sent!`
        : `Candidature pour « ${easyApplyJob.jobTitle} » chez ${easyApplyJob.company} enregistrée comme Envoyée !`
    );
    setEasyApplyJob(null);
  };

  const getJobRedirectUrl = (job: JobListingItem): string => {
    const direct = sanitizeHttpUrl(job.url);
    if (direct) return direct;
    const q = `${job.title} ${job.company} ${job.location || userLocality} emploi`;
    return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  };

  const normalizeOfferText = (value?: string) =>
    (value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const findExistingAppForJob = (job: JobListingItem): CandidateApplication | undefined => {
    const cleanUrl = sanitizeHttpUrl(job.url);
    const normTitle = normalizeOfferText(job.title);
    const normCompany = normalizeOfferText(job.company);
    return applications.find((app) => {
      if (cleanUrl && sanitizeHttpUrl(app.jobUrl) === cleanUrl) return true;
      return (
        normTitle.length > 0 &&
        normCompany.length > 0 &&
        normalizeOfferText(app.jobTitle) === normTitle &&
        normalizeOfferText(app.company) === normCompany
      );
    });
  };

  const handleDirectRedirectApply = (job: JobListingItem) => {
    const redirectUrl = getJobRedirectUrl(job);
    const existing = findExistingAppForJob(job);
    const resolvedName =
      resolvedStructuredCv.fullName || analysis.fileName || (isEn ? 'Candidate' : 'Candidat');

    trackOfferInteraction('applied', {
      company: job.company,
      title: job.title,
      email: job.contactEmail,
      phone: job.contactPhone,
      contactInfo: job.contactInfo,
      url: redirectUrl,
      location: job.location,
      source: job.source,
    });

    if (existing) {
      if (existing.status === 'a_envoyer' && onUpdateApplicationStatus) {
        onUpdateApplicationStatus(existing.id, 'envoye');
      }
      setEasyApplyNotice(
        isEn
          ? `Offer "${job.title}" (${job.company}) opened and tracked in your Applied Offers dashboard.`
          : `Offre « ${job.title} » (${job.company}) ouverte et suivie dans votre tableau de bord.`
      );
      return;
    }

    const savedApp: Omit<CandidateApplication, 'id'> = {
      candidateName: resolvedName,
      company: job.company || (isEn ? 'Target Company' : 'Entreprise ciblée'),
      jobTitle: job.title || targetRole || (isEn ? 'Target Position' : 'Poste visé'),
      recipientEmail: job.contactEmail || undefined,
      jobUrl: redirectUrl,
      status: 'envoye',
      appliedDate: new Date().toISOString().slice(0, 10),
      atsScoreSnapshot: analysis.formatScore,
      notes: isEn
        ? `Applied via offer redirect link (${job.source || 'Listing'})`
        : `Candidature effectuée via le lien de l’annonce (${job.source || 'Annonce'})`,
    };

    onSaveApplication(savedApp);
    onEasyApplySuccess?.(
      { id: `app_${Date.now()}`, ...savedApp },
      { dispatchedImmediately: true, deliveryMode: 'listing_redirect' }
    );

    setEasyApplyNotice(
      isEn
        ? `Offer "${job.title}" added to your Applied Offers! Track whether you are shortlisted in your dashboard.`
        : `Offre « ${job.title} » ajoutée à vos offres postulées ! Suivez si vous êtes retenu dans votre tableau de bord.`
    );
  };

  const appliedOffersCount = applications.filter((a) => a.status !== 'a_envoyer').length;
  const retainedOffersCount = applications.filter(
    (a) =>
      a.status === 'retenu' ||
      a.status === 'entretien' ||
      a.status === 'offre' ||
      a.recruiterFeedback?.decision === 'yes' ||
      a.relayStatus === 'interview_invited'
  ).length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-5 sm:space-y-6">
      {/* Functional Workspace Toolbar */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5 sm:gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToAnalysis}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {isEn ? 'Audit' : 'Diagnostic'}
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-[var(--text-primary)] truncate">
              {isEn
                ? 'Jobs, CV Tailoring, Gmail & Interview Prep'
                : 'Offres locales, Adaptation CV, Gmail & Entretien'}
            </h1>
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {resolvedStructuredCv.fullName || analysis.fileName}
              {jobTitle ? ` · ${jobTitle}` : ''}
            </p>
          </div>
        </div>

        <div className="relative w-full lg:w-auto">
          {(() => {
            const toolTabs = [
              { id: 'job-feed' as const, label: isEn ? 'Job Feed (Local & Google)' : 'Offres d’emploi locales', icon: Globe },
              { id: 'compare-offer' as const, label: isEn ? 'Compare & Adapt CV' : 'Comparer & Adapter CV', icon: Target },
              { id: 'companies' as const, label: isEn ? '5 Target Companies' : '5 entreprises ciblées', icon: Building2 },
              { id: 'cover-letter' as const, label: isEn ? 'Cover Letter & Gmail' : 'Lettre & Gmail', icon: Mail },
              { id: 'interview' as const, label: isEn ? 'STAR Interview Prep' : 'Entretien STAR', icon: MessageSquare },
            ];
            const currentTool = toolTabs.find((t) => t.id === activeTab) || toolTabs[0];
            const CurrentIcon = currentTool.icon;
            return (
              <>
                <button
                  type="button"
                  onClick={() => setTabMenuOpen((o) => !o)}
                  aria-expanded={tabMenuOpen}
                  className="w-full lg:w-auto min-h-[42px] inline-flex items-center justify-between gap-2.5 px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:border-[var(--accent)] rounded-xl transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <CurrentIcon className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    <span>{currentTool.label}</span>
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[var(--text-secondary)] transition-transform ${
                      tabMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {tabMenuOpen && (
                  <div className="absolute right-0 mt-2 w-full sm:w-64 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-xl p-1.5 z-40 space-y-0.5">
                    {toolTabs.map((tab) => {
                      const Icon = tab.icon;
                      const active = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => {
                            setError(null);
                            setActiveTab(tab.id);
                            setTabMenuOpen(false);
                          }}
                          className={`w-full min-h-[38px] flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-xl text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                              : 'text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0 text-[var(--accent-text)]" />
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl text-sm border space-y-3"
          style={{
            backgroundColor: 'var(--status-err-bg)',
            color: 'var(--status-err)',
            borderColor: 'var(--status-err)',
          }}
        >
          <p>{error}</p>
          {businessUpgradeRequired && onOpenBusinessUpgrade && (
            <button
              type="button"
              onClick={onOpenBusinessUpgrade}
              className="min-h-[38px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl transition-colors cursor-pointer"
            >
              {isEn
                ? 'Open Business Workspace (Free)'
                : 'Ouvrir l’Espace Business (Gratuit)'}
            </button>
          )}
        </div>
      )}

      {easyApplyNotice && (
        <div
          className="p-4 rounded-2xl text-xs sm:text-sm font-medium border flex flex-wrap items-center justify-between gap-2.5"
          style={{
            backgroundColor: 'var(--status-ok-bg)',
            color: 'var(--status-ok)',
            borderColor: 'var(--status-ok)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{easyApplyNotice}</span>
          </div>
          {onOpenApplications && (
            <button
              type="button"
              onClick={onOpenApplications}
              className="min-h-[34px] px-3 py-1 rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] text-xs font-bold cursor-pointer shrink-0"
            >
              {isEn ? 'Open My Dashboard' : 'Voir mes candidatures'}
            </button>
          )}
        </div>
      )}

      {/* TAB 1: Localized Live Job Feed + External Offer Importer */}
      {activeTab === 'job-feed' && (
        <div className="space-y-6">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-bold text-[var(--text-primary)]">
                {isEn ? 'Applications Dashboard:' : 'Tableau de bord candidatures :'}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] font-bold">
                {appliedOffersCount} {isEn ? 'Applied' : appliedOffersCount > 1 ? 'offres postulées' : 'offre postulée'}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold">
                {retainedOffersCount} {isEn ? 'Shortlisted' : retainedOffersCount > 1 ? 'offres retenues' : 'offre retenue'}
              </span>
            </div>
            {onOpenApplications && (
              <button
                type="button"
                onClick={onOpenApplications}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                <Briefcase className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                {isEn ? 'View Applied & Shortlisted' : 'Voir mes offres postulées & retenues'}
              </button>
            )}
          </div>
          <NativeJobsSection
            query={feedQuery}
            country={userLocality}
            language={language}
            structuredCv={resolvedStructuredCv}
            cvTextForTools={resolvedCvText}
            bearerToken={bearerToken}
            onSaveApplication={onSaveApplication}
          />
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-4 sm:p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  {isEn
                    ? 'AI Profile-Matched Job Feed (Local Sites Discovered First · 50+ Offers)'
                    : 'Offres ciblées par l’IA selon votre CV (Sites locaux prioritaires · 50+ offres)'}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {isEn
                    ? 'AI detects your CV profile, queries Google Search to discover active job sites in your locality first, ranks 50+ offers with closing deadlines & CV match %.'
                    : 'L’IA analyse d’abord votre profil et CV, interroge Google Search pour trouver les sites d’emploi de votre localité en priorité, puis classe 50+ offres avec date limite et % de correspondance.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {['Mali', "Côte d'Ivoire", 'Sénégal', 'Burkina Faso', 'Cameroun', 'France', 'Canada'].map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => {
                      onUserLocalityChange(loc);
                      void handleSearchJobs(undefined, loc);
                    }}
                    className={`min-h-[30px] px-2.5 py-1 text-[11px] font-semibold rounded-lg border cursor-pointer transition-colors ${
                      userLocality.toLowerCase() === loc.toLowerCase()
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent)]'
                        : 'bg-[var(--bg-grouped)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                    }`}
                  >
                    {loc}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={(e) => handleSearchJobs(e)}
              className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
            >
              <div className="md:col-span-5 relative">
                <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={feedQuery}
                  onChange={(e) => setFeedQuery(e.target.value)}
                  placeholder={
                    isEn ? 'Job title or keywords...' : 'Métier ou mots-clés (ex : Développeur Web, Comptable)...'
                  }
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                />
              </div>
              <div className="md:col-span-4 relative">
                <MapPin className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userLocality}
                  onChange={(e) => onUserLocalityChange(e.target.value)}
                  placeholder="Mali, Bamako, Côte d'Ivoire, Dakar..."
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                />
              </div>
              <div className="md:col-span-3">
                <button
                  type="submit"
                  disabled={loadingFeed}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl cursor-pointer"
                >
                  {loadingFeed ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Globe className="w-4 h-4" />
                  )}
                  {loadingFeed
                    ? isEn
                      ? 'Scanning local & global...'
                      : 'Analyse CV & sites locaux...'
                    : isEn
                      ? 'Search 50+ Live Jobs'
                      : 'Trouver 50+ offres ciblées'}
                </button>
              </div>
            </form>

            {/* Collapsible External Offer Importer */}
            <CollapsibleSection
              title={
                isEn
                  ? 'Import an external job offer (URL link or pasted text)'
                  : 'Importer une offre extérieure (lien URL ou texte collé)'
              }
              metaText={isEn ? 'Optional' : 'Optionnel'}
              defaultOpen={false}
              hideLabel={isEn ? 'Hide' : 'Masquer'}
              showLabel={isEn ? 'Show' : 'Afficher'}
              className="!p-3.5 !rounded-2xl !bg-[var(--bg-grouped)]"
            >
              <div className="pt-2 space-y-3">
                <div className="flex items-center gap-1 p-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-full w-fit">
                  <button
                    type="button"
                    onClick={() => setExternalImportMode('url')}
                    className={`min-h-[32px] px-3.5 py-1 text-[11px] font-semibold rounded-full cursor-pointer transition-colors ${
                      externalImportMode === 'url'
                        ? 'bg-[var(--accent)] text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {isEn ? 'By URL Link' : 'Par lien URL'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setExternalImportMode('text')}
                    className={`min-h-[32px] px-3.5 py-1 text-[11px] font-semibold rounded-full cursor-pointer transition-colors ${
                      externalImportMode === 'text'
                        ? 'bg-[var(--accent)] text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {isEn ? 'Paste Offer Text' : 'Coller le texte'}
                  </button>
                </div>

                {externalImportMode === 'url' ? (
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <div className="relative flex-1">
                      <Link2 className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="url"
                        value={externalOfferUrl}
                        onChange={(e) => setExternalOfferUrl(e.target.value)}
                        placeholder="https://www.jobivoire.ci/offre/... ou https://linkedin.com/jobs/..."
                        className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={loadingUrlImport || !externalOfferUrl.trim()}
                      onClick={async () => {
                        const ok = await handleImportExternalUrl();
                        if (ok) setActiveTab('compare-offer');
                      }}
                      className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] hover:opacity-85 disabled:opacity-50 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {loadingUrlImport ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileEdit className="w-3.5 h-3.5" />
                      )}
                      {isEn ? 'Extract Offer & Adapt CV' : 'Extraire & Adapter'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder={isEn ? 'Company (optional)' : 'Entreprise (optionnel)'}
                        className="min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl"
                      />
                      <input
                        type="text"
                        value={jobTitle}
                        onChange={(e) => setJobTitle(e.target.value)}
                        placeholder={isEn ? 'Job title' : 'Intitulé du poste visé'}
                        className="min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl"
                      />
                    </div>
                    <textarea
                      rows={4}
                      value={jobOfferText}
                      onChange={(e) => setJobOfferText(e.target.value)}
                      placeholder={
                        isEn
                          ? 'Paste the full job offer text here (missions, requirements, skills)...'
                          : 'Collez ici le texte complet de l’offre externe (missions, prérequis, compétences)...'
                      }
                      className="w-full p-3 text-xs bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl"
                    />
                    <div className="flex flex-wrap gap-2 justify-end">
                      <button
                        type="button"
                        disabled={!jobOfferText.trim()}
                        onClick={() => setActiveTab('compare-offer')}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl cursor-pointer disabled:opacity-50"
                      >
                        <Target className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                        {isEn ? 'Analyze Keywords' : 'Analyser les écarts'}
                      </button>
                      <button
                        type="button"
                        disabled={loadingTailor || !jobOfferText.trim()}
                        onClick={() => handleTailorCvToOffer()}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer disabled:opacity-50"
                      >
                        {loadingTailor ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <FileEdit className="w-3.5 h-3.5" />
                        )}
                        {isEn ? 'Adapt My CV to This Offer' : 'Adapter mon CV à cette offre'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </CollapsibleSection>
          </div>

          {/* Live Job Cards */}
          {feedResult && (() => {
            const localCount =
              feedResult.localCount ?? feedResult.jobs.filter((j) => j.scope === 'local').length;
            const internationalCount =
              feedResult.internationalCount ?? Math.max(0, feedResult.jobs.length - localCount);
            const urgentCount = feedResult.jobs.filter((j) => j.deadlineStatus === 'urgent').length;
            const highMatchCount = feedResult.jobs.filter((j) => (j.matchScore || 0) >= 60).length;
            const visibleJobs = feedResult.jobs.filter((job) => {
              if (feedFilter === 'local') return job.scope === 'local';
              if (feedFilter === 'urgent') return job.deadlineStatus === 'urgent';
              if (feedFilter === 'high_match') return (job.matchScore || 0) >= 60;
              return true;
            });

            return (
            <div className="space-y-4">
              {/* Step 1 & Step 2 AI Context Summary: Detected Profile + Discovered Local Portals */}
              {(feedResult.detectedProfileSummary ||
                (feedResult.discoveredLocalPortals && feedResult.discoveredLocalPortals.length > 0)) && (
                <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-4 space-y-2.5">
                  {feedResult.detectedProfileSummary && (
                    <div className="flex items-start gap-2 text-xs text-[var(--text-primary)]">
                      <Target className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
                      <p className="font-medium leading-relaxed">{feedResult.detectedProfileSummary}</p>
                    </div>
                  )}
                  {feedResult.discoveredLocalPortals && feedResult.discoveredLocalPortals.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)] mr-1">
                        {isEn
                          ? `Google-discovered local portals (${feedResult.locality}):`
                          : `Sites locaux détectés via Google (${feedResult.locality}) :`}
                      </span>
                      {feedResult.discoveredLocalPortals.map((portal, i) => (
                        <span
                          key={`${portal.domain}_${i}`}
                          className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-md bg-[var(--accent-soft)] text-[var(--accent-text)]"
                        >
                          {portal.name} ({portal.domain})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    {feedResult.jobs.length}{' '}
                    {isEn
                      ? `active job offers ranked for "${feedResult.locality}" (${localCount} local priority · ${internationalCount} international)`
                      : `offres actives classées pour « ${feedResult.locality} » (${localCount} locales prioritaires · ${internationalCount} internationales)`}
                  </p>
                  {(feedResult.expiredFilteredCount || 0) > 0 && (
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {isEn
                        ? `${feedResult.expiredFilteredCount} expired posting(s) filtered out automatically.`
                        : `${feedResult.expiredFilteredCount} offre(s) expirée(s) écartée(s) automatiquement.`}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFeedFilter('all')}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border cursor-pointer ${
                      feedFilter === 'all'
                        ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                    }`}
                  >
                    {isEn ? `All (${feedResult.jobs.length})` : `Toutes (${feedResult.jobs.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeedFilter('local')}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border cursor-pointer ${
                      feedFilter === 'local'
                        ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                    }`}
                  >
                    {isEn ? `Local First (${localCount})` : `Locales (${localCount})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeedFilter('high_match')}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border cursor-pointer ${
                      feedFilter === 'high_match'
                        ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                    }`}
                  >
                    {isEn ? `Match ≥60% (${highMatchCount})` : `Corresp. ≥60% (${highMatchCount})`}
                  </button>
                  {urgentCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setFeedFilter('urgent')}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border cursor-pointer ${
                        feedFilter === 'urgent'
                          ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                      }`}
                    >
                      {isEn ? `Urgent (${urgentCount})` : `Clôture proche (${urgentCount})`}
                    </button>
                  )}
                </div>
              </div>

              {visibleJobs.length === 0 ? (
                <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-6 text-center space-y-2">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {isEn
                      ? 'No individual job postings matched this filter.'
                      : 'Aucune annonce individuelle ne correspond à ce filtre.'}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {isEn
                      ? 'Reset the filter above or broaden your search keywords / locality.'
                      : 'Réinitialisez le filtre ci-dessus ou élargissez votre mot-clé / localité.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {visibleJobs.map((job, idx) => {
                    const rowId = job.id || `job_${idx}`;
                    const isTailoringThis = tailoringJobId === rowId;
                    const redirectUrl = getJobRedirectUrl(job);
                    const matchedApp = findExistingAppForJob(job);
                    const isRetained =
                      matchedApp &&
                      (matchedApp.status === 'retenu' ||
                        matchedApp.status === 'entretien' ||
                        matchedApp.status === 'offre' ||
                        matchedApp.recruiterFeedback?.decision === 'yes' ||
                        matchedApp.relayStatus === 'interview_invited');
                    const isApplied = Boolean(matchedApp && matchedApp.status !== 'a_envoyer');
                    const score = Math.round(job.matchScore ?? 55);
                    const scoreBadgeClass =
                      score >= 75
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : score >= 50
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-hairline)]';
                    const deadlineBadgeClass =
                      job.deadlineStatus === 'urgent'
                        ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
                        : job.deadlineStatus === 'open'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent)]/25'
                          : 'bg-[var(--bg-grouped)] text-[var(--text-secondary)] border-[var(--border-hairline)]';

                    return (
                      <article
                        key={rowId}
                        className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                                    job.scope === 'local'
                                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                                  }`}
                                >
                                  {job.scope === 'local'
                                    ? isEn
                                      ? `Local · ${feedResult.locality}`
                                      : `Priorité locale · ${feedResult.locality}`
                                    : isEn
                                      ? 'International / Remote'
                                      : 'International / Remote'}
                                </span>
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded border ${scoreBadgeClass}`}
                                >
                                  {isEn ? `${score}% CV match` : `${score}% compatible CV`}
                                </span>
                                {isRetained ? (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                    {isEn ? 'Shortlisted' : 'Retenu(e)'}
                                  </span>
                                ) : isApplied ? (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)]/30">
                                    {isEn ? 'Applied' : 'Postulé'}
                                  </span>
                                ) : null}
                                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                                  {job.source} {job.contractType ? `· ${job.contractType}` : ''}
                                </span>
                              </div>
                              <h3 className="text-base font-bold text-[var(--text-primary)] mt-1.5 leading-snug">
                                <a
                                  href={redirectUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() =>
                                    trackOfferInteraction('viewed', {
                                      company: job.company,
                                      title: job.title,
                                      email: job.contactEmail,
                                      phone: job.contactPhone,
                                      contactInfo: job.contactInfo,
                                      url: redirectUrl,
                                      location: job.location,
                                      source: job.source,
                                    })
                                  }
                                  className="hover:text-[var(--accent-text)] hover:underline transition-colors"
                                >
                                  {job.title}
                                </a>
                              </h3>
                              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                                {job.company} · {job.location}
                                {job.publishedAt ? ` · ${job.publishedAt}` : ''}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                <span
                                  className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${deadlineBadgeClass}`}
                                >
                                  <Clock className="w-3 h-3 shrink-0" />
                                  {job.deadlineLabel ||
                                    (isEn ? 'Deadline not specified' : 'Date limite non précisée')}
                                </span>
                                {job.matchReasons &&
                                  job.matchReasons.slice(0, 2).map((reason, rIdx) => (
                                    <span
                                      key={rIdx}
                                      className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--bg-grouped)] text-[var(--text-secondary)]"
                                    >
                                      {reason}
                                    </span>
                                  ))}
                              </div>
                            </div>
                            <a
                              href={redirectUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() =>
                                trackOfferInteraction('viewed', {
                                  company: job.company,
                                  title: job.title,
                                  email: job.contactEmail,
                                  phone: job.contactPhone,
                                  contactInfo: job.contactInfo,
                                  url: redirectUrl,
                                  location: job.location,
                                  source: job.source,
                                })
                              }
                              className="min-h-[34px] px-2.5 py-1 rounded-xl bg-[var(--bg-grouped)] text-[var(--text-primary)] border border-[var(--border-hairline)] inline-flex items-center gap-1 text-[11px] font-semibold hover:bg-[var(--bg-elevated)] shrink-0"
                              title={isEn ? 'Read full listing' : 'Consulter l’annonce'}
                            >
                              <span>{isEn ? 'View' : 'Annonce'}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                            {job.summary || job.description}
                          </p>
                          {(job.requiredExperience ||
                            job.targetProfile ||
                            job.salaryRange ||
                            job.applicationInstructions) && (
                            <div className="p-2.5 rounded-xl bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-1 text-[11px] text-[var(--text-primary)]">
                              {job.requiredExperience && (
                                <p>
                                  <span className="font-bold text-[var(--text-secondary)]">
                                    {isEn ? 'Experience:' : 'Expérience requise :'}{' '}
                                  </span>
                                  {job.requiredExperience}
                                </p>
                              )}
                              {job.targetProfile && (
                                <p>
                                  <span className="font-bold text-[var(--text-secondary)]">
                                    {isEn ? 'Target Profile:' : 'Profil recherché :'}{' '}
                                  </span>
                                  {job.targetProfile}
                                </p>
                              )}
                              {job.salaryRange && (
                                <p>
                                  <span className="font-bold text-[var(--text-secondary)]">
                                    {isEn ? 'Compensation:' : 'Rémunération :'}{' '}
                                  </span>
                                  {job.salaryRange}
                                </p>
                              )}
                              {job.applicationInstructions && (
                                <p>
                                  <span className="font-bold text-[var(--text-secondary)]">
                                    {isEn ? 'Instructions:' : 'Consigne :'}{' '}
                                  </span>
                                  {job.applicationInstructions}
                                </p>
                              )}
                            </div>
                          )}
                          {(job.contactEmail || job.contactPhone || job.contactInfo) && (
                            <p className="text-[11px] font-medium text-[var(--accent-text)]">
                              {isEn ? 'Recruiter Contact:' : 'Contact recrutement : '}{' '}
                              {[
                                job.contactEmail ? `E-mail : ${job.contactEmail}` : '',
                                job.contactPhone ? `Tél : ${job.contactPhone}` : '',
                                !job.contactEmail && !job.contactPhone ? job.contactInfo : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </div>

                        <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap gap-2">
                          <a
                            href={redirectUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => handleDirectRedirectApply(job)}
                            className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            {isApplied
                              ? isEn
                                ? 'Re-open Offer Link'
                                : 'Rouvrir l’annonce (Postulé)'
                              : isEn
                                ? 'Apply via Offer Link'
                                : 'Postuler sur l’annonce'}
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              openEasyApplyForJob({
                                company: job.company,
                                jobTitle: job.title,
                                jobLocation: job.location,
                                jobUrl: redirectUrl,
                                jobDescription: job.description || job.summary,
                                contactEmail: job.contactEmail,
                                contactPhone: job.contactPhone,
                                contactInfo: job.contactInfo || job.contactPhone,
                                matchScore: job.matchScore,
                              })
                            }
                            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] hover:opacity-85 rounded-xl cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {isEn ? '3 PDFs Pack' : '3 PDF prêts'}
                          </button>
                          <button
                            type="button"
                            disabled={isTailoringThis}
                            onClick={() => {
                              selectJobIntoContext(job);
                              handleTailorCvToOffer(
                                job.description || job.summary,
                                job.title,
                                job.company,
                                rowId
                              );
                            }}
                            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] hover:bg-[var(--bg-elevated)] rounded-xl cursor-pointer disabled:opacity-60"
                          >
                            {isTailoringThis ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <FileEdit className="w-3.5 h-3.5" />
                            )}
                            {isEn ? 'Adapt CV' : 'Adapter CV'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              selectJobIntoContext(job);
                              setActiveTab('compare-offer');
                            }}
                            className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl cursor-pointer hover:bg-[var(--bg-elevated)]"
                          >
                            {isEn ? 'Analyze' : 'Analyser'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              selectJobIntoContext(job);
                              setActiveTab('cover-letter');
                            }}
                            className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl cursor-pointer hover:bg-[var(--bg-elevated)]"
                          >
                            <Mail className="w-3 h-3" />
                            {isEn ? 'Letter' : 'Lettre'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const offerText = selectJobIntoContext(job);
                              setActiveTab('interview');
                              void handleRunInterviewPrep(job.title, offerText);
                            }}
                            className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl cursor-pointer hover:bg-[var(--bg-elevated)]"
                          >
                            <MessageSquare className="w-3 h-3" />
                            STAR
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {feedResult.groundingLinks.length > 0 && (
                <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-2">
                    {isEn ? 'Direct Google Offer Links' : 'Liens directs vers les annonces'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {feedResult.groundingLinks
                      .filter((src) => Boolean(sanitizeHttpUrl(src.url)))
                      .slice(0, 8)
                      .map((src, i) => (
                        <a
                          key={i}
                          href={sanitizeHttpUrl(src.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-lg hover:underline"
                        >
                          {src.title}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ))}
                  </div>
                </div>
              )}
            </div>
            );
          })()}
        </div>
      )}

      {/* TAB 2: Compare & Tailor CV to Any Offer */}
      {activeTab === 'compare-offer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleRunOfferCompare}
            className="lg:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {isEn ? 'Compare & Adapt CV to an Offer' : 'Comparer & Réadapter le CV à une offre'}
            </h2>

            <div className="p-3 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl text-xs space-y-0.5">
              <p className="font-semibold text-[var(--text-primary)]">
                {resolvedStructuredCv.fullName || analysis.fileName}
                {resolvedStructuredCv.headline ? ` · ${resolvedStructuredCv.headline}` : ''}
              </p>
              <p className="text-[var(--text-secondary)]">
                {resolvedStructuredCv.experiences.length}{' '}
                {isEn ? 'experience(s)' : 'expérience(s)'} · {resolvedStructuredCv.skills.length}{' '}
                {isEn ? 'extracted skill(s)' : 'compétence(s) extraite(s)'}
              </p>
            </div>

            <div className="flex gap-2">
              <input
                type="url"
                value={externalOfferUrl}
                onChange={(e) => setExternalOfferUrl(e.target.value)}
                placeholder={
                  isEn ? 'Paste offer URL to auto-fill...' : 'Coller le lien URL de l’offre...'
                }
                className="flex-1 min-h-[40px] px-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
              />
              <button
                type="button"
                disabled={loadingUrlImport || !externalOfferUrl.trim()}
                onClick={handleImportExternalUrl}
                className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-xl cursor-pointer disabled:opacity-50"
              >
                {loadingUrlImport ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isEn ? 'Fetch' : 'Lire lien'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Company' : 'Entreprise'}
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Ex : Orange CI, MTN..."
                  className="w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Job Title' : 'Intitulé du poste'}
                </label>
                <input
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="Ex : Chargé de projet"
                  className="w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {isEn ? 'Job Description' : 'Texte de l’offre d’emploi'}
              </label>
              <textarea
                rows={8}
                value={jobOfferText}
                onChange={(e) => setJobOfferText(e.target.value)}
                placeholder={
                  isEn
                    ? 'Paste the full job requirements and responsibilities...'
                    : 'Collez ici les missions et compétences demandées dans l’offre...'
                }
                className="w-full p-3 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="submit"
                disabled={loadingMatch || !jobOfferText.trim()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
              >
                {loadingMatch ? <Loader2 className="w-4 h-4 animate-spin" /> : <Target className="w-4 h-4" />}
                {isEn ? 'Keyword Match' : 'Analyser les écarts'}
              </button>
              <button
                type="button"
                disabled={loadingTailor || !jobOfferText.trim()}
                onClick={() => handleTailorCvToOffer()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] hover:opacity-85 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
              >
                {loadingTailor ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileEdit className="w-4 h-4" />}
                {loadingTailor
                  ? isEn
                    ? 'Rewriting CV...'
                    : 'Réadaptation...'
                  : isEn
                    ? 'Rewrite CV for Offer'
                    : 'Réécrire mon CV pour l’offre'}
              </button>
            </div>
            <button
              type="button"
              disabled={!jobOfferText.trim() && !jobTitle.trim()}
              onClick={() =>
                openEasyApplyForJob({
                  company: companyName || 'Entreprise ciblée',
                  jobTitle: jobTitle || targetRole || 'Poste visé',
                  jobLocation: userLocality,
                  jobUrl: externalOfferUrl,
                  jobDescription: jobOfferText,
                  contactEmail: recipientEmail || undefined,
                  matchScore: matchResult?.matchScore,
                })
              }
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {isEn ? 'Prepare 3 PDFs & Apply on Listing' : 'Préparer mes 3 PDF & Postuler sur l’annonce'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-6">
            {!matchResult ? (
              <div className="py-16 text-center space-y-2">
                <Target className="w-8 h-8 text-[var(--accent-text)] mx-auto opacity-80" />
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {isEn
                    ? 'Paste a job description or URL to inspect keywords or rewrite your CV'
                    : 'Collez une offre ou son lien pour analyser les mots-clés et réadapter votre CV'}
                </p>
                <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                  {isEn
                    ? 'EVOLYS aligns your headline, summary, bullets, and skills strictly using your real experience.'
                    : 'EVOLYS réaligne votre titre, accroche, réalisations et compétences sur l’offre sans rien inventer.'}
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-4">
                  <div>
                    <h3 className="text-base font-bold text-[var(--text-primary)]">
                      {isEn ? 'Offer Alignment' : 'Adéquation avec l’offre'}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] mt-1">
                      {matchResult.roleFitSummary}
                    </p>
                  </div>
                  <div className="text-right shrink-0 pl-4">
                    <span className="font-mono-tabular text-3xl font-bold text-[var(--accent-text)]">
                      {matchResult.matchScore}%
                    </span>
                    <p className="text-xs text-[var(--text-secondary)]">Match ATS</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <p
                      className="text-xs font-semibold uppercase tracking-wider mb-2"
                      style={{ color: 'var(--status-ok)' }}
                    >
                      {isEn ? 'Matched Keywords' : 'Mots-clés présents'} (
                      {matchResult.matchedKeywords.length})
                    </p>
                    <ul className="space-y-1.5 text-xs text-[var(--text-primary)]">
                      {matchResult.matchedKeywords.map((kw, i) => (
                        <li key={i} className="flex items-center gap-2">
                          <CheckCircle2
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: 'var(--status-ok)' }}
                          />
                          <span>{kw}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p
                      className="text-xs font-semibold uppercase tracking-wider mb-2"
                      style={{ color: 'var(--status-err)' }}
                    >
                      {isEn ? 'Missing Keywords' : 'Mots-clés manquants'} (
                      {matchResult.missingKeywords.length})
                    </p>
                    <ul className="space-y-1.5 text-xs text-[var(--text-primary)]">
                      {matchResult.missingKeywords.map((kw, i) => (
                        <li key={i} className="flex items-center gap-2">
                          <XCircle
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: 'var(--status-err)' }}
                          />
                          <span>{kw}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider mb-2.5">
                    {isEn ? 'Recommended Adjustments' : 'Ce qu’il faut ajouter et où'}
                  </p>
                  <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-2xl">
                    {matchResult.exactAdditions.map((add, i) => (
                      <div key={i} className="p-4 text-xs">
                        <p className="font-semibold text-[var(--accent-text)]">
                          {add.targetSection}
                        </p>
                        <p className="text-[var(--text-primary)] font-medium mt-1">
                          {add.suggestion}
                        </p>
                        <p className="text-[var(--text-secondary)] mt-1">{add.reason}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: 5 Giants */}
      {activeTab === 'companies' && (
        <div className="space-y-6">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                {isEn
                  ? '5 Major Employers to Benchmark Against (comma separated)'
                  : '5 grands employeurs de référence (modifiables, séparés par virgule)'}
              </label>
              <input
                type="text"
                value={customCompanies}
                onChange={(e) => setCustomCompanies(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
              />
            </div>
            <button
              type="button"
              disabled={loadingCompanies}
              onClick={handleRunCompanies}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loadingCompanies ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Building2 className="w-4 h-4" />
              )}
              {loadingCompanies
                ? isEn
                  ? 'Benchmarking...'
                  : 'Évaluation...'
                : isEn
                  ? 'Evaluate 5 Giants Match'
                  : 'Évaluer · 5 géants'}
            </button>
          </div>

          {companyResult && (
            <div className="space-y-4">
              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {companyResult.overallReadiness}
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {companyResult.companies.map((comp) => (
                  <div
                    key={comp.company}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-[var(--text-primary)]">
                          {comp.company}
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {comp.sector} · {comp.verdict}
                        </p>
                      </div>
                      <span className="font-mono-tabular text-xl font-bold text-[var(--accent-text)]">
                        {comp.compatibilityScore}%
                      </span>
                    </div>

                    <div className="space-y-3 text-xs">
                      <div>
                        <p
                          className="font-semibold uppercase tracking-wider"
                          style={{ color: 'var(--status-ok)' }}
                        >
                          {isEn ? 'Strengths' : 'Atouts détectés'}
                        </p>
                        <ul className="mt-1 space-y-1 text-[var(--text-primary)]">
                          {comp.keyStrengths.map((s, i) => (
                            <li key={i}>• {s}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <p
                          className="font-semibold uppercase tracking-wider"
                          style={{ color: 'var(--status-warn)' }}
                        >
                          {isEn ? 'Priority Gaps' : 'Écarts à combler'}
                        </p>
                        <ul className="mt-1 space-y-1 text-[var(--text-secondary)]">
                          {comp.priorityGaps.map((g, i) => (
                            <li key={i}>• {g}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Tailored Cover Letter & Direct Gmail Application Send */}
      {activeTab === 'cover-letter' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-6 space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {isEn ? 'Tailored Cover Letter' : 'Lettre de motivation sur mesure'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn
                ? 'Generated strictly from verified facts in your CV, then ready to send via Gmail.'
                : 'Rédigée uniquement à partir de votre CV réel, puis prête à être envoyée par Gmail.'}
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Company Name' : 'Nom de l’entreprise'}
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Ex : EVOLYS, Orange Côte d'Ivoire..."
                  className="w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Target Position' : 'Poste visé'}
                </label>
                <input
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="Ex : Chef de projet numérique"
                  className="w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Tone' : 'Ton de rédaction'}
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-full">
                  {(['professionnel', 'dynamique', 'sobre'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setLetterTone(t)}
                      className={`min-h-[36px] py-1.5 text-xs font-semibold rounded-full capitalize transition-colors cursor-pointer ${
                        letterTone === t
                          ? 'bg-[var(--accent)] text-white shadow-xs'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Job Offer Details (optional)' : 'Détails de l’offre (optionnel)'}
                </label>
                <textarea
                  rows={5}
                  value={jobOfferText}
                  onChange={(e) => setJobOfferText(e.target.value)}
                  placeholder={
                    isEn ? 'Paste offer details if available...' : 'Collez l’offre si disponible...'
                  }
                  className="w-full p-3 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                />
              </div>
            </div>
            <button
              type="button"
              disabled={loadingLetter}
              onClick={handleGenerateLetter}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
            >
              {loadingLetter ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <PenLine className="w-4 h-4" />
              )}
              {loadingLetter
                ? isEn
                  ? 'Drafting letter...'
                  : 'Rédaction en cours...'
                : isEn
                  ? 'Generate Cover Letter'
                  : 'Générer la lettre sur mesure'}
            </button>
          </div>

          <div className="lg:col-span-7 space-y-5">
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-6 space-y-4">
              {!coverLetter && !editedLetterText ? (
                <div className="py-12 text-center space-y-2">
                  <Briefcase className="w-8 h-8 text-[var(--accent-text)] mx-auto opacity-80" />
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {isEn
                      ? 'Your tailored cover letter will appear here'
                      : 'Votre lettre de motivation personnalisée apparaîtra ici'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
                    <p className="text-xs font-semibold text-[var(--accent-text)] truncate">
                      {emailSubject || coverLetter?.subject}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyLetter}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-xl cursor-pointer"
                      >
                        {copiedLetter ? (
                          <Check className="w-3.5 h-3.5" style={{ color: 'var(--status-ok)' }} />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedLetter ? (isEn ? 'Copied' : 'Copié') : isEn ? 'Copy' : 'Copier'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            exportCoverLetterToPdf(
                              editedLetterText,
                              resolvedStructuredCv.fullName,
                              companyName
                            );
                          } catch {
                            setError(
                              isEn
                                ? 'Unable to generate PDF.'
                                : 'Impossible de générer le PDF de la lettre.'
                            );
                          }
                        }}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveLetterApplication}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded-xl cursor-pointer"
                      >
                        {savedToTracker ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                        {savedToTracker
                          ? isEn
                            ? 'Saved'
                            : 'Ajouté au suivi'
                          : isEn
                            ? 'Track'
                            : 'Suivre'}
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={12}
                    value={editedLetterText}
                    onChange={(e) => setEditedLetterText(e.target.value)}
                    className="w-full p-4 text-sm text-[var(--text-primary)] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl leading-relaxed"
                  />
                </>
              )}
            </div>

            {/* Direct Gmail Application Sender */}
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-[14px] bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center">
                    <Mail className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      {isEn ? 'Send Application via Gmail' : 'Créer et envoyer la candidature via Gmail'}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {gmailAccessToken
                        ? isEn
                          ? `Connected as ${connectedEmail || 'Google Account'}`
                          : `Connecté (${connectedEmail || 'Compte Gmail prêt'})`
                        : isEn
                          ? 'Authorize Gmail access to create drafts and send directly.'
                          : 'Connectez votre compte Gmail pour enregistrer un brouillon ou postuler directement.'}
                    </p>
                  </div>
                </div>
              </div>

              {gmailNotice && (
                <div
                  className="p-3 rounded-xl text-xs font-medium flex items-center gap-2"
                  style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{gmailNotice}</span>
                </div>
              )}

              {!gmailAccessToken ? (
                <div className="max-w-xs">
                  <GoogleSignInButton
                    onClick={onConnectGmail}
                    label={isEn ? 'Sign in with Google' : 'Connecter Gmail avec Google'}
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                        {isEn ? 'Recruiter Email *' : 'E-mail du recruteur *'}
                      </label>
                      <input
                        type="email"
                        value={recipientEmail}
                        onChange={(e) => setRecipientEmail(e.target.value)}
                        placeholder="recrutement@entreprise.ci"
                        className="w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                        {isEn ? 'Email Subject *' : 'Objet de l’e-mail *'}
                      </label>
                      <input
                        type="text"
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        placeholder={`Candidature : ${jobTitle || 'Poste'} — ${resolvedStructuredCv.fullName}`}
                        className="w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeCvSummaryInEmail}
                      onChange={(e) => setIncludeCvSummaryInEmail(e.target.checked)}
                      className="rounded accent-[var(--accent)]"
                    />
                    {isEn
                      ? 'Include structured CV summary below the cover letter'
                      : 'Joindre automatiquement la synthèse structurée de mon CV sous la lettre'}
                  </label>

                  <div className="flex flex-wrap gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={sendingGmail || !editedLetterText.trim()}
                      onClick={handleCreateGmailDraft}
                      className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-grouped)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] disabled:opacity-50 rounded-xl cursor-pointer"
                    >
                      {isEn ? 'Save Gmail Draft' : 'Enregistrer en brouillon Gmail'}
                    </button>
                    <button
                      type="button"
                      disabled={sendingGmail || !recipientEmail.trim() || !editedLetterText.trim()}
                      onClick={() => setShowGmailConfirmModal(true)}
                      className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 rounded-xl cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {isEn ? 'Send Application via Gmail' : 'Envoyer la candidature via Gmail'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Personalized Interview Prep + STAR Method Responses */}
      {activeTab === 'interview' && (
        <div className="space-y-6">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  {isEn
                    ? 'Personalized Interview Prep (STAR Method)'
                    : 'Préparation personnalisée à l’entretien (Méthode STAR)'}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  {isEn
                    ? 'Generates tailored questions & STAR responses grounded in your analyzed CV and target job description.'
                    : 'Génère des questions ciblées et des réponses STAR basées sur votre CV analysé et l’offre visée.'}
                </p>
              </div>
              <button
                type="button"
                disabled={loadingInterview}
                onClick={() => handleRunInterviewPrep()}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {loadingInterview ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <MessageSquare className="w-4 h-4" />
                )}
                {loadingInterview
                  ? isEn
                    ? 'Preparing STAR Coaching...'
                    : 'Génération des questions STAR...'
                  : isEn
                    ? 'Generate Personalized Interview Prep'
                    : 'Générer mes questions & réponses STAR'}
              </button>
            </div>

            <div className="p-3 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--text-primary)]">
                {isEn ? 'Active CV Profile:' : 'Profil CV transmis :'} {resolvedStructuredCv.fullName || analysis.fileName}
              </span>
              <span className="text-[var(--text-secondary)]">
                {resolvedStructuredCv.experiences.length}{' '}
                {isEn ? 'experience(s)' : 'expérience(s)'} · {resolvedStructuredCv.skills.length}{' '}
                {isEn ? 'skill(s)' : 'compétence(s)'}
                {resolvedStructuredCv.skills.length > 0
                  ? ` (${resolvedStructuredCv.skills.slice(0, 4).join(', ')})`
                  : ''}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-[var(--border-hairline)]">
              <div className="md:col-span-4">
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Target Role' : 'Poste visé'}
                </label>
                <input
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="Ex : Responsable Commercial, Développeur..."
                  className="w-full min-h-[40px] px-3 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                />
              </div>
              <div className="md:col-span-8">
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Target Job Description (enhances STAR specificity)' : 'Description de l’offre ciblée (affine les questions)'}
                </label>
                <textarea
                  rows={2}
                  value={jobOfferText}
                  onChange={(e) => setJobOfferText(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Paste the target job description or select a job from the Job Feed...'
                      : 'Collez l’offre ciblée (ou sélectionnez-en une dans l’onglet Offres d’emploi)...'
                  }
                  className="w-full p-2.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                />
              </div>
            </div>
          </div>

          {interviewPrep && (
            <div className="space-y-4">
              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5">
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  {interviewPrep.focusSummary}
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {interviewPrep.questions.map((q, index) => {
                  const isOpen = revealedStarIds.includes(q.id);
                  return (
                    <div
                      key={q.id}
                      className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[var(--accent-text)] uppercase tracking-wider">
                          {String(index + 1).padStart(2, '0')}. {q.category}
                        </p>
                        <button
                          type="button"
                          onClick={() => toggleStarReveal(q.id)}
                          className="text-[11px] font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                        >
                          {isOpen
                            ? isEn
                              ? 'Hide STAR guide'
                              : 'Masquer STAR'
                            : isEn
                              ? 'Show STAR guide'
                              : 'Voir réponse STAR'}
                        </button>
                      </div>

                      <h3 className="text-sm font-bold text-[var(--text-primary)] leading-snug">
                        {q.question}
                      </h3>

                      <div className="text-xs space-y-3 pt-1">
                        <div>
                          <p className="font-semibold text-[var(--text-secondary)]">
                            {isEn ? 'What the recruiter checks:' : 'Ce que le recruteur vérifie :'}
                          </p>
                          <p className="text-[var(--text-primary)] mt-0.5">{q.whyRecruiterAsks}</p>
                        </div>

                        {isOpen && (
                          <div className="space-y-2.5">
                            {q.starBreakdown && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {[
                                  { k: 'S · Situation', v: q.starBreakdown.situation },
                                  { k: 'T · Tâche', v: q.starBreakdown.task },
                                  { k: 'A · Action', v: q.starBreakdown.action },
                                  { k: 'R · Résultat', v: q.starBreakdown.result },
                                ].map((part) => (
                                  <div
                                    key={part.k}
                                    className="p-2.5 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                                  >
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                                      {part.k}
                                    </p>
                                    <p className="text-xs text-[var(--text-primary)] mt-0.5 leading-relaxed">
                                      {part.v}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="p-3.5 bg-[var(--accent-soft)]/50 border border-[var(--border-hairline)] rounded-xl">
                              <p className="font-semibold text-[var(--accent-text)]">
                                {isEn ? 'Complete STAR Oral Answer:' : 'Réponse orale fluide (STAR) :'}
                              </p>
                              <p className="text-[var(--text-primary)] mt-0.5 leading-relaxed">
                                {q.starAnswerGuide}
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mandatory Explicit Gmail Send Confirmation Modal */}
      {showGmailConfirmModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-w-md w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[22px] p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              {isEn ? 'Confirm Sending via Gmail' : 'Confirmer l’envoi via Gmail'}
            </h3>
            <div className="p-4 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-2xl text-xs space-y-1.5">
              <p>
                <span className="text-[var(--text-secondary)]">
                  {isEn ? 'To: ' : 'Destinataire : '}
                </span>
                <span className="font-semibold text-[var(--text-primary)]">{recipientEmail}</span>
              </p>
              <p>
                <span className="text-[var(--text-secondary)]">
                  {isEn ? 'Subject: ' : 'Objet : '}
                </span>
                <span className="font-semibold text-[var(--text-primary)]">{emailSubject}</span>
              </p>
              <p>
                <span className="text-[var(--text-secondary)]">
                  {isEn ? 'Company: ' : 'Entreprise : '}
                </span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {companyName || 'Entreprise ciblée'}
                </span>
              </p>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn
                ? 'This email will be sent immediately from your connected Gmail account and logged in your Applications Tracker.'
                : 'Cet e-mail sera envoyé immédiatement depuis votre compte Gmail connecté et enregistré dans votre suivi des candidatures.'}
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={sendingGmail}
                onClick={() => setShowGmailConfirmModal(false)}
                className="min-h-[40px] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Annuler'}
              </button>
              <button
                type="button"
                disabled={sendingGmail}
                onClick={handleSendViaGmailConfirmed}
                className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer disabled:opacity-60"
              >
                {sendingGmail ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                {isEn ? 'Confirm & Send Email' : 'Confirmer et envoyer'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Direct Listing Apply Modal: Prepare 3 Clean PDFs + Redirect to Job Posting */}
      {easyApplyJob && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-w-xl w-full max-h-[92vh] overflow-y-auto bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[22px] p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--accent-text)]">
                  <FileText className="w-3.5 h-3.5" />
                  {isEn ? 'Your 3 Application PDFs Ready' : 'Vos 3 fichiers prêts pour postuler'}
                </div>
                <h3 className="text-base font-bold text-[var(--text-primary)] mt-0.5 truncate">
                  {easyApplyJob.jobTitle} · {easyApplyJob.company}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {easyApplyJob.jobLocation}
                  {preparingThreePdfs
                    ? isEn
                      ? ' · Tailoring your CV & cover letter...'
                      : ' · Adaptation IA du CV et de la lettre en cours...'
                    : isEn
                      ? ' · Ready to attach directly on the job posting'
                      : ' · Prêts à joindre directement sur l’annonce'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEasyApplyJob(null)}
                className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Full Name on PDFs' : 'Nom complet sur vos PDF'}
                </label>
                <input
                  type="text"
                  value={easyApplyCandidateName}
                  onChange={(e) => setEasyApplyCandidateName(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                  {isEn ? 'Availability' : 'Disponibilité'}
                </label>
                <select
                  value={easyApplyAvailability}
                  onChange={(e) => setEasyApplyAvailability(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl"
                >
                  <option value={isEn ? 'Immediate' : 'Immédiate'}>
                    {isEn ? 'Immediate' : 'Immédiate'}
                  </option>
                  <option value={isEn ? '1-month notice' : 'Préavis 1 mois'}>
                    {isEn ? '1-month notice' : 'Préavis 1 mois'}
                  </option>
                  <option value={isEn ? 'To be discussed' : 'À convenir en entretien'}>
                    {isEn ? 'To be discussed' : 'À convenir en entretien'}
                  </option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={easyApplyAutoTailor}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setEasyApplyAutoTailor(checked);
                    if (checked && easyApplyJob) {
                      void prepareThreeFilesForJob(easyApplyJob, easyApplyCandidateName, true);
                    }
                  }}
                  className="rounded accent-[var(--accent)]"
                />
                {isEn ? 'Auto-adapt CV to this offer' : 'Adapter mon CV à cette offre'}
              </label>
              {preparingThreePdfs && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent-text)]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {isEn ? 'Preparing...' : 'Préparation IA...'}
                </span>
              )}
            </div>

            {/* Clean 3 PDF Files Package */}
            <div className="p-4 rounded-2xl bg-[var(--bg-grouped)] border border-[var(--border-hairline)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  {isEn ? 'Step 1 — Download your 3 clean PDF files' : 'Étape 1 — Téléchargez vos 3 fichiers PDF propres'}
                </p>
                <button
                  type="button"
                  disabled={downloadingAllPdfs}
                  onClick={() => void handleDownloadAllThreePdfs()}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {downloadingAllPdfs ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{isEn ? 'Download All (3 PDF)' : 'Tout télécharger (3 PDF)'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportCvToPdf(getActiveDossierCv(), 'evolys-modern', language)
                  }
                  className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-left space-y-1 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[var(--accent-text)]">
                    <span>1. CV ATS (PDF)</span>
                    <Download className="w-3.5 h-3.5 shrink-0" />
                  </div>
                  <p className="text-[10px] text-[var(--text-secondary)] truncate">
                    {easyApplyAutoTailor
                      ? isEn
                        ? 'Tailored to offer'
                        : 'Adapté au poste'
                      : isEn
                        ? 'Current CV'
                        : 'CV actuel'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    exportCoverLetterToPdf(
                      easyApplyLetterText,
                      easyApplyCandidateName.trim() || resolvedStructuredCv.fullName || 'Candidat',
                      easyApplyJob.company
                    )
                  }
                  className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-left space-y-1 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[var(--accent-text)]">
                    <span>2. {isEn ? 'Cover Letter' : 'Lettre'} (PDF)</span>
                    <Download className="w-3.5 h-3.5 shrink-0" />
                  </div>
                  <p className="text-[10px] text-[var(--text-secondary)] truncate">
                    {easyApplyJob.company}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    exportCandidateMatchSheetToPdf({
                      cvData: getActiveDossierCv(),
                      jobTitle: easyApplyJob.jobTitle,
                      company: easyApplyJob.company,
                      jobLocation: easyApplyJob.jobLocation,
                      jobUrl: easyApplyJob.jobUrl,
                      atsScore: analysis.formatScore,
                      matchScore: easyApplyJob.matchScore || matchResult?.matchScore,
                      availability: easyApplyAvailability,
                      matchedKeywords: matchResult?.matchedKeywords,
                      language,
                    })
                  }
                  className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-left space-y-1 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[var(--accent-text)]">
                    <span>3. {isEn ? 'Profile Sheet' : 'Fiche Profil'} (PDF)</span>
                    <Download className="w-3.5 h-3.5 shrink-0" />
                  </div>
                  <p className="text-[10px] text-[var(--text-secondary)] truncate">
                    {isEn ? 'Fit summary & skills' : 'Synthèse & compétences'}
                  </p>
                </button>
              </div>
            </div>

            {/* Quick editable cover letter preview + copy */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-[var(--text-secondary)]">
                  {isEn ? 'Cover Letter / Message (editable before download or paste)' : 'Lettre / Message (modifiable avant téléchargement ou collage)'}
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(easyApplyLetterText);
                      setCopiedContactBadge('letter');
                      setTimeout(() => setCopiedContactBadge(null), 1800);
                    } catch {
                      // Ignore clipboard restrictions
                    }
                  }}
                  className="text-[11px] font-semibold text-[var(--accent-text)] inline-flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>
                    {copiedContactBadge === 'letter'
                      ? isEn
                        ? 'Copied!'
                        : 'Copiée !'
                      : isEn
                        ? 'Copy text'
                        : 'Copier le texte'}
                  </span>
                </button>
              </div>
              <textarea
                rows={4}
                value={easyApplyLetterText}
                onChange={(e) => setEasyApplyLetterText(e.target.value)}
                className="w-full p-2.5 text-xs bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-xl leading-relaxed"
              />
            </div>

            {/* Direct Recruiter Email / Phone helper if available on the listing */}
            {(easyApplyJob.contactEmail || easyApplyJob.contactPhone) && (
              <div className="p-3 rounded-xl bg-[var(--accent-soft)]/60 border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-bold text-[var(--text-primary)]">
                    {isEn ? 'Recruiter Contact on Listing:' : 'Contact repéré sur l’annonce :'}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)] truncate">
                    {[easyApplyJob.contactEmail, easyApplyJob.contactPhone].filter(Boolean).join(' · ')}
                  </p>
                </div>
                {easyApplyJob.contactEmail && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(easyApplyJob.contactEmail || '');
                        setCopiedContactBadge('email');
                        setTimeout(() => setCopiedContactBadge(null), 1800);
                      } catch {
                        // Ignore
                      }
                    }}
                    className="min-h-[30px] px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11px] font-semibold text-[var(--accent-text)] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>
                      {copiedContactBadge === 'email'
                        ? isEn
                          ? 'Email copied'
                          : 'E-mail copié'
                        : isEn
                          ? 'Copy HR email'
                          : 'Copier l’e-mail'}
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Step 2: Open Listing & Record Application */}
            <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const targetUrl = getDirectListingUrl();
                  if (targetUrl) {
                    void openExternalUrl(targetUrl);
                  }
                }}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
                <span>
                  {isEn ? 'Step 2 — Go Apply on Listing' : 'Étape 2 — Aller postuler sur l’annonce'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleMarkAppliedOnListing}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] hover:opacity-85 border border-[var(--accent)]/35 rounded-xl cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {isEn ? 'I Applied → Save as Sent' : 'J’ai postulé → Enregistrer'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
