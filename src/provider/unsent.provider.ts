import { Logger } from '../observability/logging';
import type { DeliveryProvider } from './interfaces/delivery-provider.interface';
import type { SendRequest } from './interfaces/send-request.interface';
import type { SendResult } from './interfaces/send-result.interface';

/**
 * The provider when PROVIDER_API_KEY is blank: local development, where the
 * whole flow should run - render, notice, acknowledge - and no mail leave.
 *
 * It reports every message delivered, which is a lie a production deploy must
 * not tell quietly: a missing key there would acknowledge every password link
 * unsent. So it says so at startup and on every message, and the README marks
 * the key required in production.
 */
export class UnsentProvider implements DeliveryProvider {
  private readonly log = new Logger('provider');

  constructor() {
    this.log.warn('PROVIDER_API_KEY is blank: no mail is sent - messages are acknowledged unsent');
  }

  async send(request: SendRequest): Promise<SendResult> {
    // The tenant only: the address and body never reach a log (FR-033).
    this.log.warn('message not sent: no provider key', { tenantId: request.tenantId ?? undefined, outcome: 'unsent' });
    return { outcome: 'delivered', providerReference: 'unsent' };
  }
}
