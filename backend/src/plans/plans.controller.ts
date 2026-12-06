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
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/authz/permissions.guard';
import { RequirePermissions } from '../common/authz/require-permissions.decorator';
import { CurrentUser } from '../common/tenant/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context';
import { CreateInstallmentPlanDto } from './dto/create-installment-plan.dto';
import { PatchInstallmentPlanDto } from './dto/patch-installment-plan.dto';
import { PlanListItem, PlansService } from './plans.service';

@Controller('installment-plans')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get()
  async list(@CurrentUser() user: TenantContext) {
    const plans = await this.plans.list(user);
    return { data: plans.map((plan) => this.serializePlan(plan)) };
  }

  @Post()
  @RequirePermissions('plans.manage')
  async create(
    @CurrentUser() user: TenantContext,
    @Body() body: CreateInstallmentPlanDto,
  ) {
    const plan = await this.plans.create(user, body);
    return { data: this.serializePlan(plan) };
  }

  @Patch(':id')
  @RequirePermissions('plans.manage')
  async patch(
    @CurrentUser() user: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PatchInstallmentPlanDto,
  ) {
    const plan = await this.plans.patch(user, id, body);
    return { data: this.serializePlan(plan) };
  }

  private serializePlan(plan: PlanListItem) {
    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      interestMethod: plan.interestMethod,
      annualRate: plan.annualRate.toFixed(2),
      termMonths: plan.termMonths,
      active: plan.active,
      inUse: plan.inUse,
    };
  }
}
