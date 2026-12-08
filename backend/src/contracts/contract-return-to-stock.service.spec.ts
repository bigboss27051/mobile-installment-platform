import {
  BadRequestException,
  ConflictException,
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
import { ContractReturnToStockService } from './contract-return-to-stock.service';

describe('ContractReturnToStockService', () => {
  const prisma = {
    contract: {
      findFirst: jest.fn(),
      findFirstOrThrow: jest.fn(),
      updateMany: jest.fn(),
    },
    deviceContractBinding: {
      findFirst: jest.fn(),
    },
    device: {
      findFirst: jest.fn(),
    },
    imeiUnit: {
      updateMany: jest.fn(),
    },
    stockMovement: {
      create: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  const deviceRecovery = {
    cleanupForContractReturn: jest.fn(),
  };

  const service = new ContractReturnToStockService(
    prisma as never,
    deviceRecovery as never,
  );

  const ctx = {
    userId: 'staff-1',
    tenantId: 'tenant-a',
    role: PlatformRole.MERCHANT_STAFF,
    branchIds: null as string[] | null,
  };

  const activeContract = {
    id: 'c1',
    tenantId: 'tenant-a',
    contractNumber: 'C000001',
    imeiUnitId: 'u1',
    status: ContractStatus.ACTIVE,
    closeReasonKind: null,
    closeReason: null,
    closedAt: null,
    returnToStockIdempotencyKey: null,
    imeiUnit: {
      id: 'u1',
      status: ImeiStatus.SOLD,
      branchId: 'b1',
    },
  };

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation(
      async (fn: (tx: typeof prisma) => unknown) => fn(prisma),
    );
  });

  async function runPayoff(overrides?: {
    reasonKind?: ContractCloseReasonKind;
    reason?: string;
    key?: string;
  }) {
    return service.returnToStock(
      ctx as never,
      'c1',
      {
        reasonKind: overrides?.reasonKind ?? ContractCloseReasonKind.PAYOFF,
        reason: overrides?.reason ?? 'paid in full lab',
      },
      overrides?.key ?? 'idem-1',
    );
  }

  function stubCloseHappyPath() {
    prisma.contract.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(activeContract);
    prisma.contract.updateMany.mockResolvedValue({ count: 1 });
    prisma.deviceContractBinding.findFirst.mockResolvedValue({
      deviceId: 'd1',
    });
    prisma.device.findFirst.mockResolvedValue({
      id: 'd1',
      imeiUnitId: 'u1',
    });
    deviceRecovery.cleanupForContractReturn.mockResolvedValue(undefined);
    prisma.imeiUnit.updateMany.mockResolvedValue({ count: 1 });
    prisma.stockMovement.create.mockResolvedValue({});
    const closedAt = new Date('2026-12-08T10:00:00.000Z');
    prisma.contract.findFirstOrThrow.mockResolvedValue({
      id: 'c1',
      contractNumber: 'C000001',
      status: ContractStatus.CLOSED,
      closedAt,
      closeReasonKind: ContractCloseReasonKind.PAYOFF,
      closeReason: 'paid in full lab',
    });
  }

  it('PAYOFF closes contract, returns IMEI, cleans device', async () => {
    stubCloseHappyPath();
    const result = await runPayoff();
    expect(result.status).toBe(ContractStatus.CLOSED);
    expect(result.closeReasonKind).toBe(ContractCloseReasonKind.PAYOFF);
    expect(result.imeiStatus).toBe(ImeiStatus.AVAILABLE);
    expect(result.deviceStatus).toBe(DeviceLifecycleStatus.UNENROLLED);
    expect(result.contractNumber).toBe('C000001');
    expect(deviceRecovery.cleanupForContractReturn).toHaveBeenCalled();
    expect(prisma.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: StockMovementType.RETURN,
          imeiUnitId: 'u1',
        }),
      }),
    );
  });

  it('REPOSSESS uses REPOSSESS kind', async () => {
    stubCloseHappyPath();
    prisma.contract.findFirstOrThrow.mockResolvedValue({
      id: 'c1',
      contractNumber: 'C000001',
      status: ContractStatus.CLOSED,
      closedAt: new Date('2026-12-08T10:00:00.000Z'),
      closeReasonKind: ContractCloseReasonKind.REPOSSESS,
      closeReason: 'repossess lab',
    });
    const result = await runPayoff({
      reasonKind: ContractCloseReasonKind.REPOSSESS,
      reason: 'repossess lab',
    });
    expect(result.closeReasonKind).toBe(ContractCloseReasonKind.REPOSSESS);
    expect(prisma.contract.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          closeReasonKind: ContractCloseReasonKind.REPOSSESS,
        }),
      }),
    );
  });

  it('rejects empty reason', async () => {
    await expect(runPayoff({ reason: '   ' })).rejects.toMatchObject({
      message: 'RETURN_REASON_REQUIRED',
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects missing Idempotency-Key', async () => {
    await expect(
      service.returnToStock(
        ctx as never,
        'c1',
        { reasonKind: ContractCloseReasonKind.PAYOFF, reason: 'x' },
        undefined,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects non-ACTIVE contract', async () => {
    prisma.contract.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...activeContract,
        status: ContractStatus.DRAFT,
      });
    await expect(runPayoff()).rejects.toMatchObject({
      message: 'CONTRACT_NOT_ACTIVE',
    });
  });

  it('rejects already CLOSED contract', async () => {
    prisma.contract.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...activeContract,
        status: ContractStatus.CLOSED,
      });
    await expect(runPayoff()).rejects.toMatchObject({
      message: 'CONTRACT_ALREADY_CLOSED',
    });
  });

  it('rejects when IMEI is not SOLD', async () => {
    prisma.contract.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...activeContract,
        imeiUnit: { id: 'u1', status: ImeiStatus.AVAILABLE, branchId: 'b1' },
      });
    await expect(runPayoff()).rejects.toMatchObject({
      message: 'IMEI_NOT_SOLD',
    });
  });

  it('idempotent replay returns prior result without second movement', async () => {
    const closedAt = new Date('2026-12-08T10:00:00.000Z');
    prisma.contract.findFirst.mockResolvedValueOnce({
      id: 'c1',
      contractNumber: 'C000001',
      status: ContractStatus.CLOSED,
      closedAt,
      closeReasonKind: ContractCloseReasonKind.PAYOFF,
      closeReason: 'paid in full lab',
      imeiUnit: { id: 'u1', status: ImeiStatus.AVAILABLE, branchId: 'b1' },
    });
    const result = await runPayoff();
    expect(result.status).toBe(ContractStatus.CLOSED);
    expect(result.imeiStatus).toBe(ImeiStatus.AVAILABLE);
    expect(prisma.contract.updateMany).not.toHaveBeenCalled();
    expect(prisma.stockMovement.create).not.toHaveBeenCalled();
    expect(deviceRecovery.cleanupForContractReturn).not.toHaveBeenCalled();
  });

  it('other tenant contract is not found', async () => {
    prisma.contract.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    await expect(runPayoff()).rejects.toBeInstanceOf(NotFoundException);
  });

  it('closes and returns IMEI when no device row exists', async () => {
    prisma.contract.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(activeContract);
    prisma.contract.updateMany.mockResolvedValue({ count: 1 });
    prisma.deviceContractBinding.findFirst.mockResolvedValue(null);
    prisma.device.findFirst.mockResolvedValue(null);
    prisma.imeiUnit.updateMany.mockResolvedValue({ count: 1 });
    prisma.stockMovement.create.mockResolvedValue({});
    prisma.contract.findFirstOrThrow.mockResolvedValue({
      id: 'c1',
      contractNumber: 'C000001',
      status: ContractStatus.CLOSED,
      closedAt: new Date('2026-12-08T10:00:00.000Z'),
      closeReasonKind: ContractCloseReasonKind.PAYOFF,
      closeReason: 'paid in full lab',
    });

    const result = await runPayoff();
    expect(result.deviceStatus).toBeNull();
    expect(result.imeiStatus).toBe(ImeiStatus.AVAILABLE);
    expect(deviceRecovery.cleanupForContractReturn).not.toHaveBeenCalled();
  });
});
