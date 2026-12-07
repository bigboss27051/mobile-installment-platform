import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MdmCreditPurchaseStatus,
  Prisma,
  SalesAuditAction,
  SalesBackfillStatus,
  SalesCommissionSourceType,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { computeCommissionThb } from './sales-commission-math';

@Injectable()
export class SalesCommissionService {
  constructor(private readonly prisma: PrismaService) {}

  async accrueForPurchase(
    purchaseId: string,
  ): Promise<{ accrued: boolean; commissionThb: string | null }> {
    return this.prisma.$transaction(async (tx) => {
      const purchase = await tx.mdmCreditPurchase.findUnique({
        where: { id: purchaseId },
      });
      if (
        !purchase ||
        purchase.status !== MdmCreditPurchaseStatus.SUCCEEDED
      ) {
        return { accrued: false, commissionThb: null };
      }

      const attribution = await tx.tenantSalesAttribution.findFirst({
        where: { tenantId: purchase.tenantId, unboundAt: null },
      });
      if (!attribution) {
        return { accrued: false, commissionThb: null };
      }

      const existing = await tx.salesCommissionEntry.findUnique({
        where: { mdmCreditPurchaseId: purchaseId },
      });
      if (existing) {
        return {
          accrued: false,
          commissionThb: existing.commissionThb.toFixed(2),
        };
      }

      await tx.$queryRaw`
        SELECT 1 FROM sales_agent_profiles
        WHERE user_id = ${attribution.salesAgentUserId}::uuid
        FOR UPDATE
      `;

      const profile = await tx.salesAgentProfile.findUnique({
        where: { userId: attribution.salesAgentUserId },
      });
      if (
        !profile ||
        profile.suspendedAt ||
        profile.commissionRatePercent == null
      ) {
        return { accrued: false, commissionThb: null };
      }

      const commissionThb = computeCommissionThb(
        purchase.priceThb,
        profile.commissionRatePercent,
      );

      await tx.salesCommissionEntry.create({
        data: {
          salesAgentUserId: attribution.salesAgentUserId,
          tenantId: purchase.tenantId,
          sourceType: SalesCommissionSourceType.PURCHASE,
          mdmCreditPurchaseId: purchase.id,
          purchasePriceThb: purchase.priceThb,
          ratePercent: profile.commissionRatePercent,
          commissionThb,
        },
      });

      await tx.salesAgentProfile.update({
        where: { userId: attribution.salesAgentUserId },
        data: {
          availableThb: profile.availableThb.add(commissionThb),
        },
      });

      await tx.salesAuditEvent.create({
        data: {
          action: SalesAuditAction.COMMISSION_ACCRUE,
          salesAgentUserId: attribution.salesAgentUserId,
          tenantId: purchase.tenantId,
          metadataJson: {
            purchaseId: purchase.id,
            commissionThb: commissionThb.toFixed(2),
            sourceType: SalesCommissionSourceType.PURCHASE,
          },
        },
      });

      return { accrued: true, commissionThb: commissionThb.toFixed(2) };
    });
  }

