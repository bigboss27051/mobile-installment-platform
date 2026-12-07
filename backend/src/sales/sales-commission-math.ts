import { Prisma } from '@prisma/client';

export function computeCommissionThb(
  priceThb: Prisma.Decimal,
  ratePercent: Prisma.Decimal,
): Prisma.Decimal {
  return priceThb
    .mul(ratePercent)
    .div(100)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}
