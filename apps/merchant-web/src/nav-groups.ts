export const NAV_GROUP_STORAGE_KEY = 'mip.nav.groups';

export type NavGroupId = 'catalog' | 'contracts' | 'devices' | 'settings';

export type NavGroupPage =
  | 'products'
  | 'inventory'
  | 'customers'
  | 'applications'
  | 'contracts'
  | 'devices'
  | 'enroll'
  | 'credits'
  | 'policy'
  | 'shopSetup'
  | 'paymentAccount'
  | 'plans'
  | 'staff'
  | 'branches'
  | 'line';

export type NavGroupDef = {
  id: NavGroupId;
  labelKey: string;
  pages: readonly NavGroupPage[];
};

export type VisibleNavGroup = {
  id: NavGroupId;
  labelKey: string;
  pages: NavGroupPage[];
};

export const NAV_GROUPS: readonly NavGroupDef[] = [
  {
    id: 'catalog',
    labelKey: 'nav.group.catalog',
    pages: ['products', 'inventory'],
  },
  {
    id: 'contracts',
    labelKey: 'nav.group.contracts',
    pages: ['customers', 'applications', 'contracts'],
  },
  {
    id: 'devices',
    labelKey: 'nav.group.devices',
    pages: ['devices', 'enroll', 'credits', 'policy'],
  },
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
] as const;

export function prefersGroupedNav(navPages: readonly string[]): boolean {
  return (
    navPages.includes('products') ||
    navPages.includes('inventory') ||
    navPages.includes('customers')
  );
}

export function visibleNavGroups(
  navPages: readonly string[],
): VisibleNavGroup[] {
  const allowed = new Set(navPages);
  return NAV_GROUPS.map((group) => ({
    id: group.id,
    labelKey: group.labelKey,
    pages: group.pages.filter((page) => allowed.has(page)),
  })).filter((group) => group.pages.length > 0);
}

export function readNavGroupExpanded(): Partial<Record<NavGroupId, boolean>> {
  try {
    const raw = localStorage.getItem(NAV_GROUP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Partial<Record<NavGroupId, boolean>> = {};
    for (const id of ['catalog', 'contracts', 'devices', 'settings'] as const) {
      if (typeof (parsed as Record<string, unknown>)[id] === 'boolean') {
        out[id] = (parsed as Record<string, boolean>)[id];
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function writeNavGroupExpanded(
  map: Partial<Record<NavGroupId, boolean>>,
): void {
  try {
    const current = readNavGroupExpanded();
    localStorage.setItem(
      NAV_GROUP_STORAGE_KEY,
      JSON.stringify({ ...current, ...map }),
    );
  } catch {
    /* ignore quota / private mode */
  }
}

export function isGroupExpanded(
  stored: Partial<Record<NavGroupId, boolean>>,
  id: NavGroupId,
): boolean {
  return stored[id] !== false;
}

export function withActiveGroupExpanded(
  stored: Partial<Record<NavGroupId, boolean>>,
  groups: readonly VisibleNavGroup[],
  activePage: string,
): Partial<Record<NavGroupId, boolean>> {
  const activeGroup = groups.find((g) =>
    g.pages.includes(activePage as NavGroupPage),
  );
  if (!activeGroup) return stored;
  if (isGroupExpanded(stored, activeGroup.id)) return stored;
  return { ...stored, [activeGroup.id]: true };
}
