# Return-to-Stock (รับคืนเข้าสต็อก) Design

**Date:** 2026-12-08  
**Status:** Accepted — implemented (D-101)  
**Scope choice:** User approved **ทั้งปิดสัญญา + ยึดคืน** in one phase  
**Approach:** **B** — dedicated use-case «รับคืนเข้าสต็อก» (not overload `RELEASE` / `CONTRACT_CLOSE`)  
**Debt accounting:** Deferred — no ledger write-off in this phase; staff reason text is the audit trail for outstanding balance at close

## Goal

Let merchant staff take a sold device back into inventory so it can be sold under a **new** contract: close the old `ACTIVE` contract (`PAYOFF` or `REPOSSESS`), end device management binding, and move the IMEI unit `SOLD` → `AVAILABLE` in one audited transaction. Physical Device Owner removal remains a **wipe on the device** (no remote wipe).

## Non-Goals

- Full collections write-off / residual debt ledger product
- Auto-close contract when the last schedule item becomes `PAID` (may follow later)
- Changing behavior of existing recovery types `RELEASE`, `UNENROLL`, `CONTRACT_CLOSE`, `REENROLL`, `REPLACE`
- Remote wipe / FRP bypass / clearing Google accounts
- iOS-specific restock path beyond shared contract + inventory rules
- Refunding MDM credits on return (existing commit stays; new enroll reserves anew)

## Problem

Today:

1. `RELEASE` / `UNENROLL` / `CONTRACT_CLOSE` unenroll the device and unbind, but leave the contract `ACTIVE` and IMEI `SOLD`.
2. New applications require an `AVAILABLE` IMEI to reserve — so the same unit cannot enter a new sale.
3. Product journey J7 describes `CLOSED` after settlement, but contracts lack `closedAt` / close reason and no staff API closes + restocks.

## Decisions

| ID | Decision |
|----|----------|
| R-1 | New staff use-case and API on **contracts**, not a new `DeviceRecoveryType` as the primary path |
| R-2 | Endpoint: `POST /api/v1/contracts/:id/return-to-stock` |
| R-3 | Body: `{ "reasonKind": "PAYOFF" \| "REPOSSESS", "reason": string }` — `reason` trimmed non-empty |
| R-4 | Require `Idempotency-Key`; replay returns the same closed contract snapshot when key + payload match |
| R-5 | Auth: JWT staff with **both** `contracts.activate` and `devices.enroll` (STAFF/OWNER already have both; no new permission enum in v1) |
| R-6 | Branch scope (D-096): STAFF only if they may access the contract’s IMEI branch |
| R-7 | Single DB transaction: close contract → device shared cleanup (if any device row for that IMEI/binding) → unbind → IMEI `AVAILABLE` + `StockMovement` `RETURN` |
| R-8 | Schema: add `Contract.closedAt`, `Contract.closeReasonKind` (`PAYOFF` \| `REPOSSESS`), `Contract.closeReason` (text), `Contract.closeActorUserId`, `Contract.returnToStockIdempotencyKey` (unique per tenant, nullable); enum `StockMovementType.RETURN`; enum `ContractCloseReasonKind` |
| R-9 | Do **not** require outstanding balance = 0 for either kind in this phase |
| R-10 | Do **not** create write-off ledger entries in this phase |
| R-11 | Existing recovery `RELEASE` / `CONTRACT_CLOSE` stay as device-only; Merchant copy points staff to «รับคืนเข้าสต็อก» when they need inventory free |
| R-12 | No remote wipe; UI must warn that factory reset / FRP SOP still applies before new QR enroll |
| R-13 | Never display UUIDs in Merchant UI — show contract number, IMEI/serial, Thai status labels (D-073/D-074) |
| R-14 | Human identifiers only in audits’ staff-visible reasons; store actor user id in DB |

## Flow

```text
Staff opens ACTIVE contract (or linked device) → «รับคืนเข้าสต็อก»
  → reasonKind PAYOFF | REPOSSESS + reason
  → POST /contracts/:id/return-to-stock
  → Transaction:
       1. Assert ACTIVE, IMEI SOLD, tenant + branch OK
       2. Contract → CLOSED + closedAt + close fields
       3. Find device(s) bound / linked to this contract+IMEI:
          shared cleanup (sessions cancel, commands expire, agentToken null,
          policy NONE, location purge, lock approvals cancel)
          ACTIVE binding → UNBOUND
          device status → UNENROLLED
       4. ImeiUnit SOLD → AVAILABLE + StockMovement RETURN
       5. Audit event(s) for contract close + inventory return
  → Staff wipe device on-hardware → new apply/approve/contract/enroll
```

