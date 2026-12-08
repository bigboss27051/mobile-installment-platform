import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  InterestMethod,
  PlatformRole,
  Prisma,
  TenantStatus,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { TenantContext } from '../common/tenant/tenant-context';
import { PrismaService } from '../prisma/prisma.service';
import { SalesAttributionService } from '../sales/sales-attribution.service';
import { allocateTenantSlug } from './tenant-slug';

export interface CreateTenantWithOwnerInput {
  tenantName: string;
  branchCode: string;
  branchName: string;
  ownerEmail: string;
  ownerPassword: string;
  ownerFullName: string;
  inviteCode?: string;
}

@Injectable()
export class TenantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly salesAttributions: SalesAttributionService,
  ) {}

  async createTenantWithOwner(input: CreateTenantWithOwnerInput): Promise<{
    tenantId: string;
    userId: string;
    branchId: string;
    salesAttributionBound: boolean;
    salesAttributionWarning: string | null;
  }> {
    const passwordHash = await bcrypt.hash(input.ownerPassword, 12);

    return this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: input.tenantName,
          slug: allocateTenantSlug(input.tenantName, randomUUID()),
          status: TenantStatus.ACTIVE,
        },
      });

      const branch = await tx.branch.create({
        data: {
          tenantId: tenant.id,
          code: input.branchCode,
          name: input.branchName,
        },
      });

      const user = await tx.user.create({
        data: {
          tenantId: tenant.id,
          email: input.ownerEmail.toLowerCase(),
          passwordHash,
          fullName: input.ownerFullName,
          role: PlatformRole.MERCHANT_OWNER,
        },
      });

      await tx.installmentPlan.createMany({
        data: [
          {
            tenantId: tenant.id,
            code: 'FLAT-6',
            name: 'Flat 6 months',
            interestMethod: InterestMethod.FLAT,
            annualRate: new Prisma.Decimal('12.00'),
            termMonths: 6,
            active: true,
          },
          {
            tenantId: tenant.id,
            code: 'REDUCING-12',
            name: 'Reducing 12 months',
            interestMethod: InterestMethod.REDUCING,
            annualRate: new Prisma.Decimal('18.00'),
            termMonths: 12,
            active: true,
          },
        ],
      });

      const attribution = await this.salesAttributions.tryBindOnRegister(
        tx,
        tenant.id,
        input.inviteCode,
        user.id,
      );

      return {
        tenantId: tenant.id,
        userId: user.id,
        branchId: branch.id,
        salesAttributionBound: attribution.bound,
        salesAttributionWarning: attribution.warning,
      };
    });
  }

  async getTenantByIdForContext(
    tenantId: string,
    ctx: TenantContext,
  ): Promise<{
    id: string;
    name: string;
    slug?: string;
    branches?: { id: string; code: string; name: string }[];
  }> {
    if (ctx.role !== PlatformRole.SUPER_ADMIN && ctx.tenantId !== tenantId) {
      throw new ForbiddenException('You cannot access this resource.');
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        name: true,
        slug: true,
        branches: { select: { id: true, code: true, name: true } },
      },
    });

    if (!tenant) {
      throw new NotFoundException('Tenant not found.');
    }

    if (ctx.role === PlatformRole.MERCHANT_STAFF) {
      const allowed = new Set(ctx.branchIds ?? []);
      return {
        ...tenant,
        branches: tenant.branches.filter((b) => allowed.has(b.id)),
      };
    }

    return tenant;
  }

  async getPublicBySlug(
    slug: string,
  ): Promise<{ id: string; name: string; slug: string }> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { slug: slug.trim() },
      select: { id: true, name: true, slug: true, status: true },
    });
    if (!tenant || tenant.status !== TenantStatus.ACTIVE) {
      throw new NotFoundException('Tenant not found.');
    }
    return { id: tenant.id, name: tenant.name, slug: tenant.slug };
  }
}
