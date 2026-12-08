import { UnauthorizedException } from '@nestjs/common';
import { signLineWebhook } from '../common/notifications/sandbox-line.adapter';
import { LineWebhookService } from './line-webhook.service';

describe('LineWebhookService', () => {
  const prisma = {
    lineWebhookEvent: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
  };
  const lineConfig = {
    getDecryptedSecrets: jest.fn(),
    markError: jest.fn(),
    touchWebhook: jest.fn(),
  };
  const linking = {
    consumeLinkToken: jest.fn(),
    findActiveByLineUser: jest.fn(),
  };
  const installmentQuery = {
    summarizeForCustomer: jest.fn(),
    formatBalanceReply: jest.fn(),
    formatNextReply: jest.fn(),
    formatHistoryReply: jest.fn(),
  };
  const paySessions = {
    create: jest.fn(),
  };
  const channel = {
    verifyWebhookSignature: jest.fn(),
    sendTextMessage: jest.fn().mockResolvedValue({ providerMessageId: 'm1' }),
  };

  const service = new LineWebhookService(
    prisma as never,
    lineConfig as never,
    linking as never,
    installmentQuery as never,
    paySessions as never,
    channel as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  async function handleText(text: string) {
    const body = Buffer.from(
      JSON.stringify({
        events: [
          {
            type: 'message',
            webhookEventId: `evt-${text}-${Date.now()}`,
            source: { userId: 'U1' },
            message: { id: `m-${Date.now()}`, type: 'text', text },
          },
        ],
      }),
    );
    lineConfig.getDecryptedSecrets.mockResolvedValue({
      channelId: 'c',
      channelSecret: 'secret',
      accessToken: 'tok',
      status: 'CONNECTED',
    });
    channel.verifyWebhookSignature.mockReturnValue(true);
    prisma.lineWebhookEvent.findUnique.mockResolvedValue(null);
    prisma.lineWebhookEvent.create.mockResolvedValue({});
    lineConfig.touchWebhook.mockResolvedValue(undefined);
    return service.handle('tenant-1', body, { 'x-line-signature': 'ok' });
  }

  it('rejects invalid signature', async () => {
    lineConfig.getDecryptedSecrets.mockResolvedValue({
      channelId: 'c',
      channelSecret: 'secret',
      accessToken: 'tok',
      status: 'CONNECTED',
    });
    channel.verifyWebhookSignature.mockReturnValue(false);

    await expect(
      service.handle('tenant-1', Buffer.from('{}'), {
        'x-line-signature': 'bad',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(lineConfig.markError).toHaveBeenCalled();
  });

  it('skips reprocessing when providerEventId exists', async () => {
    const body = Buffer.from(
      JSON.stringify({
        events: [
          {
            type: 'message',
            webhookEventId: 'evt-1',
            source: { userId: 'U1' },
            message: { id: 'm1', type: 'text', text: 'HELP' },
          },
        ],
      }),
    );
    lineConfig.getDecryptedSecrets.mockResolvedValue({
      channelId: 'c',
      channelSecret: 'secret',
      accessToken: 'tok',
      status: 'CONNECTED',
    });
    channel.verifyWebhookSignature.mockImplementation(
      (headers: Record<string, string>, raw: Buffer, secret: string) =>
        headers['x-line-signature'] === signLineWebhook(raw, secret),
    );
    prisma.lineWebhookEvent.findUnique.mockResolvedValue({ id: 'existing' });

    const result = await service.handle('tenant-1', body, {
      'x-line-signature': signLineWebhook(body, 'secret'),
    });

    expect(result.data.results[0].replay).toBe(true);
    expect(prisma.lineWebhookEvent.create).not.toHaveBeenCalled();
    expect(channel.sendTextMessage).not.toHaveBeenCalled();
  });

  it('PAY when unlinked replies with link hint and does not create session', async () => {
    linking.findActiveByLineUser.mockResolvedValue(null);
    await handleText('PAY');
    expect(paySessions.create).not.toHaveBeenCalled();
    expect(channel.sendTextMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining('ยังไม่ได้เชื่อมบัญชี'),
      }),
    );
  });

  it('PAY with one contract creates session and reply contains payUrl', async () => {
    linking.findActiveByLineUser.mockResolvedValue({
      customerId: 'c1',
      lineUserId: 'U1',
    });
    installmentQuery.summarizeForCustomer.mockResolvedValue({
      contracts: [
        {
          contractId: 'contract-1',
          contractNumber: 'C000001',
          status: 'ACTIVE',
          outstandingBalance: '1500.00',
          nextDueAmount: '1500.00',
          nextDueDate: '2026-12-15',
          paidCount: 0,
          remainingCount: 1,
          history: [],
        },
      ],
      selected: {
        contractId: 'contract-1',
        contractNumber: 'C000001',
        status: 'ACTIVE',
        outstandingBalance: '1500.00',
        nextDueAmount: '1500.00',
        nextDueDate: '2026-12-15',
        paidCount: 0,
        remainingCount: 1,
        history: [],
      },
    });
    paySessions.create.mockResolvedValue({
      rawToken: 'raw',
      expiresAt: new Date(),
      payUrl: 'https://dev.mb-pay.net/line-pay?session=raw',
    });

    await handleText('PAY');

    expect(paySessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        customerId: 'c1',
        preferredContractId: 'contract-1',
      }),
    );
    expect(channel.sendTextMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining(
          'https://dev.mb-pay.net/line-pay?session=raw',
        ),
      }),
    );
    expect(channel.sendTextMessage.mock.calls[0][0].text).toContain('C000001');
    expect(channel.sendTextMessage.mock.calls[0][0].text).not.toContain(
      'contract-1',
    );
  });

  it('สลิป creates pay session URL with mode=slip', async () => {
    linking.findActiveByLineUser.mockResolvedValue({
      customerId: 'c1',
      lineUserId: 'U1',
    });
    installmentQuery.summarizeForCustomer.mockResolvedValue({
      contracts: [
        {
          contractId: 'contract-1',
          contractNumber: 'C000001',
          status: 'ACTIVE',
          outstandingBalance: '1500.00',
          nextDueAmount: '1500.00',
          nextDueDate: '2026-12-15',
          paidCount: 0,
          remainingCount: 1,
          history: [],
        },
      ],
      selected: {
        contractId: 'contract-1',
        contractNumber: 'C000001',
        status: 'ACTIVE',
        outstandingBalance: '1500.00',
        nextDueAmount: '1500.00',
        nextDueDate: '2026-12-15',
        paidCount: 0,
        remainingCount: 1,
        history: [],
      },
    });
    paySessions.create.mockResolvedValue({
      rawToken: 'raw',
      expiresAt: new Date(),
      payUrl: 'https://dev.mb-pay.net/line-pay?session=raw',
    });

    await handleText('สลิป');

    expect(paySessions.create).toHaveBeenCalled();
    expect(channel.sendTextMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining(
          'https://dev.mb-pay.net/line-pay?session=raw&mode=slip',
        ),
      }),
    );
    expect(channel.sendTextMessage.mock.calls[0][0].text).toContain(
      'อัปโหลดสลิป',
    );
  });

  it('PAY with multiple contracts asks for PAY C000001', async () => {
    linking.findActiveByLineUser.mockResolvedValue({
      customerId: 'c1',
      lineUserId: 'U1',
    });
    installmentQuery.summarizeForCustomer.mockResolvedValue({
      contracts: [
        {
          contractId: 'c-a',
          contractNumber: 'C000001',
          status: 'ACTIVE',
          outstandingBalance: '100.00',
          nextDueAmount: '100.00',
          nextDueDate: null,
          paidCount: 0,
          remainingCount: 1,
          history: [],
        },
        {
          contractId: 'c-b',
          contractNumber: 'C000002',
          status: 'ACTIVE',
          outstandingBalance: '200.00',
          nextDueAmount: '200.00',
          nextDueDate: null,
          paidCount: 0,
          remainingCount: 1,
          history: [],
        },
      ],
      selected: null,
    });
    installmentQuery.formatBalanceReply.mockReturnValue('list');

    await handleText('จ่าย');

    expect(paySessions.create).not.toHaveBeenCalled();
    expect(channel.sendTextMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining('PAY C000001'),
      }),
    );
  });

  it('PAY C000001 creates session for that contract number', async () => {
    linking.findActiveByLineUser.mockResolvedValue({
      customerId: 'c1',
      lineUserId: 'U1',
    });
    installmentQuery.summarizeForCustomer.mockResolvedValue({
      contracts: [
        {
          contractId: 'contract-1',
          contractNumber: 'C000001',
          status: 'ACTIVE',
          outstandingBalance: '1500.00',
          nextDueAmount: '1500.00',
          nextDueDate: '2026-12-15',
          paidCount: 0,
          remainingCount: 1,
          history: [],
        },
      ],
      selected: {
        contractId: 'contract-1',
        contractNumber: 'C000001',
        status: 'ACTIVE',
        outstandingBalance: '1500.00',
        nextDueAmount: '1500.00',
        nextDueDate: '2026-12-15',
        paidCount: 0,
        remainingCount: 1,
        history: [],
      },
    });
    paySessions.create.mockResolvedValue({
      payUrl: 'https://dev.mb-pay.net/line-pay?session=x',
    });

    await handleText('PAY C000001');

    expect(installmentQuery.summarizeForCustomer).toHaveBeenCalledWith(
      'tenant-1',
      'c1',
      'C000001',
    );
    expect(paySessions.create).toHaveBeenCalled();
  });

  it('HELP lists PAY / จ่าย', async () => {
    linking.findActiveByLineUser.mockResolvedValue({
      customerId: 'c1',
      lineUserId: 'U1',
    });
    await handleText('HELP');
    expect(channel.sendTextMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringMatching(/PAY|จ่าย/),
      }),
    );
  });
});
