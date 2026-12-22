export interface BrokerOptions {
  readonly url: string;
  readonly retryDelaysMs: number[];
  readonly prefetch?: number;
  readonly reconnectDelayMs?: number;
}
