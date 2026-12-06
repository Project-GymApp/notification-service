import type { DeliveryProvider } from '../../provider/interfaces/delivery-provider.interface';

/** What a delivery attempt needs. */
export interface DeliveryDeps {
  readonly provider: DeliveryProvider;
  readonly appBaseUrl: string;
  readonly now?: () => Date;
}
