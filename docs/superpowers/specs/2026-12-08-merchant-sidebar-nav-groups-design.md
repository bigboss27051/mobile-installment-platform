# Merchant Web Sidebar Nav Groups

**Date:** 2026-12-08  
**Status:** Approved for planning  
**Scope:** `apps/merchant-web` sidebar only (grouping + collapsible UX)

## Problem

Merchant Owner sidebar is a flat list of ~15 items. Related pages are hard to scan. Staff need day-to-day work separated from shop settings without losing access to either.

## Goals

- Group related pages so staff find them faster.
- Keep day-to-day work visually distinct from shop settings.
- Collapsible groups with remembered open/closed state.
- Preserve existing role-based page visibility (no new permissions).

## Non-goals

- Redesigning SUPER_ADMIN / Sales portal navigation beyond reusing the same group renderer if their pages fit (short menus may remain a single flat list or one group).
- Routing / URL changes.
- Icons, search, favorites, or nested sub-menus beyond one level of groups.
- Changing page content or RBAC rules.

## Chosen approach

**Domain groups (option B)** with collapsible headers:

| Group id | TH label (approx) | Pages |
|---|---|---|
| `catalog` | สินค้า / สต็อก | `products`, `inventory` |
| `contracts` | ลูกค้า / สัญญา | `customers`, `applications`, `contracts` |
| `devices` | เครื่อง | `devices`, `enroll`, `credits`, `policy` |
| `settings` | ตั้งค่าร้าน | `shopSetup`, `paymentAccount`, `plans`, `staff`, `branches`, `line` |

Owner-only pages (`paymentAccount`, `plans`, `staff`, `branches`) stay gated by existing role logic; they appear only when already in `navPages`.

## Behavior

1. **Collapse:** Clicking a group header toggles that group’s items.
2. **First visit:** All groups that have at least one visible page start **expanded**.
3. **Persistence:** Open/closed map stored in `localStorage` under `mip.nav.groups` (JSON object keyed by group id → boolean). Missing keys default to expanded.
4. **Active page:** If the current page belongs to a collapsed group, that group expands automatically so the active item remains visible.
5. **Empty groups:** After filtering by `navPages`, groups with zero pages are not rendered.
6. **Logout:** Remains outside groups, at the bottom of the sidebar.
7. **Language switch / brand:** Unchanged above the groups.

## UI / a11y

- Group header is a `<button>` with `aria-expanded` and `aria-controls` pointing at the group item list.
- Visual style stays on current dark sidebar (`MIP_TOKENS.sidebar`): muted uppercase/small group labels, existing nav item button styles for pages.
- Mobile temporary drawer and desktop permanent drawer share the same grouped renderer.

## Implementation sketch

1. Introduce a static `NAV_GROUPS: { id, labelKey, pages: AppPage[] }[]` next to existing page lists in `App.tsx` (or a small `nav-groups.ts` if extraction keeps `App.tsx` clearer).
2. Keep computing `navPages` from role exactly as today.
3. Derive visible groups: for each group, `pages.filter(p => navPages.includes(p))`; drop empty.
4. Add i18n keys (TH + EN) for group labels:
   - `nav.group.catalog`
   - `nav.group.contracts`
   - `nav.group.devices`
   - `nav.group.settings`
5. Local state for expanded map, hydrated once from `localStorage`, written back on toggle.
6. Tests covering: role filtering into groups, empty group omission, persistence read/write, auto-expand for active page.

## Roles outside merchant staff

- **MERCHANT_OWNER / staff:** Full grouped nav as above (owner pages only for owner).
- **SUPER_ADMIN / SALES_AGENT:** Out of primary scope; either leave as today’s flat list or wrap existing short lists in one unlabeled/single group using the same renderer. Prefer flat list if fewer than ~5 items to avoid noise.

## Testing

- Unit/component: group derivation from `navPages` for owner vs non-owner.
- Collapse state: default all open; toggle persists; reload restores.
- Active page forces its group open.
- No regression: clicking a nav item still sets page and closes mobile drawer.

## Risks

- Slightly more sidebar chrome (headers). Mitigated by short group labels and collapse.
- `policy` under Devices may feel odd to some users; accepted in design review — revisit only if staff feedback says move to Settings.
