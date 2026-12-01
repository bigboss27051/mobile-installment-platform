import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PlatformRole, Prisma, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { StaffService } from './staff.service';

jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('hashed-password'),
}));

describe('StaffService', () => {
  const prisma: {
    user: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    branch: { findMany: jest.Mock };
    userBranchAssignment: { createMany: jest.Mock };
    refreshToken: { deleteMany: jest.Mock };
    $transaction: jest.Mock;
  } = {
    user: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    branch: { findMany: jest.fn() },
    userBranchAssignment: { createMany: jest.fn() },
    refreshToken: { deleteMany: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(
    async (fn: (t: typeof prisma) => unknown) => fn(prisma),
  );

  const service = new StaffService(prisma as never);
  const ownerCtx = {
    tenantId: 'tenant-a',
    userId: 'owner-1',
    role: PlatformRole.MERCHANT_OWNER,
    branchIds: null as string[] | null,
  };

  beforeEach(() => jest.clearAllMocks());

  it('rejects list without tenant', async () => {
    await expect(
      service.list({
        tenantId: null,
        userId: 'u',
        role: PlatformRole.SUPER_ADMIN,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lists only MERCHANT_STAFF in tenant with branch labels', async () => {
    prisma.user.findMany.mockResolvedValue([
      {
        id: 'staff-1',
        email: 'a@shop.com',
        fullName: 'Alice',
        status: UserStatus.ACTIVE,
        branchAssignments: [
          { branch: { id: 'b1', code: 'HQ', name: 'HQ' } },
        ],
      },
    ]);

    await expect(service.list(ownerCtx)).resolves.toEqual([
      {
        id: 'staff-1',
        email: 'a@shop.com',
        fullName: 'Alice',
        status: UserStatus.ACTIVE,
        branches: [{ id: 'b1', code: 'HQ', name: 'HQ' }],
      },
    ]);

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: 'tenant-a',
          role: PlatformRole.MERCHANT_STAFF,
        },
      }),
    );
  });

  it('rejects create with empty branchIds', async () => {
    await expect(
      service.create(ownerCtx, {
        email: 'b@shop.com',
        fullName: 'Bob',
        password: 'password1',
        branchIds: [],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates staff with assignments in one transaction', async () => {
    prisma.branch.findMany.mockResolvedValue([{ id: 'b1' }]);
    prisma.user.create.mockResolvedValue({
      id: 'staff-2',
      email: 'b@shop.com',
      fullName: 'Bob',
      status: UserStatus.ACTIVE,
    });
    prisma.user.findFirst.mockResolvedValue({
      id: 'staff-2',
      email: 'b@shop.com',
      fullName: 'Bob',
      status: UserStatus.ACTIVE,
      branchAssignments: [
        { branch: { id: 'b1', code: 'HQ', name: 'HQ' } },
      ],
    });

    await expect(
      service.create(ownerCtx, {
        email: 'b@shop.com',
        fullName: 'Bob',
        password: 'password1',
        branchIds: ['b1'],
      }),
    ).resolves.toEqual({
      id: 'staff-2',
      email: 'b@shop.com',
      fullName: 'Bob',
      status: UserStatus.ACTIVE,
      branches: [{ id: 'b1', code: 'HQ', name: 'HQ' }],
    });

    expect(bcrypt.hash).toHaveBeenCalledWith('password1', 12);
    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: 'tenant-a',
          email: 'b@shop.com',
          role: PlatformRole.MERCHANT_STAFF,
          passwordHash: 'hashed-password',
        }),
      }),
    );
    expect(prisma.userBranchAssignment.createMany).toHaveBeenCalled();
  });

  it('maps email conflict on create', async () => {
    prisma.branch.findMany.mockResolvedValue([{ id: 'b1' }]);
    prisma.user.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );

    await expect(
      service.create(ownerCtx, {
        email: 'dup@shop.com',
        fullName: 'Dup',
        password: 'password1',
        branchIds: ['b1'],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects patch for staff outside tenant', async () => {
    prisma.user.findFirst.mockResolvedValue(null);
    await expect(
      service.patch(ownerCtx, 'missing', { fullName: 'X' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('disables staff and revokes refresh tokens', async () => {
    prisma.user.findFirst
      .mockResolvedValueOnce({
        id: 'staff-1',
        role: PlatformRole.MERCHANT_STAFF,
        email: 'a@shop.com',
        fullName: 'Alice',
        status: UserStatus.ACTIVE,
      })
      .mockResolvedValueOnce({
        id: 'staff-1',
        email: 'a@shop.com',
        fullName: 'Alice',
        status: UserStatus.DISABLED,
        branchAssignments: [
          { branch: { id: 'b1', code: 'HQ', name: 'HQ' } },
        ],
      });
    prisma.user.update.mockResolvedValue({});
    prisma.refreshToken.deleteMany.mockResolvedValue({ count: 2 });

    await expect(
      service.patch(ownerCtx, 'staff-1', { status: UserStatus.DISABLED }),
    ).resolves.toMatchObject({
      id: 'staff-1',
      status: UserStatus.DISABLED,
    });

    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'staff-1' },
    });
  });

  it('resets password for tenant staff', async () => {
    prisma.user.findFirst.mockResolvedValue({
      id: 'staff-1',
      role: PlatformRole.MERCHANT_STAFF,
    });
    prisma.user.update.mockResolvedValue({});
    prisma.refreshToken.deleteMany.mockResolvedValue({ count: 1 });

    await expect(
      service.resetPassword(ownerCtx, 'staff-1', 'newpassword'),
    ).resolves.toEqual({ ok: true });

    expect(bcrypt.hash).toHaveBeenCalledWith('newpassword', 12);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'staff-1' },
      data: { passwordHash: 'hashed-password' },
    });
    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'staff-1' },
    });
  });

  it('rejects branches outside tenant on create', async () => {
    prisma.branch.findMany.mockResolvedValue([]);
    await expect(
      service.create(ownerCtx, {
        email: 'c@shop.com',
        fullName: 'C',
        password: 'password1',
        branchIds: ['foreign'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
