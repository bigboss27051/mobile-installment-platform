import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  SalesAuditAction,
  SalesWithdrawStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { nextWithdrawNumber } from './human-ids';

const MIN_WITHDRAW_THB = new Prisma.Decimal('100.00');

export type WithdrawView = {
  id: string;
  requestNumber: string;
  amountThb: string;
  status: SalesWithdrawStatus;
  bankName: string;
  bankAccountNumberMasked: string;
  bankAccountName: string;
  paymentRef: string | null;
  saNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

@Injectable()
export class SalesWithdrawService {
  constructor(private readonly prisma: PrismaService) {}

  async request(
    salesAgentUserId: string,
    amountRaw: string,
  ): Promise<WithdrawView> {
    let amount: Prisma.Decimal;
    try {
      amount = new Prisma.Decimal(amountRaw).toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      );
    } catch {
      throw new BadRequestException('INVALID_AMOUNT');
    }
    if (amount.lt(MIN_WITHDRAW_THB)) {
      throw new BadRequestException('WITHDRAW_BELOW_MINIMUM');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT 1 FROM sales_agent_profiles
        WHERE user_id = ${salesAgentUserId}::uuid
        FOR UPDATE
      `;
      const profile = await tx.salesAgentProfile.findUnique({
        where: { userId: salesAgentUserId },
      });
      if (!profile) {
        throw new NotFoundException('SALES_AGENT_NOT_FOUND');
      }
      if (
        !profile.bankName ||
        !profile.bankAccountNumber ||
        !profile.bankAccountName
      ) {
        throw new BadRequestException('BANK_REQUIRED');
      }
      if (amount.gt(profile.availableThb)) {
        throw new BadRequestException('INSUFFICIENT_AVAILABLE');
      }
      const pending = await tx.salesWithdrawRequest.findFirst({
        where: {
          salesAgentUserId,
          status: SalesWithdrawStatus.PENDING,
        },
      });
      if (pending) {
        throw new ConflictException('WITHDRAW_PENDING_EXISTS');
      }
      const latest = await tx.salesWithdrawRequest.findFirst({
        orderBy: { requestNumber: 'desc' },
        select: { requestNumber: true },
      });
      const requestNumber = nextWithdrawNumber(latest?.requestNumber);
      const row = await tx.salesWithdrawRequest.create({
        data: {
          requestNumber,
          salesAgentUserId,
          amountThb: amount,
          bankName: profile.bankName,
          bankAccountNumber: profile.bankAccountNumber,
          bankAccountName: profile.bankAccountName,
          status: SalesWithdrawStatus.PENDING,
        },
      });
      await tx.salesAgentProfile.update({
        where: { userId: salesAgentUserId },
        data: {
          availableThb: profile.availableThb.sub(amount),
          pendingWithdrawThb: profile.pendingWithdrawThb.add(amount),
        },
      });
      await tx.salesAuditEvent.create({
        data: {
          action: SalesAuditAction.WITHDRAW_REQUEST,
          salesAgentUserId,
          metadataJson: {
            requestNumber,
            amountThb: amount.toFixed(2),
          },
        },
      });
      return this.toView(row);
    });
  }

  async cancel(
    salesAgentUserId: string,
    requestId: string,
  ): Promise<WithdrawView> {
    return this.resolve({
      requestId,
      salesAgentUserId,
      actorUserId: salesAgentUserId,
      nextStatus: SalesWithdrawStatus.CANCELLED,
      action: SalesAuditAction.WITHDRAW_CANCEL,
    });
  }

  async pay(
    requestId: string,
    actorUserId: string,
    paymentRef?: string,
    saNote?: string,
  ): Promise<WithdrawView> {
    return this.resolve({
      requestId,
      actorUserId,
      nextStatus: SalesWithdrawStatus.PAID,
      action: SalesAuditAction.WITHDRAW_PAID,
      paymentRef,
      saNote,
    });
  }

  async reject(
    requestId: string,
    actorUserId: string,
    saNote?: string,
  ): Promise<WithdrawView> {
    return this.resolve({
      requestId,
      actorUserId,
      nextStatus: SalesWithdrawStatus.REJECTED,
      action: SalesAuditAction.WITHDRAW_REJECT,
      saNote,
    });
  }

  async listForAgent(salesAgentUserId: string): Promise<WithdrawView[]> {
    const rows = await this.prisma.salesWithdrawRequest.findMany({
      where: { salesAgentUserId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toView(row));
  }

  async listPending(): Promise<WithdrawView[]> {
    const rows = await this.prisma.salesWithdrawRequest.findMany({
      where: { status: SalesWithdrawStatus.PENDING },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toView(row));
  }

  private async resolve(input: {
    requestId: string;
    salesAgentUserId?: string;
    actorUserId: string;
    nextStatus:
      | typeof SalesWithdrawStatus.CANCELLED
      | typeof SalesWithdrawStatus.PAID
      | typeof SalesWithdrawStatus.REJECTED;
    action: SalesAuditAction;
    paymentRef?: string;
    saNote?: string;
  }): Promise<WithdrawView> {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.salesWithdrawRequest.findUnique({
        where: { id: input.requestId },
      });
      if (!row) {
        throw new NotFoundException('WITHDRAW_NOT_FOUND');
      }
      if (
        input.salesAgentUserId &&
        row.salesAgentUserId !== input.salesAgentUserId
      ) {
        throw new NotFoundException('WITHDRAW_NOT_FOUND');
      }
      if (row.status !== SalesWithdrawStatus.PENDING) {
        throw new ConflictException('WITHDRAW_NOT_PENDING');
      }

      await tx.$queryRaw`
        SELECT 1 FROM sales_agent_profiles
        WHERE user_id = ${row.salesAgentUserId}::uuid
        FOR UPDATE
      `;
      const profile = await tx.salesAgentProfile.findUnique({
        where: { userId: row.salesAgentUserId },
      });
      if (!profile) {
        throw new NotFoundException('SALES_AGENT_NOT_FOUND');
      }

      const restore =
        input.nextStatus === SalesWithdrawStatus.CANCELLED ||
        input.nextStatus === SalesWithdrawStatus.REJECTED;

      await tx.salesAgentProfile.update({
        where: { userId: row.salesAgentUserId },
        data: {
          pendingWithdrawThb: profile.pendingWithdrawThb.sub(row.amountThb),
          availableThb: restore
            ? profile.availableThb.add(row.amountThb)
            : profile.availableThb,
        },
      });

      const updated = await tx.salesWithdrawRequest.update({
        where: { id: row.id },
        data: {
          status: input.nextStatus,
          resolvedAt: new Date(),
          resolvedByUserId: input.actorUserId,
          paymentRef: input.paymentRef?.trim() || null,
          saNote: input.saNote?.trim() || null,
        },
      });

      await tx.salesAuditEvent.create({
        data: {
          action: input.action,
          actorUserId: input.actorUserId,
          salesAgentUserId: row.salesAgentUserId,
          metadataJson: {
            requestNumber: row.requestNumber,
            status: input.nextStatus,
          },
        },
      });

      return this.toView(updated);
    });
  }

  private toView(row: {
    id: string;
    requestNumber: string;
    amountThb: Prisma.Decimal;
    status: SalesWithdrawStatus;
    bankName: string;
    bankAccountNumber: string;
    bankAccountName: string;
    paymentRef: string | null;
    saNote: string | null;
    createdAt: Date;
    resolvedAt: Date | null;
  }): WithdrawView {
    const digits = row.bankAccountNumber.replace(/\s/g, '');
    const masked =
      digits.length <= 4
        ? '****'
        : `${'*'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
    return {
      id: row.id,
      requestNumber: row.requestNumber,
      amountThb: row.amountThb.toFixed(2),
      status: row.status,
      bankName: row.bankName,
      bankAccountNumberMasked: masked,
      bankAccountName: row.bankAccountName,
      paymentRef: row.paymentRef,
      saNote: row.saNote,
      createdAt: row.createdAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
    };
  }
}
