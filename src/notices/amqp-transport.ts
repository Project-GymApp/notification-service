import type { Broker } from '../broker/connection';
import { EXCHANGE } from '../broker/topology';
import type { NoticeEnvelope, NoticeTransport } from './publisher';

/**
 * Publishes notices onto the platform broker.
 *
 * Routing key is the event type, per 001 contracts/events.md. Audit is the
 * consumer; this service keeps no history of its own (FR-032).
 *
 * If the broker is unavailable the publish returns false and the notice is
 * dropped. That is a deliberate, narrow loss: the alternative is holding it
 * durably, which needs a datastore this service does not have, and the notice
 * is an audit record rather than the work itself. The delivery it describes
 * already happened and the message was acknowledged.
 */
export class AmqpNoticeTransport implements NoticeTransport {
  constructor(private readonly broker: Broker) {}

  async publish(notice: NoticeEnvelope): Promise<void> {
    this.broker.publish(EXCHANGE, notice.eventType, notice);
  }
}
