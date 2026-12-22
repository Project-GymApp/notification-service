import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Channel, ConsumeMessage } from 'amqplib';
import { Broker } from '../messaging/broker';
import type { AppConfig } from '../config/app-config';
import { SEND_QUEUE } from '../messaging/topology';
import { validate } from './validate';
import { DeliveryService } from './delivery.service';
import { ATTEMPT_HEADER, attemptOf, decideRetry, RETRY_EXCHANGE } from './retry';
import type { DeliveryPayload } from './delivery-payload';
import { NoticePublisher } from '../notices/notice.publisher';
import { CircuitBreaker } from '../provider/circuit-breaker';
import { Metrics } from '../observability/metrics';
import { Logger } from '../observability/logging';
import type { ConsumerDeps } from './interfaces/consumer-deps.interface';

@Injectable()
export class MessageConsumer {
  private readonly log = new Logger('consumer');
  private resumeTimer?: NodeJS.Timeout;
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
    if (!this.deps.breaker.allowsAttempt()) {
      safeNack(channel, msg);
      return;
    }

    let raw: unknown;
    try {
      raw = JSON.parse(msg.content.toString('utf8'));
    } catch {
      this.deps.metrics.quarantine();
      this.log.warn('message quarantined', { detail: 'unparseable body' });
      safeAck(channel, msg);
      return;
    }

    const result = validate(raw);

    if (result.outcome === 'quarantine') {
      this.deps.metrics.quarantine();
      this.log.warn('message quarantined', { detail: result.reason });
      safeAck(channel, msg);
      return;
    }

    if (result.outcome === 'abandon') {
      await this.settle(channel, msg, () => this.abandon(result.tenantId, typeOf(raw), 'MALFORMED_MESSAGE', result.reason, eventIdOf(raw)));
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
        this.log.info('delivered', {
          tenantId: payload.tenantId ?? undefined,
          messageType: payload.messageType,
          outcome: 'delivered',
        });
        const tenantId = payload.tenantId;
        await this.settle(channel, msg, async () => {
          if (tenantId) await this.deps.notices.delivered({ tenantId, messageType: payload.messageType, requestEventId: payload.eventId });
        });
        return;
      }

      case 'abandoned': {
        this.deps.metrics.attemptFailed();
        await this.settle(channel, msg, () =>
          this.abandon(payload.tenantId, payload.messageType, settlement.failureClass, settlement.detail, payload.eventId),
        );
        return;
      }

      case 'retry': {
        this.deps.metrics.attemptFailed();
        this.deps.breaker.recordTransientFailure();
        this.deps.metrics.circuit(this.deps.breaker.state);
        await this.scheduleRetry(payload, msg, channel);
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
      await this.settle(channel, msg, () =>
        this.abandon(
          payload.tenantId,
          payload.messageType,
          decision.reason?.includes('expired') || decision.reason?.includes('expires')
            ? 'CAPABILITY_EXPIRED'
            : 'PROVIDER_UNAVAILABLE',
          decision.reason ?? 'retries exhausted',
          payload.eventId,
        ),
      );
      return;
    }

    const published = await this.deps.broker.publish(
      RETRY_EXCHANGE,
      decision.routingKey!,
      JSON.parse(msg.content.toString('utf8')),
      {
        headers: { [ATTEMPT_HEADER]: decision.nextAttempt },
        ...(decision.expiration ? { expiration: decision.expiration } : {}),
      },
    );

    if (published) {
      safeAck(channel, msg);
      this.log.warn('retry scheduled', {
        tenantId: payload.tenantId ?? undefined,
        messageType: payload.messageType,
        attempt: decision.nextAttempt,
      });
    } else {
      safeNack(channel, msg);
    }
  }

  private async settle(channel: Channel, msg: ConsumeMessage, notice: () => Promise<void>): Promise<void> {
    try {
      await notice();
    } catch (err) {
      this.log.warn('notice not confirmed, message requeued', { failureClass: (err as Error).name });
      safeNack(channel, msg);
      return;
    }
    safeAck(channel, msg);
  }

  private async abandon(
    tenantId: string | null,
    messageType: string,
    failureClass: Parameters<NoticePublisher['abandoned']>[0]['failureClass'],
    detail: string,
    requestEventId: string | undefined,
  ): Promise<void> {
    this.deps.metrics.abandoned(messageType, failureClass);
    if (tenantId) await this.deps.notices.abandoned({ tenantId, messageType, failureClass, requestEventId });
    this.log.warn('abandoned', { tenantId: tenantId ?? undefined, messageType, outcome: 'abandoned', failureClass, detail });
  }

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

function safeAck(channel: Channel, msg: ConsumeMessage): void {
  try {
    channel.ack(msg);
  } catch {
  }
}

function safeNack(channel: Channel, msg: ConsumeMessage): void {
  try {
    channel.nack(msg, false, true);
  } catch {
  }
}

function eventIdOf(raw: unknown): string | undefined {
  const id = (raw as { eventId?: unknown })?.eventId;
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}

function typeOf(raw: unknown): string {
  const t = (raw as { payload?: { type?: unknown } })?.payload?.type;
  return typeof t === 'string' ? t : 'UNKNOWN';
}
