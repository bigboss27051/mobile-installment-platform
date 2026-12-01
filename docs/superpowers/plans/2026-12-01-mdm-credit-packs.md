# MDM Credit Packs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship prepaid tenant MDM credits (pack catalog, PromptPay purchase, wallet reserve/commit, enrollment hard-gate, merchant + super-admin surfaces) without touching installment FIFO allocation.

**Architecture:** New Nest `mdm-credits` module owns catalog, wallet, purchases, and a `MdmCreditWalletPort` used by `EnrollmentService` / `DeviceLifecycleService`. Purchases use `PaymentGatewayPort.createPromptPayIntent` with metadata pointing at `MdmCreditPurchase.id`; webhook branch grants credits and posts `LedgerDomain.SAAS` (no `allocateFifo`). Merchant Web adds a credits page; Super Admin catalog/adjust is role-gated in the same app (no new SPA).

**Tech Stack:** NestJS, Prisma/Postgres (`Decimal` money, `Int` credits), Jest, existing sandbox/Stripe PromptPay adapters, Merchant Web React/MUI.

**Spec:** [../specs/2026-12-01-mdm-credit-packs-design.md](../specs/2026-12-01-mdm-credit-packs-design.md) · **Decision:** D-089

---

## File map

| Path | Responsibility |
|------|----------------|
| `backend/prisma/schema.prisma` + migration | Packages, wallet, wallet txns, purchases; optional `PaymentIntentPurpose` **or** purchase-owned provider fields (prefer purchase-owned — see Task 1) |
| `backend/prisma/seed-mdm-credit-packages.ts` (or seed section) | Seed 8 packs |
| `backend/src/mdm-credits/*` | Module: catalog, wallet, purchase, admin adjust, controllers/DTOs |
| `backend/src/common/authz/permissions.ts` | New `mdmCredits.*` permissions |
| `backend/src/payments/payments.service.ts` | Webhook branch: settle MDM purchase → call credits service |
| `backend/src/devices/enrollment.service.ts` | Reserve on `create`; release on cancel/expire |
| `backend/src/devices/device-lifecycle.service.ts` | Commit on `bindContract`; gate activate if needed |
| `apps/merchant-web/src/*` | Credits page + admin catalog/adjust pages; App nav |
| `docs/project-management/DECISION-LOG.md` | D-089 (if not already) |
| `docs/roadmap/CURRENT-PHASE.md` | Note R3 prepaid credits in parallel track when shipped |

---

### Task 1: Prisma schema + migration

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/migrations/YYYYMMDDHHMMSS_mdm_credit_packs/migration.sql`
- Modify: `Tenant` relations

- [ ] **Step 1: Add enums + models**

Prefer **purchase-owned** PromptPay state (do **not** require `PaymentIntent.contractId` nullability). Installment `PaymentIntent` stays contract-scoped.

```prisma
enum MdmCreditPurchaseStatus {
  CREATED
  AWAITING_PROVIDER
  SUCCEEDED
  EXPIRED
  CANCELLED
}

enum MdmCreditWalletTxnType {
  PURCHASE_GRANT
  RESERVE
  COMMIT
  RELEASE
  ADJUST
}

model MdmCreditPackage {
  id            String   @id @default(uuid()) @db.Uuid
  code          String   @unique
  nameTh        String   @map("name_th")
  baseCredits   Int      @map("base_credits")
  bonusPercent  Int      @map("bonus_percent")
  totalCredits  Int      @map("total_credits")
  priceThb      Decimal  @map("price_thb") @db.Decimal(18, 2)
  active        Boolean  @default(true)
  sortOrder     Int      @default(0) @map("sort_order")
  createdAt     DateTime @default(now()) @map("created_at")
  updatedAt     DateTime @updatedAt @map("updated_at")
  purchases     MdmCreditPurchase[]

  @@map("mdm_credit_packages")
}

