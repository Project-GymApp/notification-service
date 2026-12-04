/**
 * The seam that keeps the delivery provider replaceable.
 *
 * Exactly one implementation imports a provider SDK (resend.adapter.ts). The
 * spec promises the provider can be swapped without changing the
 * specification, and that is only true while this stays the sole route out.
 */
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

export type SendResult =
  | { readonly outcome: 'delivered'; readonly providerReference?: string }
  /** Retry is pointless - the provider rejected the address itself (FR-027). */
  | { readonly outcome: 'rejected'; readonly detail: string }
  /** Transient. Worth retrying with backoff (FR-025). */
  | { readonly outcome: 'unavailable'; readonly detail: string };

export interface DeliveryProvider {
  send(request: SendRequest): Promise<SendResult>;
}

export const DELIVERY_PROVIDER = Symbol('DELIVERY_PROVIDER');
