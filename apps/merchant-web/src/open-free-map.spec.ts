import { describe, expect, it } from 'vitest';
import { freeMapUrl } from './open-free-map';

describe('freeMapUrl', () => {
  it('builds a Google Maps query URL without API key', () => {
    expect(freeMapUrl(13.7563, 100.5018)).toBe(
      'https://www.google.com/maps?q=13.7563,100.5018',
    );
  });
});
