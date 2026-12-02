import {
  Body,
  Controller,
  Delete,
  Get,
  Put,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/authz/permissions.guard';
import { RequirePermissions } from '../common/authz/require-permissions.decorator';
import { CurrentUser } from '../common/tenant/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context';
import { UpsertPaymentAccountDto } from './dto/upsert-payment-account.dto';
import { PaymentAccountService } from './payment-account.service';

@Controller('payment-account')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PaymentAccountController {
  constructor(private readonly accounts: PaymentAccountService) {}

  @Get()
  @RequirePermissions('payments.config')
  async get(@CurrentUser() user: TenantContext) {
    return { data: await this.accounts.get(user) };
  }

  @Put()
  @RequirePermissions('payments.config')
  async upsert(
    @CurrentUser() user: TenantContext,
    @Body() body: UpsertPaymentAccountDto,
  ) {
    return { data: await this.accounts.upsert(user, body) };
  }

  @Delete()
  @RequirePermissions('payments.config')
  async disconnect(@CurrentUser() user: TenantContext) {
    return { data: await this.accounts.disconnect(user) };
  }
}