model TenantMdmCreditWallet {
  tenantId         String   @id @map("tenant_id") @db.Uuid
  availableCredits Int      @default(0) @map("available_credits")
  reservedCredits  Int      @default(0) @map("reserved_credits")
  updatedAt        DateTime @updatedAt @map("updated_at")
  tenant           Tenant   @relation(fields: [tenantId], references: [id])

  @@map("tenant_mdm_credit_wallets")
}

model MdmCreditPurchase {
  id              String                  @id @default(uuid()) @db.Uuid
  tenantId        String                  @map("tenant_id") @db.Uuid
  packageId       String?                 @map("package_id") @db.Uuid
  // snapshot at checkout
  packageCode     String                  @map("package_code")
  packageNameTh   String                  @map("package_name_th")
  baseCredits     Int                     @map("base_credits")
  bonusPercent    Int                     @map("bonus_percent")
  totalCredits    Int                     @map("total_credits")
  priceThb        Decimal                 @map("price_thb") @db.Decimal(18, 2)
  status          MdmCreditPurchaseStatus @default(CREATED)
  idempotencyKey  String                  @map("idempotency_key")
  provider        String
  providerRef     String?                 @map("provider_ref")
  qrPayloadJson   Json?                   @map("qr_payload_json")
  expiresAt       DateTime                @map("expires_at")
  providerEventId String?                 @unique @map("provider_event_id")
  createdByUserId String                  @map("created_by_user_id") @db.Uuid
  createdAt       DateTime                @default(now()) @map("created_at")
  updatedAt       DateTime                @updatedAt @map("updated_at")
  tenant          Tenant                  @relation(fields: [tenantId], references: [id])
  package         MdmCreditPackage?       @relation(fields: [packageId], references: [id])
  createdBy       User                    @relation(fields: [createdByUserId], references: [id])
  walletTxns      MdmCreditWalletTxn[]

  @@unique([tenantId, idempotencyKey])
  @@index([tenantId, status])
  @@index([providerRef])
  @@map("mdm_credit_purchases")
}

model MdmCreditWalletTxn {
  id                   String                 @id @default(uuid()) @db.Uuid
  tenantId             String                 @map("tenant_id") @db.Uuid
  type                 MdmCreditWalletTxnType
  availableDelta       Int                    @map("available_delta")
  reservedDelta        Int                    @map("reserved_delta")
  availableAfter       Int                    @map("available_after")
  reservedAfter        Int                    @map("reserved_after")
  reason               String?
  displayRef           String?                @map("display_ref")
  purchaseId           String?                @map("purchase_id") @db.Uuid
  enrollmentSessionId  String?                @map("enrollment_session_id") @db.Uuid
  deviceId             String?                @map("device_id") @db.Uuid
  contractId           String?                @map("contract_id") @db.Uuid
  createdByUserId      String?                @map("created_by_user_id") @db.Uuid
  createdAt            DateTime               @default(now()) @map("created_at")
  tenant               Tenant                 @relation(fields: [tenantId], references: [id])
  purchase             MdmCreditPurchase?     @relation(fields: [purchaseId], references: [id])

  @@index([tenantId, createdAt])
  @@unique([enrollmentSessionId, type]) // one RESERVE and one COMMIT/RELEASE pattern — see Step 2 note
  @@map("mdm_credit_wallet_txns")
}
```

**Unique constraint note:** Postgres unique on `(enrollmentSessionId, type)` allows RESERVE + COMMIT for same session. RELEASE uses type RELEASE. Do **not** unique only on `enrollmentSessionId`.

Also add nullable `mdmCreditReservationTxnId` on `DeviceEnrollmentSession` **or** look up RESERVE txn by `enrollmentSessionId` — prefer lookup by session id (no session column change required if txn stores it).

Wire `Tenant` / `User` relation arrays.

- [ ] **Step 2: Migrate**

Run: `cd backend && npx prisma migrate dev --name mdm_credit_packs`  
Expected: migration applied; client generated.

- [ ] **Step 3: Commit**

```bash
git add backend/prisma
git commit -m "feat(mdm-credits): add package, wallet, purchase schema"
```

---

### Task 2: Permissions + module skeleton

**Files:**
- Modify: `backend/src/common/authz/permissions.ts`
- Modify: `backend/src/common/authz/permissions.spec.ts`
- Create: `backend/src/mdm-credits/mdm-credits.module.ts`
- Modify: `backend/src/app.module.ts`

- [ ] **Step 1: Failing permission tests**

```typescript
it('owner can purchase and read mdm credits; staff read-only', () => {
  expect(hasPermission(PlatformRole.MERCHANT_OWNER, 'mdmCredits.purchase')).toBe(true);
  expect(hasPermission(PlatformRole.MERCHANT_OWNER, 'mdmCredits.read')).toBe(true);
  expect(hasPermission(PlatformRole.MERCHANT_STAFF, 'mdmCredits.read')).toBe(true);
  expect(hasPermission(PlatformRole.MERCHANT_STAFF, 'mdmCredits.purchase')).toBe(false);
  expect(hasPermission(PlatformRole.SUPER_ADMIN, 'mdmCredits.catalog.manage')).toBe(true);
  expect(hasPermission(PlatformRole.SUPER_ADMIN, 'mdmCredits.adjust')).toBe(true);
  expect(hasPermission(PlatformRole.MERCHANT_OWNER, 'mdmCredits.adjust')).toBe(false);
});
```

- [ ] **Step 2: Implement permissions**

Add to `PERMISSIONS`:
`'mdmCredits.read' | 'mdmCredits.purchase' | 'mdmCredits.catalog.manage' | 'mdmCredits.adjust'`

- Staff: include `mdmCredits.read` only.
- Owner: `read` + `purchase` (not catalog/adjust).
- Super Admin: all four (extend `permissionsForRole` so SUPER_ADMIN is not identical to OWNER — **change** current behavior that aliases SUPER_ADMIN → OWNER_PERMS; give SUPER_ADMIN `OWNER_PERMS` **plus** catalog/adjust, or a dedicated `SUPER_ADMIN_PERMS` list).

- [ ] **Step 3: Empty module registered in `AppModule`**

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(mdm-credits): RBAC permissions and module shell"
```

