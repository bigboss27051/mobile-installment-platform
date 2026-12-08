# Merchant Sidebar Nav Groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Group the merchant-web sidebar into collapsible domain sections (catalog, contracts, devices, settings) with remembered open/closed state, without changing RBAC or page routes.

**Architecture:** Extract pure nav-group definitions and helpers into `nav-groups.ts`. Derive visible groups by filtering existing role-based `navPages`. Persist expand state in `localStorage` (`mip.nav.groups`). Wire collapsible headers into `App.tsx` `renderSidebar`; keep SUPER_ADMIN / Sales on a flat list when they lack merchant day-to-day pages.

**Tech Stack:** React 18, TypeScript, MUI Drawer/Box (existing), Vitest, jsdom

**Spec:** `docs/superpowers/specs/2026-12-08-merchant-sidebar-nav-groups-design.md`

---

## File Structure

| File | Responsibility |
|------|----------------|
| `apps/merchant-web/src/nav-groups.ts` | Group defs, filter, storage helpers, active-group expand, `prefersGroupedNav` |
| `apps/merchant-web/src/nav-groups.spec.ts` | Unit tests for pure helpers |
| `apps/merchant-web/src/i18n.ts` | TH/EN labels for `nav.group.*` |
| `apps/merchant-web/src/App.tsx` | Collapsible grouped sidebar; flat fallback for short admin/sales menus |
| `apps/merchant-web/src/App.spec.tsx` | Smoke: owner sidebar shows group headers + items |

**Do not modify:** API handlers, page bodies, RBAC/`navPages` role construction logic (beyond consuming its result), Android/Flutter.

---

### Task 1: Nav group helpers (TDD)

**Files:**
- Create: `apps/merchant-web/src/nav-groups.ts`
- Create: `apps/merchant-web/src/nav-groups.spec.ts`

- [ ] **Step 1: Write the failing tests**

Create `apps/merchant-web/src/nav-groups.spec.ts`:

```ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
pnpm --filter @mip/merchant-web exec vitest run src/nav-groups.spec.ts
```

Expected: FAIL (module `./nav-groups` not found)

- [ ] **Step 3: Implement helpers**

Create `apps/merchant-web/src/nav-groups.ts`:

```ts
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
  const activeGroup = groups.find((g) => g.pages.includes(activePage as NavGroupPage));
  if (!activeGroup) return stored;
  if (isGroupExpanded(stored, activeGroup.id)) return stored;
  return { ...stored, [activeGroup.id]: true };
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
pnpm --filter @mip/merchant-web exec vitest run src/nav-groups.spec.ts
```

Expected: PASS (all tests)

- [ ] **Step 5: Commit**

```bash
git add apps/merchant-web/src/nav-groups.ts apps/merchant-web/src/nav-groups.spec.ts
git commit -m "$(cat <<'EOF'
feat(merchant-web): add sidebar nav group helpers

EOF
)"
```

---

### Task 2: i18n group labels

**Files:**
- Modify: `apps/merchant-web/src/i18n.ts`
- Modify: `apps/merchant-web/src/i18n.spec.ts` (add two assertions)

- [ ] **Step 1: Write failing i18n assertions**

In `apps/merchant-web/src/i18n.spec.ts`, add inside `describe('merchant i18n')`:

```ts
  it('translates sidebar group labels', () => {
    expect(t('nav.group.catalog')).toBe('สินค้า / สต็อก');
    expect(t('nav.group.contracts')).toBe('ลูกค้า / สัญญา');
    expect(t('nav.group.devices')).toBe('เครื่อง');
    expect(t('nav.group.settings')).toBe('ตั้งค่าร้าน');
    expect(t('nav.group.catalog', 'en')).toBe('Catalog');
    expect(t('nav.group.contracts', 'en')).toBe('Customers / Contracts');
    expect(t('nav.group.devices', 'en')).toBe('Devices');
    expect(t('nav.group.settings', 'en')).toBe('Shop settings');
  });
```

- [ ] **Step 2: Run test to verify it fails**

```bash
pnpm --filter @mip/merchant-web exec vitest run src/i18n.spec.ts
```

Expected: FAIL — keys return the key string or missing English fallback noise

- [ ] **Step 3: Add TH and EN strings**

In `apps/merchant-web/src/i18n.ts` Thai map (near other `nav.*` keys):

```ts
  'nav.group.catalog': 'สินค้า / สต็อก',
  'nav.group.contracts': 'ลูกค้า / สัญญา',
  'nav.group.devices': 'เครื่อง',
  'nav.group.settings': 'ตั้งค่าร้าน',
```

