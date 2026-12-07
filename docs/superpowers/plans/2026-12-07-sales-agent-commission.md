# Sales Agent Commission Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `SALES_AGENT` registration/approval, invite-code tenant attribution, immediate commission accrual on MDM pack purchases, manual withdraw requests, and SA-approved backfill — all in merchant-web + Nest APIs (D-099).

**Architecture:** New Nest `sales` module owns agent profiles, attributions, commission wallet/entries, withdraw + backfill requests. Accrue hooks into `MdmCreditPurchaseService.trySettleFromWebhook` after successful grant (idempotent on `mdmCreditPurchaseId`). Attribution binds at `register-owner` (`ref`) or OWNER claim. Merchant Web adds Sale portal + SA Sales hub + OWNER claim UI in the same app (role-gated).

**Tech Stack:** NestJS, Prisma/Postgres (`Decimal` money), Jest, bcrypt auth, Merchant Web React/MUI.

**Spec:** [../specs/2026-12-07-sales-agent-commission-design.md](../specs/2026-12-07-sales-agent-commission-design.md) · **Decision:** D-099

---

## File map

| Path | Responsibility |
|------|----------------|
| `backend/prisma/schema.prisma` + migration | `SALES_AGENT` role; sales enums/models; Tenant/User relations |
| `backend/src/sales/human-ids.ts` (+ spec) | `SA000001`, `SW000001`, invite `SALE-XXXXXX` |
| `backend/src/sales/sales-commission-math.ts` (+ spec) | `% × price` half-up 2dp |
| `backend/src/sales/sales-agent.service.ts` (+ spec) | Register, approve/reject, suspend, rate, rotate code, SA create |
| `backend/src/sales/sales-attribution.service.ts` (+ spec) | Bind on register/claim/SA assign; unbind/reassign |
| `backend/src/sales/sales-commission.service.ts` (+ spec) | Accrue, wallet, backfill approve |
| `backend/src/sales/sales-withdraw.service.ts` (+ spec) | Request / cancel / SA settle |
| `backend/src/sales/sales.controller.ts` | Sale `me` + public register |
| `backend/src/sales/sales-admin.controller.ts` | SUPER_ADMIN hub APIs |
| `backend/src/sales/sales-attribution.controller.ts` | OWNER claim + backfill request |
| `backend/src/sales/dto/*` | Validated DTOs |
| `backend/src/sales/sales.module.ts` | Wire module |
| `backend/src/common/authz/permissions.ts` (+ spec) | `sales.*` permissions + `SALES_AGENT` grants |
| `backend/src/auth/*`, `backend/src/tenants/*` | Optional `inviteCode`/`ref` on register-owner |
| `backend/src/mdm-credits/mdm-credit-purchase.service.ts` (+ spec) | Call accrue after SUCCEEDED grant |
| `backend/src/app.module.ts` | Import `SalesModule` |
| `apps/merchant-web/src/marketing/*` | `/sales/register`, register `?ref=` |
| `apps/merchant-web/src/sales-portal-page.tsx` (+ spec) | Sale dashboard |
| `apps/merchant-web/src/sales-admin-page.tsx` (+ spec) | SA hub |
| `apps/merchant-web/src/shop-setup-page.tsx` or settings slice | OWNER claim code UI |
| `apps/merchant-web/src/App.tsx`, `api.ts`, `i18n.ts` | Routing / API / copy |
| `docs/product/USER-ROLES.md` | Align `SALES_AGENT` with D-099 |

---

### Task 1: Prisma schema + migration

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/migrations/<timestamp>_sales_agent_commission/migration.sql`

- [ ] **Step 1: Extend enums + add models**

Add `SALES_AGENT` to `PlatformRole`.

```prisma
enum SalesAgentApplicationStatus {
  PENDING
  APPROVED
  REJECTED
}

enum SalesAttributionBoundVia {
  REGISTER_REF
  OWNER_CLAIM
  SA_ASSIGN
}

enum SalesCommissionSourceType {
  PURCHASE
  BACKFILL
}

enum SalesWithdrawStatus {
  PENDING
  PAID
  REJECTED
  CANCELLED
}

enum SalesBackfillStatus {
  PENDING
  APPROVED
  REJECTED
}

