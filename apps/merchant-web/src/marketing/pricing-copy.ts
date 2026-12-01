/**
 * Static landing pricing — keep aligned with
 * backend/src/mdm-credits/mdm-credit-packages.seed.ts (PKG_30/100/300/1000).
 */
export const CREDIT_UNIT_PRICE_THB = 270;

export type LandingCreditPack = {
  code: string;
  nameTh: string;
  baseCredits: number;
  bonusPercent: number;
  totalCredits: number;
  priceThb: string;
};

export const LANDING_CREDIT_PACKS: LandingCreditPack[] = [
  {
    code: 'PKG_30',
    nameTh: 'แพ็ก 30 เครดิต',
    baseCredits: 30,
    bonusPercent: 0,
    totalCredits: 30,
    priceThb: '8100.00',
  },
  {
    code: 'PKG_100',
    nameTh: 'แพ็ก 100 เครดิต (+12%)',
    baseCredits: 100,
    bonusPercent: 12,
    totalCredits: 112,
    priceThb: '27000.00',
  },
  {
    code: 'PKG_300',
    nameTh: 'แพ็ก 300 เครดิต (+13%)',
    baseCredits: 300,
    bonusPercent: 13,
    totalCredits: 339,
    priceThb: '81000.00',
  },
  {
    code: 'PKG_1000',
    nameTh: 'แพ็ก 1000 เครดิต (+16%)',
    baseCredits: 1000,
    bonusPercent: 16,
    totalCredits: 1160,
    priceThb: '270000.00',
  },
];
