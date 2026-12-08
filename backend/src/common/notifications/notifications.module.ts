import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LineCredentialsCrypto } from './line-credentials-crypto';
import { HttpLineAdapter } from './http-line.adapter';
import { HttpLineRichMenuAdapter } from './http-line-rich-menu.adapter';
import { LINE_RICH_MENU } from './line-rich-menu.port';
import { NOTIFICATION_CHANNEL } from './notification-channel.port';
import { SandboxLineAdapter } from './sandbox-line.adapter';
import { SandboxLineRichMenuAdapter } from './sandbox-line-rich-menu.adapter';

export const LINE_CREDENTIALS_CRYPTO = Symbol('LINE_CREDENTIALS_CRYPTO');

function resolveLineMessagingProvider(
  config: ConfigService,
): 'sandbox' | 'http' {
  const provider = (config.get<string>('LINE_MESSAGING_PROVIDER') ?? 'sandbox')
    .trim()
    .toLowerCase();
  if (provider === 'sandbox' || provider === 'http') {
    return provider;
  }
  throw new Error(`Unsupported LINE_MESSAGING_PROVIDER value: ${provider}`);
}

@Global()
@Module({
  providers: [
    SandboxLineAdapter,
    SandboxLineRichMenuAdapter,
    {
      provide: HttpLineAdapter,
      useFactory: () => new HttpLineAdapter(),
    },
    {
      provide: HttpLineRichMenuAdapter,
      useFactory: () => new HttpLineRichMenuAdapter(),
    },
    {
      provide: NOTIFICATION_CHANNEL,
      inject: [ConfigService, SandboxLineAdapter, HttpLineAdapter],
      useFactory: (
        config: ConfigService,
        sandbox: SandboxLineAdapter,
        http: HttpLineAdapter,
      ) => {
        return resolveLineMessagingProvider(config) === 'sandbox'
          ? sandbox
          : http;
      },
    },
    {
      provide: LINE_RICH_MENU,
      inject: [
        ConfigService,
        SandboxLineRichMenuAdapter,
        HttpLineRichMenuAdapter,
      ],
      useFactory: (
        config: ConfigService,
        sandbox: SandboxLineRichMenuAdapter,
        http: HttpLineRichMenuAdapter,
      ) => {
        return resolveLineMessagingProvider(config) === 'sandbox'
          ? sandbox
          : http;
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
    LINE_RICH_MENU,
    LINE_CREDENTIALS_CRYPTO,
    SandboxLineAdapter,
    HttpLineAdapter,
    SandboxLineRichMenuAdapter,
    HttpLineRichMenuAdapter,
  ],
})
export class NotificationsModule {}