enum SalesAuditAction {
  AGENT_REGISTER
  AGENT_APPROVE
  AGENT_REJECT
  AGENT_SUSPEND
  AGENT_UNSUSPEND
  AGENT_RATE_CHANGE
  INVITE_ROTATE
  ATTRIBUTION_BIND
  ATTRIBUTION_UNBIND
  COMMISSION_ACCRUE
  WITHDRAW_REQUEST
  WITHDRAW_CANCEL
  WITHDRAW_PAID
  WITHDRAW_REJECT
  BACKFILL_REQUEST
  BACKFILL_APPROVE
  BACKFILL_REJECT
}

model SalesAgentProfile {
  id                     String                       @id @default(uuid()) @db.Uuid
  userId                 String                       @unique @map("user_id") @db.Uuid
  agentNumber            String                       @unique @map("agent_number")
  applicationStatus      SalesAgentApplicationStatus  @map("application_status")
  commissionRatePercent  Decimal?                     @map("commission_rate_percent") @db.Decimal(5, 2)
  inviteCode             String?                      @unique @map("invite_code")
  suspendedAt            DateTime?                    @map("suspended_at")
  approvedAt             DateTime?                    @map("approved_at")
  rejectedAt             DateTime?                    @map("rejected_at")
  rejectionReason        String?                      @map("rejection_reason")
  bankName               String?                      @map("bank_name")
  bankAccountNumber      String?                      @map("bank_account_number")
  bankAccountName        String?                      @map("bank_account_name")
  availableThb           Decimal                      @default(0) @map("available_thb") @db.Decimal(18, 2)
  pendingWithdrawThb     Decimal                      @default(0) @map("pending_withdraw_thb") @db.Decimal(18, 2)
  createdAt              DateTime                     @default(now()) @map("created_at")
  updatedAt              DateTime                     @updatedAt @map("updated_at")
  user                   User                         @relation(fields: [userId], references: [id], onDelete: Cascade)
  attributions           TenantSalesAttribution[]
  commissions            SalesCommissionEntry[]
  withdrawals            SalesWithdrawRequest[]
  backfills              SalesCommissionBackfillRequest[]

  @@map("sales_agent_profiles")
}

model TenantSalesAttribution {
  id               String                  @id @default(uuid()) @db.Uuid
  tenantId         String                  @map("tenant_id") @db.Uuid
  salesAgentUserId String                  @map("sales_agent_user_id") @db.Uuid
  boundAt          DateTime                @default(now()) @map("bound_at")
  boundVia         SalesAttributionBoundVia @map("bound_via")
  inviteCodeUsed   String?                 @map("invite_code_used")
  unboundAt        DateTime?               @map("unbound_at")
  unboundReason    String?                 @map("unbound_reason")
  tenant           Tenant                  @relation(fields: [tenantId], references: [id])
  salesAgent       User                    @relation(fields: [salesAgentUserId], references: [id])
  profile          SalesAgentProfile       @relation(fields: [salesAgentUserId], references: [userId])

  @@index([salesAgentUserId])
  @@index([tenantId, unboundAt])
  @@map("tenant_sales_attributions")
}

model SalesCommissionEntry {
  id                   String                    @id @default(uuid()) @db.Uuid
  salesAgentUserId     String                    @map("sales_agent_user_id") @db.Uuid
  tenantId             String                    @map("tenant_id") @db.Uuid
  sourceType           SalesCommissionSourceType @map("source_type")
  mdmCreditPurchaseId  String                    @unique @map("mdm_credit_purchase_id") @db.Uuid
  purchasePriceThb     Decimal                   @map("purchase_price_thb") @db.Decimal(18, 2)
  ratePercent          Decimal                   @map("rate_percent") @db.Decimal(5, 2)
  commissionThb        Decimal                   @map("commission_thb") @db.Decimal(18, 2)
  backfillRequestId    String?                   @map("backfill_request_id") @db.Uuid
  createdAt            DateTime                  @default(now()) @map("created_at")
  salesAgent           User                      @relation(fields: [salesAgentUserId], references: [id])
  profile              SalesAgentProfile         @relation(fields: [salesAgentUserId], references: [userId])
  tenant               Tenant                    @relation(fields: [tenantId], references: [id])
  purchase             MdmCreditPurchase         @relation(fields: [mdmCreditPurchaseId], references: [id])
  backfillRequest      SalesCommissionBackfillRequest? @relation(fields: [backfillRequestId], references: [id])

  @@index([salesAgentUserId, createdAt])
  @@map("sales_commission_entries")
}

