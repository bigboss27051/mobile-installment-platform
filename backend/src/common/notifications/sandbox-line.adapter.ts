import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import {
  NotificationChannelPort,
  SendTextInput,
} from './notification-channel.port';
import {
  signLineWebhook,
  verifyLineWebhookSignature,
} from './line-webhook-signature';

export { signLineWebhook };

@Injectable()
export class SandboxLineAdapter implements NotificationChannelPort {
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
    void input;
    return { providerMessageId: `sandbox_line_${randomUUID()}` };
  }
}