---

### Task 3: Wallet service (ensure / reserve / commit / release / adjust) — TDD

**Files:**
- Create: `backend/src/mdm-credits/mdm-credit-wallet.service.ts`
- Create: `backend/src/mdm-credits/mdm-credit-wallet.service.spec.ts`

- [ ] **Step 1: Write failing tests** (use Prisma test DB or existing Nest testing pattern in repo)

Cover at minimum:

1. `ensureWallet` creates zero balance row  
2. `reserve(tenantId, enrollmentSessionId, displayRef)` decrements available, increments reserved; throws `MDM_CREDITS_REQUIRED` at 0  
3. Second reserve same session is idempotent (same txn)  
4. `commit` moves reserved → spent (reserved−1, available unchanged); idempotent  
5. `release` returns reserved → available  
6. `adjust` (+/−) requires reason; never leaves available+reserved inconsistent; no negative available  
7. Tenant A cannot mutate tenant B wallet (isolation)

- [ ] **Step 2: Implement with `prisma.$transaction` + row lock**

```typescript
await tx.$queryRaw`SELECT 1 FROM tenant_mdm_credit_wallets WHERE tenant_id = ${tenantId}::uuid FOR UPDATE`;
```

Apply deltas; append `MdmCreditWalletTxn`; enforce `availableCredits >= 0` and `reservedCredits >= 0`.

- [ ] **Step 3: Run tests — expect PASS**

