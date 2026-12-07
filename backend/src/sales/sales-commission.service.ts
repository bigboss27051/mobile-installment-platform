import { Injectable } from '@nestjs/common';
import {
  MdmCreditPurchaseStatus,
  Prisma,
  SalesAuditAction,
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
}
