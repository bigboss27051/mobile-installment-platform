import { BadRequestException, ConflictException } from '@nestjs/common';
import { MdmCreditWalletTxnType } from '@prisma/client';
import { MdmCreditWalletService } from './mdm-credit-wallet.service';

type WalletRow = {
  tenantId: string;
  availableCredits: number;
  reservedCredits: number;
};

type TxnRow = {
  id: string;
  tenantId: string;
  type: MdmCreditWalletTxnType;
  availableDelta: number;
  reservedDelta: number;
  availableAfter: number;
  reservedAfter: number;
  reason: string | null;
  displayRef: string | null;
  purchaseId: string | null;
  enrollmentSessionId: string | null;
  deviceId: string | null;
  contractId: string | null;
  createdByUserId: string | null;
};

function createPrismaHarness() {
  const wallets = new Map<string, WalletRow>();
  const txns: TxnRow[] = [];
  let txnSeq = 0;

  const tx = {
    $queryRaw: jest.fn(async () => [{ '?column?': 1 }]),
    tenantMdmCreditWallet: {
      findUnique: jest.fn(
        async ({ where }: { where: { tenantId: string } }) => {
          return wallets.get(where.tenantId) ?? null;
        },
      ),
      upsert: jest.fn(
        async ({
          where,
          create,
        }: {
          where: { tenantId: string };
          create: WalletRow;
        }) => {
          const existing = wallets.get(where.tenantId);
          if (existing) return existing;
          wallets.set(where.tenantId, { ...create });
          return wallets.get(where.tenantId)!;
        },
      ),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { tenantId: string };
          data: Partial<WalletRow>;
        }) => {
          const row = wallets.get(where.tenantId);
          if (!row) throw new Error('wallet missing');
          Object.assign(row, data);
          return row;
        },
      ),
    },
    mdmCreditWalletTxn: {
      findFirst: jest.fn(
        async ({
          where,
        }: {
          where: {
            tenantId?: string;
            enrollmentSessionId?: string;
            type?: MdmCreditWalletTxnType;
          };
        }) => {
          return (
            txns.find(
              (t) =>
                (where.tenantId == null || t.tenantId === where.tenantId) &&
                (where.enrollmentSessionId == null ||
                  t.enrollmentSessionId === where.enrollmentSessionId) &&
                (where.type == null || t.type === where.type),
            ) ?? null
          );
        },
      ),
      create: jest.fn(async ({ data }: { data: Omit<TxnRow, 'id'> }) => {
        const row: TxnRow = { id: `txn-${++txnSeq}`, ...data };
        txns.push(row);
        return row;
      }),
    },
  };

  const prisma = {
    tenantMdmCreditWallet: {
      findUnique: tx.tenantMdmCreditWallet.findUnique,
      upsert: tx.tenantMdmCreditWallet.upsert,
    },
    $transaction: jest.fn(async (fn: (inner: typeof tx) => Promise<unknown>) =>
      fn(tx),
    ),
    __wallets: wallets,
    __txns: txns,
    __tx: tx,
  };

  return prisma;
}

