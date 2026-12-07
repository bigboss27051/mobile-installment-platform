import { PlatformRole } from '@prisma/client';
import { hasPermission, permissionsForRole } from './permissions';

describe('permissionsForRole', () => {
  it('gives MERCHANT_OWNER every Phase 3a permission including unbind', () => {
    const perms = permissionsForRole(PlatformRole.MERCHANT_OWNER);
    expect(perms).toEqual(
      expect.arrayContaining([
        'applications.decide',
        'contracts.activate',
        'devices.enroll',
        'devices.activate',
        'devices.bind',
        'devices.unbind',
        'devices.command',
        'devices.location.read',
        'line.config',
        'line.link',
        'line.notify',
      ]),
    );
    expect(hasPermission(PlatformRole.MERCHANT_OWNER, 'devices.unbind')).toBe(
      true,
    );
  });

  it('gives MERCHANT_STAFF enroll/bind but not unbind', () => {
    expect(hasPermission(PlatformRole.MERCHANT_STAFF, 'devices.enroll')).toBe(
      true,
    );
    expect(hasPermission(PlatformRole.MERCHANT_STAFF, 'devices.bind')).toBe(
      true,
    );
    expect(hasPermission(PlatformRole.MERCHANT_STAFF, 'devices.unbind')).toBe(
      false,
    );
    expect(
      hasPermission(PlatformRole.MERCHANT_STAFF, 'devices.location.read'),
    ).toBe(true);
    expect(
      hasPermission(PlatformRole.MERCHANT_STAFF, 'applications.decide'),
    ).toBe(true);
  });

  it('gives SUPER_ADMIN support + mdm catalog/adjust but not location', () => {
    expect(hasPermission(PlatformRole.SUPER_ADMIN, 'devices.unbind')).toBe(
      true,
    );
    expect(
      hasPermission(PlatformRole.SUPER_ADMIN, 'mdmCredits.catalog.manage'),
    ).toBe(true);
    expect(hasPermission(PlatformRole.SUPER_ADMIN, 'mdmCredits.adjust')).toBe(
      true,
    );
    expect(
      hasPermission(PlatformRole.SUPER_ADMIN, 'support.session.manage'),
    ).toBe(true);
    expect(hasPermission(PlatformRole.SUPER_ADMIN, 'tenants.search')).toBe(
      true,
    );
    expect(
      hasPermission(PlatformRole.SUPER_ADMIN, 'devices.location.read'),
    ).toBe(false);
    expect(
      hasPermission(PlatformRole.MERCHANT_OWNER, 'support.session.manage'),
    ).toBe(false);
  });

  it('owner can purchase and read mdm credits; staff read-only', () => {
    expect(hasPermission(PlatformRole.MERCHANT_OWNER, 'mdmCredits.purchase')).toBe(
      true,
    );
    expect(hasPermission(PlatformRole.MERCHANT_OWNER, 'mdmCredits.read')).toBe(
      true,
    );
    expect(hasPermission(PlatformRole.MERCHANT_STAFF, 'mdmCredits.read')).toBe(
      true,
    );
    expect(
      hasPermission(PlatformRole.MERCHANT_STAFF, 'mdmCredits.purchase'),
    ).toBe(false);
    expect(
      hasPermission(PlatformRole.MERCHANT_OWNER, 'mdmCredits.adjust'),
    ).toBe(false);
    expect(
      hasPermission(PlatformRole.MERCHANT_OWNER, 'mdmCredits.catalog.manage'),
    ).toBe(false);
  });

  it('returns empty permissions when role is null', () => {
    expect(permissionsForRole(null)).toEqual([]);
    expect(hasPermission(null, 'devices.enroll')).toBe(false);
  });

  it('gives devices.policy.config to OWNER but not STAFF', () => {
    expect(
      hasPermission(PlatformRole.MERCHANT_OWNER, 'devices.policy.config'),
    ).toBe(true);
    expect(
      hasPermission(PlatformRole.MERCHANT_STAFF, 'devices.policy.config'),
    ).toBe(false);
    expect(
      hasPermission(PlatformRole.SUPER_ADMIN, 'devices.policy.config'),
    ).toBe(true);
  });

  it('gives staff.branches.manage to OWNER but not STAFF', () => {
    expect(
      hasPermission(PlatformRole.MERCHANT_OWNER, 'staff.branches.manage'),
    ).toBe(true);
    expect(
      hasPermission(PlatformRole.MERCHANT_STAFF, 'staff.branches.manage'),
    ).toBe(false);
  });

  it('gives staff.manage to OWNER and SUPER_ADMIN but not STAFF', () => {
    expect(hasPermission(PlatformRole.MERCHANT_OWNER, 'staff.manage')).toBe(
      true,
    );
    expect(hasPermission(PlatformRole.SUPER_ADMIN, 'staff.manage')).toBe(true);
    expect(hasPermission(PlatformRole.MERCHANT_STAFF, 'staff.manage')).toBe(
      false,
    );
  });

  it('gives payments.config to OWNER only', () => {
    expect(hasPermission(PlatformRole.MERCHANT_OWNER, 'payments.config')).toBe(
      true,
    );
    expect(hasPermission(PlatformRole.MERCHANT_STAFF, 'payments.config')).toBe(
      false,
    );
    expect(hasPermission(PlatformRole.SUPER_ADMIN, 'payments.config')).toBe(
      false,
    );
  });

  it('gives plans.manage to OWNER only', () => {
    expect(hasPermission(PlatformRole.MERCHANT_OWNER, 'plans.manage')).toBe(
      true,
    );
    expect(hasPermission(PlatformRole.MERCHANT_STAFF, 'plans.manage')).toBe(
      false,
    );
    expect(hasPermission(PlatformRole.SUPER_ADMIN, 'plans.manage')).toBe(
      false,
    );
  });

  it('sales agent perms are portal-only', () => {
    expect(hasPermission(PlatformRole.SALES_AGENT, 'sales.me.read')).toBe(true);
    expect(hasPermission(PlatformRole.SALES_AGENT, 'sales.me.manage')).toBe(
      true,
    );
    expect(
      hasPermission(PlatformRole.SALES_AGENT, 'mdmCredits.purchase'),
    ).toBe(false);
    expect(
      hasPermission(PlatformRole.SALES_AGENT, 'sales.admin.manage'),
    ).toBe(false);
  });

  it('owner can claim attribution; SA admin manages sales', () => {
    expect(
      hasPermission(PlatformRole.MERCHANT_OWNER, 'sales.attribution.claim'),
    ).toBe(true);
    expect(
      hasPermission(PlatformRole.MERCHANT_STAFF, 'sales.attribution.claim'),
    ).toBe(false);
    expect(
      hasPermission(PlatformRole.SUPER_ADMIN, 'sales.admin.manage'),
    ).toBe(true);
    expect(
      hasPermission(PlatformRole.MERCHANT_OWNER, 'sales.admin.manage'),
    ).toBe(false);
  });
});
