import { ConfigService } from '@nestjs/config';
import type { Channel, ConsumeMessage } from 'amqplib';
import type { Broker } from '../../src/messaging/broker';
import type { MessageHandler } from '../../src/messaging/interfaces/message-handler.interface';
import { DeliveryService } from '../../src/delivery/delivery.service';
import { MessageConsumer } from '../../src/delivery/delivery.consumer';
import { NoticePublisher } from '../../src/notices/notice.publisher';
import { type NoticeEnvelope } from '../../src/notices/interfaces/notice-envelope.interface';
import { type NoticeTransport } from '../../src/notices/interfaces/notice-transport.interface';
import { NoticeNotConfirmed } from '../../src/notices/notice-not-confirmed.error';
import { Metrics } from '../../src/observability/metrics';
import { CircuitBreaker } from '../../src/provider/circuit-breaker';
import { StubProvider } from '../support/stub-provider';

/**
 * FR-047 without a datastore: a consumed message is acknowledged only once the
 * broker has confirmed its notice. Until then the message is the durable
 * record - requeued, redelivered, one email by the idempotency key, and the
 * notice published on the pass that succeeds.
 */
class FlakyTransport implements NoticeTransport {
  readonly confirmed: NoticeEnvelope[] = [];
  constructor(private refusals: number) {}
  async publish(notice: NoticeEnvelope): Promise<void> {
    if (this.refusals-- > 0) throw new NoticeNotConfirmed(notice.eventType);
    this.confirmed.push(notice);
  }
}

const envelope = (payload: Record<string, unknown>) => ({
  eventId: '01JQ8Z5R4T6Y8U0I2O4P6A8S0D',
  eventType: 'notification.message.send',
  tenantId: '3af7e5c2-0000-4000-8000-000000000001',
  occurredAt: new Date().toISOString(),
  payload,
});

const recovery = {
  type: 'PASSWORD_RECOVERY',
  to: 'ana@example.test',
  variables: { gymName: 'Gimnasio Norte', gymSlug: 'gimnasio-norte' },
  capability: 'recovery-capability-value',
  capabilityExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
};

function setup(refusals: number, brokerPublish = jest.fn().mockResolvedValue(true)) {
  let handler!: MessageHandler;
  const broker = {
    consume: async (_q: string, h: MessageHandler) => void (handler = h),
    publish: brokerPublish,
    isConsuming: true,
  } as unknown as Broker;
  const provider = new StubProvider();
  const transport = new FlakyTransport(refusals);
  const consumer = new MessageConsumer(
    broker,
    new DeliveryService({ provider, appBaseUrl: 'https://virtue.test', consoleBaseUrl: 'https://consola.virtue.test' }),
    new NoticePublisher(transport),
    new CircuitBreaker(5, 60_000),
    new Metrics(),
    new ConfigService({ RETRY_MAX_ATTEMPTS: 3, RETRY_DELAYS_MS: [60_000, 300_000] }),
  );
  const channel = { ack: jest.fn(), nack: jest.fn() };
  const deliver = (payload: Record<string, unknown>) =>
    handler({ content: Buffer.from(JSON.stringify(envelope(payload))), properties: { headers: {} } } as unknown as ConsumeMessage, channel as unknown as Channel);
  const deliverPreTenant = (payload: Record<string, unknown>) =>
    handler(
      { content: Buffer.from(JSON.stringify({ ...envelope(payload), tenantId: null })), properties: { headers: {} } } as unknown as ConsumeMessage,
      channel as unknown as Channel,
    );
  return { consumer, provider, transport, channel, deliver, deliverPreTenant, brokerPublish };
}

