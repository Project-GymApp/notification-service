import { Broker } from './broker/connection';
import { MessageConsumer } from './consumer/message.consumer';
import { DeliveryService } from './consumer/delivery.service';
import { NoticePublisher } from './notices/publisher';
import { AmqpNoticeTransport } from './notices/amqp-transport';
import { CircuitBreaker } from './provider/circuit-breaker';
import { ResendAdapter } from './provider/resend.adapter';
import type { DeliveryProvider } from './provider/delivery-provider.port';
import { Metrics } from './observability/metrics';
import type { AppConfig } from './config/config.schema';

export interface Wiring {
  readonly broker: Broker;
  readonly consumer: MessageConsumer;
  readonly metrics: Metrics;
  readonly breaker: CircuitBreaker;
  stop(): Promise<void>;
}

/**
 * Composition root.
 *
 * Takes an optional provider so tests can supply the stub without the network
 * and without a provider key - which is also what lets `pnpm test` run with no
 * credentials at all.
 */
export function wire(config: AppConfig, providerOverride?: DeliveryProvider): Wiring {
  const metrics = new Metrics();

  const broker = new Broker({
    url: config.BROKER_URL,
    retryDelaysMs: config.RETRY_DELAYS_MS,
  });

  const provider =
    providerOverride ??
    new ResendAdapter(config.PROVIDER_API_KEY, config.SENDING_DOMAIN, config.SENDING_LOCAL_PART);

  const breaker = new CircuitBreaker(config.BREAKER_FAILURE_THRESHOLD, config.BREAKER_RESET_MS);

  const consumer = new MessageConsumer({
    broker,
    delivery: new DeliveryService({ provider, appBaseUrl: config.APP_BASE_URL }),
    notices: new NoticePublisher(new AmqpNoticeTransport(broker)),
    breaker,
    metrics,
    retry: { maxAttempts: config.RETRY_MAX_ATTEMPTS, delaysMs: config.RETRY_DELAYS_MS },
  });

  return {
    broker,
    consumer,
    metrics,
    breaker,
    async stop() {
      consumer.stop();
      await broker.stop();
    },
  };
}
