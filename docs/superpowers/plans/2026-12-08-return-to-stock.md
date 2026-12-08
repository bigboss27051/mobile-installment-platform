# Return-to-Stock Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff can close an ACTIVE contract (`PAYOFF` or `REPOSSESS`), unenroll the linked device, and return the IMEI to `AVAILABLE` so the same unit can be sold under a new contract.

**Architecture:** New contracts-domain use-case `POST /api/v1/contracts/:id/return-to-stock` orchestrates one Prisma transaction: close contract → reuse device recovery cleanup → `SOLD`→`AVAILABLE` + `StockMovement.RETURN`. Merchant Web gets a dedicated panel on contract detail. Existing `RELEASE` / `CONTRACT_CLOSE` recovery stay device-only.

**Tech Stack:** NestJS, Prisma, PostgreSQL, Jest, React Merchant Web, existing `withIdempotency` + RBAC permissions.

**Spec:** `docs/superpowers/specs/2026-12-08-return-to-stock-design.md`

---

## File map

| File | Responsibility |
|------|----------------|
| `backend/prisma/schema.prisma` + migration | `ContractCloseReasonKind`, close fields, `StockMovementType.RETURN` |
| `backend/src/devices/device-recovery.service.ts` | Public `cleanupForContractReturn(tx, …)` wrapping shared cleanup |
| `backend/src/contracts/dto/return-to-stock.dto.ts` | Body validation |
| `backend/src/contracts/contract-return-to-stock.service.ts` | Orchestration + idempotency |
| `backend/src/contracts/contract-return-to-stock.service.spec.ts` | Unit tests |
| `backend/src/contracts/contracts.controller.ts` | Route + permissions |
| `backend/src/contracts/contracts.service.ts` | Map new close fields on list/detail responses |
| `backend/src/contracts/contracts.module.ts` | Import `DevicesModule`, register service |
| `backend/src/devices/devices.module.ts` | Export `DeviceRecoveryService` |
| `apps/merchant-web/src/return-to-stock-panel.tsx` (+ spec) | UI form |
| `apps/merchant-web/src/App.tsx` | Mount panel on ACTIVE contract detail |
| `apps/merchant-web/src/i18n.ts` | TH/EN copy + error map |
| `docs/api/…`, `DECISION-LOG.md` | API note + D-xxx |

---

### Task 1: Prisma schema + migration

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/migrations/20261208160000_return_to_stock/migration.sql`

- [ ] **Step 1: Add enums and Contract fields in schema**

In `StockMovementType` add `RETURN`.

Add enum:

```prisma
enum ContractCloseReasonKind {
  PAYOFF
  REPOSSESS
}
```

On `model Contract` after `cancelledAt`:

```prisma
  closedAt                      DateTime?               @map("closed_at")
  closeReasonKind               ContractCloseReasonKind? @map("close_reason_kind")
  closeReason                   String?                 @map("close_reason")
  closeActorUserId              String?                 @map("close_actor_user_id") @db.Uuid
  returnToStockIdempotencyKey   String?                 @map("return_to_stock_idempotency_key")
  closeActor                    User?                   @relation("ContractCloseActor", fields: [closeActorUserId], references: [id])
```

Add inverse relation on `User` (find existing `User` model relations and add):

```prisma
  contractsClosed Contract[] @relation("ContractCloseActor")
```

Add unique:

```prisma
  @@unique([tenantId, returnToStockIdempotencyKey])
```

(Keep existing `@@unique([tenantId, contractNumber])`.)

- [ ] **Step 2: Write migration SQL**

```sql
CREATE TYPE "ContractCloseReasonKind" AS ENUM ('PAYOFF', 'REPOSSESS');
ALTER TYPE "StockMovementType" ADD VALUE 'RETURN';

ALTER TABLE "contracts"
  ADD COLUMN "closed_at" TIMESTAMP(3),
  ADD COLUMN "close_reason_kind" "ContractCloseReasonKind",
  ADD COLUMN "close_reason" TEXT,
  ADD COLUMN "close_actor_user_id" UUID,
  ADD COLUMN "return_to_stock_idempotency_key" TEXT;