describe('acknowledge only after the notice is confirmed (FR-047)', () => {
  it('a delivered notice the broker did not confirm requeues the message; the redelivery is one email and one notice', async () => {
    const t = setup(1);
    await t.consumer.start();

    await t.deliver(recovery);
    expect(t.channel.ack).not.toHaveBeenCalled();
    expect(t.channel.nack).toHaveBeenCalledWith(expect.anything(), false, true);
    expect(t.transport.confirmed).toHaveLength(0);

    await t.deliver(recovery); // the broker's redelivery
    expect(t.channel.ack).toHaveBeenCalledTimes(1);
    expect(t.transport.confirmed.map((n) => n.eventType)).toEqual(['notification.message.delivered']);
    // Two provider calls under one idempotency key: the provider sends one email (FR-028).
    expect(t.provider.sent.map((s) => s.idempotencyKey)).toEqual(['01JQ8Z5R4T6Y8U0I2O4P6A8S0D', '01JQ8Z5R4T6Y8U0I2O4P6A8S0D']);
  });

  it('an abandonment notice the broker did not confirm requeues the message too', async () => {
    const t = setup(1);
    await t.consumer.start();
    await t.deliver({ ...recovery, type: 'NOT_A_TYPE' });
    expect(t.channel.ack).not.toHaveBeenCalled();
    expect(t.channel.nack).toHaveBeenCalledTimes(1);
    expect(t.provider.callCount).toBe(0);
  });

  it('a confirmed notice acknowledges, once', async () => {
    const t = setup(0);
    await t.consumer.start();
    await t.deliver(recovery);
    expect(t.channel.ack).toHaveBeenCalledTimes(1);
    expect(t.channel.nack).not.toHaveBeenCalled();
  });

  it('a notice published again by a redelivery carries the same eventId, so consumers deduplicate it', async () => {
    const t = setup(0);
    await t.consumer.start();
    await t.deliver(recovery); // confirmed, but suppose the ack was lost
    await t.deliver(recovery); // and the broker redelivered
    const [first, second] = t.transport.confirmed;
    expect(second.eventId).toBe(first.eventId);
    expect(first.eventId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(first.eventId).not.toBe('01JQ8Z5R4T6Y8U0I2O4P6A8S0D');
  });

  it('a retry copy the broker did not confirm leaves the original requeued, not acknowledged', async () => {
    const t = setup(0, jest.fn().mockResolvedValue(false));
    await t.consumer.start();
    t.provider.alwaysReturn({ outcome: 'unavailable', detail: 'provider down' });
    await t.deliver(recovery);
    expect(t.brokerPublish).toHaveBeenCalledTimes(1);
    expect(t.channel.ack).not.toHaveBeenCalled();
    expect(t.channel.nack).toHaveBeenCalledWith(expect.anything(), false, true);
  });
});

describe('pre-tenant sign-up messages publish no notice (010 R-610)', () => {
  const confirmation = {
    type: 'SIGNUP_CONFIRMATION',
    to: 'ana@norte.test',
    variables: { gymName: 'Gimnasio Norte', gymSlug: 'norte', ownerFirstName: 'Ana' },
    capability: 'confirmation-token-value',
    capabilityExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  };

  it('delivered: one email, acknowledged, no notice, nothing sensitive left', async () => {
    const t = setup(0);
    await t.consumer.start();
    await t.deliverPreTenant(confirmation);
    expect(t.provider.callCount).toBe(1);
    expect(t.provider.lastSent!.html).toContain('/signup/confirm?gym=norte&amp;c=confirmation-token-value');
    expect(t.provider.lastSent!.tenantId).toBeNull();
    expect(t.channel.ack).toHaveBeenCalledTimes(1);
    expect(t.transport.confirmed).toEqual([]);
  });

  it('abandoned: nothing sent, acknowledged, no notice', async () => {
    const t = setup(0);
    await t.consumer.start();
    await t.deliverPreTenant({ ...confirmation, capability: undefined, capabilityExpiresAt: undefined });
    expect(t.provider.callCount).toBe(0);
    expect(t.channel.ack).toHaveBeenCalledTimes(1);
    expect(t.transport.confirmed).toEqual([]);
  });

  it('a null tenant on any other type is quarantined: nothing sent, no notice', async () => {
    const t = setup(0);
    await t.consumer.start();
    await t.deliverPreTenant(recovery);
    expect(t.provider.callCount).toBe(0);
    expect(t.channel.ack).toHaveBeenCalledTimes(1);
    expect(t.transport.confirmed).toEqual([]);
  });
});
