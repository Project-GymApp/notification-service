/** How to reach the broker and pace reconnection and retries. */
export interface BrokerOptions {
  readonly url: string;
  readonly retryDelaysMs: number[];
  readonly prefetch?: number;
  /** Delay between reconnection attempts. Short, because the broker is local. */
  readonly reconnectDelayMs?: number;
}
