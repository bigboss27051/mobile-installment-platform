import { BadRequestException } from '@nestjs/common';
import {
  IgnorableStripeEventError,
  StripePaymentAdapter,
} from './stripe-payment.adapter';

describe('StripePaymentAdapter', () => {
  const webhookSecret = 'whsec_test_secret';
  const billingEmail = 'lab@example.com';
  let create: jest.Mock;
  let confirm: jest.Mock;
  let retrieve: jest.Mock;
  let constructEvent: jest.Mock;
  let adapter: StripePaymentAdapter;

  let sessionsRetrieve: jest.Mock;

  beforeEach(() => {
    create = jest.fn();
    confirm = jest.fn();
    retrieve = jest.fn();
    sessionsRetrieve = jest.fn();
    constructEvent = jest.fn();
    const stripe = {
      paymentIntents: { create, confirm, retrieve },
      checkout: { sessions: { retrieve: sessionsRetrieve } },
      webhooks: { constructEvent },
    };
    adapter = new StripePaymentAdapter({
      stripe: stripe as never,
      webhookSecret,
      billingEmail,
    });
  });

  it('getPromptPayIntentStatus maps succeeded PI', async () => {
    retrieve.mockResolvedValue({
      id: 'pi_123',
      status: 'succeeded',
      amount: 810000,
      amount_received: 810000,
    });
    await expect(adapter.getPromptPayIntentStatus('pi_123')).resolves.toEqual({
      status: 'SUCCEEDED',
      amount: '8100.00',
    });
  });

  it('getPromptPayIntentStatus maps requires_action as awaiting', async () => {
    retrieve.mockResolvedValue({
      id: 'pi_123',
      status: 'requires_action',
      amount: 810000,
      amount_received: 0,
    });
    await expect(adapter.getPromptPayIntentStatus('pi_123')).resolves.toEqual({
      status: 'AWAITING_PROVIDER',
      amount: '8100.00',
    });
  });

  it('getPromptPayIntentStatus maps PromptPay attempt expired as FAILED', async () => {
    retrieve.mockResolvedValue({
      id: 'pi_expired',
      status: 'requires_payment_method',
      amount: 61833,
      amount_received: 0,
      last_payment_error: {
        code: 'payment_intent_payment_attempt_expired',
        message: 'The PromptPay payment attempt of this PaymentIntent has expired.',
      },
    });
    await expect(
      adapter.getPromptPayIntentStatus('pi_expired'),
    ).resolves.toEqual({
      status: 'FAILED',
      amount: '618.33',
    });
  });

  it('getPromptPayIntentStatus maps paid Checkout Session as SUCCEEDED', async () => {
    sessionsRetrieve.mockResolvedValue({
      id: 'cs_test_paid',
      amount_total: 10000,
      payment_status: 'paid',
      status: 'complete',
    });
    await expect(
      adapter.getPromptPayIntentStatus('cs_test_paid'),
    ).resolves.toEqual({
      status: 'SUCCEEDED',
      amount: '100.00',
    });
    expect(retrieve).not.toHaveBeenCalled();
  });

  it('getPromptPayIntentStatus maps open Checkout Session as awaiting', async () => {
    sessionsRetrieve.mockResolvedValue({
      id: 'cs_test_open',
      amount_total: 10000,
      payment_status: 'unpaid',
      status: 'open',
    });
    await expect(
      adapter.getPromptPayIntentStatus('cs_test_open'),
    ).resolves.toEqual({
      status: 'AWAITING_PROVIDER',
      amount: '100.00',
    });
  });

  it('creates and confirms PromptPay PI and returns QR payload', async () => {
    create.mockResolvedValue({ id: 'pi_123' });
    confirm.mockResolvedValue({
      id: 'pi_123',
      next_action: {
        promptpay_display_qr_code: {
          image_url_png: 'https://example.com/qr.png',
          image_url_svg: 'https://example.com/qr.svg',
          hosted_instructions_url: 'https://example.com/pay',
        },
      },
    });

    const result = await adapter.createPromptPayIntent({
      tenantId: 't1',
      intentId: 'intent-1',
      amount: '100.00',
      currency: 'THB',
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 10000,
        currency: 'thb',
        allowed_payment_method_types: ['promptpay'],
        metadata: expect.objectContaining({ mipIntentId: 'intent-1' }),
      }),
      expect.objectContaining({
        idempotencyKey: expect.stringContaining('intent-1'),
      }),
    );
    expect(result).toEqual({
      provider: 'stripe',
      providerRef: 'pi_123',
      qrPayload: {
        type: 'promptpay',
        provider: 'stripe',
        amount: '100.00',
        currency: 'THB',
        imageUrlPng: 'https://example.com/qr.png',
        imageUrlSvg: 'https://example.com/qr.svg',
        hostedInstructionsUrl: 'https://example.com/pay',
      },
    });
  });

  it('rejects amounts below 20.00 THB before calling Stripe', async () => {
    await expect(
      adapter.createPromptPayIntent({
        tenantId: 't1',
        intentId: 'intent-2',
        amount: '19.99',
        currency: 'THB',
      }),
    ).rejects.toThrow(/20/);
    expect(create).not.toHaveBeenCalled();
  });

  it('verifyWebhookSignature returns true when constructEvent succeeds', () => {
    constructEvent.mockReturnValue({ id: 'evt_1' });
    expect(
      adapter.verifyWebhookSignature(
        { 'stripe-signature': 'sig' },
        Buffer.from('{}'),
      ),
    ).toBe(true);
  });

  it('verifyWebhookSignature returns false when constructEvent throws', () => {
    constructEvent.mockImplementation(() => {
      throw new Error('bad sig');
    });
    expect(
      adapter.verifyWebhookSignature(
        { 'stripe-signature': 'sig' },
        Buffer.from('{}'),
      ),
    ).toBe(false);
  });

  it('parseWebhookEvent maps payment_intent.succeeded', () => {
    constructEvent.mockReturnValue({
      id: 'evt_ok',
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_123',
          amount: 10000,
          amount_received: 10000,
          currency: 'thb',
        },
      },
    });
    expect(
      adapter.verifyWebhookSignature(
        { 'stripe-signature': 'sig' },
        Buffer.from('{}'),
      ),
    ).toBe(true);
    expect(adapter.parseWebhookEvent(Buffer.from('{}'))).toEqual({
      providerEventId: 'evt_ok',
      providerRef: 'pi_123',
      amount: '100.00',
      status: 'SUCCEEDED',
    });
  });

  it('parseWebhookEvent maps payment_intent.payment_failed to FAILED', () => {
    constructEvent.mockReturnValue({
      id: 'evt_fail',
      type: 'payment_intent.payment_failed',
      data: { object: { id: 'pi_9', amount: 5000, currency: 'thb' } },
    });
    expect(
      adapter.verifyWebhookSignature(
        { 'stripe-signature': 'sig' },
        Buffer.from('{}'),
      ),
    ).toBe(true);
    expect(adapter.parseWebhookEvent(Buffer.from('{}'))).toEqual({
      providerEventId: 'evt_fail',
      providerRef: 'pi_9',
      amount: '50.00',
      status: 'FAILED',
    });
  });

  it('parseWebhookEvent throws IgnorableStripeEventError for other types', () => {
    constructEvent.mockReturnValue({
      id: 'evt_other',
      type: 'charge.updated',
      data: { object: {} },
    });
    expect(
      adapter.verifyWebhookSignature(
        { 'stripe-signature': 'sig' },
        Buffer.from('{}'),
      ),
    ).toBe(true);
    expect(() => adapter.parseWebhookEvent(Buffer.from('{}'))).toThrow(
      IgnorableStripeEventError,
    );
  });

  it('parseWebhookEvent without verify throws', () => {
    expect(() => adapter.parseWebhookEvent(Buffer.from('{}'))).toThrow(
      BadRequestException,
    );
  });

  describe('embedded checkout', () => {
    let sessionsCreate: jest.Mock;

    beforeEach(() => {
      sessionsCreate = jest.fn();
      const stripe = {
        paymentIntents: { create, confirm, retrieve },
        checkout: {
          sessions: { create: sessionsCreate, retrieve: sessionsRetrieve },
        },
        webhooks: { constructEvent },
      };
      adapter = new StripePaymentAdapter({
        stripe: stripe as never,
        webhookSecret,
        billingEmail,
      });
    });

    it('creates Checkout Session with fixed_by_ui params and returns client_secret', async () => {
      sessionsCreate.mockResolvedValue({
        id: 'cs_test_1',
        client_secret: 'cs_test_1_secret_abc',
      });

      const result = await adapter.createEmbeddedCheckoutSession({
        tenantId: 't1',
        intentId: 'intent-checkout-1',
        contractId: 'contract-1',
        contractNumber: 'C000001',
        amount: '100.00',
      });

      expect(sessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          ui_mode: 'form',
          mode: 'payment',
          billing_address_collection: 'auto',
          phone_number_collection: { enabled: false },
          automatic_tax: { enabled: false },
          submit_type: 'auto',
          tax_id_collection: { enabled: true, required: 'never' },
          saved_payment_method_options: { payment_method_save: 'enabled' },
          integration_identifier: 'custom_embedded_web_0001',
          line_items: [
            expect.objectContaining({
              quantity: 1,
              price_data: expect.objectContaining({
                currency: 'thb',
                unit_amount: 10000,
                product_data: expect.objectContaining({
                  name: expect.stringContaining('C000001'),
                }),
              }),
            }),
          ],
          metadata: expect.objectContaining({
            mipIntentId: 'intent-checkout-1',
            tenantId: 't1',
            contractId: 'contract-1',
          }),
        }),
        expect.objectContaining({
          idempotencyKey: expect.stringContaining('intent-checkout-1'),
        }),
      );
      expect(
        sessionsCreate.mock.calls[0][0].payment_method_collection,
      ).toBeUndefined();
      expect(result).toEqual({
        provider: 'stripe',
        providerRef: 'cs_test_1',
        clientSecret: 'cs_test_1_secret_abc',
      });
    });

    it('parses checkout.session.completed paid as SUCCEEDED', () => {
      constructEvent.mockReturnValue({
        id: 'evt_cs_1',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_1',
            amount_total: 10000,
            currency: 'thb',
            payment_status: 'paid',
          },
        },
      });
      expect(
        adapter.verifyWebhookSignature(
          { 'stripe-signature': 'sig' },
          Buffer.from('{}'),
        ),
      ).toBe(true);
      expect(adapter.parseWebhookEvent(Buffer.from('{}'))).toEqual({
        providerEventId: 'evt_cs_1',
        providerRef: 'cs_test_1',
        amount: '100.00',
        status: 'SUCCEEDED',
      });
    });

    it('parses checkout.session.completed unpaid as FAILED', () => {
      constructEvent.mockReturnValue({
        id: 'evt_cs_2',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_2',
            amount_total: 10000,
            currency: 'thb',
            payment_status: 'unpaid',
          },
        },
      });
      expect(
        adapter.verifyWebhookSignature(
          { 'stripe-signature': 'sig' },
          Buffer.from('{}'),
        ),
      ).toBe(true);
      expect(adapter.parseWebhookEvent(Buffer.from('{}'))).toEqual({
        providerEventId: 'evt_cs_2',
        providerRef: 'cs_test_2',
        amount: '100.00',
        status: 'FAILED',
      });
    });
  });
});
