/**
 * The one type in this service that ever holds sensitive material.
 *
 * Keeping it to a single file is deliberate: "what must not be logged" is then
 * one reviewable place rather than a convention spread across the codebase
 * (plan.md, Structure Decision).
 *
 * It must never be written to disk - the service owns no datastore, so there
 * is nowhere to write it (FR-029, FR-030) - and it redacts itself on
 * serialisation, which closes the failure mode where a logger defeats the
 * whole design while every test still passes.
 */
export class DeliveryPayload {
  readonly tenantId: string | null;
  readonly messageType: string;
  readonly eventId: string;

  /** Sensitive. Never logged, never persisted, never echoed in a response. */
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

  /**
   * Redacted by construction.
   *
   * `JSON.stringify`, most structured loggers, and anything that walks an
   * object graph will call this. What comes back is safe to put in a log line.
   */
  toJSON(): { tenantId: string | null; messageType: string; eventId: string; redacted: true } {
    return {
      tenantId: this.tenantId,
      messageType: this.messageType,
      eventId: this.eventId,
      redacted: true,
    };
  }

  /**
   * Covers string interpolation and concatenation, which do NOT call toJSON.
   * `` `${payload}` `` would otherwise produce "[object Object]" today and
   * something worse the day someone adds a toString that spreads the fields.
   */
  toString(): string {
    return `DeliveryPayload(${this.messageType}, tenant=${this.tenantId}, redacted)`;
  }

  /** Node's console.log and util.inspect path - also redacted. */
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return this.toString();
  }

  /** True when the capability this message carries has already expired. */
  hasExpired(now: Date = new Date()): boolean {
    return this.capabilityExpiresAt !== undefined && this.capabilityExpiresAt.getTime() <= now.getTime();
  }

  /** Milliseconds until the capability expires; undefined when it carries none. */
  msUntilExpiry(now: Date = new Date()): number | undefined {
    if (!this.capabilityExpiresAt) return undefined;
    return this.capabilityExpiresAt.getTime() - now.getTime();
  }
}
