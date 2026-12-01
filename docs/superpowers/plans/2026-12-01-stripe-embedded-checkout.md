# Stripe Embedded Checkout (Card) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Stripe Embedded Checkout Form as a second Merchant Web collect method (PromptPay | Card) that settles contracts via the existing FIFO allocate path.

**Architecture:** Parallel path — keep `PaymentGatewayPort` PromptPay-shaped. Add `createEmbeddedCheckoutSession` on `StripePaymentAdapter` (not on the port); `PaymentsService` uses `instanceof` when `PAYMENT_PROVIDER=stripe`. Extend webhook parse for `checkout.session.completed` using Checkout Session id as `providerRef`. Merchant Web loads Dahlia Stripe.js and mounts the form.

**Tech Stack:** NestJS, Prisma, existing `stripe` Node SDK (^23.2.0), React Merchant Web (Vite), Stripe Checkout Form (`ui_mode: form`, API `2026-03-25.dahlia`).

**Spec:** `docs/superpowers/specs/2026-12-01-stripe-embedded-checkout-design.md`

---

## File map

| File | Responsibility |
|------|----------------|
| `backend/src/common/payments/stripe-payment.adapter.ts` | `createEmbeddedCheckoutSession` + parse `checkout.session.completed` |
| `backend/src/common/payments/stripe-payment.adapter.spec.ts` | Unit tests for session create params + webhook parse |
| `backend/src/common/payments/payments-gateway.module.ts` | Construct Stripe with `apiVersion: '2026-03-25.dahlia'` |
| `backend/src/payments/payments.service.ts` | `createCheckoutSession` (staff, idempotent, settle-ready intent) |
| `backend/src/payments/payments.service.spec.ts` | Isolation, idempotency, webhook allocate for checkout |
| `backend/src/payments/payments.controller.ts` | `POST contracts/:id/checkout-sessions` |
| `backend/src/payments/dto/create-payment-intent.dto.ts` | Reuse amount DTO (or alias export) |
| `apps/merchant-web/index.html` | Load `https://js.stripe.com/dahlia/stripe.js` |
| `apps/merchant-web/.env.example` | `VITE_STRIPE_PUBLIC_KEY` |
| `apps/merchant-web/src/App.tsx` (collect section) | PromptPay \| Card toggle + mount form |
| `apps/merchant-web/src/i18n/*.json` (or existing locale files) | Labels for method toggle / card errors |
| `STRIPE_INTEGRATION_TODO.md` | Remaining human setup (single source of truth) |
| `.env.example` | Note Checkout Form + publishable key for web |
| `docs/project-management/DECISION-LOG.md` | Decision row for card Checkout parallel path |
| `docs/superpowers/specs/2026-12-01-stripe-embedded-checkout-design.md` | Status → Approved / plan linked |

---

### Task 1: Adapter — create session + webhook parse (TDD)

**Files:**
- Modify: `backend/src/common/payments/stripe-payment.adapter.ts`
- Modify: `backend/src/common/payments/stripe-payment.adapter.spec.ts`
- Modify: `backend/src/common/payments/payments-gateway.module.ts`

- [ ] **Step 1: Write failing unit tests**

Append to `stripe-payment.adapter.spec.ts`:

