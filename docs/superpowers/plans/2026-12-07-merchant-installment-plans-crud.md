# Merchant Installment Plans CRUD Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let shop OWNER create/edit installment plans (FLAT or REDUCING, annual rate, term months 1–36) via API + Merchant Web **แผนผ่อน** page, while locking financial fields after any application uses the plan.

**Architecture:** Extend existing Nest `PlansModule` with `plans.manage` RBAC, create/patch use-cases on `InstallmentPlan`, and role-aware list (`active` only for staff; all + `inUse` for OWNER). Add an OWNER-only Merchant Web page; applications intake keeps listing active plans and shows method + months in the picker.

**Tech Stack:** NestJS, Prisma, class-validator, Jest; Merchant Web React + MUI adapters + Vitest; existing `./ui` kit.

**Spec:** [../specs/2026-12-07-merchant-installment-plans-crud-design.md](../specs/2026-12-07-merchant-installment-plans-crud-design.md) (D-097)

**Commits:** Only when the user explicitly asks (project user rule). Treat commit steps as optional checkpoints.

## Global Constraints

- Decimal-safe money/rate only — no float; serialize `annualRate` as 2-decimal string.
- Never display a UUID in Merchant Web labels (D-073/D-074); keep UUID only as `option`/`key` values.
- Tenant isolation on every plan query; derive tenant from JWT context.
- No fees editor; no hard delete; seed plans remain.
- Financial field lock after any `Application` references the plan.

## File map

| Path | Responsibility |
|------|----------------|
| `backend/src/common/authz/permissions.ts` (+ spec) | Add `plans.manage`; OWNER only |
| `backend/src/plans/dto/create-installment-plan.dto.ts` | POST body validation |
| `backend/src/plans/dto/patch-installment-plan.dto.ts` | PATCH body validation |
| `backend/src/plans/plans.service.ts` (+ spec) | list / create / patch + lock rules |
| `backend/src/plans/plans.controller.ts` (+ spec) | GET/POST/PATCH routes + serialize |
| `apps/merchant-web/src/plans-page.tsx` (+ spec) | OWNER plans UI |
| `apps/merchant-web/src/App.tsx` / `i18n.ts` / `App.spec.tsx` | Nav + applications picker label |
| Docs | Spec status, D-097 Accepted, CURRENT-PHASE note |

---

### Task 1: `plans.manage` permission

**Files:**
- Modify: `backend/src/common/authz/permissions.ts`
- Modify: `backend/src/common/authz/permissions.spec.ts`

**Interfaces:**
- Produces: permission literal `'plans.manage'` granted to `MERCHANT_OWNER` only (not STAFF, not SUPER_ADMIN — same shape as `payments.config`)

- [ ] **Step 1: Write the failing permission test**

Add to `permissions.spec.ts`:

```ts
  it('gives plans.manage to OWNER only', () => {
    expect(hasPermission(PlatformRole.MERCHANT_OWNER, 'plans.manage')).toBe(
      true,
    );
    expect(hasPermission(PlatformRole.MERCHANT_STAFF, 'plans.manage')).toBe(
      false,
    );
    expect(hasPermission(PlatformRole.SUPER_ADMIN, 'plans.manage')).toBe(
      false,
    );
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx jest src/common/authz/permissions.spec.ts -t "plans.manage" --no-cache`

Expected: FAIL (permission not in union / type error or always false)

- [ ] **Step 3: Add permission**

In `permissions.ts`:

1. Append `'plans.manage'` to `PERMISSIONS` array (near `'payments.config'`).
2. In `STAFF_PERMS` filter, exclude `p !== 'plans.manage'`.
3. In `SUPER_ADMIN_PERMS` filter, exclude `p !== 'plans.manage'` (alongside `payments.config`).

Do **not** exclude it from `OWNER_PERMS` — OWNER keeps it via the full filtered list.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx jest src/common/authz/permissions.spec.ts --no-cache`

Expected: PASS (entire file)

- [ ] **Step 5: Commit (optional — only if user asked)**

```bash
git add backend/src/common/authz/permissions.ts backend/src/common/authz/permissions.spec.ts
git commit -m "$(cat <<'EOF'
feat(authz): add OWNER-only plans.manage permission

EOF
)"
```

---

### Task 2: PlansService create / list / patch

**Files:**
- Modify: `backend/src/plans/plans.service.ts`
- Modify: `backend/src/plans/plans.service.spec.ts`

**Interfaces:**
- Consumes: `hasPermission(..., 'plans.manage')` from Task 1
- Produces:
  - `list(ctx): Promise<PlanListItem[]>` where `PlanListItem = InstallmentPlan & { inUse: boolean }`
  - `create(ctx, input): Promise<PlanListItem>`
  - `patch(ctx, id, input): Promise<PlanListItem>`
  - Create input: `{ code: string; name: string; interestMethod: InterestMethod; annualRate: string; termMonths: number; active?: boolean }`
  - Patch input: partial of those fields

- [ ] **Step 1: Rewrite failing service tests**

Replace `plans.service.spec.ts` with:

```ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { InterestMethod, PlatformRole, Prisma } from '@prisma/client';
import { PlansService } from './plans.service';