  async listForAgent(salesAgentUserId: string, take = 50) {
    const rows = await this.prisma.salesCommissionEntry.findMany({
      where: { salesAgentUserId },
      orderBy: { createdAt: 'desc' },
      take,
      include: { tenant: { select: { name: true, slug: true } } },
    });
    return rows.map((row) => ({
      tenantName: row.tenant.name,
      tenantSlug: row.tenant.slug,
      sourceType: row.sourceType,
      purchasePriceThb: row.purchasePriceThb.toFixed(2),
      ratePercent: row.ratePercent.toFixed(2),
      commissionThb: row.commissionThb.toFixed(2),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async requestBackfill(input: {
    tenantId: string;
    salesAgentUserId: string;
    requestedByUserId: string;
  }) {
    const attribution = await this.prisma.tenantSalesAttribution.findFirst({
      where: {
        tenantId: input.tenantId,
        salesAgentUserId: input.salesAgentUserId,
        unboundAt: null,
      },
    });
    if (!attribution) {
      throw new BadRequestException('NO_ACTIVE_ATTRIBUTION');
    }
    const pending = await this.prisma.salesCommissionBackfillRequest.findFirst({
      where: {
        tenantId: input.tenantId,
        salesAgentUserId: input.salesAgentUserId,
        status: SalesBackfillStatus.PENDING,
      },
    });
    if (pending) {
      throw new ConflictException('BACKFILL_PENDING_EXISTS');
    }
    const row = await this.prisma.salesCommissionBackfillRequest.create({
      data: {
        tenantId: input.tenantId,
        salesAgentUserId: input.salesAgentUserId,
        requestedByUserId: input.requestedByUserId,
        status: SalesBackfillStatus.PENDING,
      },
    });
    await this.prisma.salesAuditEvent.create({
      data: {
        action: SalesAuditAction.BACKFILL_REQUEST,
        actorUserId: input.requestedByUserId,
        salesAgentUserId: input.salesAgentUserId,
        tenantId: input.tenantId,
        metadataJson: { backfillRequestId: row.id },
      },
    });
    return {
      id: row.id,
      status: row.status,
      tenantId: row.tenantId,
    };
  }

  async approveBackfill(requestId: string, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.salesCommissionBackfillRequest.findUnique({
        where: { id: requestId },
      });
      if (!request) {
        throw new NotFoundException('BACKFILL_NOT_FOUND');
      }
      if (request.status !== SalesBackfillStatus.PENDING) {
        throw new ConflictException('BACKFILL_NOT_PENDING');
      }

      await tx.$queryRaw`
        SELECT 1 FROM sales_agent_profiles
        WHERE user_id = ${request.salesAgentUserId}::uuid
        FOR UPDATE
      `;
      const profile = await tx.salesAgentProfile.findUnique({
        where: { userId: request.salesAgentUserId },
      });
      if (!profile || profile.commissionRatePercent == null) {
        throw new BadRequestException('SALES_AGENT_RATE_REQUIRED');
      }

      const purchases = await tx.mdmCreditPurchase.findMany({
        where: {
          tenantId: request.tenantId,
          status: MdmCreditPurchaseStatus.SUCCEEDED,
          salesCommissionEntry: null,
        },
      });

      let total = new Prisma.Decimal(0);
      for (const purchase of purchases) {
        const commissionThb = computeCommissionThb(
          purchase.priceThb,
          profile.commissionRatePercent,
        );
        await tx.salesCommissionEntry.create({
          data: {
            salesAgentUserId: request.salesAgentUserId,
            tenantId: request.tenantId,
            sourceType: SalesCommissionSourceType.BACKFILL,
            mdmCreditPurchaseId: purchase.id,
            purchasePriceThb: purchase.priceThb,
            ratePercent: profile.commissionRatePercent,
            commissionThb,
            backfillRequestId: request.id,
          },
        });
        total = total.add(commissionThb);
      }

      if (total.gt(0)) {
        await tx.salesAgentProfile.update({
          where: { userId: request.salesAgentUserId },
          data: { availableThb: profile.availableThb.add(total) },
        });
      }

      const updated = await tx.salesCommissionBackfillRequest.update({
        where: { id: request.id },
        data: {
          status: SalesBackfillStatus.APPROVED,
          resolvedAt: new Date(),
          resolvedByUserId: actorUserId,
        },
      });

      await tx.salesAuditEvent.create({
        data: {
          action: SalesAuditAction.BACKFILL_APPROVE,
          actorUserId,
          salesAgentUserId: request.salesAgentUserId,
          tenantId: request.tenantId,
          metadataJson: {
            backfillRequestId: request.id,
            entries: purchases.length,
            totalThb: total.toFixed(2),
          },
        },
      });

      return {
        id: updated.id,
        status: updated.status,
        entriesCreated: purchases.length,
        totalThb: total.toFixed(2),
      };
    });
  }

  async rejectBackfill(
    requestId: string,
    actorUserId: string,
    reason?: string,
  ) {
    const request = await this.prisma.salesCommissionBackfillRequest.findUnique({
      where: { id: requestId },
    });
    if (!request) {
      throw new NotFoundException('BACKFILL_NOT_FOUND');
    }
    if (request.status !== SalesBackfillStatus.PENDING) {
      throw new ConflictException('BACKFILL_NOT_PENDING');
    }
    const updated = await this.prisma.salesCommissionBackfillRequest.update({
      where: { id: requestId },
      data: {
        status: SalesBackfillStatus.REJECTED,
        resolvedAt: new Date(),
        resolvedByUserId: actorUserId,
        rejectReason: reason?.trim() || null,
      },
    });
    await this.prisma.salesAuditEvent.create({
      data: {
        action: SalesAuditAction.BACKFILL_REJECT,
        actorUserId,
        salesAgentUserId: request.salesAgentUserId,
        tenantId: request.tenantId,
        metadataJson: { reason: reason ?? null },
      },
    });
    return { id: updated.id, status: updated.status };
  }

  async listPendingBackfills() {
    return this.prisma.salesCommissionBackfillRequest.findMany({
      where: { status: SalesBackfillStatus.PENDING },
      orderBy: { createdAt: 'asc' },
      include: {
        tenant: { select: { name: true, slug: true } },
        salesAgent: {
          select: {
            salesAgentProfile: { select: { agentNumber: true } },
          },
        },
      },
    });
  }
}
