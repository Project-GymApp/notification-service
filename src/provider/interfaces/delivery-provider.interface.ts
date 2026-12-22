import type { SendRequest } from './send-request.interface';
import type { SendResult } from './send-result.interface';

export interface DeliveryProvider {
  send(request: SendRequest): Promise<SendResult>;
}
