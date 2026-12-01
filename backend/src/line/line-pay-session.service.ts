import {
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { LINE_CREDENTIALS_CRYPTO } from '../common/notifications/notifications.module';
import { LineCredentialsCrypto } from '../common/notifications/line-credentials-crypto';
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
    const base = (process.env.LINE_PAY_LIFF_BASE_URL ?? '').trim().replace(/\/$/, '');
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