Run: `cd backend && npx jest src/mdm-credits/mdm-credit-wallet.service.spec.ts --runInBand`

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(mdm-credits): wallet reserve commit release adjust"
```

---

### Task 4: Catalog seed + list/update APIs

**Files:**
- Create: `backend/src/mdm-credits/mdm-credit-catalog.service.ts` (+ spec)
- Create: `backend/src/mdm-credits/mdm-credit-catalog.controller.ts`
- Create DTOs under `backend/src/mdm-credits/dto/`
- Seed helper invoked from existing seed script or one-shot migration SQL `INSERT`

Seed rows (code examples): `PKG_30` … `PKG_1000` with totals/prices from spec.

- [ ] **Step 1: Failing tests** — list active packages ordered by `sortOrder`; super-admin update `priceThb` / `active`; merchant cannot PATCH

- [ ] **Step 2: Implement**

Routes (versioned under `/api/v1`):

- `GET /mdm-credits/packages` — auth, `mdmCredits.read`, active only for merchants; super-admin may `?includeInactive=1`
- `PATCH /mdm-credits/packages/:id` — `mdmCredits.catalog.manage`
- `POST /mdm-credits/packages` — optional create for super-admin (or seed-only in v1; if skip POST, document)

- [ ] **Step 3: Commit**

```bash
git commit -m "feat(mdm-credits): catalog seed and APIs"
```

---

### Task 5: Purchase + PromptPay + webhook grant — TDD

**Files:**
- Create: `backend/src/mdm-credits/mdm-credit-purchase.service.ts` (+ spec)
- Create: `backend/src/mdm-credits/mdm-credit-purchase.controller.ts`
- Modify: `backend/src/payments/payments.service.ts` (+ spec cases)
- Modify: sandbox webhook path if it only resolves installment intents

**Constants:** `PURCHASE_TTL_MS = 30 * 60 * 1000`

- [ ] **Step 1: Failing tests**

1. Owner creates purchase → snapshot fields → gateway called with `priceThb` string → status `AWAITING_PROVIDER`  
2. Second pending purchase for same tenant → `ConflictException` `MDM_CREDIT_PURCHASE_PENDING`  
3. Staff → forbidden  
4. `settlePurchaseFromWebhook({ providerRef, providerEventId, amount })` grants `totalCredits` once; replay same `providerEventId` no-ops  
5. Catalog price change after create does not change grant/amount  
6. Expired purchase not grantable  
7. On success: wallet available += totalCredits; `PURCHASE_GRANT` txn; **and** SAAS money journal:

```typescript
// Inside same DB transaction as grant — either:
// (A) Create minimal PaymentIntent? NO — avoid contractId.
// (B) Preferred v1: table SaasLedgerEntry { tenantId, purchaseId, domain SAAS implied, direction, accountCode, amount }
// (C) Or reuse LedgerEntry only if you add a parallel money txn model without schedule allocation.
```

**Decide in implementation (locked here):** add slim model `MdmCreditMoneyLedgerEntry` (not installment `ledger_entries`) with `domain` conceptually SAAS, accounts e.g. `SAAS_CASH_CLEARING` / `SAAS_DEFERRED_REVENUE`, paired DEBIT/CREDIT for `priceThb`. Keeps MODULE-DEPENDENCIES rule 4. Document that reserved `LedgerDomain.SAAS` on installment `LedgerEntry` remains unused until a later unification — **or** if product insists on enum on existing table, make `PaymentIntent.contractId` optional + `purpose` in a follow-up task; do not block v1 wallet.

Update schema Task 1 if `MdmCreditMoneyLedgerEntry` was omitted — add in this task’s migration amend:

```prisma
model MdmCreditMoneyLedgerEntry {
  id         String          @id @default(uuid()) @db.Uuid
  tenantId   String          @map("tenant_id") @db.Uuid
  purchaseId String          @map("purchase_id") @db.Uuid
  direction  LedgerDirection
  accountCode String         @map("account_code")
  amount     Decimal         @db.Decimal(18, 2)
  createdAt  DateTime        @default(now()) @map("created_at")
  // relations...
  @@index([tenantId, purchaseId])
  @@map("mdm_credit_money_ledger_entries")
}
```

- [ ] **Step 2: Implement `createPurchase`**

```typescript
async createPurchase(ctx, packageId, idempotencyKey) {
  // role via guard
  // reject if existing AWAITING_PROVIDER for tenant
  // load active package; snapshot; expiresAt = now+30m
  // gateway.createPromptPayIntent({ amount: priceThb, ... metadata purchaseId })
  // store providerRef + qrPayloadJson
}
```

Wire gateway input: extend `CreatePromptPayIntentInput` with optional `purpose: 'MDM_CREDITS'` and `referenceId: purchase.id` if adapters need it for webhook correlation; sandbox must return a ref you can look up.

- [ ] **Step 3: Webhook integration**

In `PaymentsService.handleProviderWebhook` (and sandbox equivalent), **before** installment allocate:

```typescript
const creditPurchase = await this.mdmCreditPurchaseService.findAwaitingByProviderRef(parsed.providerRef);
if (creditPurchase) {
  await this.mdmCreditPurchaseService.settleFromWebhook(parsed);
  return; // do not allocateFifo
}
```

- [ ] **Step 4: Expire job or lazy expire**

On create/list/settle: if `now > expiresAt && AWAITING_PROVIDER` → mark `EXPIRED`.

- [ ] **Step 5: Routes**

- `POST /mdm-credits/purchases` — Idempotency-Key header, body `{ packageId }`  
- `GET /mdm-credits/purchases/pending`  
- `GET /mdm-credits/wallet` — `{ availableCredits, reservedCredits, lowBalance: available <= 5 }`  
- `GET /mdm-credits/wallet/txns` — paginated human `displayRef`

- [ ] **Step 6: Commit**

```bash
git commit -m "feat(mdm-credits): PromptPay purchase and webhook grant"
```

---

### Task 6: Enrollment reserve + bind commit + swap debit — TDD

**Files:**
- Modify: `backend/src/devices/enrollment.service.ts` (+ spec)
- Modify: `backend/src/devices/device-lifecycle.service.ts` (+ spec)
- Modify: `backend/src/devices/devices.module.ts` — import `MdmCreditsModule`

- [ ] **Step 1: Failing tests**

1. `EnrollmentService.create` with available 0 → `ConflictException` / business code `MDM_CREDITS_REQUIRED`  
2. create with available 1 → reserve; available 0 reserved 1  
3. `cancel` session → release  
4. session expire path (whatever existing expire uses) → release if RESERVE without COMMIT  
5. `bindContract` success → commit; second bind same device+contract no second commit  
6. bind **new** device/IMEI to contract that already consumed a credit historically → reserve/commit another credit (swap)  
7. Devices bound before wallet feature: no automatic backfill debit (grandfather = simply no txn exists)

**Swap detection:** if contract already has an `ACTIVE` binding to a different `deviceId`/`imei`, treat as new consumption (existing unbind flow + new enroll already creates new session → new reserve). Ensure unbind does **not** release/refund committed credits (Q17).

- [ ] **Step 2: Implement hooks**

```typescript
// enrollment.service create — after validations, before session insert:
await this.wallet.reserve({
  tenantId,
  enrollmentSessionId: previewId or create session id first in txn,
  displayRef: contract.contractNumber,
  createdByUserId: ctx.userId,
});
```

Prefer **one transaction**: create session row + reserve together so session id exists for txn FK.

```typescript
// bindContract — after successful bind:
await this.wallet.commit({ enrollmentSessionId, deviceId, contractId, displayRef });
```

If bind without enrollment session id in context, resolve latest session for device/contract or commit via deviceId lookup of open RESERVE.

- [ ] **Step 3: activate gate**

If activate can occur without prior reserve, check `available + existing reserve for this flow >= 1` or require enrollment path only. Spec: gate enroll create primary; activate/bind must not proceed without a RESERVE or available credit.

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(mdm-credits): gate enrollment and commit on bind"
```

