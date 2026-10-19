import type { FailureClass } from '../consumer/validate';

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

export interface DeliveredPayload {
  readonly messageType: string;
}

export interface AbandonedPayload {
  readonly messageType: string;
  /**
   * A closed vocabulary, never a provider error string. Provider errors
   * routinely quote the address they failed on, which would smuggle a leak
   * past every other control.
   */
  readonly failureClass: FailureClass;
}

export interface NoticeTransport {
  publish(notice: NoticeEnvelope): Promise<void>;
}

export class NoticePublisher {
  constructor(
    private readonly transport: NoticeTransport,
    private readonly newId: () => string = () => cryptoRandomId(),
  ) {}

  async delivered(args: {
    tenantId: string;
    messageType: string;
    traceparent?: string;
  }): Promise<void> {
    await this.transport.publish({
      eventId: this.newId(),
      eventType: 'notification.message.delivered',
      eventVersion: 1,
      tenantId: args.tenantId,
      occurredAt: new Date().toISOString(),
      actorType: 'SYSTEM',
      actorStaffId: null,
      traceparent: args.traceparent,
      payload: { messageType: args.messageType },
    });
  }

  async abandoned(args: {
    tenantId: string;
    messageType: string;
    failureClass: FailureClass;
    traceparent?: string;
  }): Promise<void> {
    await this.transport.publish({
      eventId: this.newId(),
      eventType: 'notification.message.abandoned',
      eventVersion: 1,
      tenantId: args.tenantId,
      occurredAt: new Date().toISOString(),
      actorType: 'SYSTEM',
      actorStaffId: null,
      traceparent: args.traceparent,
      payload: { messageType: args.messageType, failureClass: args.failureClass },
    });
  }
}

function cryptoRandomId(): string {
  return globalThis.crypto.randomUUID();
}
