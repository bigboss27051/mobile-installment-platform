import {
  NotificationChannelPort,
  SendTextInput,
} from './notification-channel.port';
import { verifyLineWebhookSignature } from './line-webhook-signature';

const LINE_PUSH_URL = 'https://api.line.me/v2/bot/message/push';
const LINE_TEXT_MAX = 5000;

type FetchLike = typeof fetch;

/** Not Nest-injectable: construct via factory (fetch is not a DI token). */
export class HttpLineAdapter implements NotificationChannelPort {
  constructor(private readonly fetchImpl: FetchLike = fetch) {}

  verifyWebhookSignature(
    headers: Record<string, string>,
    rawBody: Buffer,
    channelSecret: string,
  ): boolean {
    return verifyLineWebhookSignature(headers, rawBody, channelSecret);
  }

  async sendTextMessage(
    input: SendTextInput,
  ): Promise<{ providerMessageId: string }> {
    const text =
      input.text.length > LINE_TEXT_MAX
        ? input.text.slice(0, LINE_TEXT_MAX)
        : input.text;

    const response = await this.fetchImpl(LINE_PUSH_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: input.toLineUserId,
        messages: [{ type: 'text', text }],
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `LINE push failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`,
      );
    }

    const payload = (await response.json()) as {
      sentMessages?: Array<{ id?: string }>;
    };
    const providerMessageId = payload.sentMessages?.[0]?.id;
    if (!providerMessageId) {
      throw new Error('LINE push succeeded without sentMessages id.');
    }
    return { providerMessageId };
  }
}
