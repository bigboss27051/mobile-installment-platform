import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ContractStatus,
  LedgerDirection,
  LedgerDomain,
  PaymentIntentStatus,
  PaymentTransactionStatus,
  PlatformRole,
  Prisma,
  ScheduleItemStatus,
} from '@prisma/client';
import { StripePaymentAdapter } from '../common/payments/stripe-payment.adapter';
import { PaymentsService } from './payments.service';

describe('PaymentsService', () => {
  const prisma = {
    contract: { findFirst: jest.fn() },
    paymentScheduleItem: { findMany: jest.fn(), update: jest.fn() },
    paymentIntent: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    paymentTransaction: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    paymentSlipProof: {
      upsert: jest.fn(),
    },
    allocation: {
      createMany: jest.fn(),
    },
    ledgerEntry: {
      createMany: jest.fn(),
    },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };

  const gateway = {
    createPromptPayIntent: jest.fn(),
    getPromptPayIntentStatus: jest.fn(),
    verifyWebhookSignature: jest.fn(),
    parseWebhookEvent: jest.fn(),
  };

  const paymentUnlock = {
    onVerifiedPayment: jest.fn().mockResolvedValue({
      applied: false,
      reason: 'NO_ANDROID_BINDING',
      commandIds: [],
    }),
  };
  const lineNotify = {
    onVerifiedPayment: jest.fn().mockResolvedValue(undefined),
  };
  const mdmCreditPurchases = {
    trySettleFromWebhook: jest.fn().mockResolvedValue(null),
  };
  const paymentAccounts = {
    getConnected: jest.fn().mockResolvedValue({
      mobile: '0812345678',
      displayName: 'ร้านทดสอบ',
    }),
    maskMobile: jest.fn(
      (mobile: string) => `${mobile.slice(0, 2)}****${mobile.slice(-4)}`,
    ),
  };
  const service = new PaymentsService(
    prisma as never,
    gateway as never,
    paymentUnlock as never,
    lineNotify as never,
    mdmCreditPurchases as never,
    paymentAccounts as never,
  );

  const tenantCtx = {
    tenantId: 'tenant-a',
    userId: 'user-1',
    role: PlatformRole.MERCHANT_STAFF,
    branchIds: ['branch-1'],
  };

  const activeContract = {
    id: 'contract-1',
    tenantId: 'tenant-a',
    status: ContractStatus.ACTIVE,
  };

  const createdAt = new Date('2026-03-01T00:00:00.000Z');

  const intentRecord = {
    id: '11111111-1111-4111-8111-111111111111',
    tenantId: 'tenant-a',
    contractId: 'contract-1',
    amount: new Prisma.Decimal('1000.00'),
    currency: 'THB',
    idempotencyKey: 'idem-1',
    status: PaymentIntentStatus.AWAITING_PROVIDER,
    provider: 'sandbox',
    providerRef: 'sandbox_11111111-1111-4111-8111-111111111111',
    qrPayloadJson: { type: 'promptpay' },
    createdByUserId: 'user-1',
    createdByCustomerId: null,
    expiresAt: new Date(createdAt.getTime() + 30 * 60 * 1000),
    createdAt,
    updatedAt: createdAt,
  };

  beforeEach(() => {
    jest.resetAllMocks();
    paymentAccounts.getConnected.mockResolvedValue({
      mobile: '0812345678',
      displayName: 'ร้านทดสอบ',
    });
    paymentAccounts.maskMobile.mockImplementation(
      (mobile: string) => `${mobile.slice(0, 2)}****${mobile.slice(-4)}`,
    );
    prisma.$transaction.mockImplementation(
      async (cb: (tx: typeof prisma) => unknown) => cb(prisma),
    );
    prisma.paymentIntent.findFirst.mockResolvedValue(null);
    prisma.paymentTransaction.findFirst.mockResolvedValue(null);
    prisma.contract.findFirst.mockResolvedValue(activeContract);
    prisma.paymentScheduleItem.findMany.mockResolvedValue([
      {
        id: 'item-1',
        totalDue: new Prisma.Decimal('1200.00'),
        amountPaid: new Prisma.Decimal('200.00'),
        status: ScheduleItemStatus.PARTIAL,
      },
      {
        id: 'item-2',
        totalDue: new Prisma.Decimal('500.00'),
        amountPaid: new Prisma.Decimal('0.00'),
        status: ScheduleItemStatus.PENDING,
      },
      {
        id: 'item-paid',
        totalDue: new Prisma.Decimal('400.00'),
        amountPaid: new Prisma.Decimal('400.00'),
        status: ScheduleItemStatus.PAID,
      },
    ]);
    gateway.createPromptPayIntent.mockResolvedValue({
      provider: 'sandbox',
      providerRef: 'sandbox_ref',
      qrPayload: { type: 'promptpay' },
    });
    gateway.getPromptPayIntentStatus.mockResolvedValue({
      status: 'AWAITING_PROVIDER',
      amount: '0.00',
    });
    prisma.paymentIntent.create.mockImplementation(({ data }) =>
      Promise.resolve({
        ...intentRecord,
        ...data,
        qrPayloadJson: data.qrPayloadJson,
      }),
    );
    prisma.paymentIntent.update.mockImplementation(({ data }) =>
      Promise.resolve({
        ...intentRecord,
        ...data,
        qrPayloadJson: data.qrPayloadJson,
        updatedAt: createdAt,
      }),
    );
    prisma.paymentIntent.updateMany.mockResolvedValue({ count: 1 });
    prisma.paymentTransaction.create.mockImplementation(({ data }) =>
      Promise.resolve({
        id: 'txn-1',
        createdAt,
        ...data,
      }),
    );
    prisma.allocation.createMany.mockResolvedValue({ count: 1 });
    prisma.ledgerEntry.createMany.mockResolvedValue({ count: 2 });
    prisma.paymentSlipProof.upsert.mockResolvedValue({ id: 'slip-1' });
    prisma.$queryRaw.mockImplementation((strings: TemplateStringsArray) => {
      const sql = strings.join('');
      if (sql.includes('FROM payment_intents')) {
        return Promise.resolve([intentRecord]);
      }
      if (sql.includes('FROM payment_schedule_items')) {
        return Promise.resolve([
          {
            id: 'item-1',
            seq: 1,
            totalDue: new Prisma.Decimal('1200.00'),
            amountPaid: new Prisma.Decimal('200.00'),
            status: ScheduleItemStatus.PARTIAL,
          },
          {
            id: 'item-2',
            seq: 2,
            totalDue: new Prisma.Decimal('500.00'),
            amountPaid: new Prisma.Decimal('0.00'),
            status: ScheduleItemStatus.PENDING,
          },
        ]);
      }
      return Promise.resolve([]);
    });
    gateway.verifyWebhookSignature.mockReturnValue(true);
    gateway.parseWebhookEvent.mockReturnValue({
      providerEventId: 'evt-1',
      providerRef: intentRecord.providerRef,
      amount: '1000.00',
      status: 'SUCCEEDED',
    });
  });

  it('documents service-level handling for blank idempotency keys', async () => {
    await expect(
      service.createIntent(tenantCtx, 'contract-1', '100.00', ''),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
  });

  it('rejects overpayment above outstanding with 422', async () => {
    await expect(
      service.createIntent(tenantCtx, 'contract-1', '1500.01', 'idem-1'),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
  });

  it('returns existing intent on idempotency reuse', async () => {
    prisma.paymentIntent.findFirst.mockResolvedValue(intentRecord);

    await expect(
      service.createIntent(tenantCtx, 'contract-1', '1000.00', 'idem-1'),
    ).resolves.toEqual(
      expect.objectContaining({
        id: intentRecord.id,
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        amount: '1000.00',
      }),
    );
    expect(prisma.contract.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'contract-1',
        tenantId: 'tenant-a',
        imeiUnit: { is: { branchId: { in: ['branch-1'] } } },
      },
      select: { id: true, status: true },
    });
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
    expect(prisma.paymentIntent.create).not.toHaveBeenCalled();
  });

  it('resumes existing CREATED intent on idempotency reuse', async () => {
    const createdIntent = {
      ...intentRecord,
      status: PaymentIntentStatus.CREATED,
      providerRef: null,
      qrPayloadJson: Prisma.JsonNull,
    };
    const resumedIntent = {
      ...createdIntent,
      status: PaymentIntentStatus.AWAITING_PROVIDER,
      provider: 'sandbox',
      providerRef: 'sandbox_ref',
      qrPayloadJson: { type: 'promptpay' },
      updatedAt: createdAt,
    };
    prisma.paymentIntent.findFirst
      .mockResolvedValueOnce(createdIntent)
      .mockResolvedValueOnce(resumedIntent);

    await expect(
      service.createIntent(tenantCtx, 'contract-1', '1000.00', 'idem-1'),
    ).resolves.toEqual(
      expect.objectContaining({
        id: createdIntent.id,
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        providerRef: 'sandbox_ref',
      }),
    );
    expect(gateway.createPromptPayIntent).toHaveBeenCalledWith({
      tenantId: 'tenant-a',
      intentId: createdIntent.id,
      amount: '1000.00',
      currency: 'THB',
    });
    expect(prisma.paymentIntent.updateMany).toHaveBeenCalledWith({
      where: {
        id: createdIntent.id,
        tenantId: 'tenant-a',
        status: {
          in: [PaymentIntentStatus.CREATED, PaymentIntentStatus.FAILED],
        },
      },
      data: expect.objectContaining({
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        provider: 'sandbox',
        providerRef: 'sandbox_ref',
        qrPayloadJson: { type: 'promptpay' },
      }),
    });
    expect(prisma.paymentIntent.create).not.toHaveBeenCalled();
  });

  it('retries existing FAILED intent on idempotency reuse', async () => {
    const failedIntent = {
      ...intentRecord,
      status: PaymentIntentStatus.FAILED,
      providerRef: null,
      qrPayloadJson: Prisma.JsonNull,
    };
    const resumedIntent = {
      ...failedIntent,
      status: PaymentIntentStatus.AWAITING_PROVIDER,
      provider: 'sandbox',
      providerRef: 'sandbox_ref',
      qrPayloadJson: { type: 'promptpay' },
      updatedAt: createdAt,
    };
    prisma.paymentIntent.findFirst
      .mockResolvedValueOnce(failedIntent)
      .mockResolvedValueOnce(resumedIntent);

    await expect(
      service.createIntent(tenantCtx, 'contract-1', '1000.00', 'idem-1'),
    ).resolves.toEqual(
      expect.objectContaining({
        id: failedIntent.id,
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        providerRef: 'sandbox_ref',
      }),
    );
    expect(gateway.createPromptPayIntent).toHaveBeenCalledWith({
      tenantId: 'tenant-a',
      intentId: failedIntent.id,
      amount: '1000.00',
      currency: 'THB',
    });
    expect(prisma.paymentIntent.updateMany).toHaveBeenCalledWith({
      where: {
        id: failedIntent.id,
        tenantId: 'tenant-a',
        status: {
          in: [PaymentIntentStatus.CREATED, PaymentIntentStatus.FAILED],
        },
      },
      data: expect.objectContaining({
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        provider: 'sandbox',
        providerRef: 'sandbox_ref',
        qrPayloadJson: { type: 'promptpay' },
      }),
    });
    expect(prisma.paymentIntent.create).not.toHaveBeenCalled();
  });

  it('does not call gateway for existing AWAITING_PROVIDER intent on idempotency reuse', async () => {
    prisma.paymentIntent.findFirst.mockResolvedValue(intentRecord);

    await expect(
      service.createIntent(tenantCtx, 'contract-1', '1000.00', 'idem-1'),
    ).resolves.toEqual(
      expect.objectContaining({
        id: intentRecord.id,
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        providerRef: intentRecord.providerRef,
      }),
    );
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
    expect(prisma.paymentIntent.create).not.toHaveBeenCalled();
    expect(prisma.paymentIntent.update).not.toHaveBeenCalled();
  });

  it('rejects idempotency reuse with different payload using 409', async () => {
    prisma.paymentIntent.findFirst.mockResolvedValue(intentRecord);

    await expect(
      service.createIntent(tenantCtx, 'contract-2', '1000.00', 'idem-1'),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.createIntent(tenantCtx, 'contract-1', '1000.01', 'idem-1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
    expect(prisma.paymentIntent.create).not.toHaveBeenCalled();
  });

  it('returns winner intent when unique insert loses an idempotency race', async () => {
    prisma.paymentIntent.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(intentRecord);
    prisma.paymentIntent.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );

    await expect(
      service.createIntent(tenantCtx, 'contract-1', '1000.00', 'idem-1'),
    ).resolves.toEqual(
      expect.objectContaining({
        id: intentRecord.id,
        amount: '1000.00',
        status: PaymentIntentStatus.AWAITING_PROVIDER,
      }),
    );
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
    expect(prisma.paymentIntent.update).not.toHaveBeenCalled();
  });

  it('sets expiresAt ~30m ahead on createIntent', async () => {
    const before = Date.now();
    await service.createIntent(tenantCtx, 'contract-1', '1000.00', 'idem-1');
    const after = Date.now();
    const createData = prisma.paymentIntent.create.mock.calls[0][0]
      .data as { expiresAt: Date };
    expect(createData.expiresAt.getTime()).toBeGreaterThanOrEqual(
      before + 29 * 60 * 1000,
    );
    expect(createData.expiresAt.getTime()).toBeLessThanOrEqual(
      after + 31 * 60 * 1000,
    );
  });

  it('creates intent before calling gateway, then updates provider fields', async () => {
    await expect(
      service.createIntent(tenantCtx, 'contract-1', '1000.00', 'idem-1'),
    ).resolves.toEqual(
      expect.objectContaining({
        id: expect.any(String),
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        amount: '1000.00',
        provider: 'sandbox',
        providerRef: 'sandbox_ref',
      }),
    );

    expect(prisma.paymentIntent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-a',
        contractId: 'contract-1',
        amount: expect.any(Prisma.Decimal),
        currency: 'THB',
        idempotencyKey: 'idem-1',
        status: PaymentIntentStatus.CREATED,
        provider: 'sandbox',
        providerRef: null,
        qrPayloadJson: Prisma.JsonNull,
        createdByUserId: 'user-1',
        createdByCustomerId: null,
        expiresAt: expect.any(Date),
      }),
    });
    expect(gateway.createPromptPayIntent).toHaveBeenCalledWith({
      tenantId: 'tenant-a',
      intentId: expect.any(String),
      amount: '1000.00',
      currency: 'THB',
    });
    expect(prisma.paymentIntent.update).toHaveBeenCalledWith({
      where: { id: expect.any(String) },
      data: expect.objectContaining({
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        provider: 'sandbox',
        providerRef: 'sandbox_ref',
        qrPayloadJson: { type: 'promptpay' },
      }),
    });
    expect(
      prisma.paymentIntent.create.mock.invocationCallOrder[0],
    ).toBeLessThan(gateway.createPromptPayIntent.mock.invocationCallOrder[0]);
    expect(
      gateway.createPromptPayIntent.mock.invocationCallOrder[0],
    ).toBeLessThan(prisma.paymentIntent.update.mock.invocationCallOrder[0]);
  });

  it('does not create a customer intent for another customer contract', async () => {
    prisma.contract.findFirst.mockResolvedValue(null);
    const customerCtx = {
      tenantId: 'tenant-a',
      userId: '',
      role: null,
      customerId: 'cust-2',
      audience: 'customer' as const,
    };

    await expect(
      service.createIntent(customerCtx, 'contract-1', '100.00', 'idem-c'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.paymentIntent.create).not.toHaveBeenCalled();
  });

  it('marks the created intent FAILED when gateway creation fails', async () => {
    gateway.createPromptPayIntent.mockRejectedValue(new Error('gateway down'));

    await expect(
      service.createIntent(tenantCtx, 'contract-1', '1000.00', 'idem-1'),
    ).rejects.toThrow('gateway down');
    expect(prisma.paymentIntent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        status: PaymentIntentStatus.CREATED,
      }),
    });
    expect(prisma.paymentIntent.updateMany).toHaveBeenCalledWith({
      where: {
        id: expect.any(String),
        tenantId: 'tenant-a',
        status: {
          in: [PaymentIntentStatus.CREATED, PaymentIntentStatus.FAILED],
        },
      },
      data: {
        status: PaymentIntentStatus.FAILED,
      },
    });
  });

  it('does not clobber AWAITING_PROVIDER when resume gateway fails after peer wins', async () => {
    const createdIntent = {
      ...intentRecord,
      status: PaymentIntentStatus.CREATED,
      providerRef: null,
      qrPayloadJson: Prisma.JsonNull,
    };
    const peerWonIntent = {
      ...createdIntent,
      status: PaymentIntentStatus.AWAITING_PROVIDER,
      provider: 'sandbox',
      providerRef: 'sandbox_11111111-1111-4111-8111-111111111111',
      qrPayloadJson: { type: 'promptpay' },
    };
    prisma.paymentIntent.findFirst
      .mockResolvedValueOnce(createdIntent)
      .mockResolvedValueOnce(peerWonIntent);
    gateway.createPromptPayIntent.mockRejectedValue(new Error('gateway down'));
    prisma.paymentIntent.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.createIntent(tenantCtx, 'contract-1', '1000.00', 'idem-1'),
    ).resolves.toEqual(
      expect.objectContaining({
        id: createdIntent.id,
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        providerRef: peerWonIntent.providerRef,
      }),
    );

    expect(prisma.paymentIntent.updateMany).toHaveBeenCalledWith({
      where: {
        id: createdIntent.id,
        tenantId: 'tenant-a',
        status: {
          in: [PaymentIntentStatus.CREATED, PaymentIntentStatus.FAILED],
        },
      },
      data: {
        status: PaymentIntentStatus.FAILED,
      },
    });
    expect(prisma.paymentIntent.update).not.toHaveBeenCalled();
  });

  it('rethrows when resume gateway fails and intent remains FAILED', async () => {
    const failedIntent = {
      ...intentRecord,
      status: PaymentIntentStatus.FAILED,
      providerRef: null,
      qrPayloadJson: Prisma.JsonNull,
    };
    prisma.paymentIntent.findFirst
      .mockResolvedValueOnce(failedIntent)
      .mockResolvedValueOnce(failedIntent);
    gateway.createPromptPayIntent.mockRejectedValue(new Error('gateway down'));
    prisma.paymentIntent.updateMany.mockResolvedValue({ count: 1 });

    await expect(
      service.createIntent(tenantCtx, 'contract-1', '1000.00', 'idem-1'),
    ).rejects.toThrow('gateway down');
  });

  it('rejects non-ACTIVE contracts with 409', async () => {
    prisma.contract.findFirst.mockResolvedValue({
      ...activeContract,
      status: ContractStatus.DRAFT,
    });

    await expect(
      service.createIntent(tenantCtx, 'contract-1', '100.00', 'idem-1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
  });

  it('returns 404 for missing or cross-tenant contracts', async () => {
    prisma.contract.findFirst.mockResolvedValue(null);

    await expect(
      service.createIntent(tenantCtx, 'contract-1', '100.00', 'idem-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
  });

  it('blocks staff collections for contracts outside assigned branches', async () => {
    prisma.contract.findFirst.mockResolvedValue(null);

    await expect(
      service.recordCollection(
        tenantCtx,
        'contract-outside-branch',
        '100.00',
        'CASH',
        'idem-outside-branch',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.contract.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'contract-outside-branch',
        tenantId: 'tenant-a',
        imeiUnit: { is: { branchId: { in: ['branch-1'] } } },
      },
      select: { id: true, status: true },
    });
    expect(prisma.paymentIntent.create).not.toHaveBeenCalled();
  });

  it('returns 404 when getting an intent outside the tenant', async () => {
    prisma.paymentIntent.findFirst.mockResolvedValue(null);

    await expect(service.getById(tenantCtx, 'intent-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.paymentIntent.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'intent-1',
        tenantId: 'tenant-a',
        contract: {
          is: {
            imeiUnit: { is: { branchId: { in: ['branch-1'] } } },
          },
        },
      },
    });
  });

  it('rejects sandbox webhooks with a bad signature without mutating records', async () => {
    gateway.verifyWebhookSignature.mockReturnValue(false);

    await expect(
      service.handleSandboxWebhook(Buffer.from('{}'), {
        'x-mip-signature': 'bad',
      }),
    ).rejects.toThrow('Invalid payment webhook signature.');

    expect(gateway.parseWebhookEvent).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.paymentTransaction.create).not.toHaveBeenCalled();
    expect(prisma.allocation.createMany).not.toHaveBeenCalled();
    expect(prisma.ledgerEntry.createMany).not.toHaveBeenCalled();
  });

  it('treats repeated providerEventId as replay without new allocations or ledger', async () => {
    prisma.paymentTransaction.findFirst.mockResolvedValue({
      id: 'txn-existing',
      tenantId: 'tenant-a',
      paymentIntentId: intentRecord.id,
      providerEventId: 'evt-1',
      amount: new Prisma.Decimal('1000.00'),
      status: PaymentTransactionStatus.SUCCEEDED,
      rawEventJson: { providerEventId: 'evt-1' },
      verifiedAt: createdAt,
      createdAt,
    });

    await expect(
      service.handleSandboxWebhook(Buffer.from('{"providerEventId":"evt-1"}'), {
        'x-mip-signature': 'good',
      }),
    ).resolves.toEqual({
      data: {
        providerEventId: 'evt-1',
        transactionId: 'txn-existing',
        amount: '1000.00',
        status: PaymentTransactionStatus.SUCCEEDED,
        replay: true,
      },
    });

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.paymentTransaction.create).not.toHaveBeenCalled();
    expect(prisma.allocation.createMany).not.toHaveBeenCalled();
    expect(prisma.ledgerEntry.createMany).not.toHaveBeenCalled();
  });

  it('allocates a successful sandbox webhook FIFO and writes installment ledger entries', async () => {
    prisma.paymentIntent.findFirst.mockResolvedValueOnce(intentRecord);
    prisma.$queryRaw
      .mockResolvedValueOnce([intentRecord])
      .mockResolvedValueOnce([
        {
          id: 'item-1',
          seq: 1,
          totalDue: new Prisma.Decimal('600.00'),
          amountPaid: new Prisma.Decimal('100.00'),
          status: ScheduleItemStatus.PARTIAL,
        },
        {
          id: 'item-2',
          seq: 2,
          totalDue: new Prisma.Decimal('900.00'),
          amountPaid: new Prisma.Decimal('0.00'),
          status: ScheduleItemStatus.PENDING,
        },
      ]);

    await expect(
      service.handleSandboxWebhook(Buffer.from('{"providerEventId":"evt-1"}'), {
        'x-mip-signature': 'good',
      }),
    ).resolves.toEqual({
      data: expect.objectContaining({
        providerEventId: 'evt-1',
        transactionId: 'txn-1',
        amount: '1000.00',
        status: PaymentTransactionStatus.SUCCEEDED,
        allocations: [
          { scheduleItemId: 'item-1', amount: '500.00' },
          { scheduleItemId: 'item-2', amount: '500.00' },
        ],
        replay: false,
      }),
    });

    expect(prisma.paymentTransaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-a',
        paymentIntentId: intentRecord.id,
        providerEventId: 'evt-1',
        amount: new Prisma.Decimal('1000.00'),
        status: PaymentTransactionStatus.SUCCEEDED,
        rawEventJson: {
          providerEventId: 'evt-1',
          providerRef: intentRecord.providerRef,
          amount: '1000.00',
          status: 'SUCCEEDED',
        },
        verifiedAt: expect.any(Date),
      }),
    });
    expect(prisma.paymentScheduleItem.update).toHaveBeenNthCalledWith(1, {
      where: { id: 'item-1' },
      data: {
        amountPaid: new Prisma.Decimal('600.00'),
        status: ScheduleItemStatus.PAID,
      },
    });
    expect(prisma.paymentScheduleItem.update).toHaveBeenNthCalledWith(2, {
      where: { id: 'item-2' },
      data: {
        amountPaid: new Prisma.Decimal('500.00'),
        status: ScheduleItemStatus.PARTIAL,
      },
    });
    expect(prisma.allocation.createMany).toHaveBeenCalledWith({
      data: [
        {
          tenantId: 'tenant-a',
          paymentTransactionId: 'txn-1',
          scheduleItemId: 'item-1',
          amount: new Prisma.Decimal('500.00'),
        },
        {
          tenantId: 'tenant-a',
          paymentTransactionId: 'txn-1',
          scheduleItemId: 'item-2',
          amount: new Prisma.Decimal('500.00'),
        },
      ],
    });
    expect(prisma.ledgerEntry.createMany).toHaveBeenCalledWith({
      data: [
        {
          tenantId: 'tenant-a',
          paymentTransactionId: 'txn-1',
          domain: LedgerDomain.INSTALLMENT,
          direction: LedgerDirection.DEBIT,
          accountCode: 'CASH_CLEARING',
          amount: new Prisma.Decimal('1000.00'),
        },
        {
          tenantId: 'tenant-a',
          paymentTransactionId: 'txn-1',
          domain: LedgerDomain.INSTALLMENT,
          direction: LedgerDirection.CREDIT,
          accountCode: 'INSTALLMENT_RECEIVABLE',
          amount: new Prisma.Decimal('1000.00'),
        },
      ],
    });
    expect(prisma.paymentIntent.update).toHaveBeenCalledWith({
      where: { id: intentRecord.id },
      data: { status: PaymentIntentStatus.SUCCEEDED },
    });
  });

  it('locks intent and schedule rows before allocating successful sandbox webhooks', async () => {
    prisma.paymentIntent.findFirst.mockResolvedValueOnce(intentRecord);
    prisma.$queryRaw
      .mockResolvedValueOnce([intentRecord])
      .mockResolvedValueOnce([
        {
          id: 'item-1',
          seq: 1,
          totalDue: new Prisma.Decimal('1000.00'),
          amountPaid: new Prisma.Decimal('0.00'),
          status: ScheduleItemStatus.PENDING,
        },
      ]);

    await service.handleSandboxWebhook(
      Buffer.from('{"providerEventId":"evt-1"}'),
      {
        'x-mip-signature': 'good',
      },
    );

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    const lockSql = String(prisma.$queryRaw.mock.calls[0][0]);
    expect(lockSql).toContain('FROM payment_intents');
    expect(lockSql).toContain('FOR UPDATE');
    expect(lockSql).toContain("provider IN ('sandbox', 'stripe')");
    expect(lockSql).not.toContain("provider = 'sandbox'");
    expect(String(prisma.$queryRaw.mock.calls[1][0])).toContain(
      'FROM payment_schedule_items',
    );
    expect(String(prisma.$queryRaw.mock.calls[1][0])).toContain('FOR UPDATE');
    expect(prisma.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(
      prisma.paymentTransaction.create.mock.invocationCallOrder[0],
    );
  });

  it('reconcileOpenProviderIntentsForContract settles awaiting stripe intents', async () => {
    const stripeAwaiting = {
      ...intentRecord,
      provider: 'stripe',
      providerRef: 'cs_open_for_contract',
      status: PaymentIntentStatus.AWAITING_PROVIDER,
    };
    prisma.paymentIntent.findMany.mockResolvedValueOnce([stripeAwaiting]);
    gateway.getPromptPayIntentStatus.mockResolvedValue({
      status: 'SUCCEEDED',
      amount: '1000.00',
    });
    prisma.$queryRaw
      .mockResolvedValueOnce([
        {
          ...stripeAwaiting,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'item-1',
          seq: 1,
          totalDue: new Prisma.Decimal('1000.00'),
          amountPaid: new Prisma.Decimal('0.00'),
          status: ScheduleItemStatus.PENDING,
        },
      ]);

    await service.reconcileOpenProviderIntentsForContract(
      tenantCtx.tenantId!,
      stripeAwaiting.contractId,
    );

    expect(prisma.paymentIntent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          contractId: stripeAwaiting.contractId,
          status: PaymentIntentStatus.AWAITING_PROVIDER,
        }),
      }),
    );
    expect(gateway.getPromptPayIntentStatus).toHaveBeenCalledWith(
      'cs_open_for_contract',
    );
    expect(prisma.allocation.createMany).toHaveBeenCalled();
  });

  it('marks intent FAILED on getById when Stripe reports expired PromptPay', async () => {
    const stripeAwaiting = {
      ...intentRecord,
      provider: 'stripe',
      providerRef: 'pi_expired_attempt',
      status: PaymentIntentStatus.AWAITING_PROVIDER,
    };
    prisma.paymentIntent.findFirst
      .mockResolvedValueOnce(stripeAwaiting)
      .mockResolvedValueOnce({
        ...stripeAwaiting,
        status: PaymentIntentStatus.FAILED,
      });
    gateway.getPromptPayIntentStatus.mockResolvedValue({
      status: 'FAILED',
      amount: '1000.00',
    });
    prisma.paymentIntent.updateMany.mockResolvedValue({ count: 1 });

    const result = await service.getById(tenantCtx, stripeAwaiting.id);

    expect(prisma.paymentIntent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: PaymentIntentStatus.FAILED },
      }),
    );
    expect(prisma.allocation.createMany).not.toHaveBeenCalled();
    expect(result.status).toBe(PaymentIntentStatus.FAILED);
  });

  it('reconciles Stripe SUCCEEDED on getById when webhook was missed', async () => {
    const stripeAwaiting = {
      ...intentRecord,
      provider: 'stripe',
      providerRef: 'pi_missed_webhook',
      status: PaymentIntentStatus.AWAITING_PROVIDER,
    };
    prisma.paymentIntent.findFirst
      .mockResolvedValueOnce(stripeAwaiting)
      .mockResolvedValueOnce({
        ...stripeAwaiting,
        status: PaymentIntentStatus.SUCCEEDED,
      });
    gateway.getPromptPayIntentStatus.mockResolvedValue({
      status: 'SUCCEEDED',
      amount: '1000.00',
    });
    prisma.$queryRaw
      .mockResolvedValueOnce([
        {
          ...stripeAwaiting,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'item-1',
          seq: 1,
          totalDue: new Prisma.Decimal('1000.00'),
          amountPaid: new Prisma.Decimal('0.00'),
          status: ScheduleItemStatus.PENDING,
        },
      ]);

    const result = await service.getById(tenantCtx, stripeAwaiting.id);

    expect(gateway.getPromptPayIntentStatus).toHaveBeenCalledWith(
      'pi_missed_webhook',
    );
    expect(prisma.allocation.createMany).toHaveBeenCalled();
    expect(result.status).toBe(PaymentIntentStatus.SUCCEEDED);
  });

  it('allocates a successful Stripe webhook for provider=stripe intents', async () => {
    const stripeIntent = {
      ...intentRecord,
      provider: 'stripe',
      providerRef: 'pi_stripe_live_1',
    };
    gateway.parseWebhookEvent.mockReturnValue({
      providerEventId: 'evt_stripe_1',
      providerRef: 'pi_stripe_live_1',
      amount: '1000.00',
      status: 'SUCCEEDED',
    });
    prisma.$queryRaw
      .mockResolvedValueOnce([stripeIntent])
      .mockResolvedValueOnce([
        {
          id: 'item-1',
          seq: 1,
          totalDue: new Prisma.Decimal('1000.00'),
          amountPaid: new Prisma.Decimal('0.00'),
          status: ScheduleItemStatus.PENDING,
        },
      ]);

    await expect(
      service.handleProviderWebhook(Buffer.from('{}'), {
        'stripe-signature': 'good',
      }),
    ).resolves.toEqual({
      data: expect.objectContaining({
        providerEventId: 'evt_stripe_1',
        status: PaymentTransactionStatus.SUCCEEDED,
        replay: false,
      }),
    });

    expect(prisma.paymentIntent.update).toHaveBeenCalledWith({
      where: { id: stripeIntent.id },
      data: { status: PaymentIntentStatus.SUCCEEDED },
    });
    expect(prisma.allocation.createMany).toHaveBeenCalled();
  });

  it('persists FAILED sandbox webhooks and returns the stored replay summary', async () => {
    gateway.parseWebhookEvent.mockReturnValue({
      providerEventId: 'evt-failed',
      providerRef: intentRecord.providerRef,
      amount: '1000.00',
      status: 'FAILED',
    });
    prisma.paymentTransaction.create.mockResolvedValueOnce({
      id: 'txn-failed',
      tenantId: 'tenant-a',
      paymentIntentId: intentRecord.id,
      providerEventId: 'evt-failed',
      amount: new Prisma.Decimal('1000.00'),
      status: PaymentTransactionStatus.FAILED,
      rawEventJson: { providerEventId: 'evt-failed' },
      verifiedAt: createdAt,
      createdAt,
    });
    prisma.paymentTransaction.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'txn-failed',
        tenantId: 'tenant-a',
        paymentIntentId: intentRecord.id,
        providerEventId: 'evt-failed',
        amount: new Prisma.Decimal('1000.00'),
        status: PaymentTransactionStatus.FAILED,
        rawEventJson: { providerEventId: 'evt-failed' },
        verifiedAt: createdAt,
        createdAt,
      });
    prisma.$queryRaw.mockResolvedValue([intentRecord]);

    await expect(
      service.handleSandboxWebhook(
        Buffer.from('{"providerEventId":"evt-failed"}'),
        {
          'x-mip-signature': 'good',
        },
      ),
    ).resolves.toEqual({
      data: {
        providerEventId: 'evt-failed',
        transactionId: 'txn-failed',
        amount: '1000.00',
        status: PaymentTransactionStatus.FAILED,
        replay: false,
      },
    });

    expect(prisma.paymentTransaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-a',
        paymentIntentId: intentRecord.id,
        providerEventId: 'evt-failed',
        amount: new Prisma.Decimal('1000.00'),
        status: PaymentTransactionStatus.FAILED,
        rawEventJson: {
          providerEventId: 'evt-failed',
          providerRef: intentRecord.providerRef,
          amount: '1000.00',
          status: 'FAILED',
        },
        verifiedAt: expect.any(Date),
      }),
    });
    expect(prisma.paymentIntent.updateMany).toHaveBeenCalledWith({
      where: {
        id: intentRecord.id,
        tenantId: 'tenant-a',
        status: PaymentIntentStatus.AWAITING_PROVIDER,
      },
      data: { status: PaymentIntentStatus.FAILED },
    });
    expect(prisma.allocation.createMany).not.toHaveBeenCalled();
    expect(prisma.ledgerEntry.createMany).not.toHaveBeenCalled();

    await expect(
      service.handleSandboxWebhook(
        Buffer.from('{"providerEventId":"evt-failed"}'),
        {
          'x-mip-signature': 'good',
        },
      ),
    ).resolves.toEqual({
      data: {
        providerEventId: 'evt-failed',
        transactionId: 'txn-failed',
        amount: '1000.00',
        status: PaymentTransactionStatus.FAILED,
        replay: true,
      },
    });
  });

  it('rejects sandbox webhooks when amount mismatches or intent status is wrong', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([intentRecord]);
    gateway.parseWebhookEvent.mockReturnValueOnce({
      providerEventId: 'evt-amount-mismatch',
      providerRef: intentRecord.providerRef,
      amount: '999.99',
      status: 'SUCCEEDED',
    });

    await expect(
      service.handleSandboxWebhook(Buffer.from('{}'), {
        'x-mip-signature': 'good',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    prisma.$queryRaw.mockResolvedValueOnce([
      {
        ...intentRecord,
        status: PaymentIntentStatus.SUCCEEDED,
      },
    ]);
    gateway.parseWebhookEvent.mockReturnValueOnce({
      providerEventId: 'evt-wrong-status',
      providerRef: intentRecord.providerRef,
      amount: '1000.00',
      status: 'SUCCEEDED',
    });

    await expect(
      service.handleSandboxWebhook(Buffer.from('{}'), {
        'x-mip-signature': 'good',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.paymentTransaction.create).not.toHaveBeenCalled();
    expect(prisma.allocation.createMany).not.toHaveBeenCalled();
    expect(prisma.ledgerEntry.createMany).not.toHaveBeenCalled();
  });

  it('records a cash collection against the schedule and does not call the gateway', async () => {
    const result = await service.recordCollection(
      tenantCtx,
      'contract-1',
      '100.00',
      'CASH',
      'collect-1',
    );

    expect(result).toEqual({
      intentId: expect.any(String),
      transactionId: 'txn-1',
      amount: '100.00',
      method: 'CASH',
      status: 'SUCCEEDED',
      replay: false,
      allocations: [{ scheduleItemId: 'item-1', amount: '100.00' }],
    });
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
    expect(prisma.paymentIntent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        status: PaymentIntentStatus.SUCCEEDED,
        provider: 'staff',
        providerRef: 'CASH',
        amount: new Prisma.Decimal('100.00'),
        idempotencyKey: 'collect-1',
      }),
    });
    expect(prisma.ledgerEntry.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ accountCode: 'CASH_ON_HAND' }),
        expect.objectContaining({ accountCode: 'INSTALLMENT_RECEIVABLE' }),
      ]),
    });
    expect(paymentUnlock.onVerifiedPayment).toHaveBeenCalledWith({
      tenantId: 'tenant-a',
      contractId: 'contract-1',
      paymentTransactionId: 'txn-1',
    });
    expect(lineNotify.onVerifiedPayment).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '100.00' }),
    );
  });

  it('records a transfer collection on the bank ledger account', async () => {
    await service.recordCollection(
      tenantCtx,
      'contract-1',
      '50.00',
      'TRANSFER',
      'collect-transfer',
    );
    expect(prisma.ledgerEntry.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ accountCode: 'BANK_TRANSFER' }),
      ]),
    });
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
  });

  it('records a PROMPTPAY_QR collection on PROMPTPAY_DIRECT ledger', async () => {
    await service.recordCollection(
      tenantCtx,
      'contract-1',
      '50.00',
      'PROMPTPAY_QR',
      'collect-ppqr',
    );
    expect(prisma.ledgerEntry.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ accountCode: 'PROMPTPAY_DIRECT' }),
        expect.objectContaining({ accountCode: 'INSTALLMENT_RECEIVABLE' }),
      ]),
    });
    expect(prisma.paymentIntent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        provider: 'staff',
        providerRef: 'PROMPTPAY_QR',
      }),
    });
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
  });

  it('creates a direct PromptPay QR from tenant config without gateway', async () => {
    const qr = await service.createDirectPromptPayQr(
      tenantCtx,
      'contract-1',
      '100.00',
    );
    expect(qr).toEqual({
      payload: expect.stringMatching(/^000201/),
      amount: '100.00',
      displayName: 'ร้านทดสอบ',
      mobileMasked: '08****5678',
    });
    expect(qr.payload).toContain('0066812345678');
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
  });

  it('rejects direct PromptPay QR when payment account is missing', async () => {
    paymentAccounts.getConnected.mockResolvedValue(null);
    await expect(
      service.createDirectPromptPayQr(tenantCtx, 'contract-1', '100.00'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        message: 'PAYMENT_ACCOUNT_REQUIRED',
      }),
    });
  });

  it('rejects direct PromptPay QR for customers', async () => {
    await expect(
      service.createDirectPromptPayQr(
        { ...tenantCtx, audience: 'customer', customerId: 'cust-1' },
        'contract-1',
        '100.00',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('replays a settled staff collection without a second allocation', async () => {
    const staffIntent = {
      ...intentRecord,
      amount: new Prisma.Decimal('100.00'),
      status: PaymentIntentStatus.SUCCEEDED,
      provider: 'staff',
      providerRef: 'CASH',
      idempotencyKey: 'collect-1',
    };
    prisma.paymentIntent.findFirst.mockResolvedValue(staffIntent);
    prisma.paymentTransaction.findFirst.mockResolvedValue({
      id: 'txn-1',
      amount: new Prisma.Decimal('100.00'),
      status: PaymentTransactionStatus.SUCCEEDED,
      allocations: [
        { scheduleItemId: 'item-1', amount: new Prisma.Decimal('100.00') },
      ],
    });

    await expect(
      service.recordCollection(
        tenantCtx,
        'contract-1',
        '100.00',
        'CASH',
        'collect-1',
      ),
    ).resolves.toEqual(
      expect.objectContaining({
        replay: true,
        transactionId: 'txn-1',
        amount: '100.00',
      }),
    );
    expect(prisma.paymentIntent.create).not.toHaveBeenCalled();
    expect(prisma.allocation.createMany).not.toHaveBeenCalled();
    expect(paymentUnlock.onVerifiedPayment).not.toHaveBeenCalled();
  });

  it('rejects collection idempotency reuse when the method differs', async () => {
    prisma.paymentIntent.findFirst.mockResolvedValue({
      ...intentRecord,
      amount: new Prisma.Decimal('100.00'),
      status: PaymentIntentStatus.SUCCEEDED,
      provider: 'staff',
      providerRef: 'CASH',
    });

    await expect(
      service.recordCollection(
        tenantCtx,
        'contract-1',
        '100.00',
        'TRANSFER',
        'collect-1',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.paymentTransaction.create).not.toHaveBeenCalled();
  });

  it('rejects counter collection from a customer audience', async () => {
    await expect(
      service.recordCollection(
        { ...tenantCtx, audience: 'customer', customerId: 'cust-1' },
        'contract-1',
        '100.00',
        'CASH',
        'collect-1',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.paymentIntent.create).not.toHaveBeenCalled();
  });

  it('rejects zero, over-outstanding, inactive, and blank collection requests', async () => {
    await expect(
      service.recordCollection(
        tenantCtx,
        'contract-1',
        '0',
        'CASH',
        'collect-zero',
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    prisma.contract.findFirst.mockResolvedValueOnce({
      ...activeContract,
      status: ContractStatus.DRAFT,
    });
    await expect(
      service.recordCollection(
        tenantCtx,
        'contract-1',
        '10.00',
        'CASH',
        'collect-draft',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.recordCollection(
        tenantCtx,
        'contract-1',
        '1500.01',
        'CASH',
        'collect-over',
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    await expect(
      service.recordCollection(tenantCtx, 'contract-1', '10.00', 'CASH', '  '),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(gateway.createPromptPayIntent).not.toHaveBeenCalled();
    expect(prisma.paymentIntent.create).not.toHaveBeenCalled();
  });

  it('returns the winning staff collection when the idempotency insert races', async () => {
    const staffIntent = {
      ...intentRecord,
      amount: new Prisma.Decimal('100.00'),
      status: PaymentIntentStatus.SUCCEEDED,
      provider: 'staff',
      providerRef: 'TRANSFER',
    };
    prisma.paymentIntent.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(staffIntent);
    prisma.paymentIntent.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    prisma.paymentTransaction.findFirst.mockResolvedValue({
      id: 'txn-race',
      amount: new Prisma.Decimal('100.00'),
      status: PaymentTransactionStatus.SUCCEEDED,
      allocations: [],
    });

    await expect(
      service.recordCollection(
        tenantCtx,
        'contract-1',
        '100.00',
        'TRANSFER',
        'collect-race',
      ),
    ).resolves.toEqual(
      expect.objectContaining({ replay: true, transactionId: 'txn-race' }),
    );
    expect(paymentUnlock.onVerifiedPayment).not.toHaveBeenCalled();
  });

  it('createCheckoutSession rejects when gateway is not StripePaymentAdapter', async () => {
    await expect(
      service.createCheckoutSession(
        tenantCtx,
        'contract-1',
        '1000.00',
        'idem-cs-sandbox',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  describe('createCheckoutSession with Stripe adapter', () => {
    let sessionsCreate: jest.Mock;
    let stripeService: PaymentsService;
    let stripePrisma: typeof prisma;

    beforeEach(() => {
      sessionsCreate = jest.fn().mockResolvedValue({
        id: 'cs_1',
        client_secret: 'sec_1',
      });
      const stripeAdapter = new StripePaymentAdapter({
        stripe: {
          paymentIntents: { create: jest.fn(), confirm: jest.fn() },
          checkout: { sessions: { create: sessionsCreate } },
          webhooks: { constructEvent: jest.fn() },
        } as never,
        webhookSecret: 'whsec_test',
        billingEmail: 'lab@example.com',
      });

      stripePrisma = {
        contract: { findFirst: jest.fn() },
        paymentScheduleItem: { findMany: jest.fn(), update: jest.fn() },
        paymentIntent: {
          findFirst: jest.fn(),
          findMany: jest.fn(),
          create: jest.fn(),
          update: jest.fn(),
          updateMany: jest.fn(),
        },
        paymentTransaction: {
          findFirst: jest.fn(),
          create: jest.fn(),
        },
        paymentSlipProof: {
          upsert: jest.fn(),
        },
        allocation: {
          createMany: jest.fn(),
        },
        ledgerEntry: {
          createMany: jest.fn(),
        },
        $queryRaw: jest.fn(),
        $transaction: jest.fn(),
      };
      stripePrisma.$transaction.mockImplementation(
        async (cb: (tx: typeof stripePrisma) => unknown) => cb(stripePrisma),
      );
      stripePrisma.paymentIntent.findFirst.mockResolvedValue(null);
      stripePrisma.contract.findFirst.mockResolvedValue({
        ...activeContract,
        contractNumber: 'C000001',
      });
      stripePrisma.paymentScheduleItem.findMany.mockResolvedValue([
        {
          id: 'item-1',
          totalDue: new Prisma.Decimal('1200.00'),
          amountPaid: new Prisma.Decimal('200.00'),
          status: ScheduleItemStatus.PARTIAL,
        },
        {
          id: 'item-2',
          totalDue: new Prisma.Decimal('500.00'),
          amountPaid: new Prisma.Decimal('0.00'),
          status: ScheduleItemStatus.PENDING,
        },
      ]);

      stripeService = new PaymentsService(
        stripePrisma as never,
        stripeAdapter,
        paymentUnlock as never,
        lineNotify as never,
        mdmCreditPurchases as never,
        paymentAccounts as never,
      );
    });

    it('returns clientSecret and stores cs_ providerRef', async () => {
      const created = {
        ...intentRecord,
        id: '22222222-2222-4222-8222-222222222222',
        status: PaymentIntentStatus.CREATED,
        provider: 'stripe',
        providerRef: null,
        qrPayloadJson: Prisma.JsonNull,
        idempotencyKey: 'idem-cs-1',
      };
      const updated = {
        ...created,
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        providerRef: 'cs_1',
        qrPayloadJson: { type: 'checkout_form', clientSecret: 'sec_1' },
      };
      stripePrisma.paymentIntent.create.mockResolvedValue(created);
      stripePrisma.paymentIntent.update.mockResolvedValue(updated);

      const result = await stripeService.createCheckoutSession(
        tenantCtx,
        'contract-1',
        '1000.00',
        'idem-cs-1',
      );

      expect(result.clientSecret).toBe('sec_1');
      expect(result.providerRef).toBe('cs_1');
      expect(result.status).toBe(PaymentIntentStatus.AWAITING_PROVIDER);
      expect(sessionsCreate).toHaveBeenCalled();
    });

    it('is idempotent for same Idempotency-Key', async () => {
      const existing = {
        ...intentRecord,
        idempotencyKey: 'idem-cs-1',
        provider: 'stripe',
        providerRef: 'cs_1',
        qrPayloadJson: { type: 'checkout_form', clientSecret: 'sec_1' },
      };
      stripePrisma.paymentIntent.findFirst.mockResolvedValue(existing);

      const first = await stripeService.createCheckoutSession(
        tenantCtx,
        'contract-1',
        '1000.00',
        'idem-cs-1',
      );
      const second = await stripeService.createCheckoutSession(
        tenantCtx,
        'contract-1',
        '1000.00',
        'idem-cs-1',
      );

      expect(first.id).toBe(second.id);
      expect(first.clientSecret).toBe('sec_1');
      expect(sessionsCreate).not.toHaveBeenCalled();
      expect(stripePrisma.paymentIntent.create).not.toHaveBeenCalled();
    });

    it('rejects cross-tenant contract', async () => {
      stripePrisma.contract.findFirst.mockResolvedValue(null);

      await expect(
        stripeService.createCheckoutSession(
          tenantCtx,
          'contract-other',
          '1000.00',
          'idem-cs-x',
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(sessionsCreate).not.toHaveBeenCalled();
    });

    it('rejects customers', async () => {
      await expect(
        stripeService.createCheckoutSession(
          {
            tenantId: 'tenant-a',
            userId: 'cust-user',
            role: null,
            audience: 'customer',
            customerId: 'cust-1',
          },
          'contract-1',
          '1000.00',
          'idem-cs-cust',
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  it('checkout.session.completed webhook allocates FIFO once and replays', async () => {
    const checkoutIntent = {
      ...intentRecord,
      provider: 'stripe',
      providerRef: 'cs_1',
    };
    prisma.$queryRaw.mockImplementation((strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (sql.includes('FROM payment_intents') && sql.includes('FOR UPDATE')) {
        return Promise.resolve([checkoutIntent]);
      }
      if (sql.includes('FROM payment_schedule_items')) {
        return Promise.resolve([
          {
            id: 'item-1',
            seq: 1,
            totalDue: new Prisma.Decimal('1200.00'),
            amountPaid: new Prisma.Decimal('200.00'),
            status: ScheduleItemStatus.PARTIAL,
          },
          {
            id: 'item-2',
            seq: 2,
            totalDue: new Prisma.Decimal('500.00'),
            amountPaid: new Prisma.Decimal('0.00'),
            status: ScheduleItemStatus.PENDING,
          },
        ]);
      }
      return Promise.resolve([]);
    });
    gateway.parseWebhookEvent.mockReturnValue({
      providerEventId: 'evt-cs-1',
      providerRef: 'cs_1',
      amount: '1000.00',
      status: 'SUCCEEDED',
    });
    prisma.paymentTransaction.create.mockResolvedValue({
      id: 'txn-cs-1',
      providerEventId: 'evt-cs-1',
      amount: new Prisma.Decimal('1000.00'),
      status: PaymentTransactionStatus.SUCCEEDED,
    });
    prisma.paymentTransaction.findFirst.mockResolvedValue(null);

    const first = await service.handleProviderWebhook(Buffer.from('{}'), {
      'x-sandbox-signature': 'sig',
    });
    expect(first).toEqual(
      expect.objectContaining({
        data: expect.objectContaining({
          replay: false,
          status: PaymentTransactionStatus.SUCCEEDED,
        }),
      }),
    );
    expect(prisma.allocation.createMany).toHaveBeenCalled();

    prisma.paymentTransaction.findFirst.mockResolvedValue({
      id: 'txn-cs-1',
      providerEventId: 'evt-cs-1',
      amount: new Prisma.Decimal('1000.00'),
      status: PaymentTransactionStatus.SUCCEEDED,
      allocations: [
        { scheduleItemId: 'item-1', amount: new Prisma.Decimal('1000.00') },
      ],
    });

    const second = await service.handleProviderWebhook(Buffer.from('{}'), {
      'x-sandbox-signature': 'sig',
    });
    expect(second).toEqual(
      expect.objectContaining({
        data: expect.objectContaining({ replay: true }),
      }),
    );
  });

  describe('settleFromSlip', () => {
    const slipInput = {
      tenantId: 'tenant-a',
      intentId: intentRecord.id,
      storageKey: 'tenant-a/intent/slip.jpg',
      mimeType: 'image/jpeg',
      byteSize: 1200,
      lineUserId: 'Uline1',
    };

    it('settles AWAITING_PROVIDER intent and allocates FIFO', async () => {
      prisma.$queryRaw
        .mockResolvedValueOnce([
          {
            ...intentRecord,
            expiresAt: new Date(Date.now() + 10 * 60 * 1000),
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'item-1',
            seq: 1,
            totalDue: new Prisma.Decimal('1000.00'),
            amountPaid: new Prisma.Decimal('0.00'),
            status: ScheduleItemStatus.PENDING,
          },
        ]);

      await expect(service.settleFromSlip(slipInput)).resolves.toEqual({
        data: expect.objectContaining({
          providerEventId: `slip:${intentRecord.id}`,
          transactionId: 'txn-1',
          amount: '1000.00',
          status: PaymentTransactionStatus.SUCCEEDED,
          replay: false,
        }),
      });

      expect(prisma.paymentSlipProof.upsert).toHaveBeenCalled();
      expect(prisma.paymentTransaction.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          providerEventId: `slip:${intentRecord.id}`,
          amount: intentRecord.amount,
        }),
      });
      expect(paymentUnlock.onVerifiedPayment).toHaveBeenCalled();
    });

    it('is idempotent when slip providerEventId already exists', async () => {
      prisma.paymentTransaction.findFirst.mockResolvedValue({
        id: 'txn-existing',
        tenantId: 'tenant-a',
        paymentIntentId: intentRecord.id,
        providerEventId: `slip:${intentRecord.id}`,
        amount: new Prisma.Decimal('1000.00'),
        status: PaymentTransactionStatus.SUCCEEDED,
        rawEventJson: {},
        verifiedAt: createdAt,
        createdAt,
      });

      await expect(service.settleFromSlip(slipInput)).resolves.toEqual({
        data: expect.objectContaining({
          providerEventId: `slip:${intentRecord.id}`,
          transactionId: 'txn-existing',
          replay: true,
        }),
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.allocation.createMany).not.toHaveBeenCalled();
    });

    it('is idempotent when webhook already settled the intent', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([
        {
          ...intentRecord,
          status: PaymentIntentStatus.SUCCEEDED,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        },
      ]);
      prisma.paymentTransaction.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'txn-webhook',
          tenantId: 'tenant-a',
          paymentIntentId: intentRecord.id,
          providerEventId: 'evt-webhook',
          amount: new Prisma.Decimal('1000.00'),
          status: PaymentTransactionStatus.SUCCEEDED,
          rawEventJson: {},
          verifiedAt: createdAt,
          createdAt,
        });

      await expect(service.settleFromSlip(slipInput)).resolves.toEqual({
        data: expect.objectContaining({
          transactionId: 'txn-webhook',
          replay: true,
        }),
      });
      expect(prisma.paymentTransaction.create).not.toHaveBeenCalled();
    });

    it('rejects expired intent', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([
        {
          ...intentRecord,
          expiresAt: new Date(Date.now() - 1000),
        },
      ]);

      await expect(service.settleFromSlip(slipInput)).rejects.toBeInstanceOf(
        GoneException,
      );
    });

    it('rejects non-awaiting intent', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([
        {
          ...intentRecord,
          status: PaymentIntentStatus.FAILED,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        },
      ]);

      await expect(service.settleFromSlip(slipInput)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('webhook after slip does not double-allocate', async () => {
      prisma.$queryRaw
        .mockResolvedValueOnce([
          {
            ...intentRecord,
            expiresAt: new Date(Date.now() + 10 * 60 * 1000),
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'item-1',
            seq: 1,
            totalDue: new Prisma.Decimal('1000.00'),
            amountPaid: new Prisma.Decimal('0.00'),
            status: ScheduleItemStatus.PENDING,
          },
        ]);

      await service.settleFromSlip(slipInput);
      expect(prisma.allocation.createMany).toHaveBeenCalledTimes(1);

      gateway.verifyWebhookSignature.mockReturnValue(true);
      gateway.parseWebhookEvent.mockReturnValue({
        providerEventId: 'evt-late',
        providerRef: intentRecord.providerRef,
        amount: '1000.00',
        status: 'SUCCEEDED',
      });
      prisma.paymentTransaction.findFirst.mockResolvedValue(null);
      prisma.$queryRaw.mockResolvedValueOnce([
        {
          ...intentRecord,
          status: PaymentIntentStatus.SUCCEEDED,
        },
      ]);
      prisma.paymentTransaction.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'txn-1',
          tenantId: 'tenant-a',
          paymentIntentId: intentRecord.id,
          providerEventId: `slip:${intentRecord.id}`,
          amount: new Prisma.Decimal('1000.00'),
          status: PaymentTransactionStatus.SUCCEEDED,
          rawEventJson: {},
          verifiedAt: createdAt,
          createdAt,
        });

      await expect(
        service.handleSandboxWebhook(Buffer.from('{}'), {
          'x-mip-signature': 'good',
        }),
      ).resolves.toEqual({
        data: expect.objectContaining({
          replay: true,
          transactionId: 'txn-1',
        }),
      });
      expect(prisma.allocation.createMany).toHaveBeenCalledTimes(1);
    });
  });
});
