import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Channel, ConsumeMessage } from 'amqplib';
import { Broker } from '../broker/connection';
import type { AppConfig } from '../config/app-config';
import { SEND_QUEUE } from '../broker/topology';
import { validate } from './validate';
import { DeliveryService } from './delivery.service';
import { ATTEMPT_HEADER, attemptOf, decideRetry, RETRY_EXCHANGE, type RetryPolicy } from './retry';
import type { DeliveryPayload } from './payload';
import { NoticePublisher } from '../notices/publisher';
import { CircuitBreaker } from '../provider/circuit-breaker';
import { Metrics } from '../observability/metrics';
import { Logger } from '../observability/logging';

export interface ConsumerDeps {
  readonly broker: Broker;
  readonly delivery: DeliveryService;
  readonly notices: NoticePublisher;
  readonly breaker: CircuitBreaker;
  readonly metrics: Metrics;
  readonly retry: RetryPolicy;
}

/**
 * The settle path (contracts/delivery.md).
 *
 * Order matters and is not negotiable: deliver, publish the notice, THEN
 * acknowledge. Acknowledging first would mean a crash loses a password reset;
 * acknowledging last means a crash redelivers it, which is why the provider
 * receives a stable idempotency key (FR-028).
 */
@Injectable()
export class MessageConsumer {
  private readonly log = new Logger('consumer');
  private resumeTimer?: NodeJS.Timeout;
  /** Guards against concurrent handlers all trying to pause at once. */
  private pausing = false;
  private readonly deps: ConsumerDeps;

  constructor(
    broker: Broker,
    delivery: DeliveryService,
    notices: NoticePublisher,
    breaker: CircuitBreaker,
    metrics: Metrics,
    config: ConfigService<AppConfig, true>,
  ) {
    const retry = { maxAttempts: config.get('RETRY_MAX_ATTEMPTS', { infer: true }), delaysMs: config.get('RETRY_DELAYS_MS', { infer: true }) };
    this.deps = { broker, delivery, notices, breaker, metrics, retry };
  }

  async start(): Promise<void> {
    await this.deps.broker.consume(SEND_QUEUE, (msg, channel) => this.handle(msg, channel));
  }

  stop(): void {
    clearTimeout(this.resumeTimer);
  }

  private async handle(msg: ConsumeMessage, channel: Channel): Promise<void> {
    // The circuit is open and this message was already in flight when it
    // opened. Put it back untouched; consumption has been stopped elsewhere,
    // so nothing further arrives (FR-028a).
    //
    // Deliberately does NOT cancel the consumer here: several handlers run
    // concurrently, and cancelling the same tag from each of them closes the
    // channel. Pausing happens once, on the failure path below.
    if (!this.deps.breaker.allowsAttempt()) {
      safeNack(channel, msg);
      return;
    }

    let raw: unknown;
    try {
      raw = JSON.parse(msg.content.toString('utf8'));
    } catch {
      // Unparseable. There is no tenant to attribute anything to, so this is
      // the quarantine case - and the raw buffer is NEVER logged, because it
      // is the one thing still holding the capability in clear.
      this.deps.metrics.quarantine();
      this.log.warn('message quarantined', { detail: 'unparseable body' });
      channel.ack(msg);
      return;
    }

    const result = validate(raw);

    if (result.outcome === 'quarantine') {
      // No resolvable tenant. A notice needs one and inventing it would
      // default a tenant, which FR-017 forbids outright. Count it and drop it.
      this.deps.metrics.quarantine();
      this.log.warn('message quarantined', { detail: result.reason });
      channel.ack(msg);
      return;
    }

    if (result.outcome === 'abandon') {
      await this.abandon(result.tenantId, typeOf(raw), 'MALFORMED_MESSAGE', result.reason);
      channel.ack(msg);
      return;
    }

    await this.deliver(result.payload, msg, channel);
  }

