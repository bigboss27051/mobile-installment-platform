import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ContractStatus,
  LedgerDirection,
  LedgerDomain,
  PaymentIntentStatus,
  PaymentTransaction,
  PaymentTransactionStatus,
  PlatformRole,
  Prisma,
  ScheduleItemStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  PAYMENT_GATEWAY,
  PaymentGatewayPort,
} from '../common/payments/payment-gateway.port';
import {
  IgnorableStripeEventError,
  StripePaymentAdapter,
} from '../common/payments/stripe-payment.adapter';
import { allocateFifo } from '../common/payments/allocate-fifo';
import { imeiUnitBranchFilter } from '../common/authz/branch-scope';
import { parseThbMoneyString } from '../common/schedule/money';
import { TenantContext } from '../common/tenant/tenant-context';
import { PaymentUnlockOrchestrator } from '../devices/payment-unlock.orchestrator';
import { LineNotifyService } from '../line/line-notify.service';
import { MdmCreditPurchaseService } from '../mdm-credits/mdm-credit-purchase.service';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentAccountService } from './payment-account.service';
import { INSTALLMENT_INTENT_TTL_MS } from './payment-intent-ttl';
import { buildPromptPayEmvPayload } from './promptpay-qr';

type PaymentIntentRecord = Prisma.PaymentIntentGetPayload<
  Record<string, never>
>;

type WebhookIntentLock = Pick<
  PaymentIntentRecord,
  | 'id'
  | 'tenantId'
  | 'contractId'
  | 'amount'
  | 'status'
  | 'provider'
  | 'providerRef'
>;

type SlipIntentLock = WebhookIntentLock & { expiresAt: Date };

type ScheduleItemAllocationRow = {
  id: string;
  seq: number;
  totalDue: Prisma.Decimal;
  amountPaid: Prisma.Decimal;
  status: ScheduleItemStatus;
};

