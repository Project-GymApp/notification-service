/** One message for the provider. */
export interface SendRequest {
  /** Sender display name - the gym the message concerns (FR-014). */
  readonly fromName: string;
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  /**
   * Stable across redeliveries. Acknowledgement happens AFTER sending, so a
   * crash in between guarantees the broker redelivers - this is what stops
   * that becoming two password emails (FR-028).
   */
  readonly idempotencyKey: string;
  /**
   * Attached to the provider's own metadata so a message can be located in its
   * console without this service storing anything (FR-053).
   */
  readonly tenantId: string | null;
}
