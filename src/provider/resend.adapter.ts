import { Resend } from 'resend';
import type { DeliveryProvider } from './interfaces/delivery-provider.interface';
import type { SendRequest } from './interfaces/send-request.interface';
import type { SendResult } from './interfaces/send-result.interface';

/**
 * THE ONLY FILE IN THIS SERVICE THAT IMPORTS A PROVIDER SDK.
 *
 * The specification promises the provider is replaceable without changing the
 * specification. That is only true while this stays the sole route out, which
 * an ESLint rule enforces rather than leaving to discipline.
 */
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
          // The gym's display name over the single platform-verified domain
          // (FR-014, FR-014b). A recipient can tell which gym a password link
          // belongs to without opening it - the deciding consideration, since
          // a password link that reads as phishing is the worst one to be
          // mistrusted.
          from: `${sanitiseName(request.fromName)} <${this.localPart}@${this.sendingDomain}>`,
          to: [request.to],
          subject: request.subject,
          html: request.html,
          text: request.text,
          // Located in the provider's console by tenant, so per-message
          // questions are answerable without this service storing anything
          // (FR-053).
          tags: [{ name: 'tenant', value: request.tenantId ?? 'none' }],
        },
        // Acknowledgement happens AFTER sending, so a crash in between
        // guarantees the broker redelivers. This is what stops that becoming
        // two password emails (FR-028).
        { idempotencyKey: request.idempotencyKey },
      );

      if (error) return classify(error);
      return { outcome: 'delivered', providerReference: data?.id };
    } catch (err) {
      // A thrown error is a transport failure: transient by default.
      return { outcome: 'unavailable', detail: transportDetail(err) };
    }
  }
}

/**
 * Maps a provider error onto the two outcomes that matter.
 *
 * `detail` must never quote the address. Provider errors routinely do, and
 * that is the specific way a leak gets past every other control - so the
 * detail here is derived from the error NAME, never its message.
 */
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
  // Error codes are safe; messages may interpolate the request.
  const code = (err as { code?: string })?.code;
  return code ? `transport failure (${code})` : 'transport failure';
}

/** A sender display name cannot be allowed to break out of the header. */
function sanitiseName(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F"<>]/g, '').trim() || 'Virtue';
}
