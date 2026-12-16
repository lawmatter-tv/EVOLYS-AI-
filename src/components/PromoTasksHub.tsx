import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Film,
  Gift,
  Image as ImageIcon,
  Link2,
  Loader2,
  Send,
  Share2,
  Upload,
  XCircle,
} from 'lucide-react';
import { EvolysSquircleIcon } from './EvolysSquircleIcon';
import {
  AppLanguage,
  PromoTaskSubmission,
  PromoTaskType,
  UserAccountProfile,
} from '../types';
import {
  fetchMyPromoTasksRequest,
  sanitizeHttpUrl,
  submitPromoTaskRequest,
} from '../utils/api';
import { CollapsibleSection } from './CollapsibleSection';

interface PromoTasksHubProps {
  language: AppLanguage;
  bearerToken: string | null;
  currentUser: UserAccountProfile;
  onAccountExtended?: () => void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire ce fichier média.'));
    reader.readAsDataURL(file);
  });
}

export const PromoTasksHub: React.FC<PromoTasksHubProps> = ({
  language,
  bearerToken,
  currentUser,
  onAccountExtended,
}) => {
  const isEn = language === 'en';
  const [submissions, setSubmissions] = useState<PromoTaskSubmission[]>([]);
  const [approvedMonthsCount, setApprovedMonthsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [taskType, setTaskType] = useState<PromoTaskType>('promo_video');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [socialHandle, setSocialHandle] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [mediaFileName, setMediaFileName] = useState('');
  const [mediaMimeType, setMediaMimeType] = useState('');
  const [mediaDataUrl, setMediaDataUrl] = useState('');

  const loadTasks = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchMyPromoTasksRequest(bearerToken);
      setSubmissions(res.submissions);
      setApprovedMonthsCount(res.approvedMonthsCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement des missions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTasks();
  }, [bearerToken]);

  const handleMediaChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setError(
        isEn
          ? 'Media file must be under 15 MB. For larger videos, upload to TikTok/YouTube/Drive and paste the link below.'
          : 'Le fichier média doit faire moins de 15 Mo. Pour une vidéo plus longue, publiez-la et collez le lien ci-dessous.'
      );
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setMediaFileName(file.name);
      setMediaMimeType(file.type);
      setMediaDataUrl(dataUrl);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lecture du fichier impossible.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError(isEn ? 'Please enter a title.' : 'Veuillez donner un titre à votre création.');
      return;
    }
    if (!mediaDataUrl && !externalUrl.trim()) {
      setError(
        isEn
          ? 'Upload a video/poster or paste the link to your post.'
          : 'Importez une vidéo/affiche ou collez le lien de votre publication EVOLYS.'
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await submitPromoTaskRequest(bearerToken, {
        taskType,
        title: title.trim(),
        description: description.trim(),
        socialHandle: socialHandle.trim() || undefined,
        externalUrl: externalUrl.trim() || undefined,
        mediaBase64: mediaDataUrl || undefined,
        mediaMimeType: mediaMimeType || undefined,
      });
      setSubmissions((prev) => [res.submission, ...prev]);
      setTitle('');
      setDescription('');
      setSocialHandle('');
      setExternalUrl('');
      setMediaFileName('');
      setMediaMimeType('');
      setMediaDataUrl('');
      setNotice(
        isEn
          ? 'Submission sent! Once validated by the EVOLYS team, +1 free month is added to your account.'
          : 'Création transmise à l’équipe EVOLYS ! Dès validation par l’administrateur, +1 mois gratuit sera crédité sur votre compte.'
      );
      onAccountExtended?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de l’envoi de votre mission.');
    } finally {
      setSubmitting(false);
    }
  };

  const missionOptions = [
    {
      id: 'promo_video' as const,
      title: isEn ? 'EVOLYS Promo Video' : 'Vidéo publicitaire EVOLYS',
      reward: isEn ? '+1 Free Month' : '+1 mois gratuit',
      desc: isEn
        ? 'Film a 15–60s TikTok, Reels, or Short showing how you optimize your CV and apply in one tap on EVOLYS.'
        : 'Réalisez une courte vidéo (15–60 s) présentant comment EVOLYS analyse un CV et postule automatiquement aux offres locales.',
      icon: Film,
    },
    {
      id: 'promo_poster' as const,
      title: isEn ? 'Poster or Visual Ad' : 'Affiche ou Visuel publicitaire',
      reward: isEn ? '+1 Free Month' : '+1 mois gratuit',
      desc: isEn
        ? 'Design a clean poster or carousel showcasing EVOLYS benefits that our team can share on official channels.'
        : 'Créez une affiche ou un visuel professionnel prêt à être republié sur nos réseaux officiels EVOLYS.',
      icon: ImageIcon,
    },
    {
      id: 'social_share' as const,
      title: isEn ? 'LinkedIn / Community Post' : 'Témoignage & Partage Réseaux',
      reward: isEn ? '+1 Free Month' : '+1 mois gratuit',
      desc: isEn
        ? 'Publish an honest feedback post on LinkedIn, WhatsApp Status, or Facebook mentioning EVOLYS.'
        : 'Publiez votre retour d’expérience authentique sur LinkedIn, Facebook ou statut et joignez la capture ou le lien.',
      icon: Share2,
    },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6">
      {/* Header Banner */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--shadow-soft)] rounded-[22px] p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-2.5 text-xs font-semibold text-[var(--accent-text)]">
            <EvolysSquircleIcon variant="gift" tone="pink" size="sm" />
            <span>{isEn ? 'Community Creator Rewards · EVOLYS' : 'Missions & Contenus EVOLYS · Programme Créateur'}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            {isEn
              ? 'Create for EVOLYS & Unlock +1 Free Month per Validated Mission'
              : 'Créez une vidéo ou affiche EVOLYS et gagnez 1 mois gratuit'}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            {isEn
              ? 'Your free trial lasts 3 days. Keep using EVOLYS for free by creating short promo videos or visuals that our team can download and share on social networks.'
              : 'Au-delà de votre essai de 3 jours, prolongez gratuitement votre accès : soumettez une vidéo publicitaire ou affiche EVOLYS. Chaque création validée ajoute 30 jours offerts à votre compte.'}
          </p>
        </div>

        <div className="flex items-center gap-3.5 p-4 rounded-[18px] bg-[var(--bg-grouped)] border border-[var(--border-hairline)] shrink-0">
          <EvolysSquircleIcon variant="gift" tone="amber" size="lg" />
          <div>
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn ? 'Free months earned' : 'Mois gratuits gagnés'}
            </p>
            <p className="text-xl font-bold text-[var(--text-primary)] font-mono-tabular">
              +{approvedMonthsCount} {isEn ? 'month(s)' : 'mois'}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {isEn ? 'Valid until' : 'Actif jusqu’au'} {new Date(currentUser.trialEndsAt).toLocaleDateString()}
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-[16px] border text-xs sm:text-sm font-medium flex items-center gap-2"
          style={{
            backgroundColor: 'var(--status-err-bg)',
            color: 'var(--status-err)',
            borderColor: 'var(--status-err)',
          }}
        >
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          className="p-4 rounded-[16px] border text-xs sm:text-sm font-medium flex items-center gap-2"
          style={{
            backgroundColor: 'var(--status-ok-bg)',
            color: 'var(--status-ok)',
            borderColor: 'var(--status-ok)',
          }}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Mission Selector Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {missionOptions.map((m) => {
          const Icon = m.icon;
          const active = taskType === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setTaskType(m.id)}
              className={`text-left p-5 rounded-[20px] border transition-all cursor-pointer active:scale-[0.99] space-y-2.5 ${
                active
                  ? 'bg-[var(--accent-soft)]/50 border-[var(--accent)] ring-1 ring-[var(--accent)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] shadow-[var(--shadow-soft)] hover:border-[var(--accent)]/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="w-9 h-9 rounded-[12px] bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                </span>
                <span className="text-xs font-semibold text-[var(--accent-text)]">{m.reward}</span>
              </div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">{m.title}</h3>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{m.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Submission Form */}
      <CollapsibleSection
        title={isEn ? 'Submit Your Promo Creation' : 'Soumettre votre création publicitaire'}
        subtitle={
          isEn
            ? 'Upload MP4/WEBM/PNG/JPG (up to 15 MB) or attach a social post URL'
            : 'Importez votre vidéo (MP4/WEBM) ou affiche (PNG/JPG) — max 15 Mo — ou collez un lien'
        }
        icon={<Upload className="w-4 h-4" />}
        defaultOpen
      >
        <form onSubmit={handleSubmit} className="space-y-4 pt-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                {isEn ? 'Creation Title *' : 'Titre de votre création *'}
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  taskType === 'promo_video'
                    ? 'Ex : Présentation EVOLYS sur TikTok en 45s'
                    : 'Ex : Affiche EVOLYS Candidature Locale'
                }
                className="w-full min-h-[42px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                {isEn ? 'Your Social Handle / Name (optional)' : 'Votre compte TikTok / Instagram / LinkedIn (optionnel)'}
              </label>
              <input
                type="text"
                value={socialHandle}
                onChange={(e) => setSocialHandle(e.target.value)}
                placeholder="@votre_compte"
                className="w-full min-h-[42px] px-3.5 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              {isEn ? 'Concept & Message (optional)' : 'Courte description ou légende pour les réseaux EVOLYS'}
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                isEn
                  ? 'Describe how your video/poster highlights EVOLYS...'
                  : 'Décrivez votre vidéo ou l’accroche souhaitée si EVOLYS la publie sur ses réseaux...'
              }
              className="w-full p-3 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                {isEn ? 'Upload Video or Poster File (max 15 MB)' : 'Importer le fichier (Vidéo MP4/WEBM ou Image PNG/JPG)'}
              </label>
              <label className="min-h-[44px] px-4 py-2.5 flex items-center justify-center gap-2 bg-[var(--bg-grouped)] border border-dashed border-[var(--border-strong)] hover:border-[var(--accent)] rounded-[12px] text-xs font-semibold text-[var(--text-primary)] cursor-pointer transition-colors">
                <Upload className="w-4 h-4 text-[var(--accent-text)]" />
                <span className="truncate">
                  {mediaFileName || (isEn ? 'Choose video or image file' : 'Choisir une vidéo ou une affiche')}
                </span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,image/png,image/jpeg,image/webp"
                  onChange={handleMediaChange}
                  className="sr-only"
                />
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                {isEn ? 'Or External Link (TikTok, Drive, LinkedIn...)' : 'Ou lien de publication / Google Drive (optionnel)'}
              </label>
              <div className="relative">
                <Link2 className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="url"
                  value={externalUrl}
                  onChange={(e) => setExternalUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-xs bg-[var(--bg-grouped)] border border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-[12px]"
                />
              </div>
            </div>
          </div>

          {mediaDataUrl && (
            <div className="p-3 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-[18px]">
              {mediaMimeType.startsWith('video/') ? (
                <video src={mediaDataUrl} controls className="max-h-56 w-full rounded-[12px] bg-black" />
              ) : (
                <img
                  src={mediaDataUrl}
                  alt={title || 'Aperçu création'}
                  className="max-h-56 mx-auto rounded-[12px] object-contain"
                />
              )}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.985] disabled:opacity-60 rounded-full transition-all cursor-pointer"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {isEn ? 'Submit for Admin Validation' : 'Envoyer ma création à l’équipe EVOLYS'}
            </button>
          </div>
        </form>
      </CollapsibleSection>

      {/* Submission History */}
      <CollapsibleSection
        title={isEn ? 'My Submitted Creations' : 'Historique de mes soumissions'}
        metaText={`${submissions.length}`}
        defaultOpen={submissions.length > 0}
      >
        {loading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
            <Loader2 className="w-4 h-4 animate-spin" />
            {isEn ? 'Loading submissions...' : 'Chargement...'}
          </div>
        ) : submissions.length === 0 ? (
          <p className="py-6 text-xs text-[var(--text-secondary)] text-center">
            {isEn
              ? 'No creations submitted yet. Upload a promo video or poster above to earn your first free month!'
              : 'Aucune création envoyée pour l’instant. Soumettez votre première vidéo ou affiche ci-dessus pour débloquer +1 mois gratuit.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3">
            {submissions.map((item) => {
              const safeExt = sanitizeHttpUrl(item.externalUrl);
              return (
                <div
                  key={item.id}
                  className="p-4 bg-[var(--bg-grouped)] border border-[var(--border-hairline)] rounded-[18px] space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[var(--text-primary)] truncate">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {item.taskType === 'promo_video'
                          ? 'Vidéo promo'
                          : item.taskType === 'promo_poster'
                            ? 'Affiche / Visuel'
                            : 'Partage réseaux'}{' '}
                        · {new Date(item.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <span
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0"
                      style={
                        item.status === 'approved'
                          ? { backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }
                          : item.status === 'rejected'
                            ? { backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }
                            : { backgroundColor: 'var(--status-warn-bg)', color: 'var(--status-warn)' }
                      }
                    >
                      {item.status === 'approved' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : item.status === 'rejected' ? (
                        <XCircle className="w-3.5 h-3.5" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" />
                      )}
                      {item.status === 'approved'
                        ? '+1 mois offert'
                        : item.status === 'rejected'
                          ? 'À ajuster'
                          : 'En attente'}
                    </span>
                  </div>

                  {item.description && (
                    <p className="text-xs text-[var(--text-secondary)]">{item.description}</p>
                  )}

                  {item.mediaUrl && item.mediaMimeType?.startsWith('video/') && (
                    <video
                      src={item.mediaUrl}
                      controls
                      className="w-full max-h-44 rounded-[12px] bg-black"
                    />
                  )}
                  {item.mediaUrl && item.mediaMimeType?.startsWith('image/') && (
                    <img
                      src={item.mediaUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-44 rounded-[12px] object-cover"
                    />
                  )}

                  {safeExt && (
                    <a
                      href={safeExt}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-text)] hover:underline"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      {isEn ? 'View shared link' : 'Voir le lien publié'}
                    </a>
                  )}

                  {item.adminFeedback && (
                    <p className="text-xs p-2.5 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)]">
                      <strong>Équipe EVOLYS :</strong> {item.adminFeedback}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CollapsibleSection>
    </div>
  );
};
