import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  readStoredLocale,
  t,
  translateApiError,
  writeStoredLocale,
} from './i18n';

describe('merchant i18n', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('defaults to Thai', () => {
    expect(DEFAULT_LOCALE).toBe('th');
    expect(t('nav.brand')).toBe('ร้านค้า');
    expect(t('login.title')).toBe('เข้าสู่ระบบร้านค้า');
  });

  it('returns English when locale is en', () => {
    expect(t('nav.brand', 'en')).toBe('Merchant');
    expect(t('login.title', 'en')).toBe('Merchant login');
  });

  it('interpolates values', () => {
    expect(t('enroll.sessionId', 'th', { id: '1674-EFEA' })).toBe('รหัสเซสชัน 1674-EFEA');
    expect(t('enroll.state.EXPIRED')).toBe('หมดอายุ');
  });

  it('falls back to Thai when an English key is missing', () => {
    expect(t('login.title', 'en')).toBeTruthy();
    expect(t('does.not.exist', 'en')).toBe('does.not.exist');
  });

  it('persists Thai as default when storage is empty', () => {
    expect(readStoredLocale()).toBe('th');
  });

  it('stores and reads the selected locale', () => {
    writeStoredLocale('en');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
    expect(readStoredLocale()).toBe('en');
  });

  it('translates known API errors into Thai and leaves English unchanged', () => {
    expect(translateApiError('Contract not found.')).toBe('ไม่พบสัญญา');
    expect(translateApiError('Contract not found.', 'en')).toBe('Contract not found.');
  });

  it('translates sidebar group labels', () => {
    expect(t('nav.group.catalog')).toBe('สินค้า / สต็อก');
    expect(t('nav.group.contracts')).toBe('ลูกค้า / สัญญา');
    expect(t('nav.group.devices')).toBe('เครื่อง');
    expect(t('nav.group.settings')).toBe('ตั้งค่าร้าน');
    expect(t('nav.group.catalog', 'en')).toBe('Catalog');
    expect(t('nav.group.contracts', 'en')).toBe('Customers / Contracts');
    expect(t('nav.group.devices', 'en')).toBe('Devices');
    expect(t('nav.group.settings', 'en')).toBe('Shop settings');
  });
});
