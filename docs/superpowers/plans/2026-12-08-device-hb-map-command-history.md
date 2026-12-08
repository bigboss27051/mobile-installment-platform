# Device Heartbeat Map + Command History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff can open the latest soft location on a free Google Maps URL from the devices list and Device status panel, and browse paginated command history (สำเร็จ / ไม่สำเร็จ / รอ) under Device status.

**Architecture:** Extend `GET /api/v1/devices` with permission-gated `lastKnownLocation`; add `GET /api/v1/devices/:id/commands` (cursor pagination, `devices.command`). Merchant Web adds map actions + in-panel history with load-more. No schema migration; no Maps API.

**Tech Stack:** NestJS, Prisma, Jest; Merchant Web React + Vitest; existing `./ui` kit + i18n.

**Spec:** [../specs/2026-12-08-device-hb-map-command-history-design.md](../specs/2026-12-08-device-hb-map-command-history-design.md)

**Commits:** Only when the user explicitly asks (project user rule). Treat commit steps as optional checkpoints.

## Global Constraints

- Never display a UUID as a staff-facing label (D-073 / D-074); command `id` is for keys/cursor only.
- Location on list only when `hasPermission(role, 'devices.location.read')` and last coords exist (SUPER_ADMIN has no location.read — always `null`).
- Free map only: `https://www.google.com/maps?q={lat},{lng}` — no API keys, no embed.
- Tenant isolation on every device/command query.
- D-061 arrears-only ingest unchanged; this slice is read-only for location.

## File map

| Path | Responsibility |
|------|----------------|
| `backend/src/devices/device-lifecycle.service.ts` (+ spec) | List rows include gated `lastKnownLocation` |
| `backend/src/devices/device-commands.service.ts` (+ spec) | `listForStaff` cursor pagination |
| `backend/src/devices/device-lifecycle.controller.ts` | `GET :id/commands` |
| `backend/src/devices/dto/list-device-commands-query.dto.ts` | `limit` / `cursor` validation |
| `apps/merchant-web/src/open-free-map.ts` (+ spec) | Shared Maps URL helper |
| `apps/merchant-web/src/devices-page.tsx` (+ spec) | List map button |
| `apps/merchant-web/src/device-status-panel.tsx` (+ spec) | Detail map + command history |
| `apps/merchant-web/src/device-command-history.tsx` (+ spec) | Paginated history section |
| `apps/merchant-web/src/i18n.ts` | Labels for map / history / status wording |

---

### Task 1: List API — permission-gated `lastKnownLocation`

**Files:**
- Modify: `backend/src/devices/device-lifecycle.service.ts` (`listDevices`)
- Modify: `backend/src/devices/device-lifecycle.service.spec.ts`

**Interfaces:**
- `listDevices` return items gain `lastKnownLocation: ReturnType<DeviceLocationService['mapLastKnown']> | null`

- [ ] **Step 1: Write failing tests**

Append to `device-lifecycle.service.spec.ts`:

