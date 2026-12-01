# LINE OA Rich Menu (fixed template) — Design

**Date:** 2026-12-01  
**Status:** Accepted (user-approved in brainstorming)  
**Decision:** D-094  
**Amends:** D-066 (R3-P0 deferred “Full Rich Menu CMS”; this slice is fixed template publish only)

## Problem

Customers must type LINE chat commands (`ยอด`, `จ่าย`, …). Merchants want a persistent image menu on the Official Account chat screen without a full Rich Menu CMS.

## Goals (in scope)

1. Staff with `line.config` publish a **platform-default** Rich Menu to the tenant OA via Messaging API.
2. Fixed **5-button** template; each button sends a **message** text the existing webhook already handles.
3. Default PNG only (no merchant upload).
4. Explicit **Publish / Republish** on Merchant Web LINE Settings.
5. Persist `richMenuId` + `richMenuPublishedAt` on `LineChannelConfig`; UI shows published time / boolean only (no raw menu id in lists).

## Non-goals

- Merchant image upload or custom layouts.
- Postback handlers / per-user menus.
- Unified Inbox / LLM.
- Claiming live OA UI without staging evidence.

## Button map

| Label | Message text |
|-------|----------------|
| ยอด | `ยอด` |
| งวดถัดไป | `งวดถัดไป` |
| ประวัติ | `ประวัติ` |
| จ่าย | `จ่าย` |
| ช่วยเหลือ | `ช่วยเหลือ` |

Layout: **2500×1686** — top row 3 equal cells, bottom row 2 equal cells.  
Asset: `backend/assets/line/rich-menu-default.png`.

## Architecture

```
Merchant Web POST /line/rich-menu/publish
  → LineRichMenuService (line.config, CONNECTED)
  → LineRichMenuPort.create → upload PNG → setDefault
  → persist richMenuId + richMenuPublishedAt

Customer tap
  → LINE message text
  → LineWebhookService (unchanged command handlers)
```

- `LINE_MESSAGING_PROVIDER=sandbox|http` selects sandbox vs HTTP rich-menu adapter (same switch as push).
- Republish: create new → set default → delete previous id.
- Disconnect: clear rich menu fields; best-effort delete on LINE.
- On mid-flight failure: best-effort delete newly created menu; set `lastError`.

## Security

- Authz: `line.config` only.
- Tenant-scoped config; never trust client-supplied `richMenuId` for publish.
- Access token decrypted server-side only; never returned to client.

## Testing

- Template texts match webhook commands.
- Publish / republish / disconnect (mocked port).
- Sandbox adapter (no HTTP).
- Authz + tenant isolation.
- Merchant Web: disabled when disconnected; shows published time after success.