describe('PlansService', () => {
  const prisma = {
    installmentPlan: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  };

  const service = new PlansService(prisma as never);

  const ownerCtx = {
    tenantId: 'tenant-a',
    userId: 'owner-1',
    role: PlatformRole.MERCHANT_OWNER,
  };
  const staffCtx = {
    tenantId: 'tenant-a',
    userId: 'staff-1',
    role: PlatformRole.MERCHANT_STAFF,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects listing plans without tenant context', async () => {
    await expect(
      service.list({
        tenantId: null,
        userId: 'admin-1',
        role: PlatformRole.SUPER_ADMIN,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lists only active plans for STAFF without inUse query burden', async () => {
    prisma.installmentPlan.findMany.mockResolvedValue([
      {
        id: 'plan-1',
        tenantId: 'tenant-a',
        code: 'FLAT-6',
        name: 'Flat 6 months',
        interestMethod: InterestMethod.FLAT,
        annualRate: new Prisma.Decimal('12.00'),
        termMonths: 6,
        feesJson: null,
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        _count: { applications: 0 },
      },
    ]);

    await expect(service.list(staffCtx)).resolves.toEqual([
      expect.objectContaining({
        id: 'plan-1',
        code: 'FLAT-6',
        inUse: false,
      }),
    ]);

    expect(prisma.installmentPlan.findMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-a', active: true },
      orderBy: { code: 'asc' },
      include: { _count: { select: { applications: true } } },
    });
  });

  it('lists all plans for OWNER including inactive and inUse', async () => {
    prisma.installmentPlan.findMany.mockResolvedValue([
      {
        id: 'plan-1',
        tenantId: 'tenant-a',
        code: 'FLAT-6',
        name: 'Flat 6 months',
        interestMethod: InterestMethod.FLAT,
        annualRate: new Prisma.Decimal('12.00'),
        termMonths: 6,
        feesJson: null,
        active: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        _count: { applications: 2 },
      },
    ]);

    await expect(service.list(ownerCtx)).resolves.toEqual([
      expect.objectContaining({
        id: 'plan-1',
        active: false,
        inUse: true,
      }),
    ]);

    expect(prisma.installmentPlan.findMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-a' },
      orderBy: { code: 'asc' },
      include: { _count: { select: { applications: true } } },
    });
  });

  it('creates a plan for OWNER', async () => {
    prisma.installmentPlan.create.mockResolvedValue({
      id: 'plan-new',
      tenantId: 'tenant-a',
      code: 'FLAT-10',
      name: 'Flat 10',
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('15.00'),
      termMonths: 10,
      feesJson: null,
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await expect(
      service.create(ownerCtx, {
        code: 'FLAT-10',
        name: 'Flat 10',
        interestMethod: InterestMethod.FLAT,
        annualRate: '15.00',
        termMonths: 10,
      }),
    ).resolves.toMatchObject({
      id: 'plan-new',
      code: 'FLAT-10',
      inUse: false,
    });
  });

  it('rejects create for STAFF', async () => {
    await expect(
      service.create(staffCtx, {
        code: 'X',
        name: 'X',
        interestMethod: InterestMethod.FLAT,
        annualRate: '10.00',
        termMonths: 6,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects create when termMonths out of range', async () => {
    await expect(
      service.create(ownerCtx, {
        code: 'BAD',
        name: 'Bad',
        interestMethod: InterestMethod.FLAT,
        annualRate: '10.00',
        termMonths: 37,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects create when annualRate out of range', async () => {
    await expect(
      service.create(ownerCtx, {
        code: 'BAD',
        name: 'Bad',
        interestMethod: InterestMethod.FLAT,
        annualRate: '100.01',
        termMonths: 6,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps duplicate code to ConflictException', async () => {
    prisma.installmentPlan.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );

    await expect(
      service.create(ownerCtx, {
        code: 'FLAT-6',
        name: 'Dup',
        interestMethod: InterestMethod.FLAT,
        annualRate: '12.00',
        termMonths: 6,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('patches name/active when plan is in use; rejects financial field changes', async () => {
    prisma.installmentPlan.findFirst.mockResolvedValue({
      id: 'plan-1',
      tenantId: 'tenant-a',
      code: 'FLAT-6',
      name: 'Old',
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      termMonths: 6,
      feesJson: null,
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      _count: { applications: 1 },
    });
    prisma.installmentPlan.update.mockResolvedValue({
      id: 'plan-1',
      tenantId: 'tenant-a',
      code: 'FLAT-6',
      name: 'New name',
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      termMonths: 6,
      feesJson: null,
      active: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await expect(
      service.patch(ownerCtx, 'plan-1', { name: 'New name', active: false }),
    ).resolves.toMatchObject({ name: 'New name', active: false, inUse: true });

    await expect(
      service.patch(ownerCtx, 'plan-1', { annualRate: '20.00' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('allows financial patch when plan has no applications', async () => {
    prisma.installmentPlan.findFirst.mockResolvedValue({
      id: 'plan-2',
      tenantId: 'tenant-a',
      code: 'FLAT-3',
      name: 'Three',
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('10.00'),
      termMonths: 3,
      feesJson: null,
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      _count: { applications: 0 },
    });
    prisma.installmentPlan.update.mockResolvedValue({
      id: 'plan-2',
      tenantId: 'tenant-a',
      code: 'RED-3',
      name: 'Three',
      interestMethod: InterestMethod.REDUCING,
      annualRate: new Prisma.Decimal('18.00'),
      termMonths: 3,
      feesJson: null,
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await expect(
      service.patch(ownerCtx, 'plan-2', {
        code: 'RED-3',
        interestMethod: InterestMethod.REDUCING,
        annualRate: '18.00',
        termMonths: 3,
      }),
    ).resolves.toMatchObject({
      code: 'RED-3',
      interestMethod: InterestMethod.REDUCING,
      inUse: false,
    });
  });

  it('returns NotFound when patching missing plan', async () => {
    prisma.installmentPlan.findFirst.mockResolvedValue(null);
    await expect(
      service.patch(ownerCtx, 'missing', { name: 'X' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && npx jest src/plans/plans.service.spec.ts --no-cache`

Expected: FAIL (missing create/patch / list shape)

- [ ] **Step 3: Implement PlansService**

Replace `plans.service.ts` with:

```ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  InstallmentPlan,
  InterestMethod,
  PlatformRole,
  Prisma,
} from '@prisma/client';
import { hasPermission } from '../common/authz/permissions';
import { TenantContext } from '../common/tenant/tenant-context';
import { PrismaService } from '../prisma/prisma.service';

export type PlanListItem = InstallmentPlan & { inUse: boolean };

export type CreateInstallmentPlanInput = {
  code: string;
  name: string;
  interestMethod: InterestMethod;
  annualRate: string;
  termMonths: number;
  active?: boolean;
};

export type PatchInstallmentPlanInput = {
  code?: string;
  name?: string;
  interestMethod?: InterestMethod;
  annualRate?: string;
  termMonths?: number;
  active?: boolean;
};

@Injectable()
export class PlansService {
  constructor(private readonly prisma: PrismaService) {}

  async list(ctx: TenantContext): Promise<PlanListItem[]> {
    const tenantId = this.requireTenantId(ctx);
    const canManage = hasPermission(
      ctx.role as PlatformRole | null,
      'plans.manage',
    );
    const rows = await this.prisma.installmentPlan.findMany({
      where: {
        tenantId,
        ...(canManage ? {} : { active: true }),
      },
      orderBy: { code: 'asc' },
      include: { _count: { select: { applications: true } } },
    });
    return rows.map((row) => this.toListItem(row));
  }

  async create(
    ctx: TenantContext,
    input: CreateInstallmentPlanInput,
  ): Promise<PlanListItem> {
    this.requireManage(ctx);
    const tenantId = this.requireTenantId(ctx);
    const code = input.code.trim();
    const name = input.name.trim();
    this.assertCodeName(code, name);
    this.assertTermMonths(input.termMonths);
    const annualRate = this.parseAnnualRate(input.annualRate);

    try {
      const created = await this.prisma.installmentPlan.create({
        data: {
          tenantId,
          code,
          name,
          interestMethod: input.interestMethod,
          annualRate,
          termMonths: input.termMonths,
          active: input.active ?? true,
        },
      });
      return { ...created, inUse: false };
    } catch (err) {
      this.rethrowUnique(err);
    }
  }

  async patch(
    ctx: TenantContext,
    id: string,
    input: PatchInstallmentPlanInput,
  ): Promise<PlanListItem> {
    this.requireManage(ctx);
    const tenantId = this.requireTenantId(ctx);
    const existing = await this.prisma.installmentPlan.findFirst({
      where: { id, tenantId },
      include: { _count: { select: { applications: true } } },
    });
    if (!existing) {
      throw new NotFoundException('Installment plan not found.');
    }
    const inUse = existing._count.applications > 0;

    const data: Prisma.InstallmentPlanUpdateInput = {};
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) throw new BadRequestException('INVALID_PLAN_NAME');
      data.name = name;
    }
    if (input.active !== undefined) {
      data.active = input.active;
    }

    const wantsFinancial =
      input.code !== undefined ||
      input.interestMethod !== undefined ||
      input.annualRate !== undefined ||
      input.termMonths !== undefined;

    if (wantsFinancial && inUse) {
      throw new ConflictException(
        'PLAN_IN_USE_FINANCIAL_LOCKED',
      );
    }

    if (!inUse) {
      if (input.code !== undefined) {
        const code = input.code.trim();
        if (!code) throw new BadRequestException('INVALID_PLAN_CODE');
        data.code = code;
      }
      if (input.interestMethod !== undefined) {
        data.interestMethod = input.interestMethod;
      }
      if (input.annualRate !== undefined) {
        data.annualRate = this.parseAnnualRate(input.annualRate);
      }
      if (input.termMonths !== undefined) {
        this.assertTermMonths(input.termMonths);
        data.termMonths = input.termMonths;
      }
    }

    try {
      const updated = await this.prisma.installmentPlan.update({
        where: { id },
        data,
      });
      return { ...updated, inUse };
    } catch (err) {
      this.rethrowUnique(err);
    }
  }

  private toListItem(
    row: InstallmentPlan & { _count: { applications: number } },
  ): PlanListItem {
    const { _count, ...plan } = row;
    return { ...plan, inUse: _count.applications > 0 };
  }

  private assertCodeName(code: string, name: string) {
    if (!code) throw new BadRequestException('INVALID_PLAN_CODE');
    if (!name) throw new BadRequestException('INVALID_PLAN_NAME');
  }

  private assertTermMonths(termMonths: number) {
    if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > 36) {
      throw new BadRequestException('INVALID_TERM_MONTHS');
    }
  }

  private parseAnnualRate(raw: string): Prisma.Decimal {
    if (!/^\d+(\.\d{1,2})?$/.test(raw.trim())) {
      throw new BadRequestException('INVALID_ANNUAL_RATE');
    }
    const value = new Prisma.Decimal(raw.trim());
    if (value.lt(0) || value.gt(100)) {
      throw new BadRequestException('INVALID_ANNUAL_RATE');
    }
    return value;
  }

  private rethrowUnique(err: unknown): never {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      throw new ConflictException('PLAN_CODE_EXISTS');
    }
    throw err;
  }

  private requireManage(ctx: TenantContext) {
    if (!hasPermission(ctx.role as PlatformRole | null, 'plans.manage')) {
      throw new ForbiddenException('Missing permission plans.manage.');
    }
  }

  private requireTenantId(ctx: TenantContext): string {
    if (!ctx.tenantId) {
      throw new ForbiddenException('Tenant context required.');
    }
    return ctx.tenantId;
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && npx jest src/plans/plans.service.spec.ts --no-cache`

Expected: PASS

- [ ] **Step 5: Commit (optional — only if user asked)**

```bash
git add backend/src/plans/plans.service.ts backend/src/plans/plans.service.spec.ts
git commit -m "$(cat <<'EOF'
feat(plans): OWNER create/patch with financial lock when in use

EOF
)"
```

---

### Task 3: DTOs + PlansController routes

**Files:**
- Create: `backend/src/plans/dto/create-installment-plan.dto.ts`
- Create: `backend/src/plans/dto/patch-installment-plan.dto.ts`
- Modify: `backend/src/plans/plans.controller.ts`
- Modify: `backend/src/plans/plans.controller.spec.ts`

**Interfaces:**
- Consumes: `PlansService.list|create|patch` and `PlanListItem` from Task 2
- Produces: HTTP
  - `GET /api/v1/installment-plans` → `{ data: SerializedPlan[] }`
  - `POST /api/v1/installment-plans` → `{ data: SerializedPlan }` (`plans.manage`)
  - `PATCH /api/v1/installment-plans/:id` → `{ data: SerializedPlan }` (`plans.manage`)
- `SerializedPlan` includes `annualRate: string` (2 decimals) and `inUse: boolean`

- [ ] **Step 1: Write failing controller tests**

Replace `plans.controller.spec.ts` with:

```ts
import { Test } from '@nestjs/testing';
import { InterestMethod, PlatformRole, Prisma } from '@prisma/client';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';

describe('PlansController', () => {
  const plans = {
    list: jest.fn(),
    create: jest.fn(),
    patch: jest.fn(),
  };

  beforeEach(() => jest.clearAllMocks());

  async function controller() {
    const moduleRef = await Test.createTestingModule({
      controllers: [PlansController],
      providers: [{ provide: PlansService, useValue: plans }],
    }).compile();
    return moduleRef.get(PlansController);
  }

  const owner = {
    tenantId: 'tenant-a',
    userId: 'user-1',
    role: PlatformRole.MERCHANT_OWNER,
  };

  it('serializes annual rate and inUse on list', async () => {
    plans.list.mockResolvedValue([
      {
        id: 'plan-1',
        code: 'FLAT-6',
        name: 'Flat 6 months',
        interestMethod: InterestMethod.FLAT,
        annualRate: new Prisma.Decimal('12.00'),
        termMonths: 6,
        active: true,
        inUse: true,
      },
    ]);

    const c = await controller();
    await expect(c.list(owner)).resolves.toEqual({
      data: [
        {
          id: 'plan-1',
          code: 'FLAT-6',
          name: 'Flat 6 months',
          interestMethod: InterestMethod.FLAT,
          annualRate: '12.00',
          termMonths: 6,
          active: true,
          inUse: true,
        },
      ],
    });
  });

  it('create returns serialized plan', async () => {
    plans.create.mockResolvedValue({
      id: 'plan-2',
      code: 'RED-9',
      name: 'Reducing 9',
      interestMethod: InterestMethod.REDUCING,
      annualRate: new Prisma.Decimal('18.50'),
      termMonths: 9,
      active: true,
      inUse: false,
    });
    const c = await controller();
    await expect(
      c.create(owner, {
        code: 'RED-9',
        name: 'Reducing 9',
        interestMethod: InterestMethod.REDUCING,
        annualRate: '18.50',
        termMonths: 9,
      }),
    ).resolves.toEqual({
      data: expect.objectContaining({
        id: 'plan-2',
        annualRate: '18.50',
        inUse: false,
      }),
    });
  });

  it('patch forwards id and body', async () => {
    plans.patch.mockResolvedValue({
      id: 'plan-1',
      code: 'FLAT-6',
      name: 'Renamed',
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      termMonths: 6,
      active: false,
      inUse: true,
    });
    const c = await controller();
    await expect(
      c.patch(owner, 'plan-1', { name: 'Renamed', active: false }),
    ).resolves.toEqual({
      data: expect.objectContaining({
        name: 'Renamed',
        active: false,
        annualRate: '12.00',
        inUse: true,
      }),
    });
    expect(plans.patch).toHaveBeenCalledWith(owner, 'plan-1', {
      name: 'Renamed',
      active: false,
    });
  });
});
```

- [ ] **Step 2: Run controller tests to verify they fail**

Run: `cd backend && npx jest src/plans/plans.controller.spec.ts --no-cache`

Expected: FAIL (create/patch missing)

- [ ] **Step 3: Add DTOs**

Create `backend/src/plans/dto/create-installment-plan.dto.ts`:

```ts
import { InterestMethod } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
} from 'class-validator';

export class CreateInstallmentPlanDto {
  @IsString()
  @MinLength(1)
  code!: string;

  @IsString()
  @MinLength(1)
  name!: string;

  @IsEnum(InterestMethod)
  interestMethod!: InterestMethod;

  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  annualRate!: string;

  @IsInt()
  @Min(1)
  @Max(36)
  termMonths!: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
```

Create `backend/src/plans/dto/patch-installment-plan.dto.ts`:

```ts
import { InterestMethod } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
} from 'class-validator';

export class PatchInstallmentPlanDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsEnum(InterestMethod)
  interestMethod?: InterestMethod;

  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  annualRate?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(36)
  termMonths?: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
```

- [ ] **Step 4: Update controller**

Replace `plans.controller.ts` with:

```ts
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/authz/permissions.guard';
import { RequirePermissions } from '../common/authz/require-permissions.decorator';
import { CurrentUser } from '../common/tenant/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context';
import { CreateInstallmentPlanDto } from './dto/create-installment-plan.dto';
import { PatchInstallmentPlanDto } from './dto/patch-installment-plan.dto';
import { PlanListItem, PlansService } from './plans.service';

@Controller('installment-plans')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get()
  async list(@CurrentUser() user: TenantContext) {
    const plans = await this.plans.list(user);
    return { data: plans.map((plan) => this.serializePlan(plan)) };
  }

  @Post()
  @RequirePermissions('plans.manage')
  async create(
    @CurrentUser() user: TenantContext,
    @Body() body: CreateInstallmentPlanDto,
  ) {
    const plan = await this.plans.create(user, body);
    return { data: this.serializePlan(plan) };
  }

  @Patch(':id')
  @RequirePermissions('plans.manage')
  async patch(
    @CurrentUser() user: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PatchInstallmentPlanDto,
  ) {
    const plan = await this.plans.patch(user, id, body);
    return { data: this.serializePlan(plan) };
  }

  private serializePlan(plan: PlanListItem) {
    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      interestMethod: plan.interestMethod,
      annualRate: plan.annualRate.toFixed(2),
      termMonths: plan.termMonths,
      active: plan.active,
      inUse: plan.inUse,
    };
  }
}
```

Note: GET stays open to any authenticated tenant member (no `@RequirePermissions`); POST/PATCH require `plans.manage` via guard.

Ensure `ValidationPipe` transforms numbers for `@IsInt()` — project already enables transform globally; if `termMonths` arrives as string in unit controller tests that is fine (service tests cover coercion path via DTO in e2e). For unit controller tests, pass number.

- [ ] **Step 5: Run controller + service tests**

Run: `cd backend && npx jest src/plans --no-cache`

Expected: PASS

- [ ] **Step 6: Commit (optional — only if user asked)**

```bash
git add backend/src/plans
git commit -m "$(cat <<'EOF'
feat(plans): expose create/patch installment-plans API

EOF
)"
```

---

### Task 4: Merchant Web Plans page + OWNER nav

**Files:**
- Create: `apps/merchant-web/src/plans-page.tsx`
- Create: `apps/merchant-web/src/plans-page.spec.tsx`
- Modify: `apps/merchant-web/src/App.tsx`
- Modify: `apps/merchant-web/src/i18n.ts`

**Interfaces:**
- Consumes: `GET/POST/PATCH /api/v1/installment-plans` from Task 3
- Produces: OWNER page `plans` in nav; list + create + edit with financial lock when `inUse`

- [ ] **Step 1: Write failing page test**

Create `apps/merchant-web/src/plans-page.spec.tsx` modeled on `payment-settings-page.spec.tsx`:

```tsx
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlansPage } from './plans-page';
import { I18nProvider } from './i18n-context';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function jsonResponse(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

const inUsePlan = {
  id: 'plan-1',
  code: 'FLAT-6',
  name: 'ผ่อน 6 เดือน',
  interestMethod: 'FLAT',
  annualRate: '12.00',
  termMonths: 6,
  active: true,
  inUse: true,
};

describe('PlansPage', () => {
  let root: Root;
  const fetchMock = vi.fn();

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    vi.unstubAllGlobals();
  });

  it('lists plans, creates FLAT plan, and locks financial fields when in use', async () => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
    });

    let listed = [inUsePlan];
    fetchMock.mockImplementation((input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.includes('/api/v1/installment-plans') && method === 'GET') {
        return jsonResponse(200, { data: listed });
      }
      if (url.includes('/api/v1/installment-plans') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        expect(body).toMatchObject({
          code: 'FLAT-10',
          name: 'ผ่อน 10 เดือน',
          interestMethod: 'FLAT',
          annualRate: '15.00',
          termMonths: 10,
        });
        const created = {
          id: 'plan-2',
          code: 'FLAT-10',
          name: 'ผ่อน 10 เดือน',
          interestMethod: 'FLAT',
          annualRate: '15.00',
          termMonths: 10,
          active: true,
          inUse: false,
        };
        listed = [inUsePlan, created];
        return jsonResponse(200, { data: created });
      }
      return jsonResponse(500, { error: { message: 'unexpected' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(
        <I18nProvider>
          <PlansPage onError={() => undefined} apiError={(m) => m} />
        </I18nProvider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('แผนผ่อน');
    expect(container.textContent).toContain('ผ่อน 6 เดือน');
    expect(container.textContent).toContain('FLAT-6');
    expect(container.textContent).not.toContain('plan-1');

    const setNativeValue = (el: HTMLInputElement | HTMLSelectElement, value: string) => {
      const proto = Object.getPrototypeOf(el) as HTMLInputElement;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      descriptor?.set?.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    await act(async () => {
      setNativeValue(container.querySelector('#plan-code') as HTMLInputElement, 'FLAT-10');
      setNativeValue(container.querySelector('#plan-name') as HTMLInputElement, 'ผ่อน 10 เดือน');
      setNativeValue(container.querySelector('#plan-rate') as HTMLInputElement, '15.00');
      setNativeValue(container.querySelector('#plan-months') as HTMLInputElement, '10');
      setNativeValue(container.querySelector('#plan-method') as HTMLSelectElement, 'FLAT');
    });

    await act(async () => {
      const form = container.querySelector('form') as HTMLFormElement;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(container.textContent).toContain('FLAT-10');

    await act(async () => {
      const editBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('แก้ไข'),
      ) as HTMLButtonElement;
      editBtn.click();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('แผนนี้ถูกใช้ในใบสมัครแล้ว');
    expect((container.querySelector('#edit-plan-code') as HTMLInputElement).disabled).toBe(
      true,
    );
    expect((container.querySelector('#edit-plan-rate') as HTMLInputElement).disabled).toBe(
      true,
    );
    expect((container.querySelector('#edit-plan-months') as HTMLInputElement).disabled).toBe(
      true,
    );
    expect((container.querySelector('#edit-plan-method') as HTMLSelectElement).disabled).toBe(
      true,
    );
  });
});
```

- [ ] **Step 2: Run page test to verify it fails**

Run: `cd apps/merchant-web && npx vitest run src/plans-page.spec.tsx`

Expected: FAIL (module not found)

- [ ] **Step 3: Implement `plans-page.tsx`**

Create `apps/merchant-web/src/plans-page.tsx` (full file, follow `branches-page.tsx` layout):

```tsx
import { useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { ApiError, apiRequest } from './api';
import { useI18n } from './i18n-context';
import {
  Alert,
  Button,
  EmptyState,
  FormField,
  Input,
  Page,
  Section,
  Select,
  Spinner,
  Table,
} from './ui';
import { MIP_STACK, MIP_TOKENS } from './ui/theme';

type PlanRow = {
  id: string;
  code: string;
  name: string;
  interestMethod: 'FLAT' | 'REDUCING';
  annualRate: string;
  termMonths: number;
  active: boolean;
  inUse: boolean;
};

export function PlansPage({
  onError,
  apiError,
}: {
  onError: (message: string | null) => void;
  apiError: (message: string) => string;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<PlanRow[]>([]);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [interestMethod, setInterestMethod] = useState<'FLAT' | 'REDUCING'>('FLAT');
  const [annualRate, setAnnualRate] = useState('12.00');
  const [termMonths, setTermMonths] = useState('6');
  const [editId, setEditId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [editMethod, setEditMethod] = useState<'FLAT' | 'REDUCING'>('FLAT');
  const [editRate, setEditRate] = useState('');
  const [editMonths, setEditMonths] = useState('');
  const [editActive, setEditActive] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<PlanRow[]>('/api/v1/installment-plans');
      setRows(data);
      onError(null);
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('plans.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [apiError, onError, t]);

  useEffect(() => {
    void reload();
  }, [reload]);

  function methodLabel(method: 'FLAT' | 'REDUCING') {
    return method === 'REDUCING' ? t('plans.methodReducing') : t('plans.methodFlat');
  }

  async function onCreate(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/v1/installment-plans', {
        method: 'POST',
        body: JSON.stringify({
          code: code.trim(),
          name: name.trim(),
          interestMethod,
          annualRate: annualRate.trim(),
          termMonths: Number(termMonths),
        }),
      });
      setCode('');
      setName('');
      setInterestMethod('FLAT');
      setAnnualRate('12.00');
      setTermMonths('6');
      onError(null);
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('plans.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  function startEdit(row: PlanRow) {
    setEditId(row.id);
    setEditCode(row.code);
    setEditName(row.name);
    setEditMethod(row.interestMethod);
    setEditRate(row.annualRate);
    setEditMonths(String(row.termMonths));
    setEditActive(row.active);
  }

  async function onSaveEdit() {
    if (!editId) return;
    const current = rows.find((r) => r.id === editId);
    if (!current) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        name: editName.trim(),
        active: editActive,
      };
      if (!current.inUse) {
        body.code = editCode.trim();
        body.interestMethod = editMethod;
        body.annualRate = editRate.trim();
        body.termMonths = Number(editMonths);
      }
      await apiRequest(`/api/v1/installment-plans/${editId}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setEditId(null);
      onError(null);
      await reload();
    } catch (err) {
      onError(err instanceof ApiError ? apiError(err.message) : t('plans.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  const editing = rows.find((r) => r.id === editId) ?? null;

  return (
    <Page title={t('nav.plans')}>
      <Section title={t('plans.createSection')}>
        <Box
          component="form"
          onSubmit={(e) => void onCreate(e)}
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 2,
            maxWidth: MIP_TOKENS.formMax,
          }}
        >
          <FormField label={t('plans.code')} htmlFor="plan-code" required>
            <Input id="plan-code" value={code} onChange={(e) => setCode(e.target.value)} required />
          </FormField>
          <FormField label={t('plans.name')} htmlFor="plan-name" required>
            <Input id="plan-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </FormField>
          <FormField label={t('plans.method')} htmlFor="plan-method" required>
            <Select
              id="plan-method"
              value={interestMethod}
              onChange={(e) =>
                setInterestMethod(e.target.value === 'REDUCING' ? 'REDUCING' : 'FLAT')
              }
            >
              <option value="FLAT">{t('plans.methodFlat')}</option>
              <option value="REDUCING">{t('plans.methodReducing')}</option>
            </Select>
          </FormField>
          <FormField label={t('plans.annualRate')} htmlFor="plan-rate" required>
            <Input
              id="plan-rate"
              value={annualRate}
              onChange={(e) => setAnnualRate(e.target.value)}
              required
            />
          </FormField>
          <FormField label={t('plans.termMonths')} htmlFor="plan-months" required>
            <Input
              id="plan-months"
              type="number"
              min={1}
              max={36}
              value={termMonths}
              onChange={(e) => setTermMonths(e.target.value)}
              required
            />
          </FormField>
          <Stack direction="row" spacing={MIP_STACK.actions} sx={{ gridColumn: '1 / -1' }}>
            <Button type="submit" variant="primary" disabled={saving}>
              {t('plans.create')}
            </Button>
          </Stack>
        </Box>
      </Section>

      <Section title={t('plans.listSection')}>
        {loading ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <EmptyState>{t('plans.empty')}</EmptyState>
        ) : (
          <Stack spacing={MIP_STACK.section}>
            <Table>
              <thead>
                <tr>
                  <th>{t('plans.name')}</th>
                  <th>{t('plans.code')}</th>
                  <th>{t('plans.method')}</th>
                  <th>{t('plans.annualRate')}</th>
                  <th>{t('plans.termMonths')}</th>
                  <th>{t('plans.active')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.name}</td>
                    <td>{row.code}</td>
                    <td>{methodLabel(row.interestMethod)}</td>
                    <td>{row.annualRate}</td>
                    <td>{row.termMonths}</td>
                    <td>{row.active ? t('plans.activeYes') : t('plans.activeNo')}</td>
                    <td>
                      <Button type="button" variant="secondary" onClick={() => startEdit(row)}>
                        {t('plans.edit')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>

            {editing ? (
              <Stack spacing={MIP_STACK.form} sx={{ maxWidth: MIP_TOKENS.formMax }}>
                {editing.inUse ? <Alert tone="info">{t('plans.inUseHint')}</Alert> : null}
                <FormField label={t('plans.code')} htmlFor="edit-plan-code" required>
                  <Input
                    id="edit-plan-code"
                    value={editCode}
                    disabled={editing.inUse}
                    onChange={(e) => setEditCode(e.target.value)}
                  />
                </FormField>
                <FormField label={t('plans.name')} htmlFor="edit-plan-name" required>
                  <Input
                    id="edit-plan-name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                </FormField>
                <FormField label={t('plans.method')} htmlFor="edit-plan-method" required>
                  <Select
                    id="edit-plan-method"
                    value={editMethod}
                    disabled={editing.inUse}
                    onChange={(e) =>
                      setEditMethod(e.target.value === 'REDUCING' ? 'REDUCING' : 'FLAT')
                    }
                  >
                    <option value="FLAT">{t('plans.methodFlat')}</option>
                    <option value="REDUCING">{t('plans.methodReducing')}</option>
                  </Select>
                </FormField>
                <FormField label={t('plans.annualRate')} htmlFor="edit-plan-rate" required>
                  <Input
                    id="edit-plan-rate"
                    value={editRate}
                    disabled={editing.inUse}
                    onChange={(e) => setEditRate(e.target.value)}
                  />
                </FormField>
                <FormField label={t('plans.termMonths')} htmlFor="edit-plan-months" required>
                  <Input
                    id="edit-plan-months"
                    type="number"
                    min={1}
                    max={36}
                    value={editMonths}
                    disabled={editing.inUse}
                    onChange={(e) => setEditMonths(e.target.value)}
                  />
                </FormField>
                <label>
                  <input
                    type="checkbox"
                    checked={editActive}
                    onChange={(e) => setEditActive(e.target.checked)}
                  />{' '}
                  {t('plans.active')}
                </label>
                <Stack direction="row" spacing={MIP_STACK.actions}>
                  <Button type="button" variant="primary" disabled={saving} onClick={() => void onSaveEdit()}>
                    {t('plans.save')}
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setEditId(null)}>
                    {t('plans.cancel')}
                  </Button>
                </Stack>
              </Stack>
            ) : null}
          </Stack>
        )}
      </Section>
    </Page>
  );
}
```

Remove unused `Typography` import if the linter complains — keep the file lint-clean.

- [ ] **Step 4: Wire App + i18n**

In `App.tsx`:

1. Extend `AppPage` with `'plans'`
2. Set `OWNER_PAGES` to `['paymentAccount', 'plans', 'staff', 'branches']`
3. `import { PlansPage } from './plans-page'`
4. Render `{page === 'plans' ? <PlansPage onError={setError} apiError={apiError} /> : null}` next to `paymentAccount`

In `i18n.ts` add TH keys (and matching EN keys):

```ts
'nav.plans': 'แผนผ่อน',
'plans.createSection': 'สร้างแผนผ่อน',
'plans.listSection': 'แผนทั้งหมด',
'plans.code': 'รหัสแผน',
'plans.name': 'ชื่อแผน',
'plans.method': 'วิธีคิดดอกเบี้ย',
'plans.methodFlat': 'Flat',
'plans.methodReducing': 'ลดต้นลดดอก',
'plans.annualRate': 'อัตราต่อปี (%)',
'plans.termMonths': 'จำนวนเดือน',
'plans.active': 'เปิดใช้',
'plans.activeYes': 'เปิด',
'plans.activeNo': 'ปิด',
'plans.create': 'สร้างแผน',
'plans.save': 'บันทึก',
'plans.cancel': 'ยกเลิก',
'plans.edit': 'แก้ไข',
'plans.inUseHint':
  'แผนนี้ถูกใช้ในใบสมัครแล้ว แก้ได้เฉพาะชื่อกับเปิด/ปิด — ถ้าต้องการอัตราหรือเดือนใหม่ ให้ปิดแผนนี้แล้วสร้างแผนใหม่',
'plans.loadFailed': 'โหลดแผนผ่อนไม่สำเร็จ',
'plans.saveFailed': 'บันทึกแผนผ่อนไม่สำเร็จ',
'plans.empty': 'ยังไม่มีแผนผ่อน',
```

EN mirrors: `'nav.plans': 'Plans'`, same structure with English copy.

- [ ] **Step 5: Run Vitest**

Run: `cd apps/merchant-web && npx vitest run src/plans-page.spec.tsx`

Expected: PASS

- [ ] **Step 6: Commit (optional — only if user asked)**

```bash
git add apps/merchant-web/src/plans-page.tsx apps/merchant-web/src/plans-page.spec.tsx apps/merchant-web/src/App.tsx apps/merchant-web/src/i18n.ts
git commit -m "$(cat <<'EOF'
feat(merchant-web): OWNER installment plans page

EOF
)"
```

---

### Task 5: Applications picker label + App nav regression

**Files:**
- Modify: `apps/merchant-web/src/App.tsx` (ApplicationsPage plan type + option label)
- Modify: `apps/merchant-web/src/App.spec.tsx` if plan label assertion exists

**Interfaces:**
- Consumes: plan list fields `interestMethod`, `termMonths`, `name`, `code` from GET (staff still active-only)
- Produces: option text like `{name} · {code} · Flat · {termMonths} เดือน` without UUID

- [ ] **Step 1: Update failing App.spec expectation**

In `App.spec.tsx`, the applications create test currently expects:

```ts
expect(container.textContent).toContain('ผ่อน 6 เดือน · FLAT-6 · 6');
```

Change mock plan to include `interestMethod: 'FLAT'` and update expectation to include method label, e.g. `ผ่อน 6 เดือน · FLAT-6 · Flat · 6`.

- [ ] **Step 2: Run App.spec to see failure**

Run: `cd apps/merchant-web && npx vitest run src/App.spec.tsx -t "creates an application"`

Expected: FAIL on label text

- [ ] **Step 3: Update ApplicationsPage plan state + option**

Widen plan type:

```ts
{
  id: string;
  code: string;
  name: string;
  termMonths: number;
  interestMethod: 'FLAT' | 'REDUCING';
}
```

Option label:

```tsx
{plan.name} · {plan.code} ·{' '}
{plan.interestMethod === 'REDUCING'
  ? t('plans.methodReducing')
  : t('plans.methodFlat')}{' '}
· {plan.termMonths}
```

Keep `value={plan.id}` (UUID ok as form value).

- [ ] **Step 4: Re-run App.spec**

Run: `cd apps/merchant-web && npx vitest run src/App.spec.tsx`

Expected: PASS

- [ ] **Step 5: Commit (optional — only if user asked)**

```bash
git add apps/merchant-web/src/App.tsx apps/merchant-web/src/App.spec.tsx
git commit -m "$(cat <<'EOF'
feat(merchant-web): show interest method on application plan picker

EOF
)"
```

---

### Task 6: Docs closeout

**Files:**
- Modify: `docs/superpowers/specs/2026-12-07-merchant-installment-plans-crud-design.md`
- Modify: `docs/project-management/DECISION-LOG.md` (D-097 → Accepted)
- Modify: `docs/roadmap/CURRENT-PHASE.md` (short note under Next / follow-up that OWNER plan CRUD is in flight or done when merged)

- [ ] **Step 1: Update spec status + plan link**

Set:

```md
**Status:** Approved — implementation plan `docs/superpowers/plans/2026-12-07-merchant-installment-plans-crud.md`
**Decision:** D-097
```

- [ ] **Step 2: Accept D-097**

Change D-097 Status from `Proposed` to `Accepted`.

- [ ] **Step 3: CURRENT-PHASE one-liner**

Add under Next (or a short shipped note when implementation completes): OWNER installment plan CRUD (D-097) — Merchant Web **แผนผ่อน**.

- [ ] **Step 4: Commit (optional — only if user asked)**

```bash
git add docs/superpowers/specs/2026-12-07-merchant-installment-plans-crud-design.md docs/project-management/DECISION-LOG.md docs/roadmap/CURRENT-PHASE.md
git commit -m "$(cat <<'EOF'
docs: accept D-097 merchant installment plan CRUD

EOF
)"
```

---

## Self-review (plan vs spec)

| Spec requirement | Task |
|------------------|------|
| OWNER-only mutate / `plans.manage` | Task 1, 2, 3 |
| GET active for staff; all + `inUse` for manage | Task 2, 3 |
| POST create FLAT/REDUCING + rate + months 1–36 | Task 2, 3 |
| PATCH lock financial when in use; name/active ok | Task 2 |
| No hard delete / no fees | Task 2–4 (not implemented) |
| Dedicated **แผนผ่อน** page | Task 4 |
| Applications picker shows method + months | Task 5 |
| Tests: unit, authz, isolation via tenant-scoped findFirst, MW | Tasks 1–5 |
| Seed plans kept | unchanged (`tenants.service`) |
| Decimal rate serialization | Task 3 |
| No UUID in UI labels | Task 4, 5 |

No TBD/placeholder steps remain; Task 4 includes full `PlansPage` source and a concrete Vitest.
