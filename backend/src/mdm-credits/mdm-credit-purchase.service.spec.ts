import {
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MdmCreditPurchaseStatus, PlatformRole } from '@prisma/client';
import { MdmCreditPurchaseService } from './mdm-credit-purchase.service';

describe('MdmCreditPurchaseService', () => {
  const purchases: Array<Record<string, unknown>> = [];
  const moneyLedger: unknown[] = [];
  let grantCalls: unknown[] = [];

  const gateway = {
    createPromptPayIntent: jest.fn(async ({ intentId, amount }) => ({
      provider: 'sandbox' as const,
      providerRef: `sandbox_${intentId}`,
      qrPayload: { type: 'promptpay', amount },
    })),
    getPromptPayIntentStatus: jest.fn(
      async (): Promise<{
        status: 'AWAITING_PROVIDER' | 'SUCCEEDED' | 'FAILED';
        amount: string;
      }> => ({
        status: 'AWAITING_PROVIDER',
        amount: '8100.00',
      }),
    ),
  };

  const catalog = {
    getActiveById: jest.fn(async () => ({
      id: 'pkg-30',
      code: 'PKG_30',
      nameTh: 'แพ็ก 30 เครดิต',
      baseCredits: 30,
      bonusPercent: 0,
      totalCredits: 30,
      priceThb: '8100.00',
      active: true,
      sortOrder: 10,
    })),
  };

  const wallet = {
    getWallet: jest.fn(async () => ({
      tenantId: 'tenant-a',
      availableCredits: 0,
      reservedCredits: 0,
    })),
    grantPurchase: jest.fn(async (input) => {
      grantCalls.push(input);
      return {
        tenantId: input.tenantId,
        availableCredits: input.credits,
        reservedCredits: 0,
      };
    }),
  };

  const prisma: Record<string, any> = {
    mdmCreditPurchase: {
      findUnique: jest.fn(async ({ where }) => {
        const key = where.tenantId_idempotencyKey;
        return (
          purchases.find(
            (p) =>
              p.tenantId === key.tenantId &&
              p.idempotencyKey === key.idempotencyKey,
          ) ?? null
        );
      }),
      findFirst: jest.fn(async ({ where }) => {
        return (
          purchases.find((p) => {
            if (where.tenantId && p.tenantId !== where.tenantId) return false;
            if (where.status && p.status !== where.status) return false;
            if (where.providerRef && p.providerRef !== where.providerRef)
              return false;
            if (where.id && p.id !== where.id) return false;
            return true;
          }) ?? null
        );
      }),
      findMany: jest.fn(async () => []),
      create: jest.fn(async ({ data }) => {
        const row = { ...data, createdAt: new Date() };
        purchases.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }) => {
        const row = purchases.find((p) => p.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    mdmCreditWalletTxn: {
      findMany: jest.fn(async () => []),
    },
    mdmCreditMoneyLedgerEntry: {
      createMany: jest.fn(async ({ data }) => {
        moneyLedger.push(...data);
        return { count: data.length };
      }),
    },
    $transaction: jest.fn(async (fn) => fn(prisma)),
  };

  const salesCommissions = {
    accrueForPurchase: jest.fn(async () => ({
      accrued: false,
      commissionThb: null,
    })),
  };

  const service = new MdmCreditPurchaseService(
    prisma as never,
    catalog as never,
    wallet as never,
    gateway as never,
    salesCommissions as never,
  );

  const owner = {
    tenantId: 'tenant-a',
    userId: 'user-1',
    role: PlatformRole.MERCHANT_OWNER,
  };

  beforeEach(() => {
    purchases.length = 0;
    moneyLedger.length = 0;
    grantCalls = [];
    jest.clearAllMocks();
  });

  it('creates purchase with snapshot and PromptPay QR', async () => {
    const view = await service.createPurchase(owner, 'pkg-30', 'idem-1');
    expect(view.packageCode).toBe('PKG_30');
    expect(view.priceThb).toBe('8100.00');
    expect(view.totalCredits).toBe(30);
    expect(view.status).toBe(MdmCreditPurchaseStatus.AWAITING_PROVIDER);
    expect(view.providerRef).toMatch(/^sandbox_/);
    expect(gateway.createPromptPayIntent).toHaveBeenCalled();
  });

  it('rejects second pending purchase', async () => {
    await service.createPurchase(owner, 'pkg-30', 'idem-1');
    await expect(
      service.createPurchase(owner, 'pkg-30', 'idem-2'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects staff purchase', async () => {
    await expect(
      service.createPurchase(
        {
          tenantId: 'tenant-a',
          userId: 'staff-1',
          role: PlatformRole.MERCHANT_STAFF,
        },
        'pkg-30',
        'idem-1',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('settles webhook once and grants credits', async () => {
    const created = await service.createPurchase(owner, 'pkg-30', 'idem-1');
    const event = {
      providerEventId: 'evt-1',
      providerRef: created.providerRef!,
      amount: '8100.00',
      status: 'SUCCEEDED' as const,
    };

    const first = await service.trySettleFromWebhook(event);
    expect(first?.replay).toBe(false);
    expect(grantCalls).toHaveLength(1);
    expect(moneyLedger).toHaveLength(2);

    const second = await service.trySettleFromWebhook(event);
    expect(second?.replay).toBe(true);
    expect(grantCalls).toHaveLength(1);
  });

  it('getPending reconciles succeeded provider intent and clears pending', async () => {
    const created = await service.createPurchase(owner, 'pkg-30', 'idem-1');
    gateway.getPromptPayIntentStatus.mockResolvedValueOnce({
      status: 'SUCCEEDED',
      amount: '8100.00',
    });

    const pending = await service.getPending(owner);
    expect(pending).toBeNull();
    expect(grantCalls).toHaveLength(1);
    expect(grantCalls[0]).toEqual(
      expect.objectContaining({
        purchaseId: created.id,
        credits: 30,
      }),
    );
    expect(purchases.find((p) => p.id === created.id)?.status).toBe(
      MdmCreditPurchaseStatus.SUCCEEDED,
    );
  });

  it('accepts webhook replay after reconcile settled with a different event id', async () => {
    const created = await service.createPurchase(owner, 'pkg-30', 'idem-1');
    gateway.getPromptPayIntentStatus.mockResolvedValueOnce({
      status: 'SUCCEEDED',
      amount: '8100.00',
    });
    await service.getPending(owner);
    expect(grantCalls).toHaveLength(1);

    const lateWebhook = await service.trySettleFromWebhook({
      providerEventId: 'evt-stripe-late',
      providerRef: created.providerRef!,
      amount: '8100.00',
      status: 'SUCCEEDED',
    });
    expect(lateWebhook?.replay).toBe(true);
    expect(grantCalls).toHaveLength(1);
  });

  it('keeps snapshot amount when catalog price would differ', async () => {
    const created = await service.createPurchase(owner, 'pkg-30', 'idem-1');
    catalog.getActiveById.mockResolvedValueOnce({
      id: 'pkg-30',
      code: 'PKG_30',
      nameTh: 'แพ็ก 30 เครดิต',
      baseCredits: 30,
      bonusPercent: 0,
      totalCredits: 30,
      priceThb: '99999.00',
      active: true,
      sortOrder: 10,
    });

    await expect(
      service.trySettleFromWebhook({
        providerEventId: 'evt-2',
        providerRef: created.providerRef!,
        amount: '99999.00',
        status: 'SUCCEEDED',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    await service.trySettleFromWebhook({
      providerEventId: 'evt-3',
      providerRef: created.providerRef!,
      amount: '8100.00',
      status: 'SUCCEEDED',
    });
    expect(grantCalls[0]).toEqual(expect.objectContaining({ credits: 30 }));
  });
});