describe('MdmCreditWalletService', () => {
  let prisma: ReturnType<typeof createPrismaHarness>;
  let service: MdmCreditWalletService;

  beforeEach(() => {
    prisma = createPrismaHarness();
    service = new MdmCreditWalletService(prisma as never);
  });

  it('ensureWallet creates a zero balance row', async () => {
    const wallet = await service.ensureWallet('tenant-a');
    expect(wallet).toEqual(
      expect.objectContaining({
        tenantId: 'tenant-a',
        availableCredits: 0,
        reservedCredits: 0,
      }),
    );
  });

  it('reserve decrements available and increments reserved', async () => {
    prisma.__wallets.set('tenant-a', {
      tenantId: 'tenant-a',
      availableCredits: 2,
      reservedCredits: 0,
    });

    const result = await service.reserve({
      tenantId: 'tenant-a',
      enrollmentSessionId: 'session-1',
      displayRef: 'C000001',
      createdByUserId: 'user-1',
    });

    expect(result.availableCredits).toBe(1);
    expect(result.reservedCredits).toBe(1);
    expect(prisma.__txns[0].type).toBe(MdmCreditWalletTxnType.RESERVE);
  });

  it('reserve throws MDM_CREDITS_REQUIRED when available is 0', async () => {
    prisma.__wallets.set('tenant-a', {
      tenantId: 'tenant-a',
      availableCredits: 0,
      reservedCredits: 0,
    });

    await expect(
      service.reserve({
        tenantId: 'tenant-a',
        enrollmentSessionId: 'session-1',
        displayRef: 'C000001',
      }),
    ).rejects.toThrow('MDM_CREDITS_REQUIRED');
  });

  it('second reserve for same session is idempotent', async () => {
    prisma.__wallets.set('tenant-a', {
      tenantId: 'tenant-a',
      availableCredits: 1,
      reservedCredits: 0,
    });

    await service.reserve({
      tenantId: 'tenant-a',
      enrollmentSessionId: 'session-1',
      displayRef: 'C000001',
    });
    const again = await service.reserve({
      tenantId: 'tenant-a',
      enrollmentSessionId: 'session-1',
      displayRef: 'C000001',
    });

    expect(again.availableCredits).toBe(0);
    expect(again.reservedCredits).toBe(1);
    expect(prisma.__txns.filter((t) => t.type === 'RESERVE')).toHaveLength(1);
  });

  it('commit moves reserved to spent', async () => {
    prisma.__wallets.set('tenant-a', {
      tenantId: 'tenant-a',
      availableCredits: 0,
      reservedCredits: 1,
    });
    prisma.__txns.push({
      id: 'txn-r',
      tenantId: 'tenant-a',
      type: MdmCreditWalletTxnType.RESERVE,
      availableDelta: -1,
      reservedDelta: 1,
      availableAfter: 0,
      reservedAfter: 1,
      reason: null,
      displayRef: 'C000001',
      purchaseId: null,
      enrollmentSessionId: 'session-1',
      deviceId: null,
      contractId: null,
      createdByUserId: null,
    });

    const result = await service.commit({
      tenantId: 'tenant-a',
      enrollmentSessionId: 'session-1',
      deviceId: 'device-1',
      contractId: 'contract-1',
      displayRef: 'C000001',
    });

    expect(result.availableCredits).toBe(0);
    expect(result.reservedCredits).toBe(0);
    expect(
      prisma.__txns.some((t) => t.type === MdmCreditWalletTxnType.COMMIT),
    ).toBe(true);
  });

  it('release returns reserved to available', async () => {
    prisma.__wallets.set('tenant-a', {
      tenantId: 'tenant-a',
      availableCredits: 0,
      reservedCredits: 1,
    });
    prisma.__txns.push({
      id: 'txn-r',
      tenantId: 'tenant-a',
      type: MdmCreditWalletTxnType.RESERVE,
      availableDelta: -1,
      reservedDelta: 1,
      availableAfter: 0,
      reservedAfter: 1,
      reason: null,
      displayRef: 'C000001',
      purchaseId: null,
      enrollmentSessionId: 'session-1',
      deviceId: null,
      contractId: null,
      createdByUserId: null,
    });

    const result = await service.release({
      tenantId: 'tenant-a',
      enrollmentSessionId: 'session-1',
      displayRef: 'C000001',
    });

    expect(result.availableCredits).toBe(1);
    expect(result.reservedCredits).toBe(0);
  });

  it('adjust requires reason and never goes negative', async () => {
    prisma.__wallets.set('tenant-a', {
      tenantId: 'tenant-a',
      availableCredits: 2,
      reservedCredits: 0,
    });

    await expect(
      service.adjust({
        tenantId: 'tenant-a',
        delta: 5,
        reason: '',
        createdByUserId: 'admin-1',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.adjust({
        tenantId: 'tenant-a',
        delta: -5,
        reason: 'fix',
        createdByUserId: 'admin-1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    const ok = await service.adjust({
      tenantId: 'tenant-a',
      delta: 3,
      reason: 'pilot top-up',
      createdByUserId: 'admin-1',
    });
    expect(ok.availableCredits).toBe(5);
  });

  it('does not mutate another tenant wallet', async () => {
    prisma.__wallets.set('tenant-a', {
      tenantId: 'tenant-a',
      availableCredits: 1,
      reservedCredits: 0,
    });
    prisma.__wallets.set('tenant-b', {
      tenantId: 'tenant-b',
      availableCredits: 9,
      reservedCredits: 0,
    });

    await service.reserve({
      tenantId: 'tenant-a',
      enrollmentSessionId: 'session-a',
      displayRef: 'C000001',
    });

    expect(prisma.__wallets.get('tenant-b')).toEqual({
      tenantId: 'tenant-b',
      availableCredits: 9,
      reservedCredits: 0,
    });
  });
});
