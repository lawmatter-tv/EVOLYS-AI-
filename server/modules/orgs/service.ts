import crypto from 'node:crypto';
import type {
  OrgMemberRecord,
  OrgMemberRole,
  OrganizationRecord,
  OrgVerificationStatus,
} from '../../../src/types.js';

export function slugifyOrgName(raw: string): string {
  const base = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base.length >= 3 ? base : `entreprise-${crypto.randomBytes(3).toString('hex')}`;
}

export function generateInviteToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function hashInviteToken(rawToken: string): string {
  return crypto.createHash('sha256').update(`evolys-org-invite:${String(rawToken || '').trim()}`).digest('hex');
}

export function isValidBusinessEmail(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const clean = raw.trim();
  if (!clean || clean.length > 200 || /[\r\n\0]/.test(clean)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

export function sanitizeOptionalHttpUrl(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const val = String(raw).trim();
  if (!val) return undefined;
  if (val.length > 300) throw new Error('URL trop longue (max 300 caractères).');
  const candidate = /^https?:\/\//i.test(val) ? val : `https://${val}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Adresse du site web invalide.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Seuls les liens http:// ou https:// sont acceptés.');
  }
  return parsed.toString();
}

export function sanitizeOptionalLogoUrl(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const val = String(raw).trim();
  if (!val) return undefined;
  if (val.startsWith('data:image/')) {
    if (
      !/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(val) ||
      val.length > 350000
    ) {
      throw new Error('Logo invalide (formats PNG, JPEG ou WebP uniquement, max 250 Ko).');
    }
    return val;
  }
  return sanitizeOptionalHttpUrl(val);
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\0\r]/g, '').trim().slice(0, maxLen);
}

export interface ValidatedOrgFields {
  legalName: string;
  tradeName?: string;
  sector: string;
  description?: string;
  address?: string;
  country: string;
  website?: string;
  businessEmail: string;
  businessPhone?: string;
  logoUrl?: string;
  representativeName: string;
  representativeTitle?: string;
}

export function validateCreateOrgInput(raw: unknown): ValidatedOrgFields {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const legalName = cleanText(body.legalName, 140);
  const sector = cleanText(body.sector, 100);
  const country = cleanText(body.country, 80);
  const businessEmail = cleanText(body.businessEmail, 200).toLowerCase();
  const representativeName = cleanText(body.representativeName, 120);

  if (legalName.length < 2) {
    throw new Error('Le nom de l’entreprise est requis (minimum 2 caractères).');
  }
  if (sector.length < 2) {
    throw new Error('Le secteur d’activité est requis.');
  }
  if (country.length < 2) {
    throw new Error('Le pays est requis.');
  }
  if (!isValidBusinessEmail(businessEmail)) {
    throw new Error('Une adresse e-mail professionnelle valide est requise.');
  }
  if (representativeName.length < 2) {
    throw new Error('Le nom du représentant est requis.');
  }

  const tradeName = cleanText(body.tradeName, 140) || undefined;
  const description = cleanText(body.description, 1500) || undefined;
  const address = cleanText(body.address, 260) || undefined;
  const businessPhone = cleanText(body.businessPhone, 40) || undefined;
  const representativeTitle = cleanText(body.representativeTitle, 100) || undefined;

  return {
    legalName,
    tradeName,
    sector,
    description,
    address,
    country,
    website: sanitizeOptionalHttpUrl(body.website),
    businessEmail,
    businessPhone,
    logoUrl: sanitizeOptionalLogoUrl(body.logoUrl),
    representativeName,
    representativeTitle,
  };
}

export function validateUpdateOrgInput(raw: unknown): Partial<ValidatedOrgFields> {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const patch: Partial<ValidatedOrgFields> = {};

  if ('legalName' in body) {
    const v = cleanText(body.legalName, 140);
    if (v.length < 2) throw new Error('Le nom de l’entreprise doit contenir au moins 2 caractères.');
    patch.legalName = v;
  }
  if ('tradeName' in body) patch.tradeName = cleanText(body.tradeName, 140) || undefined;
  if ('sector' in body) {
    const v = cleanText(body.sector, 100);
    if (v.length < 2) throw new Error('Le secteur d’activité est requis.');
    patch.sector = v;
  }
  if ('description' in body) patch.description = cleanText(body.description, 1500) || undefined;
  if ('address' in body) patch.address = cleanText(body.address, 260) || undefined;
  if ('country' in body) {
    const v = cleanText(body.country, 80);
    if (v.length < 2) throw new Error('Le pays est requis.');
    patch.country = v;
  }
  if ('website' in body) patch.website = sanitizeOptionalHttpUrl(body.website);
  if ('businessEmail' in body) {
    const v = cleanText(body.businessEmail, 200).toLowerCase();
    if (!isValidBusinessEmail(v)) throw new Error('Adresse e-mail professionnelle invalide.');
    patch.businessEmail = v;
  }
  if ('businessPhone' in body) patch.businessPhone = cleanText(body.businessPhone, 40) || undefined;
  if ('logoUrl' in body) patch.logoUrl = sanitizeOptionalLogoUrl(body.logoUrl);
  if ('representativeName' in body) {
    const v = cleanText(body.representativeName, 120);
    if (v.length < 2) throw new Error('Le nom du représentant est requis.');
    patch.representativeName = v;
  }
  if ('representativeTitle' in body) {
    patch.representativeTitle = cleanText(body.representativeTitle, 100) || undefined;
  }

  return patch;
}

export function sanitizeOrgView(org: OrganizationRecord & { _id?: unknown }): OrganizationRecord {
  return {
    id: org.id,
    slug: org.slug,
    ownerUid: org.ownerUid,
    legalName: org.legalName,
    tradeName: org.tradeName,
    sector: org.sector,
    description: org.description,
    address: org.address,
    country: org.country,
    website: org.website,
    businessEmail: org.businessEmail,
    businessPhone: org.businessPhone,
    logoUrl: org.logoUrl,
    representativeName: org.representativeName,
    representativeTitle: org.representativeTitle,
    verificationStatus: org.verificationStatus,
    verificationNote: org.verificationNote,
    status: org.status,
    createdAt: org.createdAt,
    updatedAt: org.updatedAt,
  };
}

export function sanitizeMemberView(
  m: OrgMemberRecord & { _id?: unknown }
): Omit<OrgMemberRecord, 'inviteTokenHash'> {
  return {
    id: m.id,
    orgId: m.orgId,
    uid: m.uid,
    email: m.email,
    role: m.role,
    permissions: m.permissions,
    status: m.status,
    invitedByUid: m.invitedByUid,
    joinedAt: m.joinedAt,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };
}

export function isValidVerificationDecision(
  raw: unknown
): raw is Extract<OrgVerificationStatus, 'verified' | 'rejected' | 'suspended' | 'under_review'> {
  return (
    raw === 'verified' ||
    raw === 'rejected' ||
    raw === 'suspended' ||
    raw === 'under_review'
  );
}

export const ORG_ROLE_LABELS_FR: Record<OrgMemberRole, string> = {
  owner: 'Propriétaire',
  admin: 'Administrateur',
  hr_manager: 'Responsable RH',
  recruiter: 'Recruteur',
  collaborator: 'Collaborateur',
};
