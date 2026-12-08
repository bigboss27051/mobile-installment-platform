import { Module } from '@nestjs/common';
import { DevicesModule } from '../devices/devices.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ContractReturnToStockService } from './contract-return-to-stock.service';
import { ContractsController } from './contracts.controller';
import { ContractsService } from './contracts.service';

@Module({
  imports: [PrismaModule, DevicesModule],
  controllers: [ContractsController],
  providers: [ContractsService, ContractReturnToStockService],
  exports: [ContractsService],
})
export class ContractsModule {}