---

### Task 7: Super Admin adjust API

**Files:**
- Create: `backend/src/mdm-credits/mdm-credit-admin.controller.ts`
- Extend wallet service adjust already done in Task 3

- [ ] **Step 1: Tests** — adjust +5 with reason; missing reason 400; owner 403; isolation

- [ ] **Step 2: Route**

`POST /mdm-credits/tenants/:tenantId/adjust`  
Body: `{ delta: number, reason: string }`  
Permission: `mdmCredits.adjust`  
`displayRef`: reason truncated / `ปรับมือ`

- [ ] **Step 3: Commit**

```bash
git commit -m "feat(mdm-credits): super admin manual adjust"
```

---

### Task 8: Merchant Web — credits page

**Files:**
- Create: `apps/merchant-web/src/credits-page.tsx` (+ test if page tests exist)
- Modify: `apps/merchant-web/src/App.tsx` — page `'credits'`
- Modify: API client helper used by other pages
- i18n / Thai labels: แพ็กเครดิต MDM, เครดิตคงเหลือ, จองอยู่, ซื้อแพ็ก, ใกล้หมด

- [ ] **Step 1: UI**

- Show available / reserved; banner if `lowBalance`  
- List active packages: name, total credits, price (no UUID)  
- Owner: buy → show PromptPay QR from purchase response; poll wallet or pending until succeeded/expired  
- Staff: read-only packages + balance; hide buy  
- History table: type label Thai, displayRef, deltas, time  

