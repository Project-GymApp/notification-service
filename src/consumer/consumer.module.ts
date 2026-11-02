import { Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BrokerModule } from '../broker/broker.module';
import type { AppConfig } from '../config/app-config';
import { NoticesModule } from '../notices/notices.module';
import { ObservabilityModule } from '../observability/observability.module';
import { DELIVERY_PROVIDER, type DeliveryProvider } from '../provider/delivery-provider.port';
import { ProviderModule } from '../provider/provider.module';
import { DeliveryService } from './delivery.service';
import { MessageConsumer } from './message.consumer';

/**
 * Subscribe, validate, deliver, notice, acknowledge (contracts/delivery.md).
 * The handler is registered at bootstrap; the broker attaches it whenever it
 * is (re)connected.
 */
@Module({
  imports: [BrokerModule, ProviderModule, NoticesModule, ObservabilityModule],
  providers: [
    {
      provide: DeliveryService,
      useFactory: (provider: DeliveryProvider, c: ConfigService<AppConfig, true>) =>
        new DeliveryService({ provider, appBaseUrl: c.get('APP_BASE_URL', { infer: true }) }),
      inject: [DELIVERY_PROVIDER, ConfigService],
    },
    MessageConsumer,
  ],
})
export class ConsumerModule implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(private readonly consumer: MessageConsumer) {}

  onApplicationBootstrap(): Promise<void> {
    return this.consumer.start();
  }

  onModuleDestroy(): void {
    this.consumer.stop();
  }
}
