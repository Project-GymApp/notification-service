import { Resend } from 'resend';
import type { DeliveryProvider } from './interfaces/delivery-provider.interface';
import type { SendRequest } from './interfaces/send-request.interface';
import type { SendResult } from './interfaces/send-result.interface';

export class ResendAdapter implements DeliveryProvider {
  private readonly client: Resend;

  constructor(
    apiKey: string,
    private readonly sendingDomain: string,
    private readonly localPart: string,
  ) {
    this.client = new Resend(apiKey);
  }

  async send(request: SendRequest): Promise<SendResult> {
    try {
      const { data, error } = await this.client.emails.send(
        {
          from: `${sanitiseName(request.fromName)} <${this.localPart}@${this.sendingDomain}>`,
          to: [request.to],
          subject: request.subject,
          html: request.html,
          text: request.text,
          tags: [{ name: 'tenant', value: request.tenantId ?? 'none' }],
        },
        { idempotencyKey: request.idempotencyKey },
      );

      if (error) return classify(error);
      return { outcome: 'delivered', providerReference: data?.id };
    } catch (err) {
      return { outcome: 'unavailable', detail: transportDetail(err) };
    }
  }
}

function classify(error: { name?: string; message?: string }): SendResult {
  const name = (error.name ?? '').toLowerCase();

  const permanent =
    name.includes('invalid_to') ||
    name.includes('invalid_recipient') ||
    name.includes('validation_error');

  return permanent
    ? { outcome: 'rejected', detail: `provider rejected the request (${name || 'validation'})` }
    : { outcome: 'unavailable', detail: `provider unavailable (${name || 'unknown'})` };
}

function transportDetail(err: unknown): string {
  const code = (err as { code?: string })?.code;
  return code ? `transport failure (${code})` : 'transport failure';
}

function sanitiseName(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F"<>]/g, '').trim() || 'Virtue';
}
