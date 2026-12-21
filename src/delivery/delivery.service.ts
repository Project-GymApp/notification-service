import { DeliveryPayload } from './delivery-payload';
import { lookup } from '../templates/catalogue';
import { MissingTemplateError } from '../templates/missing-template.error';
import { render } from '../templates/render';
import type { DeliveryDeps } from './interfaces/delivery-deps.interface';
import type { Settlement } from './interfaces/settlement.interface';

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
    // broker expiry is a backstop; this check is the guarantee.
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
      // an empty message. Note the detail names the type and never
      // the recipient.
      const detail =
        err instanceof MissingTemplateError
          ? `no content for message type ${payload.messageType}`
          : `render failed for message type ${payload.messageType}`;
      return { outcome: 'abandoned', failureClass: 'RENDER_FAILED', detail };
    }

    const result = await this.deps.provider.send({
      // A message to one of Virtue's operators names no gym (015).
      fromName: payload.variables.gymName ?? 'Virtue',
      to: payload.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      // Stable across redeliveries - this is what makes at-least-once
      // delivery safe.
      idempotencyKey: payload.eventId,
      tenantId: payload.tenantId,
    });

    switch (result.outcome) {
      case 'delivered':
        return { outcome: 'delivered', providerReference: result.providerReference };
      case 'rejected':
        // Permanent. Retrying an address the provider refuses only wastes
        // attempts the capability does not have time for.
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
      // page and the recipient never types a code.
      const type = lookup(payload.messageType);
      const base = type?.console ? this.deps.consoleBaseUrl : this.deps.appBaseUrl;
      const path = type?.actionPath ?? '/g/{slug}/set-password?c={token}';
      vars.actionUrl = base.replace(/\/+$/, '') + path.replace('{slug}', slug).replace('{token}', token);
    }
    if (payload.capabilityExpiresAt) {
      vars.expiresAt = payload.capabilityExpiresAt.toISOString();
    }
    return vars;
  }
}
