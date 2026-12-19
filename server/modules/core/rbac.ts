import type { OrgMemberRole, OrgPermission } from '../../../src/types.js';

/**
 * Default RBAC permission matrix for EVOLYS company organizations.
 * Keeps least-privilege access for recruiters and collaborators.
 */
export const ORG_ROLE_PERMISSIONS: Readonly<Record<OrgMemberRole, readonly OrgPermission[]>> = {
  owner: [
    'org:read',
    'org:update',
    'org:delete',
    'org:verify_submit',
    'org:billing_read',
    'org:billing_manage',
    'org:audit_read',
    'members:read',
    'members:invite',
    'members:manage_roles',
    'members:remove',
    'jobs:read',
    'jobs:create',
    'jobs:update',
    'jobs:manage_status',
    'jobs:duplicate',
    'applications:read_basic',
    'applications:read_full',
    'applications:manage_stage',
    'applications:notes_read',
    'applications:notes_write',
    'applications:interviews_manage',
    'ats:analytics_read',
    'ats:export',
    'integrations:manage',
  ],
  admin: [
    'org:read',
    'org:update',
    'org:verify_submit',
    'org:billing_read',
    'org:audit_read',
    'members:read',
    'members:invite',
    'members:manage_roles',
    'members:remove',
    'jobs:read',
    'jobs:create',
    'jobs:update',
    'jobs:manage_status',
    'jobs:duplicate',
    'applications:read_basic',
    'applications:read_full',
    'applications:manage_stage',
    'applications:notes_read',
    'applications:notes_write',
    'applications:interviews_manage',
    'ats:analytics_read',
    'ats:export',
    'integrations:manage',
  ],
  hr_manager: [
    'org:read',
    'org:billing_read',
    'members:read',
    'members:invite',
    'jobs:read',
    'jobs:create',
    'jobs:update',
    'jobs:manage_status',
    'jobs:duplicate',
    'applications:read_basic',
    'applications:read_full',
    'applications:manage_stage',
    'applications:notes_read',
    'applications:notes_write',
    'applications:interviews_manage',
    'ats:analytics_read',
    'ats:export',
  ],
  recruiter: [
    'org:read',
    'members:read',
    'jobs:read',
    'jobs:create',
    'jobs:update',
    'jobs:duplicate',
    'applications:read_basic',
    'applications:read_full',
    'applications:manage_stage',
    'applications:notes_read',
    'applications:notes_write',
    'applications:interviews_manage',
  ],
  collaborator: [
    'org:read',
    'members:read',
    'jobs:read',
    'applications:read_basic',
    'applications:notes_read',
    'applications:notes_write',
  ],
};

export function hasOrgPermission(
  role: OrgMemberRole | undefined | null,
  permission: OrgPermission,
  explicitOverrides?: Partial<Record<OrgPermission, boolean>>
): boolean {
  if (!role) return false;
  if (explicitOverrides && typeof explicitOverrides[permission] === 'boolean') {
    return Boolean(explicitOverrides[permission]);
  }
  const base = ORG_ROLE_PERMISSIONS[role];
  if (!base) return false;
  return base.includes(permission);
}

export function isValidOrgRole(raw: unknown): raw is OrgMemberRole {
  return (
    raw === 'owner' ||
    raw === 'admin' ||
    raw === 'hr_manager' ||
    raw === 'recruiter' ||
    raw === 'collaborator'
  );
}

export function canAssignOrgRole(actorRole: OrgMemberRole, targetRole: OrgMemberRole): boolean {
  if (actorRole === 'owner') return true;
  if (actorRole === 'admin') return targetRole !== 'owner';
  if (actorRole === 'hr_manager') {
    return targetRole === 'recruiter' || targetRole === 'collaborator';
  }
  return false;
}