```typescript
describe('embedded checkout', () => {
  let sessionsCreate: jest.Mock;

  beforeEach(() => {
    sessionsCreate = jest.fn();
    const stripe = {
      paymentIntents: { create, confirm },
      checkout: { sessions: { create: sessionsCreate } },
      webhooks: { constructEvent },
    };
    adapter = new StripePaymentAdapter({
      stripe: stripe as never,
      webhookSecret,
      billingEmail,
    });
  });

  it('creates Checkout Session with fixed_by_ui params and returns client_secret', async () => {
    sessionsCreate.mockResolvedValue({
      id: 'cs_test_1',
      client_secret: 'cs_test_1_secret_abc',
    });

    const result = await adapter.createEmbeddedCheckoutSession({
      tenantId: 't1',
      intentId: 'intent-checkout-1',
      contractId: 'contract-1',
      contractNumber: 'C000001',
      amount: '100.00',
    });

    expect(sessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        ui_mode: 'form',
        mode: 'payment',
        billing_address_collection: 'auto',
        phone_number_collection: { enabled: false },
        automatic_tax: { enabled: false },
        submit_type: 'auto',
        tax_id_collection: { enabled: true, required: 'never' },
        saved_payment_method_options: { payment_method_save: 'enabled' },
        integration_identifier: 'custom_embedded_web_0001',
        line_items: [
          expect.objectContaining({
            quantity: 1,
            price_data: expect.objectContaining({
              currency: 'thb',
              unit_amount: 10000,
              product_data: expect.objectContaining({
                name: expect.stringContaining('C000001'),
              }),
            }),
          }),
        ],
        metadata: expect.objectContaining({
          mipIntentId: 'intent-checkout-1',
          tenantId: 't1',
          contractId: 'contract-1',
        }),
      }),
      expect.objectContaining({
        idempotencyKey: expect.stringContaining('intent-checkout-1'),
      }),
    );
    expect(sessionsCreate.mock.calls[0][0].payment_method_collection).toBeUndefined();
    expect(result).toEqual({
      provider: 'stripe',
      providerRef: 'cs_test_1',
      clientSecret: 'cs_test_1_secret_abc',
    });
  });

  it('parses checkout.session.completed paid as SUCCEEDED', () => {
    constructEvent.mockReturnValue({
      id: 'evt_cs_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_1',
          amount_total: 10000,
          currency: 'thb',
          payment_status: 'paid',
        },
      },
    });
    expect(adapter.verifyWebhookSignature({ 'stripe-signature': 'sig' }, Buffer.from('{}'))).toBe(
      true,
    );
    expect(adapter.parseWebhookEvent(Buffer.from('{}'))).toEqual({
      providerEventId: 'evt_cs_1',
      providerRef: 'cs_test_1',
      amount: '100.00',
      status: 'SUCCEEDED',
    });
  });

  it('parses checkout.session.completed unpaid as FAILED', () => {
    constructEvent.mockReturnValue({
      id: 'evt_cs_2',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_2',
          amount_total: 10000,
          currency: 'thb',
          payment_status: 'unpaid',
        },
      },
    });
    expect(adapter.verifyWebhookSignature({ 'stripe-signature': 'sig' }, Buffer.from('{}'))).toBe(
      true,
    );
    expect(adapter.parseWebhookEvent(Buffer.from('{}'))).toEqual({
      providerEventId: 'evt_cs_2',
      providerRef: 'cs_test_2',
      amount: '100.00',
      status: 'FAILED',
    });
  });
});
```

- [ ] **Step 2: Run tests — expect FAIL**

Run: `cd backend && npm test -- --testPathPattern=stripe-payment.adapter.spec --no-coverage`

Expected: FAIL (`createEmbeddedCheckoutSession` missing / checkout event ignorable)

- [ ] **Step 3: Implement adapter methods**

In `stripe-payment.adapter.ts`, add:

```typescript
export type CreateEmbeddedCheckoutInput = {
  tenantId: string;
  intentId: string;
  contractId: string;
  contractNumber: string;
  amount: string;
};

export type EmbeddedCheckoutResult = {
  provider: 'stripe';
  providerRef: string;
  clientSecret: string;
};
```

Add method on `StripePaymentAdapter`:

