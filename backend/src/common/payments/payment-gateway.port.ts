export interface CreatePromptPayIntentInput {
  tenantId: string;
  intentId: string;
  amount: string;
  currency: 'THB';
}

export interface PromptPayIntentResult {
  provider: 'sandbox' | 'stripe';
  providerRef: string;
  qrPayload: Record<string, unknown>;
}

export interface ParsedWebhookEvent {
  providerEventId: string;
  providerRef: string;
  amount: string;
  status: 'SUCCEEDED' | 'FAILED';
}

export type PromptPayIntentLiveStatus = {
  status: 'AWAITING_PROVIDER' | 'SUCCEEDED' | 'FAILED';
  amount: string;
};

export interface PaymentGatewayPort {
  createPromptPayIntent(
    input: CreatePromptPayIntentInput,
  ): Promise<PromptPayIntentResult>;

  /** Best-effort live status for webhook-gap reconcile (e.g. Stripe PI retrieve). */
  getPromptPayIntentStatus(
    providerRef: string,
  ): Promise<PromptPayIntentLiveStatus>;

  verifyWebhookSignature(
    headers: Record<string, string>,
    rawBody: Buffer,
  ): boolean;

  parseWebhookEvent(rawBody: Buffer): ParsedWebhookEvent;
}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');
