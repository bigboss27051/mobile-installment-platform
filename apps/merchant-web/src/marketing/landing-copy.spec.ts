import { describe, expect, it } from 'vitest';
import { DAY_TIMELINE, LANDING_FAQ, LOCK_HIGHLIGHTS, QUICK_SUMMARY } from './landing-copy';

describe('landing copy', () => {
  it('keeps core section content for marketing page', () => {
    expect(QUICK_SUMMARY.length).toBeGreaterThanOrEqual(4);
    expect(DAY_TIMELINE).toHaveLength(4);
    expect(LOCK_HIGHLIGHTS).toHaveLength(3);
    expect(LANDING_FAQ.length).toBeGreaterThanOrEqual(6);
  });
});