# Stripe Integration TODO

Single source of truth for remaining Stripe Embedded Checkout setup.

## Values to Replace

The following values are placeholders or human config and must be set before going live.

**Files containing placeholders / human config:**
- [backend/src/common/payments/stripe-payment.adapter.ts](backend/src/common/payments/stripe-payment.adapter.ts) (`mode` is `payment` by design for installment collection)
- [apps/merchant-web/.env.example](apps/merchant-web/.env.example)
- [.env.example](.env.example)

| Field | Current Value | What to Set |
|-------|--------------|-------------|
| mode | payment | Keep `payment` for one-time installment collects. Use `subscription` only if the product model changes (then add `payment_method_collection`). |
| line_items | dynamic `price_data` from collect amount | Optional later: replace with Dashboard Price IDs if you move to a catalog model |
| `STRIPE_PRIVATE_KEY` / `STRIPE_PUBLIC_KEY` / `STRIPE_WEBHOOK_SECRET` | env placeholders | Stripe Dashboard → API keys + webhook signing secret |
| `VITE_STRIPE_PUBLIC_KEY` | unset | Same publishable key as `STRIPE_PUBLIC_KEY` for Merchant Web |

## Configured Parameters

These parameters were configured in Checkout Studio and are already set correctly.

**Files containing these parameters:**
- [backend/src/common/payments/stripe-payment.adapter.ts](backend/src/common/payments/stripe-payment.adapter.ts)

| Parameter | Value |
|-----------|-------|
| ui_mode | form |
| billing_address_collection | auto |
| phone_number_collection.enabled | false |
| automatic_tax.enabled | false |
| submit_type | auto |
| tax_id_collection | enabled=true, required=never |
| saved_payment_method_options.payment_method_save | enabled |
| integration_identifier | custom_embedded_web_0001 |
| API version | 2026-03-25.dahlia |

## Setup and next steps

1. Set `PAYMENT_PROVIDER=stripe` and Stripe keys in backend `.env` (never commit secrets).
2. Set `VITE_STRIPE_PUBLIC_KEY=pk_test_...` for Merchant Web (same account as backend).
3. Stripe Dashboard webhook → `https://<api-host>/api/v1/webhooks/payments/stripe` with events: existing PaymentIntent events **plus** `checkout.session.completed`.
4. Test card: `4242 4242 4242 4242`, any future expiry, any CVC (test mode).
5. Confirm collect dialog: PromptPay still works; Card mounts the form and settles the schedule after webhook.
6. Fulfillment is already wired to FIFO allocate — verify unlock/LINE notify still fire on success.

## Project structure (new/changed)

- Adapter: Checkout Session create + webhook parse (`stripe-payment.adapter.ts`)
- API: `POST /api/v1/contracts/:id/checkout-sessions` → `{ data: { client_secret, ... } }`
- Merchant Web: Dahlia Stripe.js + collect rail toggle (`PromptPay` \| `Card`)
- Client helper: `apps/merchant-web/src/stripe-embedded-checkout.tsx`

## How it works

Staff opens collect → chooses Card → backend creates Checkout Session (`ui_mode=form`) tied to a local payment intent (`providerRef=cs_…`) → client confirms in Stripe iframe → Stripe sends `checkout.session.completed` → backend allocates like PromptPay.

## Testing

- Stripe test mode cards: https://docs.stripe.com/testing
- Local: Stripe CLI forward to `/api/v1/webhooks/payments/stripe` including `checkout.session.completed`

## Next steps

- Optional Dashboard Price IDs if product catalog moves off `price_data`
- Customer self-serve card pay (out of scope for this slice)
- Unifying PromptPay + Checkout under one port (deferred)

## Resources

- https://support.stripe.com
- https://docs.stripe.com/mcp
- Spec: [docs/superpowers/specs/2026-12-01-stripe-embedded-checkout-design.md](docs/superpowers/specs/2026-12-01-stripe-embedded-checkout-design.md)
- Plan: [docs/superpowers/plans/2026-12-01-stripe-embedded-checkout.md](docs/superpowers/plans/2026-12-01-stripe-embedded-checkout.md)