```ts
  it('includes lastKnownLocation on list when OWNER has location.read and coords exist', async () => {
    prisma.device.findMany.mockResolvedValueOnce([
      {
        id: 'd1',
        platform: 'ANDROID',
        status: DeviceLifecycleStatus.ACTIVE,
        lastHeartbeatAt: new Date('2026-11-21T13:00:00.000Z'),
        lastLocationLat: { toString: () => '13.7563' },
        lastLocationLng: { toString: () => '100.5018' },
        lastLocationAccuracyM: 120,
        lastLocationSource: 'NETWORK',
        lastLocationAt: new Date('2026-11-21T12:00:00.000Z'),
        imeiUnit: { imei: '359999999999999' },
        policyState: {
          desiredPresentation: 'LOCK',
          platformState: 'LOCK_TASK',
          policyVersion: 1,
        },
        enrollmentSession: { status: EnrollmentSessionStatus.COMPLETED },
      },
    ]);
    const rows = await service.listDevices(tenantCtx, {});
    expect(rows[0].lastKnownLocation).toEqual({
      lat: 13.7563,
      lng: 100.5018,
      accuracyMeters: 120,
      source: 'NETWORK',
      capturedAt: '2026-11-21T12:00:00.000Z',
    });
  });

  it('omits lastKnownLocation on list for SUPER_ADMIN even when coords exist', async () => {
    prisma.device.findMany.mockResolvedValueOnce([
      {
        id: 'd1',
        platform: 'ANDROID',
        status: DeviceLifecycleStatus.ACTIVE,
        lastHeartbeatAt: null,
        lastLocationLat: { toString: () => '13.7563' },
        lastLocationLng: { toString: () => '100.5018' },
        lastLocationAccuracyM: 50,
        lastLocationSource: 'GPS',
        lastLocationAt: new Date('2026-11-21T12:00:00.000Z'),
        imeiUnit: { imei: '359999999999999' },
        policyState: {
          desiredPresentation: 'NONE',
          platformState: 'NONE',
          policyVersion: 1,
        },
        enrollmentSession: { status: EnrollmentSessionStatus.COMPLETED },
      },
    ]);
    const rows = await service.listDevices(
      { tenantId: 'tenant-a', userId: 'sa', role: PlatformRole.SUPER_ADMIN },
      {},
    );
    expect(rows[0].lastKnownLocation).toBeNull();
  });
```

- [ ] **Step 2: Run tests — expect FAIL**

Run: `cd backend && npx jest src/devices/device-lifecycle.service.spec.ts -t "lastKnownLocation on list" --no-cache`

Expected: FAIL (`lastKnownLocation` undefined)

- [ ] **Step 3: Implement**

In `listDevices` mapping inside `device-lifecycle.service.ts`:

1. Import `hasPermission` from `../common/authz/permissions`.
2. Ensure `findMany` returns the `lastLocation*` fields (they are on `Device` — default select includes them when no `select` is used; verify the existing query has no restrictive `select`).
3. After building each row, set:

```ts
lastKnownLocation: hasPermission(ctx.role, 'devices.location.read')
  ? this.locations.mapLastKnown(device)
  : null,
```

`mapLastKnown` already returns `null` when coords missing. `Number(Decimal)` is fine (same as dashboard).

- [ ] **Step 4: Run tests — expect PASS**

Run: `cd backend && npx jest src/devices/device-lifecycle.service.spec.ts -t "lastKnownLocation on list|lists only tenant" --no-cache`

Expected: PASS

- [ ] **Step 5: Commit (optional — only if user asked)**

```bash
git add backend/src/devices/device-lifecycle.service.ts backend/src/devices/device-lifecycle.service.spec.ts
git commit -m "$(cat <<'EOF'
feat(devices): gate lastKnownLocation on device list by location.read

EOF
)"
```

---

### Task 2: `GET /devices/:id/commands` staff list

**Files:**
- Create: `backend/src/devices/dto/list-device-commands-query.dto.ts`
- Modify: `backend/src/devices/device-commands.service.ts`
- Modify: `backend/src/devices/device-commands.service.spec.ts`
- Modify: `backend/src/devices/device-lifecycle.controller.ts`

**Interfaces:**

```ts
// listForStaff return
{
  items: Array<{
    id: string;
    type: string;
    status: string;
    resultCode: string | null;
    reason: string;
    createdAt: string;
    ackedAt: string | null;
  }>;
  nextCursor: string | null;
}
```

Cursor: `Buffer.from(JSON.stringify({ createdAt: iso, id }), 'utf8').toString('base64url')`.

- [ ] **Step 1: Write failing service tests**

Ensure prisma mock has `deviceCommand: { findMany: jest.fn() }` (add if missing). Append:

