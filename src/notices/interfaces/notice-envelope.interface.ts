import type { AbandonedPayload } from './abandoned-payload.interface';
import type { DeliveredPayload } from './delivered-payload.interface';

export interface NoticeEnvelope {
  readonly eventId: string;
  readonly eventType: 'notification.message.delivered' | 'notification.message.abandoned';
  readonly eventVersion: 1;
  readonly tenantId: string;
  readonly occurredAt: string;
  readonly actorType: 'SYSTEM';
  readonly actorStaffId: null;
  readonly traceparent?: string;
  readonly payload: DeliveredPayload | AbandonedPayload;
}
