import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LineCredentialsCrypto } from './line-credentials-crypto';
import { HttpLineAdapter } from './http-line.adapter';
import { NOTIFICATION_CHANNEL } from './notification-channel.port';
import { SandboxLineAdapter } from './sandbox-line.adapter';

export const LINE_CREDENTIALS_CRYPTO = Symbol('LINE_CREDENTIALS_CRYPTO');

@Global()
@Module({
  providers: [
    SandboxLineAdapter,
    {
      provide: HttpLineAdapter,
      useFactory: () => new HttpLineAdapter(),
    },
    {
      provide: NOTIFICATION_CHANNEL,
      inject: [ConfigService, SandboxLineAdapter, HttpLineAdapter],
      useFactory: (
        config: ConfigService,
        sandbox: SandboxLineAdapter,
        http: HttpLineAdapter,
      ) => {
        const provider = (
          config.get<string>('LINE_MESSAGING_PROVIDER') ?? 'sandbox'
        )
          .trim()
          .toLowerCase();
        if (provider === 'sandbox') {
          return sandbox;
        }
        if (provider === 'http') {
          return http;
        }
        throw new Error(
          `Unsupported LINE_MESSAGING_PROVIDER value: ${provider}`,
        );
      },
    },
    {
      provide: LINE_CREDENTIALS_CRYPTO,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const key =
          config.get<string>('LINE_CREDENTIALS_ENCRYPTION_KEY') ||
          config.getOrThrow<string>('NATIONAL_ID_ENCRYPTION_KEY');
        return new LineCredentialsCrypto(key);
      },
    },
  ],
  exports: [
    NOTIFICATION_CHANNEL,
    LINE_CREDENTIALS_CRYPTO,
    SandboxLineAdapter,
    HttpLineAdapter,
  ],
})
export class NotificationsModule {}
