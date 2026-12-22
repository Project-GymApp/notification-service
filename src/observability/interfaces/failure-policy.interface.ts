export interface FailurePolicy {
  readonly thresholdPercent: number;
  readonly windowMs: number;
  readonly minAttempts: number;
}