```typescript
async createEmbeddedCheckoutSession(
  input: CreateEmbeddedCheckoutInput,
): Promise<EmbeddedCheckoutResult> {
  const amountSatang = thbToSatang(input.amount);
  if (amountSatang <= 0) {
    throw new BadRequestException('Invalid THB amount for Stripe Checkout.');
  }

  const session = await this.stripe.checkout.sessions.create(
    {
      ui_mode: 'form',
      mode: 'payment',
      billing_address_collection: 'auto',
      phone_number_collection: { enabled: false },
      automatic_tax: { enabled: false },
      submit_type: 'auto',
      tax_id_collection: { enabled: true, required: 'never' },
      saved_payment_method_options: { payment_method_save: 'enabled' },
      integration_identifier: 'custom_embedded_web_0001',
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'thb',
            unit_amount: amountSatang,
            product_data: {
              name: `Installment ${input.contractNumber}`,
            },
          },
        },
      ],
      metadata: {
        mipIntentId: input.intentId,
        tenantId: input.tenantId,
        contractId: input.contractId,
      },
    } as Stripe.Checkout.SessionCreateParams,
    { idempotencyKey: `mip-cs-create-${input.intentId}` },
  );

  if (!session.client_secret) {
    throw new BadRequestException('Stripe Checkout Session missing client_secret.');
  }

  return {
    provider: 'stripe',
    providerRef: session.id,
    clientSecret: session.client_secret,
  };
}
```

Update `parseWebhookEvent` event-type gate to also accept `checkout.session.completed`. When that type:

```typescript
const session = event.data.object as Stripe.Checkout.Session;
const satang = session.amount_total ?? 0;
const amount = (satang / 100).toFixed(2);
const status = session.payment_status === 'paid' ? 'SUCCEEDED' : 'FAILED';
return {
  providerEventId: event.id,
  providerRef: session.id,
  amount,
  status,
};
```

Keep existing PaymentIntent branch unchanged.

- [ ] **Step 4: Set Dahlia API version on Stripe client**

In `payments-gateway.module.ts`:

```typescript
const stripe = new Stripe(
  configService.getOrThrow<string>('STRIPE_PRIVATE_KEY'),
  { apiVersion: '2026-03-25.dahlia' },
);
```

If TypeScript complains about `apiVersion` literal, cast as `Stripe.LatestApiVersion` or `as const` / `as Stripe.StripeConfig['apiVersion']` — do not drop Dahlia.

- [ ] **Step 5: Re-run adapter tests — expect PASS**

Run: `cd backend && npm test -- --testPathPattern=stripe-payment.adapter.spec --no-coverage`

Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add backend/src/common/payments/stripe-payment.adapter.ts \
  backend/src/common/payments/stripe-payment.adapter.spec.ts \
  backend/src/common/payments/payments-gateway.module.ts
git commit -m "$(cat <<'EOF'
feat(payments): add Stripe embedded Checkout Session create + webhook parse

EOF
)"
```

---

### Task 2: Service + controller `POST .../checkout-sessions` (TDD)

**Files:**
- Modify: `backend/src/payments/payments.service.ts`
- Modify: `backend/src/payments/payments.controller.ts`
- Modify: `backend/src/payments/payments.service.spec.ts`

- [ ] **Step 1: Write failing service tests**

In `payments.service.spec.ts`, add cases (mirror existing `createIntent` fixtures; mock gateway as `StripePaymentAdapter` instance or object with `instanceof` support).

Preferred test approach: construct a real `StripePaymentAdapter` with mocked `stripe.checkout.sessions.create`, inject as `PAYMENT_GATEWAY`.

```typescript
it('createCheckoutSession returns clientSecret and stores cs_ providerRef', async () => {
  // Arrange ACTIVE contract, outstanding >= amount, gateway = StripePaymentAdapter mock
  // sessionsCreate resolves { id: 'cs_1', client_secret: 'sec_1' }
  const result = await service.createCheckoutSession(
    tenantCtx,
    'contract-1',
    '1000.00',
    'idem-cs-1',
  );
  expect(result.clientSecret).toBe('sec_1');
  expect(result.providerRef).toBe('cs_1');
  expect(result.status).toBe(PaymentIntentStatus.AWAITING_PROVIDER);
});

it('createCheckoutSession is idempotent for same Idempotency-Key', async () => {
  // call twice — second returns same intent id + clientSecret from stored qrPayloadJson
});

it('createCheckoutSession rejects cross-tenant contract', async () => {
  // prisma findFirst returns null → NotFoundException
});

