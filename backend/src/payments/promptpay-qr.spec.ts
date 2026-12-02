import { buildPromptPayEmvPayload } from './promptpay-qr';

describe('buildPromptPayEmvPayload', () => {
  it('builds a fixed-amount PromptPay EMV payload for a Thai mobile', () => {
    const payload = buildPromptPayEmvPayload('0812345678', '100.00');
    expect(payload.startsWith('000201')).toBe(true);
    expect(payload).toContain('010212');
    expect(payload).toContain('A000000677010111');
    expect(payload).toContain('0066812345678');
    expect(payload).toContain('5303764');
    expect(payload).toContain('5406100.00');
    expect(payload).toContain('5802TH');
    expect(payload).toMatch(/6304[0-9A-F]{4}$/);
  });

  it('is stable for the same mobile and amount (golden)', () => {
    expect(buildPromptPayEmvPayload('0812345678', '100.00')).toBe(
      '00020101021229370016A0000006770101110113006681234567853037645406100.005802TH6304F142',
    );
  });

  it('rejects non-positive amounts', () => {
    expect(() => buildPromptPayEmvPayload('0812345678', '0.00')).toThrow(
      /amount/i,
    );
    expect(() => buildPromptPayEmvPayload('0812345678', '-1.00')).toThrow(
      /amount/i,
    );
  });

  it('rejects invalid mobile', () => {
    expect(() => buildPromptPayEmvPayload('812345678', '10.00')).toThrow(
      /mobile/i,
    );
  });
});
