import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PlatformRole,
  Prisma,
  SalesAgentApplicationStatus,
  SalesAuditAction,
  UserStatus,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { generateInviteCode, nextAgentNumber } from './human-ids';

export type SalesAgentView = {
  userId: string;
  agentNumber: string;
  email: string;
  fullName: string;
  applicationStatus: SalesAgentApplicationStatus;
  commissionRatePercent: string | null;
  inviteCode: string | null;
  suspended: boolean;
  availableThb: string;
  pendingWithdrawThb: string;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountName: string | null;
};

@Injectable()
export class SalesAgentService {
  constructor(private readonly prisma: PrismaService) {}

  async register(input: {
    email: string;
    password: string;
    fullName: string;
  }): Promise<SalesAgentView> {
    const email = input.email.trim().toLowerCase();
    const fullName = input.fullName.trim();
    if (fullName.length < 2) {
      throw new BadRequestException('FULL_NAME_REQUIRED');
    }
    if (input.password.length < 8) {
      throw new BadRequestException('PASSWORD_TOO_SHORT');
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { email },
        include: { salesAgentProfile: true },
      });

      if (existing) {
        if (
          existing.role === PlatformRole.SALES_AGENT &&
          existing.salesAgentProfile?.applicationStatus ===
            SalesAgentApplicationStatus.REJECTED
        ) {
          const passwordHash = await bcrypt.hash(input.password, 12);
          await tx.user.update({
            where: { id: existing.id },
            data: {
              passwordHash,
              fullName,
              status: UserStatus.ACTIVE,
            },
          });
          const profile = await tx.salesAgentProfile.update({
            where: { userId: existing.id },
            data: {
              applicationStatus: SalesAgentApplicationStatus.PENDING,
              rejectedAt: null,
              rejectionReason: null,
              commissionRatePercent: null,
              inviteCode: null,
              suspendedAt: null,
              approvedAt: null,
            },
          });
          await tx.salesAuditEvent.create({
            data: {
              action: SalesAuditAction.AGENT_REGISTER,
              salesAgentUserId: existing.id,
              metadataJson: { reapply: true },
            },
          });
          return this.toView({
            ...profile,
            user: {
              email,
              fullName,
              status: UserStatus.ACTIVE,
            },
          });
        }
        throw new ConflictException('EMAIL_ALREADY_REGISTERED');
      }

