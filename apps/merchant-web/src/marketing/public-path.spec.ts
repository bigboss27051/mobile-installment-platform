import { describe, expect, it } from 'vitest';
import { resolvePublicMarketingPath } from './public-path';

describe('resolvePublicMarketingPath', () => {
  it('maps marketing routes', () => {
    expect(resolvePublicMarketingPath('/')).toBe('landing');
    expect(resolvePublicMarketingPath('')).toBe('landing');
    expect(resolvePublicMarketingPath('/register')).toBe('register');
    expect(resolvePublicMarketingPath('/register/')).toBe('register');
    expect(resolvePublicMarketingPath('/login')).toBe('login');
    expect(resolvePublicMarketingPath('/privacy')).toBe('privacy');
    expect(resolvePublicMarketingPath('/sales/register')).toBe('salesRegister');
  });

  it('returns null for app or unknown paths', () => {
    expect(resolvePublicMarketingPath('/line-pay')).toBeNull();
    expect(resolvePublicMarketingPath('/contracts')).toBeNull();
    expect(resolvePublicMarketingPath('/foo')).toBeNull();
  });
});
