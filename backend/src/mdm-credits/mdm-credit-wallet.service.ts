import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { MdmCreditWalletTxnType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export type WalletBalances = {
  tenantId: string;
  availableCredits: number;
  reservedCredits: number;
};

@Injectable()
export class MdmCreditWalletService {
  constructor(private readonly prisma: PrismaService) {}

  async ensureWallet(tenantId: string): Promise<WalletBalances> {
    const row = await this.prisma.tenantMdmCreditWallet.upsert({
      where: { tenantId },
      create: {
        tenantId,
        availableCredits: 0,
        reservedCredits: 0,
      },
      update: {},
    });
    return this.toBalances(row);
  }

  async getWallet(tenantId: string): Promise<WalletBalances> {
    return this.ensureWallet(tenantId);
  }

  async reserve(input: {
    tenantId: string;
    enrollmentSessionId: string;
    displayRef?: string;
    createdByUserId?: string;
    contractId?: string;
  }): Promise<WalletBalances> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockWallet(tx, input.tenantId);
      await this.ensureWalletTx(tx, input.tenantId);

      const existing = await tx.mdmCreditWalletTxn.findFirst({
        where: {
          tenantId: input.tenantId,
          enrollmentSessionId: input.enrollmentSessionId,
          type: MdmCreditWalletTxnType.RESERVE,
        },
      });
      if (existing) {
        const wallet = await tx.tenantMdmCreditWallet.findUnique({
          where: { tenantId: input.tenantId },
        });
        return this.toBalances(wallet!);
      }

      const wallet = await tx.tenantMdmCreditWallet.findUnique({
        where: { tenantId: input.tenantId },
      });
      if (!wallet || wallet.availableCredits < 1) {
        throw new ConflictException('MDM_CREDITS_REQUIRED');
      }

      const availableCredits = wallet.availableCredits - 1;
      const reservedCredits = wallet.reservedCredits + 1;
      await tx.tenantMdmCreditWallet.update({
        where: { tenantId: input.tenantId },
        data: { availableCredits, reservedCredits },
      });
      await tx.mdmCreditWalletTxn.create({
        data: {
          tenantId: input.tenantId,
          type: MdmCreditWalletTxnType.RESERVE,
          availableDelta: -1,
          reservedDelta: 1,
          availableAfter: availableCredits,
          reservedAfter: reservedCredits,
          displayRef: input.displayRef,
          enrollmentSessionId: input.enrollmentSessionId,
          contractId: input.contractId,
          createdByUserId: input.createdByUserId,
        },
      });
      return { tenantId: input.tenantId, availableCredits, reservedCredits };
    });
  }

  async commit(input: {
    tenantId: string;
    enrollmentSessionId: string;
    deviceId?: string;
    contractId?: string;
    displayRef?: string;
    createdByUserId?: string;
  }): Promise<WalletBalances> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockWallet(tx, input.tenantId);
      await this.ensureWalletTx(tx, input.tenantId);

      const already = await tx.mdmCreditWalletTxn.findFirst({
        where: {
          tenantId: input.tenantId,
          enrollmentSessionId: input.enrollmentSessionId,
          type: MdmCreditWalletTxnType.COMMIT,
        },
      });
      if (already) {
        const wallet = await tx.tenantMdmCreditWallet.findUnique({
          where: { tenantId: input.tenantId },
        });
        return this.toBalances(wallet!);
      }

      const reserve = await tx.mdmCreditWalletTxn.findFirst({
        where: {
          tenantId: input.tenantId,
          enrollmentSessionId: input.enrollmentSessionId,
          type: MdmCreditWalletTxnType.RESERVE,
        },
      });
      if (!reserve) {
        throw new ConflictException('MDM_CREDIT_RESERVE_MISSING');
      }

      const released = await tx.mdmCreditWalletTxn.findFirst({
        where: {
          tenantId: input.tenantId,
          enrollmentSessionId: input.enrollmentSessionId,
          type: MdmCreditWalletTxnType.RELEASE,
        },
      });
      if (released) {
        throw new ConflictException('MDM_CREDIT_ALREADY_RELEASED');
      }

      const wallet = await tx.tenantMdmCreditWallet.findUnique({
        where: { tenantId: input.tenantId },
      });
      if (!wallet || wallet.reservedCredits < 1) {
        throw new ConflictException('MDM_CREDIT_RESERVE_MISSING');
      }

      const availableCredits = wallet.availableCredits;
      const reservedCredits = wallet.reservedCredits - 1;
      await tx.tenantMdmCreditWallet.update({
        where: { tenantId: input.tenantId },
        data: { reservedCredits },
      });
      await tx.mdmCreditWalletTxn.create({
        data: {
          tenantId: input.tenantId,
          type: MdmCreditWalletTxnType.COMMIT,
          availableDelta: 0,
          reservedDelta: -1,
          availableAfter: availableCredits,
          reservedAfter: reservedCredits,
          displayRef: input.displayRef,
          enrollmentSessionId: input.enrollmentSessionId,
          deviceId: input.deviceId,
          contractId: input.contractId,
          createdByUserId: input.createdByUserId,
        },
      });
      return { tenantId: input.tenantId, availableCredits, reservedCredits };
    });
  }

  async release(input: {
    tenantId: string;
    enrollmentSessionId: string;
    displayRef?: string;
    createdByUserId?: string;
  }): Promise<WalletBalances> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockWallet(tx, input.tenantId);
      await this.ensureWalletTx(tx, input.tenantId);

      const committed = await tx.mdmCreditWalletTxn.findFirst({
        where: {
          tenantId: input.tenantId,
          enrollmentSessionId: input.enrollmentSessionId,
          type: MdmCreditWalletTxnType.COMMIT,
        },
      });
      if (committed) {
        const wallet = await tx.tenantMdmCreditWallet.findUnique({
          where: { tenantId: input.tenantId },
        });
        return this.toBalances(wallet!);
      }

      const already = await tx.mdmCreditWalletTxn.findFirst({
        where: {
          tenantId: input.tenantId,
          enrollmentSessionId: input.enrollmentSessionId,
          type: MdmCreditWalletTxnType.RELEASE,
        },
      });
      if (already) {
        const wallet = await tx.tenantMdmCreditWallet.findUnique({
          where: { tenantId: input.tenantId },
        });
        return this.toBalances(wallet!);
      }

      const reserve = await tx.mdmCreditWalletTxn.findFirst({
        where: {
          tenantId: input.tenantId,
          enrollmentSessionId: input.enrollmentSessionId,
          type: MdmCreditWalletTxnType.RESERVE,
        },
      });
      if (!reserve) {
        const wallet = await tx.tenantMdmCreditWallet.findUnique({
          where: { tenantId: input.tenantId },
        });
        return this.toBalances(wallet!);
      }

      const wallet = await tx.tenantMdmCreditWallet.findUnique({
        where: { tenantId: input.tenantId },
      });
      if (!wallet || wallet.reservedCredits < 1) {
        throw new ConflictException('MDM_CREDIT_RESERVE_MISSING');
      }

      const availableCredits = wallet.availableCredits + 1;
      const reservedCredits = wallet.reservedCredits - 1;
      await tx.tenantMdmCreditWallet.update({
        where: { tenantId: input.tenantId },
        data: { availableCredits, reservedCredits },
      });
      await tx.mdmCreditWalletTxn.create({
        data: {
          tenantId: input.tenantId,
          type: MdmCreditWalletTxnType.RELEASE,
          availableDelta: 1,
          reservedDelta: -1,
          availableAfter: availableCredits,
          reservedAfter: reservedCredits,
          displayRef: input.displayRef,
          enrollmentSessionId: input.enrollmentSessionId,
          createdByUserId: input.createdByUserId,
        },
      });
      return { tenantId: input.tenantId, availableCredits, reservedCredits };
    });
  }

  async grantPurchase(input: {
    tenantId: string;
    credits: number;
    purchaseId: string;
    displayRef?: string;
  }): Promise<WalletBalances> {
    if (input.credits < 1) {
      throw new BadRequestException('INVALID_CREDIT_GRANT');
    }
    return this.prisma.$transaction(async (tx) => {
      await this.lockWallet(tx, input.tenantId);
      await this.ensureWalletTx(tx, input.tenantId);

      const existing = await tx.mdmCreditWalletTxn.findFirst({
        where: {
          tenantId: input.tenantId,
          purchaseId: input.purchaseId,
          type: MdmCreditWalletTxnType.PURCHASE_GRANT,
        },
      });
      if (existing) {
        const wallet = await tx.tenantMdmCreditWallet.findUnique({
          where: { tenantId: input.tenantId },
        });
        return this.toBalances(wallet!);
      }

      const wallet = await tx.tenantMdmCreditWallet.findUnique({
        where: { tenantId: input.tenantId },
      });
      const availableCredits = (wallet?.availableCredits ?? 0) + input.credits;
      const reservedCredits = wallet?.reservedCredits ?? 0;
      await tx.tenantMdmCreditWallet.update({
        where: { tenantId: input.tenantId },
        data: { availableCredits },
      });
      await tx.mdmCreditWalletTxn.create({
        data: {
          tenantId: input.tenantId,
          type: MdmCreditWalletTxnType.PURCHASE_GRANT,
          availableDelta: input.credits,
          reservedDelta: 0,
          availableAfter: availableCredits,
          reservedAfter: reservedCredits,
          displayRef: input.displayRef,
          purchaseId: input.purchaseId,
        },
      });
      return { tenantId: input.tenantId, availableCredits, reservedCredits };
    });
  }

  async adjust(input: {
    tenantId: string;
    delta: number;
    reason: string;
    createdByUserId: string;
  }): Promise<WalletBalances> {
    const reason = input.reason?.trim();
    if (!reason) {
      throw new BadRequestException('ADJUST_REASON_REQUIRED');
    }
    if (!Number.isInteger(input.delta) || input.delta === 0) {
      throw new BadRequestException('INVALID_ADJUST_DELTA');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.lockWallet(tx, input.tenantId);
      await this.ensureWalletTx(tx, input.tenantId);

      const wallet = await tx.tenantMdmCreditWallet.findUnique({
        where: { tenantId: input.tenantId },
      });
      const availableCredits = (wallet?.availableCredits ?? 0) + input.delta;
      const reservedCredits = wallet?.reservedCredits ?? 0;
      if (availableCredits < 0) {
        throw new ConflictException('MDM_CREDITS_INSUFFICIENT');
      }

      await tx.tenantMdmCreditWallet.update({
        where: { tenantId: input.tenantId },
        data: { availableCredits },
      });
      await tx.mdmCreditWalletTxn.create({
        data: {
          tenantId: input.tenantId,
          type: MdmCreditWalletTxnType.ADJUST,
          availableDelta: input.delta,
          reservedDelta: 0,
          availableAfter: availableCredits,
          reservedAfter: reservedCredits,
          reason,
          displayRef: 'ปรับมือ',
          createdByUserId: input.createdByUserId,
        },
      });
      return { tenantId: input.tenantId, availableCredits, reservedCredits };
    });
  }

  private async ensureWalletTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
  ): Promise<void> {
    await tx.tenantMdmCreditWallet.upsert({
      where: { tenantId },
      create: {
        tenantId,
        availableCredits: 0,
        reservedCredits: 0,
      },
      update: {},
    });
  }

  private async lockWallet(
    tx: Prisma.TransactionClient,
    tenantId: string,
  ): Promise<void> {
    await tx.$queryRaw`
      SELECT 1 FROM tenant_mdm_credit_wallets WHERE tenant_id = ${tenantId}::uuid FOR UPDATE
    `.catch(async () => {
      // Row may not exist yet; ensure then lock.
      await this.ensureWalletTx(tx, tenantId);
      await tx.$queryRaw`
        SELECT 1 FROM tenant_mdm_credit_wallets WHERE tenant_id = ${tenantId}::uuid FOR UPDATE
      `;
    });
  }

  private toBalances(row: {
    tenantId: string;
    availableCredits: number;
    reservedCredits: number;
  }): WalletBalances {
    return {
      tenantId: row.tenantId,
      availableCredits: row.availableCredits,
      reservedCredits: row.reservedCredits,
    };
  }
}
