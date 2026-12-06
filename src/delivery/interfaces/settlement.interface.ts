import type { FailureClass } from './failure-class.interface';

/** How one delivery attempt ended. */
export type Settlement =
  | { readonly outcome: 'delivered'; readonly providerReference?: string }
  | { readonly outcome: 'abandoned'; readonly failureClass: FailureClass; readonly detail: string }
  /** Transient: the caller should schedule a retry rather than settle. */
  | { readonly outcome: 'retry'; readonly detail: string };
