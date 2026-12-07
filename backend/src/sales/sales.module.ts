import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { SalesAdminController } from './sales-admin.controller';
import { SalesAgentService } from './sales-agent.service';
import { SalesAttributionController } from './sales-attribution.controller';
import { SalesAttributionService } from './sales-attribution.service';
import { SalesCommissionService } from './sales-commission.service';
import { SalesController } from './sales.controller';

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
  ],
  exports: [
    SalesAgentService,
    SalesAttributionService,
    SalesCommissionService,
  ],
})
export class SalesModule {}
