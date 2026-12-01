# Stripe Embedded Checkout (Card) Design

**Date:** 2026-12-01  
**Status:** Approved — implementation plan `docs/superpowers/plans/2026-12-01-stripe-embedded-checkout.md`  
**Parent:** Production readiness / payments (D-069 PromptPay remains primary Thailand path)  
**Non-claim:** Shipping card Checkout ≠ Omise certification, financing lock clearance, or PromptPay replacement

## Goal

Add **Stripe Embedded Checkout Form** (`ui_mode: "form"`, Dahlia) as a **second collect method** in Merchant Web contract collect-payment, alongside existing PromptPay. Successful card payment must **settle the contract** the same way PromptPay does (FIFO allocate + ledger).

## Decisions

| ID | Decision |
|----|----------|
| Placement | Merchant Web collect-payment dialog (not standalone lab page, not Flutter) |
| UX | Method choice: **PromptPay \| Card** (side by side) |
| Fulfillment | Full: mark intent succeeded → FIFO allocate → installment ledger (reuse existing path) |
| Architecture | **Parallel Checkout path** — do not widen `PaymentGatewayPort` PromptPay surface in this slice |
| Mode | `payment` (one-time installment collection). Do **not** send `payment_method_collection` |
| Line items | Dynamic from collect amount via `price_data` (THB), not Dashboard `price_...` placeholders |
| Env names | Keep `STRIPE_PRIVATE_KEY` / `STRIPE_PUBLIC_KEY` / `STRIPE_WEBHOOK_SECRET` (no rename to sample `STRIPE_SECRET_KEY`) |
| API version | Server Stripe SDK with `apiVersion: '2026-03-25.dahlia'` (or later) for Checkout Form |
| Client | Load `https://js.stripe.com/dahlia/stripe.js`; `initCheckoutFormSdk` + mount `#checkout-form` |
| Auth | Same JWT + tenant/branch rules as `POST .../payment-intents` |
| Webhook | Extend existing `POST /api/v1/webhooks/payments/stripe` for `checkout.session.completed` |

## Non-Goals

- Replacing PromptPay or changing default `PAYMENT_PROVIDER` semantics for QR
- Subscription billing / recurring Checkout `mode: "subscription"`
- Omise/Opn adapter work
- Customer Flutter card UI
- Refactoring `PaymentGatewayPort` into a generic multi-rail port (defer)
- Claiming live card readiness without test keys + webhook proof

## Architecture

```text
Merchant Web collect dialog
    │ choose PromptPay ──► existing POST /contracts/:id/payment-intents
    │ choose Card ───────► POST /contracts/:id/checkout-sessions
    │                         │
    │                         ▼
    │                   Stripe Checkout Session (ui_mode=form)
    │                         │ returns { client_secret, intentId, ... }
    │                         ▼
    │                   initCheckoutFormSdk → mount → confirm
    │
Stripe webhook /webhooks/payments/stripe
    ├─ payment_intent.* (existing PromptPay)
    └─ checkout.session.completed → map to local payment intent → allocateFifo
```

## Components

| Unit | Responsibility |
|------|----------------|
| `PaymentsService.createCheckoutSession` | Validate contract/amount/idempotency; create local payment intent row; call `stripe.checkout.sessions.create`; store provider session id / client_secret refs |
| `PaymentsController` | `POST contracts/:id/checkout-sessions` (+ Idempotency-Key), JWT |
| Stripe client factory | Shared or checkout-specific `new Stripe(STRIPE_PRIVATE_KEY, { apiVersion: '2026-03-25.dahlia' })` without breaking PromptPay adapter until versions are unified carefully |
| Webhook handler | Verify signature; on `checkout.session.completed` with paid status, settle like PromptPay success path |
| Merchant Web collect UI | Method toggle; card branch loads Dahlia Stripe.js, appearance from Checkout Studio, confirm handler |
| `STRIPE_INTEGRATION_TODO.md` | Remaining setup (keys, Price/products if any, test cards, webhook events) |

## Checkout Session parameters

### fixed_by_ui (authoritative)

| Parameter | Value |
|-----------|-------|
| `ui_mode` | `form` |
| `billing_address_collection` | `auto` |
| `phone_number_collection` | `{ enabled: false }` |
| `automatic_tax` | `{ enabled: false }` |
| `submit_type` | `auto` |
| `tax_id_collection` | `{ enabled: true, required: "never" }` |
| `saved_payment_method_options` | `{ payment_method_save: "enabled" }` |
| `integration_identifier` | `custom_embedded_web_0001` |

### sample_only / product rules

| Parameter | Decision |
|-----------|----------|
| `mode` | `"payment"` (installment collection) |
| `payment_method_collection` | **Omit** (only valid for subscription mode per Stripe + task rule 8) |
| `line_items` | Build from request amount: `price_data` currency `thb`, unit amount in satang, quantity 1; product name human-readable (contract number, never UUID in UI) |

Response JSON must include `client_secret` for Embedded Form (not a redirect URL).

## Data & idempotency

- Reuse payment-intent (or equivalent) persistence + `Idempotency-Key` header pattern from PromptPay create.
- Store Stripe Checkout Session id as `providerRef` (or adjacent field if schema requires).
- Webhook maps session → local intent via metadata (`tenantId`, `intentId`, `contractId`) and/or `providerRef`.
- Duplicate `checkout.session.completed` must not double-allocate.

## Client appearance (Checkout Studio)

```json
{
  "theme": "stripe",
  "labels": "auto",
  "inputs": "spaced",
  "variables": {
    "borderRadius": "4px",
    "colorBackground": "#ffffff",
    "colorDanger": "#df1b41",
    "colorPrimary": "#0570de",
    "colorSuccess": "#00c853",
    "colorText": "#30313d",
    "fontFamily": "default",
    "fontSizeBase": "16px",
    "spacingUnit": "4px"
  }
}
```

Publishable key: expose to Merchant Web via existing pattern (`STRIPE_PUBLIC_KEY` server-injected or Vite `VITE_` only if the project already uses public env for browser — prefer matching current merchant-web config conventions; do not invent a second secret name).

## Error handling

| Case | Behavior |
|------|----------|
| Missing Stripe keys / provider not stripe | Clear 4xx; UI message; no session |
| Invalid amount / inactive contract | Same validation as PromptPay create |
| Confirm failure in iframe | Log + UI error; contract unchanged |
| Bad webhook signature | 400; no fulfill |
| Ignorable / unpaid session events | No allocate |

## Testing (mandatory)

- Unit/integration: create checkout session tenant isolation + authz
- Idempotency: same Idempotency-Key returns same session/intent
- Webhook: `checkout.session.completed` allocates FIFO once; replay is no-op
- Merchant Web: method toggle; card path requests client_secret and mounts form (component/integration level as practical)
- Do not skip financial or isolation tests

## Security / compliance notes

- Webhook signature verification mandatory
- Never unlock devices from unverified payment events
- No PAN/CVV in logs; Stripe-hosted iframe holds card data
- Human identifiers only in staff UI (contract number), UUIDs only in API paths/DB

## Out of scope follow-ups (document in TODO)

- Optional Dashboard Price IDs if product catalog moves off `price_data`
- Customer self-serve card pay
- Unifying PromptPay + Checkout under one port
- Production live-key cutover checklist beyond existing ops docs

## Success criteria

1. Staff can collect an installment via **Card** or **PromptPay** in the same dialog.
2. Card success updates schedule/ledger like PromptPay.
3. Checkout Studio `fixed_by_ui` params are set on session create.
4. `STRIPE_INTEGRATION_TODO.md` lists remaining human setup steps as the single checklist.
