# Auto-Receive Payment (Stripe + Slip Fallback) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Auto-receive installment payments when Stripe PromptPay succeeds (webhook), with LINE slip upload as amount/time-window fallback when the webhook is missing, while keeping Direct shop QR staff-confirm as a parallel collect rail.

**Architecture:** Extend `PaymentIntent` with `expiresAt`. Reuse the existing webhook allocate/ledger/unlock path via a shared `settleSucceededIntent` helper. LINE pay-session gains list-awaiting + multipart slip upload that settles with `providerEventId = slip:<intentId>`. Merchant collect restores Stripe PromptPay beside Direct QR. No OCR in this slice.

**Tech Stack:** NestJS, Prisma/Postgres, Jest, React Merchant Web, existing `PaymentGatewayPort` / Stripe webhook, `ObjectStoragePort`, LINE pay-session + Rich Menu.

**Spec:** [../specs/2026-12-08-auto-receive-payment-stripe-slip-design.md](../specs/2026-12-08-auto-receive-payment-stripe-slip-design.md)

## Global Constraints

- Decimal-safe money only; no float for currency
- Never display UUIDs in Merchant/LINE copy — contract number, amount, Thai status (D-073/D-074); UUID OK in API paths
- Webhook signature verification mandatory; slip path is not a substitute for Stripe authenticity — it is a pilot fallback with audit storage
- Tenant isolation on every payment/slip query
- Payment idempotency mandatory (slip ↔ webhook)
- Device unlock only after verified settle (same as webhook)
- No secrets in git; slip files under local storage root only
- Direct QR (D-095) stays staff-confirmed — no slip auto for that rail

---

## File map

| Path | Responsibility |
|------|----------------|
| `backend/prisma/schema.prisma` + migration | `PaymentIntent.expiresAt`, `PaymentSlipProof` |
| `backend/src/payments/payments.service.ts` (+ spec) | Set expiry on create; extract settle helper; `settleFromSlip` |
| `backend/src/payments/payment-intent-ttl.ts` | `INSTALLMENT_INTENT_TTL_MS = 30 * 60 * 1000` |
| `backend/src/common/storage/storage.module.ts` | `PAYMENT_SLIP_STORAGE` + `PAYMENT_SLIP_STORAGE_ROOT` |
| `backend/src/config/env.validation.ts` + `.env.example` | Slip storage root |
| `backend/src/line/line-pay-session.service.ts` (+ spec) | List awaiting intents; upload slip |
| `backend/src/line/line-pay.controller.ts` | `GET .../awaiting-intents`, `POST .../payment-intents/:intentId/slip` |
| `backend/src/line/line-webhook.service.ts` (+ spec) | Command `สลิป` → pay URL with `mode=slip` |
| `backend/src/line/line-rich-menu.template.ts` (+ spec) | Bottom row: จ่าย / สลิป / ช่วยเหลือ |
| `apps/merchant-web/src/line-pay-page.tsx` (+ spec) | Slip mode + upload UI |
| `apps/merchant-web/src/App.tsx` + `i18n.ts` | Dual collect rails (Stripe + Direct QR) |
| `docs/project-management/DECISION-LOG.md` | D-102 |
| `docs/roadmap/CURRENT-PHASE.md` | Note auto-receive slice |

---

### Task 1: Schema — `expiresAt` + `PaymentSlipProof`

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/migrations/20261208180000_payment_intent_expires_slip_proof/migration.sql`

**Interfaces:**
- Produces: `PaymentIntent.expiresAt: DateTime`; model `PaymentSlipProof` with unique `paymentIntentId`

- [ ] **Step 1: Update Prisma models**

On `model PaymentIntent` add:

```prisma
  expiresAt       DateTime             @map("expires_at")
  slipProof       PaymentSlipProof?
```

Add model:

```prisma
model PaymentSlipProof {
  id              String   @id @default(uuid()) @db.Uuid
  tenantId        String   @map("tenant_id") @db.Uuid
  paymentIntentId String   @unique @map("payment_intent_id") @db.Uuid
  storageKey      String   @map("storage_key")
  mimeType        String   @map("mime_type")
  byteSize        Int      @map("byte_size")
  lineUserId      String?  @map("line_user_id")
  uploadedAt      DateTime @default(now()) @map("uploaded_at")
  tenant          Tenant   @relation(fields: [tenantId], references: [id])
  paymentIntent   PaymentIntent @relation(fields: [paymentIntentId], references: [id])

  @@index([tenantId, uploadedAt])
  @@map("payment_slip_proofs")
}
```

Wire `paymentSlipProofs PaymentSlipProof[]` on `Tenant`.

- [ ] **Step 2: Migration SQL**

```sql
ALTER TABLE "payment_intents" ADD COLUMN "expires_at" TIMESTAMP(3);
UPDATE "payment_intents"
SET "expires_at" = "created_at" + INTERVAL '30 minutes'
WHERE "expires_at" IS NULL;
ALTER TABLE "payment_intents" ALTER COLUMN "expires_at" SET NOT NULL;

