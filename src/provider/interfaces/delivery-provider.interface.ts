import type { SendRequest } from './send-request.interface';
import type { SendResult } from './send-result.interface';

/**
 * The seam that keeps the delivery provider replaceable.
 *
 * Exactly one implementation imports a provider SDK (resend.adapter.ts). The
 * spec promises the provider can be swapped without changing the
 * specification, and that is only true while this stays the sole route out.
 */
export interface DeliveryProvider {
  send(request: SendRequest): Promise<SendResult>;
}
