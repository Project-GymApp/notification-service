import { RabbitMQContainer, type StartedRabbitMQContainer } from '@testcontainers/rabbitmq';
import amqplib, { type ChannelModel, type Channel } from 'amqplib';
import { randomUUID } from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { Broker } from '../../src/messaging/broker';
import { EXCHANGE, SEND_ROUTING_KEY, SEND_QUEUE } from '../../src/messaging/topology';
import { CircuitBreaker } from '../../src/provider/circuit-breaker';
import { DELIVERY_PROVIDER } from '../../src/provider/delivery-provider.token';
import { Metrics } from '../../src/observability/metrics';
import { StubProvider } from './stub-provider';

/** The running service's providers a test reaches for directly. */
export interface RunningApp {
  readonly broker: Broker;
  readonly breaker: CircuitBreaker;
  readonly metrics: Metrics;
}

/**
 * A real RabbitMQ for the tests that need one.
 *
 * Expiry, dead-letter routing and redelivery are broker behaviours. Faking
 * them would only test the fake, and the properties being proved here -
 * nothing lost while the service is down, one redelivery is one email - are
 * exactly the ones a fake would get wrong.
 */
export class BrokerHarness {
  container!: StartedRabbitMQContainer;
  url!: string;
  provider!: StubProvider;
  app?: RunningApp;
  private module?: TestingModule;

  private conn?: ChannelModel;
  private channel?: Channel;

  async startContainer(): Promise<void> {
    this.container = await new RabbitMQContainer('rabbitmq:4-alpine').start();
    this.url = this.container.getAmqpUrl();
  }

  async stopContainer(): Promise<void> {
    await this.channel?.close().catch(() => undefined);
    await this.conn?.close().catch(() => undefined);
    await this.container?.stop();
  }