model SalesWithdrawRequest {
  id                String              @id @default(uuid()) @db.Uuid
  requestNumber     String              @unique @map("request_number")
  salesAgentUserId  String              @map("sales_agent_user_id") @db.Uuid
  amountThb         Decimal             @map("amount_thb") @db.Decimal(18, 2)
  status            SalesWithdrawStatus @default(PENDING)
  bankName          String              @map("bank_name")
  bankAccountNumber String              @map("bank_account_number")
  bankAccountName   String              @map("bank_account_name")
  saNote            String?             @map("sa_note")
  paymentRef        String?             @map("payment_ref")
  resolvedByUserId  String?             @map("resolved_by_user_id") @db.Uuid
  resolvedAt        DateTime?           @map("resolved_at")
  createdAt         DateTime            @default(now()) @map("created_at")
  updatedAt         DateTime            @updatedAt @map("updated_at")
  salesAgent        User                @relation("SalesWithdrawAgent", fields: [salesAgentUserId], references: [id])
  profile           SalesAgentProfile   @relation(fields: [salesAgentUserId], references: [userId])
  resolvedBy        User?               @relation("SalesWithdrawResolver", fields: [resolvedByUserId], references: [id])

  @@index([salesAgentUserId, status])
  @@map("sales_withdraw_requests")
}

model SalesCommissionBackfillRequest {
  id               String              @id @default(uuid()) @db.Uuid
  tenantId         String              @map("tenant_id") @db.Uuid
  salesAgentUserId String              @map("sales_agent_user_id") @db.Uuid
  status           SalesBackfillStatus @default(PENDING)
  requestedByUserId String             @map("requested_by_user_id") @db.Uuid
  resolvedByUserId String?             @map("resolved_by_user_id") @db.Uuid
  resolvedAt       DateTime?           @map("resolved_at")
  rejectReason     String?             @map("reject_reason")
  createdAt        DateTime            @default(now()) @map("created_at")
  updatedAt        DateTime            @updatedAt @map("updated_at")
  tenant           Tenant              @relation(fields: [tenantId], references: [id])
  salesAgent       User                @relation("SalesBackfillAgent", fields: [salesAgentUserId], references: [id])
  profile          SalesAgentProfile   @relation(fields: [salesAgentUserId], references: [userId])
  requestedBy      User                @relation("SalesBackfillRequester", fields: [requestedByUserId], references: [id])
  resolvedBy       User?               @relation("SalesBackfillResolver", fields: [resolvedByUserId], references: [id])
  commissions      SalesCommissionEntry[]

  @@index([status, createdAt])
  @@map("sales_commission_backfill_requests")
}

model SalesAuditEvent {
  id               String           @id @default(uuid()) @db.Uuid
  action           SalesAuditAction
  actorUserId      String?          @map("actor_user_id") @db.Uuid
  salesAgentUserId String?          @map("sales_agent_user_id") @db.Uuid
  tenantId         String?          @map("tenant_id") @db.Uuid
  metadataJson     Json?            @map("metadata_json")
  createdAt        DateTime         @default(now()) @map("created_at")

  @@index([salesAgentUserId, createdAt])
  @@index([tenantId, createdAt])
  @@map("sales_audit_events")
}
```

**Partial unique active attribution:** Prisma cannot express “one active row per tenant” easily — enforce in service **and** add a raw SQL unique index in migration:

```sql
CREATE UNIQUE INDEX tenant_sales_attributions_active_tenant_uidx
  ON tenant_sales_attributions (tenant_id)
  WHERE unbound_at IS NULL;
