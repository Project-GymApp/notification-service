import type { DeliveryPayload } from '../delivery-payload';

/** What validation decided about one consumed message. */
export type ValidationResult =
  | { readonly outcome: 'ok'; readonly payload: DeliveryPayload }
  | { readonly outcome: 'quarantine'; readonly reason: string }
  | { readonly outcome: 'abandon'; readonly tenantId: string | null; readonly reason: string };
