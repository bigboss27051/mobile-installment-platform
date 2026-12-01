import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/authz/permissions.guard';
import { RequirePermissions } from '../common/authz/require-permissions.decorator';
import { CurrentUser } from '../common/tenant/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context';
import { CreateMdmCreditPurchaseDto } from './dto/create-mdm-credit-purchase.dto';
import { MdmCreditPurchaseService } from './mdm-credit-purchase.service';

@Controller('mdm-credits')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class MdmCreditPurchaseController {
  constructor(private readonly purchases: MdmCreditPurchaseService) {}

  @Post('purchases')
  @RequirePermissions('mdmCredits.purchase')
  async create(
    @CurrentUser() user: TenantContext,
    @Body() body: CreateMdmCreditPurchaseDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException('Idempotency-Key header is required.');
    }
    return {
      data: await this.purchases.createPurchase(
        user,
        body.packageId,
        idempotencyKey,
      ),
    };
  }

  @Get('purchases/pending')
  @RequirePermissions('mdmCredits.read')
  async pending(@CurrentUser() user: TenantContext) {
    return { data: await this.purchases.getPending(user) };
  }

  @Get('wallet')
  @RequirePermissions('mdmCredits.read')
  async wallet(@CurrentUser() user: TenantContext) {
    return { data: await this.purchases.getWalletSummary(user) };
  }

  @Get('wallet/txns')
  @RequirePermissions('mdmCredits.read')
  async txns(
    @CurrentUser() user: TenantContext,
    @Query('take') take?: string,
  ) {
    const n = take ? Number(take) : 50;
    return { data: await this.purchases.listWalletTxns(user, n) };
  }
}