ALTER TABLE "contracts"
  ADD CONSTRAINT "contracts_close_actor_user_id_fkey"
  FOREIGN KEY ("close_actor_user_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "contracts_tenant_id_return_to_stock_idempotency_key_key"
  ON "contracts"("tenant_id", "return_to_stock_idempotency_key");
```

- [ ] **Step 3: Generate client**

Run: `cd backend && npx prisma generate`  
Expected: exit 0

- [ ] **Step 4: Commit**

```bash
git add backend/prisma/schema.prisma backend/prisma/migrations/20261208160000_return_to_stock
git commit -m "feat(db): contract close fields and stock RETURN movement"
```

---

### Task 2: Device cleanup helper for return-to-stock

**Files:**
- Modify: `backend/src/devices/device-recovery.service.ts`
- Modify: `backend/src/devices/device-recovery.service.spec.ts`
- Modify: `backend/src/devices/devices.module.ts`

- [ ] **Step 1: Write failing test for public cleanup**

Add to `device-recovery.service.spec.ts`:

```typescript
  it('cleanupForContractReturn expires commands and clears agent token path via update', async () => {
    deviceFind.mockResolvedValue({
      id: 'd1',
      tenantId: 't1',
      imeiUnitId: 'u1',
    });
    // Arrange prisma mocks used by applySharedCleanup + closeActiveBinding + device update
    // Call:
    await service.cleanupForContractReturn(prisma as never, {
      tenantId: 't1',
      deviceId: 'd1',
      imeiUnitId: 'u1',
      actorUserId: 'staff1',
      reason: 'return to stock',
      resultTag: 'RETURN_TO_STOCK',
    });
    expect(commandUpdateMany).toHaveBeenCalled();
    expect(deviceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'd1' },
        data: expect.objectContaining({
          status: DeviceLifecycleStatus.UNENROLLED,
          agentTokenHash: null,
        }),
      }),
    );
  });
```

Adapt mock names to match the existing spec’s prisma stub style (same file already stubs `updateMany` / `device.update`).

- [ ] **Step 2: Run test — expect FAIL (method missing)**

Run: `cd backend && npx jest src/devices/device-recovery.service.spec.ts -t cleanupForContractReturn`  
Expected: FAIL property/method not found

- [ ] **Step 3: Implement method**

```typescript
  async cleanupForContractReturn(
    tx: Tx,
    args: {
      tenantId: string;
      deviceId: string;
      imeiUnitId: string | null;
      actorUserId: string;
      reason: string;
      resultTag: string;
    },
  ): Promise<void> {
    await this.applySharedCleanup(tx, {
      tenantId: args.tenantId,
      deviceId: args.deviceId,
      imeiUnitId: args.imeiUnitId,
      resultTag: args.resultTag,
      cancelReason: `cancel:return-to-stock ${args.reason}`,
    });
    await this.closeActiveBinding(
      tx,
      {
        tenantId: args.tenantId,
        deviceId: args.deviceId,
        actorUserId: args.actorUserId,
        reason: args.reason,
      },
      DeviceBindingStatus.UNBOUND,
    );
    await tx.device.update({
      where: { id: args.deviceId },
      data: {
        status: DeviceLifecycleStatus.UNENROLLED,
        agentTokenHash: null,
      },
    });
  }
```

- [ ] **Step 4: Export from module**

```typescript
  exports: [MDM_PROVIDER, PaymentUnlockOrchestrator, DeviceRecoveryService],
```

- [ ] **Step 5: Run tests — expect PASS**

Run: `cd backend && npx jest src/devices/device-recovery.service.spec.ts`  
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add backend/src/devices/device-recovery.service.ts backend/src/devices/device-recovery.service.spec.ts backend/src/devices/devices.module.ts
git commit -m "feat(devices): expose cleanup for contract return-to-stock"
```

---

### Task 3: Return-to-stock service (TDD)

**Files:**
- Create: `backend/src/contracts/contract-return-to-stock.service.ts`
- Create: `backend/src/contracts/contract-return-to-stock.service.spec.ts`
- Create: `backend/src/contracts/dto/return-to-stock.dto.ts`

- [ ] **Step 1: Write failing unit tests first**

Create `contract-return-to-stock.service.spec.ts` covering:

1. `PAYOFF` closes ACTIVE contract, IMEI SOLD→AVAILABLE, RETURN movement, calls device cleanup when device exists  
2. `REPOSSESS` same path with kind REPOSSESS  
3. Empty reason → `RETURN_REASON_REQUIRED`  
4. Non-ACTIVE → `CONTRACT_NOT_ACTIVE`  
5. Already CLOSED → `CONTRACT_ALREADY_CLOSED`  
6. IMEI not SOLD → `IMEI_NOT_SOLD`  
7. Idempotent replay with same key returns without second movement  
8. Other tenant → not found  
9. No device row → still closes + returns IMEI  

Skeleton:

```typescript
describe('ContractReturnToStockService', () => {
  it('PAYOFF closes contract, returns IMEI, cleans device', async () => {
    // mock prisma.$transaction to run callback with tx mocks
    // mock device.findFirst → { id: 'd1', imeiUnitId: 'u1' }
    // mock cleanupForContractReturn
    const result = await service.returnToStock(
      { tenantId: 't1', userId: 'u-staff', role: 'MERCHANT_STAFF', branchIds: null },
      'c1',
      { reasonKind: 'PAYOFF', reason: 'paid in full lab' },
      'idem-1',
    );
    expect(result.status).toBe('CLOSED');
    expect(result.closeReasonKind).toBe('PAYOFF');
    expect(result.imeiStatus).toBe('AVAILABLE');
    expect(cleanupForContractReturn).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests — expect FAIL**

Run: `cd backend && npx jest src/contracts/contract-return-to-stock.service.spec.ts`  
Expected: FAIL cannot find module / service

- [ ] **Step 3: Add DTO**

```typescript
import { IsEnum, IsString, MinLength } from 'class-validator';
import { ContractCloseReasonKind } from '@prisma/client';

