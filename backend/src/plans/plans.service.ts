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
      throw new ConflictException('PLAN_IN_USE_FINANCIAL_LOCKED');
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
