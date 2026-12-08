import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  LedgerDirection,
  MdmCreditPurchaseStatus,
  PlatformRole,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  PAYMENT_GATEWAY,
  ParsedWebhookEvent,
  PaymentGatewayPort,
} from '../common/payments/payment-gateway.port';
import { TenantContext } from '../common/tenant/tenant-context';
import { PrismaService } from '../prisma/prisma.service';
import { SalesCommissionService } from '../sales/sales-commission.service';
import { MdmCreditCatalogService } from './mdm-credit-catalog.service';
import { MdmCreditWalletService } from './mdm-credit-wallet.service';

export const MDM_CREDIT_PURCHASE_TTL_MS = 30 * 60 * 1000;
export const MDM_CREDIT_LOW_BALANCE = 5;

export type PurchaseView = {
  id: string;
  tenantId: string;
  packageCode: string;
  packageNameTh: string;
  baseCredits: number;
  bonusPercent: number;
  totalCredits: number;
  priceThb: string;
  status: MdmCreditPurchaseStatus;
  provider: string;
  providerRef: string | null;
  qrPayload: unknown;
  expiresAt: Date;
  createdAt: Date;
};

@Injectable()
export class MdmCreditPurchaseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: MdmCreditCatalogService,
    private readonly wallet: MdmCreditWalletService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGatewayPort,
    private readonly salesCommissions: SalesCommissionService,
  ) {}

  async createPurchase(
    ctx: TenantContext,
    packageId: string,
    idempotencyKey: string | undefined,
  ): Promise<PurchaseView> {
    const tenantId = this.requireTenant(ctx);
    this.assertOwner(ctx);
    const key = this.requireIdempotencyKey(idempotencyKey);

    const existing = await this.prisma.mdmCreditPurchase.findUnique({
      where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: key } },
    });
    if (existing) {
      return this.toView(await this.expireIfNeeded(existing));
    }

    await this.expireStalePending(tenantId);

    const pending = await this.prisma.mdmCreditPurchase.findFirst({
      where: {
        tenantId,
        status: MdmCreditPurchaseStatus.AWAITING_PROVIDER,
      },
    });
    if (pending) {
      const still = await this.expireIfNeeded(pending);
      if (still.status === MdmCreditPurchaseStatus.AWAITING_PROVIDER) {
        throw new ConflictException('MDM_CREDIT_PURCHASE_PENDING');
      }
    }

    const pkg = await this.catalog.getActiveById(packageId);
    const purchaseId = randomUUID();
    const expiresAt = new Date(Date.now() + MDM_CREDIT_PURCHASE_TTL_MS);

    const providerIntent = await this.gateway.createPromptPayIntent({
      tenantId,
      intentId: purchaseId,
      amount: pkg.priceThb,
      currency: 'THB',
    });

    const created = await this.prisma.mdmCreditPurchase.create({
      data: {
        id: purchaseId,
        tenantId,
        packageId: pkg.id,
        packageCode: pkg.code,
        packageNameTh: pkg.nameTh,
        baseCredits: pkg.baseCredits,
        bonusPercent: pkg.bonusPercent,
        totalCredits: pkg.totalCredits,
        priceThb: new Prisma.Decimal(pkg.priceThb),
        status: MdmCreditPurchaseStatus.AWAITING_PROVIDER,
        idempotencyKey: key,
        provider: providerIntent.provider,
        providerRef: providerIntent.providerRef,
        qrPayloadJson: providerIntent.qrPayload as Prisma.InputJsonValue,
        expiresAt,
        createdByUserId: ctx.userId,
      },
    });

    return this.toView(created);
  }

  async getPending(ctx: TenantContext): Promise<PurchaseView | null> {
    const tenantId = this.requireTenant(ctx);
    await this.expireStalePending(tenantId);
    const row = await this.prisma.mdmCreditPurchase.findFirst({
      where: {
        tenantId,
        status: MdmCreditPurchaseStatus.AWAITING_PROVIDER,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!row) {
      return null;
    }
    await this.reconcileFromProviderIfNeeded(row);
    const stillPending = await this.prisma.mdmCreditPurchase.findFirst({
      where: {
        tenantId,
        status: MdmCreditPurchaseStatus.AWAITING_PROVIDER,
      },
      orderBy: { createdAt: 'desc' },
    });
    return stillPending ? this.toView(stillPending) : null;
  }

  async getWalletSummary(ctx: TenantContext): Promise<{
    availableCredits: number;
    reservedCredits: number;
    lowBalance: boolean;
  }> {
    const tenantId = this.requireTenant(ctx);
    const wallet = await this.wallet.getWallet(tenantId);
    return {
      availableCredits: wallet.availableCredits,
      reservedCredits: wallet.reservedCredits,
      lowBalance: wallet.availableCredits <= MDM_CREDIT_LOW_BALANCE,
    };
  }

  async listWalletTxns(
    ctx: TenantContext,
    take = 50,
  ): Promise<
    Array<{
      id: string;
      type: string;
      availableDelta: number;
      reservedDelta: number;
      availableAfter: number;
      reservedAfter: number;
      displayRef: string | null;
      reason: string | null;
      createdAt: Date;
    }>
  > {
    const tenantId = this.requireTenant(ctx);
    const rows = await this.prisma.mdmCreditWalletTxn.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(take, 1), 100),
    });
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      availableDelta: r.availableDelta,
      reservedDelta: r.reservedDelta,
      availableAfter: r.availableAfter,
      reservedAfter: r.reservedAfter,
      displayRef: r.displayRef,
      reason: r.reason,
      createdAt: r.createdAt,
    }));
  }

  /**
   * Returns null when providerRef is not an MDM credit purchase.
   */
  async trySettleFromWebhook(event: ParsedWebhookEvent): Promise<{
    purchaseId: string;
    tenantId: string;
    status: MdmCreditPurchaseStatus;
    replay: boolean;
  } | null> {
    const purchase = await this.prisma.mdmCreditPurchase.findFirst({
      where: { providerRef: event.providerRef },
    });
    if (!purchase) {
      return null;
    }

    // Already settled (webhook or reconcile) — idempotent replay for any later event id.
    if (purchase.status === MdmCreditPurchaseStatus.SUCCEEDED) {
      await this.salesCommissions.accrueForPurchase(purchase.id);
      return {
        purchaseId: purchase.id,
        tenantId: purchase.tenantId,
        status: purchase.status,
        replay: true,
      };
    }

    if (purchase.providerEventId === event.providerEventId) {
      return {
        purchaseId: purchase.id,
        tenantId: purchase.tenantId,
        status: purchase.status,
        replay: true,
      };
    }

    if (
      purchase.providerEventId &&
      purchase.providerEventId !== event.providerEventId
    ) {
      throw new ConflictException('MDM_CREDIT_PURCHASE_ALREADY_SETTLED');
    }

    const expired = await this.expireIfNeeded(purchase);
    if (expired.status === MdmCreditPurchaseStatus.EXPIRED) {
      throw new ConflictException('MDM_CREDIT_PURCHASE_EXPIRED');
    }
    if (expired.status === MdmCreditPurchaseStatus.SUCCEEDED) {
      await this.salesCommissions.accrueForPurchase(expired.id);
      return {
        purchaseId: expired.id,
        tenantId: expired.tenantId,
        status: expired.status,
        replay: true,
      };
    }
    if (expired.status !== MdmCreditPurchaseStatus.AWAITING_PROVIDER) {
      throw new ConflictException('MDM_CREDIT_PURCHASE_NOT_AWAITING');
    }

    const amount = new Prisma.Decimal(event.amount);
    if (expired.priceThb.toFixed(2) !== amount.toFixed(2)) {
      throw new UnprocessableEntityException(
        'Webhook amount does not match MDM credit purchase amount.',
      );
    }

    if (event.status === 'FAILED') {
      const failed = await this.prisma.mdmCreditPurchase.update({
        where: { id: expired.id },
        data: {
          status: MdmCreditPurchaseStatus.CANCELLED,
          providerEventId: event.providerEventId,
        },
      });
      return {
        purchaseId: failed.id,
        tenantId: failed.tenantId,
        status: failed.status,
        replay: false,
      };
    }

    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.mdmCreditPurchase.findFirst({
        where: { id: expired.id },
      });
      if (
        !locked ||
        locked.status !== MdmCreditPurchaseStatus.AWAITING_PROVIDER
      ) {
        return;
      }
      if (locked.providerEventId === event.providerEventId) {
        return;
      }

      await tx.mdmCreditPurchase.update({
        where: { id: locked.id },
        data: {
          status: MdmCreditPurchaseStatus.SUCCEEDED,
          providerEventId: event.providerEventId,
        },
      });

      await tx.mdmCreditMoneyLedgerEntry.createMany({
        data: [
          {
            tenantId: locked.tenantId,
            purchaseId: locked.id,
            direction: LedgerDirection.DEBIT,
            accountCode: 'SAAS_CASH_CLEARING',
            amount: locked.priceThb,
          },
          {
            tenantId: locked.tenantId,
            purchaseId: locked.id,
            direction: LedgerDirection.CREDIT,
            accountCode: 'SAAS_DEFERRED_REVENUE',
            amount: locked.priceThb,
          },
        ],
      });
    });

    await this.wallet.grantPurchase({
      tenantId: expired.tenantId,
      credits: expired.totalCredits,
      purchaseId: expired.id,
      displayRef: expired.packageNameTh,
    });

    await this.salesCommissions.accrueForPurchase(expired.id);

    return {
      purchaseId: expired.id,
      tenantId: expired.tenantId,
      status: MdmCreditPurchaseStatus.SUCCEEDED,
      replay: false,
    };
  }

  /**
   * When Stripe webhooks miss staging (secret mismatch / delivery gap), the credits
   * page poll still settles via live PaymentIntent retrieve.
   */
  private async reconcileFromProviderIfNeeded(row: {
    id: string;
    providerRef: string | null;
    priceThb: Prisma.Decimal;
    status: MdmCreditPurchaseStatus;
  }): Promise<void> {
    if (
      row.status !== MdmCreditPurchaseStatus.AWAITING_PROVIDER ||
      !row.providerRef
    ) {
      return;
    }
    let live;
    try {
      live = await this.gateway.getPromptPayIntentStatus(row.providerRef);
    } catch {
      return;
    }
    if (live.status !== 'SUCCEEDED') {
      return;
    }
    await this.trySettleFromWebhook({
      providerEventId: `reconcile:${row.providerRef}`,
      providerRef: row.providerRef,
      amount: live.amount,
      status: 'SUCCEEDED',
    });
  }

  private async expireStalePending(tenantId: string): Promise<void> {
    const pending = await this.prisma.mdmCreditPurchase.findMany({
      where: {
        tenantId,
        status: MdmCreditPurchaseStatus.AWAITING_PROVIDER,
        expiresAt: { lt: new Date() },
      },
    });
    for (const row of pending) {
      await this.expireIfNeeded(row);
    }
  }

  private async expireIfNeeded<
    T extends {
      id: string;
      status: MdmCreditPurchaseStatus;
      expiresAt: Date;
    },
  >(row: T): Promise<T> {
    if (
      row.status === MdmCreditPurchaseStatus.AWAITING_PROVIDER &&
      row.expiresAt.getTime() <= Date.now()
    ) {
      const updated = await this.prisma.mdmCreditPurchase.update({
        where: { id: row.id },
        data: { status: MdmCreditPurchaseStatus.EXPIRED },
      });
      return updated as unknown as T;
    }
    return row;
  }

  private toView(row: {
    id: string;
    tenantId: string;
    packageCode: string;
    packageNameTh: string;
    baseCredits: number;
    bonusPercent: number;
    totalCredits: number;
    priceThb: Prisma.Decimal;
    status: MdmCreditPurchaseStatus;
    provider: string;
    providerRef: string | null;
    qrPayloadJson: Prisma.JsonValue | null;
    expiresAt: Date;
    createdAt: Date;
  }): PurchaseView {
    return {
      id: row.id,
      tenantId: row.tenantId,
      packageCode: row.packageCode,
      packageNameTh: row.packageNameTh,
      baseCredits: row.baseCredits,
      bonusPercent: row.bonusPercent,
      totalCredits: row.totalCredits,
      priceThb: row.priceThb.toFixed(2),
      status: row.status,
      provider: row.provider,
      providerRef: row.providerRef,
      qrPayload: row.qrPayloadJson,
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
    };
  }

  private requireTenant(ctx: TenantContext): string {
    if (!ctx.tenantId) {
      throw new ForbiddenException('Tenant context required.');
    }
    return ctx.tenantId;
  }

  private assertOwner(ctx: TenantContext): void {
    if (ctx.role !== PlatformRole.MERCHANT_OWNER) {
      throw new ForbiddenException('Only MERCHANT_OWNER can purchase credits.');
    }
  }

  private requireIdempotencyKey(key: string | undefined): string {
    const trimmed = key?.trim();
    if (!trimmed) {
      throw new BadRequestException('Idempotency-Key header is required.');
    }
    return trimmed;
  }
}
