import {
  generateInviteCode,
  nextAgentNumber,
  nextWithdrawNumber,
} from './human-ids';

describe('sales human ids', () => {
  it('nextAgentNumber', () => {
    expect(nextAgentNumber(null)).toBe('SA000001');
    expect(nextAgentNumber(undefined)).toBe('SA000001');
    expect(nextAgentNumber('SA000001')).toBe('SA000002');
    expect(nextAgentNumber('SA000099')).toBe('SA000100');
  });

  it('nextWithdrawNumber', () => {
    expect(nextWithdrawNumber(null)).toBe('SW000001');
    expect(nextWithdrawNumber('SW000099')).toBe('SW000100');
  });

  it('generateInviteCode shape', () => {
    expect(generateInviteCode(() => 'AB12CD')).toBe('SALE-AB12CD');
    expect(generateInviteCode()).toMatch(/^SALE-[A-Z0-9]{6}$/);
  });
});