  /**
   * Boots the service against the container, with the stub provider in place
   * of the real one. Retry delays are short so a test can observe a retry.
   * No HTTP listener: the bootstrap hooks start the broker and the consumer.
   */
  async startApp(over: Record<string, string> = {}): Promise<RunningApp> {
    this.provider = new StubProvider();
    const env = {
      BROKER_URL: this.url,
      SENDING_DOMAIN: 'virtue.test',
      APP_BASE_URL: 'https://virtue.test',
      CONSOLE_BASE_URL: 'https://consola.virtue.test',
      RETRY_MAX_ATTEMPTS: '3',
      RETRY_DELAYS_MS: '500,500',
      BREAKER_FAILURE_THRESHOLD: '3',
      BREAKER_RESET_MS: '1000',
      ...over,
    } as NodeJS.ProcessEnv;

    const module = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] })
      .overrideProvider(DELIVERY_PROVIDER)
      .useValue(this.provider)
      .compile();
    await module.init();
    this.module = module;
    this.app = { broker: module.get(Broker), breaker: module.get(CircuitBreaker), metrics: module.get(Metrics) };
    await waitFor(() => this.app!.broker.isConsuming, 10_000, 'consumer to attach');
    return this.app;
  }

  async stopApp(): Promise<void> {
    await this.module?.close();
    this.module = undefined;
    this.app = undefined;
  }

  private async admin(): Promise<Channel> {
    if (!this.channel) {
      this.conn = await amqplib.connect(this.url);
      this.channel = await this.conn.createChannel();
    }
    return this.channel;
  }

  /** Publishes a delivery request exactly as Auth would. */
  async publish(over: Partial<SendOptions> = {}): Promise<PublishedMessage> {
    const o: SendOptions = {
      type: 'PASSWORD_RECOVERY',
      tenantId: '3af7e5c2-0000-4000-8000-000000000001',
      to: `ana-${randomUUID()}@example.test`,
      variables: { gymName: 'Gimnasio Norte', gymSlug: 'gimnasio-norte' },
      capability: `cap-${randomUUID()}`,
      ttlMs: 30 * 60_000,
      ...over,
    };

    const carries = o.capability !== null;
    // A broker expiration must be a non-negative integer, so a test wanting
    // an already-dead capability sets expiresAt in the past while the broker
    // TTL stays valid. That is also the real-world case: the message was
    // published legitimately and sat in the queue too long.
    const expiresAt = o.expiresAt ?? new Date(Date.now() + o.ttlMs);
    const brokerTtl = Math.max(0, o.ttlMs);
    const eventId = randomUUID();

    const body = {
      eventId,
      eventType: 'notification.message.send',
      eventVersion: 1,
      tenantId: o.tenantId,
      occurredAt: new Date().toISOString(),
      actorType: 'SYSTEM',
      actorStaffId: null,
      payload: {
        type: o.type,
        to: o.to,
        variables: o.variables,
        ...(carries
          ? { capability: o.capability, capabilityExpiresAt: expiresAt.toISOString() }
          : {}),
      },
    };

    const ch = await this.admin();
    ch.publish(EXCHANGE, SEND_ROUTING_KEY, Buffer.from(JSON.stringify(body)), {
      persistent: true,
      ...(carries ? { expiration: String(brokerTtl) } : {}),
    });

    return { eventId, to: o.to, capability: o.capability ?? undefined, body };
  }

  /** Publishes a body verbatim - for malformed-message cases. */
  async publishRaw(body: unknown): Promise<void> {
    const ch = await this.admin();
    ch.publish(EXCHANGE, SEND_ROUTING_KEY, Buffer.from(JSON.stringify(body)), { persistent: true });
  }

  /**
   * Empties every queue between tests.
   *
   * The container is shared across a suite for speed, so a message left by an
   * earlier test would be consumed by a later one and skew its counts. That
   * made the breaker test pass alone and fail in the suite - a flaky test,
   * which is worse than no test.
   *
   * Uses a THROWAWAY channel, not the shared one. In AMQP a failed operation
   * closes the channel, so purging a queue that does not exist yet would kill
   * the cached channel and hang every later call on it.
   */
  async purge(): Promise<void> {
    if (!this.conn) {
      this.conn = await amqplib.connect(this.url);
    }
    const queues = [SEND_QUEUE, ...[500, 60000, 300000, 900000].map((d) => `notification.retry.${d}`)];
    for (const q of queues) {
      const ch = await this.conn.createChannel();
      // A 404 rejects AND closes this channel - which is why it is its own.
      ch.on('error', () => undefined);
      try {
        await ch.purgeQueue(q);
        await ch.close();
      } catch {
        // Queue absent in this run. The channel is already dead; drop it.
      }
    }
  }

  /**
   * Messages held anywhere in the broker - the send queue plus every retry
   * queue.
   *
   * A message mid-backoff is in a retry queue, not the send queue, and counting
   * only the latter makes an assertion race the backoff delay. The property
   * worth testing is "still held by the broker", not "in one particular queue".
   */
  async totalQueued(retryDelaysMs: number[] = [500, 200, 60000, 300000, 900000]): Promise<number> {
    let total = await this.queueDepth(SEND_QUEUE);
    for (const d of retryDelaysMs) {
      try {
        total += await this.queueDepth(`notification.retry.${d}`);
      } catch {
        // Not declared in this run.
      }
    }
    return total;
  }

  async queueDepth(queue: string = SEND_QUEUE): Promise<number> {
    // Own channel: checkQueue on a queue that does not exist is a 404, which
    // closes the channel it ran on.
    if (!this.conn) this.conn = await amqplib.connect(this.url);
    const ch = await this.conn.createChannel();
    ch.on('error', () => undefined);
    try {
      const { messageCount } = await ch.checkQueue(queue);
      await ch.close();
      return messageCount;
    } catch {
      return 0;
    }
  }

  /** Collects notices this service publishes, so a test can assert on them. */
  async captureNotices(): Promise<CapturedNotices> {
    const ch = await this.admin();
    const q = await ch.assertQueue('', { exclusive: true });
    await ch.bindQueue(q.queue, EXCHANGE, 'notification.message.delivered');
    await ch.bindQueue(q.queue, EXCHANGE, 'notification.message.abandoned');

    const received: Array<Record<string, unknown>> = [];
    await ch.consume(q.queue, (m) => {
      if (!m) return;
      received.push(JSON.parse(m.content.toString()));
      ch.ack(m);
    });
    return {
      all: received,
      waitFor: (n: number, ms = 15_000) => waitFor(() => received.length >= n, ms, `${n} notice(s)`),
    };
  }
}

interface SendOptions {
  type: string;
  tenantId: string;
  to: string;
  variables: Record<string, string>;
  /** null means "send no capability", for non-capability types. */
  capability: string | null;
  ttlMs: number;
  /** Overrides the capability deadline without touching the broker TTL. */
  expiresAt?: Date;
}

export interface PublishedMessage {
  eventId: string;
  to: string;
  capability?: string;
  body: unknown;
}

export interface CapturedNotices {
  all: Array<Record<string, unknown>>;
  waitFor(n: number, ms?: number): Promise<void>;
}

export async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs: number,
  what: string,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out after ${timeoutMs}ms waiting for ${what}`);
}
