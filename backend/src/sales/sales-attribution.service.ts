import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  SalesAgentApplicationStatus,
  SalesAttributionBoundVia,
  SalesAuditAction,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export type AttributionView = {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  agentNumber: string;
  salesAgentUserId: string;
  boundVia: SalesAttributionBoundVia;
  boundAt: string;
  inviteCodeUsed: string | null;
};

@Injectable()
export class SalesAttributionService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveActiveInviteCode(rawCode: string) {
    const inviteCode = rawCode.trim().toUpperCase();
    if (!inviteCode) {
      return null;
    }
    return this.prisma.salesAgentProfile.findFirst({
      where: {
        inviteCode,
        applicationStatus: SalesAgentApplicationStatus.APPROVED,
        suspendedAt: null,
      },
    });
  }

  async bindTenant(input: {
    tenantId: string;
    inviteCode: string;
    via: SalesAttributionBoundVia;
    actorUserId?: string;
    tx?: Prisma.TransactionClient;
  }): Promise<AttributionView> {
    const run = async (tx: Prisma.TransactionClient) => {
      const agent = await this.resolveActiveInviteCodeWithClient(
        tx,
        input.inviteCode,
      );
      if (!agent) {
        throw new BadRequestException('INVITE_INVALID');
      }
      const existing = await tx.tenantSalesAttribution.findFirst({
        where: { tenantId: input.tenantId, unboundAt: null },
      });
      if (existing) {
        throw new ConflictException('TENANT_ALREADY_ATTRIBUTED');
      }
      const row = await tx.tenantSalesAttribution.create({
        data: {
          tenantId: input.tenantId,
          salesAgentUserId: agent.userId,
          boundVia: input.via,
          inviteCodeUsed: agent.inviteCode,
        },
      });
      await tx.salesAuditEvent.create({
        data: {
          action: SalesAuditAction.ATTRIBUTION_BIND,
          actorUserId: input.actorUserId,
          salesAgentUserId: agent.userId,
          tenantId: input.tenantId,
          metadataJson: { via: input.via, inviteCode: agent.inviteCode },
        },
      });
      const tenant = await tx.tenant.findUnique({
        where: { id: input.tenantId },
        select: { name: true, slug: true },
      });
      return {
        tenantId: input.tenantId,
        tenantName: tenant?.name ?? '',
        tenantSlug: tenant?.slug ?? '',
        agentNumber: agent.agentNumber,
        salesAgentUserId: agent.userId,
        boundVia: row.boundVia,
        boundAt: row.boundAt.toISOString(),
        inviteCodeUsed: row.inviteCodeUsed,
      } satisfies AttributionView;
    };

    if (input.tx) {
      return run(input.tx);
    }
    return this.prisma.$transaction(run);
  }

  /**
   * Soft-bind used by register-owner: invalid codes do not fail registration.
   */
  async tryBindOnRegister(
    tx: Prisma.TransactionClient,
    tenantId: string,
    inviteCode: string | undefined,
    actorUserId: string,
  ): Promise<{ bound: boolean; warning: string | null }> {
    if (!inviteCode?.trim()) {
      return { bound: false, warning: null };
    }
    const agent = await this.resolveActiveInviteCodeWithClient(tx, inviteCode);
    if (!agent) {
      return { bound: false, warning: 'INVITE_INVALID' };
    }
    const existing = await tx.tenantSalesAttribution.findFirst({
      where: { tenantId, unboundAt: null },
    });
    if (existing) {
      return { bound: false, warning: 'TENANT_ALREADY_ATTRIBUTED' };
    }
    await tx.tenantSalesAttribution.create({
      data: {
        tenantId,
        salesAgentUserId: agent.userId,
        boundVia: SalesAttributionBoundVia.REGISTER_REF,
        inviteCodeUsed: agent.inviteCode,
      },
    });
    await tx.salesAuditEvent.create({
      data: {
        action: SalesAuditAction.ATTRIBUTION_BIND,
        actorUserId,
        salesAgentUserId: agent.userId,
        tenantId,
        metadataJson: {
          via: SalesAttributionBoundVia.REGISTER_REF,
          inviteCode: agent.inviteCode,
        },
      },
    });
    return { bound: true, warning: null };
  }

  async reassign(
    tenantId: string,
    newAgentUserId: string,
    actorUserId: string,
  ): Promise<AttributionView> {
    return this.prisma.$transaction(async (tx) => {
      const agent = await tx.salesAgentProfile.findUnique({
        where: { userId: newAgentUserId },
      });
      if (
        !agent ||
        agent.applicationStatus !== SalesAgentApplicationStatus.APPROVED ||
        agent.suspendedAt
      ) {
        throw new NotFoundException('SALES_AGENT_NOT_FOUND');
      }
      const current = await tx.tenantSalesAttribution.findFirst({
        where: { tenantId, unboundAt: null },
      });
      if (current) {
        await tx.tenantSalesAttribution.update({
          where: { id: current.id },
          data: {
            unboundAt: new Date(),
            unboundReason: 'SA_REASSIGN',
          },
        });
        await tx.salesAuditEvent.create({
          data: {
            action: SalesAuditAction.ATTRIBUTION_UNBIND,
            actorUserId,
            salesAgentUserId: current.salesAgentUserId,
            tenantId,
            metadataJson: { reason: 'SA_REASSIGN' },
          },
        });
      }
      const row = await tx.tenantSalesAttribution.create({
        data: {
          tenantId,
          salesAgentUserId: newAgentUserId,
          boundVia: SalesAttributionBoundVia.SA_ASSIGN,
          inviteCodeUsed: null,
        },
      });
      await tx.salesAuditEvent.create({
        data: {
          action: SalesAuditAction.ATTRIBUTION_BIND,
          actorUserId,
          salesAgentUserId: newAgentUserId,
          tenantId,
          metadataJson: { via: SalesAttributionBoundVia.SA_ASSIGN },
        },
      });
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true, slug: true },
      });
      return {
        tenantId,
        tenantName: tenant?.name ?? '',
        tenantSlug: tenant?.slug ?? '',
        agentNumber: agent.agentNumber,
        salesAgentUserId: newAgentUserId,
        boundVia: row.boundVia,
        boundAt: row.boundAt.toISOString(),
        inviteCodeUsed: row.inviteCodeUsed,
      };
    });
  }

  async getActiveForTenant(tenantId: string): Promise<AttributionView | null> {
    const row = await this.prisma.tenantSalesAttribution.findFirst({
      where: { tenantId, unboundAt: null },
      include: {
        salesAgent: {
          include: { salesAgentProfile: true },
        },
        tenant: { select: { name: true, slug: true } },
      },
    });
    if (!row?.salesAgent.salesAgentProfile) {
      return null;
    }
    return {
      tenantId,
      tenantName: row.tenant.name,
      tenantSlug: row.tenant.slug,
      agentNumber: row.salesAgent.salesAgentProfile.agentNumber,
      salesAgentUserId: row.salesAgentUserId,
      boundVia: row.boundVia,
      boundAt: row.boundAt.toISOString(),
      inviteCodeUsed: row.inviteCodeUsed,
    };
  }

  async listForAgent(salesAgentUserId: string): Promise<AttributionView[]> {
    const rows = await this.prisma.tenantSalesAttribution.findMany({
      where: { salesAgentUserId, unboundAt: null },
      orderBy: { boundAt: 'desc' },
      include: { tenant: { select: { name: true, slug: true } } },
    });
    const profile = await this.prisma.salesAgentProfile.findUnique({
      where: { userId: salesAgentUserId },
      select: { agentNumber: true },
    });
    return rows.map((row) => ({
      tenantId: row.tenantId,
      tenantName: row.tenant.name,
      tenantSlug: row.tenant.slug,
      agentNumber: profile?.agentNumber ?? '',
      salesAgentUserId: row.salesAgentUserId,
      boundVia: row.boundVia,
      boundAt: row.boundAt.toISOString(),
      inviteCodeUsed: row.inviteCodeUsed,
    }));
  }

  private async resolveActiveInviteCodeWithClient(
    tx: Prisma.TransactionClient,
    rawCode: string,
  ) {
    const inviteCode = rawCode.trim().toUpperCase();
    if (!inviteCode) {
      return null;
    }
    return tx.salesAgentProfile.findFirst({
      where: {
        inviteCode,
        applicationStatus: SalesAgentApplicationStatus.APPROVED,
        suspendedAt: null,
      },
    });
  }
}
