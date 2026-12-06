/** What the provider made of a message. */
export type SendResult =
  | { readonly outcome: 'delivered'; readonly providerReference?: string }
  /** Retry is pointless - the provider rejected the address itself. */
  | { readonly outcome: 'rejected'; readonly detail: string }
  /** Transient. Worth retrying with backoff. */
  | { readonly outcome: 'unavailable'; readonly detail: string };
