import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  SalesAgentApplicationStatus,
  SalesAttributionBoundVia,
} from '@prisma/client';
import { SalesAttributionService } from './sales-attribution.service';

describe('SalesAttributionService', () => {
  const prisma: {
    salesAgentProfile: { findFirst: jest.Mock; findUnique: jest.Mock };
    tenantSalesAttribution: {
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    tenant: { findUnique: jest.Mock };
    salesAuditEvent: { create: jest.Mock };
    $transaction: jest.Mock;
  } = {
    salesAgentProfile: { findFirst: jest.fn(), findUnique: jest.fn() },
    tenantSalesAttribution: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    tenant: { findUnique: jest.fn() },
    salesAuditEvent: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(
    async (fn: (t: typeof prisma) => unknown) => fn(prisma),
  );

  const service = new SalesAttributionService(prisma as never);

  beforeEach(() => jest.clearAllMocks());

  it('resolves active invite case-insensitively', async () => {
    prisma.salesAgentProfile.findFirst.mockResolvedValue({
      userId: 'agent-1',
      inviteCode: 'SALE-AB12CD',
      applicationStatus: SalesAgentApplicationStatus.APPROVED,
      suspendedAt: null,
    });
    await expect(service.resolveActiveInviteCode('sale-ab12cd')).resolves.toEqual(
      expect.objectContaining({ userId: 'agent-1' }),
    );
  });

  it('returns null for suspended invite', async () => {
    prisma.salesAgentProfile.findFirst.mockResolvedValue(null);
    await expect(
      service.resolveActiveInviteCode('SALE-AB12CD'),
    ).resolves.toBeNull();
  });

  it('binds tenant via owner claim', async () => {
    prisma.salesAgentProfile.findFirst.mockResolvedValue({
      userId: 'agent-1',
      inviteCode: 'SALE-AB12CD',
      applicationStatus: SalesAgentApplicationStatus.APPROVED,
      suspendedAt: null,
      agentNumber: 'SA000001',
    });
    prisma.tenantSalesAttribution.findFirst.mockResolvedValue(null);
    prisma.tenantSalesAttribution.create.mockResolvedValue({
      id: 'attr-1',
      tenantId: 'tenant-1',
      salesAgentUserId: 'agent-1',
      boundVia: SalesAttributionBoundVia.OWNER_CLAIM,
      inviteCodeUsed: 'SALE-AB12CD',
      boundAt: new Date('2026-12-07T00:00:00Z'),
      unboundAt: null,
    });
    prisma.tenant.findUnique.mockResolvedValue({
      name: 'Shop',
      slug: 'shop',
    });

    const view = await service.bindTenant({
      tenantId: 'tenant-1',
      inviteCode: 'SALE-AB12CD',
      via: SalesAttributionBoundVia.OWNER_CLAIM,
      actorUserId: 'owner-1',
    });
    expect(view.agentNumber).toBe('SA000001');
    expect(view.boundVia).toBe('OWNER_CLAIM');
  });

  it('rejects second active bind', async () => {
    prisma.salesAgentProfile.findFirst.mockResolvedValue({
      userId: 'agent-1',
      inviteCode: 'SALE-AB12CD',
      applicationStatus: SalesAgentApplicationStatus.APPROVED,
      suspendedAt: null,
      agentNumber: 'SA000001',
    });
    prisma.tenantSalesAttribution.findFirst.mockResolvedValue({
      id: 'existing',
    });
    await expect(
      service.bindTenant({
        tenantId: 'tenant-1',
        inviteCode: 'SALE-AB12CD',
        via: SalesAttributionBoundVia.OWNER_CLAIM,
        actorUserId: 'owner-1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects invalid invite on bind', async () => {
    prisma.salesAgentProfile.findFirst.mockResolvedValue(null);
    await expect(
      service.bindTenant({
        tenantId: 'tenant-1',
        inviteCode: 'BAD',
        via: SalesAttributionBoundVia.OWNER_CLAIM,
        actorUserId: 'owner-1',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('reassigns A to B', async () => {
    prisma.tenantSalesAttribution.findFirst.mockResolvedValue({
      id: 'attr-old',
      salesAgentUserId: 'agent-a',
      tenantId: 'tenant-1',
    });
    prisma.salesAgentProfile.findUnique.mockResolvedValue({
      userId: 'agent-b',
      agentNumber: 'SA000002',
      applicationStatus: SalesAgentApplicationStatus.APPROVED,
      suspendedAt: null,
      inviteCode: 'SALE-NEWONE',
    });
    prisma.tenantSalesAttribution.update.mockResolvedValue({});
    prisma.tenantSalesAttribution.create.mockResolvedValue({
      id: 'attr-new',
      tenantId: 'tenant-1',
      salesAgentUserId: 'agent-b',
      boundVia: SalesAttributionBoundVia.SA_ASSIGN,
      inviteCodeUsed: null,
      boundAt: new Date('2026-12-07T00:00:00Z'),
      unboundAt: null,
    });
    prisma.tenant.findUnique.mockResolvedValue({ name: 'Shop', slug: 'shop' });

    const view = await service.reassign('tenant-1', 'agent-b', 'sa-1');
    expect(view.agentNumber).toBe('SA000002');
    expect(prisma.tenantSalesAttribution.update).toHaveBeenCalled();
  });

  it('throws when reassign target missing', async () => {
    prisma.tenantSalesAttribution.findFirst.mockResolvedValue(null);
    prisma.salesAgentProfile.findUnique.mockResolvedValue(null);
    await expect(
      service.reassign('tenant-1', 'missing', 'sa-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
