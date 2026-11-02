import { Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';
import { Broker } from './connection';

type Config = ConfigService<AppConfig, true>;

/**
 * Owns the broker connection's lifetime. Connecting never throws: the service
 * starts and reports healthy with the broker unreachable (FR-054, SC-019) and
 * reconnects in the background.
 */
@Module({
  providers: [
    {
      provide: Broker,
      useFactory: (c: Config) =>
        new Broker({ url: c.get('BROKER_URL', { infer: true }), retryDelaysMs: c.get('RETRY_DELAYS_MS', { infer: true }) }),
      inject: [ConfigService],
    },
  ],
  exports: [Broker],
})
export class BrokerModule implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(private readonly broker: Broker) {}

  onApplicationBootstrap(): Promise<void> {
    return this.broker.start();
  }

  onModuleDestroy(): Promise<void> {
    return this.broker.stop();
  }
}
