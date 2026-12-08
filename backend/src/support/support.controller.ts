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
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/authz/permissions.guard';
import { RequirePermissions } from '../common/authz/require-permissions.decorator';
import { CurrentUser } from '../common/tenant/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context';
import { OpenSupportSessionDto } from './dto/open-support-session.dto';
import { SupportSessionService } from './support-session.service';

@Controller('support')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SupportController {
  constructor(private readonly sessions: SupportSessionService) {}

  @Get('tenants')
  @RequirePermissions('tenants.search')
  async searchTenants(
    @CurrentUser() user: TenantContext,
    @Query('q') q?: string,
  ) {
    return { data: await this.sessions.searchTenants(user, q) };
  }

  @Get('sessions/active')
  @RequirePermissions('support.session.manage')
  async active(@CurrentUser() user: TenantContext) {
    return { data: await this.sessions.getActive(user) };
  }

  @Post('sessions')
  @RequirePermissions('support.session.manage')
  async open(
    @CurrentUser() user: TenantContext,
    @Body() dto: OpenSupportSessionDto,
  ) {
    return {
      data: await this.sessions.openSession(user, dto.tenantId, dto.reason),
    };
  }

  @Post('sessions/:id/end')
  @RequirePermissions('support.session.manage')
  async end(
    @CurrentUser() user: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.sessions.endSession(user, id);
    return { data: { ok: true } };
  }
}
