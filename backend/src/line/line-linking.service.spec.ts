import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConsentType, LineLinkStatus, PlatformRole } from '@prisma/client';
import { LineCredentialsCrypto } from '../common/notifications/line-credentials-crypto';
import { LineLinkingService } from './line-linking.service';

describe('LineLinkingService', () => {
  const crypto = new LineCredentialsCrypto(
    'replace-with-at-least-32-character-secret',
  );
  const prisma = {
    customer: { findFirst: jest.fn() },
    lineLinkingToken: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    lineCustomerLink: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    consent: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    lineAuditEvent: { create: jest.fn() },
    $transaction: jest.fn(),
  };

  const service = new LineLinkingService(prisma as never, crypto);
  const ctx = {
    tenantId: 't1',
    userId: 'u1',
    role: PlatformRole.MERCHANT_OWNER,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('createInvite returns raw token once and stores hash', async () => {
    prisma.customer.findFirst.mockResolvedValue({ id: 'c1', tenantId: 't1' });
    prisma.lineLinkingToken.create.mockResolvedValue({});
    prisma.lineAuditEvent.create.mockResolvedValue({});

    const result = await service.createInvite(ctx, 'c1');
    expect(result.token.length).toBeGreaterThan(10);
    expect(prisma.lineLinkingToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tokenHash: crypto.hashToken(result.token),
          customerId: 'c1',
        }),
      }),
    );
  });

  it('consumeLinkToken rejects expired/missing token', async () => {
    prisma.lineLinkingToken.findFirst.mockResolvedValue(null);
    await expect(
      service.consumeLinkToken({
        tenantId: 't1',
        lineUserId: 'U1',
        rawToken: 'nope',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('consumeLinkToken rejects line user linked to another customer', async () => {
    prisma.lineLinkingToken.findFirst.mockResolvedValue({
      id: 'tok1',
      customerId: 'c1',
    });
    prisma.lineCustomerLink.findFirst.mockResolvedValueOnce({
      customerId: 'c2',
      lineUserId: 'U1',
      status: LineLinkStatus.ACTIVE,
    });

    await expect(
      service.consumeLinkToken({
        tenantId: 't1',
        lineUserId: 'U1',
        rawToken: 'abc',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('grantMessagingConsent creates consent for active link', async () => {
    prisma.customer.findFirst.mockResolvedValue({ id: 'c1', tenantId: 't1' });
    prisma.lineCustomerLink.findFirst.mockResolvedValue({
      id: 'link1',
      customerId: 'c1',
      status: LineLinkStatus.ACTIVE,
    });
    prisma.consent.findFirst.mockResolvedValue(null);
    prisma.consent.create.mockResolvedValue({ id: 'consent1' });
    prisma.lineAuditEvent.create.mockResolvedValue({});

    const result = await service.grantMessagingConsent(ctx, 'c1');
    expect(result).toEqual({
      customerId: 'c1',
      messagingConsent: true,
      alreadyGranted: false,
    });
    expect(prisma.consent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: ConsentType.LINE_MESSAGING,
          version: 'line-link-v1',
        }),
      }),
    );
  });

  it('consumeLinkToken grants LINE_MESSAGING consent when missing', async () => {
    prisma.lineLinkingToken.findFirst.mockResolvedValue({
      id: 'tok1',
      customerId: 'c1',
    });
    prisma.lineCustomerLink.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    const consentCreate = jest.fn().mockResolvedValue({ id: 'consent1' });
    prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        lineLinkingToken: { update: jest.fn() },
        lineCustomerLink: { create: jest.fn() },
        consent: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: consentCreate,
        },
      }),
    );
    prisma.lineAuditEvent.create.mockResolvedValue({});

    const result = await service.consumeLinkToken({
      tenantId: 't1',
      lineUserId: 'Uline123',
      rawToken: 'abc',
    });

    expect(result).toEqual({ customerId: 'c1', linked: true });
    expect(consentCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: 't1',
          customerId: 'c1',
          type: ConsentType.LINE_MESSAGING,
          version: 'line-link-v1',
        }),
      }),
    );
  });
});
