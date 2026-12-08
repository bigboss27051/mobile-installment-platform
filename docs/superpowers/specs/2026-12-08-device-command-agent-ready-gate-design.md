# Device Command Agent-Ready Gate Design

**Date:** 2026-12-08  
**Status:** Implemented  
**Scope choice:** User approved **B** — Backend reject + Merchant UI disable  
**Approach:** **1** — Reject when `agentTokenHash` is null **or** lifecycle status is not command-ready (`ENROLLED` / `ACTIVE` only)

## Goal

Stop staff from enqueueing Android device commands that the DPC can never poll after recovery/unenroll cleared the agent token. Merchant Web must show a clear “re-enroll first” state instead of a stuck `QUEUED` command and a pad UI of `HB=fail; polled 0 command(s)`.

## Non-Goals

- Re-enrolling or wiping the current staging Pad (`23043RP34G`)
- Changing DPC heartbeat/poll UX or TLS/lab networking
- Requiring a fresh heartbeat before enqueue (offline queue remains allowed when agent token exists)
- Exposing raw `agentToken` / hash to the merchant client
- iOS MDM command path changes

## Problem (evidence)

On staging (`api-dev.mb-pay.net`), after `RECOVERY UNENROLL`:

1. `devices.agent_token_hash` → `null`, status → `UNENROLLED`
2. DPC still holds a stale local token → agent heartbeat/poll → `403 DEVICE_AGENT_TOKEN_INVALID` → `HB=fail`
3. Merchant can still `POST …/commands` → rows sit `QUEUED` forever

Recovery already expires open commands on unenroll; the gap is **new** enqueue after the token is gone.

## Decisions

| ID | Decision |
|----|----------|
| G-1 | `enqueue` requires `agentTokenHash` present (trimmed non-empty) |
| G-2 | `enqueue` requires `status ∈ { ENROLLED, ACTIVE }` — reject `PENDING_ENROLL` and `UNENROLLED` |
| G-3 | Failure uses `ConflictException` with message/code `DEVICE_AGENT_NOT_READY` (same pattern as existing `COMMAND_*` conflicts) |
| G-4 | GET device dashboard adds boolean `agentReady` = G-1 ∧ G-2 (never return the token) |
| G-5 | Merchant `DeviceCommandPanel` receives readiness from parent dashboard; when not ready, disable submit controls and show bilingual alert to re-enroll / check-in |
| G-6 | If API is called anyway, map `DEVICE_AGENT_NOT_READY` to the same user-facing copy |

## Ready rule

```
agentReady =
  Boolean(device.agentTokenHash?.trim()) &&
  (device.status === ENROLLED || device.status === ACTIVE)
```

Commands remain allowed when the device is temporarily offline, as long as `agentReady` is true.

## Backend

| File | Change |
|------|--------|
| `backend/src/devices/device-commands.service.ts` | After tenant device load / platform check: enforce G-1/G-2; throw `ConflictException('DEVICE_AGENT_NOT_READY')` |
| `backend/src/devices/device-commands.service.spec.ts` | Cases: reject `UNENROLLED`, reject null token, reject `PENDING_ENROLL`, allow `ACTIVE`+token, allow `ENROLLED`+token |
| `backend/src/devices/device-lifecycle.service.ts` | Include `agentReady` on `getDashboard` (and list row if already returning status — optional consistency; **required** on dashboard used by command panel) |
| Lifecycle unit/integration specs | Assert `agentReady` true/false shapes |

## Merchant Web

| File | Change |
|------|--------|
| `apps/merchant-web/src/device-status-panel.tsx` | Extend `DeviceDashboard` with `agentReady: boolean`; pass into `DeviceCommandPanel` |
| `apps/merchant-web/src/device-command-panel.tsx` | Props: `agentReady?: boolean` (default treat missing as true only if we cannot know — prefer **required** from parent once dashboard loaded). Disable form + show Alert when `agentReady === false` |
| `apps/merchant-web/src/i18n.ts` | TH/EN keys for not-ready message |
| `device-command-panel.spec.tsx` / `device-status-panel.spec.tsx` | Cover disabled UI and `agentReady` wiring |

Copy intent (exact strings in i18n):

- TH: เครื่องยังไม่พร้อมรับคำสั่ง — ต้อง enroll / check-in ใหม่ก่อน (ไม่มี agent token)
- EN: Device is not ready for commands — re-enroll / check-in first (no agent session)

## Out of scope follow-ups

- Cancel the existing staging `QUEUED` row manually or via ops script
- DPC: surface HTTP status on poller UI (`403` vs network)
- Block recovery UI from being confused with command UI (already separate panel)

## Test plan

1. Unit: enqueue rejects UNENROLLED / PENDING_ENROLL / missing token; accepts ACTIVE+token
2. Unit: dashboard `agentReady` reflects token+status
3. Merchant vitest: panel disabled when `agentReady={false}`; still posts when true
4. Manual on staging after deploy: UNENROLLED device shows alert and POST returns conflict; after successful check-in, commands work again

## Success criteria

- Staff cannot create new stuck `QUEUED` commands after unenroll
- Merchant UI explains the fix path without showing UUIDs or tokens
- Existing happy-path lock/restrict enqueue for ACTIVE devices unchanged
