import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { MdmCreditCatalogController } from './mdm-credit-catalog.controller';
import { MdmCreditCatalogService } from './mdm-credit-catalog.service';
import { MdmCreditWalletService } from './mdm-credit-wallet.service';

@Module({
  imports: [PrismaModule],
  providers: [MdmCreditWalletService, MdmCreditCatalogService],
  controllers: [MdmCreditCatalogController],
  exports: [MdmCreditWalletService, MdmCreditCatalogService],
})
export class MdmCreditsModule {}
