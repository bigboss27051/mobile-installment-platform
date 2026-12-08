import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ContractCloseReasonKind,
  ContractStatus,
  DeviceLifecycleStatus,
  ImeiStatus,
  PlatformRole,
  StockMovementType,
} from '@prisma/client';
import { imeiUnitBranchFilter } from '../common/authz/branch-scope';
import { TenantContext } from '../common/tenant/tenant-context';
import { DeviceRecoveryService } from '../devices/device-recovery.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReturnToStockDto } from './dto/return-to-stock.dto';

export type ReturnToStockResult = {
  id: string;
  contractNumber: string;
  status: ContractStatus;
  closedAt: string;
  closeReasonKind: ContractCloseReasonKind;
  closeReason: string;
  imeiStatus: ImeiStatus;
  deviceStatus: DeviceLifecycleStatus | null;
};

@Injectable()
export class ContractReturnToStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly deviceRecovery: DeviceRecoveryService,
  ) {}

  async returnToStock(
    ctx: TenantContext,
    contractId: string,
    dto: ReturnToStockDto,
    idempotencyKey: string | undefined,
  ): Promise<ReturnToStockResult> {
    const tenantId = this.requireTenantId(ctx);
    this.requireMutateRole(ctx);
    const key = this.requireIdempotencyKey(idempotencyKey);
    const reason = dto.reason?.trim();
    if (!reason) {
      throw new ConflictException('RETURN_REASON_REQUIRED');
    }
    if (!Object.values(ContractCloseReasonKind).includes(dto.reasonKind)) {
      throw new ConflictException('RETURN_REASON_KIND_INVALID');
    }

    return this.prisma.$transaction(async (tx) => {
      const byKey = await tx.contract.findFirst({
        where: { tenantId, returnToStockIdempotencyKey: key },
        include: { imeiUnit: true },
      });
      if (byKey) {
        if (byKey.id !== contractId) {
          throw new ConflictException(
            'Idempotency-Key has already been used with a different return-to-stock payload.',
          );
        }
        if (
          byKey.closeReasonKind !== dto.reasonKind ||
          byKey.closeReason !== reason
        ) {
          throw new ConflictException(
            'Idempotency-Key has already been used with a different return-to-stock payload.',
          );
        }
        return this.toResult(byKey, byKey.imeiUnit.status, null);
      }

      const contract = await tx.contract.findFirst({
        where: {
          id: contractId,
          tenantId,
          ...imeiUnitBranchFilter(ctx),
        },
        include: { imeiUnit: true },
      });
      if (!contract) {
        throw new NotFoundException('Contract not found.');
      }
      if (contract.status === ContractStatus.CLOSED) {
        throw new ConflictException('CONTRACT_ALREADY_CLOSED');
      }
      if (contract.status !== ContractStatus.ACTIVE) {
        throw new ConflictException('CONTRACT_NOT_ACTIVE');
      }
      if (contract.imeiUnit.status !== ImeiStatus.SOLD) {
        throw new ConflictException('IMEI_NOT_SOLD');
      }

      const closedAt = new Date();
      const closed = await tx.contract.updateMany({
        where: {
          id: contract.id,
          tenantId,
          status: ContractStatus.ACTIVE,
        },
        data: {
          status: ContractStatus.CLOSED,
          closedAt,
          closeReasonKind: dto.reasonKind,
          closeReason: reason,
          closeActorUserId: ctx.userId,
          returnToStockIdempotencyKey: key,
        },
      });
      if (closed.count === 0) {
        throw new ConflictException('CONTRACT_NOT_ACTIVE');
      }

      let deviceStatus: DeviceLifecycleStatus | null = null;
      const activeBinding = await tx.deviceContractBinding.findFirst({
        where: {
          tenantId,
          contractId: contract.id,
          status: 'ACTIVE',
        },
        select: { deviceId: true },
      });
      let deviceId = activeBinding?.deviceId ?? null;
      if (!deviceId) {
        const byImei = await tx.device.findFirst({
          where: { tenantId, imeiUnitId: contract.imeiUnitId },
          orderBy: { updatedAt: 'desc' },
          select: { id: true },
        });
        deviceId = byImei?.id ?? null;
      }
      if (deviceId) {
        const device = await tx.device.findFirst({
          where: { id: deviceId, tenantId },
          select: { id: true, imeiUnitId: true },
        });
        if (device) {
          await this.deviceRecovery.cleanupForContractReturn(tx, {
            tenantId,
            deviceId: device.id,
            imeiUnitId: device.imeiUnitId,
            actorUserId: ctx.userId,
            reason,
            resultTag: 'RETURN_TO_STOCK',
          });
          deviceStatus = DeviceLifecycleStatus.UNENROLLED;
        }
      }

      const returned = await tx.imeiUnit.updateMany({
        where: {
          id: contract.imeiUnitId,
          tenantId,
          status: ImeiStatus.SOLD,
        },
        data: { status: ImeiStatus.AVAILABLE },
      });
      if (returned.count === 0) {
        throw new ConflictException('IMEI_STATUS_CONFLICT');
      }
      await tx.stockMovement.create({
        data: {
          tenantId,
          imeiUnitId: contract.imeiUnitId,
          type: StockMovementType.RETURN,
          fromBranchId: contract.imeiUnit.branchId,
          toBranchId: null,
          actorUserId: ctx.userId,
          reason: `RETURN ${dto.reasonKind}: ${contract.contractNumber} — ${reason}`,
        },
      });

      const updated = await tx.contract.findFirstOrThrow({
        where: { id: contract.id, tenantId },
      });
      return this.toResult(updated, ImeiStatus.AVAILABLE, deviceStatus);
    });
  }

  private toResult(
    contract: {
      id: string;
      contractNumber: string;
      status: ContractStatus;
      closedAt: Date | null;
      closeReasonKind: ContractCloseReasonKind | null;
      closeReason: string | null;
    },
    imeiStatus: ImeiStatus,
    deviceStatus: DeviceLifecycleStatus | null,
  ): ReturnToStockResult {
    if (
      !contract.closedAt ||
      !contract.closeReasonKind ||
      !contract.closeReason
    ) {
      throw new ConflictException('CONTRACT_CLOSE_INCOMPLETE');
    }
    return {
      id: contract.id,
      contractNumber: contract.contractNumber,
      status: contract.status,
      closedAt: contract.closedAt.toISOString(),
      closeReasonKind: contract.closeReasonKind,
      closeReason: contract.closeReason,
      imeiStatus,
      deviceStatus,
    };
  }

  private requireTenantId(ctx: TenantContext): string {
    if (!ctx.tenantId) {
      throw new ForbiddenException('Tenant context required.');
    }
    return ctx.tenantId;
  }

  private requireMutateRole(ctx: TenantContext): void {
    if (
      ctx.role !== PlatformRole.MERCHANT_OWNER &&
      ctx.role !== PlatformRole.MERCHANT_STAFF
    ) {
      throw new ForbiddenException('Only merchant staff can mutate contracts.');
    }
  }

  private requireIdempotencyKey(idempotencyKey: string | undefined): string {
    const key = idempotencyKey?.trim();
    if (!key) {
      throw new BadRequestException('Idempotency-Key header is required.');
    }
    return key;
  }
}