CREATE TABLE "payment_slip_proofs" (
  "id" UUID PRIMARY KEY,
  "tenant_id" UUID NOT NULL,
  "payment_intent_id" UUID NOT NULL,
  "storage_key" TEXT NOT NULL,
  "mime_type" TEXT NOT NULL,
  "byte_size" INTEGER NOT NULL,
  "line_user_id" TEXT,
  "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_slip_proofs_payment_intent_id_key" UNIQUE ("payment_intent_id"),
  CONSTRAINT "payment_slip_proofs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payment_slip_proofs_payment_intent_id_fkey" FOREIGN KEY ("payment_intent_id") REFERENCES "payment_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "payment_slip_proofs_tenant_id_uploaded_at_idx" ON "payment_slip_proofs"("tenant_id", "uploaded_at");
```

- [ ] **Step 3: Generate client**

Run: `cd backend && npx prisma generate`  
Expected: success

- [ ] **Step 4: Commit**

```bash
git add backend/prisma/schema.prisma backend/prisma/migrations/20261208180000_payment_intent_expires_slip_proof
git commit -m "$(cat <<'EOF'
feat(payments): add intent expiresAt and payment_slip_proofs

EOF
)"
```

---

### Task 2: Intent TTL on create + response

**Files:**
- Create: `backend/src/payments/payment-intent-ttl.ts`
- Modify: `backend/src/payments/payments.service.ts` (`createIntent`, `createCheckoutSession` if it creates intents, `toResponse`)
- Modify: `backend/src/payments/payments.service.spec.ts`

**Interfaces:**
- Produces: `INSTALLMENT_INTENT_TTL_MS = 30 * 60 * 1000`; `PaymentIntentResponse.expiresAt: Date`; create sets `expiresAt = now + TTL`

- [ ] **Step 1: Add TTL constant**

```typescript
/** Stripe/sandbox installment PromptPay intent validity for slip fallback. */
export const INSTALLMENT_INTENT_TTL_MS = 30 * 60 * 1000;
```

- [ ] **Step 2: Write failing tests**

In `payments.service.spec.ts`, extend createIntent happy path:

```typescript
it('sets expiresAt ~30m ahead on createIntent', async () => {
  const before = Date.now();
  const result = await service.createIntent(staffCtx, contractId, '100.00', 'idem-1');
  const after = Date.now();
  expect(result.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 29 * 60 * 1000);
  expect(result.expiresAt.getTime()).toBeLessThanOrEqual(after + 31 * 60 * 1000);
});
```

Update prisma create mocks to accept/return `expiresAt`.

- [ ] **Step 3: Run test — expect FAIL** (field missing / not set)

Run: `cd backend && npx jest src/payments/payments.service.spec.ts -t "sets expiresAt" --no-cache`  
Expected: FAIL

- [ ] **Step 4: Implement**

- Import `INSTALLMENT_INTENT_TTL_MS`
- On `paymentIntent.create` data: `expiresAt: new Date(Date.now() + INSTALLMENT_INTENT_TTL_MS)`
- Same for checkout-session intent create if it inserts a row
- Extend `PaymentIntentResponse` + `toResponse` with `expiresAt: intent.expiresAt`

- [ ] **Step 5: Run tests — expect PASS**

Run: `cd backend && npx jest src/payments/payments.service.spec.ts --no-cache`  
Expected: PASS (fix createIntent/collection regressions)

- [ ] **Step 6: Commit**

```bash
git add backend/src/payments/payment-intent-ttl.ts backend/src/payments/payments.service.ts backend/src/payments/payments.service.spec.ts
git commit -m "$(cat <<'EOF'
feat(payments): set installment intent expiresAt for slip window

