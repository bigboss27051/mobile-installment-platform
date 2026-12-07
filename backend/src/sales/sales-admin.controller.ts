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
import { SalesAgentApplicationStatus } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/authz/permissions.guard';
import { RequirePermissions } from '../common/authz/require-permissions.decorator';
import { CurrentUser } from '../common/tenant/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context';
import {
  ApproveSalesAgentDto,
  CreateSalesAgentDto,
  RejectSalesAgentDto,
  SetSalesAgentRateDto,
} from './dto/approve-sales-agent.dto';
import { SettleSalesWithdrawDto } from './dto/sales-withdraw.dto';
import { SalesAgentService } from './sales-agent.service';
import { SalesAttributionService } from './sales-attribution.service';
import { SalesCommissionService } from './sales-commission.service';
import { SalesWithdrawService } from './sales-withdraw.service';

@Controller('admin/sales')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SalesAdminController {
  constructor(
    private readonly agents: SalesAgentService,
    private readonly attributions: SalesAttributionService,
    private readonly withdrawals: SalesWithdrawService,
    private readonly commissions: SalesCommissionService,
  ) {}

  @Get('agents')
  @RequirePermissions('sales.admin.manage')
  list(@Query('status') status?: SalesAgentApplicationStatus) {
    return this.agents.listForAdmin(status);
  }

  @Post('agents')
  @RequirePermissions('sales.admin.manage')
  create(
    @Body() dto: CreateSalesAgentDto,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.createApproved(dto, user.userId!);
  }

  @Post('agents/:userId/approve')
  @RequirePermissions('sales.admin.manage')
  approve(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: ApproveSalesAgentDto,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.approve(userId, dto.ratePercent, user.userId!);
  }

  @Post('agents/:userId/reject')
  @RequirePermissions('sales.admin.manage')
  reject(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: RejectSalesAgentDto,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.reject(userId, user.userId!, dto.reason);
  }

  @Post('agents/:userId/suspend')
  @RequirePermissions('sales.admin.manage')
  suspend(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.suspend(userId, user.userId!);
  }

  @Post('agents/:userId/unsuspend')
  @RequirePermissions('sales.admin.manage')
  unsuspend(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.unsuspend(userId, user.userId!);
  }

  @Post('agents/:userId/rate')
  @RequirePermissions('sales.admin.manage')
  setRate(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SetSalesAgentRateDto,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.setRate(userId, dto.ratePercent, user.userId!);
  }

  @Post('agents/:userId/rotate-invite')
  @RequirePermissions('sales.admin.manage')
  rotate(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.rotateInviteCode(userId, user.userId!);
  }

  @Post('attributions/:tenantId/reassign')
  @RequirePermissions('sales.admin.manage')
  reassign(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() body: { salesAgentUserId: string },
    @CurrentUser() user: TenantContext,
  ) {
    return this.attributions.reassign(
      tenantId,
      body.salesAgentUserId,
      user.userId!,
    );
  }

  @Get('withdrawals')
  @RequirePermissions('sales.admin.manage')
  listWithdrawals() {
    return this.withdrawals.listPending();
  }

  @Post('withdrawals/:id/pay')
  @RequirePermissions('sales.admin.manage')
  payWithdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SettleSalesWithdrawDto,
    @CurrentUser() user: TenantContext,
  ) {
    return this.withdrawals.pay(id, user.userId!, dto.paymentRef, dto.saNote);
  }

  @Post('withdrawals/:id/reject')
  @RequirePermissions('sales.admin.manage')
  rejectWithdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SettleSalesWithdrawDto,
    @CurrentUser() user: TenantContext,
  ) {
    return this.withdrawals.reject(id, user.userId!, dto.saNote);
  }

  @Get('backfills')
  @RequirePermissions('sales.admin.manage')
  listBackfills() {
    return this.commissions.listPendingBackfills();
  }

  @Post('backfills/:id/approve')
  @RequirePermissions('sales.admin.manage')
  approveBackfill(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: TenantContext,
  ) {
    return this.commissions.approveBackfill(id, user.userId!);
  }

  @Post('backfills/:id/reject')
  @RequirePermissions('sales.admin.manage')
  rejectBackfill(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SettleSalesWithdrawDto,
    @CurrentUser() user: TenantContext,
  ) {
    return this.commissions.rejectBackfill(id, user.userId!, dto.saNote);
  }
}
