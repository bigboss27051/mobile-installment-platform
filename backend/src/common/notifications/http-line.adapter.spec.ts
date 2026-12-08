import { HttpLineAdapter } from './http-line.adapter';
import { signLineWebhook } from './line-webhook-signature';

describe('HttpLineAdapter', () => {
  const secret = 'channel-secret-test';

  it('accepts valid x-line-signature', () => {
    const adapter = new HttpLineAdapter();
    const body = Buffer.from('{"events":[]}');
    const sig = signLineWebhook(body, secret);
    expect(
      adapter.verifyWebhookSignature({ 'x-line-signature': sig }, body, secret),
    ).toBe(true);
  });

  it('rejects invalid signature', () => {
    const adapter = new HttpLineAdapter();
    const body = Buffer.from('{"events":[]}');
    expect(
      adapter.verifyWebhookSignature(
        { 'x-line-signature': 'nope' },
        body,
        secret,
      ),
    ).toBe(false);
  });

  it('sendTextMessage POSTs push and returns provider message id', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ sentMessages: [{ id: 'mid_abc' }] }),
      text: async () => '',
    });
    const adapter = new HttpLineAdapter(fetchMock as unknown as typeof fetch);

    const result = await adapter.sendTextMessage({
      accessToken: 'tok_live',
      toLineUserId: 'Uuser1',
      text: 'ยอดคงเหลือ 100',
    });

    expect(result.providerMessageId).toBe('mid_abc');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.line.me/v2/bot/message/push',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer tok_live',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: 'Uuser1',
          messages: [{ type: 'text', text: 'ยอดคงเหลือ 100' }],
        }),
      }),
    );
  });

  it('sendTextMessage throws when LINE API returns error', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({}),
      text: async () => 'Unauthorized',
    });
    const adapter = new HttpLineAdapter(fetchMock as unknown as typeof fetch);

    await expect(
      adapter.sendTextMessage({
        accessToken: 'bad',
        toLineUserId: 'U1',
        text: 'hi',
      }),
    ).rejects.toThrow(/LINE push failed \(401\)/);
  });

  it('truncates text to LINE 5000-char limit', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ sentMessages: [{ id: 'mid_long' }] }),
      text: async () => '',
    });
    const adapter = new HttpLineAdapter(fetchMock as unknown as typeof fetch);
    const long = 'x'.repeat(6000);

    await adapter.sendTextMessage({
      accessToken: 'tok',
      toLineUserId: 'U1',
      text: long,
    });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as {
      messages: Array<{ text: string }>;
    };
    expect(body.messages[0].text.length).toBe(5000);
  });
});
