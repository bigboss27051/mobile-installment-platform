import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PlatformRole, PromptPayAccountStatus } from '@prisma/client';
import { PaymentAccountService } from './payment-account.service';

describe('PaymentAccountService', () => {
  const prisma = {
    tenantPromptPayConfig: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
  };
  const service = new PaymentAccountService(prisma as never);
  const owner = {
    tenantId: 'tenant-a',
    userId: 'user-1',
    role: PlatformRole.MERCHANT_OWNER,
  };
  const staff = {
    tenantId: 'tenant-a',
    userId: 'user-2',
    role: PlatformRole.MERCHANT_STAFF,
  };

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('returns disconnected defaults when no row exists', async () => {
    prisma.tenantPromptPayConfig.findUnique.mockResolvedValue(null);
    await expect(service.get(owner)).resolves.toEqual({
      status: PromptPayAccountStatus.DISCONNECTED,
      mobileMasked: null,
      displayName: null,
      ready: false,
    });
  });

  it('masks mobile on get when connected', async () => {
    prisma.tenantPromptPayConfig.findUnique.mockResolvedValue({
      tenantId: 'tenant-a',
      mobile: '0812345678',
      displayName: 'ร้านทดสอบ',
      status: PromptPayAccountStatus.CONNECTED,
    });
    await expect(service.get(owner)).resolves.toEqual({
      status: PromptPayAccountStatus.CONNECTED,
      mobileMasked: '08****5678',
      displayName: 'ร้านทดสอบ',
      ready: true,
    });
  });

  it('upserts a valid mobile and display name for OWNER', async () => {
    prisma.tenantPromptPayConfig.upsert.mockImplementation(
      async (args: { create: Record<string, unknown> }) => ({
        ...args.create,
        status: PromptPayAccountStatus.CONNECTED,
      }),
    );
    const saved = await service.upsert(owner, {
      mobile: '0812345678',
      displayName: 'ร้านทดสอบ',
    });
    expect(saved).toEqual({
      status: PromptPayAccountStatus.CONNECTED,
      mobileMasked: '08****5678',
      displayName: 'ร้านทดสอบ',
      ready: true,
    });
    expect(prisma.tenantPromptPayConfig.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: 'tenant-a' },
        create: expect.objectContaining({
          tenantId: 'tenant-a',
          mobile: '0812345678',
          displayName: 'ร้านทดสอบ',
          status: PromptPayAccountStatus.CONNECTED,
        }),
      }),
    );
  });

  it('rejects invalid mobile', async () => {
    await expect(
      service.upsert(owner, { mobile: '812345678', displayName: 'ร้าน' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.upsert(owner, { mobile: '081234567', displayName: 'ร้าน' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.tenantPromptPayConfig.upsert).not.toHaveBeenCalled();
  });

  it('rejects empty display name', async () => {
    await expect(
      service.upsert(owner, { mobile: '0812345678', displayName: '  ' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('forbids STAFF from get/upsert/disconnect', async () => {
    await expect(service.get(staff)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.upsert(staff, { mobile: '0812345678', displayName: 'ร้าน' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.disconnect(staff)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('scopes get to the caller tenant', async () => {
    prisma.tenantPromptPayConfig.findUnique.mockResolvedValue(null);
    await service.get(owner);
    expect(prisma.tenantPromptPayConfig.findUnique).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-a' },
    });
  });

  it('disconnects an existing config', async () => {
    prisma.tenantPromptPayConfig.findUnique.mockResolvedValue({
      tenantId: 'tenant-a',
      mobile: '0812345678',
      displayName: 'ร้านทดสอบ',
      status: PromptPayAccountStatus.CONNECTED,
    });
    prisma.tenantPromptPayConfig.update.mockResolvedValue({
      tenantId: 'tenant-a',
      mobile: '0812345678',
      displayName: 'ร้านทดสอบ',
      status: PromptPayAccountStatus.DISCONNECTED,
    });
    const result = await service.disconnect(owner);
    expect(result.ready).toBe(false);
    expect(result.status).toBe(PromptPayAccountStatus.DISCONNECTED);
    expect(prisma.tenantPromptPayConfig.update).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-a' },
      data: { status: PromptPayAccountStatus.DISCONNECTED },
    });
  });

  it('throws when disconnecting missing config', async () => {
    prisma.tenantPromptPayConfig.findUnique.mockResolvedValue(null);
    await expect(service.disconnect(owner)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('getConnected returns null when disconnected', async () => {
    prisma.tenantPromptPayConfig.findUnique.mockResolvedValue({
      mobile: '0812345678',
      displayName: 'ร้าน',
      status: PromptPayAccountStatus.DISCONNECTED,
    });
    await expect(service.getConnected('tenant-a')).resolves.toBeNull();
  });

  it('getConnected returns mobile and displayName when connected', async () => {
    prisma.tenantPromptPayConfig.findUnique.mockResolvedValue({
      mobile: '0812345678',
      displayName: 'ร้าน',
      status: PromptPayAccountStatus.CONNECTED,
    });
    await expect(service.getConnected('tenant-a')).resolves.toEqual({
      mobile: '0812345678',
      displayName: 'ร้าน',
    });
  });
});
