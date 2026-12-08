# Device Heartbeat Map + Command History — Design

**Date:** 2026-12-08  
**Status:** Approved — implementation plan `docs/superpowers/plans/2026-12-08-device-hb-map-command-history.md`  
**Depends on:** Phase 3d heartbeat dashboard, Phase 3g soft location (D-061), Merchant Web `DeviceStatusPanel` / `DevicesPage`, `devices.command` + `devices.location.read`

## Goal

Let merchant staff open the **latest soft location on a free external map** from the devices list and device status panel, and browse **paginated device command history** with clear สำเร็จ / ไม่สำเร็จ / รอ outcomes under device status.

## Non-goals

- Embedded maps, Google Maps Platform API keys, or paid map tiles
- Continuous tracking or location while desired policy is `NONE` (D-061 unchanged)
- Separate app route for command history
- Command history link on the devices list rows
- Showing raw command UUIDs as staff-facing labels (D-073 / D-074)
- iOS / agent / DPC changes
- Changing enqueue, ack, or restrictive-command authz rules

## Decisions (brainstorm)

| ID | Decision |
|----|----------|
| HB-001 | Surfaces: devices **list** + **Device status** for map; command history **only** from Device status |
| HB-002 | Map = free external Google Maps URL `https://www.google.com/maps?q={lat},{lng}` in a new tab (`rel=noopener`) — no Maps API |
| HB-003 | Command history = in-panel paginated list (load-more / cursor), not a new Merchant Web route |
| HB-004 | Approach: thin UI + extend list payload + new `GET .../commands` (Approach 1) |
| HB-005 | Location on list only when caller has `devices.location.read` and last-known coords exist; else `null` / hide map button |
| HB-006 | Commands list requires `devices.command`; tenant + device scoped |

## Architecture

```
DevicesPage (list)
  ├─ lastKnownLocation? → "เปิดแผนที่" → Google Maps (client)
  └─ "เปิด" → DeviceStatusPanel
        ├─ lastKnownLocation → "เปิดแผนที่"
        ├─ lastCommand (existing summary)
        └─ "ประวัติคำสั่ง" → GET /devices/:id/commands (cursor pages)
```

No schema migration. Reuse `Device.lastLocation*` and `DeviceCommand` rows.

## Authz

| Permission | Use |
|------------|-----|
| `devices.location.read` | Include `lastKnownLocation` on list; existing location-history / dashboard location fields |
| `devices.command` | `GET /devices/:id/commands`; existing enqueue |

Staff without location permission see no map button and `lastKnownLocation: null` on list. History UI: show **ประวัติคำสั่ง** to roles that can enqueue today; on `403` from the list endpoint, show an Alert in the history section only (do not guess permissions client-side beyond existing nav patterns).

## API (`/api/v1`)

### Extend `GET /devices`

Add optional field (existing fields unchanged):

```ts
lastKnownLocation: {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  source: string;
  capturedAt: string; // ISO
} | null
```

- `null` when: no last coords, or caller lacks `devices.location.read`
- Same shape as dashboard `lastKnownLocation` via existing `DeviceLocationService.mapLastKnown`

### New `GET /devices/:id/commands`

| Query | Default | Notes |
|-------|---------|-------|
| `limit` | `20` | Max `50` |
| `cursor` | omit | Opaque base64/url-safe token encoding `{ createdAt, id }` of the last item on the previous page |

**Authz:** `devices.command`  
**404** if device not in tenant  
**200 body:**

```ts
{
  items: Array<{
    id: string; // for React keys / cursor only — never display as label
    type: string;
    status: string; // DeviceCommandStatus: QUEUED | SENT | ACKED_SUCCESS | ACKED_FAILED (map any other to raw + generic label)
    resultCode: string | null;
    reason: string;
    createdAt: string;
    ackedAt: string | null;
  }>;
  nextCursor: string | null;
}
```

Order: `createdAt desc`, then `id desc`.

## Merchant Web UI

### Devices list (`devices-page.tsx`)

- New row action **เปิดแผนที่** when `lastKnownLocation` is non-null; opens Google Maps URL.
- When null: no map button (optional muted “ไม่มีตำแหน่ง” copy — preferred for clarity).
- Existing **เปิด** unchanged.

### Device status (`device-status-panel.tsx`)

- Beside last-known location text: **เปิดแผนที่** when coords exist.
- Button **ประวัติคำสั่ง** expands/shows a Section that fetches paginated commands.
- Each row: Thai/EN status via i18n — `ACKED_SUCCESS` → สำเร็จ, `ACKED_FAILED` → ไม่สำเร็จ, `QUEUED`/`SENT` → รอ; show command type label + optional `resultCode` + Bangkok datetime.
- **โหลดเพิ่ม** when `nextCursor` present.
- Empty: empty-state copy, not an error Alert.
- Do not render command UUID as visible text.

### Shared helper

Small `openFreeMap(lat, lng)` (or inline URL builder) used by list + status — single place for the free Maps query URL.

## Errors

| Case | Behavior |
|------|----------|
| No location / no permission | Hide map control; detail keeps existing “ยังไม่มี” |
| Commands 403/404/network | Alert on history section only; status/map still usable |
| Empty command list | Empty state under history |

## Tests

**Backend**

- List: with `devices.location.read` + coords → location present; without permission → `null` even if DB has coords (tenant isolation + authz).
- Commands list: tenant isolation (other tenant device → 404); requires `devices.command`; pagination `nextCursor` / second page; status fields returned.

**Merchant Web**

- Map button renders and `href`/`window.open` target includes lat,lng when location present; absent when null.
- History rows map statuses to สำเร็จ / ไม่สำเร็จ / รอ; load-more requests with cursor.
- No UUID shown as the primary label in history rows.

## Out of scope reminders

Arrears-only location policy (D-061) stays server-side on ingest. This feature only **reads** last-known / history already allowed for staff.
