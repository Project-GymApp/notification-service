/** How many attempts, and the delay before each retry. */
export interface RetryPolicy {
  readonly maxAttempts: number;
  readonly delaysMs: number[];
}
