import { Injectable } from '@nestjs/common';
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
 */
@Injectable()
export class Metrics {
  readonly registry = new Registry();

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
    this.breaker.set(state === 'closed' ? 0 : state === 'open' ? 1 : 2);
  }

  async scrape(): Promise<string> {
    return this.registry.metrics();
  }
}