```

Wire relations on `User`, `Tenant`, `MdmCreditPurchase`.

**Note on `TenantSalesAttribution.profile` FK:** Prisma relation `profile` via `salesAgentUserId → SalesAgentProfile.userId` is valid because `userId` is unique. If migrate complains, drop the `profile` relation and join via User only.

- [ ] **Step 2: Migrate**

Run: `cd backend && npx prisma migrate dev --name sales_agent_commission`  
Expected: migration applied; client generated with `SALES_AGENT` and new models.

- [ ] **Step 3: Commit**

```bash
git add backend/prisma
git commit -m "feat(sales): add SALES_AGENT role and commission schema"
```

---

### Task 2: Human ids + commission math helpers

**Files:**
- Create: `backend/src/sales/human-ids.ts`
- Create: `backend/src/sales/human-ids.spec.ts`
- Create: `backend/src/sales/sales-commission-math.ts`
- Create: `backend/src/sales/sales-commission-math.spec.ts`

- [ ] **Step 1: Failing tests for human ids**

```typescript
import { nextAgentNumber, nextWithdrawNumber, generateInviteCode } from './human-ids';

describe('sales human ids', () => {
  it('nextAgentNumber', () => {
    expect(nextAgentNumber(null)).toBe('SA000001');
    expect(nextAgentNumber('SA000001')).toBe('SA000002');
  });

  it('nextWithdrawNumber', () => {
    expect(nextWithdrawNumber(null)).toBe('SW000001');
    expect(nextWithdrawNumber('SW000099')).toBe('SW000100');
  });

  it('generateInviteCode shape', () => {
    expect(generateInviteCode()).toMatch(/^SALE-[A-Z0-9]{6}$/);
  });
});
```

- [ ] **Step 2: Implement** (mirror `backend/src/contracts/contract-number.ts`)

```typescript
const AGENT_PATTERN = /^SA(\d+)$/;
const WITHDRAW_PATTERN = /^SW(\d+)$/;

export function nextAgentNumber(current: string | null | undefined): string {
  const match = current?.match(AGENT_PATTERN);
  const parsed = match ? Number(match[1]) : 0;
  const next = Number.isSafeInteger(parsed) && parsed >= 0 ? parsed + 1 : 1;
  return `SA${String(next).padStart(6, '0')}`;
}

export function nextWithdrawNumber(current: string | null | undefined): string {
  const match = current?.match(WITHDRAW_PATTERN);
  const parsed = match ? Number(match[1]) : 0;
  const next = Number.isSafeInteger(parsed) && parsed >= 0 ? parsed + 1 : 1;
  return `SW${String(next).padStart(6, '0')}`;
}

export function generateInviteCode(randomPart = (): string =>
  Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join(''),
): string {
  return `SALE-${randomPart()}`;
}
```

- [ ] **Step 3: Failing + passing commission math**

```typescript
import { Prisma } from '@prisma/client';
import { computeCommissionThb } from './sales-commission-math';

it('half-up 2dp', () => {
  expect(computeCommissionThb(new Prisma.Decimal('100.00'), new Prisma.Decimal('5')).toFixed(2)).toBe('5.00');
  expect(computeCommissionThb(new Prisma.Decimal('8100.00'), new Prisma.Decimal('12.5')).toFixed(2)).toBe('1012.50');
  // 10.00 * 12.345% = 1.2345 → 1.23; use a case that needs half-up:
  expect(computeCommissionThb(new Prisma.Decimal('10.00'), new Prisma.Decimal('12.35')).toFixed(2)).toBe('1.24'); // 1.235 → 1.24
});
```

Implement with `Prisma.Decimal` only (no float):

```typescript
export function computeCommissionThb(
  priceThb: Prisma.Decimal,
  ratePercent: Prisma.Decimal,
): Prisma.Decimal {
  return priceThb.mul(ratePercent).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}
```

- [ ] **Step 4: Run tests**

Run: `cd backend && npx jest src/sales/human-ids.spec.ts src/sales/sales-commission-math.spec.ts --runInBand`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/src/sales/human-ids.ts backend/src/sales/human-ids.spec.ts backend/src/sales/sales-commission-math.ts backend/src/sales/sales-commission-math.spec.ts
git commit -m "feat(sales): human ids and commission decimal math"
```

---

### Task 3: Permissions for sales roles

**Files:**
- Modify: `backend/src/common/authz/permissions.ts`
- Modify: `backend/src/common/authz/permissions.spec.ts`

- [ ] **Step 1: Failing tests**

