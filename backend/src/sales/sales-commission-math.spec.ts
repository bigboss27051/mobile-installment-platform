import { Prisma } from '@prisma/client';
import { computeCommissionThb } from './sales-commission-math';

describe('computeCommissionThb', () => {
  it('computes percent of price with half-up 2dp', () => {
    expect(
      computeCommissionThb(
        new Prisma.Decimal('100.00'),
        new Prisma.Decimal('5'),
      ).toFixed(2),
    ).toBe('5.00');
    expect(
      computeCommissionThb(
        new Prisma.Decimal('8100.00'),
        new Prisma.Decimal('12.5'),
      ).toFixed(2),
    ).toBe('1012.50');
    // 10.00 * 12.35% = 1.235 → half-up 1.24
    expect(
      computeCommissionThb(
        new Prisma.Decimal('10.00'),
        new Prisma.Decimal('12.35'),
      ).toFixed(2),
    ).toBe('1.24');
  });
});
