export interface RetryPolicy {
  readonly maxAttempts: number;
  readonly delaysMs: number[];
}