```typescript
it('sales agent perms are portal-only', () => {
  expect(hasPermission(PlatformRole.SALES_AGENT, 'sales.me.read')).toBe(true);
  expect(hasPermission(PlatformRole.SALES_AGENT, 'sales.me.manage')).toBe(true);
  expect(hasPermission(PlatformRole.SALES_AGENT, 'mdmCredits.purchase')).toBe(false);
  expect(hasPermission(PlatformRole.SALES_AGENT, 'sales.admin.manage')).toBe(false);
});

it('owner can claim attribution; SA admin manages sales', () => {
  expect(hasPermission(PlatformRole.MERCHANT_OWNER, 'sales.attribution.claim')).toBe(true);
  expect(hasPermission(PlatformRole.MERCHANT_STAFF, 'sales.attribution.claim')).toBe(false);
  expect(hasPermission(PlatformRole.SUPER_ADMIN, 'sales.admin.manage')).toBe(true);
  expect(hasPermission(PlatformRole.MERCHANT_OWNER, 'sales.admin.manage')).toBe(false);
});
```

- [ ] **Step 2: Implement**

Add to `PERMISSIONS`:

```typescript
'sales.me.read',
'sales.me.manage',
'sales.attribution.claim',
'sales.admin.manage',
```

Update filters:

- `OWNER_PERMS`: include `sales.attribution.claim`; exclude `sales.admin.manage`, `sales.me.*`
- `STAFF_PERMS`: exclude all `sales.*`
- `SUPER_ADMIN_PERMS`: include `sales.admin.manage`; exclude `sales.me.*` and `sales.attribution.claim` (SA uses admin APIs)
- Add `case PlatformRole.SALES_AGENT: return ['sales.me.read', 'sales.me.manage'];`

- [ ] **Step 3: Run** `cd backend && npx jest src/common/authz/permissions.spec.ts --runInBand`  
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(sales): RBAC permissions for SALES_AGENT and admin"
```

---

### Task 4: Sales agent register + admin approve/create — TDD

**Files:**
- Create: `backend/src/sales/sales-agent.service.ts`
- Create: `backend/src/sales/sales-agent.service.spec.ts`
- Create: `backend/src/sales/dto/register-sales-agent.dto.ts`
- Create: `backend/src/sales/dto/approve-sales-agent.dto.ts`
- Create: `backend/src/sales/sales.module.ts`
- Create: `backend/src/sales/sales.controller.ts`
- Create: `backend/src/sales/sales-admin.controller.ts`
- Modify: `backend/src/app.module.ts`

- [ ] **Step 1: Failing service tests** (follow existing Nest unit style with mocked Prisma)

Cover:

1. `register({ email, password, fullName })` → User `SALES_AGENT` + Profile `PENDING`, `agentNumber` sequential, no invite/rate
2. Duplicate email → conflict
3. `approve(agentUserId, ratePercent, actorId)` → `APPROVED`, sets rate in 0.01–50, issues invite code, audit
4. Rate `0` or `50.01` → 400
5. `reject` then same email can `register` again (new pending profile/user path: if REJECTED user exists, allow re-register by creating new user **or** reset profile — **prefer:** soft-delete not available; on reject keep user `DISABLED`; re-register requires **new email OR** service converts REJECTED → new PENDING on same user if email matches and status REJECTED)
6. SA `createApproved` skips pending
7. `suspend` / `unsuspend`; `setRate` snapshots future-only (just updates profile rate); `rotateInviteCode` invalidates old

**Re-apply rule (SAC-022):** Implement as: if existing user is `SALES_AGENT` with profile `REJECTED`, `register` reopens to `PENDING`, clears reject fields, sets password/name, keeps same `agentNumber`.

- [ ] **Step 2: Implement service + DTOs**

Public `POST /api/v1/sales/register` throttled like `register-owner` (5/60s).  
Admin routes under `/api/v1/admin/sales/agents` with `sales.admin.manage`.

Serialize money/rate as fixed 2-decimal strings; never return raw need for UUID in list labels — always include `agentNumber`.

- [ ] **Step 3: Run** `cd backend && npx jest src/sales/sales-agent.service.spec.ts --runInBand`  
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(sales): agent register, approve, suspend, invite rotate"
```

---

### Task 5: Attribution bind / claim / reassign — TDD

