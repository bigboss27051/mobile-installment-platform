import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/authz/permissions.guard';
import { RequirePermissions } from '../common/authz/require-permissions.decorator';
import { CurrentUser } from '../common/tenant/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context';
import { AdjustMdmCreditsDto } from './dto/adjust-mdm-credits.dto';
import { MdmCreditWalletService } from './mdm-credit-wallet.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('mdm-credits/tenants')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class MdmCreditAdminController {
  constructor(
    private readonly walletService: MdmCreditWalletService,
    private readonly prisma: PrismaService,
  ) {}

  @Post(':tenantId/adjust')
  @RequirePermissions('mdmCredits.adjust')
  async adjust(
    @CurrentUser() user: TenantContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Body() body: AdjustMdmCreditsDto,
  ) {
    const data = await this.walletService.adjust({
      tenantId,
      delta: body.delta,
      reason: body.reason,
      createdByUserId: user.userId,
    });
    return { data };
  }

  @Get(':tenantId/wallet')
  @RequirePermissions('mdmCredits.adjust')
  async getWallet(@Param('tenantId', new ParseUUIDPipe()) tenantId: string) {
    return { data: await this.walletService.getWallet(tenantId) };
  }

  @Get(':tenantId/txns')
  @RequirePermissions('mdmCredits.adjust')
  async txns(
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Query('take') take?: string,
  ) {
    const n = take ? Number(take) : 50;
    const rows = await this.prisma.mdmCreditWalletTxn.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(n || 50, 1), 100),
    });
    return {
      data: rows.map((r) => ({
        id: r.id,
        type: r.type,
        availableDelta: r.availableDelta,
        reservedDelta: r.reservedDelta,
        availableAfter: r.availableAfter,
        reservedAfter: r.reservedAfter,
        displayRef: r.displayRef,
        reason: r.reason,
        createdAt: r.createdAt,
      })),
    };
  }
}
