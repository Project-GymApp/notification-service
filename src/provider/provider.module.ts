import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';
import { CircuitBreaker } from './circuit-breaker';
import { DELIVERY_PROVIDER } from './delivery-provider.token';
import { ResendAdapter } from './resend.adapter';
import { UnsentProvider } from './unsent.provider';

type Config = ConfigService<AppConfig, true>;

/**
 * The delivery provider behind its port, and the breaker that protects this
 * service from it (FR-028a). Tests replace DELIVERY_PROVIDER with a stub, so
 * `pnpm test` needs no provider key.
 */
@Module({
  providers: [
    {
      provide: DELIVERY_PROVIDER,
      // A blank key is local development: nothing is sent (unsent.provider.ts).
      useFactory: (c: Config) => {
        const key = c.get('PROVIDER_API_KEY', { infer: true });
        return key
          ? new ResendAdapter(key, c.get('SENDING_DOMAIN', { infer: true }), c.get('SENDING_LOCAL_PART', { infer: true }))
          : new UnsentProvider();
      },
      inject: [ConfigService],
    },
    {
      provide: CircuitBreaker,
      useFactory: (c: Config) =>
        new CircuitBreaker(c.get('BREAKER_FAILURE_THRESHOLD', { infer: true }), c.get('BREAKER_RESET_MS', { infer: true })),
      inject: [ConfigService],
    },
  ],
  exports: [DELIVERY_PROVIDER, CircuitBreaker],
})
export class ProviderModule {}
