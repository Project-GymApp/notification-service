import type { NoticeEnvelope } from './notice-envelope.interface';

/** Where notices go; the broker in production, a fake in tests. */
export interface NoticeTransport {
  publish(notice: NoticeEnvelope): Promise<void>;
}