## API

### `POST /api/v1/contracts/:id/return-to-stock`

| Item | Detail |
|------|--------|
| Auth | JWT + `contracts.activate` + `devices.enroll` |
| Headers | `Idempotency-Key` required |
| Body | `reasonKind`, `reason` |
| 200 | `{ data: { contractNumber, status: "CLOSED", closedAt, closeReasonKind, imeiStatus: "AVAILABLE", deviceStatus? } }` — human fields; ids only where API needs them |
| 404 | Contract not in tenant / not found |
| 403 | Branch denied |
| 409 | `CONTRACT_NOT_ACTIVE`, `CONTRACT_ALREADY_CLOSED`, `IMEI_NOT_SOLD`, `IMEI_STATUS_CONFLICT`, `RETURN_REASON_REQUIRED` (empty reason), idempotency payload mismatch |

Idempotent replay: store `return_to_stock_idempotency_key` (unique per tenant) on the contract when first closed via this API; same key + matching kind/reason → return prior success payload without double stock movement. Different payload with same key → 409.

## Data model

### Contract

- `closed_at timestamptz null`
- `close_reason_kind` enum null (`PAYOFF`, `REPOSSESS`)
- `close_reason` text null
- `close_actor_user_id` uuid null FK users
- `return_to_stock_idempotency_key` text null; `@@unique([tenantId, returnToStockIdempotencyKey])` (Postgres treats multiple NULLs as distinct)

`CANCELLED` remains the pre-activation cancel path (`cancelledAt`); do not conflate with `CLOSED`.

### Inventory

- `StockMovementType.RETURN` — from `SOLD` to `AVAILABLE`
- Movement reason references contract number (not UUID in staff UI)

### Device

- Reuse `DeviceRecoveryService` shared cleanup helpers (extract if needed) so return-to-stock matches unenroll cleanup semantics
- Prefer locating the device via `DeviceContractBinding` for this contract (`ACTIVE` then any latest) and/or `device.imeiUnitId`

## Merchant Web

- Primary: contract detail — button «รับคืนเข้าสต็อก»
- Optional secondary: device status when an `ACTIVE` binding exists — same API
- Form: kind select (ปิดผ่อน / ยึดคืน) + reason + confirm
- Success: show closed + stock ว่าง; alert that remote wipe does not run
- i18n TH/EN; map API conflict codes

## Error / edge cases

| Case | Behavior |
|------|----------|
| Already `CLOSED` | 409 `CONTRACT_ALREADY_CLOSED` |
| `DRAFT` / `CANCELLED` | 409 `CONTRACT_NOT_ACTIVE` |
| IMEI not `SOLD` | 409 |
| No device row yet (never enrolled) | Still close contract + return IMEI; device steps no-op |
| Open enrollment session | Cancelled by shared cleanup |
| Concurrent return | Transaction + idempotency; one stock transition wins |

## Testing (mandatory)

- Unit: PAYOFF and REPOSSESS close + RETURN movement + device UNENROLLED when present
- Unit: tenant isolation; wrong branch STAFF denied
- Unit: `RELEASE` recovery still leaves IMEI `SOLD`
- Unit: after return, `inventory.reserve` / application submit can use the same IMEI
- Unit: idempotent double POST
- Integration/validation: empty reason rejected; non-ACTIVE rejected
- No float money asserts; decimal-safe where balances are read for display only

## Decision log follow-up

After implement: record ADR in `docs/project-management/DECISION-LOG.md` (return-to-stock use-case; `RELEASE` ≠ restock).

## Open follow-ups (explicitly later)

1. Auto `CLOSED` when outstanding hits zero after payment allocate  
2. Write-off / residual debt product for `REPOSSESS`  
3. Whether `PAYOFF` should eventually require outstanding = 0  
4. Optional deprecate staff use of `CONTRACT_CLOSE` recovery in favor of this API for payoff messaging  
