import { Counter, Gauge, Registry } from 'prom-client';
import type { FailurePolicy } from './interfaces/failure-policy.interface';

const DEFAULT_FAILURE_POLICY: FailurePolicy = { thresholdPercent: 50, windowMs: 300_000, minAttempts: 5 };

export class Metrics {
  readonly registry = new Registry();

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

  attemptFailed(): void {
    this.settle(false);
  }

  isFailing(): boolean {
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
