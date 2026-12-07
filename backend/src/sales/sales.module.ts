import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { SalesAdminController } from './sales-admin.controller';
import { SalesAgentService } from './sales-agent.service';
import { SalesAttributionController } from './sales-attribution.controller';
import { SalesAttributionService } from './sales-attribution.service';
import { SalesCommissionService } from './sales-commission.service';
import { SalesController } from './sales.controller';
import { SalesWithdrawService } from './sales-withdraw.service';

@Module({
  imports: [PrismaModule],
  controllers: [
    SalesController,
    SalesAdminController,
    SalesAttributionController,
  ],
  providers: [
    SalesAgentService,
    SalesAttributionService,
    SalesCommissionService,
    SalesWithdrawService,
  ],
  exports: [
    SalesAgentService,
    SalesAttributionService,
    SalesCommissionService,
    SalesWithdrawService,
  ],
})
export class SalesModule {}
