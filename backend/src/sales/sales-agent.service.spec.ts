import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  PlatformRole,
  Prisma,
  SalesAgentApplicationStatus,
  UserStatus,
} from '@prisma/client';
import { SalesAgentService } from './sales-agent.service';

jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('hashed-password'),
}));

describe('SalesAgentService', () => {
  const prisma: {
    user: {
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    salesAgentProfile: {
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    salesAuditEvent: { create: jest.Mock };
    $transaction: jest.Mock;
  } = {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    salesAgentProfile: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    salesAuditEvent: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(
    async (fn: (t: typeof prisma) => unknown) => fn(prisma),
  );

  const service = new SalesAgentService(prisma as never);

  beforeEach(() => jest.clearAllMocks());

  it('registers pending sales agent with sequential agent number', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.salesAgentProfile.findFirst.mockResolvedValue({
      agentNumber: 'SA000001',
    });
    prisma.user.create.mockResolvedValue({
      id: 'agent-1',
      email: 'sale@example.com',
      fullName: 'Sale One',
      role: PlatformRole.SALES_AGENT,
      status: UserStatus.ACTIVE,
    });
    prisma.salesAgentProfile.create.mockResolvedValue({
      userId: 'agent-1',
      agentNumber: 'SA000002',
      applicationStatus: SalesAgentApplicationStatus.PENDING,
      commissionRatePercent: null,
      inviteCode: null,
      suspendedAt: null,
      availableThb: new Prisma.Decimal(0),
      pendingWithdrawThb: new Prisma.Decimal(0),
      bankName: null,
      bankAccountNumber: null,
      bankAccountName: null,
    });

    const view = await service.register({
      email: 'Sale@Example.com',
      password: 'password1',
      fullName: 'Sale One',
    });

    expect(view).toMatchObject({
      agentNumber: 'SA000002',
      applicationStatus: 'PENDING',
      email: 'sale@example.com',
    });
    expect(prisma.salesAuditEvent.create).toHaveBeenCalled();
  });

  it('rejects duplicate active email', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      role: PlatformRole.SALES_AGENT,
      salesAgentProfile: {
        applicationStatus: SalesAgentApplicationStatus.PENDING,
      },
    });

    await expect(
      service.register({
        email: 'sale@example.com',
        password: 'password1',
        fullName: 'Sale',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('reopens REJECTED application on same email', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'agent-1',
      role: PlatformRole.SALES_AGENT,
      salesAgentProfile: {
        applicationStatus: SalesAgentApplicationStatus.REJECTED,
        agentNumber: 'SA000003',
      },
    });
    prisma.user.update.mockResolvedValue({
      id: 'agent-1',
      email: 'sale@example.com',
      fullName: 'Sale Again',
      role: PlatformRole.SALES_AGENT,
      status: UserStatus.ACTIVE,
    });
    prisma.salesAgentProfile.update.mockResolvedValue({
      userId: 'agent-1',
      agentNumber: 'SA000003',
      applicationStatus: SalesAgentApplicationStatus.PENDING,
      commissionRatePercent: null,
      inviteCode: null,
      suspendedAt: null,
      availableThb: new Prisma.Decimal(0),
      pendingWithdrawThb: new Prisma.Decimal(0),
      bankName: null,
      bankAccountNumber: null,
      bankAccountName: null,
    });

    const view = await service.register({
      email: 'sale@example.com',
      password: 'password1',
      fullName: 'Sale Again',
    });
    expect(view.agentNumber).toBe('SA000003');
    expect(view.applicationStatus).toBe('PENDING');
  });

  it('approves with rate and invite code', async () => {
    prisma.salesAgentProfile.findUnique.mockResolvedValue({
      userId: 'agent-1',
      applicationStatus: SalesAgentApplicationStatus.PENDING,
      agentNumber: 'SA000001',
      inviteCode: null,
    });
    prisma.salesAgentProfile.update.mockResolvedValue({
      userId: 'agent-1',
      agentNumber: 'SA000001',
      applicationStatus: SalesAgentApplicationStatus.APPROVED,
      commissionRatePercent: new Prisma.Decimal('10.00'),
      inviteCode: 'SALE-ABCDEF',
      suspendedAt: null,
      availableThb: new Prisma.Decimal(0),
      pendingWithdrawThb: new Prisma.Decimal(0),
      bankName: null,
      bankAccountNumber: null,
      bankAccountName: null,
      user: {
        email: 'sale@example.com',
        fullName: 'Sale One',
        status: UserStatus.ACTIVE,
      },
    });
    prisma.salesAgentProfile.findFirst
      .mockResolvedValueOnce(null) // invite uniqueness probe unused when generateInviteCode mocked path
      .mockResolvedValue(null);

    const view = await service.approve('agent-1', '10.00', 'sa-1');
    expect(view.applicationStatus).toBe('APPROVED');
    expect(view.commissionRatePercent).toBe('10.00');
    expect(view.inviteCode).toMatch(/^SALE-/);
  });

  it('rejects rate outside 0.01–50', async () => {
    await expect(
      service.approve('agent-1', '0', 'sa-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.approve('agent-1', '50.01', 'sa-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('throws when approving missing agent', async () => {
    prisma.salesAgentProfile.findUnique.mockResolvedValue(null);
    await expect(
      service.approve('missing', '10', 'sa-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
