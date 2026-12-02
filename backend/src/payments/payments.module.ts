import { Module, forwardRef } from '@nestjs/common';
import { PaymentsGatewayModule } from '../common/payments/payments-gateway.module';
import { DevicesModule } from '../devices/devices.module';
import { LineModule } from '../line/line.module';
import { MdmCreditsModule } from '../mdm-credits/mdm-credits.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PaymentAccountController } from './payment-account.controller';
import { PaymentAccountService } from './payment-account.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { WebhooksController } from './webhooks.controller';

@Module({
  imports: [
    PaymentsGatewayModule,
    PrismaModule,
    DevicesModule,
    forwardRef(() => LineModule),
    MdmCreditsModule,
  ],
  controllers: [
    PaymentsController,
    WebhooksController,
    PaymentAccountController,
  ],
  providers: [PaymentsService, PaymentAccountService],
  exports: [PaymentsService, PaymentAccountService],
})
export class PaymentsModule {}
