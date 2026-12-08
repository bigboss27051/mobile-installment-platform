# Auto-Receive Payment (Stripe + Slip Fallback) Design

**Date:** 2026-12-08  
**Status:** Approved — awaiting implementation plan  
**Approach:** **1** — extend existing `PaymentIntent` + Stripe webhook settle; slip upload as alternate settle for `AWAITING_PROVIDER`  
**Related:** D-069 (Stripe PromptPay), D-088 (LINE pay-session), D-095 (Direct shop QR staff confirm)

## Goal

When a customer pays a Stripe PromptPay QR successfully, the platform **auto-receives** the installment (FIFO allocate / ledger / unlock) without staff clicking confirm. If the Stripe webhook does not arrive, the customer can **upload a payment slip via LINE** and the system settles with **simple amount + time-window rules** (no OCR in this slice). Merchant collect keeps **both** Stripe (auto) and Direct shop QR (manual confirm).

## Non-Goals

- Real slip OCR / vendor OCR (deferred; upload + amount/time rules only)
- Auto-verify / slip settle for Direct shop PromptPay QR (D-095 remains staff-confirmed)
- Omise / Opn adapter
- Flutter customer slip upload (LINE LIFF / pay-session only)
- Bank/fintech webhooks to shop accounts
- Replacing staff CASH / TRANSFER collection
- Changing MDM credit Stripe purchase flow beyond shared webhook patterns

## Problem

Today (D-095):

1. Installment Merchant collect uses **direct shop PromptPay QR** and requires staff to press **ยืนยันรับเงินแล้ว**.
2. Stripe PromptPay + webhook settle already exist for intents (D-069) and LINE pay-session (D-088), but installment collect UI no longer offers that rail.
3. Missed or delayed Stripe webhooks leave intents stuck in `AWAITING_PROVIDER` with no customer self-serve proof path.

## Decisions

| ID | Decision |
|----|----------|
| P-1 | Merchant contract collect offers **two rails**: Stripe PromptPay (auto-receive) and Direct shop QR (staff `PROMPTPAY_QR` confirm). Staff chooses. |
| P-2 | Stripe success path: existing signed webhook → same allocate / ledger / unlock as today. Primary auto-receive mechanism. |
| P-3 | Slip fallback applies **only** to installment `PaymentIntent` in `AWAITING_PROVIDER` that are not expired. Not for Direct QR collections. |
| P-4 | Customer uploads slip via **LINE** (`/line-pay` + dedicated **upload slip** menu/action). No Flutter upload in this slice. |
| P-5 | Slip matching: intent still inside **time window**; **no OCR**. Settle **always uses intent.amount** (decimal-safe); any client-supplied amount is ignored for matching. |
| P-6 | On match → **auto-receive immediately** through the **same settle path** as webhook (idempotent). |
| P-7 | Slip available **until** intent is settled or expired — no mandatory wait before upload. |
| P-8 | Add required `PaymentIntent.expiresAt` for installment Stripe intents at create time; reject slip after expiry. |
| P-9 | Idempotency: webhook-first or slip-first settles once. Slip settle uses deterministic `providerEventId` = `slip:<intentId>` (at most one slip settle per intent). Replay / second proof is no-op. |
| P-10 | Persist slip audit on a small `PaymentSlipProof` row (intentId unique, storage key, uploadedAt, lineUserId/session ref) — never log PAN; mask any account digits in UI. |
| P-11 | Rich Menu / LINE messaging: add **เมนูอัปโหลดสลิป** that opens pay-session flow to the slip upload surface for the linked customer. |
| P-12 | Human identifiers only in LINE/Merchant copy (contract number, amount, Thai status). No UUID display (D-073 / D-074). |
| P-13 | If Stripe provider/keys unavailable, Direct QR rail remains usable; Stripe rail returns a clear config/provider error. |
| P-14 | Record decision in DECISION-LOG when implementing (new D-xxx). Does not revoke D-095 for Direct QR. |

