import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/authz/permissions.guard';
import { RequirePermissions } from '../common/authz/require-permissions.decorator';
import { CurrentUser } from '../common/tenant/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context';
import { UpdateSalesBankDto } from './dto/update-sales-bank.dto';
import { RegisterSalesAgentDto } from './dto/register-sales-agent.dto';
import { RequestSalesWithdrawDto } from './dto/sales-withdraw.dto';
import { SalesAgentService } from './sales-agent.service';
import { SalesAttributionService } from './sales-attribution.service';
import { SalesCommissionService } from './sales-commission.service';
import { SalesWithdrawService } from './sales-withdraw.service';

@Controller('sales')
export class SalesController {
  constructor(
    private readonly agents: SalesAgentService,
    private readonly attributions: SalesAttributionService,
    private readonly commissions: SalesCommissionService,
    private readonly withdrawals: SalesWithdrawService,
  ) {}

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  register(@Body() dto: RegisterSalesAgentDto) {
    return this.agents.register(dto);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('sales.me.read')
  me(@CurrentUser() user: TenantContext) {
    return this.agents.getByUserId(user.userId!);
  }

  @Patch('me/bank')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('sales.me.manage')
  updateBank(
    @CurrentUser() user: TenantContext,
    @Body() dto: UpdateSalesBankDto,
  ) {
    return this.agents.updateBank(user.userId!, dto);
  }

  @Get('me/attributions')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('sales.me.read')
  myAttributions(@CurrentUser() user: TenantContext) {
    return this.attributions.listForAgent(user.userId!);
  }

  @Get('me/commissions')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('sales.me.read')
  myCommissions(@CurrentUser() user: TenantContext) {
    return this.commissions.listForAgent(user.userId!);
  }

  @Get('me/withdrawals')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('sales.me.read')
  myWithdrawals(@CurrentUser() user: TenantContext) {
    return this.withdrawals.listForAgent(user.userId!);
  }

  @Post('me/withdrawals')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('sales.me.manage')
  requestWithdraw(
    @CurrentUser() user: TenantContext,
    @Body() dto: RequestSalesWithdrawDto,
  ) {
    return this.withdrawals.request(user.userId!, dto.amountThb);
  }

  @Post('me/withdrawals/:id/cancel')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('sales.me.manage')
  cancelWithdraw(
    @CurrentUser() user: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.withdrawals.cancel(user.userId!, id);
  }

  @Post('me/backfills')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('sales.me.manage')
  requestBackfill(
    @CurrentUser() user: TenantContext,
    @Body() body: { tenantId: string },
  ) {
    return this.commissions.requestBackfill({
      tenantId: body.tenantId,
      salesAgentUserId: user.userId!,
      requestedByUserId: user.userId!,
    });
  }
}
