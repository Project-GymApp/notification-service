import type { Broker } from '../messaging/broker';
import { EXCHANGE } from '../messaging/topology';
import type { NoticeEnvelope } from './interfaces/notice-envelope.interface';
import type { NoticeTransport } from './interfaces/notice-transport.interface';
import { NoticeNotConfirmed } from './notice-not-confirmed.error';

export class AmqpNoticeTransport implements NoticeTransport {
  constructor(private readonly broker: Broker) {}

  async publish(notice: NoticeEnvelope): Promise<void> {
    if (!(await this.broker.publish(EXCHANGE, notice.eventType, notice))) throw new NoticeNotConfirmed(notice.eventType);
  }
}
