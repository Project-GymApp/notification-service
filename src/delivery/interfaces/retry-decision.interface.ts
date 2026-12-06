/** What to do with a message whose delivery failed transiently. */
export interface RetryDecision {
  readonly action: 'retry' | 'giveUp';
  /** Which delay queue to republish into. Present only when retrying. */
  readonly routingKey?: string;
  /** Broker expiry for the republished copy, in milliseconds, as a string. */
  readonly expiration?: string;
  readonly nextAttempt?: number;
  readonly reason?: string;
}
