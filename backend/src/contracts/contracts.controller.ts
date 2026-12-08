import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/authz/permissions.guard';
import { RequirePermissions } from '../common/authz/require-permissions.decorator';
import { CurrentUser } from '../common/tenant/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context';
import { AllowSupportSession } from '../support/allow-support-session.decorator';
import { ContractReturnToStockService } from './contract-return-to-stock.service';
import { ContractsService } from './contracts.service';
import { ReturnToStockDto } from './dto/return-to-stock.dto';

@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ContractsController {
  constructor(
    private readonly contracts: ContractsService,
    private readonly returnToStockService: ContractReturnToStockService,
  ) {}

  @Post('applications/:id/contracts')
  async createFromApplication(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: TenantContext,
  ) {
    const contract = await this.contracts.createFromApplication(user, id);
    return { data: contract };
  }

  @Get('contracts')
  @AllowSupportSession()
  async list(@CurrentUser() user: TenantContext) {
    const contracts = await this.contracts.list(user);
    return { data: contracts };
  }

  @Get('contracts/:id')
  @AllowSupportSession()
  async getById(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: TenantContext,
  ) {
    const contract = await this.contracts.getById(user, id);
    return { data: contract };
  }

  @Post('contracts/:id/activate')
  @RequirePermissions('contracts.activate')
  async activate(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: TenantContext,
  ) {
    const contract = await this.contracts.activate(user, id);
    return { data: contract };
  }

  @Post('contracts/:id/cancel')
  async cancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: TenantContext,
  ) {
    const contract = await this.contracts.cancel(user, id);
    return { data: contract };
  }

  @Post('contracts/:id/return-to-stock')
  @RequirePermissions('contracts.activate', 'devices.enroll')
  async returnToStock(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReturnToStockDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: TenantContext,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException('Idempotency-Key header is required.');
    }
    const data = await this.returnToStockService.returnToStock(
      user,
      id,
      dto,
      idempotencyKey,
    );
    return { data };
  }
}
