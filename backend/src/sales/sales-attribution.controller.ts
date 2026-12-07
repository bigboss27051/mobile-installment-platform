import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
} from '@nestjs/common';
import { SalesAttributionBoundVia } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/authz/permissions.guard';
import { RequirePermissions } from '../common/authz/require-permissions.decorator';
import { CurrentUser } from '../common/tenant/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context';
import { ClaimSalesAttributionDto } from './dto/claim-sales-attribution.dto';
import { SalesAttributionService } from './sales-attribution.service';
import { SalesCommissionService } from './sales-commission.service';

@Controller('tenants/me/sales-attribution')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SalesAttributionController {
  constructor(
    private readonly attributions: SalesAttributionService,
    private readonly commissions: SalesCommissionService,
  ) {}

  @Get()
  @RequirePermissions('sales.attribution.claim')
  get(@CurrentUser() user: TenantContext) {
    return this.attributions.getActiveForTenant(user.tenantId!);
  }

  @Post('claim')
  @RequirePermissions('sales.attribution.claim')
  claim(
    @CurrentUser() user: TenantContext,
    @Body() dto: ClaimSalesAttributionDto,
  ) {
    return this.attributions.bindTenant({
      tenantId: user.tenantId!,
      inviteCode: dto.inviteCode,
      via: SalesAttributionBoundVia.OWNER_CLAIM,
      actorUserId: user.userId!,
    });
  }

  @Post('backfills')
  @RequirePermissions('sales.attribution.claim')
  async requestBackfill(@CurrentUser() user: TenantContext) {
    const attr = await this.attributions.getActiveForTenant(user.tenantId!);
    if (!attr) {
      throw new BadRequestException('NO_ACTIVE_ATTRIBUTION');
    }
    return this.commissions.requestBackfill({
      tenantId: user.tenantId!,
      salesAgentUserId: attr.salesAgentUserId,
      requestedByUserId: user.userId!,
    });
  }
}
