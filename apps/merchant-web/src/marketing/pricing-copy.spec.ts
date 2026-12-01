import { describe, expect, it } from 'vitest';
import { LANDING_CREDIT_PACKS, CREDIT_UNIT_PRICE_THB } from './pricing-copy';

describe('landing pricing copy', () => {
  it('exposes the four highlighted MDM credit packs from seed', () => {
    expect(LANDING_CREDIT_PACKS.map((pack) => pack.code)).toEqual([
      'PKG_30',
      'PKG_100',
      'PKG_300',
      'PKG_1000',
    ]);
  });

  it('keeps seed-aligned prices and totals', () => {
    expect(CREDIT_UNIT_PRICE_THB).toBe(270);
    expect(LANDING_CREDIT_PACKS).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'PKG_30',
          nameTh: 'แพ็ก 30 เครดิต',
          totalCredits: 30,
          priceThb: '8100.00',
        }),
        expect.objectContaining({
          code: 'PKG_100',
          nameTh: 'แพ็ก 100 เครดิต (+12%)',
          totalCredits: 112,
          priceThb: '27000.00',
        }),
        expect.objectContaining({
          code: 'PKG_300',
          totalCredits: 339,
          priceThb: '81000.00',
        }),
        expect.objectContaining({
          code: 'PKG_1000',
          totalCredits: 1160,
          priceThb: '270000.00',
        }),
      ]),
    );
  });
});
