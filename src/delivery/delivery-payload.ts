export class DeliveryPayload {
  readonly tenantId: string | null;
  readonly messageType: string;
  readonly eventId: string;

  readonly to: string;
  readonly variables: Readonly<Record<string, string>>;
  readonly capability?: string;
  readonly capabilityExpiresAt?: Date;

  constructor(init: {
    tenantId: string | null;
    messageType: string;
    eventId: string;
    to: string;
    variables: Record<string, string>;
    capability?: string;
    capabilityExpiresAt?: Date;
  }) {
    this.tenantId = init.tenantId;
    this.messageType = init.messageType;
    this.eventId = init.eventId;
    this.to = init.to;
    this.variables = Object.freeze({ ...init.variables });
    this.capability = init.capability;
    this.capabilityExpiresAt = init.capabilityExpiresAt;
  }

  toJSON(): { tenantId: string | null; messageType: string; eventId: string; redacted: true } {
    return {
      tenantId: this.tenantId,
      messageType: this.messageType,
      eventId: this.eventId,
      redacted: true,
    };
  }

  toString(): string {
    return `DeliveryPayload(${this.messageType}, tenant=${this.tenantId}, redacted)`;
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return this.toString();
  }

  hasExpired(now: Date = new Date()): boolean {
    return this.capabilityExpiresAt !== undefined && this.capabilityExpiresAt.getTime() <= now.getTime();
  }

  msUntilExpiry(now: Date = new Date()): number | undefined {
    if (!this.capabilityExpiresAt) return undefined;
    return this.capabilityExpiresAt.getTime() - now.getTime();
  }
}