it('createCheckoutSession rejects when gateway is not StripePaymentAdapter', async () => {
  // inject SandboxPaymentAdapter → BadRequestException mentioning PAYMENT_PROVIDER=stripe
});

it('checkout.session.completed webhook allocates FIFO once and replays', async () => {
  // intent AWAITING_PROVIDER providerRef cs_1 amount 1000.00
  // parse returns SUCCEEDED for cs_1
  // first webhook allocates; second same providerEventId → replay true, no double allocate
});
```

Also assert staff/customer: customers must not create checkout sessions (`ForbiddenException`) — use `requireMutateRole` / reject `isCustomer`.

- [ ] **Step 2: Run focused tests — expect FAIL**

Run: `cd backend && npm test -- --testPathPattern=payments.service.spec --testNamePattern='createCheckoutSession|checkout.session' --no-coverage`

Expected: FAIL (method missing)

- [ ] **Step 3: Implement `createCheckoutSession`**

Add response type:

```typescript
export type CheckoutSessionResponse = PaymentIntentResponse & {
  clientSecret: string;
};
```

Implement (reuse validation helpers from `createIntent`; differences called out):

```typescript
async createCheckoutSession(
  ctx: TenantContext,
  contractId: string,
  amountInput: string,
  idempotencyKey: string | undefined,
): Promise<CheckoutSessionResponse> {
  const tenantId = this.requireTenantId(ctx);
  if (this.isCustomer(ctx)) {
    throw new ForbiddenException('Customers cannot create card checkout sessions.');
  }
  this.requireMutateRole(ctx);
  if (!(this.gateway instanceof StripePaymentAdapter)) {
    throw new BadRequestException(
      'Card checkout requires PAYMENT_PROVIDER=stripe.',
    );
  }
  const normalizedIdempotencyKey = this.requireIdempotencyKey(idempotencyKey);
  const amount = this.parseIntentAmount(amountInput);

  const existing = await this.findByIdempotencyKey(tenantId, normalizedIdempotencyKey);
  if (existing) {
    this.assertIdempotencyPayloadMatches(existing, contractId, amount);
    return this.toCheckoutResponse(existing);
  }

  const contract = await this.prisma.contract.findFirst({
    where: { id: contractId, tenantId },
    select: { id: true, status: true, contractNumber: true },
  });
  if (!contract) {
    throw new NotFoundException('Contract not found.');
  }
  if (contract.status !== ContractStatus.ACTIVE) {
    throw new ConflictException(
      'Checkout sessions can only be created for ACTIVE contracts.',
    );
  }

  const outstanding = await this.computeOutstanding(tenantId, contract.id);
  if (amount.lte(0) || amount.gt(outstanding)) {
    throw new UnprocessableEntityException(
      'Amount must be greater than 0 and not exceed outstanding balance.',
    );
  }

  const intentId = randomUUID();
  let intent: PaymentIntentRecord;
  try {
    intent = await this.prisma.paymentIntent.create({
      data: {
        id: intentId,
        tenantId,
        contractId: contract.id,
        amount,
        currency: 'THB',
        idempotencyKey: normalizedIdempotencyKey,
        status: PaymentIntentStatus.CREATED,
        provider: 'stripe',
        providerRef: null,
        qrPayloadJson: Prisma.JsonNull,
        createdByUserId: ctx.userId,
        createdByCustomerId: null,
      },
    });
  } catch (error: unknown) {
    if (this.isUniqueConstraintViolation(error)) {
      const idempotentIntent = await this.findByIdempotencyKey(
        tenantId,
        normalizedIdempotencyKey,
      );
      if (idempotentIntent) {
        this.assertIdempotencyPayloadMatches(idempotentIntent, contractId, amount);
        return this.toCheckoutResponse(idempotentIntent);
      }
    }
    throw error;
  }

  try {
    const session = await this.gateway.createEmbeddedCheckoutSession({
      tenantId,
      intentId: intent.id,
      contractId: contract.id,
      contractNumber: contract.contractNumber,
      amount: amount.toFixed(2),
    });
    const updated = await this.prisma.paymentIntent.update({
      where: { id: intent.id },
      data: {
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        provider: session.provider,
        providerRef: session.providerRef,
        qrPayloadJson: {
          type: 'checkout_form',
          clientSecret: session.clientSecret,
        } as Prisma.InputJsonValue,
      },
    });
    return this.toCheckoutResponse(updated);
  } catch (error: unknown) {
    await this.markIntentFailed(tenantId, intent.id);
    throw error;
  }
}

