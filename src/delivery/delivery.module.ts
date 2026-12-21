import { Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessagingModule } from '../messaging/messaging.module';
import type { AppConfig } from '../config/app-config';
import { NoticesModule } from '../notices/notices.module';
import { ObservabilityModule } from '../observability/observability.module';
import { DELIVERY_PROVIDER } from '../provider/delivery-provider.token';
import { type DeliveryProvider } from '../provider/interfaces/delivery-provider.interface';
import { ProviderModule } from '../provider/provider.module';
import { DeliveryService } from './delivery.service';
import { MessageConsumer } from './delivery.consumer';

/**
 * Subscribe, validate, deliver, notice, acknowledge.
 * The handler is registered at bootstrap; the broker attaches it whenever it
 * is (re)connected.
 */
@Module({
  imports: [MessagingModule, ProviderModule, NoticesModule, ObservabilityModule],
  providers: [
    {
      provide: DeliveryService,
      useFactory: (provider: DeliveryProvider, c: ConfigService<AppConfig, true>) =>
        new DeliveryService({ provider, appBaseUrl: c.get('APP_BASE_URL', { infer: true }), consoleBaseUrl: c.get('CONSOLE_BASE_URL', { infer: true }) }),
      inject: [DELIVERY_PROVIDER, ConfigService],
    },
    MessageConsumer,
  ],
})
export class DeliveryModule implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(private readonly consumer: MessageConsumer) {}

  onApplicationBootstrap(): Promise<void> {
    return this.consumer.start();
  }

  onModuleDestroy(): void {
    this.consumer.stop();
  }
}
