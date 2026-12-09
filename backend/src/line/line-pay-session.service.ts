import {
  BadRequestException,
  ConflictException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PaymentIntentStatus, Prisma } from '@prisma/client';
import { randomBytes, randomUUID } from 'crypto';
import { LINE_CREDENTIALS_CRYPTO } from '../common/notifications/notifications.module';
import { LineCredentialsCrypto } from '../common/notifications/line-credentials-crypto';
import {
  ObjectStoragePort,
  PAYMENT_SLIP_STORAGE,
} from '../common/storage/object-storage.port';
import { TenantContext } from '../common/tenant/tenant-context';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { LineInstallmentQueryService } from './line-installment-query.service';

const PAY_TTL_MS = 15 * 60 * 1000;
const SLIP_MAX_BYTES = 5 * 1024 * 1024;
const SLIP_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

const CONTRACT_STATUS_TH: Record<string, string> = {
  DRAFT: 'ฉบับร่าง',
  ACTIVE: 'เปิดใช้งาน',
  CANCELLED: 'ยกเลิก',
  CLOSED: 'ปิดสัญญา',
};

@Injectable()
export class LinePaySessionService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(LINE_CREDENTIALS_CRYPTO)
    private readonly credentialsCrypto: LineCredentialsCrypto,
    private readonly installmentQuery: LineInstallmentQueryService,
    private readonly payments: PaymentsService,
    @Inject(PAYMENT_SLIP_STORAGE)
    private readonly slipStorage: ObjectStoragePort,
  ) {}

  async create(params: {
    tenantId: string;
    customerId: string;
    lineUserId: string;
    preferredContractId?: string | null;
  }): Promise<{ rawToken: string; expiresAt: Date; payUrl: string }> {
    const base = (process.env.LINE_PAY_LIFF_BASE_URL ?? '')
      .trim()
      .replace(/\/$/, '');
    if (!base) {
      throw new ServiceUnavailableException(
        'LINE_PAY_LIFF_BASE_URL is not configured.',
      );
    }

    const rawToken = randomBytes(24).toString('base64url');
    const tokenHash = this.credentialsCrypto.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + PAY_TTL_MS);

    await this.prisma.linePaySession.create({
      data: {
        tenantId: params.tenantId,
        customerId: params.customerId,
        lineUserId: params.lineUserId,
        tokenHash,
        expiresAt,
        preferredContractId: params.preferredContractId ?? null,
      },
    });

    return {
      rawToken,
      expiresAt,
      payUrl: `${base}?session=${encodeURIComponent(rawToken)}`,
    };
  }

  async getSessionView(rawToken: string) {
    const session = await this.findSessionByRawToken(rawToken);
    this.assertNotExpired(session);

    const tenant = await this.prisma.tenant.findFirst({
      where: { id: session.tenantId },
      select: { name: true },
    });

    const { contracts, selected } =
      await this.installmentQuery.summarizeForCustomer(
        session.tenantId,
        session.customerId,
        session.preferredContractId ?? undefined,
      );

    const list = selected ? [selected] : contracts;

    return {
      data: {
        merchantName: tenant?.name ?? 'ร้าน',
        consumed: Boolean(session.consumedAt),
        contracts: list.map((c) => ({
          contractId: c.contractId,
          contractNumber: c.contractNumber,
          statusLabel: CONTRACT_STATUS_TH[c.status] ?? c.status,
          nextDueAmount: c.nextDueAmount,
          nextDueDate: c.nextDueDate,
          outstandingBalance: c.outstandingBalance,
          currency: 'THB',
        })),
      },
    };
  }

  async listAwaitingIntents(rawToken: string) {
    const session = await this.findSessionByRawToken(rawToken);
    this.assertNotExpired(session);

    // Settle Stripe succeeds / expire dead QRs before listing (LINE-only, no merchant QR).
    await this.payments.reconcileOpenProviderIntentsForCustomer(
      session.tenantId,
      session.customerId,
    );

    let intents = await this.findAwaitingIntentRows(session);

    // Slip menu with no open QR: open NEXT due so customer can pay/upload without merchant.
    if (intents.length === 0) {
      await this.ensureNextDueIntent(rawToken, session);
      intents = await this.findAwaitingIntentRows(session);
    }

    return {
      data: {
        intents: intents.map((intent) => ({
          intentId: intent.id,
          contractNumber: intent.contract.contractNumber,
          amount: intent.amount.toFixed(2),
          currency: intent.currency,
          expiresAt: intent.expiresAt,
          statusLabel: 'รอชำระ',
        })),
      },
    };
  }

  async getPaymentIntent(rawToken: string, intentId: string) {
    const session = await this.findSessionByRawToken(rawToken);
    this.assertNotExpired(session);

    const ctx: TenantContext = {
      tenantId: session.tenantId,
      userId: `line-pay:${session.id}`,
      role: null,
      audience: 'customer',
      customerId: session.customerId,
    };
    return this.payments.getById(ctx, intentId);
  }

  async uploadSlip(params: {
    rawToken: string;
    intentId: string;
    file: Buffer;
    mimeType: string;
  }) {
    const session = await this.findSessionByRawToken(params.rawToken);
    this.assertNotExpired(session);

    if (!SLIP_MIME.has(params.mimeType)) {
      throw new BadRequestException(
        'Slip must be image/jpeg, image/png, or image/webp.',
      );
    }
    if (params.file.length === 0 || params.file.length > SLIP_MAX_BYTES) {
      throw new BadRequestException('Slip file size must be 1 byte to 5MB.');
    }

    const intent = await this.prisma.paymentIntent.findFirst({
      where: {
        id: params.intentId,
        tenantId: session.tenantId,
        contract: { customerId: session.customerId },
      },
      select: { id: true },
    });
    if (!intent) {
      throw new NotFoundException('Payment intent not found.');
    }

    const storageKey = `${session.tenantId}/${intent.id}/${randomUUID()}`;
    await this.slipStorage.putObject(
      storageKey,
      params.file,
      params.mimeType,
    );

    return this.payments.settleFromSlip({
      tenantId: session.tenantId,
      intentId: intent.id,
      storageKey,
      mimeType: params.mimeType,
      byteSize: params.file.length,
      lineUserId: session.lineUserId,
    });
  }

  async createPaymentIntent(params: {
    rawToken: string;
    contractId: string;
    amountChoice: 'NEXT' | 'OUTSTANDING';
    idempotencyKey: string;
  }) {
    const session = await this.findSessionByRawToken(params.rawToken);
    this.assertNotExpired(session);

    if (session.consumedAt) {
      const existing = await this.prisma.paymentIntent.findFirst({
        where: {
          tenantId: session.tenantId,
          idempotencyKey: params.idempotencyKey,
        },
      });
      if (!existing) {
        throw new ConflictException('Pay session already used.');
      }
    }

    const { selected, contracts } =
      await this.installmentQuery.summarizeForCustomer(
        session.tenantId,
        session.customerId,
        params.contractId,
      );
    const summary = selected ?? contracts[0];
    if (!summary || summary.contractId !== params.contractId) {
      throw new NotFoundException('Contract not found for customer.');
    }

    const amount =
      params.amountChoice === 'NEXT'
        ? summary.nextDueAmount
        : summary.outstandingBalance;
    if (!amount || new Prisma.Decimal(amount).lte(0)) {
      throw new UnprocessableEntityException(
        'Nothing payable for this choice.',
      );
    }

    const ctx: TenantContext = {
      tenantId: session.tenantId,
      userId: `line-pay:${session.id}`,
      role: null,
      audience: 'customer',
      customerId: session.customerId,
    };

    const intent = await this.payments.createIntent(
      ctx,
      params.contractId,
      amount,
      params.idempotencyKey,
    );

    if (!session.consumedAt) {
      await this.prisma.linePaySession.update({
        where: { id: session.id },
        data: { consumedAt: new Date() },
      });
    }

    return intent;
  }

  private async findAwaitingIntentRows(session: {
    tenantId: string;
    customerId: string;
  }) {
    return this.prisma.paymentIntent.findMany({
      where: {
        tenantId: session.tenantId,
        status: PaymentIntentStatus.AWAITING_PROVIDER,
        expiresAt: { gt: new Date() },
        contract: { customerId: session.customerId },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        amount: true,
        currency: true,
        expiresAt: true,
        contract: { select: { contractNumber: true } },
      },
    });
  }

  private async ensureNextDueIntent(
    rawToken: string,
    session: {
      id: string;
      tenantId: string;
      customerId: string;
      preferredContractId: string | null;
    },
  ) {
    const { selected, contracts } =
      await this.installmentQuery.summarizeForCustomer(
        session.tenantId,
        session.customerId,
        session.preferredContractId ?? undefined,
      );
    const summary = selected ?? contracts[0];
    if (
      !summary?.nextDueAmount ||
      new Prisma.Decimal(summary.nextDueAmount).lte(0)
    ) {
      return;
    }

    try {
      await this.createPaymentIntent({
        rawToken,
        contractId: summary.contractId,
        amountChoice: 'NEXT',
        idempotencyKey: `line-slip-ensure:${session.id}:${summary.contractId}:NEXT`,
      });
    } catch {
      // Nothing payable / gateway error — slip list stays empty; UI shows info.
    }
  }

  private async findSessionByRawToken(rawToken: string) {
    const tokenHash = this.credentialsCrypto.hashToken(rawToken);
    const session = await this.prisma.linePaySession.findUnique({
      where: { tokenHash },
    });
    if (!session) {
      throw new NotFoundException('Pay session not found.');
    }
    return session;
  }

  private assertNotExpired(session: { expiresAt: Date }) {
    if (session.expiresAt.getTime() <= Date.now()) {
      throw new GoneException('Pay session expired.');
    }
  }
}