## Architecture

```text
Merchant collect
  ├─ Rail A: Stripe PromptPay → PaymentIntent (AWAITING_PROVIDER, expiresAt)
  │            ├─ Stripe webhook SUCCEEDED → settleAllocate (done)
  │            └─ LINE slip upload (amount+time) → settleAllocate (same path)
  └─ Rail B: Direct shop EMV QR → staff POST collections PROMPTPAY_QR (unchanged)
```

Settlement is one shared internal path (existing webhook allocate): FIFO schedule, ledger, notifications, payment-to-unlock. Slip and webhook are alternate **proofs**, not alternate ledgers.

## Components

| Area | Change |
|------|--------|
| Schema | `PaymentIntent.expiresAt`; `PaymentSlipProof` (unique on paymentIntentId) for storage key + audit |
| Payments | Installment Stripe create sets `expiresAt`; slip settle reuses webhook settle under lock + idempotency |
| API | `POST /api/v1/line/pay-sessions/:token/payment-intents/:intentId/slip` (multipart) — session must own customer/contract/intent |
| LINE UI | `/line-pay`: status for awaiting intent + upload slip UI; Rich Menu action for upload slip |
| Merchant Web | Restore Stripe PromptPay on contract collect beside Direct QR + CASH/TRANSFER |
| Storage | Object storage (or existing file port) for slip images; tenant-scoped keys; retention note for PDPA later |

## Data flow

1. Staff (Merchant) or customer (LINE) creates Stripe PromptPay intent for an ACTIVE contract amount ≤ outstanding.
2. Customer pays via bank app scanning Stripe QR.
3. **Happy path:** Stripe webhook verifies signature → maps `providerRef` → settle → `SUCCEEDED`.
4. **Fallback:** Customer opens LINE upload-slip menu / pay page → selects awaiting payment (by contract number) → uploads image.
5. Backend: validate session, intent status, `now < expiresAt`, file type/size → store `PaymentSlipProof` → settle with `providerEventId=slip:<intentId>` using intent.amount.
6. If webhook arrives after slip (or reverse): second path sees non-`AWAITING_PROVIDER` / existing transaction → idempotent success response without double allocate.

## Error handling

| Case | Behavior |
|------|----------|
| Intent not `AWAITING_PROVIDER` | `INTENT_NOT_AWAITING` — no settle |
| Past `expiresAt` | `INTENT_EXPIRED` |
| Client sends amount (ignored) | No `AMOUNT_MISMATCH` in v1 — amount always taken from intent |
| Invalid/oversized file | `400` validation |
| Storage fails after validate | Do not mark SUCCEEDED |
| Duplicate slip / late webhook | Idempotent no-op; already SUCCEEDED snapshot |
| Stripe rail without provider | Clear error; Direct QR still available |
| Direct QR + slip | Not supported this slice — staff confirm only |

## Testing

Mandatory:

- Unit: expiry window; reject wrong status; settle uses intent.amount; slip/webhook idempotency orderings
- Integration: LINE session slip → FIFO / ledger / unlock parity with webhook
- Tenant isolation on slip endpoint (other tenant session/intent → 404/403)
- Authz: expired/consumed pay-session rejected
- Merchant UI: both rails present; Direct QR still staff confirm
- Regression: `PROMPTPAY_QR` collection (D-095) still passes
- No float currency; no UUID in customer/staff-facing strings

## Open follow-ups (out of slice)

- Slip OCR vendor behind adapter when credentials exist
- Optional staff review queue if fraud rate rises
- Flutter slip upload
- Auto-verify for Direct shop QR (bank API) if ever required

## Success criteria

- Stripe webhook alone completes receive without staff confirm.
- Missed webhook + valid LINE slip within window completes the same receive once.
- Direct shop QR path unchanged (manual confirm).
- Tests above green; decision logged.