```ts
  it('lists commands for tenant device with cursor pagination', async () => {
    prisma.device.findFirst.mockResolvedValueOnce({ id: 'd1', tenantId: 'tenant-a' });
    const t1 = new Date('2026-11-21T14:00:00.000Z');
    const t2 = new Date('2026-11-21T13:00:00.000Z');
    prisma.deviceCommand.findMany.mockResolvedValueOnce([
      {
        id: 'c1',
        type: 'START_PACKAGE_SUSPEND',
        status: 'ACKED_SUCCESS',
        resultCode: 'OK',
        reason: 'overdue',
        createdAt: t1,
        ackedAt: t1,
      },
      {
        id: 'c2',
        type: 'START_LOCK_TASK',
        status: 'ACKED_FAILED',
        resultCode: 'POLICY_DENIED',
        reason: 'test',
        createdAt: t2,
        ackedAt: t2,
      },
    ]);
    const page = await service.listForStaff(
      { tenantId: 'tenant-a', userId: 'u1', role: PlatformRole.MERCHANT_OWNER },
      'd1',
      { limit: 2 },
    );
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toMatchObject({
      type: 'START_PACKAGE_SUSPEND',
      status: 'ACKED_SUCCESS',
      reason: 'overdue',
    });
    expect(page.items[0].createdAt).toBe(t1.toISOString());
    expect(page.nextCursor).toBeTruthy();
  });

  it('404s command list for missing tenant device', async () => {
    prisma.device.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.listForStaff(
        { tenantId: 'tenant-a', userId: 'u1', role: PlatformRole.MERCHANT_OWNER },
        'missing',
        { limit: 20 },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
```

Adapt imports (`NotFoundException`, `PlatformRole`) to match the existing spec file style. If `listForStaff` does not exist yet, TypeScript/Jest fails — that is the intended red.

- [ ] **Step 2: Run — expect FAIL**

Run: `cd backend && npx jest src/devices/device-commands.service.spec.ts -t "lists commands for tenant|404s command list" --no-cache`

Expected: FAIL (`listForStaff` missing)

- [ ] **Step 3: Implement service + DTO + controller**

`list-device-commands-query.dto.ts`:

```ts
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class ListDeviceCommandsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 20;

  @IsOptional()
  @IsString()
  cursor?: string;
}
```

In `DeviceCommandsService`:

```ts
  async listForStaff(
    ctx: TenantContext,
    deviceId: string,
    query: { limit?: number; cursor?: string },
  ) {
    const tenantId = ctx.tenantId;
    if (!tenantId) {
      throw new ForbiddenException('Tenant context required.');
    }
    const device = await this.prisma.device.findFirst({
      where: { id: deviceId, tenantId },
      select: { id: true },
    });
    if (!device) {
      throw new NotFoundException('Device not found.');
    }
    const limit = Math.min(Math.max(query.limit ?? 20, 1), 50);
    let cursorFilter: { createdAt: Date; id: string } | null = null;
    if (query.cursor) {
      try {
        const parsed = JSON.parse(
          Buffer.from(query.cursor, 'base64url').toString('utf8'),
        ) as { createdAt: string; id: string };
        cursorFilter = { createdAt: new Date(parsed.createdAt), id: parsed.id };
      } catch {
        throw new BadRequestException('Invalid cursor.');
      }
    }
    const rows = await this.prisma.deviceCommand.findMany({
      where: {
        tenantId,
        deviceId: device.id,
        ...(cursorFilter
          ? {
              OR: [
                { createdAt: { lt: cursorFilter.createdAt } },
                {
                  createdAt: cursorFilter.createdAt,
                  id: { lt: cursorFilter.id },
                },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: {
        id: true,
        type: true,
        status: true,
        resultCode: true,
        reason: true,
        createdAt: true,
        ackedAt: true,
      },
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];
    const nextCursor =
      hasMore && last
        ? Buffer.from(
            JSON.stringify({
              createdAt: last.createdAt.toISOString(),
              id: last.id,
            }),
            'utf8',
          ).toString('base64url')
        : null;
    return {
      items: page.map((c) => ({
        id: c.id,
        type: c.type,
        status: c.status,
        resultCode: c.resultCode,
        reason: c.reason,
        createdAt: c.createdAt.toISOString(),
        ackedAt: c.ackedAt?.toISOString() ?? null,
      })),
      nextCursor,
    };
  }
```

