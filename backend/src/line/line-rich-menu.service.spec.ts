import {
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { LineChannelStatus, PlatformRole } from '@prisma/client';
import { LineCredentialsCrypto } from '../common/notifications/line-credentials-crypto';
import { LineRichMenuPort } from '../common/notifications/line-rich-menu.port';
import { LineConfigService } from './line-config.service';
import { LineRichMenuService } from './line-rich-menu.service';

describe('LineRichMenuService', () => {
  const crypto = new LineCredentialsCrypto(
    'replace-with-at-least-32-character-secret',
  );
  const prisma = {
    lineChannelConfig: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  };

  const richMenu: jest.Mocked<LineRichMenuPort> = {
    createRichMenu: jest.fn(),
    uploadRichMenuImage: jest.fn(),
    setDefaultRichMenu: jest.fn(),
    deleteRichMenu: jest.fn(),
  };

  const configService = {
    getDecryptedSecrets: jest.fn(),
    markError: jest.fn(),
  };

  const service = new LineRichMenuService(
    prisma as never,
    richMenu,
    configService as unknown as LineConfigService,
  );

  const ownerCtx = {
    tenantId: 't1',
    userId: 'u1',
    role: PlatformRole.MERCHANT_OWNER,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .spyOn(service, 'loadDefaultImage')
      .mockReturnValue(Buffer.from('fake-png'));
    configService.getDecryptedSecrets.mockResolvedValue({
      channelId: 'ch',
      channelSecret: 'sec',
      accessToken: 'tok',
      status: LineChannelStatus.CONNECTED,
    });
    prisma.lineChannelConfig.findUnique.mockResolvedValue({
      tenantId: 't1',
      status: LineChannelStatus.CONNECTED,
      richMenuId: null,
      richMenuPublishedAt: null,
    });
    prisma.lineChannelConfig.update.mockImplementation(({ data }) =>
      Promise.resolve({
        status: LineChannelStatus.CONNECTED,
        channelId: 'ch',
        lastWebhookAt: null,
        lastError: null,
        richMenuId: data.richMenuId,
        richMenuPublishedAt: data.richMenuPublishedAt,
      }),
    );
    richMenu.createRichMenu.mockResolvedValue({ richMenuId: 'richmenu-new' });
    richMenu.uploadRichMenuImage.mockResolvedValue(undefined);
    richMenu.setDefaultRichMenu.mockResolvedValue(undefined);
    richMenu.deleteRichMenu.mockResolvedValue(undefined);
  });

  it('publish creates, uploads, sets default, and persists id', async () => {
    const result = await service.publish(ownerCtx);
    expect(richMenu.createRichMenu).toHaveBeenCalledWith(
      expect.objectContaining({ accessToken: 'tok' }),
    );
    expect(richMenu.uploadRichMenuImage).toHaveBeenCalledWith(
      expect.objectContaining({
        richMenuId: 'richmenu-new',
        contentType: 'image/png',
      }),
    );
    expect(richMenu.setDefaultRichMenu).toHaveBeenCalledWith({
      accessToken: 'tok',
      richMenuId: 'richmenu-new',
    });
    expect(prisma.lineChannelConfig.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: 't1' },
        data: expect.objectContaining({ richMenuId: 'richmenu-new' }),
      }),
    );
    expect(result.richMenuPublished).toBe(true);
    expect(result.richMenuPublishedAt).toBeTruthy();
  });

  it('republish deletes previous rich menu after new default is set', async () => {
    prisma.lineChannelConfig.findUnique.mockResolvedValue({
      tenantId: 't1',
      status: LineChannelStatus.CONNECTED,
      richMenuId: 'richmenu-old',
      richMenuPublishedAt: new Date('2026-01-01'),
    });

    await service.publish(ownerCtx);

    expect(richMenu.setDefaultRichMenu).toHaveBeenCalledWith({
      accessToken: 'tok',
      richMenuId: 'richmenu-new',
    });
    expect(richMenu.deleteRichMenu).toHaveBeenCalledWith({
      accessToken: 'tok',
      richMenuId: 'richmenu-old',
    });
  });

  it('on failure deletes newly created menu and marks error', async () => {
    richMenu.setDefaultRichMenu.mockRejectedValue(new Error('LINE down'));
    await expect(service.publish(ownerCtx)).rejects.toThrow('LINE down');
    expect(richMenu.deleteRichMenu).toHaveBeenCalledWith({
      accessToken: 'tok',
      richMenuId: 'richmenu-new',
    });
    expect(configService.markError).toHaveBeenCalledWith(
      't1',
      expect.stringContaining('LINE down'),
    );
  });

  it('rejects when channel not connected', async () => {
    configService.getDecryptedSecrets.mockResolvedValue(null);
    await expect(service.publish(ownerCtx)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });

  it('rejects role without line.config', async () => {
    await expect(
      service.publish({
        tenantId: 't1',
        userId: 'u2',
        role: null,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('does not cross tenants when updating config', async () => {
    await service.publish(ownerCtx);
    expect(prisma.lineChannelConfig.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: 't1' } }),
    );
    expect(prisma.lineChannelConfig.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: 't1' } }),
    );
  });
});

describe('LineConfigService rich menu fields', () => {
  const crypto = new LineCredentialsCrypto(
    'replace-with-at-least-32-character-secret',
  );
  const prisma = {
    lineChannelConfig: {
      findUnique: jest.fn(),
      update: jest.fn(),
      upsert: jest.fn(),
    },
    lineNotificationTemplate: { upsert: jest.fn() },
  };
  // lazy import after we update service — use dynamic require pattern via constructor
  let LineConfigServiceClass: typeof LineConfigService;

  beforeAll(async () => {
    LineConfigServiceClass = (await import('./line-config.service'))
      .LineConfigService;
  });

  it('toPublic exposes richMenuPublished without raw id', async () => {
    const service = new LineConfigServiceClass(prisma as never, crypto);
    const publishedAt = new Date('2026-12-01T10:00:00.000Z');
    prisma.lineChannelConfig.findUnique.mockResolvedValue({
      channelId: 'ch',
      status: LineChannelStatus.CONNECTED,
      lastWebhookAt: null,
      lastError: null,
      richMenuId: 'richmenu-secret',
      richMenuPublishedAt: publishedAt,
    });
    const result = await service.get({
      tenantId: 't1',
      userId: 'u1',
      role: PlatformRole.MERCHANT_OWNER,
    });
    expect(result.richMenuPublished).toBe(true);
    expect(result.richMenuPublishedAt).toEqual(publishedAt);
    expect(result).not.toHaveProperty('richMenuId');
  });

  it('disconnect clears rich menu fields', async () => {
    const service = new LineConfigServiceClass(prisma as never, crypto);
    prisma.lineChannelConfig.findUnique.mockResolvedValue({
      tenantId: 't1',
      channelId: 'ch',
      status: LineChannelStatus.CONNECTED,
      richMenuId: 'richmenu-old',
      richMenuPublishedAt: new Date(),
      lastWebhookAt: null,
      lastError: null,
    });
    prisma.lineChannelConfig.update.mockResolvedValue({
      channelId: 'ch',
      status: LineChannelStatus.DISCONNECTED,
      lastWebhookAt: null,
      lastError: null,
      richMenuId: null,
      richMenuPublishedAt: null,
    });

    const result = await service.disconnect({
      tenantId: 't1',
      userId: 'u1',
      role: PlatformRole.MERCHANT_OWNER,
    });
    expect(prisma.lineChannelConfig.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          richMenuId: null,
          richMenuPublishedAt: null,
        }),
      }),
    );
    expect(result.richMenuPublished).toBe(false);
  });
});
