import { Module, forwardRef } from '@nestjs/common';
import { StorageModule } from '../common/storage/storage.module';
import { PaymentsModule } from '../payments/payments.module';
import { LineConfigService } from './line-config.service';
import { LineController } from './line.controller';
import { LineInstallmentQueryService } from './line-installment-query.service';
import { LineLinkingService } from './line-linking.service';
import { LineNotifyService } from './line-notify.service';
import { LinePayController } from './line-pay.controller';
import { LinePaySessionService } from './line-pay-session.service';
import { LineRichMenuService } from './line-rich-menu.service';
import { LineWebhookController } from './line-webhook.controller';
import { LineWebhookService } from './line-webhook.service';

@Module({
  imports: [forwardRef(() => PaymentsModule), StorageModule],
  controllers: [LineController, LineWebhookController, LinePayController],
  providers: [
    LineConfigService,
    LineLinkingService,
    LineInstallmentQueryService,
    LineNotifyService,
    LinePaySessionService,
    LineRichMenuService,
    LineWebhookService,
  ],
  exports: [
    LineNotifyService,
    LineConfigService,
    LineLinkingService,
    LinePaySessionService,
    LineRichMenuService,
  ],
})
export class LineModule {}