export class ReturnToStockDto {
  @IsEnum(ContractCloseReasonKind)
  reasonKind!: ContractCloseReasonKind;

  @IsString()
  @MinLength(1)
  reason!: string;
}
```

- [ ] **Step 4: Implement service**

Key behavior inside `$transaction`:

1. Require tenant + Idempotency-Key non-empty  
2. If contract already has matching `returnToStockIdempotencyKey` → return mapped success (no mutations)  
3. If key exists on **another** contract → conflict (unique will throw; map clearly)  
4. Load contract with `imeiUnit` via `imeiUnitBranchFilter(ctx)`  
5. Validate status / IMEI status / reason trim  
6. `updateMany` ACTIVE→CLOSED with close fields + idempotency key  
7. Find device: `deviceContractBinding` ACTIVE for contract, else `device.findFirst({ imeiUnitId })`  
8. If device: `deviceRecovery.cleanupForContractReturn(...)`  
9. `imeiUnit.updateMany` SOLD→AVAILABLE; create `stockMovement` type RETURN, reason includes `contract.contractNumber`  
10. Return public snapshot (contractNumber, status, closedAt, closeReasonKind, imeiStatus, deviceStatus?)

Do **not** require outstanding = 0. Do **not** write ledger write-offs.

- [ ] **Step 5: Run tests — expect PASS**

Run: `cd backend && npx jest src/contracts/contract-return-to-stock.service.spec.ts`  
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add backend/src/contracts/contract-return-to-stock.service.ts backend/src/contracts/contract-return-to-stock.service.spec.ts backend/src/contracts/dto/return-to-stock.dto.ts
git commit -m "feat(contracts): return-to-stock closes contract and frees IMEI"
```

---

### Task 4: HTTP route + response fields + module wiring

**Files:**
- Modify: `backend/src/contracts/contracts.controller.ts`
- Modify: `backend/src/contracts/contracts.module.ts`
- Modify: `backend/src/contracts/contracts.service.ts`
- Test: extend or add controller/service mapping assertions if present; otherwise service tests suffice + manual route smoke

- [ ] **Step 1: Wire module**

```typescript
import { DevicesModule } from '../devices/devices.module';
import { ContractReturnToStockService } from './contract-return-to-stock.service';

@Module({
  imports: [PrismaModule, DevicesModule],
  controllers: [ContractsController],
  providers: [ContractsService, ContractReturnToStockService],
  exports: [ContractsService],
})
export class ContractsModule {}
```

- [ ] **Step 2: Add controller route**

```typescript
  @Post('contracts/:id/return-to-stock')
  @RequirePermissions('contracts.activate', 'devices.enroll')
  async returnToStock(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReturnToStockDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: TenantContext,
  ) {
    const data = await this.returnToStockService.returnToStock(
      user,
      id,
      dto,
      idempotencyKey,
    );
    return { data };
  }
```

Inject `ContractReturnToStockService`. Import `Body`, `Headers`, DTO. Throw `BadRequestException` if idempotency header missing (match enrollment pattern).

- [ ] **Step 3: Extend list/detail mapping**

Add to `ContractListResponse`:

```typescript
  closedAt: Date | null;
  closeReasonKind: ContractRecord['closeReasonKind'];
  closeReason: string | null;
```

Map in `toListResponse` from contract fields (null-safe).

- [ ] **Step 4: Run focused jest**

Run: `cd backend && npx jest src/contracts/ --passWithNoTests`  
Expected: PASS (include any existing contracts.service.spec)

- [ ] **Step 5: Commit**

```bash
git add backend/src/contracts backend/src/devices/devices.module.ts
git commit -m "feat(api): POST contracts/:id/return-to-stock"
```

---

### Task 5: Merchant Web panel

**Files:**
- Create: `apps/merchant-web/src/return-to-stock-panel.tsx`
- Create: `apps/merchant-web/src/return-to-stock-panel.spec.tsx`
- Modify: `apps/merchant-web/src/i18n.ts`
- Modify: `apps/merchant-web/src/App.tsx` (contract detail section)

- [ ] **Step 1: Write failing component test**

Mirror `device-recovery-panel.spec.tsx`: render panel with `contractId`, select REPOSSESS, fill reason, submit → expect `POST /api/v1/contracts/{id}/return-to-stock` with Idempotency-Key and body; on success call `onDone`.

