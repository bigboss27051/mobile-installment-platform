import {
  GoneException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { LineCredentialsCrypto } from '../common/notifications/line-credentials-crypto';
import { LinePaySessionService } from './line-pay-session.service';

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
  };
  const installmentQuery = {
    summarizeForCustomer: jest.fn(),
  };
  const payments = {
    createIntent: jest.fn(),
    findIntentByIdempotencyKey: jest.fn(),
  };

  const service = new LinePaySessionService(
    prisma as never,
    crypto,
    installmentQuery as never,
    payments as never,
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
    expect(result.payUrl.startsWith('https://dev.mb-pay.net/line-pay?session=')).toBe(
      true,
    );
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
});
