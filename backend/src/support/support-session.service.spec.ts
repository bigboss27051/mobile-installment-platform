import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PlatformRole, SupportSessionEndReason } from '@prisma/client';
import { SupportSessionService } from './support-session.service';

describe('SupportSessionService', () => {
  const prisma = {
    tenant: { findMany: jest.fn(), findUnique: jest.fn() },
    supportSession: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    supportAuditEvent: { create: jest.fn() },
    $transaction: jest.fn(),
  };

  const sa = {
    tenantId: null as string | null,
    userId: 'sa-1',
    role: PlatformRole.SUPER_ADMIN,
  };

  let service: SupportSessionService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(
      async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma),
    );
    service = new SupportSessionService(prisma as never);
  });

  it('rejects non-super-admin on search', async () => {
    await expect(
      service.searchTenants(
        { ...sa, role: PlatformRole.MERCHANT_OWNER, tenantId: 't1' },
        'shop',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('searches tenants by name/slug/owner email', async () => {
    prisma.tenant.findMany.mockResolvedValue([
      {
        id: 't1',
        name: 'Shop A',
        slug: 'shop-a',
        status: 'ACTIVE',
        users: [{ email: 'owner@shop.a' }],
      },
    ]);
    const rows = await service.searchTenants(sa, 'shop');
    expect(rows).toEqual([
      {
        id: 't1',
        name: 'Shop A',
        slug: 'shop-a',
        status: 'ACTIVE',
        ownerEmail: 'owner@shop.a',
      },
    ]);
    expect(prisma.tenant.findMany).toHaveBeenCalled();
  });

  it('requires reason when opening session', async () => {
    await expect(service.openSession(sa, 't1', '  ')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('opens session and replaces prior open session', async () => {
    prisma.tenant.findUnique.mockResolvedValue({
      id: 't2',
      name: 'B',
      slug: 'b',
    });
    prisma.supportSession.findMany.mockResolvedValue([
      {
        id: 'old',
        tenantId: 't1',
        actorUserId: 'sa-1',
        expiresAt: new Date(Date.now() + 60_000),
        reason: 'prior',
      },
    ]);
    const createdAt = new Date();
    const expiresAt = new Date(Date.now() + 3_600_000);
    prisma.supportSession.create.mockResolvedValue({
      id: 'new',
      tenantId: 't2',
      reason: 'help unlock',
      createdAt,
      expiresAt,
    });
    prisma.supportSession.update.mockResolvedValue({});
    prisma.supportAuditEvent.create.mockResolvedValue({});

    const view = await service.openSession(sa, 't2', 'help unlock');
    expect(view.id).toBe('new');
    expect(view.tenantSlug).toBe('b');
    expect(prisma.supportSession.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'old' },
        data: expect.objectContaining({
          endReason: SupportSessionEndReason.REPLACED,
        }),
      }),
    );
  });

  it('resolveActingTenant rejects wrong actor', async () => {
    prisma.supportSession.findUnique.mockResolvedValue({
      id: 's1',
      actorUserId: 'other',
      endedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      tenantId: 't1',
    });
    await expect(
      service.resolveActingTenant('sa-1', 's1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('resolveActingTenant injects tenant when valid', async () => {
    prisma.supportSession.findUnique.mockResolvedValue({
      id: 's1',
      actorUserId: 'sa-1',
      endedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      tenantId: 't1',
      reason: 'x',
    });
    await expect(service.resolveActingTenant('sa-1', 's1')).resolves.toEqual({
      tenantId: 't1',
      supportSessionId: 's1',
    });
  });

  it('resolveActingTenant expires past TTL', async () => {
    prisma.supportSession.findUnique.mockResolvedValue({
      id: 's1',
      actorUserId: 'sa-1',
      endedAt: null,
      expiresAt: new Date(Date.now() - 1000),
      tenantId: 't1',
      reason: 'x',
    });
    prisma.supportSession.update.mockResolvedValue({});
    prisma.supportAuditEvent.create.mockResolvedValue({});
    await expect(
      service.resolveActingTenant('sa-1', 's1'),
    ).rejects.toMatchObject({ message: 'SUPPORT_SESSION_EXPIRED' });
  });

  it('assertSessionTenantMatch enforces session tenant', () => {
    expect(() =>
      service.assertSessionTenantMatch(
        {
          ...sa,
          tenantId: 't1',
          supportSessionId: 's1',
        },
        't2',
      ),
    ).toThrow(ForbiddenException);
    expect(() =>
      service.assertSessionTenantMatch(
        {
          ...sa,
          tenantId: 't1',
          supportSessionId: 's1',
        },
        't1',
      ),
    ).not.toThrow();
  });

  it('endSession 404 for other actor', async () => {
    prisma.supportSession.findUnique.mockResolvedValue({
      id: 's1',
      actorUserId: 'other',
      endedAt: null,
    });
    await expect(service.endSession(sa, 's1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
