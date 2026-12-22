export interface RetryDecision {
  readonly action: 'retry' | 'giveUp';
  readonly routingKey?: string;
  readonly expiration?: string;
  readonly nextAttempt?: number;
  readonly reason?: string;
}