private toCheckoutResponse(intent: PaymentIntentRecord): CheckoutSessionResponse {
  const payload = intent.qrPayloadJson as { clientSecret?: string } | null;
  const clientSecret = payload?.clientSecret;
  if (!clientSecret) {
    throw new BadRequestException('Checkout client secret is not available.');
  }
  return { ...this.toResponse(intent), clientSecret };
}
```

Import `StripePaymentAdapter` from `../common/payments/stripe-payment.adapter`.

- [ ] **Step 4: Add controller route**

In `payments.controller.ts`:

```typescript
@Post('contracts/:id/checkout-sessions')
async createCheckoutSession(
  @Param('id', new ParseUUIDPipe()) id: string,
  @Body() dto: CreatePaymentIntentDto,
  @Headers('idempotency-key') idempotencyKey: string | undefined,
  @CurrentUser() user: TenantContext,
) {
  if (!idempotencyKey?.trim()) {
    throw new BadRequestException('Idempotency-Key header is required.');
  }
  const session = await this.payments.createCheckoutSession(
    user,
    id,
    dto.amount,
    idempotencyKey,
  );
  return {
    data: {
      ...session,
      client_secret: session.clientSecret,
    },
  };
}
```

Return both `clientSecret` (TS camelCase in object) and `client_secret` for Stripe sample compatibility — merchant-web should read `client_secret` or `clientSecret` consistently; prefer reading `data.client_secret` in the client.

- [ ] **Step 5: Run service tests — expect PASS**

Run: `cd backend && npm test -- --testPathPattern=payments.service.spec --testNamePattern='createCheckoutSession|checkout.session' --no-coverage`

Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add backend/src/payments/payments.service.ts \
  backend/src/payments/payments.controller.ts \
  backend/src/payments/payments.service.spec.ts
git commit -m "$(cat <<'EOF'
feat(payments): add contract checkout-sessions endpoint with FIFO settle path

EOF
)"
```

---

### Task 3: Merchant Web — PromptPay | Card + Embedded Form

**Files:**
- Modify: `apps/merchant-web/index.html`
- Modify: `apps/merchant-web/.env.example`
- Modify: `apps/merchant-web/src/App.tsx` (collect UI around PromptPay form ~1540+)
- Modify: merchant-web locale JSON files that hold `contracts.*` keys

- [ ] **Step 1: Load Dahlia Stripe.js**

In `apps/merchant-web/index.html` `<head>`:

```html
<script src="https://js.stripe.com/dahlia/stripe.js" async></script>
```

- [ ] **Step 2: Document publishable key**

`apps/merchant-web/.env.example`:

```bash
VITE_API_ORIGIN=https://api-dev.mb-pay.net
# Browser publishable key (pk_test_... / pk_live_...). Must match backend Stripe account.
# VITE_STRIPE_PUBLIC_KEY=pk_test_...
```

Root `.env.example`: add comment that Merchant Web needs `VITE_STRIPE_PUBLIC_KEY` for card collect (same account as `STRIPE_PUBLIC_KEY`).

- [ ] **Step 3: Add collect method toggle + card mount**

In collect section of `App.tsx`:

