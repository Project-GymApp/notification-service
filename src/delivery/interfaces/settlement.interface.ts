import type { FailureClass } from './failure-class.interface';

export type Settlement =
  | { readonly outcome: 'delivered'; readonly providerReference?: string }
  | { readonly outcome: 'abandoned'; readonly failureClass: FailureClass; readonly detail: string }
  | { readonly outcome: 'retry'; readonly detail: string };
