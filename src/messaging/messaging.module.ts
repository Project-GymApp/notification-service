import { Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';
import { Broker } from './broker';

type Config = ConfigService<AppConfig, true>;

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
export class MessagingModule implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(private readonly broker: Broker) {}

  onApplicationBootstrap(): Promise<void> {
    return this.broker.start();
  }

  onModuleDestroy(): Promise<void> {
    return this.broker.stop();
  }
}
