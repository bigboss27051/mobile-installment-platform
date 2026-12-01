# LINE LIFF Pay (Pay-session token) — Design

**Date:** 2026-12-01  
**Status:** Accepted (user-approved 2026-12-01); implementation plan ready  
**Amends:** D-066 (R3-P0 LINE was read-only + notify only; this slice adds customer pay entry via LIFF)  
**Non-claim:** Sandbox / staging LINE + existing PromptPay adapters only. Not production LINE, Omise certification, or financing-lock clearance.

## Problem

Customers should pay installments without installing the Flutter app or enabling Developer Mode on the financed device. MIP LAB / DPC remains Device Owner only. LINE already links customers and answers balance questions; pay was explicitly out of R3-P0.

## Goals (in scope)

1. Customer with an **ACTIVE** `LineCustomerLink` sends `PAY` / `จ่าย` (optional `PAY C000001`) in the shop LINE OA.
2. Backend creates a short-lived **pay session** (raw token once; **hash** stored).
3. Reply includes a **LIFF (or HTTPS) URL** with the raw token.
4. LIFF page lets the customer choose **next unpaid installment** or **full outstanding balance**, then creates a PromptPay intent via existing payments path and shows QR / hosted instructions.
5. Settlement remains **provider webhook → allocate → payment-to-unlock → LINE payment confirmation** (unchanged).
6. Flutter customer pay and Merchant Web PromptPay **remain** as-is.

## Non-goals

- LINE Login / ID token verification inside LIFF (deferred; identity is pay-session + prior LINK).
- Reminder-message pay button (deferred).
- Changing or removing Flutter pay UI.
- Marking paid from LINE chat without a verified payment webhook.
- Unified Inbox / Rich Menu CMS / LLM.
- Production LINE claims without live credentials + consent evidence.

## Decisions locked in brainstorm

| Topic | Choice |
|-------|--------|
| UX surface | LIFF-style pay page (not QR-only in chat) |
| Identity gate | Must `LINK` first |
| Flutter | Keep existing pay |
| Amount | Customer chooses NEXT or OUTSTANDING |
| Entry | Text command `PAY` / `จ่าย` |
| Auth to LIFF APIs | Opaque pay-session token (Approach A) |

## Architecture

```
LINE text PAY
  → LineWebhookService (signature + idempotency existing)
  → require ACTIVE LineCustomerLink
  → LinePaySessionService.create (hash token, TTL)
  → reply with LIFF URL ?session=<rawToken>

LIFF (merchant-web route e.g. /line-pay)
  → GET /api/v1/line/pay-sessions/:token
  → show contractNumber + amount choices (server-computed)
  → POST /api/v1/line/pay-sessions/:token/payment-intents
       { contractId, amountChoice: NEXT | OUTSTANDING }
       + Idempotency-Key
  → PaymentsService customer-scoped create intent (reuse)
  → render qrPayload

Payment provider webhook SUCCEEDED
  → existing allocate + unlock + LineNotify PAYMENT_CONFIRMATION
```

- New pieces live under `backend/src/line/` (session + public pay controller) calling portal/payments helpers; **no schedule math duplicated** beyond existing `LineInstallmentQueryService` / `remainingBalance`.
- Front: thin public route in `apps/merchant-web` (no staff JWT). Env `LINE_PAY_LIFF_BASE_URL` (e.g. `https://dev.mb-pay.net/line-pay`).

## Data model

`line_pay_sessions`:

| Column | Notes |
|--------|--------|
| id | UUID PK |
| tenant_id, customer_id | FK; tenant isolation |
| line_user_id | From verified webhook context at creation |
| token_hash | Globally unique (SHA-256 of raw token) |
| expires_at | Default **15 minutes** |
| consumed_at | Set when payment intent successfully created |
| preferred_contract_id | Nullable UUID if PAY included contract number |
| created_at | |

Indexes: unique `token_hash`; `(tenant_id, customer_id)` for listing/debug.

## API

### Webhook commands (extend existing)

| Input | Behavior |
|-------|----------|
| `PAY` / `จ่าย` | If unlinked → same link hint as today. If one payable contract → create session + LIFF URL. If multiple → ask `PAY C000001` (same disambiguation style as BALANCE). |
| `PAY C000001` | Resolve contract by **contract number** (never display UUID); must belong to linked customer. |

Reply copy uses contract number + Thai labels only (D-073 / D-074).

### Public pay-session endpoints

Auth: raw token in path (or `Authorization: Bearer <token>`). No customer JWT.

1. `GET /api/v1/line/pay-sessions/:token`  
   - 404 if missing/unknown token; 410 if expired.  
   - **GET stays allowed until `expires_at` even after `consumed_at`** so the customer can still see contract labels; creating another intent after consume is blocked (except idempotent replay).  
   - Body `data`: merchant display name, contracts array with `contractId` (API), `contractNumber`, `statusLabel`, `nextDueAmount`, `nextDueDate`, `outstandingBalance`, `currency`.  
   - Amounts are strings decimal-safe.

2. `POST /api/v1/line/pay-sessions/:token/payment-intents`  
   - Headers: `Idempotency-Key` required.  
   - Body: `{ contractId, amountChoice: "NEXT" | "OUTSTANDING" }`.  
   - Server loads schedule; computes amount; rejects if choice amount is zero / no unpaid next.  
   - Creates intent with existing gateway port; returns intent status + `qrPayload` (same shape as customer portal).  
   - Marks session `consumed_at` on first success. Same `Idempotency-Key` replay returns the same intent. A **new** key after consume → 409.

Rate-limit both endpoints per token / IP (Nest throttler), aligned with auth OTP style.

## LIFF / UI

- Route: public `/line-pay` in merchant-web (query `session=`).
- Screens: load error (expired) → amount choice → QR pending copy (“ไม่ถือว่าจ่ายจนกว่าผู้ให้บริการยืนยัน”).
- Never show UUID; show `C######` and Thai status.
- Visual: keep existing MIP merchant tokens lightly; page is customer-facing and minimal (one job: pay).

## Security

- Enrollment/link rules unchanged; pay session is not an enrollment secret.
- Hash tokens at rest; TTL 15m; tenant + customer scope on every read.
- Never trust client-supplied money amounts.
- Webhook signature verification remains mandatory before creating sessions.
- No PAN/CVV; PromptPay QR only via gateway payload.

## Testing (mandatory)

- Unit: token hash/TTL/consume; NEXT vs OUTSTANDING decimal amounts; contract-number resolution; unlinked PAY denied.
- Tenant isolation: session from tenant A cannot read/pay tenant B.
- Idempotency: double POST same key → one intent.
- Webhook: PAY reply contains base URL; does not settle payment.
- Integration: create intent through pay-session uses same ledger path as customer JWT intent (shared service method).

## Decision log follow-up

On implementation merge, add **D-086**: LINE LIFF pay via hashed pay-session token after ACTIVE link; amountChoice NEXT|OUTSTANDING; amends D-066 non-goal “no pay-from-LINE” for this narrow LIFF path only (still no mark-paid from chat).

## Open ops dependency

Human must register LIFF (or HTTPS) endpoint URL in LINE Developers to match `LINE_PAY_LIFF_BASE_URL`. Until credentials exist, feature is lab/sandbox-testable with plain HTTPS page opened from the reply link.
