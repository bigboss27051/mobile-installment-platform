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
import { CreateStaffDto } from './dto/create-staff.dto';
import { PatchStaffDto } from './dto/patch-staff.dto';
import { ResetStaffPasswordDto } from './dto/reset-staff-password.dto';
import { StaffService } from './staff.service';

@Controller('staff')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  @RequirePermissions('staff.manage')
  async list(@CurrentUser() user: TenantContext) {
    const data = await this.staff.list(user);
    return { data };
  }

  @Post()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @RequirePermissions('staff.manage')
  async create(
    @Body() dto: CreateStaffDto,
    @CurrentUser() user: TenantContext,
  ) {
    const data = await this.staff.create(user, dto);
    return { data };
  }

  @Patch(':userId')
  @RequirePermissions('staff.manage')
  async patch(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: PatchStaffDto,
    @CurrentUser() user: TenantContext,
  ) {
    const data = await this.staff.patch(user, userId, dto);
    return { data };
  }

  @Post(':userId/reset-password')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @RequirePermissions('staff.manage')
  async resetPassword(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: ResetStaffPasswordDto,
    @CurrentUser() user: TenantContext,
  ) {
    const data = await this.staff.resetPassword(user, userId, dto.password);
    return { data };
  }
}