EOF
)"
```

---

### Task 3: Shared settle + `settleFromSlip`

**Files:**
- Modify: `backend/src/payments/payments.service.ts`
- Modify: `backend/src/payments/payments.service.spec.ts`
- Modify: `backend/src/common/storage/storage.module.ts`
- Modify: `backend/src/common/storage/object-storage.port.ts` (export `PAYMENT_SLIP_STORAGE` symbol)
- Modify: `backend/src/config/env.validation.ts`, `.env.example`
- Modify: `backend/src/payments/payments.module.ts` (import `StorageModule`)

**Interfaces:**
- Produces:
  - `PaymentsService.settleFromSlip(input: { tenantId; intentId; storageKey; mimeType; byteSize; lineUserId; rawEventJson }): Promise<SandboxWebhookSummary>`
  - Slip `providerEventId` = `` `slip:${intentId}` ``
  - Rejects with Conflict `INTENT_NOT_AWAITING`, Gone `INTENT_EXPIRED` (use Nest exceptions; map codes in HTTP filter or message strings matching Merchant/LINE error maps)
- Consumes: existing allocate/ledger/`notifyVerifiedPayment` behavior from webhook SUCCEEDED branch

- [ ] **Step 1: Storage provider for slips**

In `object-storage.port.ts`:

```typescript
export const PAYMENT_SLIP_STORAGE = Symbol('PAYMENT_SLIP_STORAGE');
```

In `storage.module.ts` add provider:

```typescript
{
  provide: PAYMENT_SLIP_STORAGE,
  inject: [ConfigService],
  useFactory: (configService: ConfigService) =>
    new LocalObjectStorageAdapter(
      configService.get<string>(
        'PAYMENT_SLIP_STORAGE_ROOT',
        './storage/payment-slips',
      ),
    ),
},
```

Export `PAYMENT_SLIP_STORAGE`. Add Joi + `.env.example` entry `PAYMENT_SLIP_STORAGE_ROOT=./storage/payment-slips`.

- [ ] **Step 2: Write failing settleFromSlip tests**

```typescript
describe('settleFromSlip', () => {
  it('settles AWAITING_PROVIDER intent and allocates FIFO', async () => {
    // mock lock intent, schedule, create transaction with providerEventId slip:intentId
    // expect SUCCEEDED + notifyVerifiedPayment called
  });

  it('is idempotent when slip providerEventId already exists', async () => {
    // existing PaymentTransaction → replay true, no second allocate
  });

  it('is idempotent when webhook already settled the intent', async () => {
    // intent status SUCCEEDED → return existing transaction summary without double ledger
  });

  it('rejects expired intent', async () => {
    // expiresAt in the past → GoneException
  });

  it('rejects non-awaiting intent', async () => {
    // CREATED/FAILED → ConflictException
  });

  it('webhook after slip does not double-allocate', async () => {
    // first settleFromSlip, then handleProviderWebhook with matching amount → replay/idempotent
  });
});
```

- [ ] **Step 3: Run — expect FAIL**

Run: `cd backend && npx jest src/payments/payments.service.spec.ts -t "settleFromSlip" --no-cache`  
Expected: FAIL (method missing)

- [ ] **Step 4: Implement shared settle + settleFromSlip**

Refactor webhook SUCCEEDED body into a private method used by both webhook and slip, e.g.:

```typescript
private async applySucceededSettlement(
  tx: Prisma.TransactionClient,
  intent: { id: string; tenantId: string; contractId: string; amount: Prisma.Decimal },
  amount: Prisma.Decimal,
  providerEventId: string,
  rawEventJson: Prisma.InputJsonValue,
): Promise<{ /* transaction + allocations + tenantId + contractId */ }>
```

`settleFromSlip`:

1. `$transaction`: lock intent by id+tenantId (`FOR UPDATE` via existing lock helper or `findFirst` + updateMany guard)
2. If transaction with `providerEventId = slip:${intentId}` exists → replay summary
3. If intent already `SUCCEEDED` with any transaction → return that summary (replay)
4. If status !== `AWAITING_PROVIDER` → `ConflictException('INTENT_NOT_AWAITING')`
5. If `expiresAt <= now` → `GoneException('INTENT_EXPIRED')`
6. Upsert `PaymentSlipProof` (unique intent) then `applySucceededSettlement` with intent.amount (ignore any client amount)
7. After commit, `notifyVerifiedPayment` when not replay

Webhook path: keep amount match vs event; still call `applySucceededSettlement`. If intent already SUCCEEDED via slip, existing providerEventId lookup or status check must no-op without Conflict that breaks Stripe retries — prefer return existing SUCCEEDED summary when intent not AWAITING (instead of throwing Conflict). Adjust webhook branch:

```typescript
if (intent.status !== PaymentIntentStatus.AWAITING_PROVIDER) {
  const existingTx = await tx.paymentTransaction.findFirst({
    where: { paymentIntentId: intent.id, status: PaymentTransactionStatus.SUCCEEDED },
  });
  if (existingTx) return this.toTransactionSummary(existingTx, true);
  throw new ConflictException('Payment intent is not awaiting provider confirmation.');
}
```

- [ ] **Step 5: Run payments specs — PASS**

Run: `cd backend && npx jest src/payments/payments.service.spec.ts --no-cache`  
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add backend/src/payments backend/src/common/storage backend/src/config/env.validation.ts .env.example
git commit -m "$(cat <<'EOF'
feat(payments): settle installment intents from slip proof

EOF
)"
```

