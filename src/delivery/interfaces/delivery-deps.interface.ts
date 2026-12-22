import type { DeliveryProvider } from '../../provider/interfaces/delivery-provider.interface';

export interface DeliveryDeps {
  readonly provider: DeliveryProvider;
  readonly appBaseUrl: string;
  readonly consoleBaseUrl: string;
  readonly now?: () => Date;
}
