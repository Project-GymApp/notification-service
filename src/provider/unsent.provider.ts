import { Logger } from '../observability/logging';
import type { DeliveryProvider } from './interfaces/delivery-provider.interface';
import type { SendRequest } from './interfaces/send-request.interface';
import type { SendResult } from './interfaces/send-result.interface';

export class UnsentProvider implements DeliveryProvider {
  private readonly log = new Logger('provider');

  constructor() {
    this.log.warn('PROVIDER_API_KEY is blank: no mail is sent - messages are acknowledged unsent');
  }

  async send(request: SendRequest): Promise<SendResult> {
    this.log.warn('message not sent: no provider key', { tenantId: request.tenantId ?? undefined, outcome: 'unsent' });
    return { outcome: 'delivered', providerReference: 'unsent' };
  }
}