---

### Task 4: LINE pay-session list + slip upload API

**Files:**
- Modify: `backend/src/line/line-pay-session.service.ts`
- Modify: `backend/src/line/line-pay-session.service.spec.ts`
- Modify: `backend/src/line/line-pay.controller.ts`
- Modify: `backend/src/line/line.module.ts` (inject `PaymentsService` already; inject `PAYMENT_SLIP_STORAGE`)

**Interfaces:**
- Produces:
  - `listAwaitingIntents(rawToken): { intents: Array<{ intentId; contractNumber; amount; currency; expiresAt; statusLabel }> }`
  - `uploadSlip({ rawToken; intentId; file: Buffer; mimeType }): PaymentIntentResponse | settle summary`
- API:
  - `GET /api/v1/line/pay-sessions/:token/awaiting-intents`
  - `POST /api/v1/line/pay-sessions/:token/payment-intents/:intentId/slip` multipart field `file`

- [ ] **Step 1: Failing service tests**

```typescript
it('listAwaitingIntents returns only customer AWAITING_PROVIDER non-expired intents with contractNumber', async () => {});
it('listAwaitingIntents isolates other tenants/customers', async () => {});
it('uploadSlip stores object and calls payments.settleFromSlip', async () => {});
it('uploadSlip rejects wrong customer intent', async () => {});
it('uploadSlip rejects non image or >5MB', async () => {});
it('uploadSlip allowed when session already consumed', async () => {});
```

- [ ] **Step 2: Run — FAIL**

Run: `cd backend && npx jest src/line/line-pay-session.service.spec.ts -t "awaiting|uploadSlip" --no-cache`  
Expected: FAIL

- [ ] **Step 3: Implement service methods**

`listAwaitingIntents`:

- `findSessionByRawToken` + `assertNotExpired` (allow `consumedAt` set)
- Query intents join contract where `contract.customerId = session.customerId`, `tenantId`, `status = AWAITING_PROVIDER`, `expiresAt > now`
- Map Thai `statusLabel: 'รอชำระ'`; return `contractNumber`, `amount` as fixed 2 decimals, `expiresAt`, `intentId` (for API only)

`uploadSlip`:

- Validate mime ∈ `image/jpeg|image/png|image/webp`; `byteSize <= 5 * 1024 * 1024`
- Resolve intent: must belong to session tenant + customer contract
- `storageKey = ${tenantId}/${intentId}/${randomUUID()}`
- `paymentSlipStorage.putObject(storageKey, file, mimeType)`
- Call `payments.settleFromSlip({...})`
- If settle throws after put, leave object (audit orphan OK for pilot) — do not mark success without settle

**Controller:**

```typescript
@Get(':token/awaiting-intents')
@Throttle({ default: { limit: 30, ttl: 60_000 } })
async listAwaiting(@Param('token') token: string) {
  return this.paySessions.listAwaitingIntents(token);
}

@Post(':token/payment-intents/:intentId/slip')
@Throttle({ default: { limit: 10, ttl: 60_000 } })
@UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
async uploadSlip(
  @Param('token') token: string,
  @Param('intentId', ParseUUIDPipe) intentId: string,
  @UploadedFile() file: Express.Multer.File | undefined,
) {
  if (!file?.buffer?.length) throw new BadRequestException('file is required');
  const result = await this.paySessions.uploadSlip({
    rawToken: token,
    intentId,
    file: file.buffer,
    mimeType: file.mimetype,
  });
  return { data: result };
}
```

Ensure `@nestjs/platform-express` FileInterceptor available (already used elsewhere or add dependency if missing — check package; if no multer types, add `@types/multer` devDep).

