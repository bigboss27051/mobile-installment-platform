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
import { SalesAgentService } from './sales-agent.service';

@Controller('admin/sales/agents')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SalesAdminController {
  constructor(private readonly agents: SalesAgentService) {}

  @Get()
  @RequirePermissions('sales.admin.manage')
  list(@Query('status') status?: SalesAgentApplicationStatus) {
    return this.agents.listForAdmin(status);
  }

  @Post()
  @RequirePermissions('sales.admin.manage')
  create(
    @Body() dto: CreateSalesAgentDto,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.createApproved(dto, user.userId!);
  }

  @Post(':userId/approve')
  @RequirePermissions('sales.admin.manage')
  approve(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: ApproveSalesAgentDto,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.approve(userId, dto.ratePercent, user.userId!);
  }

  @Post(':userId/reject')
  @RequirePermissions('sales.admin.manage')
  reject(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: RejectSalesAgentDto,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.reject(userId, user.userId!, dto.reason);
  }

  @Post(':userId/suspend')
  @RequirePermissions('sales.admin.manage')
  suspend(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.suspend(userId, user.userId!);
  }

  @Post(':userId/unsuspend')
  @RequirePermissions('sales.admin.manage')
  unsuspend(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.unsuspend(userId, user.userId!);
  }

  @Post(':userId/rate')
  @RequirePermissions('sales.admin.manage')
  setRate(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SetSalesAgentRateDto,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.setRate(userId, dto.ratePercent, user.userId!);
  }

  @Post(':userId/rotate-invite')
  @RequirePermissions('sales.admin.manage')
  rotate(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: TenantContext,
  ) {
    return this.agents.rotateInviteCode(userId, user.userId!);
  }
}