1. State: `collectRail: 'promptpay' | 'card'`
2. Toggle buttons (Stack spacing per frontend standards) labeled with i18n keys
3. When `promptpay`: keep existing form
4. When `card`:
   - Require `import.meta.env.VITE_STRIPE_PUBLIC_KEY`
   - On submit amount: `POST /api/v1/contracts/${id}/checkout-sessions` with `Idempotency-Key`
   - Read `client_secret` from response `data`
   - `const stripe = Stripe(publishableKey)`
   - Appearance object exactly from spec
   - `const checkout = stripe.initCheckoutFormSdk({ clientSecret, appearance })`
   - Ensure `<div id="checkout-form"></div>` exists
   - `const form = checkout.createForm({ layout: 'expanded' }); form.mount('#checkout-form');`
   - `loadActions` + `form.on('confirm', ...)` per Stripe sample
5. On success (poll intent status like PromptPay **or** rely on webhook + short poll of `GET /payment-intents/:id`): reload schedule; show success notice
6. Never display UUID — show contract number / Thai status only

Minimal TypeScript ambient for Stripe global (if needed), e.g. `apps/merchant-web/src/stripe-global.d.ts`:

```typescript
interface Window {
  Stripe?: (key: string) => {
    initCheckoutFormSdk: (opts: {
      clientSecret: Promise<string> | string;
      appearance: Record<string, unknown>;
    }) => {
      createForm: (opts: { layout: string }) => {
        mount: (selector: string) => void;
        on: (event: 'confirm', handler: (event: unknown) => void) => void;
      };
      loadActions: () => Promise<
        | { type: 'success'; actions: { confirm: (opts: { formConfirmEvent: unknown }) => Promise<void> } }
        | { type: 'error'; error: unknown }
      >;
    };
  };
}
```

Use `window.Stripe` after script load; guard if missing.

- [ ] **Step 4: i18n keys**

Add keys such as:
- `contracts.collectMethodPromptPay`
- `contracts.collectMethodCard`
- `contracts.cardCheckoutFailed`
- `contracts.stripeKeyMissing`

in every locale file the app already uses for `contracts.*`.

- [ ] **Step 5: Smoke typecheck / unit if present**

Run: `cd apps/merchant-web && npm test -- --runInBand` (or project’s usual script)  
Run: `cd apps/merchant-web && npm run build` if that is the CI gate

Expected: PASS (or only pre-existing failures unrelated to this change)

- [ ] **Step 6: Commit**

```bash
git add apps/merchant-web/index.html \
  apps/merchant-web/.env.example \
  apps/merchant-web/src/App.tsx \
  apps/merchant-web/src/stripe-global.d.ts \
  apps/merchant-web/src/i18n \
  .env.example
git commit -m "$(cat <<'EOF'
feat(merchant-web): add card collect via Stripe embedded Checkout Form

EOF
)"
```

---

### Task 4: Docs — TODO, decision log, spec status

**Files:**
- Create: `STRIPE_INTEGRATION_TODO.md` (repo root)
- Modify: `docs/project-management/DECISION-LOG.md`
- Modify: `docs/superpowers/specs/2026-12-01-stripe-embedded-checkout-design.md`
- Modify: `docs/operations/STAGING-DEPLOY.md` (one line: enable Checkout webhook event)

- [ ] **Step 1: Write `STRIPE_INTEGRATION_TODO.md`**

```markdown
# Stripe Integration TODO

Single source of truth for remaining Stripe Embedded Checkout setup.

## Values to Replace

**Files containing placeholders / human config:**
- [backend/src/common/payments/stripe-payment.adapter.ts](backend/src/common/payments/stripe-payment.adapter.ts) (`mode` is `payment` by design for installment collection)
- [apps/merchant-web/.env.example](apps/merchant-web/.env.example)
- [.env.example](.env.example)

| Field | Current Value | What to Set |
|-------|--------------|-------------|
| mode | payment | Keep `payment` for one-time installment collects. Use `subscription` only if product model changes (then add `payment_method_collection`). |
| line_items | dynamic `price_data` from collect amount | Optional later: replace with Dashboard Price IDs if you move to a catalog model |
| `STRIPE_PRIVATE_KEY` / `STRIPE_PUBLIC_KEY` / `STRIPE_WEBHOOK_SECRET` | env placeholders | Stripe Dashboard → API keys + webhook signing secret |
| `VITE_STRIPE_PUBLIC_KEY` | unset | Same publishable key as `STRIPE_PUBLIC_KEY` for Merchant Web |

## Configured Parameters

**Files:**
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
2. Set `VITE_STRIPE_PUBLIC_KEY=pk_test_...` for Merchant Web.
3. Stripe Dashboard webhook → `https://<api-host>/api/v1/webhooks/payments/stripe` with events: existing PaymentIntent events **plus** `checkout.session.completed`.
4. Test card: `4242 4242 4242 4242`, any future expiry, any CVC (test mode).
5. Confirm collect dialog: PromptPay still works; Card mounts form and settles schedule after webhook.
6. Fulfillment is already wired to FIFO allocate — verify unlock/LINE notify still fire on success.

