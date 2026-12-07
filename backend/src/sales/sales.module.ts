import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { SalesAdminController } from './sales-admin.controller';
import { SalesAgentService } from './sales-agent.service';
import { SalesController } from './sales.controller';

@Module({
  imports: [PrismaModule],
  controllers: [SalesController, SalesAdminController],
  providers: [SalesAgentService],
  exports: [SalesAgentService],
})
export class SalesModule {}
