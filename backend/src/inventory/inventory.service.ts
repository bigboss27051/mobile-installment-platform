import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ImeiStatus,
  ImeiUnit,
  ProductVariant,
  Prisma,
  StockMovementType,
  Branch,
  StockMovement,
} from '@prisma/client';
import {
  assertBranchAccess,
  branchIdFilter,
} from '../common/authz/branch-scope';
import { TenantContext } from '../common/tenant/tenant-context';
import { PrismaService } from '../prisma/prisma.service';
import { ReceiveImeiDto } from './dto/receive-imei.dto';
import { ReserveImeiDto } from './dto/reserve-imei.dto';
import { TransferImeiDto } from './dto/transfer-imei.dto';

export interface ListImeiUnitsFilters {
  imei?: string;
  branchId?: string;
  status?: ImeiStatus;
}

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  async receive(ctx: TenantContext, input: ReceiveImeiDto): Promise<ImeiUnit> {
    const tenantId = this.requireTenantId(ctx);
    assertBranchAccess(ctx, input.branchId);
    const imei = input.imei?.trim() || null;
    const serial = input.serial?.trim() || null;
    if (!imei && !serial) {
      throw new BadRequestException('UNIT_IDENTITY_REQUIRED');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const branch = await tx.branch.findFirst({
          where: {
            id: input.branchId,
            tenantId,
          },
          select: { id: true },
        });

        if (!branch) {
          throw new NotFoundException('Branch not found.');
        }

        const variant = await tx.productVariant.findFirst({
          where: {
            id: input.variantId,
            tenantId,
          },
          select: { id: true },
        });

        if (!variant) {
          throw new NotFoundException('Variant not found.');
        }

        const imeiUnit = await tx.imeiUnit.create({
          data: {
            tenantId,
            branchId: input.branchId,
            variantId: input.variantId,
            imei,
            serial,
            status: ImeiStatus.AVAILABLE,
          },
        });

        await tx.stockMovement.create({
          data: {
            tenantId,
            imeiUnitId: imeiUnit.id,
            type: StockMovementType.RECEIVE,
            fromBranchId: null,
            toBranchId: input.branchId,
            actorUserId: ctx.userId,
            reason: input.reason ?? null,
          },
        });

        return imeiUnit;
      });
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const target = JSON.stringify(
          (error.meta as { target?: unknown } | undefined)?.target ?? '',
        );
        throw new ConflictException(
          target.includes('serial')
            ? 'SERIAL_ALREADY_EXISTS'
            : 'IMEI already exists for this tenant.',
        );
      }
      throw error;
    }
  }

  async transfer(
    ctx: TenantContext,
    imeiUnitId: string,
    input: TransferImeiDto,
  ): Promise<ImeiUnit> {
    const tenantId = this.requireTenantId(ctx);

    return this.prisma.$transaction(async (tx) => {
      const imeiUnit = await this.getImeiUnitOrThrow(tx, tenantId, imeiUnitId);
      assertBranchAccess(ctx, imeiUnit.branchId);
      assertBranchAccess(ctx, input.toBranchId);

      if (imeiUnit.status !== ImeiStatus.AVAILABLE) {
        throw new ConflictException('IMEI unit must be AVAILABLE to transfer.');
      }

      const targetBranch = await tx.branch.findFirst({
        where: {
          id: input.toBranchId,
          tenantId,
        },
        select: { id: true },
      });

      if (!targetBranch) {
        throw new NotFoundException('Destination branch not found.');
      }

      let updated: ImeiUnit;
      try {
        updated = await tx.imeiUnit.update({
          where: { id: imeiUnit.id, status: ImeiStatus.AVAILABLE },
          data: { branchId: input.toBranchId },
        });
      } catch (error: unknown) {
        this.rethrowTransitionRace(error);
      }

      await tx.stockMovement.create({
        data: {
          tenantId,
          imeiUnitId: imeiUnit.id,
          type: StockMovementType.TRANSFER,
          fromBranchId: imeiUnit.branchId,
          toBranchId: input.toBranchId,
          actorUserId: ctx.userId,
          reason: input.reason ?? null,
        },
      });

      return updated;
    });
  }

  async reserve(
    ctx: TenantContext,
    imeiUnitId: string,
    input: ReserveImeiDto,
  ): Promise<ImeiUnit> {
    const tenantId = this.requireTenantId(ctx);

    return this.prisma.$transaction(async (tx) => {
      const imeiUnit = await this.getImeiUnitOrThrow(tx, tenantId, imeiUnitId);
      assertBranchAccess(ctx, imeiUnit.branchId);

      if (imeiUnit.status !== ImeiStatus.AVAILABLE) {
        throw new ConflictException('IMEI unit must be AVAILABLE to reserve.');
      }

      let updated: ImeiUnit;
      try {
        updated = await tx.imeiUnit.update({
          where: { id: imeiUnit.id, status: ImeiStatus.AVAILABLE },
          data: { status: ImeiStatus.RESERVED },
        });
      } catch (error: unknown) {
        this.rethrowTransitionRace(error);
      }

      await tx.stockMovement.create({
        data: {
          tenantId,
          imeiUnitId: imeiUnit.id,
          type: StockMovementType.RESERVE,
          fromBranchId: imeiUnit.branchId,
          toBranchId: imeiUnit.branchId,
          actorUserId: ctx.userId,
          reason: input.reason ?? null,
        },
      });

      return updated;
    });
  }

  async release(
    ctx: TenantContext,
    imeiUnitId: string,
    input: ReserveImeiDto,
  ): Promise<ImeiUnit> {
    const tenantId = this.requireTenantId(ctx);

    return this.prisma.$transaction(async (tx) => {
      const imeiUnit = await this.getImeiUnitOrThrow(tx, tenantId, imeiUnitId);
      assertBranchAccess(ctx, imeiUnit.branchId);

      if (imeiUnit.status !== ImeiStatus.RESERVED) {
        throw new ConflictException('IMEI unit must be RESERVED to release.');
      }

      let updated: ImeiUnit;
      try {
        updated = await tx.imeiUnit.update({
          where: { id: imeiUnit.id, status: ImeiStatus.RESERVED },
          data: { status: ImeiStatus.AVAILABLE },
        });
      } catch (error: unknown) {
        this.rethrowTransitionRace(error);
      }

      await tx.stockMovement.create({
        data: {
          tenantId,
          imeiUnitId: imeiUnit.id,
          type: StockMovementType.RELEASE,
          fromBranchId: imeiUnit.branchId,
          toBranchId: imeiUnit.branchId,
          actorUserId: ctx.userId,
          reason: input.reason ?? null,
        },
      });

      return updated;
    });
  }

  async markSold(
    ctx: TenantContext,
    imeiUnitId: string,
    input: ReserveImeiDto,
  ): Promise<ImeiUnit> {
    const tenantId = this.requireTenantId(ctx);

    return this.prisma.$transaction(async (tx) => {
      const imeiUnit = await this.getImeiUnitOrThrow(tx, tenantId, imeiUnitId);
      assertBranchAccess(ctx, imeiUnit.branchId);

      if (imeiUnit.status !== ImeiStatus.RESERVED) {
        throw new ConflictException('IMEI unit must be RESERVED to mark sold.');
      }

      let updated: ImeiUnit;
      try {
        updated = await tx.imeiUnit.update({
          where: { id: imeiUnit.id, status: ImeiStatus.RESERVED },
          data: { status: ImeiStatus.SOLD },
        });
      } catch (error: unknown) {
        this.rethrowTransitionRace(error);
      }

      await tx.stockMovement.create({
        data: {
          tenantId,
          imeiUnitId: imeiUnit.id,
          type: StockMovementType.SELL,
          fromBranchId: imeiUnit.branchId,
          toBranchId: null,
          actorUserId: ctx.userId,
          reason: input.reason ?? null,
        },
      });

      return updated;
    });
  }

  async listImeiUnits(
    ctx: TenantContext,
    filters: ListImeiUnitsFilters,
  ): Promise<(ImeiUnit & { variant: ProductVariant; branch: Branch })[]> {
    const tenantId = this.requireTenantId(ctx);
    if (filters.branchId) {
      assertBranchAccess(ctx, filters.branchId);
    }
    const scope = branchIdFilter(ctx);
    return this.prisma.imeiUnit.findMany({
      where: {
        tenantId,
        imei: filters.imei,
        status: filters.status,
        ...(filters.branchId
          ? { branchId: filters.branchId }
          : scope.branchId
            ? { branchId: scope.branchId }
            : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: { variant: true, branch: true },
    });
  }

  async getImeiUnitById(
    ctx: TenantContext,
    imeiUnitId: string,
  ): Promise<ImeiUnit & { variant: ProductVariant; branch: Branch }> {
    const tenantId = this.requireTenantId(ctx);
    const imeiUnit = await this.prisma.imeiUnit.findFirst({
      where: {
        id: imeiUnitId,
        tenantId,
      },
      include: { variant: true, branch: true },
    });

    if (!imeiUnit) {
      throw new NotFoundException('IMEI unit not found.');
    }

    assertBranchAccess(ctx, imeiUnit.branchId);
    return imeiUnit;
  }

  async listMovements(
    ctx: TenantContext,
    imeiUnitId?: string,
  ): Promise<StockMovement[]> {
    const tenantId = this.requireTenantId(ctx);
    return this.prisma.stockMovement.findMany({
      where: {
        tenantId,
        imeiUnitId,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async getImeiUnitOrThrow(
    tx: Prisma.TransactionClient,
    tenantId: string,
    imeiUnitId: string,
  ): Promise<Pick<ImeiUnit, 'id' | 'branchId' | 'status'>> {
    const imeiUnit = await tx.imeiUnit.findFirst({
      where: {
        id: imeiUnitId,
        tenantId,
      },
      select: {
        id: true,
        branchId: true,
        status: true,
      },
    });

    if (!imeiUnit) {
      throw new NotFoundException('IMEI unit not found.');
    }

    return imeiUnit;
  }

  private requireTenantId(ctx: TenantContext): string {
    if (!ctx.tenantId) {
      throw new ForbiddenException('Tenant context required.');
    }
    return ctx.tenantId;
  }

  private rethrowTransitionRace(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2025'
    ) {
      throw new ConflictException(
        'IMEI unit changed by another process. Refresh and retry with current status.',
      );
    }
    throw error;
  }
}
