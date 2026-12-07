import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/authz/permissions.guard';
import { RequirePermissions } from '../common/authz/require-permissions.decorator';
import { CurrentUser } from '../common/tenant/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context';
import { UpdateSalesBankDto } from './dto/update-sales-bank.dto';
import { RegisterSalesAgentDto } from './dto/register-sales-agent.dto';
import { SalesAgentService } from './sales-agent.service';

@Controller('sales')
export class SalesController {
  constructor(private readonly agents: SalesAgentService) {}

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
}
