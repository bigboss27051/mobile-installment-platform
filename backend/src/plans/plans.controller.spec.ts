import { Test } from '@nestjs/testing';
import { InterestMethod, PlatformRole, Prisma } from '@prisma/client';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';

describe('PlansController', () => {
  const plans = {
    list: jest.fn(),
    create: jest.fn(),
    patch: jest.fn(),
  };

  beforeEach(() => jest.clearAllMocks());

  async function controller() {
    const moduleRef = await Test.createTestingModule({
      controllers: [PlansController],
      providers: [{ provide: PlansService, useValue: plans }],
    }).compile();
    return moduleRef.get(PlansController);
  }

  const owner = {
    tenantId: 'tenant-a',
    userId: 'user-1',
    role: PlatformRole.MERCHANT_OWNER,
  };

  it('serializes annual rate and inUse on list', async () => {
    plans.list.mockResolvedValue([
      {
        id: 'plan-1',
        code: 'FLAT-6',
        name: 'Flat 6 months',
        interestMethod: InterestMethod.FLAT,
        annualRate: new Prisma.Decimal('12.00'),
        termMonths: 6,
        active: true,
        inUse: true,
      },
    ]);

    const c = await controller();
    await expect(c.list(owner)).resolves.toEqual({
      data: [
        {
          id: 'plan-1',
          code: 'FLAT-6',
          name: 'Flat 6 months',
          interestMethod: InterestMethod.FLAT,
          annualRate: '12.00',
          termMonths: 6,
          active: true,
          inUse: true,
        },
      ],
    });
  });

  it('create returns serialized plan', async () => {
    plans.create.mockResolvedValue({
      id: 'plan-2',
      code: 'RED-9',
      name: 'Reducing 9',
      interestMethod: InterestMethod.REDUCING,
      annualRate: new Prisma.Decimal('18.50'),
      termMonths: 9,
      active: true,
      inUse: false,
    });
    const c = await controller();
    await expect(
      c.create(owner, {
        code: 'RED-9',
        name: 'Reducing 9',
        interestMethod: InterestMethod.REDUCING,
        annualRate: '18.50',
        termMonths: 9,
      }),
    ).resolves.toEqual({
      data: expect.objectContaining({
        id: 'plan-2',
        annualRate: '18.50',
        inUse: false,
      }),
    });
  });

  it('patch forwards id and body', async () => {
    plans.patch.mockResolvedValue({
      id: 'plan-1',
      code: 'FLAT-6',
      name: 'Renamed',
      interestMethod: InterestMethod.FLAT,
      annualRate: new Prisma.Decimal('12.00'),
      termMonths: 6,
      active: false,
      inUse: true,
    });
    const c = await controller();
    await expect(
      c.patch(owner, 'plan-1', { name: 'Renamed', active: false }),
    ).resolves.toEqual({
      data: expect.objectContaining({
        name: 'Renamed',
        active: false,
        annualRate: '12.00',
        inUse: true,
      }),
    });
    expect(plans.patch).toHaveBeenCalledWith(owner, 'plan-1', {
      name: 'Renamed',
      active: false,
    });
  });
});
