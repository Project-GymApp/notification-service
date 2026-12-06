/** When the failure rate counts as delivery failing. */
export interface FailurePolicy {
  /** Failed share of settled attempts, in percent, at or above which delivery is failing. */
  readonly thresholdPercent: number;
  /** The rolling window the rate is taken over. */
  readonly windowMs: number;
  /** Below this many attempts in the window the rate says nothing, and the condition stays clear. */
  readonly minAttempts: number;
}
