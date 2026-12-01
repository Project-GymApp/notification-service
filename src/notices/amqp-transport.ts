import type { Broker } from '../broker/connection';
import { EXCHANGE } from '../broker/topology';
import type { NoticeEnvelope, NoticeTransport } from './publisher';

/**
 * Publishes notices onto the platform broker.
 *
 * Routing key is the event type, per 001 contracts/events.md. Audit is the
 * consumer; this service keeps no history of its own (FR-032).
 *
 * A notice must not be lost (FR-047), and this service has no datastore to
 * hold one in (FR-029). So it is held where it already is: the consumed
 * message stays unacknowledged at the broker until the notice is confirmed.
 * An unconfirmed notice throws, the consumer requeues the message instead of
 * acknowledging it, and the redelivery - one email, by the idempotency key -
 * publishes the notice again.
 */
export class NoticeNotConfirmed extends Error {
  constructor(readonly eventType: string) {
    super(`${eventType} notice not confirmed by the broker`);
    this.name = 'NoticeNotConfirmed';
  }
}

export class AmqpNoticeTransport implements NoticeTransport {
  constructor(private readonly broker: Broker) {}

  async publish(notice: NoticeEnvelope): Promise<void> {
    if (!(await this.broker.publish(EXCHANGE, notice.eventType, notice))) throw new NoticeNotConfirmed(notice.eventType);
  }
}
