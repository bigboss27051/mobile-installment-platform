import { describe, expect, it } from 'vitest';
import { buildBranchCode } from './branch-code';

describe('buildBranchCode', () => {
  it('slugifies latin branch names and appends a suffix', () => {
    expect(buildBranchCode('Main Branch', 'ab12')).toBe('main-branch-ab12');
  });

  it('falls back to br when the name has no latin/digit characters', () => {
    expect(buildBranchCode('สาขาหลัก', 'zz9')).toBe('br-zz9');
  });

  it('always returns at least 2 characters', () => {
    expect(buildBranchCode('A', 'x').length).toBeGreaterThanOrEqual(2);
    expect(buildBranchCode('', 'ok')).toMatch(/^br-ok$/);
  });

  it('keeps the result within a compact code length', () => {
    const long = 'A'.repeat(80) + ' Branch Office Downtown';
    expect(buildBranchCode(long, 'suf1').length).toBeLessThanOrEqual(24);
  });
});
