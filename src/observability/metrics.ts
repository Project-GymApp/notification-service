import { Counter, Gauge, Registry } from 'prom-client';

/**
 * Aggregate metrics (FR-049).
 *
 * NO TENANT LABEL. Hundreds of gyms would make tenant a high-cardinality
 * label, and FR-050 forbids it outright. Per-tenant questions are answered in
 * the delivery provider's console, located by the tenant identifier this
 * service attaches to the provider's metadata (FR-053) - which keeps the
 * lookup possible without storing anything.
 *
 * No address and no message content appears here either.
 *
 * Sustained failure (FR-052, SC-015) is its own gauge rather than something to
 * infer from counters: by design the requester is told nothing, so an alert on
 * `notification_delivery_failing` is the only way a broken path is noticed.
 */
export interface FailurePolicy {
  /** Failed share of settled attempts, in percent, at or above which delivery is failing. */
  readonly thresholdPercent: number;
  /** The rolling window the rate is taken over. */
  readonly windowMs: number;
  /** Below this many attempts in the window the rate says nothing, and the condition stays clear. */
  readonly minAttempts: number;
}

export const DEFAULT_FAILURE_POLICY: FailurePolicy = { thresholdPercent: 50, windowMs: 300_000, minAttempts: 5 };

export class Metrics {
  readonly registry = new Registry();

  // ponytail: in-memory window per instance - each replica raises its own
  // condition, and a restart clears it. Alert on max() across instances.
  private readonly window: Array<{ at: number; ok: boolean }> = [];
  private circuitState: 'closed' | 'open' | 'half-open' = 'closed';

  constructor(
    private readonly policy: FailurePolicy = DEFAULT_FAILURE_POLICY,
    private readonly now: () => number = Date.now,
  ) {}

  private readonly failing: Gauge = new Gauge({
    name: 'notification_delivery_failing',
    help: '1 while the failed share of attempts over the window is at or above the threshold, or the breaker is open',
    registers: [this.registry],
    collect: (): void => this.failing.set(this.isFailing() ? 1 : 0),
  });

  private readonly messages = new Counter({
    name: 'notification_messages_total',
    help: 'Messages settled, by type and outcome',
    labelNames: ['type', 'outcome', 'failure_class'] as const,
    registers: [this.registry],
  });

  private readonly attempts = new Counter({
    name: 'notification_delivery_attempts_total',
    help: 'Provider attempts made, by type',
    labelNames: ['type'] as const,
    registers: [this.registry],
  });

  private readonly quarantined = new Counter({
    name: 'notification_quarantined_total',
    help: 'Messages quarantined for having no resolvable tenant',
    registers: [this.registry],
  });

  private readonly breaker = new Gauge({
    name: 'notification_circuit_state',
    help: 'Provider circuit breaker: 0 closed, 1 open, 2 half-open',
    registers: [this.registry],
  });

  delivered(type: string): void {
    this.messages.inc({ type, outcome: 'delivered', failure_class: 'none' });
    this.settle(true);
  }

  /** An attempt that did not deliver - abandoned or sent to retry. Counts toward FR-052's rate. */
  attemptFailed(): void {
    this.settle(false);
  }

  /** FR-052: the breaker is open, or enough recent attempts failed. */
  isFailing(): boolean {
    // An open breaker stops attempts, which would empty the window and clear
    // the condition exactly while delivery is most broken.
    if (this.circuitState === 'open') return true;
    this.prune();
    if (this.window.length < this.policy.minAttempts) return false;
    const failed = this.window.filter((s) => !s.ok).length;
    return failed * 100 >= this.policy.thresholdPercent * this.window.length;
  }

  private settle(ok: boolean): void {
    this.window.push({ at: this.now(), ok });
    this.prune();
  }

  private prune(): void {
    const from = this.now() - this.policy.windowMs;
    while (this.window.length && this.window[0].at < from) this.window.shift();
  }

  abandoned(type: string, failureClass: string): void {
    this.messages.inc({ type, outcome: 'abandoned', failure_class: failureClass });
  }

  attempted(type: string): void {
    this.attempts.inc({ type });
  }

  quarantine(): void {
    this.quarantined.inc();
  }

  circuit(state: 'closed' | 'open' | 'half-open'): void {
    this.circuitState = state;
    this.breaker.set(state === 'closed' ? 0 : state === 'open' ? 1 : 2);
  }

  async scrape(): Promise<string> {
    return this.registry.metrics();
  }
}
