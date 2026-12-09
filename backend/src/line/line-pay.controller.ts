import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { CreateLinePayIntentDto } from './dto/create-line-pay-intent.dto';
import { LinePaySessionService } from './line-pay-session.service';

@Controller('line/pay-sessions')
export class LinePayController {
  constructor(private readonly paySessions: LinePaySessionService) {}

  @Get(':token')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async get(@Param('token') token: string) {
    return this.paySessions.getSessionView(token);
  }

  @Get(':token/awaiting-intents')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async listAwaiting(@Param('token') token: string) {
    return this.paySessions.listAwaitingIntents(token);
  }

  @Get(':token/payment-intents/:intentId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async getIntent(
    @Param('token') token: string,
    @Param('intentId', ParseUUIDPipe) intentId: string,
  ) {
    const intent = await this.paySessions.getPaymentIntent(token, intentId);
    return { data: intent };
  }

  @Post(':token/payment-intents')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async createIntent(
    @Param('token') token: string,
    @Body() dto: CreateLinePayIntentDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException('Idempotency-Key header is required.');
    }
    const intent = await this.paySessions.createPaymentIntent({
      rawToken: token,
      contractId: dto.contractId,
      amountChoice: dto.amountChoice,
      idempotencyKey,
    });
    return { data: intent };
  }

  @Post(':token/payment-intents/:intentId/slip')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  async uploadSlip(
    @Param('token') token: string,
    @Param('intentId', ParseUUIDPipe) intentId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('file is required');
    }
    return this.paySessions.uploadSlip({
      rawToken: token,
      intentId,
      file: file.buffer,
      mimeType: file.mimetype,
    });
  }
}