  private async deliver(
    payload: DeliveryPayload,
    msg: ConsumeMessage,
    channel: Channel,
  ): Promise<void> {
    this.deps.metrics.attempted(payload.messageType);
    const settlement = await this.deps.delivery.attempt(payload);

    switch (settlement.outcome) {
      case 'delivered': {
        this.deps.breaker.recordSuccess();
        this.deps.metrics.circuit(this.deps.breaker.state);
        this.deps.metrics.delivered(payload.messageType);
        await this.deps.notices.delivered({
          tenantId: payload.tenantId,
          messageType: payload.messageType,
        });
        this.log.info('delivered', {
          tenantId: payload.tenantId,
          messageType: payload.messageType,
          outcome: 'delivered',
        });
        channel.ack(msg); // last, always
        return;
      }

      case 'abandoned': {
        // A rejected address is the provider working correctly - it says
        // nothing about provider health, so it must not count toward the
        // breaker or a typo would open it. It is still a message that did not
        // arrive, so it counts toward the sustained-failure rate (FR-052).
        this.deps.metrics.attemptFailed();
        await this.abandon(
          payload.tenantId,
          payload.messageType,
          settlement.failureClass,
          settlement.detail,
        );
        channel.ack(msg);
        return;
      }

      case 'retry': {
        this.deps.metrics.attemptFailed();
        this.deps.breaker.recordTransientFailure();
        this.deps.metrics.circuit(this.deps.breaker.state);
        await this.scheduleRetry(payload, msg, channel);
        // Pause as soon as the breaker opens, rather than waiting for the
        // next message to discover it. In-flight messages finish normally and
        // no new ones arrive.
        if (!this.deps.breaker.allowsAttempt()) await this.pauseUntilBreakerCloses();
        return;
      }
    }
  }

  private async scheduleRetry(
    payload: DeliveryPayload,
    msg: ConsumeMessage,
    channel: Channel,
  ): Promise<void> {
    const attempt = attemptOf(msg.properties.headers as Record<string, unknown> | undefined);
    const decision = decideRetry(payload, attempt, this.deps.retry);

    if (decision.action === 'giveUp') {
      await this.abandon(
        payload.tenantId,
        payload.messageType,
        decision.reason?.includes('expired') || decision.reason?.includes('expires')
          ? 'CAPABILITY_EXPIRED'
          : 'PROVIDER_UNAVAILABLE',
        decision.reason ?? 'retries exhausted',
      );
      channel.ack(msg);
      return;
    }

    const published = this.deps.broker.publish(
      RETRY_EXCHANGE,
      decision.routingKey!,
      JSON.parse(msg.content.toString('utf8')),
      {
        headers: { [ATTEMPT_HEADER]: decision.nextAttempt },
        ...(decision.expiration ? { expiration: decision.expiration } : {}),
      },
    );

    if (published) {
      // The copy is safely on the delay queue, so the original can go.
      channel.ack(msg);
      this.log.warn('retry scheduled', {
        tenantId: payload.tenantId,
        messageType: payload.messageType,
        attempt: decision.nextAttempt,
      });
    } else {
      // Publishing the copy failed. Requeue the original rather than ack it,
      // or the message is lost between the two.
      safeNack(channel, msg);
    }
  }

  private async abandon(
    tenantId: string,
    messageType: string,
    failureClass: Parameters<NoticePublisher['abandoned']>[0]['failureClass'],
    detail: string,
  ): Promise<void> {
    this.deps.metrics.abandoned(messageType, failureClass);
    await this.deps.notices.abandoned({ tenantId, messageType, failureClass });
    this.log.warn('abandoned', { tenantId, messageType, outcome: 'abandoned', failureClass, detail });
  }

  /** Stop consuming while the breaker is open; probe once it half-opens. */
  private async pauseUntilBreakerCloses(): Promise<void> {
    if (this.pausing || !this.deps.broker.isConsuming) return;
    this.pausing = true;
    await this.deps.broker.pauseConsuming();
    this.deps.metrics.circuit(this.deps.breaker.state);

    clearTimeout(this.resumeTimer);
    this.resumeTimer = setTimeout(() => {
      void (async () => {
        if (this.deps.breaker.allowsAttempt()) {
          this.pausing = false;
          await this.deps.broker.resume();
          this.deps.metrics.circuit(this.deps.breaker.state);
          this.log.info('consumption resumed');
        } else {
          this.pausing = false;
          await this.pauseUntilBreakerCloses();
        }
      })();
    }, 1000);
    this.resumeTimer.unref?.();
  }
}

/**
 * A nack on a channel the broker has already closed throws. That is not worth
 * crashing a consumer over - the message is unacked, so the broker redelivers
 * it when the connection comes back.
 */
function safeNack(channel: Channel, msg: ConsumeMessage): void {
  try {
    channel.nack(msg, false, true);
  } catch {
    // Channel gone; the message stays unacked and will be redelivered.
  }
}

/** Best-effort type for telemetry on a malformed message. Never a value. */
function typeOf(raw: unknown): string {
  const t = (raw as { payload?: { type?: unknown } })?.payload?.type;
  return typeof t === 'string' ? t : 'UNKNOWN';
}