**Files:**
- Create: `backend/src/sales/sales-attribution.service.ts`
- Create: `backend/src/sales/sales-attribution.service.spec.ts`
- Create: `backend/src/sales/sales-attribution.controller.ts`
- Modify: `backend/src/auth/dto/register-owner.dto.ts`
- Modify: `backend/src/auth/auth.service.ts`
- Modify: `backend/src/tenants/tenants.service.ts` (+ spec)
- Modify: `backend/src/tenants/tenants.service.spec.ts`

- [ ] **Step 1: Failing attribution tests**

1. `resolveActiveInviteCode('sale-ab12cd')` finds APPROVED non-suspended agent (case-insensitive)
2. Suspended / pending / unknown → null or typed error for claim
3. `bindTenant({ tenantId, inviteCode, via: OWNER_CLAIM })` creates active attribution
4. Second bind same tenant → 409
5. `reassign(tenantId, newAgentUserId, actorId)` unbounds old (`unboundAt`), binds new via `SA_ASSIGN`; commissions untouched
6. Invalid code on bind does not create attribution

- [ ] **Step 2: Extend register-owner**

`RegisterOwnerDto` optional:

```typescript
@IsOptional()
@IsString()
inviteCode?: string;
```

`CreateTenantWithOwnerInput` accepts optional `inviteCode`. After tenant+owner create, if code present:

- If valid → bind `REGISTER_REF` in same transaction
- If invalid → **do not fail registration**; return `{ ..., salesAttributionBound: false, salesAttributionWarning: 'INVITE_INVALID' }` (auth layer maps this for client)

Controller response should surface warning without breaking token issuance.

- [ ] **Step 3: OWNER claim API**

`POST /api/v1/tenants/me/sales-attribution/claim` body `{ inviteCode }` permission `sales.attribution.claim`.

- [ ] **Step 4: Run tests**

Run: `cd backend && npx jest src/sales/sales-attribution.service.spec.ts src/tenants/tenants.service.spec.ts --runInBand`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(sales): tenant attribution bind, claim, reassign"
```

---

### Task 6: Commission accrue + wallet — TDD

**Files:**
- Create: `backend/src/sales/sales-commission.service.ts`
- Create: `backend/src/sales/sales-commission.service.spec.ts`
- Modify: `backend/src/mdm-credits/mdm-credit-purchase.service.ts`
- Modify: `backend/src/mdm-credits/mdm-credit-purchase.service.spec.ts`
- Modify: `backend/src/mdm-credits/mdm-credits.module.ts` (import/forwardRef SalesModule as needed)
- Modify: `backend/src/sales/sales.module.ts` (export commission service)

- [ ] **Step 1: Failing commission tests**

1. Active attribution + non-suspended + rate set → `accrueForPurchase(purchase)` creates entry, increments `availableThb`, audit
2. Second call same `purchaseId` → no-op / same entry (idempotent)
3. No attribution → no-op
4. Suspended agent → no-op
5. Uses **current** `commissionRatePercent` snapshot onto entry
6. Adjust path never calls accrue (assert purchase settle only)

- [ ] **Step 2: Implement `accrueForPurchase`**

Inside transaction: lock profile row `FOR UPDATE`; check unique purchase; compute; insert entry; `availableThb += commission`.

- [ ] **Step 3: Hook settle**

In `trySettleFromWebhook`, after `wallet.grantPurchase` succeeds (and on idempotent SUCCEEDED replay where grant already happened — **only accrue if not already commissioned**):

```typescript
await this.salesCommissions.accrueForPurchase(expired.id);
```

Call **unconditionally** after successful settle path and also safe on replay (idempotent). Do **not** accrue on FAILED/CANCELLED/EXPIRED.

Update purchase service unit tests with mock `SalesCommissionService.accrueForPurchase`.

- [ ] **Step 4: Run**

Run: `cd backend && npx jest src/sales/sales-commission.service.spec.ts src/mdm-credits/mdm-credit-purchase.service.spec.ts --runInBand`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(sales): accrue commission on MDM pack purchase settle"
```

---

### Task 7: Withdraw requests — TDD

**Files:**
- Create: `backend/src/sales/sales-withdraw.service.ts`
- Create: `backend/src/sales/sales-withdraw.service.spec.ts`
- Modify: `backend/src/sales/sales.controller.ts`
- Modify: `backend/src/sales/sales-admin.controller.ts`
- Create DTOs under `backend/src/sales/dto/`

