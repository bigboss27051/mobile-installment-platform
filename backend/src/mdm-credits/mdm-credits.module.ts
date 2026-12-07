import { Module, forwardRef } from '@nestjs/common';
import { PaymentsGatewayModule } from '../common/payments/payments-gateway.module';
import { PrismaModule } from '../prisma/prisma.module';
import { SalesModule } from '../sales/sales.module';
import { MdmCreditAdminController } from './mdm-credit-admin.controller';
import { MdmCreditCatalogController } from './mdm-credit-catalog.controller';
import { MdmCreditCatalogService } from './mdm-credit-catalog.service';
import { MdmCreditPurchaseController } from './mdm-credit-purchase.controller';
import { MdmCreditPurchaseService } from './mdm-credit-purchase.service';
import { MdmCreditWalletService } from './mdm-credit-wallet.service';

@Module({
  imports: [PrismaModule, PaymentsGatewayModule, forwardRef(() => SalesModule)],
  providers: [
    MdmCreditWalletService,
    MdmCreditCatalogService,
    MdmCreditPurchaseService,
  ],
  controllers: [
    MdmCreditCatalogController,
    MdmCreditPurchaseController,
    MdmCreditAdminController,
  ],
  exports: [
    MdmCreditWalletService,
    MdmCreditCatalogService,
    MdmCreditPurchaseService,
  ],
})
export class MdmCreditsModule {}
