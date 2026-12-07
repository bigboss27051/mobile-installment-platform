import {
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { Prisma, SalesWithdrawStatus } from '@prisma/client';
import { SalesWithdrawService } from './sales-withdraw.service';

describe('SalesWithdrawService', () => {
  const prisma: {
    salesAgentProfile: { findUnique: jest.Mock; update: jest.Mock };
    salesWithdrawRequest: {
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      findMany: jest.Mock;
    };
    salesAuditEvent: { create: jest.Mock };
    $transaction: jest.Mock;
    $queryRaw: jest.Mock;
  } = {
    salesAgentProfile: { findUnique: jest.fn(), update: jest.fn() },
    salesWithdrawRequest: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
    },
    salesAuditEvent: { create: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
  };
  prisma.$transaction.mockImplementation(
    async (fn: (t: typeof prisma) => unknown) => fn(prisma),
  );

  const service = new SalesWithdrawService(prisma as never);

  beforeEach(() => jest.clearAllMocks());

  it('requests withdraw locking available into pending', async () => {
    prisma.salesAgentProfile.findUnique.mockResolvedValue({
      userId: 'agent-1',
      availableThb: new Prisma.Decimal('500.00'),
      pendingWithdrawThb: new Prisma.Decimal('0'),
      bankName: 'KBANK',
      bankAccountNumber: '1234567890',
      bankAccountName: 'Sale One',
      suspendedAt: new Date(),
    });
    prisma.salesWithdrawRequest.findFirst
      .mockResolvedValueOnce(null) // pending check
      .mockResolvedValueOnce({ requestNumber: 'SW000001' }); // latest number
    prisma.salesWithdrawRequest.create.mockResolvedValue({
      id: 'w1',
      requestNumber: 'SW000002',
      amountThb: new Prisma.Decimal('100.00'),
      status: SalesWithdrawStatus.PENDING,
      bankName: 'KBANK',
      bankAccountNumber: '1234567890',
      bankAccountName: 'Sale One',
      paymentRef: null,
      saNote: null,
      createdAt: new Date('2026-12-07T00:00:00Z'),
      resolvedAt: null,
    });

    const view = await service.request('agent-1', '100');
    expect(view.requestNumber).toBe('SW000002');
    expect(view.amountThb).toBe('100.00');
    expect(view.bankAccountNumberMasked).toBe('******7890');
    expect(prisma.salesAgentProfile.update).toHaveBeenCalled();
  });

  it('rejects below minimum', async () => {
    await expect(service.request('agent-1', '99.99')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects second pending', async () => {
    prisma.salesAgentProfile.findUnique.mockResolvedValue({
      userId: 'agent-1',
      availableThb: new Prisma.Decimal('500.00'),
      pendingWithdrawThb: new Prisma.Decimal('100.00'),
      bankName: 'KBANK',
      bankAccountNumber: '1234567890',
      bankAccountName: 'Sale One',
      suspendedAt: null,
    });
    prisma.salesWithdrawRequest.findFirst.mockResolvedValue({ id: 'pending' });
    await expect(service.request('agent-1', '100')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('cancels pending and restores available', async () => {
    prisma.salesWithdrawRequest.findUnique.mockResolvedValue({
      id: 'w1',
      salesAgentUserId: 'agent-1',
      amountThb: new Prisma.Decimal('100.00'),
      status: SalesWithdrawStatus.PENDING,
      requestNumber: 'SW000001',
      bankName: 'KBANK',
      bankAccountNumber: '1234567890',
      bankAccountName: 'Sale One',
      paymentRef: null,
      saNote: null,
      createdAt: new Date(),
      resolvedAt: null,
    });
    prisma.salesAgentProfile.findUnique.mockResolvedValue({
      userId: 'agent-1',
      availableThb: new Prisma.Decimal('400.00'),
      pendingWithdrawThb: new Prisma.Decimal('100.00'),
    });
    prisma.salesWithdrawRequest.update.mockResolvedValue({
      id: 'w1',
      requestNumber: 'SW000001',
      amountThb: new Prisma.Decimal('100.00'),
      status: SalesWithdrawStatus.CANCELLED,
      bankName: 'KBANK',
      bankAccountNumber: '1234567890',
      bankAccountName: 'Sale One',
      paymentRef: null,
      saNote: null,
      createdAt: new Date(),
      resolvedAt: new Date(),
    });

    const view = await service.cancel('agent-1', 'w1');
    expect(view.status).toBe('CANCELLED');
    expect(prisma.salesAgentProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          availableThb: expect.anything(),
        }),
      }),
    );
  });
});
