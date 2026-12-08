import { afterEach, describe, expect, it } from 'vitest';
import {
  NAV_GROUP_STORAGE_KEY,
  NAV_GROUPS,
  prefersGroupedNav,
  readNavGroupExpanded,
  visibleNavGroups,
  withActiveGroupExpanded,
  writeNavGroupExpanded,
} from './nav-groups';

describe('nav-groups', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('defines four domain groups in catalog → contracts → devices → settings order', () => {
    expect(NAV_GROUPS.map((g) => g.id)).toEqual([
      'catalog',
      'contracts',
      'devices',
      'settings',
    ]);
    expect(NAV_GROUPS[0]!.pages).toEqual(['products', 'inventory']);
    expect(NAV_GROUPS[1]!.pages).toEqual(['customers', 'applications', 'contracts']);
    expect(NAV_GROUPS[2]!.pages).toEqual(['devices', 'enroll', 'credits', 'policy']);
    expect(NAV_GROUPS[3]!.pages).toEqual([
      'shopSetup',
      'paymentAccount',
      'plans',
      'staff',
      'branches',
      'line',
    ]);
  });

  it('filters pages by navPages and drops empty groups', () => {
    const staff = visibleNavGroups([
      'products',
      'inventory',
      'customers',
      'applications',
      'contracts',
      'devices',
      'policy',
      'shopSetup',
      'enroll',
      'line',
      'credits',
    ]);
    expect(staff.map((g) => g.id)).toEqual([
      'catalog',
      'contracts',
      'devices',
      'settings',
    ]);
    expect(staff.find((g) => g.id === 'settings')!.pages).toEqual([
      'shopSetup',
      'line',
    ]);
  });

  it('keeps owner-only settings pages when present', () => {
    const owner = visibleNavGroups([
      'shopSetup',
      'paymentAccount',
      'plans',
      'staff',
      'branches',
      'line',
    ]);
    expect(owner).toEqual([
      {
        id: 'settings',
        labelKey: 'nav.group.settings',
        pages: [
          'shopSetup',
          'paymentAccount',
          'plans',
          'staff',
          'branches',
          'line',
        ],
      },
    ]);
  });

  it('prefers grouped nav for merchant pages and flat for admin/sales short lists', () => {
    expect(prefersGroupedNav(['products', 'contracts'])).toBe(true);
    expect(prefersGroupedNav(['support', 'devices', 'contracts', 'platformCredits', 'salesAdmin'])).toBe(
      false,
    );
    expect(prefersGroupedNav(['salesPortal'])).toBe(false);
  });

  it('defaults missing expand keys to true and persists toggles', () => {
    expect(readNavGroupExpanded()).toEqual({});
    writeNavGroupExpanded({ catalog: false, settings: true });
    expect(localStorage.getItem(NAV_GROUP_STORAGE_KEY)).toContain('"catalog":false');
    expect(readNavGroupExpanded()).toEqual({ catalog: false, settings: true });
  });

  it('forces the active page group open', () => {
    const groups = visibleNavGroups([
      'products',
      'inventory',
      'customers',
      'contracts',
    ]);
    const next = withActiveGroupExpanded(
      { catalog: false, contracts: false },
      groups,
      'contracts',
    );
    expect(next.contracts).toBe(true);
    expect(next.catalog).toBe(false);
  });
});