Add any missing imports (`BadRequestException`, `ForbiddenException`, `NotFoundException`, `TenantContext`). Match how other methods resolve `tenantId` in this service (reuse existing helper if present).

In `device-lifecycle.controller.ts`, **before** generic `:id` routes that could shadow if any — place next to other `:id/...` GETs:

```ts
  @Get(':id/commands')
  @RequirePermissions('devices.command')
  async listCommands(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: ListDeviceCommandsQueryDto,
    @CurrentUser() user: TenantContext,
  ) {
    const data = await this.commands.listForStaff(user, id, query);
    return { data };
  }
```

Import DTO. Ensure `ValidationPipe` already transforms query numbers (project default).

- [ ] **Step 4: Run — expect PASS**

Run: `cd backend && npx jest src/devices/device-commands.service.spec.ts -t "lists commands for tenant|404s command list" --no-cache`

Expected: PASS

- [ ] **Step 5: Commit (optional)**

```bash
git add backend/src/devices/dto/list-device-commands-query.dto.ts \
  backend/src/devices/device-commands.service.ts \
  backend/src/devices/device-commands.service.spec.ts \
  backend/src/devices/device-lifecycle.controller.ts
git commit -m "$(cat <<'EOF'
feat(devices): add paginated staff command history API

EOF
)"
```

---

### Task 3: Shared free-map helper (Merchant Web)

**Files:**
- Create: `apps/merchant-web/src/open-free-map.ts`
- Create: `apps/merchant-web/src/open-free-map.spec.ts`

- [ ] **Step 1: Write failing test**

```ts
import { describe, expect, it } from 'vitest';
import { freeMapUrl } from './open-free-map';

describe('freeMapUrl', () => {
  it('builds a Google Maps query URL without API key', () => {
    expect(freeMapUrl(13.7563, 100.5018)).toBe(
      'https://www.google.com/maps?q=13.7563,100.5018',
    );
  });
});
```

- [ ] **Step 2: Run — expect FAIL**

Run: `cd apps/merchant-web && npx vitest run src/open-free-map.spec.ts`

Expected: FAIL (module missing)

- [ ] **Step 3: Implement**

```ts
export function freeMapUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

export function openFreeMap(lat: number, lng: number): void {
  window.open(freeMapUrl(lat, lng), '_blank', 'noopener,noreferrer');
}
```

- [ ] **Step 4: Run — expect PASS**

Run: `cd apps/merchant-web && npx vitest run src/open-free-map.spec.ts`

Expected: PASS

- [ ] **Step 5: Commit (optional)**

```bash
git add apps/merchant-web/src/open-free-map.ts apps/merchant-web/src/open-free-map.spec.ts
git commit -m "$(cat <<'EOF'
feat(merchant-web): add free Google Maps URL helper

EOF
)"
```

---

### Task 4: Devices list — เปิดแผนที่

**Files:**
- Modify: `apps/merchant-web/src/devices-page.tsx`
- Modify: `apps/merchant-web/src/i18n.ts` (th + en)
- Create or modify: `apps/merchant-web/src/devices-page.spec.tsx` (create if absent)

- [ ] **Step 1: Add i18n keys**

Thai + English in `i18n.ts`:

```ts
'devices.openMap': 'เปิดแผนที่',
'devices.noLocation': 'ไม่มีตำแหน่ง',
// en:
'devices.openMap': 'Open map',
'devices.noLocation': 'No location',
```

Also tighten command status labels used by history (both locales):

