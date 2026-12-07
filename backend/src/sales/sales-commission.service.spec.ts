import { Prisma, SalesCommissionSourceType } from '@prisma/client';
import { SalesCommissionService } from './sales-commission.service';

describe('SalesCommissionService', () => {
  const prisma: {
    mdmCreditPurchase: { findUnique: jest.Mock };
    tenantSalesAttribution: { findFirst: jest.Mock };
    salesAgentProfile: { findUnique: jest.Mock; update: jest.Mock };
    salesCommissionEntry: {
      findUnique: jest.Mock;
      create: jest.Mock;
    };
    salesAuditEvent: { create: jest.Mock };
    $transaction: jest.Mock;
    $queryRaw: jest.Mock;
  } = {
    mdmCreditPurchase: { findUnique: jest.fn() },
    tenantSalesAttribution: { findFirst: jest.fn() },
    salesAgentProfile: { findUnique: jest.fn(), update: jest.fn() },
    salesCommissionEntry: { findUnique: jest.fn(), create: jest.fn() },
    salesAuditEvent: { create: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
  };
  prisma.$transaction.mockImplementation(
    async (fn: (t: typeof prisma) => unknown) => fn(prisma),
  );

  const service = new SalesCommissionService(prisma as never);

  beforeEach(() => jest.clearAllMocks());

  it('accrues commission for attributed purchase', async () => {
    prisma.mdmCreditPurchase.findUnique.mockResolvedValue({
      id: 'purchase-1',
      tenantId: 'tenant-1',
      priceThb: new Prisma.Decimal('8100.00'),
      status: 'SUCCEEDED',
    });
    prisma.tenantSalesAttribution.findFirst.mockResolvedValue({
      salesAgentUserId: 'agent-1',
    });
    prisma.salesCommissionEntry.findUnique.mockResolvedValue(null);
    prisma.salesAgentProfile.findUnique.mockResolvedValue({
      userId: 'agent-1',
      suspendedAt: null,
      commissionRatePercent: new Prisma.Decimal('10.00'),
      availableThb: new Prisma.Decimal('0'),
    });
    prisma.salesCommissionEntry.create.mockResolvedValue({
      id: 'entry-1',
      commissionThb: new Prisma.Decimal('810.00'),
    });

    const result = await service.accrueForPurchase('purchase-1');
    expect(result).toEqual({ accrued: true, commissionThb: '810.00' });
    expect(prisma.salesAgentProfile.update).toHaveBeenCalled();
    expect(prisma.salesAuditEvent.create).toHaveBeenCalled();
  });

  it('is idempotent for same purchase', async () => {
    prisma.mdmCreditPurchase.findUnique.mockResolvedValue({
      id: 'purchase-1',
      tenantId: 'tenant-1',
      priceThb: new Prisma.Decimal('8100.00'),
      status: 'SUCCEEDED',
    });
    prisma.tenantSalesAttribution.findFirst.mockResolvedValue({
      salesAgentUserId: 'agent-1',
    });
    prisma.salesCommissionEntry.findUnique.mockResolvedValue({
      id: 'entry-1',
      commissionThb: new Prisma.Decimal('810.00'),
    });

    const result = await service.accrueForPurchase('purchase-1');
    expect(result).toEqual({ accrued: false, commissionThb: '810.00' });
    expect(prisma.salesCommissionEntry.create).not.toHaveBeenCalled();
  });

  it('no-ops without attribution', async () => {
    prisma.mdmCreditPurchase.findUnique.mockResolvedValue({
      id: 'purchase-1',
      tenantId: 'tenant-1',
      priceThb: new Prisma.Decimal('8100.00'),
      status: 'SUCCEEDED',
    });
    prisma.tenantSalesAttribution.findFirst.mockResolvedValue(null);
    await expect(service.accrueForPurchase('purchase-1')).resolves.toEqual({
      accrued: false,
      commissionThb: null,
    });
  });

  it('no-ops when agent suspended', async () => {
    prisma.mdmCreditPurchase.findUnique.mockResolvedValue({
      id: 'purchase-1',
      tenantId: 'tenant-1',
      priceThb: new Prisma.Decimal('8100.00'),
      status: 'SUCCEEDED',
    });
    prisma.tenantSalesAttribution.findFirst.mockResolvedValue({
      salesAgentUserId: 'agent-1',
    });
    prisma.salesCommissionEntry.findUnique.mockResolvedValue(null);
    prisma.salesAgentProfile.findUnique.mockResolvedValue({
      userId: 'agent-1',
      suspendedAt: new Date(),
      commissionRatePercent: new Prisma.Decimal('10.00'),
      availableThb: new Prisma.Decimal('0'),
    });
    await expect(service.accrueForPurchase('purchase-1')).resolves.toEqual({
      accrued: false,
      commissionThb: null,
    });
  });

  it('approves backfill for uncommissioned purchases', async () => {
    const prismaExt = prisma as typeof prisma & {
      salesCommissionBackfillRequest: {
        findUnique: jest.Mock;
        update: jest.Mock;
      };
      mdmCreditPurchase: { findUnique: jest.Mock; findMany: jest.Mock };
    };
    prismaExt.salesCommissionBackfillRequest = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'bf-1',
        tenantId: 'tenant-1',
        salesAgentUserId: 'agent-1',
        status: 'PENDING',
      }),
      update: jest.fn().mockResolvedValue({
        id: 'bf-1',
        status: 'APPROVED',
      }),
    };
    prismaExt.mdmCreditPurchase.findMany = jest.fn().mockResolvedValue([
      {
        id: 'p1',
        tenantId: 'tenant-1',
        priceThb: new Prisma.Decimal('100.00'),
      },
    ]);
    prisma.salesAgentProfile.findUnique.mockResolvedValue({
      userId: 'agent-1',
      commissionRatePercent: new Prisma.Decimal('10.00'),
      availableThb: new Prisma.Decimal('0'),
    });
    prisma.salesCommissionEntry.create.mockResolvedValue({});
    prisma.salesAgentProfile.update.mockResolvedValue({});

    const service2 = new SalesCommissionService(prismaExt as never);
    const result = await service2.approveBackfill('bf-1', 'sa-1');
    expect(result.entriesCreated).toBe(1);
    expect(result.totalThb).toBe('10.00');
  });
});
