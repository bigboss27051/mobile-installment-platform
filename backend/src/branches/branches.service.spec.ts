import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PlatformRole, Prisma } from '@prisma/client';
import { BranchesService } from './branches.service';

describe('BranchesService', () => {
  const prisma: {
    branch: {
      create: jest.Mock;
      findFirst: jest.Mock;
      update: jest.Mock;
    };
  } = {
    branch: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
  };

  const service = new BranchesService(prisma as never);
  const ownerCtx = {
    tenantId: 'tenant-a',
    userId: 'owner-1',
    role: PlatformRole.MERCHANT_OWNER,
    branchIds: null as string[] | null,
  };

  beforeEach(() => jest.clearAllMocks());

  it('rejects create without tenant', async () => {
    await expect(
      service.create(
        {
          tenantId: null,
          userId: 'u',
          role: PlatformRole.SUPER_ADMIN,
        },
        { code: 'B2', name: 'Branch 2' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('creates a branch in caller tenant', async () => {
    prisma.branch.create.mockResolvedValue({
      id: 'branch-2',
      code: 'B2',
      name: 'Branch 2',
    });

    await expect(
      service.create(ownerCtx, { code: 'B2', name: 'Branch 2' }),
    ).resolves.toEqual({
      id: 'branch-2',
      code: 'B2',
      name: 'Branch 2',
    });

    expect(prisma.branch.create).toHaveBeenCalledWith({
      data: {
        tenantId: 'tenant-a',
        code: 'B2',
        name: 'Branch 2',
      },
      select: { id: true, code: true, name: true },
    });
  });

  it('maps unique code conflict', async () => {
    prisma.branch.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );

    await expect(
      service.create(ownerCtx, { code: 'HQ', name: 'Dup' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects rename for branch outside tenant', async () => {
    prisma.branch.findFirst.mockResolvedValue(null);

    await expect(
      service.rename(ownerCtx, 'branch-x', { name: 'New' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('renames branch without changing code', async () => {
    prisma.branch.findFirst.mockResolvedValue({
      id: 'branch-1',
      code: 'HQ',
      name: 'HQ',
    });
    prisma.branch.update.mockResolvedValue({
      id: 'branch-1',
      code: 'HQ',
      name: 'Head Office',
    });

    await expect(
      service.rename(ownerCtx, 'branch-1', { name: 'Head Office' }),
    ).resolves.toEqual({
      id: 'branch-1',
      code: 'HQ',
      name: 'Head Office',
    });

    expect(prisma.branch.update).toHaveBeenCalledWith({
      where: { id: 'branch-1' },
      data: { name: 'Head Office' },
      select: { id: true, code: true, name: true },
    });
  });

  it('rejects empty name', async () => {
    await expect(
      service.create(ownerCtx, { code: 'B2', name: '  ' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