- [ ] **Step 1: Failing tests**

1. Request requires bank fields on profile; amount ≥ 100; amount ≤ available; only one PENDING
2. Request moves `availableThb → pendingWithdrawThb`, snapshots bank, assigns `SW######`
3. Cancel by Sale: PENDING → CANCELLED, restores available
4. SA reject: same restore + note
5. SA paid: clears pending, keeps available reduced, stores `paymentRef`
6. Suspended Sale can still request withdraw of accrued balance

- [ ] **Step 2: Implement + wire routes**

- Sale: `POST /sales/me/withdrawals`, `POST /sales/me/withdrawals/:id/cancel`, `GET /sales/me/withdrawals`
- Admin: `GET /admin/sales/withdrawals?status=PENDING`, `POST /admin/sales/withdrawals/:id/pay`, `POST .../reject`

- [ ] **Step 3: Run** `cd backend && npx jest src/sales/sales-withdraw.service.spec.ts --runInBand`  
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(sales): manual withdraw request and SA settle"
```

---

### Task 8: Backfill — TDD

**Files:**
- Modify: `backend/src/sales/sales-commission.service.ts` (+ spec)
- Modify: controllers for Sale / OWNER / Admin
- Create: `backend/src/sales/dto/request-backfill.dto.ts`

- [ ] **Step 1: Failing tests**

1. Sale or OWNER requests backfill for attributed tenant → PENDING (one open pending per tenant+agent pair)
2. SA approve: for each SUCCEEDED purchase without `SalesCommissionEntry`, create `BACKFILL` entries at **current** rate; bump `availableThb` once per entry; mark request APPROVED
3. Approve twice / re-request after done: no double pay
4. Reject leaves no entries
5. Reassign then backfill for B only covers never-commissioned purchases

- [ ] **Step 2: Implement**

Use transaction + lock profile; `createMany` skipDuplicates on purchase unique if racing.

- [ ] **Step 3: Run** `cd backend && npx jest src/sales/sales-commission.service.spec.ts --runInBand`  
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(sales): SA-approved commission backfill"
```

---

### Task 9: Sale `me` read APIs + bank patch

**Files:**
- Modify: `backend/src/sales/sales.controller.ts`
- Modify: `backend/src/sales/sales-agent.service.ts` (+ spec)

- [ ] **Step 1: Endpoints**

- `GET /sales/me` → agentNumber, status, rate, inviteCode, inviteLink path hint, wallet, bank (mask account in lists if separate)
- `PATCH /sales/me/bank` → bankName, bankAccountNumber, bankAccountName
- `GET /sales/me/attributions` → shop name/slug, boundAt (no UUID as display primary)
- `GET /sales/me/commissions` → paginated entries with tenant name, price, rate, commission, sourceType

- [ ] **Step 2: Tests** for serializer masking / authz denial when role ≠ SALES_AGENT

- [ ] **Step 3: Commit**

```bash
git commit -m "feat(sales): sales agent me portal APIs"
```

---

### Task 10: Merchant Web — marketing register + Sale portal

**Files:**
- Create: `apps/merchant-web/src/marketing/sales-register-page.tsx` (+ spec)
- Modify: `apps/merchant-web/src/marketing/marketing-router.tsx`
- Modify: `apps/merchant-web/src/marketing/public-path.ts` (+ spec)
- Modify: `apps/merchant-web/src/marketing/register-page.tsx` (+ spec)
- Modify: `apps/merchant-web/src/api.ts` (+ spec)
- Create: `apps/merchant-web/src/sales-portal-page.tsx` (+ spec)
- Modify: `apps/merchant-web/src/App.tsx`
- Modify: `apps/merchant-web/src/i18n.ts`

- [ ] **Step 1: Public paths**

- `/sales/register` → sales register form (email, name, password)
- `/register?ref=SALE-XXXX` → existing shop register; pass `inviteCode` to `registerOwner`; show non-blocking warning if API returns `salesAttributionWarning`

- [ ] **Step 2: App shell for SALES_AGENT**

When `role === 'SALES_AGENT'`, render only Sale portal pages (dashboard, commissions, withdrawals, bank) — not merchant BASE_PAGES. Nav labels Thai/EN via i18n. **Never render UUID.**

