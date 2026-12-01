import {
  Body,
  Controller,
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
import { BranchesService } from './branches.service';
import { CreateBranchDto } from './dto/create-branch.dto';
import { RenameBranchDto } from './dto/rename-branch.dto';

@Controller('branches')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Post()
  @RequirePermissions('staff.manage')
  async create(
    @Body() dto: CreateBranchDto,
    @CurrentUser() user: TenantContext,
  ) {
    const data = await this.branches.create(user, dto);
    return { data };
  }

  @Patch(':branchId')
  @RequirePermissions('staff.manage')
  async rename(
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Body() dto: RenameBranchDto,
    @CurrentUser() user: TenantContext,
  ) {
    const data = await this.branches.rename(user, branchId, dto);
    return { data };
  }
}
