import { ValidationFailed, parseAs } from '../common/validation/parse-as';
import { DeliveryPayload } from './delivery-payload';
import { lookup } from '../templates/catalogue';
import { SendEnvelopeDto } from './dto/send-envelope.dto';
import type { ValidationResult } from './interfaces/validation-result.interface';

export const FAILURE_CLASSES = [
  'PROVIDER_UNAVAILABLE',
  'PROVIDER_REJECTED_ADDRESS',
  'CAPABILITY_EXPIRED',
  'MALFORMED_MESSAGE',
  'RENDER_FAILED',
] as const;

export function validate(raw: unknown): ValidationResult {
  let envelope: SendEnvelopeDto;
  try {
    envelope = parseAs(SendEnvelopeDto, raw);
  } catch (err) {
    if (!(err instanceof ValidationFailed)) throw err;
    const tenantBroken = err.fields.includes('tenantId');
    const fields = err.fields.map((f) => (f === '(body)' ? '(root)' : f)).join(', ');
    return tenantBroken
      ? { outcome: 'quarantine', reason: `unresolvable tenant; invalid fields: ${fields}` }
      : {
          outcome: 'abandon',
          tenantId: (raw as { tenantId?: string })?.tenantId ?? 'unknown',
          reason: `malformed message; invalid fields: ${fields}`,
        };
  }

  const { eventId, payload } = envelope;
  const variables = payload.variables ?? {};
  const type = lookup(payload.type);

  if (envelope.tenantId === null && !type?.tenantless) {
    return { outcome: 'quarantine', reason: 'unresolvable tenant; invalid fields: tenantId' };
  }
  const tenantId = type?.tenantless ? null : envelope.tenantId;
  const abandon = (reason: string): ValidationResult => ({ outcome: 'abandon', tenantId, reason });

  if (!type) return abandon(`unknown message type: ${payload.type}`);

  if (!isPlausibleAddress(payload.to)) return abandon('destination is not a valid address');

  const missing = type.requiredVariables.filter(
    (v) => typeof variables[v] !== 'string' || variables[v].trim() === '',
  );
  if (missing.length > 0) return abandon(`missing required variable(s): ${missing.join(', ')}`);

  if (type.carriesCapability) {
    if (!payload.capability) return abandon(`type ${type.code} requires a capability; none supplied`);
    if (!payload.capabilityExpiresAt) {
      return abandon(`type ${type.code} requires capabilityExpiresAt alongside its capability`);
    }
  } else if (payload.capability) {
    return abandon(`type ${type.code} carries no capability, but one was supplied`);
  }

  let expiresAt: Date | undefined;
  if (payload.capabilityExpiresAt) {
    expiresAt = new Date(payload.capabilityExpiresAt);
    if (Number.isNaN(expiresAt.getTime())) return abandon('capabilityExpiresAt is not a valid date');
  }

  return {
    outcome: 'ok',
    payload: new DeliveryPayload({
      tenantId,
      messageType: type.code,
      eventId,
      to: payload.to,
      variables,
      capability: payload.capability,
      capabilityExpiresAt: expiresAt,
    }),
  };
}

function isPlausibleAddress(value: string): boolean {
  const at = value.indexOf('@');
  if (at <= 0 || at !== value.lastIndexOf('@')) return false;
  const domain = value.slice(at + 1);
  if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.')) return false;
  return !/\s/.test(value);
}
