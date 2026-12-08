import {
  ConflictException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { LINE_CREDENTIALS_CRYPTO } from '../common/notifications/notifications.module';
import { LineCredentialsCrypto } from '../common/notifications/line-credentials-crypto';
import { TenantContext } from '../common/tenant/tenant-context';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { LineInstallmentQueryService } from './line-installment-query.service';

const PAY_TTL_MS = 15 * 60 * 1000;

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