```ts
'status.commandStatus.QUEUED': 'รอ',       // en: 'Waiting'
'status.commandStatus.SENT': 'รอ',         // en: 'Waiting'
'status.commandStatus.ACKED_SUCCESS': 'สำเร็จ', // en: 'Succeeded'
'status.commandStatus.ACKED_FAILED': 'ไม่สำเร็จ', // en: 'Failed'
```

- [ ] **Step 2: Write failing list UI test**

If no `devices-page.spec.tsx`, create one mirroring `device-status-panel.spec.tsx` patterns: stub `fetch` for `GET /api/v1/devices` returning one row with `lastKnownLocation` and one without; assert map button text present once; clicking calls `window.open` with Maps URL (spy `window.open`).

```ts
  it('shows open-map only when lastKnownLocation is present', async () => {
    // fetch mock returns two devices; only first has lastKnownLocation
    // expect text เปิดแผนที่ once; ไม่มีตำแหน่ง for second
  });
```

- [ ] **Step 3: Run — expect FAIL**

Run: `cd apps/merchant-web && npx vitest run src/devices-page.spec.tsx`

Expected: FAIL (no map UI yet)

- [ ] **Step 4: Implement list UI**

Extend `DeviceRow`:

```ts
lastKnownLocation?: {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  source: string;
  capturedAt: string;
} | null;
```

In the actions cell:

```tsx
{row.lastKnownLocation ? (
  <button
    type="button"
    onClick={() =>
      openFreeMap(row.lastKnownLocation!.lat, row.lastKnownLocation!.lng)
    }
  >
    {t('devices.openMap')}
  </button>
) : (
  <span>{t('devices.noLocation')}</span>
)}
```

Import `openFreeMap` from `./open-free-map`. Keep existing **เปิด** button. Use `Stack`/`MIP_STACK` if the cell needs spacing per frontend standards.

- [ ] **Step 5: Run — expect PASS**

Run: `cd apps/merchant-web && npx vitest run src/devices-page.spec.tsx`

Expected: PASS

- [ ] **Step 6: Commit (optional)**

```bash
git add apps/merchant-web/src/devices-page.tsx apps/merchant-web/src/devices-page.spec.tsx apps/merchant-web/src/i18n.ts
git commit -m "$(cat <<'EOF'
feat(merchant-web): open free map from devices list

EOF
)"
```

---

### Task 5: Device status — map button + command history panel

**Files:**
- Create: `apps/merchant-web/src/device-command-history.tsx`
- Create: `apps/merchant-web/src/device-command-history.spec.tsx`
- Modify: `apps/merchant-web/src/device-status-panel.tsx`
- Modify: `apps/merchant-web/src/device-status-panel.spec.tsx`
- Modify: `apps/merchant-web/src/i18n.ts`

- [ ] **Step 1: i18n for history section**

```ts
'deviceStatus.openMap': 'เปิดแผนที่',
'deviceStatus.commandHistory': 'ประวัติคำสั่ง',
'deviceStatus.commandHistoryEmpty': 'ยังไม่มีคำสั่ง',
'deviceStatus.commandHistoryFailed': 'โหลดประวัติคำสั่งไม่สำเร็จ',
'deviceStatus.commandHistoryLoadMore': 'โหลดเพิ่ม',
'deviceStatus.showCommandHistory': 'ประวัติคำสั่ง',
// en equivalents
```

- [ ] **Step 2: Failing history component test**

```ts
// device-command-history.spec.tsx
// Mock fetch for GET /api/v1/devices/:id/commands → items with ACKED_SUCCESS, ACKED_FAILED, QUEUED
// Render <DeviceCommandHistory deviceId="..." />
// Assert text contains สำเร็จ, ไม่สำเร็จ, รอ
// Assert device UUID not shown as visible primary label
// Assert command id UUID not in textContent
// Click โหลดเพิ่ม → second fetch includes cursor=
```

- [ ] **Step 3: Run — expect FAIL**

Run: `cd apps/merchant-web && npx vitest run src/device-command-history.spec.tsx`

Expected: FAIL

