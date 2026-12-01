import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { StaffBranchesController } from './staff-branches.controller';
import { StaffBranchesService } from './staff-branches.service';
import { StaffController } from './staff.controller';
import { StaffService } from './staff.service';

@Module({
  imports: [PrismaModule],
  controllers: [StaffController, StaffBranchesController],
  providers: [StaffService, StaffBranchesService],
  exports: [StaffService, StaffBranchesService],
})
export class StaffModule {}
