import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MdmCreditCatalogService } from './mdm-credit-catalog.service';
import { MDM_CREDIT_PACKAGE_SEEDS } from './mdm-credit-packages.seed';

describe('MdmCreditCatalogService', () => {
  const packages = new Map<
    string,
    {
      id: string;
      code: string;
      nameTh: string;
      baseCredits: number;
      bonusPercent: number;
      totalCredits: number;
      priceThb: Prisma.Decimal;
      active: boolean;
      sortOrder: number;
    }
  >();

  const prisma = {
    mdmCreditPackage: {
      upsert: jest.fn(
        async ({
          where,
          create,
        }: {
          where: { code: string };
          create: {
            code: string;
            nameTh: string;
            baseCredits: number;
            bonusPercent: number;
            totalCredits: number;
            priceThb: Prisma.Decimal;
            active: boolean;
            sortOrder: number;
          };
        }) => {
          const existing = [...packages.values()].find(
            (p) => p.code === where.code,
          );
          if (existing) return existing;
          const row = { id: `id-${create.code}`, ...create };
          packages.set(row.id, row);
          return row;
        },
      ),
      findMany: jest.fn(
        async ({
          where,
          orderBy,
        }: {
          where?: { active?: boolean };
          orderBy: { sortOrder: 'asc' };
        }) => {
          let rows = [...packages.values()];
          if (where?.active !== undefined) {
            rows = rows.filter((r) => r.active === where.active);
          }
          return rows.sort((a, b) => a.sortOrder - b.sortOrder);
        },
      ),
      findFirst: jest.fn(
        async ({ where }: { where: { id: string; active?: boolean } }) => {
          const row = packages.get(where.id);
          if (!row) return null;
          if (where.active !== undefined && row.active !== where.active) {
            return null;
          }
          return row;
        },
      ),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
        return packages.get(where.id) ?? null;
      }),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const row = packages.get(where.id);
          if (!row) throw new Error('missing');
          Object.assign(row, data);
          return row;
        },
      ),
    },
  };

  const service = new MdmCreditCatalogService(prisma as never);

  beforeEach(() => {
    packages.clear();
    jest.clearAllMocks();
  });

  it('seeds eight packages idempotently', async () => {
    await service.ensureSeedPackages();
    await service.ensureSeedPackages();
    expect(packages.size).toBe(MDM_CREDIT_PACKAGE_SEEDS.length);
    expect(prisma.mdmCreditPackage.upsert).toHaveBeenCalledTimes(
      MDM_CREDIT_PACKAGE_SEEDS.length * 2,
    );
  });

  it('ignores unique races when concurrent boots seed the same code', async () => {
    prisma.mdmCreditPackage.upsert.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['code'] },
      }),
    );
    prisma.mdmCreditPackage.upsert.mockImplementation(
      async ({
        where,
        create,
      }: {
        where: { code: string };
        create: {
          code: string;
          nameTh: string;
          baseCredits: number;
          bonusPercent: number;
          totalCredits: number;
          priceThb: Prisma.Decimal;
          active: boolean;
          sortOrder: number;
        };
      }) => {
        const existing = [...packages.values()].find(
          (p) => p.code === where.code,
        );
        if (existing) return existing;
        const row = { id: `id-${create.code}`, ...create };
        packages.set(row.id, row);
        return row;
      },
    );

    await expect(service.ensureSeedPackages()).resolves.toBeUndefined();
    expect(packages.size).toBe(MDM_CREDIT_PACKAGE_SEEDS.length - 1);
  });

  it('lists active packages ordered by sortOrder', async () => {
    await service.ensureSeedPackages();
    const inactive = [...packages.values()].find((p) => p.code === 'PKG_50')!;
    inactive.active = false;

    const listed = await service.list();
    expect(listed.every((p) => p.active)).toBe(true);
    expect(listed[0].code).toBe('PKG_30');
    expect(listed.map((p) => p.code)).not.toContain('PKG_50');
    expect(listed.map((p) => p.totalCredits)).toContain(30);
  });

  it('updates priceThb for super-admin catalog manage', async () => {
    await service.ensureSeedPackages();
    const pkg = [...packages.values()].find((p) => p.code === 'PKG_30')!;
    const updated = await service.update(pkg.id, { priceThb: '8200.00' });
    expect(updated.priceThb).toBe('8200.00');
  });

  it('throws when package missing', async () => {
    await expect(
      service.update('missing', { active: false }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
