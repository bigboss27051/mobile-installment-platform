import { describe, expect, it } from 'vitest';
import { t } from './i18n';

describe('contract collect rails copy', () => {
  it('exposes Stripe and Direct QR rail labels in TH and EN', () => {
    expect(t('contracts.railStripe', 'th')).toContain('Stripe');
    expect(t('contracts.railDirectQr', 'th')).toContain('QR');
    expect(t('contracts.stripeAutoHint', 'th')).toContain('LINE');
    expect(t('contracts.confirmDirectPromptPay', 'th')).toBeTruthy();

    expect(t('contracts.railStripe', 'en')).toContain('Stripe');
    expect(t('contracts.railDirectQr', 'en')).toContain('Shop QR');
    expect(t('contracts.stripeAwaiting', 'en')).toContain('Waiting');
    expect(t('contracts.refreshSchedule', 'th')).toContain('รีเฟรช');
    expect(t('contracts.autoCollected', 'th')).toContain('อัตโนมัติ');
    expect(t('contracts.collectMore', 'th')).toBe('รับเพิ่ม');
  });
});
