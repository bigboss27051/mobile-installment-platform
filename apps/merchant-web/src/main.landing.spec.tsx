import { describe, expect, it } from 'vitest';
import { resolvePublicMarketingPath } from './marketing/public-path';

describe('merchant-web first page', () => {
  it('treats / as the public landing entry', () => {
    expect(resolvePublicMarketingPath('/')).toBe('landing');
    expect(resolvePublicMarketingPath('')).toBe('landing');
  });
});
