import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  ApplicationStatus,
  ContractStatus,
  ImeiStatus,
  InterestMethod,
  PlatformRole,
  Prisma,
  ScheduleItemStatus,
  StockMovementType,
} from '@prisma/client';
import { ContractsService } from './contracts.service';

describe('ContractsService', () => {
  const prisma = {
    $transaction: jest.fn(),
    $executeRaw: jest.fn(),
    application: { findFirst: jest.fn() },
    imeiUnit: { findFirst: jest.fn(), updateMany: jest.fn() },
    stockMovement: { create: jest.fn() },
    contract: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    contractVersion: {
      create: jest.fn(),
      findFirst: jest.fn(),
    },
    paymentScheduleItem: {
      createMany: jest.fn(),
      findMany: jest.fn(),
    },
  };

  const payments = {
    reconcileOpenProviderIntentsForContract: jest.fn().mockResolvedValue(undefined),
  };

  const service = new ContractsService(prisma as never, payments as never);

  const tenantCtx = {
    tenantId: 'tenant-a',
    userId: 'user-1',
    role: PlatformRole.MERCHANT_OWNER,
  };
  const staffCtx = {
    tenantId: 'tenant-a',
    userId: 'staff-1',
    role: PlatformRole.MERCHANT_STAFF,
    branchIds: ['branch-1'],
  };

  const noTenantCtx = {
    tenantId: null,
    userId: 'admin-1',
    role: PlatformRole.SUPER_ADMIN,
  };

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation(
      async (cb: (tx: typeof prisma) => unknown) => cb(prisma),
    );
  });

  it('rejects create without tenant context', async () => {
    await expect(
      service.createFromApplication(
        noTenantCtx,
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects create when application is not APPROVED', async () => {
    prisma.application.findFirst.mockResolvedValue({
      id: 'app-1',
      tenantId: 'tenant-a',
      customerId: 'customer-1',
      imeiUnitId: 'imei-1',
      principal: new Prisma.Decimal('12000.00'),
      downPayment: new Prisma.Decimal('2000.00'),
      termMonths: 6,
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      status: ApplicationStatus.SUBMITTED,
    });

    await expect(
      service.createFromApplication(
        tenantCtx,
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.contract.create).not.toHaveBeenCalled();
  });

  it('does not create a contract from an application in another branch', async () => {
    prisma.application.findFirst.mockResolvedValue(null);

    await expect(
      service.createFromApplication(staffCtx, 'application-outside-branch'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.application.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'application-outside-branch',
          tenantId: 'tenant-a',
          imeiUnit: { is: { branchId: { in: ['branch-1'] } } },
        },
      }),
    );
    expect(prisma.contract.create).not.toHaveBeenCalled();
  });

  it('creates DRAFT contract with version and schedule items', async () => {
    const createdAt = new Date('2026-01-10T00:00:00.000Z');
    prisma.application.findFirst.mockResolvedValue({
      id: 'app-1',
      tenantId: 'tenant-a',
      customerId: 'customer-1',
      imeiUnitId: 'imei-1',
      principal: new Prisma.Decimal('12000.00'),
      downPayment: new Prisma.Decimal('2000.00'),
      termMonths: 6,
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      status: ApplicationStatus.APPROVED,
    });
    prisma.imeiUnit.findFirst.mockResolvedValue({
      id: 'imei-1',
      tenantId: 'tenant-a',
      status: ImeiStatus.RESERVED,
    });
    prisma.contract.findFirst.mockResolvedValue(null);
    prisma.contract.create.mockResolvedValue({
      id: 'contract-1',
      contractNumber: 'C000001',
      tenantId: 'tenant-a',
      applicationId: 'app-1',
      customerId: 'customer-1',
      imeiUnitId: 'imei-1',
      status: ContractStatus.DRAFT,
      principal: new Prisma.Decimal('12000.00'),
      downPayment: new Prisma.Decimal('2000.00'),
      financedAmount: new Prisma.Decimal('10000.00'),
      termMonths: 6,
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      currency: 'THB',
      activatedAt: null,
      cancelledAt: null,
      createdAt,
      updatedAt: createdAt,
    });
    prisma.contractVersion.create.mockResolvedValue({
      id: 'version-1',
      tenantId: 'tenant-a',
      contractId: 'contract-1',
      version: 1,
      termsJson: { scheduleVersion: 'r1d-v1' },
      scheduleHash: 'hash-1',
      createdAt,
    });
    prisma.paymentScheduleItem.createMany.mockResolvedValue({ count: 6 });
    prisma.paymentScheduleItem.findMany.mockResolvedValue([
      {
        id: 'item-1',
        tenantId: 'tenant-a',
        contractId: 'contract-1',
        contractVersionId: 'version-1',
        seq: 1,
        dueDate: new Date('2026-02-10T00:00:00.000Z'),
        principalDue: new Prisma.Decimal('1666.67'),
        interestDue: new Prisma.Decimal('100.00'),
        feesDue: new Prisma.Decimal('0.00'),
        totalDue: new Prisma.Decimal('1766.67'),
        amountPaid: new Prisma.Decimal('0.00'),
        status: ScheduleItemStatus.PENDING,
      },
    ]);

    await expect(
      service.createFromApplication(
        tenantCtx,
        '11111111-1111-4111-8111-111111111111',
      ),
    ).resolves.toEqual(
      expect.objectContaining({
        id: 'contract-1',
        contractNumber: 'C000001',
        status: ContractStatus.DRAFT,
        financedAmount: '10000.00',
        version: expect.objectContaining({
          version: 1,
        }),
      }),
    );
    expect(prisma.contract.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          contractNumber: 'C000001',
        }),
      }),
    );
    expect(prisma.contractVersion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          contractId: 'contract-1',
          version: 1,
        }),
      }),
    );
  });

  it('rejects create when open contract already exists for application', async () => {
    prisma.application.findFirst.mockResolvedValue({
      id: 'app-1',
      tenantId: 'tenant-a',
      customerId: 'customer-1',
      imeiUnitId: 'imei-1',
      principal: new Prisma.Decimal('12000.00'),
      downPayment: new Prisma.Decimal('2000.00'),
      termMonths: 6,
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      status: ApplicationStatus.APPROVED,
    });
    prisma.imeiUnit.findFirst.mockResolvedValue({
      id: 'imei-1',
      tenantId: 'tenant-a',
      status: ImeiStatus.RESERVED,
    });
    prisma.contract.findFirst.mockResolvedValue({
      id: 'contract-open-1',
      status: ContractStatus.DRAFT,
    });

    await expect(
      service.createFromApplication(
        tenantCtx,
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('lists contracts by tenant', async () => {
    prisma.contract.findMany.mockResolvedValue([
      {
        id: 'contract-1',
        tenantId: 'tenant-a',
        applicationId: 'app-1',
        customerId: 'customer-1',
        imeiUnitId: 'imei-1',
        status: ContractStatus.DRAFT,
        principal: new Prisma.Decimal('12000.00'),
        downPayment: new Prisma.Decimal('2000.00'),
        financedAmount: new Prisma.Decimal('10000.00'),
        termMonths: 6,
        interestMethod: InterestMethod.FLAT,
        annualRate: new Prisma.Decimal('12.00'),
        currency: 'THB',
        activatedAt: null,
        cancelledAt: null,
        createdAt: new Date('2026-01-10T00:00:00.000Z'),
        updatedAt: new Date('2026-01-10T00:00:00.000Z'),
      },
    ]);

    await expect(service.list(tenantCtx)).resolves.toEqual([
      expect.objectContaining({
        id: 'contract-1',
        financedAmount: '10000.00',
      }),
    ]);
  });

  it('filters contract lists to the staff member’s assigned branches', async () => {
    prisma.contract.findMany.mockResolvedValue([]);

    await expect(service.list(staffCtx)).resolves.toEqual([]);
    expect(prisma.contract.findMany).toHaveBeenCalledWith({
      where: {
        tenantId: 'tenant-a',
        imeiUnit: { is: { branchId: { in: ['branch-1'] } } },
      },
      orderBy: { createdAt: 'desc' },
    });
  });

  it('hides contracts outside the staff member’s branches', async () => {
    prisma.contract.findFirst.mockResolvedValue(null);

    await expect(
      service.getById(staffCtx, 'contract-outside-branch'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.contract.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'contract-outside-branch',
        tenantId: 'tenant-a',
        imeiUnit: { is: { branchId: { in: ['branch-1'] } } },
      },
    });
    expect(prisma.contractVersion.findFirst).not.toHaveBeenCalled();
  });

  it('gets contract by id with latest version and schedule', async () => {
    prisma.contract.findFirst.mockResolvedValue({
      id: 'contract-1',
      tenantId: 'tenant-a',
      applicationId: 'app-1',
      customerId: 'customer-1',
      imeiUnitId: 'imei-1',
      status: ContractStatus.DRAFT,
      principal: new Prisma.Decimal('12000.00'),
      downPayment: new Prisma.Decimal('2000.00'),
      financedAmount: new Prisma.Decimal('10000.00'),
      termMonths: 6,
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      currency: 'THB',
      activatedAt: null,
      cancelledAt: null,
      createdAt: new Date('2026-01-10T00:00:00.000Z'),
      updatedAt: new Date('2026-01-10T00:00:00.000Z'),
    });
    prisma.contractVersion.findFirst.mockResolvedValue({
      id: 'version-1',
      tenantId: 'tenant-a',
      contractId: 'contract-1',
      version: 1,
      termsJson: { scheduleVersion: 'r1d-v1' },
      scheduleHash: 'hash-1',
      createdAt: new Date('2026-01-10T00:00:00.000Z'),
    });
    prisma.paymentScheduleItem.findMany.mockResolvedValue([
      {
        id: 'item-1',
        tenantId: 'tenant-a',
        contractId: 'contract-1',
        contractVersionId: 'version-1',
        seq: 1,
        dueDate: new Date('2026-02-10T00:00:00.000Z'),
        principalDue: new Prisma.Decimal('1666.67'),
        interestDue: new Prisma.Decimal('100.00'),
        feesDue: new Prisma.Decimal('0.00'),
        totalDue: new Prisma.Decimal('1766.67'),
        amountPaid: new Prisma.Decimal('0.00'),
        status: ScheduleItemStatus.PENDING,
      },
    ]);

    await expect(service.getById(tenantCtx, 'contract-1')).resolves.toEqual(
      expect.objectContaining({
        id: 'contract-1',
        version: expect.objectContaining({
          id: 'version-1',
        }),
      }),
    );
    expect(payments.reconcileOpenProviderIntentsForContract).toHaveBeenCalledWith(
      'tenant-a',
      'contract-1',
    );
  });

  it('throws NotFound when contract does not exist in tenant', async () => {
    prisma.contract.findFirst.mockResolvedValue(null);

    await expect(service.getById(tenantCtx, 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('activates DRAFT contract and marks IMEI SOLD in one transaction', async () => {
    prisma.contract.findFirst
      .mockResolvedValueOnce({
        id: 'contract-1',
        tenantId: 'tenant-a',
        applicationId: 'app-1',
        customerId: 'customer-1',
        imeiUnitId: 'imei-1',
        status: ContractStatus.DRAFT,
        principal: new Prisma.Decimal('12000.00'),
        downPayment: new Prisma.Decimal('2000.00'),
        financedAmount: new Prisma.Decimal('10000.00'),
        termMonths: 6,
        interestMethod: InterestMethod.FLAT,
        annualRate: new Prisma.Decimal('12.00'),
        currency: 'THB',
        activatedAt: null,
        cancelledAt: null,
        createdAt: new Date('2026-01-10T00:00:00.000Z'),
        updatedAt: new Date('2026-01-10T00:00:00.000Z'),
      })
      .mockResolvedValueOnce({
        id: 'contract-1',
        tenantId: 'tenant-a',
        applicationId: 'app-1',
        customerId: 'customer-1',
        imeiUnitId: 'imei-1',
        status: ContractStatus.ACTIVE,
        principal: new Prisma.Decimal('12000.00'),
        downPayment: new Prisma.Decimal('2000.00'),
        financedAmount: new Prisma.Decimal('10000.00'),
        termMonths: 6,
        interestMethod: InterestMethod.FLAT,
        annualRate: new Prisma.Decimal('12.00'),
        currency: 'THB',
        activatedAt: new Date('2026-01-15T00:00:00.000Z'),
        cancelledAt: null,
        createdAt: new Date('2026-01-10T00:00:00.000Z'),
        updatedAt: new Date('2026-01-15T00:00:00.000Z'),
      });
    prisma.imeiUnit.findFirst.mockResolvedValue({
      id: 'imei-1',
      tenantId: 'tenant-a',
      branchId: 'branch-1',
      status: ImeiStatus.RESERVED,
    });
    prisma.contract.updateMany.mockResolvedValue({ count: 1 });
    prisma.imeiUnit.updateMany.mockResolvedValue({ count: 1 });
    prisma.stockMovement.create.mockResolvedValue({ id: 'movement-1' });

    await expect(service.activate(tenantCtx, 'contract-1')).resolves.toEqual(
      expect.objectContaining({
        id: 'contract-1',
        status: ContractStatus.ACTIVE,
      }),
    );
    expect(prisma.contract.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'contract-1',
        tenantId: 'tenant-a',
        status: ContractStatus.DRAFT,
      },
      data: {
        status: ContractStatus.ACTIVE,
        activatedAt: expect.any(Date),
      },
    });
    expect(prisma.imeiUnit.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'imei-1',
        tenantId: 'tenant-a',
        status: ImeiStatus.RESERVED,
      },
      data: {
        status: ImeiStatus.SOLD,
      },
    });
    expect(prisma.stockMovement.create).toHaveBeenCalledWith({
      data: {
        tenantId: 'tenant-a',
        imeiUnitId: 'imei-1',
        type: StockMovementType.SELL,
        fromBranchId: 'branch-1',
        toBranchId: null,
        actorUserId: 'user-1',
        reason: 'contract:contract-1:activated',
      },
    });
  });

  it('throws Conflict when activate transition is stale after pre-read', async () => {
    prisma.contract.findFirst.mockResolvedValue({
      id: 'contract-1',
      tenantId: 'tenant-a',
      applicationId: 'app-1',
      customerId: 'customer-1',
      imeiUnitId: 'imei-1',
      status: ContractStatus.DRAFT,
      principal: new Prisma.Decimal('12000.00'),
      downPayment: new Prisma.Decimal('2000.00'),
      financedAmount: new Prisma.Decimal('10000.00'),
      termMonths: 6,
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      currency: 'THB',
      activatedAt: null,
      cancelledAt: null,
      createdAt: new Date('2026-01-10T00:00:00.000Z'),
      updatedAt: new Date('2026-01-10T00:00:00.000Z'),
    });
    prisma.contract.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.activate(tenantCtx, 'contract-1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.imeiUnit.updateMany).not.toHaveBeenCalled();
    expect(prisma.stockMovement.create).not.toHaveBeenCalled();
  });

  it('throws Conflict when IMEI status changed before activate SELL movement', async () => {
    prisma.contract.findFirst.mockResolvedValue({
      id: 'contract-1',
      tenantId: 'tenant-a',
      applicationId: 'app-1',
      customerId: 'customer-1',
      imeiUnitId: 'imei-1',
      status: ContractStatus.DRAFT,
      principal: new Prisma.Decimal('12000.00'),
      downPayment: new Prisma.Decimal('2000.00'),
      financedAmount: new Prisma.Decimal('10000.00'),
      termMonths: 6,
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      currency: 'THB',
      activatedAt: null,
      cancelledAt: null,
      createdAt: new Date('2026-01-10T00:00:00.000Z'),
      updatedAt: new Date('2026-01-10T00:00:00.000Z'),
    });
    prisma.imeiUnit.findFirst.mockResolvedValue({
      id: 'imei-1',
      tenantId: 'tenant-a',
      branchId: 'branch-1',
      status: ImeiStatus.RESERVED,
    });
    prisma.contract.updateMany.mockResolvedValue({ count: 1 });
    prisma.imeiUnit.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.activate(tenantCtx, 'contract-1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.stockMovement.create).not.toHaveBeenCalled();
  });

  it('cancels DRAFT contract without changing IMEI', async () => {
    prisma.contract.findFirst
      .mockResolvedValueOnce({
        id: 'contract-1',
        tenantId: 'tenant-a',
        applicationId: 'app-1',
        customerId: 'customer-1',
        imeiUnitId: 'imei-1',
        status: ContractStatus.DRAFT,
        principal: new Prisma.Decimal('12000.00'),
        downPayment: new Prisma.Decimal('2000.00'),
        financedAmount: new Prisma.Decimal('10000.00'),
        termMonths: 6,
        interestMethod: InterestMethod.FLAT,
        annualRate: new Prisma.Decimal('12.00'),
        currency: 'THB',
        activatedAt: null,
        cancelledAt: null,
        createdAt: new Date('2026-01-10T00:00:00.000Z'),
        updatedAt: new Date('2026-01-10T00:00:00.000Z'),
      })
      .mockResolvedValueOnce({
        id: 'contract-1',
        tenantId: 'tenant-a',
        applicationId: 'app-1',
        customerId: 'customer-1',
        imeiUnitId: 'imei-1',
        status: ContractStatus.CANCELLED,
        principal: new Prisma.Decimal('12000.00'),
        downPayment: new Prisma.Decimal('2000.00'),
        financedAmount: new Prisma.Decimal('10000.00'),
        termMonths: 6,
        interestMethod: InterestMethod.FLAT,
        annualRate: new Prisma.Decimal('12.00'),
        currency: 'THB',
        activatedAt: null,
        cancelledAt: new Date('2026-01-15T00:00:00.000Z'),
        createdAt: new Date('2026-01-10T00:00:00.000Z'),
        updatedAt: new Date('2026-01-15T00:00:00.000Z'),
      });
    prisma.contract.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.cancel(tenantCtx, 'contract-1')).resolves.toEqual(
      expect.objectContaining({
        id: 'contract-1',
        status: ContractStatus.CANCELLED,
      }),
    );
    expect(prisma.imeiUnit.updateMany).not.toHaveBeenCalled();
    expect(prisma.stockMovement.create).not.toHaveBeenCalled();
  });

  it('rejects cancel when contract is already ACTIVE', async () => {
    prisma.contract.findFirst.mockResolvedValue({
      id: 'contract-1',
      tenantId: 'tenant-a',
      applicationId: 'app-1',
      customerId: 'customer-1',
      imeiUnitId: 'imei-1',
      status: ContractStatus.ACTIVE,
      principal: new Prisma.Decimal('12000.00'),
      downPayment: new Prisma.Decimal('2000.00'),
      financedAmount: new Prisma.Decimal('10000.00'),
      termMonths: 6,
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      currency: 'THB',
      activatedAt: new Date('2026-01-15T00:00:00.000Z'),
      cancelledAt: null,
      createdAt: new Date('2026-01-10T00:00:00.000Z'),
      updatedAt: new Date('2026-01-15T00:00:00.000Z'),
    });
    prisma.contract.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.cancel(tenantCtx, 'contract-1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.imeiUnit.updateMany).not.toHaveBeenCalled();
    expect(prisma.stockMovement.create).not.toHaveBeenCalled();
  });
});
