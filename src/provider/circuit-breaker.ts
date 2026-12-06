import type { CircuitState } from './interfaces/circuit-state.interface';

/**
 * Protects this service from a failing provider (FR-028a).
 *
 * Without it, every consumer blocks on timeouts to a dead host and a provider
 * outage becomes an outage here. When the breaker opens, consumption stops and
 * the backlog waits at the broker - which is where a backlog belongs.
 */
export class CircuitBreaker {
  private failures = 0;
  private openedAt: number | undefined;

  constructor(
    private readonly failureThreshold: number,
    private readonly resetMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get state(): CircuitState {
    if (this.openedAt === undefined) return 'closed';
    return this.now() - this.openedAt >= this.resetMs ? 'half-open' : 'open';
  }

  /** False while open: do not consume, do not call the provider. */
  allowsAttempt(): boolean {
    return this.state !== 'open';
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openedAt = undefined;
  }

  /**
   * Only transient failures count. A rejected address is the provider working
   * correctly and says nothing about its health - counting it would open the
   * breaker over a typo in someone's email.
   */
  recordTransientFailure(): void {
    this.failures += 1;
    if (this.failures >= this.failureThreshold) this.openedAt = this.now();
  }
}