      const latest = await tx.salesAgentProfile.findFirst({
        orderBy: { agentNumber: 'desc' },
        select: { agentNumber: true },
      });
      const agentNumber = nextAgentNumber(latest?.agentNumber);
      const passwordHash = await bcrypt.hash(input.password, 12);
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          fullName,
          role: PlatformRole.SALES_AGENT,
          tenantId: null,
          status: UserStatus.ACTIVE,
        },
      });
      const profile = await tx.salesAgentProfile.create({
        data: {
          userId: user.id,
          agentNumber,
          applicationStatus: SalesAgentApplicationStatus.PENDING,
        },
      });
      await tx.salesAuditEvent.create({
        data: {
          action: SalesAuditAction.AGENT_REGISTER,
          salesAgentUserId: user.id,
        },
      });
      return this.toView({
        ...profile,
        user: {
          email: user.email,
          fullName: user.fullName,
          status: user.status,
        },
      });
    });
  }

  async approve(
    agentUserId: string,
    ratePercent: string,
    actorUserId: string,
  ): Promise<SalesAgentView> {
    const rate = this.parseRate(ratePercent);
    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.salesAgentProfile.findUnique({
        where: { userId: agentUserId },
      });
      if (!profile) {
        throw new NotFoundException('SALES_AGENT_NOT_FOUND');
      }
      if (
        profile.applicationStatus !== SalesAgentApplicationStatus.PENDING &&
        profile.applicationStatus !== SalesAgentApplicationStatus.APPROVED
      ) {
        throw new ConflictException('SALES_AGENT_NOT_APPROVABLE');
      }
      const inviteCode = await this.allocateInviteCode(tx);
      const updated = await tx.salesAgentProfile.update({
        where: { userId: agentUserId },
        data: {
          applicationStatus: SalesAgentApplicationStatus.APPROVED,
          commissionRatePercent: rate,
          inviteCode,
          approvedAt: new Date(),
          rejectedAt: null,
          rejectionReason: null,
          suspendedAt: null,
        },
        include: {
          user: { select: { email: true, fullName: true, status: true } },
        },
      });
      await tx.salesAuditEvent.create({
        data: {
          action: SalesAuditAction.AGENT_APPROVE,
          actorUserId,
          salesAgentUserId: agentUserId,
          metadataJson: { ratePercent: rate.toFixed(2), inviteCode },
        },
      });
      return this.toView(updated);
    });
  }

  async reject(
    agentUserId: string,
    actorUserId: string,
    reason?: string,
  ): Promise<SalesAgentView> {
    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.salesAgentProfile.findUnique({
        where: { userId: agentUserId },
        include: {
          user: { select: { email: true, fullName: true, status: true } },
        },
      });
      if (!profile) {
        throw new NotFoundException('SALES_AGENT_NOT_FOUND');
      }
      const updated = await tx.salesAgentProfile.update({
        where: { userId: agentUserId },
        data: {
          applicationStatus: SalesAgentApplicationStatus.REJECTED,
          rejectedAt: new Date(),
          rejectionReason: reason?.trim() || null,
          inviteCode: null,
          commissionRatePercent: null,
        },
        include: {
          user: { select: { email: true, fullName: true, status: true } },
        },
      });
      await tx.user.update({
        where: { id: agentUserId },
        data: { status: UserStatus.DISABLED },
      });
      await tx.salesAuditEvent.create({
        data: {
          action: SalesAuditAction.AGENT_REJECT,
          actorUserId,
          salesAgentUserId: agentUserId,
          metadataJson: { reason: reason ?? null },
        },
      });
      return this.toView({
        ...updated,
        user: { ...updated.user, status: UserStatus.DISABLED },
      });
    });
  }

  async createApproved(
    input: {
      email: string;
      password: string;
      fullName: string;
      ratePercent: string;
    },
    actorUserId: string,
  ): Promise<SalesAgentView> {
    const registered = await this.register({
      email: input.email,
      password: input.password,
      fullName: input.fullName,
    });
    return this.approve(registered.userId, input.ratePercent, actorUserId);
  }

  async suspend(
    agentUserId: string,
    actorUserId: string,
  ): Promise<SalesAgentView> {
    return this.setSuspended(agentUserId, actorUserId, true);
  }

  async unsuspend(
    agentUserId: string,
    actorUserId: string,
  ): Promise<SalesAgentView> {
    return this.setSuspended(agentUserId, actorUserId, false);
  }

  async setRate(
    agentUserId: string,
    ratePercent: string,
    actorUserId: string,
  ): Promise<SalesAgentView> {
    const rate = this.parseRate(ratePercent);
    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.salesAgentProfile.findUnique({
        where: { userId: agentUserId },
      });
      if (!profile) {
        throw new NotFoundException('SALES_AGENT_NOT_FOUND');
      }
      if (profile.applicationStatus !== SalesAgentApplicationStatus.APPROVED) {
        throw new ConflictException('SALES_AGENT_NOT_APPROVED');
      }
      const updated = await tx.salesAgentProfile.update({
        where: { userId: agentUserId },
        data: { commissionRatePercent: rate },
        include: {
          user: { select: { email: true, fullName: true, status: true } },
        },
      });
      await tx.salesAuditEvent.create({
        data: {
          action: SalesAuditAction.AGENT_RATE_CHANGE,
          actorUserId,
          salesAgentUserId: agentUserId,
          metadataJson: { ratePercent: rate.toFixed(2) },
        },
      });
      return this.toView(updated);
    });
  }

  async rotateInviteCode(
    agentUserId: string,
    actorUserId: string,
  ): Promise<SalesAgentView> {
    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.salesAgentProfile.findUnique({
        where: { userId: agentUserId },
      });
      if (!profile) {
        throw new NotFoundException('SALES_AGENT_NOT_FOUND');
      }
      if (profile.applicationStatus !== SalesAgentApplicationStatus.APPROVED) {
        throw new ConflictException('SALES_AGENT_NOT_APPROVED');
      }
      const inviteCode = await this.allocateInviteCode(tx);
      const updated = await tx.salesAgentProfile.update({
        where: { userId: agentUserId },
        data: { inviteCode },
        include: {
          user: { select: { email: true, fullName: true, status: true } },
        },
      });
      await tx.salesAuditEvent.create({
        data: {
          action: SalesAuditAction.INVITE_ROTATE,
          actorUserId,
          salesAgentUserId: agentUserId,
          metadataJson: { inviteCode },
        },
      });
      return this.toView(updated);
    });
  }

  async getByUserId(agentUserId: string): Promise<SalesAgentView> {
    const profile = await this.prisma.salesAgentProfile.findUnique({
      where: { userId: agentUserId },
      include: {
        user: { select: { email: true, fullName: true, status: true } },
      },
    });
    if (!profile) {
      throw new NotFoundException('SALES_AGENT_NOT_FOUND');
    }
    return this.toView(profile);
  }

  async listForAdmin(
    status?: SalesAgentApplicationStatus,
  ): Promise<SalesAgentView[]> {
    const rows = await this.prisma.salesAgentProfile.findMany({
      where: status ? { applicationStatus: status } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { email: true, fullName: true, status: true } },
      },
    });
    return rows.map((row) => this.toView(row));
  }

  async updateBank(
    agentUserId: string,
    bank: {
      bankName: string;
      bankAccountNumber: string;
      bankAccountName: string;
    },
  ): Promise<SalesAgentView> {
    const bankName = bank.bankName.trim();
    const bankAccountNumber = bank.bankAccountNumber.trim();
    const bankAccountName = bank.bankAccountName.trim();
    if (!bankName || !bankAccountNumber || !bankAccountName) {
      throw new BadRequestException('BANK_FIELDS_REQUIRED');
    }
    const updated = await this.prisma.salesAgentProfile.update({
      where: { userId: agentUserId },
      data: { bankName, bankAccountNumber, bankAccountName },
      include: {
        user: { select: { email: true, fullName: true, status: true } },
      },
    });
    return this.toView(updated);
  }

  private async setSuspended(
    agentUserId: string,
    actorUserId: string,
    suspended: boolean,
  ): Promise<SalesAgentView> {
    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.salesAgentProfile.findUnique({
        where: { userId: agentUserId },
      });
      if (!profile) {
        throw new NotFoundException('SALES_AGENT_NOT_FOUND');
      }
      if (profile.applicationStatus !== SalesAgentApplicationStatus.APPROVED) {
        throw new ConflictException('SALES_AGENT_NOT_APPROVED');
      }
      const updated = await tx.salesAgentProfile.update({
        where: { userId: agentUserId },
        data: { suspendedAt: suspended ? new Date() : null },
        include: {
          user: { select: { email: true, fullName: true, status: true } },
        },
      });
      await tx.salesAuditEvent.create({
        data: {
          action: suspended
            ? SalesAuditAction.AGENT_SUSPEND
            : SalesAuditAction.AGENT_UNSUSPEND,
          actorUserId,
          salesAgentUserId: agentUserId,
        },
      });
      return this.toView(updated);
    });
  }

  private parseRate(ratePercent: string): Prisma.Decimal {
    let rate: Prisma.Decimal;
    try {
      rate = new Prisma.Decimal(ratePercent);
    } catch {
      throw new BadRequestException('INVALID_COMMISSION_RATE');
    }
    if (rate.lt('0.01') || rate.gt('50')) {
      throw new BadRequestException('COMMISSION_RATE_OUT_OF_RANGE');
    }
    return rate.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  }

  private async allocateInviteCode(
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = generateInviteCode();
      const clash = await tx.salesAgentProfile.findFirst({
        where: { inviteCode: code },
        select: { userId: true },
      });
      if (!clash) {
        return code;
      }
    }
    throw new ConflictException('INVITE_CODE_ALLOCATION_FAILED');
  }

  private toView(profile: {
    userId: string;
    agentNumber: string;
    applicationStatus: SalesAgentApplicationStatus;
    commissionRatePercent: Prisma.Decimal | null;
    inviteCode: string | null;
    suspendedAt: Date | null;
    availableThb: Prisma.Decimal;
    pendingWithdrawThb: Prisma.Decimal;
    bankName: string | null;
    bankAccountNumber: string | null;
    bankAccountName: string | null;
    user: { email: string; fullName: string; status: UserStatus };
  }): SalesAgentView {
    return {
      userId: profile.userId,
      agentNumber: profile.agentNumber,
      email: profile.user.email,
      fullName: profile.user.fullName,
      applicationStatus: profile.applicationStatus,
      commissionRatePercent: profile.commissionRatePercent
        ? profile.commissionRatePercent.toFixed(2)
        : null,
      inviteCode: profile.inviteCode,
      suspended: profile.suspendedAt != null,
      availableThb: profile.availableThb.toFixed(2),
      pendingWithdrawThb: profile.pendingWithdrawThb.toFixed(2),
      bankName: profile.bankName,
      bankAccountNumber: profile.bankAccountNumber,
      bankAccountName: profile.bankAccountName,
    };
  }
}
