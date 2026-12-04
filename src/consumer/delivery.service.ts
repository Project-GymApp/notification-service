import { DeliveryPayload } from './payload';
import { type FailureClass } from './validate';
import { lookup, MissingTemplateError } from '../templates/catalogue';
import { render } from '../templates/render';
import type { DeliveryProvider } from '../provider/delivery-provider.port';

export type Settlement =
  | { readonly outcome: 'delivered'; readonly providerReference?: string }
  | { readonly outcome: 'abandoned'; readonly failureClass: FailureClass; readonly detail: string }
  /** Transient: the caller should schedule a retry rather than settle. */
  | { readonly outcome: 'retry'; readonly detail: string };

export interface DeliveryDeps {
  readonly provider: DeliveryProvider;
  readonly appBaseUrl: string;
  readonly now?: () => Date;
}

/**
 * One delivery attempt, start to finish.
 *
 * Deliberately free of broker concerns: it takes a payload and returns what
 * happened. Acknowledgement, retry scheduling and notices belong to the
 * consumer, which keeps this unit testable without a broker.
 */
export class DeliveryService {
  constructor(private readonly deps: DeliveryDeps) {}

  async attempt(payload: DeliveryPayload): Promise<Settlement> {
    const now = this.deps.now?.() ?? new Date();

    // Checked here, on receipt, and NOT left to the broker's message expiry.
    // A classic queue applies per-message expiry only at the head of the
    // queue, so a backlog can hold an expired message past its deadline. The
    // broker expiry is a backstop; this check is the guarantee (FR-026).
    if (payload.hasExpired(now)) {
      return {
        outcome: 'abandoned',
        failureClass: 'CAPABILITY_EXPIRED',
        detail: 'capability expired before the attempt',
      };
    }

    const type = lookup(payload.messageType);
    if (!type) {
      return {
        outcome: 'abandoned',
        failureClass: 'MALFORMED_MESSAGE',
        detail: `unknown message type ${payload.messageType}`,
      };
    }

    let rendered;
    try {
      rendered = render(type, this.variablesFor(payload));
    } catch (err) {
      // A registered type whose file is missing abandons rather than sending
      // an empty message (FR-013). Note the detail names the type and never
      // the recipient (FR-022).
      const detail =
        err instanceof MissingTemplateError
          ? `no content for message type ${payload.messageType}`
          : `render failed for message type ${payload.messageType}`;
      return { outcome: 'abandoned', failureClass: 'RENDER_FAILED', detail };
    }

    const result = await this.deps.provider.send({
      fromName: payload.variables.gymName,
      to: payload.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      // Stable across redeliveries - this is what makes at-least-once
      // delivery safe (FR-028).
      idempotencyKey: payload.eventId,
      tenantId: payload.tenantId,
    });

    switch (result.outcome) {
      case 'delivered':
        return { outcome: 'delivered', providerReference: result.providerReference };
      case 'rejected':
        // Permanent. Retrying an address the provider refuses only wastes
        // attempts the capability does not have time for (FR-027).
        return {
          outcome: 'abandoned',
          failureClass: 'PROVIDER_REJECTED_ADDRESS',
          detail: 'provider rejected the destination',
        };
      case 'unavailable':
        return { outcome: 'retry', detail: 'provider unavailable' };
    }
  }

  /**
   * Publisher variables plus the two the consumer derives.
   *
   * `actionUrl` and `expiresAt` are derived rather than supplied on purpose: a
   * publisher able to set the link target could point it anywhere, which would
   * turn every Virtue email into a phishing primitive.
   */
  private variablesFor(payload: DeliveryPayload): Record<string, string> {
    const vars: Record<string, string> = { ...payload.variables };

    if (payload.capability) {
      const slug = encodeURIComponent(payload.variables.gymSlug ?? '');
      const token = encodeURIComponent(payload.capability);
      // The gym's short code is in the link, so following it lands on that gym's
      // page and the recipient never types a code (FR-012a).
      const path = lookup(payload.messageType)?.actionPath ?? '/g/{slug}/set-password?c={token}';
      vars.actionUrl = this.deps.appBaseUrl.replace(/\/+$/, '') + path.replace('{slug}', slug).replace('{token}', token);
    }
    if (payload.capabilityExpiresAt) {
      vars.expiresAt = payload.capabilityExpiresAt.toISOString();
    }
    return vars;
  }
}
