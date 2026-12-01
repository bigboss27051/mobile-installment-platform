import { PlatformRole } from '@prisma/client';

export const PERMISSIONS = [
  'applications.decide',
  'contracts.activate',
  'devices.enroll',
  'devices.activate',
  'devices.bind',
  'devices.unbind',
  'devices.command',
  'devices.location.read',
  'devices.policy.config',
  'staff.branches.manage',
  'staff.manage',
  'line.config',
  'line.link',
  'line.notify',
  'mdmCredits.read',
  'mdmCredits.purchase',
  'mdmCredits.catalog.manage',
  'mdmCredits.adjust',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const OWNER_PERMS: Permission[] = PERMISSIONS.filter(
  (p) => p !== 'mdmCredits.catalog.manage' && p !== 'mdmCredits.adjust',
);

const STAFF_PERMS: Permission[] = PERMISSIONS.filter(
  (p) =>
    p !== 'devices.unbind' &&
    p !== 'devices.policy.config' &&
    p !== 'staff.branches.manage' &&
    p !== 'staff.manage' &&
    p !== 'mdmCredits.purchase' &&
    p !== 'mdmCredits.catalog.manage' &&
    p !== 'mdmCredits.adjust',
);

const SUPER_ADMIN_PERMS: Permission[] = PERMISSIONS.filter(
  (p) => p !== 'mdmCredits.purchase',
);

export function permissionsForRole(
  role: PlatformRole | null | undefined,
): Permission[] {
  switch (role) {
    case PlatformRole.MERCHANT_OWNER:
      return [...OWNER_PERMS];
    case PlatformRole.SUPER_ADMIN:
      return [...SUPER_ADMIN_PERMS];
    case PlatformRole.MERCHANT_STAFF:
      return [...STAFF_PERMS];
    default:
      return [];
  }
}

export function hasPermission(
  role: PlatformRole | null | undefined,
  permission: Permission,
): boolean {
  return permissionsForRole(role).includes(permission);
}

export function hasAllPermissions(
  role: PlatformRole | null | undefined,
  required: Permission[],
): boolean {
  const granted = new Set(permissionsForRole(role));
  return required.every((p) => granted.has(p));
}
