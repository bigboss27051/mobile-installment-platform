import { Prisma } from '@prisma/client';

export const MDM_CREDIT_PACKAGE_SEEDS: Array<{
  code: string;
  nameTh: string;
  baseCredits: number;
  bonusPercent: number;
  totalCredits: number;
  priceThb: string;
  sortOrder: number;
}> = [
  {
    code: 'PKG_30',
    nameTh: 'แพ็ก 30 เครดิต',
    baseCredits: 30,
    bonusPercent: 0,
    totalCredits: 30,
    priceThb: '8100.00',
    sortOrder: 10,
  },
  {
    code: 'PKG_50',
    nameTh: 'แพ็ก 50 เครดิต (+2%)',
    baseCredits: 50,
    bonusPercent: 2,
    totalCredits: 51,
    priceThb: '13500.00',
    sortOrder: 20,
  },
  {
    code: 'PKG_80',
    nameTh: 'แพ็ก 80 เครดิต (+5%)',
    baseCredits: 80,
    bonusPercent: 5,
    totalCredits: 84,
    priceThb: '21600.00',
    sortOrder: 30,
  },
  {
    code: 'PKG_100',
    nameTh: 'แพ็ก 100 เครดิต (+12%)',
    baseCredits: 100,
    bonusPercent: 12,
    totalCredits: 112,
    priceThb: '27000.00',
    sortOrder: 40,
  },
  {
    code: 'PKG_300',
    nameTh: 'แพ็ก 300 เครดิต (+13%)',
    baseCredits: 300,
    bonusPercent: 13,
    totalCredits: 339,
    priceThb: '81000.00',
    sortOrder: 50,
  },
  {
    code: 'PKG_500',
    nameTh: 'แพ็ก 500 เครดิต (+14%)',
    baseCredits: 500,
    bonusPercent: 14,
    totalCredits: 570,
    priceThb: '135000.00',
    sortOrder: 60,
  },
  {
    code: 'PKG_700',
    nameTh: 'แพ็ก 700 เครดิต (+15%)',
    baseCredits: 700,
    bonusPercent: 15,
    totalCredits: 805,
    priceThb: '189000.00',
    sortOrder: 70,
  },
  {
    code: 'PKG_1000',
    nameTh: 'แพ็ก 1000 เครดิต (+16%)',
    baseCredits: 1000,
    bonusPercent: 16,
    totalCredits: 1160,
    priceThb: '270000.00',
    sortOrder: 80,
  },
];

export function seedPackageCreateInput(
  seed: (typeof MDM_CREDIT_PACKAGE_SEEDS)[number],
) {
  return {
    code: seed.code,
    nameTh: seed.nameTh,
    baseCredits: seed.baseCredits,
    bonusPercent: seed.bonusPercent,
    totalCredits: seed.totalCredits,
    priceThb: new Prisma.Decimal(seed.priceThb),
    active: true,
    sortOrder: seed.sortOrder,
  };
}
