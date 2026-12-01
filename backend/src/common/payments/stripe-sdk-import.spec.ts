import Stripe from 'stripe';

/**
 * Guards CJS interop for `stripe` (v23+ exports the constructor as module.exports).
 * Without esModuleInterop, `import Stripe from 'stripe'` emits `stripe_1.default`
 * and production boot fails with "is not a constructor".
 */
describe('stripe SDK default import', () => {
  it('constructs a Stripe client from the default export', () => {
    const stripe = new Stripe('sk_test_interop_probe', {
      apiVersion: '2026-03-25.dahlia' as Stripe.LatestApiVersion,
    });
    expect(stripe).toBeDefined();
    expect(typeof stripe.checkout.sessions.create).toBe('function');
  });
});