- [ ] **Step 4: Implement `DeviceCommandHistory`**

```tsx
// Outline — match existing Section / Button / Alert / Stack patterns
export function DeviceCommandHistory({ deviceId }: { deviceId: string }) {
  // state: items[], nextCursor, error, loading, open (or always visible once toggled from parent)
  // load(cursor?: string) → apiRequest<{ items; nextCursor }>(`/api/v1/devices/${deviceId}/commands?limit=20&cursor=...`)
  // append on load-more
  // render: type via displayStatus(t,'command', type); status via displayStatus(t,'commandStatus', status);
  // datetime via formatBangkokDateTime; optional resultCode; reason text OK
  // never print item.id in the row label
}
```

Wire from `DeviceStatusPanel`:

1. When `loc` present, render map button calling `openFreeMap(loc.lat, loc.lng)`.
2. Button `t('deviceStatus.showCommandHistory')` toggles showing `<DeviceCommandHistory deviceId={deviceId} />` below location history (or replace last-command-only view with history section always available after click).
3. Extend status panel test: with location, expect `เปิดแผนที่`; stub `window.open`; click asserts Maps URL. Second fetch for location-history already exists — keep it. When history opened, mock commands response.

Update `device-status-panel.spec.tsx` fetch mock to resolve location-history (404/empty ok) so new map assertions stay stable — match current dual-fetch behavior.

- [ ] **Step 5: Run — expect PASS**

Run: `cd apps/merchant-web && npx vitest run src/device-command-history.spec.tsx src/device-status-panel.spec.tsx`

Expected: PASS

- [ ] **Step 6: Commit (optional)**

```bash
git add apps/merchant-web/src/device-command-history.tsx \
  apps/merchant-web/src/device-command-history.spec.tsx \
  apps/merchant-web/src/device-status-panel.tsx \
  apps/merchant-web/src/device-status-panel.spec.tsx \
  apps/merchant-web/src/i18n.ts
git commit -m "$(cat <<'EOF'
feat(merchant-web): map button and paginated command history on device status

EOF
)"
```

---

### Task 6: Docs touch-up

**Files:**
- Modify: `docs/roadmap/CURRENT-PHASE.md` — one bullet under production readiness / Next noting Merchant Web HB map + command history (lab/read-only; not production DO claim)
- Modify: `docs/project-management/DECISION-LOG.md` — optional short D-xxx only if team wants a decision id; otherwise skip and reference the spec path from CURRENT-PHASE

- [ ] **Step 1: Add CURRENT-PHASE note** (2–3 lines, no overclaim)

- [ ] **Step 2: Commit (optional)**

```bash
git add docs/roadmap/CURRENT-PHASE.md docs/superpowers/specs/2026-12-08-device-hb-map-command-history-design.md docs/superpowers/plans/2026-12-08-device-hb-map-command-history.md
git commit -m "$(cat <<'EOF'
docs: device HB map + command history spec and plan

EOF
)"
```

---

## Spec coverage check

| Spec requirement | Task |
|------------------|------|
| List `lastKnownLocation` gated by `devices.location.read` | 1 |
| Free Google Maps URL (no API) | 3, 4, 5 |
| Map on list + detail | 4, 5 |
| `GET .../commands` cursor pagination + `devices.command` | 2 |
| History only under Device status | 5 |
| สำเร็จ / ไม่สำเร็จ / รอ labels | 4 (i18n), 5 |
| No UUID labels | 5 tests |
| Tenant isolation / 404 | 2 |
| Tests backend + web | 1, 2, 3, 4, 5 |
| Non-goals (embed, new route, list history) | not implemented |

## Placeholder / consistency scan

- Cursor encoding: `base64url` of `{ createdAt, id }` everywhere above.
- Field name: `lastKnownLocation` matches dashboard.
- Helper: `freeMapUrl` / `openFreeMap` only.
- Status enum labels updated in Task 4 i18n for shared `displayStatus(..., 'commandStatus', ...)`.