- [ ] **Step 4: Run line-pay-session specs — PASS**

Run: `cd backend && npx jest src/line/line-pay-session.service.spec.ts --no-cache`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/src/line
git commit -m "$(cat <<'EOF'
feat(line): awaiting intents list and slip upload settle API

EOF
)"
```

---

### Task 5: LINE command `สลิป` + Rich Menu

**Files:**
- Modify: `backend/src/line/line-webhook.service.ts` (+ spec)
- Modify: `backend/src/line/line-rich-menu.template.ts` (+ spec)
- Modify: default rich-menu PNG if layout cells change (path under `backend` or `apps/merchant-web` assets used by publish — locate existing asset and regenerate or document OWNER republish)

**Interfaces:**
- Produces: webhook text `สลิป` (and optional `slip`) creates pay-session URL `${base}?session=...&mode=slip`
- Rich menu messages: `ยอด`, `งวดถัดไป`, `ประวัติ`, `จ่าย`, `สลิป`, `ช่วยเหลือ` — layout top 3 + bottom 3 equal cells

- [ ] **Step 1: Failing tests**

Webhook: message `สลิป` → `paySessions.create` + reply contains `mode=slip`.  
Rich menu template: 6 areas; includes text `สลิป`.

- [ ] **Step 2: Implement**

- Extend `FIXED_RICH_MENU_MESSAGES` and `buildFixedRichMenuBody` to 2×3 grid (each cell `floor(W/3)` with last column absorbing remainder; two equal-height rows).
- In webhook command switch, handle `สลิป` / `slip` like `PAY` but append `&mode=slip` to `payUrl` (or build URL in handler).
- HELP text mentions สลิป.
- Note in commit/docs: OWNER must re-publish Rich Menu after deploy; update PNG art for sixth button if asset is static.

- [ ] **Step 3: Run specs — PASS**

Run: `cd backend && npx jest src/line/line-webhook.service.spec.ts src/line/line-rich-menu.template.spec.ts --no-cache`  
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add backend/src/line
git commit -m "$(cat <<'EOF'
feat(line): slip menu command and six-cell rich menu

EOF
)"
```

---

### Task 6: LINE pay page — slip mode + upload

**Files:**
- Modify: `apps/merchant-web/src/line-pay-page.tsx`
- Modify: `apps/merchant-web/src/line-pay-page.spec.tsx`
- Modify: `apps/merchant-web/src/main.tsx` (pass `mode` from query if needed)

**Interfaces:**
- Consumes: `GET awaiting-intents`, `POST .../slip`
- UI: `mode=slip` lists awaiting by **contractNumber** + amount; file input; success shows received (no UUID). Normal pay mode after QR shows “อัปโหลดสลิปหากยังไม่ยืนยัน” uploading to current intent.

- [ ] **Step 1: Failing component tests**

```typescript
it('in mode=slip loads awaiting intents and uploads file to slip endpoint', async () => {});
it('after creating intent shows slip upload that posts multipart', async () => {});
```

- [ ] **Step 2: Implement UI**

- Read `mode` from `URLSearchParams` (`slip` vs default pay).
- Slip mode: fetch awaiting list; each row shows contract number + ฿amount + expiry hint; `<input type="file" accept="image/jpeg,image/png,image/webp" />` + submit.
- Pay mode: keep existing QR flow; below QR add upload control bound to `intent.id`.
- On success: Thai copy e.g. `รับชำระแล้ว` + amount; clear file input.
- Errors: map `INTENT_EXPIRED` / `INTENT_NOT_AWAITING` to Thai strings.

- [ ] **Step 3: Run**

Run: `cd apps/merchant-web && npm test -- --run line-pay-page.spec.tsx`  
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add apps/merchant-web/src/line-pay-page.tsx apps/merchant-web/src/line-pay-page.spec.tsx apps/merchant-web/src/main.tsx
git commit -m "$(cat <<'EOF'
feat(merchant-web): LINE pay slip upload UI

