import { useEffect, useRef } from 'react';

const CHECKOUT_APPEARANCE = {
  theme: 'stripe',
  labels: 'auto',
  inputs: 'spaced',
  variables: {
    borderRadius: '4px',
    colorBackground: '#ffffff',
    colorDanger: '#df1b41',
    colorPrimary: '#0570de',
    colorSuccess: '#00c853',
    colorText: '#30313d',
    fontFamily: 'default',
    fontSizeBase: '16px',
    spacingUnit: '4px',
  },
} as const;

type StripeEmbeddedCheckoutProps = {
  publishableKey: string;
  clientSecret: string;
  onConfirmError: (message: string) => void;
};

export function StripeEmbeddedCheckout({
  publishableKey,
  clientSecret,
  onConfirmError,
}: StripeEmbeddedCheckoutProps) {
  const mountedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    mountedRef.current = false;

    void (async () => {
      const stripeFactory = window.Stripe;
      if (!stripeFactory) {
        onConfirmError('Stripe.js is not loaded.');
        return;
      }
      try {
        const stripe = stripeFactory(publishableKey);
        const checkout = stripe.initCheckoutFormSdk({
          clientSecret,
          appearance: CHECKOUT_APPEARANCE,
        });
        const form = checkout.createForm({ layout: 'expanded' });
        form.mount('#checkout-form');
        mountedRef.current = true;

        const loadActionsResult = await checkout.loadActions();
        if (cancelled) {
          return;
        }
        if (loadActionsResult.type !== 'success') {
          onConfirmError('Unable to load Stripe Checkout actions.');
          return;
        }
        form.on('confirm', async (event) => {
          try {
            await loadActionsResult.actions.confirm({ formConfirmEvent: event });
          } catch (error) {
            console.error('Payment confirmation error:', error);
            onConfirmError(
              error instanceof Error ? error.message : 'Payment confirmation failed.',
            );
          }
        });
      } catch (error) {
        if (!cancelled) {
          console.error('Stripe Checkout mount error:', error);
          onConfirmError(
            error instanceof Error ? error.message : 'Unable to mount card form.',
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [publishableKey, clientSecret, onConfirmError]);

  return <div id="checkout-form" />;
}

export function readStripePublishableKey(): string | undefined {
  const key = import.meta.env.VITE_STRIPE_PUBLIC_KEY as string | undefined;
  return key?.trim() || undefined;
}
