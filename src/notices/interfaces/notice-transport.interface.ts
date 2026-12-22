import type { NoticeEnvelope } from './notice-envelope.interface';

export interface NoticeTransport {
  publish(notice: NoticeEnvelope): Promise<void>;
}
