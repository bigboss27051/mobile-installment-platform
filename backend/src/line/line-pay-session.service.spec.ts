import {
  BadRequestException,
  ConflictException,
  GoneException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PaymentIntentStatus, Prisma } from '@prisma/client';
import { LineCredentialsCrypto } from '../common/notifications/line-credentials-crypto';
import { LinePaySessionService } from './line-pay-session.service';

const summary = {
  contractId: 'contract-1',
  contractNumber: 'C000001',
  status: 'ACTIVE',
  outstandingBalance: '4500.00',
  nextDueDate: '2026-12-15',
  nextDueAmount: '1500.00',
  paidCount: 0,
  remainingCount: 3,
  history: [],
};

describe('LinePaySessionService', () => {
  const crypto = new LineCredentialsCrypto(
    'replace-with-at-least-32-character-secret',
  );
  const prisma = {
    linePaySession: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    tenant: { findFirst: jest.fn() },
    paymentIntent: { findFirst: jest.fn(), findMany: jest.fn() },
  };
  const installmentQuery = {
    summarizeForCustomer: jest.fn(),
  };
  const payments = {
    createIntent: jest.fn(),
    getById: jest.fn(),
    settleFromSlip: jest.fn(),
    reconcileOpenProviderIntentsForCustomer: jest
      .fn()
      .mockResolvedValue(undefined),
  };
  const slipStorage = {
    putObject: jest.fn(),
    getObject: jest.fn(),
  };

  const service = new LinePaySessionService(
    prisma as never,
    crypto,
    installmentQuery as never,
    payments as never,
    slipStorage as never,
  );

  const prevBase = process.env.LINE_PAY_LIFF_BASE_URL;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.LINE_PAY_LIFF_BASE_URL = 'https://dev.mb-pay.net/line-pay';
  });

  afterAll(() => {
    process.env.LINE_PAY_LIFF_BASE_URL = prevBase;
  });

  it('create returns raw token and stores only hash with ~15m TTL', async () => {
    prisma.linePaySession.create.mockResolvedValue({});

    const result = await service.create({
      tenantId: 't1',
      customerId: 'c1',
      lineUserId: 'U1',
      preferredContractId: 'contract-1',
    });

    expect(result.rawToken.length).toBeGreaterThan(20);
    expect(result.payUrl).toContain('session=');
    expect(
      result.payUrl.startsWith('https://dev.mb-pay.net/line-pay?session='),
    ).toBe(true);
    const expiresMs = result.expiresAt.getTime() - Date.now();
    expect(expiresMs).toBeGreaterThan(14 * 60 * 1000);
    expect(expiresMs).toBeLessThan(16 * 60 * 1000);
    expect(prisma.linePaySession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: 't1',
          customerId: 'c1',
          lineUserId: 'U1',
          preferredContractId: 'contract-1',
          tokenHash: crypto.hashToken(result.rawToken),
        }),
      }),
    );
  });

  it('create fails when LINE_PAY_LIFF_BASE_URL is missing', async () => {
    delete process.env.LINE_PAY_LIFF_BASE_URL;
    await expect(
      service.create({
        tenantId: 't1',
        customerId: 'c1',
        lineUserId: 'U1',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('getSessionView throws NotFound when unknown token', async () => {
    prisma.linePaySession.findUnique.mockResolvedValue(null);
    await expect(service.getSessionView('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('getSessionView throws Gone when expired', async () => {
    prisma.linePaySession.findUnique.mockResolvedValue({
      id: 's1',
      tenantId: 't1',
      customerId: 'c1',
      preferredContractId: null,
      expiresAt: new Date(Date.now() - 1000),
      consumedAt: null,
    });
    await expect(service.getSessionView('tok')).rejects.toBeInstanceOf(
      GoneException,
    );
  });

  it('getSessionView returns contracts after consumedAt if not expired', async () => {
    prisma.linePaySession.findUnique.mockResolvedValue({
      id: 's1',
      tenantId: 't1',
      customerId: 'c1',
      preferredContractId: 'contract-1',
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: new Date(),
    });
    prisma.tenant.findFirst.mockResolvedValue({ name: 'ร้านทดสอบ' });
    installmentQuery.summarizeForCustomer.mockResolvedValue({
      contracts: [
        {
          contractId: 'contract-1',
          contractNumber: 'C000001',
          status: 'ACTIVE',
          outstandingBalance: '4500.00',
          nextDueDate: '2026-12-15',
          nextDueAmount: '1500.00',
          paidCount: 0,
          remainingCount: 3,
          history: [],
        },
      ],
      selected: {
        contractId: 'contract-1',
        contractNumber: 'C000001',
        status: 'ACTIVE',
        outstandingBalance: '4500.00',
        nextDueDate: '2026-12-15',
        nextDueAmount: '1500.00',
        paidCount: 0,
        remainingCount: 3,
        history: [],
      },
    });

    const view = await service.getSessionView('tok');
    expect(view.data.merchantName).toBe('ร้านทดสอบ');
    expect(view.data.contracts[0].contractNumber).toBe('C000001');
    expect(view.data.contracts[0].statusLabel).toBe('เปิดใช้งาน');
    expect(JSON.stringify(view)).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i,
    );
    // contractId is allowed in API payload for POST body — ensure display fields are human
    expect(view.data.contracts[0].contractId).toBe('contract-1');
  });

  function mockOpenSession() {
    prisma.linePaySession.findUnique.mockResolvedValue({
      id: 's1',
      tenantId: 't1',
      customerId: 'c1',
      preferredContractId: 'contract-1',
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: null,
    });
    installmentQuery.summarizeForCustomer.mockResolvedValue({
      contracts: [summary],
      selected: summary,
    });
  }

  it('amountChoice NEXT uses nextDueAmount from schedule', async () => {
    mockOpenSession();
    payments.createIntent.mockResolvedValue({ id: 'pi-1', amount: '1500.00' });
    prisma.linePaySession.update.mockResolvedValue({});

    await service.createPaymentIntent({
      rawToken: 'tok',
      contractId: 'contract-1',
      amountChoice: 'NEXT',
      idempotencyKey: 'idem-1',
    });

    expect(payments.createIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        audience: 'customer',
        customerId: 'c1',
        tenantId: 't1',
      }),
      'contract-1',
      '1500.00',
      'idem-1',
    );
    expect(prisma.linePaySession.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 's1' },
        data: expect.objectContaining({ consumedAt: expect.any(Date) }),
      }),
    );
  });

  it('amountChoice OUTSTANDING uses outstandingBalance', async () => {
    mockOpenSession();
    payments.createIntent.mockResolvedValue({ id: 'pi-1', amount: '4500.00' });
    prisma.linePaySession.update.mockResolvedValue({});

    await service.createPaymentIntent({
      rawToken: 'tok',
      contractId: 'contract-1',
      amountChoice: 'OUTSTANDING',
      idempotencyKey: 'idem-2',
    });

    expect(payments.createIntent).toHaveBeenCalledWith(
      expect.anything(),
      'contract-1',
      '4500.00',
      'idem-2',
    );
  });

  it('rejects NEXT when no unpaid installment', async () => {
    mockOpenSession();
    installmentQuery.summarizeForCustomer.mockResolvedValue({
      contracts: [
        { ...summary, nextDueAmount: null, outstandingBalance: '0.00' },
      ],
      selected: { ...summary, nextDueAmount: null, outstandingBalance: '0.00' },
    });

    await expect(
      service.createPaymentIntent({
        rawToken: 'tok',
        contractId: 'contract-1',
        amountChoice: 'NEXT',
        idempotencyKey: 'idem-3',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('idempotent replay with same key returns same intent after consume', async () => {
    prisma.linePaySession.findUnique.mockResolvedValue({
      id: 's1',
      tenantId: 't1',
      customerId: 'c1',
      preferredContractId: 'contract-1',
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: new Date(),
    });
    installmentQuery.summarizeForCustomer.mockResolvedValue({
      contracts: [summary],
      selected: summary,
    });
    prisma.paymentIntent.findFirst.mockResolvedValue({ id: 'pi-1' });
    payments.createIntent.mockResolvedValue({ id: 'pi-1', replay: true });

    const result = await service.createPaymentIntent({
      rawToken: 'tok',
      contractId: 'contract-1',
      amountChoice: 'NEXT',
      idempotencyKey: 'idem-1',
    });

    expect(result.id).toBe('pi-1');
    expect(prisma.linePaySession.update).not.toHaveBeenCalled();
  });

  it('new Idempotency-Key after consume returns 409 Conflict', async () => {
    prisma.linePaySession.findUnique.mockResolvedValue({
      id: 's1',
      tenantId: 't1',
      customerId: 'c1',
      preferredContractId: null,
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: new Date(),
    });
    prisma.paymentIntent.findFirst.mockResolvedValue(null);

    await expect(
      service.createPaymentIntent({
        rawToken: 'tok',
        contractId: 'contract-1',
        amountChoice: 'NEXT',
        idempotencyKey: 'idem-new',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects contractId not owned by session customer', async () => {
    mockOpenSession();
    installmentQuery.summarizeForCustomer.mockRejectedValue(
      new NotFoundException('Contract not found for customer.'),
    );

    await expect(
      service.createPaymentIntent({
        rawToken: 'tok',
        contractId: 'other-contract',
        amountChoice: 'NEXT',
        idempotencyKey: 'idem-x',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  function mockSessionForSlip(overrides: Record<string, unknown> = {}) {
    prisma.linePaySession.findUnique.mockResolvedValue({
      id: 's1',
      tenantId: 't1',
      customerId: 'c1',
      lineUserId: 'U1',
      preferredContractId: 'contract-1',
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: null,
      ...overrides,
    });
  }

  it('listAwaitingIntents returns only customer AWAITING_PROVIDER non-expired intents with contractNumber', async () => {
    mockSessionForSlip();
    prisma.paymentIntent.findMany.mockResolvedValue([
      {
        id: '11111111-1111-4111-8111-111111111111',
        amount: new Prisma.Decimal('1500.00'),
        currency: 'THB',
        expiresAt: new Date(Date.now() + 60_000),
        contract: { contractNumber: 'C000001' },
      },
    ]);

    const result = await service.listAwaitingIntents('tok');
    expect(
      payments.reconcileOpenProviderIntentsForCustomer,
    ).toHaveBeenCalledWith('t1', 'c1');
    expect(result.data.intents).toEqual([
      expect.objectContaining({
        contractNumber: 'C000001',
        amount: '1500.00',
        statusLabel: 'รอชำระ',
      }),
    ]);
    expect(prisma.paymentIntent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 't1',
          status: PaymentIntentStatus.AWAITING_PROVIDER,
          contract: { customerId: 'c1' },
        }),
      }),
    );
  });

  it('listAwaitingIntents auto-creates NEXT intent when none awaiting', async () => {
    mockSessionForSlip();
    installmentQuery.summarizeForCustomer.mockResolvedValue({
      contracts: [summary],
      selected: summary,
    });
    prisma.paymentIntent.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: '22222222-2222-4222-8222-222222222222',
          amount: new Prisma.Decimal('1500.00'),
          currency: 'THB',
          expiresAt: new Date(Date.now() + 60_000),
          contract: { contractNumber: 'C000001' },
        },
      ]);
    payments.createIntent.mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      amount: '1500.00',
    });
    prisma.linePaySession.update.mockResolvedValue({});

    const result = await service.listAwaitingIntents('tok');

    expect(payments.createIntent).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: 'c1' }),
      'contract-1',
      '1500.00',
      expect.stringContaining('line-slip-ensure:'),
    );
    expect(result.data.intents).toHaveLength(1);
    expect(result.data.intents[0].amount).toBe('1500.00');
  });

  it('listAwaitingIntents isolates other tenants/customers', async () => {
    mockSessionForSlip({ tenantId: 't-other', customerId: 'c-other' });
    // empty then ensure fails/no due — still empty
    prisma.paymentIntent.findMany.mockResolvedValue([]);
    installmentQuery.summarizeForCustomer.mockResolvedValue({
      contracts: [],
      selected: null,
    });

    await service.listAwaitingIntents('tok');
    expect(prisma.paymentIntent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 't-other',
          contract: { customerId: 'c-other' },
        }),
      }),
    );
  });

  it('uploadSlip stores object and calls payments.settleFromSlip', async () => {
    mockSessionForSlip();
    prisma.paymentIntent.findFirst.mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
    });
    slipStorage.putObject.mockResolvedValue(undefined);
    payments.settleFromSlip.mockResolvedValue({
      data: { status: 'SUCCEEDED', replay: false },
    });

    const file = Buffer.from('fake-jpeg');
    await service.uploadSlip({
      rawToken: 'tok',
      intentId: '11111111-1111-4111-8111-111111111111',
      file,
      mimeType: 'image/jpeg',
    });

    expect(slipStorage.putObject).toHaveBeenCalledWith(
      expect.stringContaining('t1/11111111-1111-4111-8111-111111111111/'),
      file,
      'image/jpeg',
    );
    expect(payments.settleFromSlip).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 't1',
        intentId: '11111111-1111-4111-8111-111111111111',
        mimeType: 'image/jpeg',
        byteSize: file.length,
        lineUserId: 'U1',
      }),
    );
  });

  it('uploadSlip rejects wrong customer intent', async () => {
    mockSessionForSlip();
    prisma.paymentIntent.findFirst.mockResolvedValue(null);

    await expect(
      service.uploadSlip({
        rawToken: 'tok',
        intentId: '11111111-1111-4111-8111-111111111111',
        file: Buffer.from('x'),
        mimeType: 'image/jpeg',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(payments.settleFromSlip).not.toHaveBeenCalled();
  });

  it('uploadSlip rejects non image or >5MB', async () => {
    mockSessionForSlip();

    await expect(
      service.uploadSlip({
        rawToken: 'tok',
        intentId: '11111111-1111-4111-8111-111111111111',
        file: Buffer.from('x'),
        mimeType: 'application/pdf',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.uploadSlip({
        rawToken: 'tok',
        intentId: '11111111-1111-4111-8111-111111111111',
        file: Buffer.alloc(5 * 1024 * 1024 + 1),
        mimeType: 'image/png',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('uploadSlip allowed when session already consumed', async () => {
    mockSessionForSlip({ consumedAt: new Date() });
    prisma.paymentIntent.findFirst.mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
    });
    slipStorage.putObject.mockResolvedValue(undefined);
    payments.settleFromSlip.mockResolvedValue({
      data: { status: 'SUCCEEDED', replay: false },
    });

    await expect(
      service.uploadSlip({
        rawToken: 'tok',
        intentId: '11111111-1111-4111-8111-111111111111',
        file: Buffer.from('jpeg'),
        mimeType: 'image/jpeg',
      }),
    ).resolves.toBeDefined();
  });
});