English map:

```ts
  'nav.group.catalog': 'Catalog',
  'nav.group.contracts': 'Customers / Contracts',
  'nav.group.devices': 'Devices',
  'nav.group.settings': 'Shop settings',
```

- [ ] **Step 4: Run test to verify it passes**

```bash
pnpm --filter @mip/merchant-web exec vitest run src/i18n.spec.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/merchant-web/src/i18n.ts apps/merchant-web/src/i18n.spec.ts
git commit -m "$(cat <<'EOF'
feat(merchant-web): i18n labels for sidebar nav groups

EOF
)"
```

---

### Task 3: Wire collapsible groups into App sidebar

**Files:**
- Modify: `apps/merchant-web/src/App.tsx` (imports, state, `renderSidebar`)
- Modify: `apps/merchant-web/src/App.spec.tsx` (add one smoke test)

- [ ] **Step 1: Write failing App smoke test**

Append to `apps/merchant-web/src/App.spec.tsx` (reuse existing `buttonByText` / fetch stub patterns; mint a JWT-shaped token with `MERCHANT_OWNER` if other tests do — otherwise a bare `'token'` is enough for staff menus without owner pages):

```ts
describe('merchant sidebar nav groups', () => {
  let root: Root;
  const fetchMock = vi.fn();

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    document.body.innerHTML = '';
    localStorage.clear();
    fetchMock.mockClear();
    vi.unstubAllGlobals();
  });

  it('renders collapsible domain group headers for merchant staff', async () => {
    localStorage.setItem('mip.staff.accessToken', 'token');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nProvider>
          <App />
        </I18nProvider>,
      );
    });

    const catalog = Array.from(container.querySelectorAll('button')).find(
      (b) => b.getAttribute('aria-expanded') != null && b.textContent?.includes('สินค้า / สต็อก'),
    );
    expect(catalog).toBeTruthy();
    expect(catalog?.getAttribute('aria-expanded')).toBe('true');
    expect(buttonByText(container, 'สินค้า')).toBeTruthy();
    expect(buttonByText(container, 'สัญญา')).toBeTruthy();
    expect(buttonByText(container, 'ตั้งค่าร้าน')).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
pnpm --filter @mip/merchant-web exec vitest run src/App.spec.tsx
```

Expected: FAIL — no `aria-expanded` group header for catalog

- [ ] **Step 3: Wire sidebar in App.tsx**

1. Import helpers:

```ts
import {
  isGroupExpanded,
  prefersGroupedNav,
  readNavGroupExpanded,
  type NavGroupId,
  visibleNavGroups,
  withActiveGroupExpanded,
  writeNavGroupExpanded,
} from './nav-groups';
```

2. Inside `App`, after `navPages` is computed, add state:

```ts
  const [groupExpanded, setGroupExpanded] = useState(() => readNavGroupExpanded());

  const grouped = prefersGroupedNav(navPages);
  const groups = grouped ? visibleNavGroups(navPages) : [];
  const expandedForRender = withActiveGroupExpanded(groupExpanded, groups, page);

  function toggleGroup(id: NavGroupId) {
    setGroupExpanded((prev) => {
      const open = isGroupExpanded(prev, id);
      const next = { ...prev, [id]: !open };
      writeNavGroupExpanded(next);
      return next;
    });
  }
```

3. Replace the flat `{navPages.map(...)}` block in `renderSidebar` with:

```tsx
      {grouped
        ? groups.map((group) => {
            const open = isGroupExpanded(expandedForRender, group.id);
            const panelId = `nav-group-${group.id}`;
            return (
              <Box key={group.id} sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                <Box
                  component="button"
                  type="button"
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => toggleGroup(group.id)}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    m: 0,
                    px: 1.5,
                    py: 0.75,
                    border: 0,
                    borderRadius: 1,
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontFamily: 'inherit',
                    fontSize: '11px',
                    fontWeight: 600,
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    color: 'rgba(255,255,255,0.65)',
                    bgcolor: 'transparent',
                  }}
                >
                  <span>{t(group.labelKey)}</span>
                  <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                </Box>
                {open ? (
                  <Box id={panelId} role="group" aria-label={t(group.labelKey)} sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    {group.pages.map((item) => (
                      <Box
                        component="button"
                        key={item}
                        type="button"
                        onClick={() => {
                          setPage(item);
                          setError(null);
                          setNavOpen(false);
                        }}
                        sx={navButtonSx(page === item)}
                      >
                        {t(`nav.${item}`)}
                      </Box>
                    ))}
                  </Box>
                ) : null}
              </Box>
            );
          })
        : navPages.map((item) => (
            <Box
              component="button"
              key={item}
              type="button"
              onClick={() => {
                setPage(item);
                setError(null);
                setNavOpen(false);
              }}
              sx={navButtonSx(page === item)}
            >
              {t(`nav.${item}`)}
            </Box>
          ))}
```

