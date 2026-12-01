import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlatformRole, Prisma, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { TenantContext } from '../common/tenant/tenant-context';
import { PrismaService } from '../prisma/prisma.service';

export type StaffBranchView = { id: string; code: string; name: string };

export type StaffMemberView = {
  id: string;
  email: string;
  fullName: string;
  status: UserStatus;
  branches: StaffBranchView[];
};

@Injectable()
export class StaffService {
  constructor(private readonly prisma: PrismaService) {}

  async list(ctx: TenantContext): Promise<StaffMemberView[]> {
    const tenantId = this.requireTenantId(ctx);
    const rows = await this.prisma.user.findMany({
      where: { tenantId, role: PlatformRole.MERCHANT_STAFF },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        branchAssignments: {
          orderBy: { createdAt: 'asc' },
          select: {
            branch: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });
    return rows.map((row) => this.toView(row));
  }

  async create(
    ctx: TenantContext,
    input: {
      email: string;
      fullName: string;
      password: string;
      branchIds: string[];
    },
  ): Promise<StaffMemberView> {
    const tenantId = this.requireTenantId(ctx);
    const email = input.email.trim().toLowerCase();
    const fullName = input.fullName.trim();
    const uniqueBranches = [...new Set(input.branchIds)];
    if (!email || !fullName) {
      throw new BadRequestException('STAFF_EMAIL_NAME_REQUIRED');
    }
    if (uniqueBranches.length === 0) {
      throw new BadRequestException('STAFF_BRANCH_REQUIRED');
    }

    const branches = await this.prisma.branch.findMany({
      where: { tenantId, id: { in: uniqueBranches } },
      select: { id: true },
    });
    if (branches.length !== uniqueBranches.length) {
      throw new BadRequestException('BRANCH_NOT_IN_TENANT');
    }

    const passwordHash = await bcrypt.hash(input.password, 12);

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            tenantId,
            email,
            fullName,
            passwordHash,
            role: PlatformRole.MERCHANT_STAFF,
            status: UserStatus.ACTIVE,
          },
          select: { id: true },
        });
        await tx.userBranchAssignment.createMany({
          data: uniqueBranches.map((branchId) => ({
            tenantId,
            userId: user.id,
            branchId,
          })),
        });
        return user;
      });

      return this.requireStaffView(tenantId, created.id);
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException('STAFF_EMAIL_EXISTS');
      }
      throw err;
    }
  }

  async patch(
    ctx: TenantContext,
    userId: string,
    input: { fullName?: string; status?: UserStatus },
  ): Promise<StaffMemberView> {
    const tenantId = this.requireTenantId(ctx);
    const existing = await this.prisma.user.findFirst({
      where: { id: userId, tenantId, role: PlatformRole.MERCHANT_STAFF },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        role: true,
      },
    });
    if (!existing) {
      throw new NotFoundException('Staff user not found.');
    }

    const data: { fullName?: string; status?: UserStatus } = {};
    if (input.fullName !== undefined) {
      const fullName = input.fullName.trim();
      if (!fullName) {
        throw new BadRequestException('STAFF_NAME_REQUIRED');
      }
      data.fullName = fullName;
    }
    if (input.status !== undefined) {
      if (
        input.status !== UserStatus.ACTIVE &&
        input.status !== UserStatus.DISABLED
      ) {
        throw new BadRequestException('STAFF_STATUS_INVALID');
      }
      data.status = input.status;
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('STAFF_PATCH_EMPTY');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.id },
        data,
      });
      if (data.status === UserStatus.DISABLED) {
        await tx.refreshToken.deleteMany({ where: { userId: existing.id } });
      }
    });

    return this.requireStaffView(tenantId, existing.id);
  }

  async resetPassword(
    ctx: TenantContext,
    userId: string,
    password: string,
  ): Promise<{ ok: true }> {
    const tenantId = this.requireTenantId(ctx);
    const existing = await this.prisma.user.findFirst({
      where: { id: userId, tenantId, role: PlatformRole.MERCHANT_STAFF },
      select: { id: true, role: true },
    });
    if (!existing) {
      throw new NotFoundException('Staff user not found.');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.id },
        data: { passwordHash },
      });
      await tx.refreshToken.deleteMany({ where: { userId: existing.id } });
    });

    return { ok: true };
  }

  private async requireStaffView(
    tenantId: string,
    userId: string,
  ): Promise<StaffMemberView> {
    const row = await this.prisma.user.findFirst({
      where: { id: userId, tenantId, role: PlatformRole.MERCHANT_STAFF },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        branchAssignments: {
          orderBy: { createdAt: 'asc' },
          select: {
            branch: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });
    if (!row) {
      throw new NotFoundException('Staff user not found.');
    }
    return this.toView(row);
  }

  private toView(row: {
    id: string;
    email: string;
    fullName: string;
    status: UserStatus;
    branchAssignments: { branch: StaffBranchView }[];
  }): StaffMemberView {
    return {
      id: row.id,
      email: row.email,
      fullName: row.fullName,
      status: row.status,
      branches: row.branchAssignments.map((a) => a.branch),
    };
  }

  private requireTenantId(ctx: TenantContext): string {
    if (!ctx.tenantId) {
      throw new ForbiddenException('Tenant context required.');
    }
    return ctx.tenantId;
  }
}
