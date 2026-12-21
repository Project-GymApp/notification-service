import type { DeliveryProvider } from '../../provider/interfaces/delivery-provider.interface';

/** What a delivery attempt needs. */
export interface DeliveryDeps {
  readonly provider: DeliveryProvider;
  readonly appBaseUrl: string;
  /** Where links to Virtue's operators lead (015). */
  readonly consoleBaseUrl: string;
  readonly now?: () => Date;
}