Keep brand, `LanguageSwitch`, and logout exactly as today (logout after the nav list).

Note: `setPage(item)` — `item` is `NavGroupPage` which is a subset of `AppPage`; TypeScript should accept it. If not, cast `setPage(item as AppPage)`.

When `withActiveGroupExpanded` opens a collapsed active group for render only, also persist that open state once so the next load stays consistent — either call `writeNavGroupExpanded` inside a `useEffect` when `expandedForRender` differs from `groupExpanded`, or merge into state on page change:

```ts
  useEffect(() => {
    if (!grouped) return;
    const next = withActiveGroupExpanded(groupExpanded, groups, page);
    if (next === groupExpanded) return;
    const changed = groups.some(
      (g) => isGroupExpanded(next, g.id) !== isGroupExpanded(groupExpanded, g.id),
    );
    if (!changed) return;
    setGroupExpanded(next);
    writeNavGroupExpanded(next);
  }, [page, grouped, groups, groupExpanded]);
```

Prefer a narrow effect that only writes when the active group was forced open (compare `groupExpanded[id] === false` and active page in that group) to avoid loops.

Minimal force-open effect:

```ts
  useEffect(() => {
    if (!grouped) return;
    const activeGroup = groups.find((g) => g.pages.includes(page as never));
    if (!activeGroup) return;
    if (isGroupExpanded(groupExpanded, activeGroup.id)) return;
    const next = { ...groupExpanded, [activeGroup.id]: true };
    setGroupExpanded(next);
    writeNavGroupExpanded(next);
  }, [page, grouped, groups, groupExpanded]);
```

Then `expandedForRender` can simply be `groupExpanded` (effect keeps active group open).

- [ ] **Step 4: Run App + nav-groups tests**

```bash
pnpm --filter @mip/merchant-web exec vitest run src/nav-groups.spec.ts src/App.spec.tsx src/i18n.spec.ts
```

Expected: PASS

- [ ] **Step 5: Typecheck**

```bash
pnpm --filter @mip/merchant-web typecheck
```

Expected: exit 0

- [ ] **Step 6: Commit**

```bash
git add apps/merchant-web/src/App.tsx apps/merchant-web/src/App.spec.tsx
git commit -m "$(cat <<'EOF'
feat(merchant-web): collapsible domain groups in sidebar

EOF
)"
```

---

### Task 4: Manual smoke + decision note (optional if no architecture change)

**Files:**
- Modify only if something drifted from the spec: `docs/project-management/DECISION-LOG.md` — skip unless product decision needs a D-xxx entry. Spec already records the grouping; **no decision log entry required** for this UX tweak.

- [ ] **Step 1: Manual check (dev server)**

```bash
pnpm --filter @mip/merchant-web dev
```

Login as merchant staff/owner: confirm four groups, collapse settings, reload (settings stays collapsed), navigate to a page in a collapsed group (group opens), mobile drawer still works.

- [ ] **Step 2: Final test pass**

```bash
pnpm --filter @mip/merchant-web test
```

Expected: all merchant-web tests PASS

- [ ] **Step 3: Commit only if docs/manual fixes were needed** — otherwise stop after green tests.

---

## Spec coverage checklist

| Spec requirement | Task |
|------------------|------|
| Four domain groups + page membership | Task 1 |
| Owner-only pages filtered via navPages | Task 1 + 3 |
| Collapsible headers, aria-expanded | Task 3 |
| Default all expanded (missing key ≠ false) | Task 1 `isGroupExpanded` |
| Persist `mip.nav.groups` | Task 1 + 3 |
| Auto-expand active page group | Task 1 + 3 |
| Empty groups omitted | Task 1 |
| Logout outside groups | Task 3 |
| i18n TH/EN group labels | Task 2 |
| SUPER_ADMIN / Sales flat list | Task 1 `prefersGroupedNav` + Task 3 |
| Tests for filter / persist / active expand | Task 1 + 3 |

## Self-review notes

- No TBD placeholders.
- `NavGroupPage` is a subset of `AppPage`; admin-only pages stay on flat path.
- Persistence key and group ids match the approved spec.
