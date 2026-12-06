import type { DeliveryProvider } from '../../src/provider/interfaces/delivery-provider.interface';
import type { SendRequest } from '../../src/provider/interfaces/send-request.interface';
import type { SendResult } from '../../src/provider/interfaces/send-result.interface';

/**
 * Records sends without touching the network.
 *
 * Every test but the live smoke test runs against this, so the suite sends no
 * real mail and does not depend on a provider being reachable.
 */
export class StubProvider implements DeliveryProvider {
  readonly sent: SendRequest[] = [];
  private queued: SendResult[] = [];
  private fallback: SendResult = { outcome: 'delivered', providerReference: 'stub-ref' };

  /** Queue outcomes consumed one per call - lets a test drive retry paths. */
  willReturn(...results: SendResult[]): this {
    this.queued.push(...results);
    return this;
  }

  /** Outcome for every call once the queue is exhausted. */
  alwaysReturn(result: SendResult): this {
    this.fallback = result;
    return this;
  }

  async send(request: SendRequest): Promise<SendResult> {
    this.sent.push(request);
    return this.queued.shift() ?? this.fallback;
  }

  get callCount(): number {
    return this.sent.length;
  }

  get lastSent(): SendRequest | undefined {
    return this.sent.at(-1);
  }

  /** Distinct idempotency keys - two entries with one key is one email. */
  get distinctIdempotencyKeys(): string[] {
    return [...new Set(this.sent.map((s) => s.idempotencyKey))];
  }

  reset(): void {
    this.sent.length = 0;
    this.queued = [];
  }
}
