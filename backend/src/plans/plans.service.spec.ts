import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { InterestMethod, PlatformRole, Prisma } from '@prisma/client';
import { PlansService } from './plans.service';

describe('PlansService', () => {
  const prisma = {
    installmentPlan: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  };

  const service = new PlansService(prisma as never);

  const ownerCtx = {
    tenantId: 'tenant-a',
    userId: 'owner-1',
    role: PlatformRole.MERCHANT_OWNER,
  };
  const staffCtx = {
    tenantId: 'tenant-a',
    userId: 'staff-1',
    role: PlatformRole.MERCHANT_STAFF,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects listing plans without tenant context', async () => {
    await expect(
      service.list({
        tenantId: null,
        userId: 'admin-1',
        role: PlatformRole.SUPER_ADMIN,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lists only active plans for STAFF without inUse query burden', async () => {
    prisma.installmentPlan.findMany.mockResolvedValue([
      {
        id: 'plan-1',
        tenantId: 'tenant-a',
        code: 'FLAT-6',
        name: 'Flat 6 months',
        interestMethod: InterestMethod.FLAT,
        annualRate: new Prisma.Decimal('12.00'),
        termMonths: 6,
        feesJson: null,
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        _count: { applications: 0 },
      },
    ]);

    await expect(service.list(staffCtx)).resolves.toEqual([
      expect.objectContaining({
        id: 'plan-1',
        code: 'FLAT-6',
        inUse: false,
      }),
    ]);

    expect(prisma.installmentPlan.findMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-a', active: true },
      orderBy: { code: 'asc' },
      include: { _count: { select: { applications: true } } },
    });
  });

  it('lists all plans for OWNER including inactive and inUse', async () => {
    prisma.installmentPlan.findMany.mockResolvedValue([
      {
        id: 'plan-1',
        tenantId: 'tenant-a',
        code: 'FLAT-6',
        name: 'Flat 6 months',
        interestMethod: InterestMethod.FLAT,
        annualRate: new Prisma.Decimal('12.00'),
        termMonths: 6,
        feesJson: null,
        active: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        _count: { applications: 2 },
      },
    ]);

    await expect(service.list(ownerCtx)).resolves.toEqual([
      expect.objectContaining({
        id: 'plan-1',
        active: false,
        inUse: true,
      }),
    ]);

    expect(prisma.installmentPlan.findMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-a' },
      orderBy: { code: 'asc' },
      include: { _count: { select: { applications: true } } },
    });
  });

  it('creates a plan for OWNER', async () => {
    prisma.installmentPlan.create.mockResolvedValue({
      id: 'plan-new',
      tenantId: 'tenant-a',
      code: 'FLAT-10',
      name: 'Flat 10',
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('15.00'),
      termMonths: 10,
      feesJson: null,
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await expect(
      service.create(ownerCtx, {
        code: 'FLAT-10',
        name: 'Flat 10',
        interestMethod: InterestMethod.FLAT,
        annualRate: '15.00',
        termMonths: 10,
      }),
    ).resolves.toMatchObject({
      id: 'plan-new',
      code: 'FLAT-10',
      inUse: false,
    });
  });

  it('rejects create for STAFF', async () => {
    await expect(
      service.create(staffCtx, {
        code: 'X',
        name: 'X',
        interestMethod: InterestMethod.FLAT,
        annualRate: '10.00',
        termMonths: 6,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects create when termMonths out of range', async () => {
    await expect(
      service.create(ownerCtx, {
        code: 'BAD',
        name: 'Bad',
        interestMethod: InterestMethod.FLAT,
        annualRate: '10.00',
        termMonths: 37,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects create when annualRate out of range', async () => {
    await expect(
      service.create(ownerCtx, {
        code: 'BAD',
        name: 'Bad',
        interestMethod: InterestMethod.FLAT,
        annualRate: '100.01',
        termMonths: 6,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps duplicate code to ConflictException', async () => {
    prisma.installmentPlan.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );

    await expect(
      service.create(ownerCtx, {
        code: 'FLAT-6',
        name: 'Dup',
        interestMethod: InterestMethod.FLAT,
        annualRate: '12.00',
        termMonths: 6,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('patches name/active when plan is in use; rejects financial field changes', async () => {
    prisma.installmentPlan.findFirst.mockResolvedValue({
      id: 'plan-1',
      tenantId: 'tenant-a',
      code: 'FLAT-6',
      name: 'Old',
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      termMonths: 6,
      feesJson: null,
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      _count: { applications: 1 },
    });
    prisma.installmentPlan.update.mockResolvedValue({
      id: 'plan-1',
      tenantId: 'tenant-a',
      code: 'FLAT-6',
      name: 'New name',
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      termMonths: 6,
      feesJson: null,
      active: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await expect(
      service.patch(ownerCtx, 'plan-1', { name: 'New name', active: false }),
    ).resolves.toMatchObject({ name: 'New name', active: false, inUse: true });

    await expect(
      service.patch(ownerCtx, 'plan-1', { annualRate: '20.00' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('allows financial patch when plan has no applications', async () => {
    prisma.installmentPlan.findFirst.mockResolvedValue({
      id: 'plan-2',
      tenantId: 'tenant-a',
      code: 'FLAT-3',
      name: 'Three',
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('10.00'),
      termMonths: 3,
      feesJson: null,
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      _count: { applications: 0 },
    });
    prisma.installmentPlan.update.mockResolvedValue({
      id: 'plan-2',
      tenantId: 'tenant-a',
      code: 'RED-3',
      name: 'Three',
      interestMethod: InterestMethod.REDUCING,
      annualRate: new Prisma.Decimal('18.00'),
      termMonths: 3,
      feesJson: null,
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await expect(
      service.patch(ownerCtx, 'plan-2', {
        code: 'RED-3',
        interestMethod: InterestMethod.REDUCING,
        annualRate: '18.00',
        termMonths: 3,
      }),
    ).resolves.toMatchObject({
      code: 'RED-3',
      interestMethod: InterestMethod.REDUCING,
      inUse: false,
    });
  });

  it('returns NotFound when patching missing plan', async () => {
    prisma.installmentPlan.findFirst.mockResolvedValue(null);
    await expect(
      service.patch(ownerCtx, 'missing', { name: 'X' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