- [ ] **Step 3: Portal behaviors**

- Copy invite code + full register URL
- Show available / pending withdraw
- Request withdraw (min 100 validation client-side too)
- Cancel pending
- Edit bank
- Request backfill per attributed shop
- Lists use `SA`/`SW`/shop name only

- [ ] **Step 4: Tests**

- Register page sends inviteCode from query
- Portal does not display UUID strings in document text for sample payloads
- Role gate: SALES_AGENT does not see inventory nav

Run: `cd apps/merchant-web && npm test -- --runInBand` (or project’s vitest/jest script) focused on new specs

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(merchant-web): sales register and agent portal"
```

---

### Task 11: Merchant Web — SA hub + OWNER claim

**Files:**
- Create: `apps/merchant-web/src/sales-admin-page.tsx` (+ spec)
- Modify: `apps/merchant-web/src/App.tsx` — add `salesAdmin` to `SUPER_ADMIN_PAGES`
- Modify: `apps/merchant-web/src/shop-setup-page.tsx` **or** small panel on credits/settings — OWNER claim + show bound agentNumber
- Modify: `apps/merchant-web/src/api.ts`, `i18n.ts`

- [ ] **Step 1: SA Sales hub UI**

Tabs/sections: pending applications (approve with rate / reject), agents list (suspend, set rate, rotate code), pending withdrawals (pay/reject), pending backfills (approve/reject), reassign attribution (search tenant + agentNumber).

- [ ] **Step 2: OWNER claim UI**

If no active attribution: input invite code + submit. If bound: show `ตัวแทนขาย SA000001` (and request backfill button).

- [ ] **Step 3: Specs + commit**

```bash
git commit -m "feat(merchant-web): sales admin hub and owner attribution claim"
```

---

### Task 12: Docs alignment + smoke checklist

**Files:**
- Modify: `docs/product/USER-ROLES.md` — mark `SALES_AGENT` implemented per D-099 (commission on MDM packs; portal scopes)
- Modify: `docs/roadmap/CURRENT-PHASE.md` — one line that sales commission slice exists (parallel SaaS ops)
- Confirm: `docs/project-management/DECISION-LOG.md` already has D-099

- [ ] **Step 1: Update USER-ROLES + CURRENT-PHASE**

- [ ] **Step 2: Manual smoke checklist** (engineer runs locally)

1. Register sale → SA approve 10% → copy link  
2. Register shop with ref → buy pack (sandbox) → Sale available increases  
3. Buy again → accrues again  
4. Sale withdraw 100+ → SA mark paid  
5. Backfill request → SA approve → no double on already paid purchases  
6. Suspend → new purchase no accrue; withdraw still works  

- [ ] **Step 3: Commit**

```bash
git commit -m "docs: align USER-ROLES and phase notes with D-099 sales commission"
```

---

## Spec coverage self-check

| Spec item | Task |
|-----------|------|
| SALES_AGENT role + register/approve | 1, 3, 4 |
| Invite code + link / register ref | 4, 5, 10 |
| OWNER claim once | 5, 11 |
| Lifetime attribution + SA reassign | 5 |
| Accrue on SUCCEEDED purchase | 6 |
| No commission on adjust | 6 |
| Rate 0.01–50; future-only | 4, 6 |
| Suspend stops accrue; withdraw ok | 4, 6, 7 |
| Withdraw manual min 100 / one pending | 7 |
| Bank snapshot | 7, 9 |
| Backfill SA approve | 8 |
| Invalid ref non-blocking | 5, 10 |
| merchant-web portals | 10, 11 |
| Human ids / no UUID UI | 2, 9–11 |
| Audit events | 4–8 |
| Decimal half-up | 2 |
| D-099 / USER-ROLES | 12 |

## Placeholder scan

No TBD/TODO steps; commands and primary code shapes included. Prisma relation edge on `TenantSalesAttribution.profile` called out with fallback.

---

## Execution handoff

Plan complete and saved to `docs/superpowers/plans/2026-12-07-sales-agent-commission.md`.

**Two execution options:**

1. **Subagent-Driven (recommended)** — fresh subagent per task, review between tasks  
2. **Inline Execution** — execute tasks in this session with executing-plans checkpoints  

Which approach?
