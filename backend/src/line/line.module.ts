import { Module, forwardRef } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { LineConfigService } from './line-config.service';
import { LineController } from './line.controller';
import { LineInstallmentQueryService } from './line-installment-query.service';
import { LineLinkingService } from './line-linking.service';
import { LineNotifyService } from './line-notify.service';
import { LinePaySessionService } from './line-pay-session.service';
import { LineWebhookController } from './line-webhook.controller';
import { LineWebhookService } from './line-webhook.service';

@Module({
  imports: [forwardRef(() => PaymentsModule)],
  controllers: [LineController, LineWebhookController],
  providers: [
    LineConfigService,
    LineLinkingService,
    LineInstallmentQueryService,
    LineNotifyService,
    LinePaySessionService,
    LineWebhookService,
  ],
  exports: [
    LineNotifyService,
    LineConfigService,
    LineLinkingService,
    LinePaySessionService,
  ],
})
export class LineModule {}