## Project structure (new/changed)

- Adapter: Checkout Session create + webhook parse
- API: `POST /api/v1/contracts/:id/checkout-sessions` → `{ data: { client_secret, ... } }`
- Merchant Web: Dahlia Stripe.js + collect rail toggle

## How it works

Staff opens collect → chooses Card → backend creates Checkout Session (`ui_mode=form`) tied to a local payment intent (`providerRef=cs_…`) → client confirms in Stripe iframe → Stripe sends `checkout.session.completed` → backend allocates like PromptPay.

## Resources

- https://support.stripe.com
- https://docs.stripe.com/mcp
- Spec: [docs/superpowers/specs/2026-12-01-stripe-embedded-checkout-design.md](docs/superpowers/specs/2026-12-01-stripe-embedded-checkout-design.md)
```

- [ ] **Step 2: Decision log row**

Add accepted decision (next free D-xxx): Stripe Embedded Checkout Form as parallel Merchant collect rail; PromptPay remains Thailand pilot primary (D-069); no claim Omise replacement.

- [ ] **Step 3: Spec status**

Set Status to `Approved` and link this plan path.

- [ ] **Step 4: Commit**

```bash
git add STRIPE_INTEGRATION_TODO.md \
  docs/project-management/DECISION-LOG.md \
  docs/superpowers/specs/2026-12-01-stripe-embedded-checkout-design.md \
  docs/operations/STAGING-DEPLOY.md
git commit -m "$(cat <<'EOF'
docs: Stripe embedded Checkout TODO, decision, and ops webhook note

EOF
)"
```

---

### Task 5: Verification gate

- [ ] **Step 1: Backend suite slice**

Run: `cd backend && npm test -- --testPathPattern='stripe-payment.adapter.spec|payments.service.spec|webhooks.controller.spec' --no-coverage`

Expected: PASS

- [ ] **Step 2: Typecheck**

Run: `cd backend && npm run typecheck`

Expected: PASS

- [ ] **Step 3: Merchant-web build**

Run: `cd apps/merchant-web && npm run build`

Expected: PASS

- [ ] **Step 4: Point human to TODO**

After merge-ready: tell user remaining steps live only in `STRIPE_INTEGRATION_TODO.md`.

---

## Spec coverage self-check

| Spec requirement | Task |
|------------------|------|
| Merchant collect PromptPay \| Card | Task 3 |
| Full FIFO fulfillment on success | Task 1 webhook + Task 2 service path |
| fixed_by_ui session params | Task 1 |
| mode payment; omit payment_method_collection | Task 1 tests |
| Dynamic line_items / price_data | Task 1–2 |
| Env names STRIPE_* + VITE_STRIPE_PUBLIC_KEY | Task 3–4 |
| Dahlia API + stripe.js | Task 1 module + Task 3 html |
| Return client_secret JSON | Task 2 controller |
| Tenant isolation / idempotency / authz tests | Task 2 |
| STRIPE_INTEGRATION_TODO.md | Task 4 |
| Do not widen PaymentGatewayPort | Task 1–2 (instanceof) |

## Placeholder scan

No TBD steps; commands and code included above.
