import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { parseThbMoneyString } from '../common/schedule/money';
import {
  MDM_CREDIT_PACKAGE_SEEDS,
  seedPackageCreateInput,
} from './mdm-credit-packages.seed';

export type PackageView = {
  id: string;
  code: string;
  nameTh: string;
  baseCredits: number;
  bonusPercent: number;
  totalCredits: number;
  priceThb: string;
  active: boolean;
  sortOrder: number;
};

@Injectable()
export class MdmCreditCatalogService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    await this.ensureSeedPackages();
  }

  async ensureSeedPackages(): Promise<void> {
    for (const seed of MDM_CREDIT_PACKAGE_SEEDS) {
      try {
        await this.prisma.mdmCreditPackage.upsert({
          where: { code: seed.code },
          create: seedPackageCreateInput(seed),
          update: {},
        });
      } catch (error) {
        // Concurrent Nest boots (e2e) can race on create; unique code means seed already exists.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          continue;
        }
        throw error;
      }
    }
  }

  async list(options?: { includeInactive?: boolean }): Promise<PackageView[]> {
    const rows = await this.prisma.mdmCreditPackage.findMany({
      where: options?.includeInactive ? undefined : { active: true },
      orderBy: { sortOrder: 'asc' },
    });
    return rows.map((r) => this.toView(r));
  }

  async getActiveById(id: string): Promise<PackageView> {
    const row = await this.prisma.mdmCreditPackage.findFirst({
      where: { id, active: true },
    });
    if (!row) {
      throw new NotFoundException('MDM_CREDIT_PACKAGE_NOT_FOUND');
    }
    return this.toView(row);
  }

  async update(
    id: string,
    patch: {
      nameTh?: string;
      baseCredits?: number;
      bonusPercent?: number;
      totalCredits?: number;
      priceThb?: string;
      active?: boolean;
      sortOrder?: number;
    },
  ): Promise<PackageView> {
    const existing = await this.prisma.mdmCreditPackage.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException('MDM_CREDIT_PACKAGE_NOT_FOUND');
    }

    const data: Prisma.MdmCreditPackageUpdateInput = {};
    if (patch.nameTh !== undefined) data.nameTh = patch.nameTh;
    if (patch.baseCredits !== undefined) data.baseCredits = patch.baseCredits;
    if (patch.bonusPercent !== undefined)
      data.bonusPercent = patch.bonusPercent;
    if (patch.totalCredits !== undefined)
      data.totalCredits = patch.totalCredits;
    if (patch.priceThb !== undefined) {
      data.priceThb = parseThbMoneyString(patch.priceThb, 'priceThb');
    }
    if (patch.active !== undefined) data.active = patch.active;
    if (patch.sortOrder !== undefined) data.sortOrder = patch.sortOrder;

    const row = await this.prisma.mdmCreditPackage.update({
      where: { id },
      data,
    });
    return this.toView(row);
  }

  private toView(row: {
    id: string;
    code: string;
    nameTh: string;
    baseCredits: number;
    bonusPercent: number;
    totalCredits: number;
    priceThb: Prisma.Decimal;
    active: boolean;
    sortOrder: number;
  }): PackageView {
    return {
      id: row.id,
      code: row.code,
      nameTh: row.nameTh,
      baseCredits: row.baseCredits,
      bonusPercent: row.bonusPercent,
      totalCredits: row.totalCredits,
      priceThb: row.priceThb.toFixed(2),
      active: row.active,
      sortOrder: row.sortOrder,
    };
  }
}
