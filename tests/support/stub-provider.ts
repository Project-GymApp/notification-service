import type { DeliveryProvider } from '../../src/provider/interfaces/delivery-provider.interface';
import type { SendRequest } from '../../src/provider/interfaces/send-request.interface';
import type { SendResult } from '../../src/provider/interfaces/send-result.interface';

export class StubProvider implements DeliveryProvider {
  readonly sent: SendRequest[] = [];
  private queued: SendResult[] = [];
  private fallback: SendResult = { outcome: 'delivered', providerReference: 'stub-ref' };

  willReturn(...results: SendResult[]): this {
    this.queued.push(...results);
    return this;
  }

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

  get distinctIdempotencyKeys(): string[] {
    return [...new Set(this.sent.map((s) => s.idempotencyKey))];
  }

  reset(): void {
    this.sent.length = 0;
    this.queued = [];
  }
}
