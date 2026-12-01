import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PlatformRole } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/authz/permissions.guard';
import { RequirePermissions } from '../common/authz/require-permissions.decorator';
import { CurrentUser } from '../common/tenant/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context';
import { UpdateMdmCreditPackageDto } from './dto/update-mdm-credit-package.dto';
import { MdmCreditCatalogService } from './mdm-credit-catalog.service';

@Controller('mdm-credits/packages')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class MdmCreditCatalogController {
  constructor(private readonly catalog: MdmCreditCatalogService) {}

  @Get()
  @RequirePermissions('mdmCredits.read')
  async list(
    @CurrentUser() user: TenantContext,
    @Query('includeInactive') includeInactive?: string,
  ) {
    const allowInactive =
      user.role === PlatformRole.SUPER_ADMIN && includeInactive === '1';
    return {
      data: await this.catalog.list({ includeInactive: allowInactive }),
    };
  }

  @Patch(':id')
  @RequirePermissions('mdmCredits.catalog.manage')
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateMdmCreditPackageDto,
  ) {
    return { data: await this.catalog.update(id, body) };
  }
}