- [ ] **Step 2: Run test — expect FAIL**

Run: `cd apps/merchant-web && npm test -- --run return-to-stock-panel`  
Expected: FAIL module not found (adjust to project’s test runner, e.g. `vitest` / `jest` as used by peer specs)

- [ ] **Step 3: Implement panel**

```tsx
// reasonKind PAYOFF | REPOSSESS, reason required, withIdempotency POST
// Alert success + warning: no remote wipe
// Disable when busy; show ApiError message via apiError map
```

- [ ] **Step 4: i18n keys (TH + EN)**

Examples:

- `returnToStock.title` → «รับคืนเข้าสต็อก»
- `returnToStock.hint` → ปิดผ่อนหรือยึดคืน · คืน IMEI เข้าสต็อก · ไม่ล้างเครื่องจากระยะไกล
- `returnToStock.kindPayoff` / `kindRepossess`
- `returnToStock.submit` / `needReason` / `approved` / `failed`
- Error map: `RETURN_REASON_REQUIRED`, `CONTRACT_ALREADY_CLOSED`, `IMEI_NOT_SOLD`, `CONTRACT_NOT_ACTIVE`

- [ ] **Step 5: Mount in App.tsx**

Inside contract detail `Section`, when `selected.status === 'ACTIVE'`:

```tsx
<ReturnToStockPanel
  contractId={selected.id}
  onDone={async () => {
    setSelected(await apiRequest(`/api/v1/contracts/${selected.id}`));
    await refresh();
  }}
/>
```

- [ ] **Step 6: Run merchant-web tests for panel**

Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add apps/merchant-web/src/return-to-stock-panel.tsx apps/merchant-web/src/return-to-stock-panel.spec.tsx apps/merchant-web/src/i18n.ts apps/merchant-web/src/App.tsx
git commit -m "feat(merchant-web): return-to-stock panel on contract detail"
```

---

### Task 6: Docs + decision log + regression note

**Files:**
- Modify: `docs/api/DEVICE-ENROLLMENT-API.md` or contracts API doc if one exists — add return-to-stock section (prefer `docs/api/` contracts section; if none, add short section under device recovery contrasting RELEASE ≠ restock)
- Modify: `docs/project-management/DECISION-LOG.md` — new D-xxx row
- Modify: `docs/superpowers/specs/2026-12-08-return-to-stock-design.md` — Status → Accepted / Implemented when done
- Modify: `docs/roadmap/CURRENT-PHASE.md` — one bullet under production readiness / next

- [ ] **Step 1: Decision log entry**

Record: return-to-stock use-case; `RELEASE`/`CONTRACT_CLOSE` do not free IMEI; `PAYOFF`/`REPOSSESS` close + RETURN; no write-off v1; no remote wipe.

- [ ] **Step 2: API doc snippet**

Document endpoint, body, errors, and explicit note that device recovery RELEASE leaves IMEI SOLD.

- [ ] **Step 3: Commit**

```bash
git add docs
git commit -m "docs: return-to-stock API and decision log"
```

---

### Task 7: Verification gate

- [ ] **Step 1: Backend suites**

Run:

```bash
cd backend && npx jest src/contracts/contract-return-to-stock.service.spec.ts src/devices/device-recovery.service.spec.ts src/inventory/inventory.service.spec.ts --runInBand
```

Expected: PASS

- [ ] **Step 2: Merchant-web panel test**

Run project’s merchant-web test command for `return-to-stock-panel`  
Expected: PASS

- [ ] **Step 3: Manual staging checklist (human)**

1. ACTIVE contract + SOLD IMEI + enrolled device  
2. «รับคืนเข้าสต็อก» PAYOFF → contract CLOSED, inventory ว่าง, device ถอนแล้ว  
3. Confirm `RELEASE` on another device still leaves SOLD  
4. New application can reserve returned IMEI  
5. Wipe pad before new QR (ask before wipe)

---

## Spec coverage checklist

| Spec item | Task |
|-----------|------|
| R-1..R-4 API + idempotency | 3, 4 |
| R-5 permissions | 4 |
| R-6 branch scope | 3 (`imeiUnitBranchFilter`) |
| R-7 transaction orchestration | 3 |
| R-8 schema | 1 |
| R-9 / R-10 no outstanding / no write-off | 3 |
| R-11 RELEASE unchanged | 3 test + 6 docs |
| R-12 wipe warning UI | 5 |
| R-13 no UUID in UI | 5 |
| Tests mandatory | 3, 5, 7 |

## Self-review notes

- No TBD placeholders left in tasks  
- Types: `ContractCloseReasonKind` / `StockMovementType.RETURN` consistent across tasks  
- Device cleanup exported before contracts module imports it (Task 2 before 3–4)  