EOF
)"
```

---

### Task 7: Merchant collect — dual rail (Stripe + Direct QR)

**Files:**
- Modify: `apps/merchant-web/src/App.tsx` (contract collect panel)
- Modify: `apps/merchant-web/src/i18n.ts`
- Add/modify: component test covering rail switch if one exists (or add focused test file `contract-collect-rails.spec.tsx`)

**Interfaces:**
- UI state: `collectRail: 'STRIPE' | 'DIRECT_QR'`
- Stripe: `POST /api/v1/contracts/:id/payment-intents` + `Idempotency-Key`; show QR from `qrPayload`; poll or show “รอ webhook / ลูกค้าอัปโหลดสลิปใน LINE”; **no** staff confirm button for Stripe
- Direct QR: keep current generate + `PROMPTPAY_QR` confirm
- CASH/TRANSFER unchanged

- [ ] **Step 1: Failing UI test**

Mock API: selecting Stripe calls `payment-intents`; selecting Direct calls `direct-promptpay-qr`; confirm button only for Direct.

- [ ] **Step 2: Implement**

- Toggle or segmented control labels via i18n (`contracts.railStripe`, `contracts.railDirectQr`).
- Stripe path mirrors pre-D-095 PromptPay intent display (imageUrlPng / payload); info alert that receive is automatic.
- Do not re-enable Embedded Checkout card rail in this slice (YAGNI; D-087 remains available elsewhere if already routed).

- [ ] **Step 3: Run merchant-web tests for collect/i18n**

Run: `cd apps/merchant-web && npm test -- --run`  
Expected: PASS (or targeted specs if full suite too heavy — at least new + existing collect-related)

- [ ] **Step 4: Commit**

```bash
git add apps/merchant-web/src/App.tsx apps/merchant-web/src/i18n.ts apps/merchant-web/src/*collect*
git commit -m "$(cat <<'EOF'
feat(merchant-web): restore Stripe collect rail beside direct QR

EOF
)"
```

---

### Task 8: Docs — D-102 + CURRENT-PHASE

**Files:**
- Modify: `docs/project-management/DECISION-LOG.md`
- Modify: `docs/roadmap/CURRENT-PHASE.md`
- Modify: `docs/superpowers/specs/2026-12-08-auto-receive-payment-stripe-slip-design.md` (Status → Implemented when done)

- [ ] **Step 1: Add D-102**

| D-102 | 2026-12-08 | **Auto-receive installment (Stripe + slip fallback):** Merchant collect offers Stripe PromptPay (webhook auto-settle) alongside Direct shop QR (staff `PROMPTPAY_QR`). `PaymentIntent.expiresAt` (30m). LINE `สลิป` / Rich Menu + `/line-pay?mode=slip` uploads image; settle via shared path with `providerEventId=slip:<intentId>` (amount=intent, no OCR). Idempotent vs webhook. Does not revoke D-095; no OCR/Omise/Flutter slip | Missed Stripe webhooks blocked receive; staff confirm too slow for Stripe rail | Accepted |

- [ ] **Step 2: CURRENT-PHASE bullet** under production readiness / next — note migration `20261208180000_payment_intent_expires_slip_proof`, republish LINE rich menu, `PAYMENT_SLIP_STORAGE_ROOT`.

- [ ] **Step 3: Commit**

```bash
git add docs/project-management/DECISION-LOG.md docs/roadmap/CURRENT-PHASE.md docs/superpowers/specs/2026-12-08-auto-receive-payment-stripe-slip-design.md
git commit -m "$(cat <<'EOF'
docs: record D-102 auto-receive Stripe + slip fallback

EOF
)"
```

---

## Spec coverage check

| Spec item | Task |
|-----------|------|
| P-1 dual rails | Task 7 |
| P-2 Stripe webhook primary | Task 3 (preserve) |
| P-3 slip only AWAITING Stripe intents | Tasks 3–4 |
| P-4 LINE only | Tasks 4–6 |
| P-5 amount=intent, no OCR | Tasks 3–4 |
| P-6 immediate auto-receive | Task 3 |
| P-7 until expiry | Tasks 2–4 |
| P-8 expiresAt | Tasks 1–2 |
| P-9 `slip:<intentId>` idempotency | Task 3 |
| P-10 PaymentSlipProof | Tasks 1, 3–4 |
| P-11 Rich Menu สลิป | Task 5 |
| P-12 no UUID in UI | Tasks 6–7 |
| P-13 Stripe down → Direct OK | Task 7 |
| P-14 D-xxx | Task 8 |
| Tests listed in spec | Tasks 2–7 |

## Placeholder / consistency notes

- TTL locked at **30 minutes** (`INSTALLMENT_INTENT_TTL_MS`).
- Slip settle amount always `intent.amount`.
- Webhook vs slip ordering covered in Task 3 tests.
- Rich menu PNG may lag code areas — OWNER republish required (Task 5/8).
