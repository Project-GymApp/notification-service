import type { AbandonedPayload } from './abandoned-payload.interface';
import type { DeliveredPayload } from './delivered-payload.interface';

/**
 * Published notices (FR-045 to FR-048).
 *
 * Audit consumes these; they are the service's only durable trace, and its
 * history lives there rather than here (FR-032).
 *
 * No payload may carry an address, a capability, a rendered body or any
 * personal data. That holds by construction: the fields below are the whole
 * notice, and none of them can contain one.
 */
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
