import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { PrismaModule } from '../prisma/prisma.module';
import { SupportController } from './support.controller';
import { SupportSessionInterceptor } from './support-session.interceptor';
import { SupportSessionService } from './support-session.service';

@Module({
  imports: [PrismaModule],
  controllers: [SupportController],
  providers: [
    SupportSessionService,
    {
      provide: APP_INTERCEPTOR,
      useClass: SupportSessionInterceptor,
    },
  ],
  exports: [SupportSessionService],
})
export class SupportModule {}
