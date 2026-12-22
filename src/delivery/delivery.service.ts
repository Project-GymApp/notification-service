import { DeliveryPayload } from './delivery-payload';
import { lookup } from '../templates/catalogue';
import { MissingTemplateError } from '../templates/missing-template.error';
import { render } from '../templates/render';
import type { DeliveryDeps } from './interfaces/delivery-deps.interface';
import type { Settlement } from './interfaces/settlement.interface';

export class DeliveryService {
  constructor(private readonly deps: DeliveryDeps) {}

  async attempt(payload: DeliveryPayload): Promise<Settlement> {
    const now = this.deps.now?.() ?? new Date();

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
      const detail =
        err instanceof MissingTemplateError
          ? `no content for message type ${payload.messageType}`
          : `render failed for message type ${payload.messageType}`;
      return { outcome: 'abandoned', failureClass: 'RENDER_FAILED', detail };
    }

    const result = await this.deps.provider.send({
      fromName: payload.variables.gymName ?? 'Virtue',
      to: payload.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: payload.eventId,
      tenantId: payload.tenantId,
    });

    switch (result.outcome) {
      case 'delivered':
        return { outcome: 'delivered', providerReference: result.providerReference };
      case 'rejected':
        return {
          outcome: 'abandoned',
          failureClass: 'PROVIDER_REJECTED_ADDRESS',
          detail: 'provider rejected the destination',
        };
      case 'unavailable':
        return { outcome: 'retry', detail: 'provider unavailable' };
    }
  }

  private variablesFor(payload: DeliveryPayload): Record<string, string> {
    const vars: Record<string, string> = { ...payload.variables };

    if (payload.capability) {
      const slug = encodeURIComponent(payload.variables.gymSlug ?? '');
      const token = encodeURIComponent(payload.capability);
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
