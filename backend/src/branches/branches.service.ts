import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TenantContext } from '../common/tenant/tenant-context';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class BranchesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    ctx: TenantContext,
    input: { code: string; name: string },
  ): Promise<{ id: string; code: string; name: string }> {
    const tenantId = this.requireTenantId(ctx);
    const code = input.code.trim();
    const name = input.name.trim();
    if (!code || !name) {
      throw new BadRequestException('BRANCH_CODE_NAME_REQUIRED');
    }

    try {
      return await this.prisma.branch.create({
        data: { tenantId, code, name },
        select: { id: true, code: true, name: true },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException('BRANCH_CODE_EXISTS');
      }
      throw err;
    }
  }

  async rename(
    ctx: TenantContext,
    branchId: string,
    input: { name: string },
  ): Promise<{ id: string; code: string; name: string }> {
    const tenantId = this.requireTenantId(ctx);
    const name = input.name.trim();
    if (!name) {
      throw new BadRequestException('BRANCH_NAME_REQUIRED');
    }

    const existing = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
      select: { id: true, code: true, name: true },
    });
    if (!existing) {
      throw new NotFoundException('Branch not found.');
    }

    return this.prisma.branch.update({
      where: { id: existing.id },
      data: { name },
      select: { id: true, code: true, name: true },
    });
  }

  private requireTenantId(ctx: TenantContext): string {
    if (!ctx.tenantId) {
      throw new ForbiddenException('Tenant context required.');
    }
    return ctx.tenantId;
  }
}
