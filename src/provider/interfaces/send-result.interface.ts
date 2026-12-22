export type SendResult =
  | { readonly outcome: 'delivered'; readonly providerReference?: string }
  | { readonly outcome: 'rejected'; readonly detail: string }
  | { readonly outcome: 'unavailable'; readonly detail: string };