- [ ] **Step 2: Manual smoke** against local API

- [ ] **Step 3: Commit**

```bash
git commit -m "feat(merchant-web): MDM credit purchase page"
```

---

### Task 9: Merchant Web — Super Admin catalog + adjust

**Files:**
- Create: `apps/merchant-web/src/platform-mdm-credits-page.tsx`
- Modify: `App.tsx` — show nav item only when `role === 'SUPER_ADMIN'`

- [ ] **Step 1:** List packages editable fields; save PATCH  
- [ ] **Step 2:** Tenant id input **or** tenant picker if one exists; adjust form with reason  
- [ ] **Step 3:** Commit

```bash
git commit -m "feat(merchant-web): super admin MDM credit catalog and adjust"
```

---

### Task 10: Docs closeout

**Files:**
- `docs/project-management/DECISION-LOG.md` — D-089  
- `docs/roadmap/CURRENT-PHASE.md` — parallel R3 note  
- Spec status already Approved  

- [ ] **Step 1: Ensure D-089 row exists** (see below)  
- [ ] **Step 2: Short CURRENT-PHASE bullet** — prepaid MDM credits software path; not a claim of live SaaS billing ops complete  
- [ ] **Step 3: Commit**

```bash
git commit -m "docs: D-089 MDM credit packs and phase note"
```

---

## D-089 text (for DECISION-LOG)

| ID | Date | Decision | Rationale | Status |
|----|------|----------|-----------|--------|
| D-089 | 2026-12-01 | **Prepaid MDM credits (v1):** tenant wallet; 1 credit = 1 new device↔contract bind (shared Android/iOS); packs seed base×270 THB with bonus as extra credits; PromptPay purchase with snapshot + 30m TTL; reserve on enroll / commit on bind / release on cancel; hard-gate at 0; no expiry/refunds/transfer/subscription; Super Admin catalog+manual adjust; grandfather existing binds; money journal separate from installment FIFO (`MdmCreditMoneyLedgerEntry` or equivalent) | R3 SaaS metering for MDM seats without mixing installment allocation | Accepted |

---

## Self-review

| Spec item | Task |
|-----------|------|
| Pack catalog + bonus math | 1, 4 |
| Tenant wallet + history | 3, 5, 8 |
| PromptPay + idempotent grant | 5 |
| Reserve/commit/release + race | 3, 6 |
| Enroll gate / swap / no unenroll refund | 6 |
| Owner-only buy; staff read | 2, 5, 8 |
| Pending one; snapshot | 5 |
| Super Admin catalog/adjust | 4, 7, 9 |
| Grandfather | 6 |
| Low balance ≤5 | 5, 8 |
| No UUID in UI | 8, 9 |
| Tenant isolation tests | 3, 5, 7 |

**Placeholder scan:** none intentional — implementers must add `MdmCreditMoneyLedgerEntry` in Task 5 if omitted from Task 1 migration (amend migration once, don’t leave TODO).

**Type consistency:** use `MdmCreditWalletTxnType` / `MdmCreditPurchaseStatus` names above everywhere; error code `MDM_CREDITS_REQUIRED`, `MDM_CREDIT_PURCHASE_PENDING`.

---

## Out of scope reminders

- LINE notify, VAT invoices, self-serve refund, subscription entitlements, Omise, claiming production SaaS billing complete