export type PaymentIntentResponse = {
  id: string;
  tenantId: string;
  contractId: string;
  amount: string;
  currency: string;
  idempotencyKey: string;
  status: PaymentIntentStatus;
  provider: string;
  providerRef: string | null;
  qrPayload: unknown;
  createdByUserId: string | null;
  createdByCustomerId: string | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

export type CheckoutSessionResponse = PaymentIntentResponse & {
  clientSecret: string;
};

export type CollectionMethod = 'CASH' | 'TRANSFER' | 'PROMPTPAY_QR';

export type DirectPromptPayQrResponse = {
  payload: string;
  amount: string;
  displayName: string;
  mobileMasked: string;
};

export type StaffCollectionResponse = {
  intentId: string;
  transactionId: string;
  amount: string;
  method: CollectionMethod;
  status: 'SUCCEEDED';
  replay: boolean;
  allocations: { scheduleItemId: string; amount: string }[];
};

const STAFF_COLLECTION_PROVIDER = 'staff';

export type SandboxWebhookSummary = {
  data: {
    providerEventId: string;
    transactionId: string | null;
    amount: string;
    status: PaymentTransactionStatus | PaymentIntentStatus;
    allocations?: { scheduleItemId: string; amount: string }[];
    replay: boolean;
  };
};

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGatewayPort,
    private readonly paymentUnlock: PaymentUnlockOrchestrator,
    private readonly lineNotify: LineNotifyService,
    private readonly mdmCreditPurchases: MdmCreditPurchaseService,
    private readonly paymentAccounts: PaymentAccountService,
  ) {}

  async createIntent(
    ctx: TenantContext,
    contractId: string,
    amountInput: string,
    idempotencyKey: string | undefined,
  ): Promise<PaymentIntentResponse> {
    const tenantId = this.requireTenantId(ctx);
    this.assertCanCreateIntent(ctx);
    const normalizedIdempotencyKey = this.requireIdempotencyKey(idempotencyKey);
    const amount = this.parseIntentAmount(amountInput);

    const contract = await this.prisma.contract.findFirst({
      where: {
        id: contractId,
        tenantId,
        ...(this.isCustomer(ctx)
          ? { customerId: ctx.customerId ?? undefined }
          : imeiUnitBranchFilter(ctx)),
      },
      select: {
        id: true,
        status: true,
      },
    });
    if (!contract) {
      throw new NotFoundException('Contract not found.');
    }

    const existing = await this.findByIdempotencyKey(
      tenantId,
      normalizedIdempotencyKey,
    );
    if (existing) {
      this.assertIdempotencyPayloadMatches(existing, contractId, amount);
      return this.resolveExistingIntent(tenantId, existing);
    }

    if (contract.status !== ContractStatus.ACTIVE) {
      throw new ConflictException(
        'Payment intents can only be created for ACTIVE contracts.',
      );
    }

    const outstanding = await this.computeOutstanding(tenantId, contract.id);
    if (amount.lte(0) || amount.gt(outstanding)) {
      throw new UnprocessableEntityException(
        'Amount must be greater than 0 and not exceed outstanding balance.',
      );
    }

    const intentId = randomUUID();
    let intent: PaymentIntentRecord;
    try {
      intent = await this.prisma.paymentIntent.create({
        data: {
          id: intentId,
          tenantId,
          contractId: contract.id,
          amount,
          currency: 'THB',
          idempotencyKey: normalizedIdempotencyKey,
          status: PaymentIntentStatus.CREATED,
          provider: 'sandbox',
          providerRef: null,
          qrPayloadJson: Prisma.JsonNull,
          createdByUserId: this.isCustomer(ctx) ? null : ctx.userId,
          createdByCustomerId: this.isCustomer(ctx) ? ctx.customerId : null,
          expiresAt: new Date(Date.now() + INSTALLMENT_INTENT_TTL_MS),
        },
      });
    } catch (error: unknown) {
      if (this.isUniqueConstraintViolation(error)) {
        const idempotentIntent = await this.findByIdempotencyKey(
          tenantId,
          normalizedIdempotencyKey,
        );
        if (idempotentIntent) {
          this.assertIdempotencyPayloadMatches(
            idempotentIntent,
            contractId,
            amount,
          );
          return this.resolveExistingIntent(tenantId, idempotentIntent);
        }
      }
      throw error;
    }

    try {
      const providerIntent = await this.gateway.createPromptPayIntent({
        tenantId,
        intentId: intent.id,
        amount: amount.toFixed(2),
        currency: 'THB',
      });

      const updatedIntent = await this.prisma.paymentIntent.update({
        where: { id: intent.id },
        data: {
          status: PaymentIntentStatus.AWAITING_PROVIDER,
          provider: providerIntent.provider,
          providerRef: providerIntent.providerRef,
          qrPayloadJson: providerIntent.qrPayload as Prisma.InputJsonValue,
        },
      });
      return this.toResponse(updatedIntent);
    } catch (error: unknown) {
      await this.markIntentFailed(tenantId, intent.id);
      throw error;
    }
  }

  async createCheckoutSession(
    ctx: TenantContext,
    contractId: string,
    amountInput: string,
    idempotencyKey: string | undefined,
  ): Promise<CheckoutSessionResponse> {
    const tenantId = this.requireTenantId(ctx);
    if (this.isCustomer(ctx)) {
      throw new ForbiddenException(
        'Customers cannot create card checkout sessions.',
      );
    }
    this.requireMutateRole(ctx);
    if (!(this.gateway instanceof StripePaymentAdapter)) {
      throw new BadRequestException(
        'Card checkout requires PAYMENT_PROVIDER=stripe.',
      );
    }
    const normalizedIdempotencyKey = this.requireIdempotencyKey(idempotencyKey);
    const amount = this.parseIntentAmount(amountInput);

    const contract = await this.prisma.contract.findFirst({
      where: {
        id: contractId,
        tenantId,
        ...imeiUnitBranchFilter(ctx),
      },
      select: { id: true, status: true, contractNumber: true },
    });
    if (!contract) {
      throw new NotFoundException('Contract not found.');
    }

    const existing = await this.findByIdempotencyKey(
      tenantId,
      normalizedIdempotencyKey,
    );
    if (existing) {
      this.assertIdempotencyPayloadMatches(existing, contractId, amount);
      return this.toCheckoutResponse(existing);
    }

    if (contract.status !== ContractStatus.ACTIVE) {
      throw new ConflictException(
        'Checkout sessions can only be created for ACTIVE contracts.',
      );
    }

    const outstanding = await this.computeOutstanding(tenantId, contract.id);
    if (amount.lte(0) || amount.gt(outstanding)) {
      throw new UnprocessableEntityException(
        'Amount must be greater than 0 and not exceed outstanding balance.',
      );
    }

    const intentId = randomUUID();
    let intent: PaymentIntentRecord;
    try {
      intent = await this.prisma.paymentIntent.create({
        data: {
          id: intentId,
          tenantId,
          contractId: contract.id,
          amount,
          currency: 'THB',
          idempotencyKey: normalizedIdempotencyKey,
          status: PaymentIntentStatus.CREATED,
          provider: 'stripe',
          providerRef: null,
          qrPayloadJson: Prisma.JsonNull,
          createdByUserId: ctx.userId,
          createdByCustomerId: null,
          expiresAt: new Date(Date.now() + INSTALLMENT_INTENT_TTL_MS),
        },
      });
    } catch (error: unknown) {
      if (this.isUniqueConstraintViolation(error)) {
        const idempotentIntent = await this.findByIdempotencyKey(
          tenantId,
          normalizedIdempotencyKey,
        );
        if (idempotentIntent) {
          this.assertIdempotencyPayloadMatches(
            idempotentIntent,
            contractId,
            amount,
          );
          return this.toCheckoutResponse(idempotentIntent);
        }
      }
      throw error;
    }

    try {
      const session = await this.gateway.createEmbeddedCheckoutSession({
        tenantId,
        intentId: intent.id,
        contractId: contract.id,
        contractNumber: contract.contractNumber,
        amount: amount.toFixed(2),
      });
      const updated = await this.prisma.paymentIntent.update({
        where: { id: intent.id },
        data: {
          status: PaymentIntentStatus.AWAITING_PROVIDER,
          provider: session.provider,
          providerRef: session.providerRef,
          qrPayloadJson: {
            type: 'checkout_form',
            clientSecret: session.clientSecret,
          } as Prisma.InputJsonValue,
        },
      });
      return this.toCheckoutResponse(updated);
    } catch (error: unknown) {
      await this.markIntentFailed(tenantId, intent.id);
      throw error;
    }
  }

  async createDirectPromptPayQr(
    ctx: TenantContext,
    contractId: string,
    amountInput: string,
  ): Promise<DirectPromptPayQrResponse> {
    const tenantId = this.requireTenantId(ctx);
    if (this.isCustomer(ctx)) {
      throw new ForbiddenException(
        'Customers cannot generate merchant PromptPay QR.',
      );
    }
    this.requireMutateRole(ctx);

    const account = await this.paymentAccounts.getConnected(tenantId);
    if (!account) {
      throw new UnprocessableEntityException('PAYMENT_ACCOUNT_REQUIRED');
    }

    const amount = this.parseIntentAmount(amountInput);
    if (amount.lte(0)) {
      throw new UnprocessableEntityException(
        'Amount must be greater than 0 and not exceed outstanding balance.',
      );
    }

    const contract = await this.prisma.contract.findFirst({
      where: { id: contractId, tenantId, ...imeiUnitBranchFilter(ctx) },
      select: { id: true, status: true },
    });
    if (!contract) {
      throw new NotFoundException('Contract not found.');
    }
    if (contract.status !== ContractStatus.ACTIVE) {
      throw new ConflictException(
        'PromptPay QR can only be created for ACTIVE contracts.',
      );
    }

    const outstanding = await this.computeOutstanding(tenantId, contract.id);
    if (amount.gt(outstanding)) {
      throw new UnprocessableEntityException(
        'Amount must be greater than 0 and not exceed outstanding balance.',
      );
    }

    const amountFixed = amount.toFixed(2);
    const payload = buildPromptPayEmvPayload(account.mobile, amountFixed);
    return {
      payload,
      amount: amountFixed,
      displayName: account.displayName,
      mobileMasked: this.paymentAccounts.maskMobile(account.mobile),
    };
  }

  async recordCollection(
    ctx: TenantContext,
    contractId: string,
    amountInput: string,
    method: CollectionMethod,
    idempotencyKey: string | undefined,
  ): Promise<StaffCollectionResponse> {
    const tenantId = this.requireTenantId(ctx);
    if (this.isCustomer(ctx)) {
      throw new ForbiddenException(
        'Customers cannot record counter collections.',
      );
    }
    this.requireMutateRole(ctx);
    const normalizedIdempotencyKey = this.requireIdempotencyKey(idempotencyKey);
    const amount = this.parseIntentAmount(amountInput);
    if (amount.lte(0)) {
      throw new UnprocessableEntityException(
        'Amount must be greater than 0 and not exceed outstanding balance.',
      );
    }

    const contract = await this.prisma.contract.findFirst({
      where: { id: contractId, tenantId, ...imeiUnitBranchFilter(ctx) },
      select: { id: true, status: true },
    });
    if (!contract) {
      throw new NotFoundException('Contract not found.');
    }

    const existing = await this.findByIdempotencyKey(
      tenantId,
      normalizedIdempotencyKey,
    );
    if (existing) {
      this.assertCollectionIdempotency(existing, contractId, amount, method);
      return this.toStaffCollection(existing, true);
    }

    if (contract.status !== ContractStatus.ACTIVE) {
      throw new ConflictException(
        'Collections can only be recorded for ACTIVE contracts.',
      );
    }

    const outstanding = await this.computeOutstanding(tenantId, contract.id);
    if (amount.gt(outstanding)) {
      throw new UnprocessableEntityException(
        'Amount must be greater than 0 and not exceed outstanding balance.',
      );
    }

    const intentId = randomUUID();
    const providerEventId = `staff:${intentId}`;
    try {
      const settled = await this.prisma.$transaction(async (tx) => {
        const scheduleItems = await this.lockScheduleItemsForAllocation(
          tx,
          tenantId,
          contract.id,
        );
        let allocations;
        try {
          allocations = allocateFifo(
            scheduleItems.map((item) => ({
              id: item.id,
              seq: item.seq,
              totalDue: item.totalDue.toFixed(2),
              amountPaid: item.amountPaid.toFixed(2),
              status: item.status,
            })),
            amount.toFixed(2),
          );
        } catch (error: unknown) {
          throw new UnprocessableEntityException(
            error instanceof Error
              ? error.message
              : 'Amount must be greater than 0 and not exceed outstanding balance.',
          );
        }

        const intent = await tx.paymentIntent.create({
          data: {
            id: intentId,
            tenantId,
            contractId: contract.id,
            amount,
            currency: 'THB',
            idempotencyKey: normalizedIdempotencyKey,
            status: PaymentIntentStatus.SUCCEEDED,
            provider: STAFF_COLLECTION_PROVIDER,
            providerRef: method,
            qrPayloadJson: Prisma.JsonNull,
            createdByUserId: ctx.userId,
            createdByCustomerId: null,
            expiresAt: new Date(Date.now() + INSTALLMENT_INTENT_TTL_MS),
          },
        });

        const transaction = await tx.paymentTransaction.create({
          data: {
            tenantId,
            paymentIntentId: intent.id,
            providerEventId,
            amount,
            status: PaymentTransactionStatus.SUCCEEDED,
            rawEventJson: {
              source: 'staff',
              method,
              recordedByUserId: ctx.userId,
            },
            verifiedAt: new Date(),
          },
        });

        for (const allocation of allocations) {
          await tx.paymentScheduleItem.update({
            where: { id: allocation.scheduleItemId },
            data: {
              amountPaid: new Prisma.Decimal(allocation.nextAmountPaid),
              status: allocation.nextStatus,
            },
          });
        }

        if (allocations.length > 0) {
          await tx.allocation.createMany({
            data: allocations.map((allocation) => ({
              tenantId,
              paymentTransactionId: transaction.id,
              scheduleItemId: allocation.scheduleItemId,
              amount: new Prisma.Decimal(allocation.amount),
            })),
          });
        }

        await tx.ledgerEntry.createMany({
          data: [
            {
              tenantId,
              paymentTransactionId: transaction.id,
              domain: LedgerDomain.INSTALLMENT,
              direction: LedgerDirection.DEBIT,
              accountCode: this.ledgerDebitAccountForCollection(method),
              amount,
            },
            {
              tenantId,
              paymentTransactionId: transaction.id,
              domain: LedgerDomain.INSTALLMENT,
              direction: LedgerDirection.CREDIT,
              accountCode: 'INSTALLMENT_RECEIVABLE',
              amount,
            },
          ],
        });

        return { intent, transaction, allocations };
      });

      await this.notifyVerifiedPayment({
        tenantId,
        contractId: contract.id,
        paymentTransactionId: settled.transaction.id,
        amount: amount.toFixed(2),
      });

      return {
        intentId: settled.intent.id,
        transactionId: settled.transaction.id,
        amount: amount.toFixed(2),
        method,
        status: 'SUCCEEDED',
        replay: false,
        allocations: settled.allocations.map((allocation) => ({
          scheduleItemId: allocation.scheduleItemId,
          amount: allocation.amount,
        })),
      };
    } catch (error: unknown) {
      if (error instanceof UnprocessableEntityException) {
        throw error;
      }
      if (this.isUniqueConstraintViolation(error)) {
        const winner = await this.findByIdempotencyKey(
          tenantId,
          normalizedIdempotencyKey,
        );
        if (winner) {
          this.assertCollectionIdempotency(winner, contractId, amount, method);
          return this.toStaffCollection(winner, true);
        }
      }
      throw error;
    }
  }

  async getById(
    ctx: TenantContext,
    intentId: string,
  ): Promise<PaymentIntentResponse> {
    const tenantId = this.requireTenantId(ctx);
    const intent = await this.prisma.paymentIntent.findFirst({
      where: {
        id: intentId,
        tenantId,
        ...(this.isCustomer(ctx)
          ? { contract: { customerId: ctx.customerId ?? undefined } }
          : { contract: { is: imeiUnitBranchFilter(ctx) } }),
      },
    });
    if (!intent) {
      throw new NotFoundException('Payment intent not found.');
    }
    const reconciled = await this.reconcileAwaitingFromProvider(intent);
    return this.toResponse(reconciled);
  }

  /**
   * Best-effort settle for open Stripe/sandbox intents on a contract.
   * Used when Merchant refreshes schedule after a pay that missed webhook.
   */
  async reconcileOpenProviderIntentsForContract(
    tenantId: string,
    contractId: string,
  ): Promise<void> {
    const open = await this.prisma.paymentIntent.findMany({
      where: {
        tenantId,
        contractId,
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        provider: { in: ['sandbox', 'stripe'] },
        providerRef: { not: null },
      },
      // Newest first so a just-paid LINE QR is settled before stale shop QRs.
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    await Promise.all(
      open.map((intent) => this.reconcileAwaitingFromProvider(intent)),
    );
  }

  /** Settle/fail open Stripe intents for a customer (LINE pay/slip without merchant QR). */
  async reconcileOpenProviderIntentsForCustomer(
    tenantId: string,
    customerId: string,
  ): Promise<void> {
    const open = await this.prisma.paymentIntent.findMany({
      where: {
        tenantId,
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        provider: { in: ['sandbox', 'stripe'] },
        providerRef: { not: null },
        contract: { customerId },
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    await Promise.all(
      open.map((intent) => this.reconcileAwaitingFromProvider(intent)),
    );
  }

  /**
   * If Stripe already succeeded but webhook missed (or filtered wrong provider),
   * settle on read so Merchant/LINE poll updates the schedule.
   */
  private async reconcileAwaitingFromProvider(
    intent: PaymentIntentRecord,
  ): Promise<PaymentIntentRecord> {
    if (
      intent.status !== PaymentIntentStatus.AWAITING_PROVIDER ||
      !intent.providerRef ||
      (intent.provider !== 'stripe' && intent.provider !== 'sandbox')
    ) {
      return intent;
    }

    let live;
    try {
      live = await new Promise<
        Awaited<ReturnType<PaymentGatewayPort['getPromptPayIntentStatus']>>
      >((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('provider status reconcile timeout'));
        }, 8_000);
        timer.unref?.();
        void this.gateway
          .getPromptPayIntentStatus(intent.providerRef!)
          .then((status) => {
            clearTimeout(timer);
            resolve(status);
          })
          .catch((error: unknown) => {
            clearTimeout(timer);
            reject(error);
          });
      });
    } catch (error: unknown) {
      this.logger.warn(
        `provider status reconcile failed intent=${intent.id}`,
        error instanceof Error ? error.stack : undefined,
      );
      return intent;
    }

    if (live.status === 'FAILED') {
      await this.prisma.paymentIntent.updateMany({
        where: {
          id: intent.id,
          tenantId: intent.tenantId,
          status: PaymentIntentStatus.AWAITING_PROVIDER,
        },
        data: { status: PaymentIntentStatus.FAILED },
      });
      const failed = await this.prisma.paymentIntent.findFirst({
        where: { id: intent.id, tenantId: intent.tenantId },
      });
      return failed ?? intent;
    }

    if (live.status !== 'SUCCEEDED') {
      return intent;
    }

    const providerEventId = `reconcile:${intent.providerRef}`;
    const existing = await this.findTransactionByProviderEventId(
      providerEventId,
    );
    if (existing) {
      const refreshed = await this.prisma.paymentIntent.findFirst({
        where: { id: intent.id, tenantId: intent.tenantId },
      });
      return refreshed ?? intent;
    }

    try {
      const summary = await this.prisma.$transaction(async (tx) => {
        const locked = await this.lockIntentById(
          tx,
          intent.tenantId,
          intent.id,
        );
        if (!locked) {
          return null;
        }
        const replay = await tx.paymentTransaction.findFirst({
          where: { providerEventId },
        });
        if (replay) {
          return this.toTransactionSummary(replay, true);
        }
        if (locked.status !== PaymentIntentStatus.AWAITING_PROVIDER) {
          const succeeded = await tx.paymentTransaction.findFirst({
            where: {
              paymentIntentId: locked.id,
              status: PaymentTransactionStatus.SUCCEEDED,
            },
          });
          if (succeeded) {
            return this.toTransactionSummary(succeeded, true);
          }
          return null;
        }
        return this.applySucceededSettlement(
          tx,
          locked,
          locked.amount,
          providerEventId,
          {
            source: 'provider_reconcile',
            providerRef: intent.providerRef,
            liveAmount: live.amount,
          } as Prisma.InputJsonValue,
        );
      });

      if (
        summary &&
        'data' in summary &&
        summary.data.status === PaymentTransactionStatus.SUCCEEDED &&
        !summary.data.replay &&
        'tenantId' in summary.data &&
        'contractId' in summary.data
      ) {
        await this.notifyVerifiedPayment({
          tenantId: summary.data.tenantId as string,
          contractId: summary.data.contractId as string,
          paymentTransactionId: summary.data.transactionId,
          amount: summary.data.amount,
        });
      }
    } catch (error: unknown) {
      if (!this.isUniqueConstraintViolation(error)) {
        this.logger.warn(
          `provider reconcile settle failed intent=${intent.id}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }

    const refreshed = await this.prisma.paymentIntent.findFirst({
      where: { id: intent.id, tenantId: intent.tenantId },
    });
    return refreshed ?? intent;
  }

  async settleFromSlip(input: {
    tenantId: string;
    intentId: string;
    storageKey: string;
    mimeType: string;
    byteSize: number;
    lineUserId: string | null;
  }): Promise<SandboxWebhookSummary> {
    const providerEventId = `slip:${input.intentId}`;
    const existing = await this.findTransactionByProviderEventId(
      providerEventId,
    );
    if (existing) {
      return this.toTransactionSummary(existing, true);
    }

    try {
      const summary = await this.prisma.$transaction(async (tx) => {
        const intent = await this.lockIntentById(
          tx,
          input.tenantId,
          input.intentId,
        );
        if (!intent) {
          throw new NotFoundException('Payment intent not found.');
        }

        const slipReplay = await tx.paymentTransaction.findFirst({
          where: { providerEventId },
        });
        if (slipReplay) {
          return this.toTransactionSummary(slipReplay, true);
        }

        if (intent.status === PaymentIntentStatus.SUCCEEDED) {
          const succeeded = await tx.paymentTransaction.findFirst({
            where: {
              paymentIntentId: intent.id,
              status: PaymentTransactionStatus.SUCCEEDED,
            },
          });
          if (succeeded) {
            return this.toTransactionSummary(succeeded, true);
          }
        }

        if (intent.status !== PaymentIntentStatus.AWAITING_PROVIDER) {
          throw new ConflictException('INTENT_NOT_AWAITING');
        }
        if (intent.expiresAt.getTime() <= Date.now()) {
          throw new GoneException('INTENT_EXPIRED');
        }

        await tx.paymentSlipProof.upsert({
          where: { paymentIntentId: intent.id },
          create: {
            id: randomUUID(),
            tenantId: intent.tenantId,
            paymentIntentId: intent.id,
            storageKey: input.storageKey,
            mimeType: input.mimeType,
            byteSize: input.byteSize,
            lineUserId: input.lineUserId,
          },
          update: {
            storageKey: input.storageKey,
            mimeType: input.mimeType,
            byteSize: input.byteSize,
            lineUserId: input.lineUserId,
            uploadedAt: new Date(),
          },
        });

        return this.applySucceededSettlement(
          tx,
          intent,
          intent.amount,
          providerEventId,
          {
            source: 'slip',
            storageKey: input.storageKey,
            mimeType: input.mimeType,
            byteSize: input.byteSize,
            lineUserId: input.lineUserId,
          } as Prisma.InputJsonValue,
        );
      });

      if (
        summary.data.status === PaymentTransactionStatus.SUCCEEDED &&
        !summary.data.replay &&
        'tenantId' in summary.data &&
        'contractId' in summary.data
      ) {
        await this.notifyVerifiedPayment({
          tenantId: summary.data.tenantId as string,
          contractId: summary.data.contractId as string,
          paymentTransactionId: summary.data.transactionId,
          amount: summary.data.amount,
        });
      }

      const {
        tenantId: _t,
        contractId: _c,
        ...publicData
      } = summary.data as {
        providerEventId: string;
        transactionId: string;
        amount: string;
        status: PaymentTransactionStatus;
        allocations: { scheduleItemId: string; amount: string }[];
        replay: boolean;
        tenantId?: string;
        contractId?: string;
      };
      return { data: publicData };
    } catch (error: unknown) {
      if (this.isUniqueConstraintViolation(error)) {
        const replay = await this.findTransactionByProviderEventId(
          providerEventId,
        );
        if (replay) {
          return this.toTransactionSummary(replay, true);
        }
      }
      throw error;
    }
  }

  async handleSandboxWebhook(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<SandboxWebhookSummary | { ignored: true; type: string }> {
    return this.handleProviderWebhook(rawBody, headers);
  }

  async handleProviderWebhook(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<SandboxWebhookSummary | { ignored: true; type: string }> {
    const normalizedHeaders = this.normalizeHeaders(headers);
    if (!this.gateway.verifyWebhookSignature(normalizedHeaders, rawBody)) {
      throw new UnauthorizedException('Invalid payment webhook signature.');
    }

    let event;
    try {
      event = this.gateway.parseWebhookEvent(rawBody);
    } catch (error: unknown) {
      if (error instanceof IgnorableStripeEventError) {
        return { ignored: true, type: error.eventType };
      }
      throw error;
    }
    const amount = this.parseWebhookAmount(event.amount);

    const creditSettle =
      await this.mdmCreditPurchases.trySettleFromWebhook(event);
    if (creditSettle) {
      return {
        paymentIntentId: creditSettle.purchaseId,
        providerEventId: event.providerEventId,
        transactionId: null,
        amount: amount.toFixed(2),
        status: creditSettle.status,
        replay: creditSettle.replay,
      } as unknown as SandboxWebhookSummary;
    }

    const existing = await this.findTransactionByProviderEventId(
      event.providerEventId,
    );
    if (existing) {
      return this.toTransactionSummary(existing, true);
    }

    try {
      const summary = await this.prisma.$transaction(async (tx) => {
        const intent = await this.lockIntentByProviderRef(
          tx,
          event.providerRef,
        );
        if (!intent) {
          throw new NotFoundException('Payment intent not found for webhook.');
        }
        const replay = await tx.paymentTransaction.findFirst({
          where: { providerEventId: event.providerEventId },
        });
        if (replay) {
          return this.toTransactionSummary(replay, true);
        }
        if (intent.status !== PaymentIntentStatus.AWAITING_PROVIDER) {
          const existingSucceeded = await tx.paymentTransaction.findFirst({
            where: {
              paymentIntentId: intent.id,
              status: PaymentTransactionStatus.SUCCEEDED,
            },
          });
          if (existingSucceeded) {
            return this.toTransactionSummary(existingSucceeded, true);
          }
          throw new ConflictException(
            'Payment intent is not awaiting provider confirmation.',
          );
        }
        if (intent.amount.toFixed(2) !== amount.toFixed(2)) {
          throw new UnprocessableEntityException(
            'Webhook amount does not match payment intent amount.',
          );
        }

        if (event.status === 'FAILED') {
          const transaction = await tx.paymentTransaction.create({
            data: {
              tenantId: intent.tenantId,
              paymentIntentId: intent.id,
              providerEventId: event.providerEventId,
              amount,
              status: PaymentTransactionStatus.FAILED,
              rawEventJson: event as unknown as Prisma.InputJsonValue,
              verifiedAt: new Date(),
            },
          });

          await tx.paymentIntent.updateMany({
            where: {
              id: intent.id,
              tenantId: intent.tenantId,
              status: PaymentIntentStatus.AWAITING_PROVIDER,
            },
            data: { status: PaymentIntentStatus.FAILED },
          });

          return this.toTransactionSummary(transaction, false);
        }

        return this.applySucceededSettlement(
          tx,
          intent,
          amount,
          event.providerEventId,
          event as unknown as Prisma.InputJsonValue,
        );
      });

      if (
        summary.data.status === PaymentTransactionStatus.SUCCEEDED &&
        !summary.data.replay &&
        'tenantId' in summary.data &&
        'contractId' in summary.data
      ) {
        await this.notifyVerifiedPayment({
          tenantId: summary.data.tenantId as string,
          contractId: summary.data.contractId as string,
          paymentTransactionId: summary.data.transactionId,
          amount: summary.data.amount,
        });
      }

      const {
        tenantId: _t,
        contractId: _c,
        ...publicData
      } = summary.data as {
        providerEventId: string;
        transactionId: string;
        amount: string;
        status: PaymentTransactionStatus;
        allocations: { scheduleItemId: string; amount: string }[];
        replay: boolean;
        tenantId?: string;
        contractId?: string;
      };
      return { data: publicData };
    } catch (error: unknown) {
      if (this.isUniqueConstraintViolation(error)) {
        const replay = await this.findTransactionByProviderEventId(
          event.providerEventId,
        );
        if (replay) {
          return this.toTransactionSummary(replay, true);
        }
      }
      throw error;
    }
  }

  private async computeOutstanding(
    tenantId: string,
    contractId: string,
  ): Promise<Prisma.Decimal> {
    const items = await this.prisma.paymentScheduleItem.findMany({
      where: {
        tenantId,
        contractId,
        status: { not: ScheduleItemStatus.PAID },
      },
      select: {
        totalDue: true,
        amountPaid: true,
      },
    });

    return items.reduce((total, item) => {
      const itemOutstanding = item.totalDue.minus(item.amountPaid);
      if (itemOutstanding.lte(0)) {
        return total;
      }
      return total.plus(itemOutstanding);
    }, new Prisma.Decimal('0.00'));
  }

  private async findByIdempotencyKey(
    tenantId: string,
    idempotencyKey: string,
  ): Promise<PaymentIntentRecord | null> {
    return this.prisma.paymentIntent.findFirst({
      where: {
        tenantId,
        idempotencyKey,
      },
    });
  }

  private async findById(
    tenantId: string,
    intentId: string,
  ): Promise<PaymentIntentRecord | null> {
    return this.prisma.paymentIntent.findFirst({
      where: {
        id: intentId,
        tenantId,
      },
    });
  }

  private async findTransactionByProviderEventId(
    providerEventId: string,
  ): Promise<PaymentTransaction | null> {
    return this.prisma.paymentTransaction.findFirst({
      where: { providerEventId },
    });
  }

  private async lockIntentByProviderRef(
    tx: Prisma.TransactionClient,
    providerRef: string,
  ): Promise<WebhookIntentLock | null> {
    // Include sandbox + stripe (LINE/Merchant PromptPay). Hard-coding sandbox-only
    // left live Stripe webhooks unable to settle schedule rows (D-102).
    const rows = await tx.$queryRaw<WebhookIntentLock[]>`
      SELECT
        id,
        tenant_id AS "tenantId",
        contract_id AS "contractId",
        amount,
        status,
        provider,
        provider_ref AS "providerRef"
      FROM payment_intents
      WHERE provider_ref = ${providerRef}
        AND provider IN ('sandbox', 'stripe')
      ORDER BY id
      FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  private async lockIntentById(
    tx: Prisma.TransactionClient,
    tenantId: string,
    intentId: string,
  ): Promise<SlipIntentLock | null> {
    const rows = await tx.$queryRaw<SlipIntentLock[]>`
      SELECT
        id,
        tenant_id AS "tenantId",
        contract_id AS "contractId",
        amount,
        status,
        provider,
        provider_ref AS "providerRef",
        expires_at AS "expiresAt"
      FROM payment_intents
      WHERE id = ${intentId}::uuid
        AND tenant_id = ${tenantId}::uuid
      ORDER BY id
      FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  private async applySucceededSettlement(
    tx: Prisma.TransactionClient,
    intent: Pick<
      PaymentIntentRecord,
      'id' | 'tenantId' | 'contractId' | 'amount'
    >,
    amount: Prisma.Decimal,
    providerEventId: string,
    rawEventJson: Prisma.InputJsonValue,
  ): Promise<{
    data: {
      providerEventId: string;
      transactionId: string;
      amount: string;
      status: PaymentTransactionStatus;
      allocations: { scheduleItemId: string; amount: string }[];
      replay: boolean;
      tenantId: string;
      contractId: string;
    };
  }> {
    const scheduleItems = await this.lockScheduleItemsForAllocation(
      tx,
      intent.tenantId,
      intent.contractId,
    );
    const allocations = allocateFifo(
      scheduleItems.map((item) => ({
        id: item.id,
        seq: item.seq,
        totalDue: item.totalDue.toFixed(2),
        amountPaid: item.amountPaid.toFixed(2),
        status: item.status,
      })),
      amount.toFixed(2),
    );

    const transaction = await tx.paymentTransaction.create({
      data: {
        tenantId: intent.tenantId,
        paymentIntentId: intent.id,
        providerEventId,
        amount,
        status: PaymentTransactionStatus.SUCCEEDED,
        rawEventJson,
        verifiedAt: new Date(),
      },
    });

    for (const allocation of allocations) {
      await tx.paymentScheduleItem.update({
        where: { id: allocation.scheduleItemId },
        data: {
          amountPaid: new Prisma.Decimal(allocation.nextAmountPaid),
          status: allocation.nextStatus,
        },
      });
    }

    if (allocations.length > 0) {
      await tx.allocation.createMany({
        data: allocations.map((allocation) => ({
          tenantId: intent.tenantId,
          paymentTransactionId: transaction.id,
          scheduleItemId: allocation.scheduleItemId,
          amount: new Prisma.Decimal(allocation.amount),
        })),
      });
    }

    await tx.ledgerEntry.createMany({
      data: [
        {
          tenantId: intent.tenantId,
          paymentTransactionId: transaction.id,
          domain: LedgerDomain.INSTALLMENT,
          direction: LedgerDirection.DEBIT,
          accountCode: 'CASH_CLEARING',
          amount,
        },
        {
          tenantId: intent.tenantId,
          paymentTransactionId: transaction.id,
          domain: LedgerDomain.INSTALLMENT,
          direction: LedgerDirection.CREDIT,
          accountCode: 'INSTALLMENT_RECEIVABLE',
          amount,
        },
      ],
    });

    await tx.paymentIntent.update({
      where: { id: intent.id },
      data: { status: PaymentIntentStatus.SUCCEEDED },
    });

    return {
      data: {
        providerEventId: transaction.providerEventId,
        transactionId: transaction.id,
        amount: transaction.amount.toFixed(2),
        status: transaction.status,
        allocations: allocations.map((allocation) => ({
          scheduleItemId: allocation.scheduleItemId,
          amount: allocation.amount,
        })),
        replay: false,
        tenantId: intent.tenantId,
        contractId: intent.contractId,
      },
    };
  }

  private async lockScheduleItemsForAllocation(
    tx: Prisma.TransactionClient,
    tenantId: string,
    contractId: string,
  ): Promise<ScheduleItemAllocationRow[]> {
    return tx.$queryRaw<ScheduleItemAllocationRow[]>`
      SELECT
        id,
        seq,
        total_due AS "totalDue",
        amount_paid AS "amountPaid",
        status
      FROM payment_schedule_items
      WHERE tenant_id = ${tenantId}::uuid
        AND contract_id = ${contractId}::uuid
      ORDER BY seq
      FOR UPDATE
    `;
  }

  private async resolveExistingIntent(
    tenantId: string,
    intent: PaymentIntentRecord,
  ): Promise<PaymentIntentResponse> {
    if (
      intent.status !== PaymentIntentStatus.CREATED &&
      intent.status !== PaymentIntentStatus.FAILED
    ) {
      return this.toResponse(intent);
    }

    return this.resumeProviderSetup(tenantId, intent);
  }

  private async resumeProviderSetup(
    tenantId: string,
    intent: PaymentIntentRecord,
  ): Promise<PaymentIntentResponse> {
    let providerIntent: Awaited<
      ReturnType<PaymentGatewayPort['createPromptPayIntent']>
    >;
    try {
      providerIntent = await this.gateway.createPromptPayIntent({
        tenantId,
        intentId: intent.id,
        amount: intent.amount.toFixed(2),
        currency: 'THB',
      });
    } catch (error: unknown) {
      await this.markIntentFailed(tenantId, intent.id);
      const currentIntent = await this.findById(tenantId, intent.id);
      if (
        currentIntent?.status === PaymentIntentStatus.AWAITING_PROVIDER &&
        currentIntent.providerRef
      ) {
        return this.toResponse(currentIntent);
      }
      throw error;
    }

    const updateResult = await this.prisma.paymentIntent.updateMany({
      where: {
        id: intent.id,
        tenantId,
        status: {
          in: [PaymentIntentStatus.CREATED, PaymentIntentStatus.FAILED],
        },
      },
      data: {
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        provider: providerIntent.provider,
        providerRef: providerIntent.providerRef,
        qrPayloadJson: providerIntent.qrPayload as Prisma.InputJsonValue,
      },
    });

    const currentIntent = await this.findById(tenantId, intent.id);
    if (!currentIntent) {
      throw new NotFoundException('Payment intent not found.');
    }
    if (updateResult.count === 0) {
      return this.toResponse(currentIntent);
    }

    return this.toResponse(currentIntent);
  }

  private parseIntentAmount(amount: string): Prisma.Decimal {
    try {
      return parseThbMoneyString(amount, 'amount');
    } catch (error: unknown) {
      if (error instanceof Error) {
        throw new UnprocessableEntityException(error.message);
      }
      throw error;
    }
  }

  private parseWebhookAmount(amount: string): Prisma.Decimal {
    try {
      return parseThbMoneyString(amount, 'webhook amount');
    } catch (error: unknown) {
      if (error instanceof Error) {
        throw new UnprocessableEntityException(error.message);
      }
      throw error;
    }
  }

  private assertCollectionIdempotency(
    intent: PaymentIntentRecord,
    contractId: string,
    amount: Prisma.Decimal,
    method: CollectionMethod,
  ): void {
    if (
      intent.contractId !== contractId ||
      intent.amount.toFixed(2) !== amount.toFixed(2) ||
      intent.provider !== STAFF_COLLECTION_PROVIDER ||
      intent.providerRef !== method ||
      intent.status !== PaymentIntentStatus.SUCCEEDED
    ) {
      throw new ConflictException(
        'Idempotency-Key has already been used with a different payment intent payload.',
      );
    }
  }

  private async toStaffCollection(
    intent: PaymentIntentRecord,
    replay: boolean,
  ): Promise<StaffCollectionResponse> {
    const transaction = await this.prisma.paymentTransaction.findFirst({
      where: { paymentIntentId: intent.id, tenantId: intent.tenantId },
      include: { allocations: { orderBy: { createdAt: 'asc' } } },
    });
    if (
      !transaction ||
      transaction.status !== PaymentTransactionStatus.SUCCEEDED
    ) {
      throw new ConflictException('Staff collection is not settled.');
    }
    const method = this.collectionMethodFromProviderRef(intent.providerRef);
    return {
      intentId: intent.id,
      transactionId: transaction.id,
      amount: transaction.amount.toFixed(2),
      method,
      status: 'SUCCEEDED',
      replay,
      allocations: transaction.allocations.map((allocation) => ({
        scheduleItemId: allocation.scheduleItemId,
        amount: allocation.amount.toFixed(2),
      })),
    };
  }

  private async notifyVerifiedPayment(input: {
    tenantId: string;
    contractId: string;
    paymentTransactionId: string | null;
    amount: string;
  }): Promise<void> {
    if (!input.paymentTransactionId) {
      return;
    }
    try {
      await this.paymentUnlock.onVerifiedPayment({
        tenantId: input.tenantId,
        contractId: input.contractId,
        paymentTransactionId: input.paymentTransactionId,
      });
    } catch (unlockError: unknown) {
      this.logger.error(
        `payment-unlock failed tx=${input.paymentTransactionId}`,
        unlockError instanceof Error ? unlockError.stack : undefined,
      );
    }
    try {
      await this.lineNotify.onVerifiedPayment({
        tenantId: input.tenantId,
        contractId: input.contractId,
        paymentTransactionId: input.paymentTransactionId,
        amount: input.amount,
      });
    } catch (lineError: unknown) {
      this.logger.error(
        `line-notify failed tx=${input.paymentTransactionId}`,
        lineError instanceof Error ? lineError.stack : undefined,
      );
    }
  }

  private assertIdempotencyPayloadMatches(
    intent: PaymentIntentRecord,
    contractId: string,
    amount: Prisma.Decimal,
  ): void {
    if (
      intent.contractId !== contractId ||
      intent.amount.toFixed(2) !== amount.toFixed(2)
    ) {
      throw new ConflictException(
        'Idempotency-Key has already been used with a different payment intent payload.',
      );
    }
  }

  private async markIntentFailed(
    tenantId: string,
    intentId: string,
  ): Promise<void> {
    await this.prisma.paymentIntent.updateMany({
      where: {
        id: intentId,
        tenantId,
        status: {
          in: [PaymentIntentStatus.CREATED, PaymentIntentStatus.FAILED],
        },
      },
      data: {
        status: PaymentIntentStatus.FAILED,
      },
    });
  }

  private ledgerDebitAccountForCollection(method: CollectionMethod): string {
    switch (method) {
      case 'CASH':
        return 'CASH_ON_HAND';
      case 'TRANSFER':
        return 'BANK_TRANSFER';
      case 'PROMPTPAY_QR':
        return 'PROMPTPAY_DIRECT';
      default: {
        const _exhaustive: never = method;
        return _exhaustive;
      }
    }
  }

  private collectionMethodFromProviderRef(
    providerRef: string | null,
  ): CollectionMethod {
    if (
      providerRef === 'CASH' ||
      providerRef === 'TRANSFER' ||
      providerRef === 'PROMPTPAY_QR'
    ) {
      return providerRef;
    }
    return 'CASH';
  }

  private requireTenantId(ctx: TenantContext): string {
    if (!ctx.tenantId) {
      throw new ForbiddenException('Tenant context required.');
    }
    return ctx.tenantId;
  }

  private isCustomer(ctx: TenantContext): boolean {
    return ctx.audience === 'customer';
  }

  private assertCanCreateIntent(ctx: TenantContext): void {
    if (this.isCustomer(ctx)) {
      if (!ctx.customerId) {
        throw new ForbiddenException('Customer context required.');
      }
      return;
    }
    this.requireMutateRole(ctx);
  }

  private requireMutateRole(ctx: TenantContext): void {
    if (
      ctx.role !== PlatformRole.MERCHANT_OWNER &&
      ctx.role !== PlatformRole.MERCHANT_STAFF
    ) {
      throw new ForbiddenException(
        'Only merchant staff can create payment intents.',
      );
    }
  }

  private requireIdempotencyKey(idempotencyKey: string | undefined): string {
    const normalized = idempotencyKey?.trim();
    if (!normalized) {
      throw new BadRequestException('Idempotency-Key header is required.');
    }
    return normalized;
  }

  private toCheckoutResponse(
    intent: PaymentIntentRecord,
  ): CheckoutSessionResponse {
    const payload = intent.qrPayloadJson as { clientSecret?: string } | null;
    const clientSecret = payload?.clientSecret;
    if (!clientSecret) {
      throw new BadRequestException('Checkout client secret is not available.');
    }
    return { ...this.toResponse(intent), clientSecret };
  }

  private toResponse(intent: PaymentIntentRecord): PaymentIntentResponse {
    return {
      id: intent.id,
      tenantId: intent.tenantId,
      contractId: intent.contractId,
      amount: intent.amount.toFixed(2),
      currency: intent.currency,
      idempotencyKey: intent.idempotencyKey,
      status: intent.status,
      provider: intent.provider,
      providerRef: intent.providerRef,
      qrPayload: intent.qrPayloadJson,
      createdByUserId: intent.createdByUserId,
      createdByCustomerId: intent.createdByCustomerId,
      expiresAt: intent.expiresAt,
      createdAt: intent.createdAt,
      updatedAt: intent.updatedAt,
    };
  }

  private toTransactionSummary(
    transaction: PaymentTransaction,
    replay: boolean,
  ): SandboxWebhookSummary {
    return {
      data: {
        providerEventId: transaction.providerEventId,
        transactionId: transaction.id,
        amount: transaction.amount.toFixed(2),
        status: transaction.status,
        replay,
      },
    };
  }

  private normalizeHeaders(
    headers: Record<string, string | string[] | undefined>,
  ): Record<string, string> {
    return Object.fromEntries(
      Object.entries(headers).flatMap(([key, value]) => {
        if (typeof value === 'string') {
          return [[key, value]];
        }
        if (Array.isArray(value) && value.length > 0) {
          return [[key, value[0]]];
        }
        return [];
      }),
    );
  }

  private isUniqueConstraintViolation(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }
}
