import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  FileText,
  Loader2,
  Lock,
  UserCheck,
  X,
} from 'lucide-react';
import { AppLanguage, StructuredCvData, UserAccountProfile } from '../types';
import { updateProfileRequest } from '../utils/api';

interface ProfileEditorModalProps {
  isOpen: boolean;
  language: AppLanguage;
  currentUser: UserAccountProfile;
  bearerToken: string | null;
  latestCv?: StructuredCvData | null;
  onClose: () => void;
  onProfileUpdated: (user: UserAccountProfile, newToken?: string) => void;
}

async function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire l’image sélectionnée.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format image non reconnu.'));
      img.onload = () => {
        const size = 240;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas indisponible.'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const ProfileEditorModal: React.FC<ProfileEditorModalProps> = ({
  isOpen,
  language,
  currentUser,
  bearerToken,
  latestCv,
  onClose,
  onProfileUpdated,
}) => {
  const isEn = language === 'en';
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [firstName, setFirstName] = useState(currentUser.firstName);
  const [lastName, setLastName] = useState(currentUser.lastName);
  const [email, setEmail] = useState(currentUser.email);
  const [phone, setPhone] = useState(currentUser.phone);
  const [locality, setLocality] = useState(currentUser.locality);
  const [targetRole, setTargetRole] = useState(currentUser.targetRole || '');
  const [headline, setHeadline] = useState(currentUser.headline || '');
  const [photoDataUrl, setPhotoDataUrl] = useState(currentUser.photoDataUrl || '');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFirstName(currentUser.firstName);
      setLastName(currentUser.lastName);
      setEmail(currentUser.email);
      setPhone(currentUser.phone);
      setLocality(currentUser.locality);
      setTargetRole(currentUser.targetRole || '');
      setHeadline(currentUser.headline || '');
      setPhotoDataUrl(currentUser.photoDataUrl || '');
      setError(null);
      setNotice(null);
    }
  }, [isOpen, currentUser]);

  if (!isOpen) return null;

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressAvatarFile(file);
      setPhotoDataUrl(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement de la photo.');
    }
  };

  const handleFillFromLatestCv = () => {
    if (!latestCv) return;
    const parts = (latestCv.fullName || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      setFirstName(parts[0]);
      setLastName(parts.slice(1).join(' '));
    } else if (parts.length === 1) {
      setFirstName(parts[0]);
    }
    if (latestCv.email && !currentUser.isAdmin) setEmail(latestCv.email);
    if (latestCv.phone) setPhone(latestCv.phone);
    if (latestCv.location) setLocality(latestCv.location);
    if (latestCv.headline) {
      setHeadline(latestCv.headline);
      if (!targetRole) setTargetRole(latestCv.headline);
    }
    setNotice(
      isEn
        ? 'Fields pre-filled from your CV. Click Save to apply.'
        : 'Champs pré-remplis depuis votre CV. Cliquez sur Enregistrer pour valider.'
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await updateProfileRequest(bearerToken, {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        locality: locality.trim(),
        targetRole: targetRole.trim(),
        headline: headline.trim(),
        photoDataUrl,
        profileLocked: true,
      });
      onProfileUpdated(res.user, res.token);
      setNotice(isEn ? 'Profile updated!' : 'Profil mis à jour et verrouillé !');
      setTimeout(() => onClose(), 550);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour le profil.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-w-lg w-full bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] rounded-3xl p-5 sm:p-6 space-y-5 shadow-2xl my-auto">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              {isEn ? 'Edit My Profile' : 'Modifier mon profil EVOLYS'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {isEn
                ? 'Your personal profile stays protected even when you analyze other CVs.'
                : 'Votre identité reste protégée même lorsque vous analysez le CV d’une autre personne.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Avatar Upload */}
          <div className="flex items-center gap-4 p-3.5 bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] rounded-2xl">
            {photoDataUrl ? (
              <img
                src={photoDataUrl}
                alt={firstName}
                className="w-16 h-16 rounded-2xl object-cover border-2 border-[var(--border-strong)] shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                <UserCheck className="w-7 h-7" />
              </div>
            )}
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {isEn ? 'Change Photo' : 'Changer la photo'}
                </button>
                {photoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setPhotoDataUrl('')}
                    className="min-h-[36px] px-2.5 py-1 text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--status-err)] cursor-pointer"
                  >
                    {isEn ? 'Remove' : 'Retirer'}
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {isEn ? 'Square avatar · PNG or JPG' : 'Photo de profil · PNG ou JPG recadrée automatiquement'}
              </p>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={handlePhotoChange}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                {isEn ? 'First name' : 'Prénom'}
              </label>
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                {isEn ? 'Last name' : 'Nom'}
              </label>
              <input
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                E-mail
              </label>
              <input
                type="email"
                value={email}
                disabled={Boolean(currentUser.isAdmin)}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl disabled:opacity-65"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                {isEn ? 'Phone' : 'Téléphone'}
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+223... / +225..."
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                {isEn ? 'Country / City' : 'Pays / Ville'}
              </label>
              <input
                type="text"
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                placeholder="Mali, Côte d'Ivoire, Sénégal..."
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                {isEn ? 'Target Role' : 'Poste visé'}
              </label>
              <input
                type="text"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="Ex : Développeur Web, Comptable..."
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
              {isEn ? 'Professional Headline' : 'Titre professionnel'}
            </label>
            <input
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="Ex : Développeur Full-Stack React / Node.js"
              className="w-full min-h-[42px] px-3 py-2 text-sm bg-[var(--bg-grouped)] border-2 border-[var(--border-strong)] focus:border-[var(--accent)] outline-none rounded-xl"
            />
          </div>

          {latestCv && (
            <button
              type="button"
              onClick={handleFillFromLatestCv}
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[var(--accent-text)] bg-[var(--accent-soft)] border-2 border-b-4 border-[var(--accent)]/40 hover:border-[var(--accent)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              {isEn
                ? `Import details from analyzed CV (${latestCv.fullName || 'CV'})`
                : `Importer les infos depuis mon CV analysé (${latestCv.fullName || 'CV'})`}
            </button>
          )}

          <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            <Lock className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
            <span>
              {isEn
                ? 'Analyzing another person’s CV will never overwrite your locked account profile.'
                : 'Analyser le CV d’un tiers ne modifiera jamais vos informations personnelles verrouillées.'}
            </span>
          </div>

          {error && (
            <p className="text-xs font-medium p-3 rounded-xl" style={{ backgroundColor: 'var(--status-err-bg)', color: 'var(--status-err)' }}>
              {error}
            </p>
          )}
          {notice && (
            <p className="text-xs font-medium p-3 rounded-xl" style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok)' }}>
              {notice}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-surface)] border-2 border-b-4 border-[var(--border-strong)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer"
            >
              {isEn ? 'Cancel' : 'Annuler'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-2 border-[var(--accent)] border-b-4 border-b-[var(--accent-depth)] active:border-b-2 active:translate-y-[1px] rounded-xl transition-all cursor-pointer disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              {isEn ? 'Save Profile' : 'Enregistrer le profil'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
