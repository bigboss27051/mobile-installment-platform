import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlatformRole, PromptPayAccountStatus } from '@prisma/client';
import { hasPermission } from '../common/authz/permissions';
import { TenantContext } from '../common/tenant/tenant-context';
import { PrismaService } from '../prisma/prisma.service';

export type PaymentAccountPublic = {
  status: PromptPayAccountStatus;
  mobileMasked: string | null;
  displayName: string | null;
  ready: boolean;
};

const MOBILE_RE = /^0[0-9]{9}$/;

@Injectable()
export class PaymentAccountService {
  constructor(private readonly prisma: PrismaService) {}

  async get(ctx: TenantContext): Promise<PaymentAccountPublic> {
    this.requireConfigPerm(ctx);
    const tenantId = this.requireTenantId(ctx);
    const row = await this.prisma.tenantPromptPayConfig.findUnique({
      where: { tenantId },
    });
    if (!row) {
      return {
        status: PromptPayAccountStatus.DISCONNECTED,
        mobileMasked: null,
        displayName: null,
        ready: false,
      };
    }
    return this.toPublic(row);
  }

  async upsert(
    ctx: TenantContext,
    input: { mobile: string; displayName: string },
  ): Promise<PaymentAccountPublic> {
    this.requireConfigPerm(ctx);
    const tenantId = this.requireTenantId(ctx);
    const mobile = input.mobile.trim();
    const displayName = input.displayName.trim();
    if (!MOBILE_RE.test(mobile)) {
      throw new BadRequestException('INVALID_PROMPTPAY_MOBILE');
    }
    if (!displayName) {
      throw new BadRequestException('INVALID_DISPLAY_NAME');
    }
    const row = await this.prisma.tenantPromptPayConfig.upsert({
      where: { tenantId },
      create: {
        tenantId,
        mobile,
        displayName,
        status: PromptPayAccountStatus.CONNECTED,
      },
      update: {
        mobile,
        displayName,
        status: PromptPayAccountStatus.CONNECTED,
      },
    });
    return this.toPublic(row);
  }

  async disconnect(ctx: TenantContext): Promise<PaymentAccountPublic> {
    this.requireConfigPerm(ctx);
    const tenantId = this.requireTenantId(ctx);
    const existing = await this.prisma.tenantPromptPayConfig.findUnique({
      where: { tenantId },
    });
    if (!existing) {
      throw new NotFoundException('Payment account not found.');
    }
    const row = await this.prisma.tenantPromptPayConfig.update({
      where: { tenantId },
      data: { status: PromptPayAccountStatus.DISCONNECTED },
    });
    return this.toPublic(row);
  }

  /** Internal: connected PromptPay target for QR generation. */
  async getConnected(
    tenantId: string,
  ): Promise<{ mobile: string; displayName: string } | null> {
    const row = await this.prisma.tenantPromptPayConfig.findUnique({
      where: { tenantId },
    });
    if (!row || row.status !== PromptPayAccountStatus.CONNECTED) {
      return null;
    }
    return { mobile: row.mobile, displayName: row.displayName };
  }

  maskMobile(mobile: string): string {
    if (mobile.length < 6) return '****';
    return `${mobile.slice(0, 2)}****${mobile.slice(-4)}`;
  }

  private toPublic(row: {
    mobile: string;
    displayName: string;
    status: PromptPayAccountStatus;
  }): PaymentAccountPublic {
    const ready = row.status === PromptPayAccountStatus.CONNECTED;
    return {
      status: row.status,
      mobileMasked: this.maskMobile(row.mobile),
      displayName: row.displayName,
      ready,
    };
  }

  private requireConfigPerm(ctx: TenantContext) {
    if (!hasPermission(ctx.role as PlatformRole | null, 'payments.config')) {
      throw new ForbiddenException('Missing permission payments.config.');
    }
  }

  private requireTenantId(ctx: TenantContext): string {
    if (!ctx.tenantId) {
      throw new ForbiddenException('Tenant context required.');
    }
    return ctx.tenantId;
  }
}
