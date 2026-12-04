import { z } from 'zod';
import { DeliveryPayload } from './payload';
import { lookup } from '../templates/catalogue';

/**
 * Validation at the trust boundary (FR-016).
 *
 * Two outcomes are distinguished because they are handled differently:
 *
 *   - `quarantine` - no resolvable tenant. Never defaulted to any tenant
 *     (FR-017, 001 FR-203), and it cannot even be reported against one.
 *   - `abandon` - structurally wrong in some other way. An abandonment notice
 *     is published against its tenant and nothing is sent.
 *
 * No failure may echo the address, the capability or a variable value
 * (FR-022), so every message below names a field, never a value.
 */
export const FAILURE_CLASSES = [
  'PROVIDER_UNAVAILABLE',
  'PROVIDER_REJECTED_ADDRESS',
  'CAPABILITY_EXPIRED',
  'MALFORMED_MESSAGE',
  'RENDER_FAILED',
] as const;

export type FailureClass = (typeof FAILURE_CLASSES)[number];

const envelopeSchema = z.object({
  eventId: z.string().min(1),
  eventType: z.string().min(1),
  eventVersion: z.number().int().positive().optional(),
  // The key is required; null is allowed here and then only for a pre-tenant type, below.
  tenantId: z.string().uuid().nullable(),
  occurredAt: z.string().min(1),
  payload: z.object({
    type: z.string().min(1),
    to: z.string().min(3),
    variables: z.record(z.string(), z.string()).default({}),
    capability: z.string().min(1).optional(),
    capabilityExpiresAt: z.string().min(1).optional(),
  }),
});

export type ValidationResult =
  | { readonly outcome: 'ok'; readonly payload: DeliveryPayload }
  | { readonly outcome: 'quarantine'; readonly reason: string }
  | { readonly outcome: 'abandon'; readonly tenantId: string | null; readonly reason: string };

export function validate(raw: unknown): ValidationResult {
  const parsed = envelopeSchema.safeParse(raw);
  if (!parsed.success) {
    // A missing or unusable tenant is the quarantine case: there is nothing to
    // attribute an abandonment notice to, and inventing one would default a
    // tenant, which FR-017 forbids outright.
    const tenantBroken = parsed.error.issues.some((i) => i.path[0] === 'tenantId');
    const fields = parsed.error.issues.map((i) => i.path.join('.') || '(root)').join(', ');
    return tenantBroken
      ? { outcome: 'quarantine', reason: `unresolvable tenant; invalid fields: ${fields}` }
      : {
          outcome: 'abandon',
          tenantId: (raw as { tenantId?: string })?.tenantId ?? 'unknown',
          reason: `malformed message; invalid fields: ${fields}`,
        };
  }

  const { eventId, payload } = parsed.data;
  const type = lookup(payload.type);

  // A null tenant is the pre-tenant exception: two named types, nothing else.
  // Anything else without a tenant is still quarantined, never defaulted (FR-017).
  if (parsed.data.tenantId === null && !type?.tenantless) {
    return { outcome: 'quarantine', reason: 'unresolvable tenant; invalid fields: tenantId' };
  }
  // Pre-tenant types never take a tenant, whatever was sent: no notice, no attribution.
  const tenantId = type?.tenantless ? null : parsed.data.tenantId;
  const abandon = (reason: string): ValidationResult => ({ outcome: 'abandon', tenantId, reason });

  if (!type) return abandon(`unknown message type: ${payload.type}`);

  if (!isPlausibleAddress(payload.to)) return abandon('destination is not a valid address');

  const missing = type.requiredVariables.filter(
    (v) => typeof payload.variables[v] !== 'string' || payload.variables[v].trim() === '',
  );
  if (missing.length > 0) return abandon(`missing required variable(s): ${missing.join(', ')}`);

  if (type.carriesCapability) {
    if (!payload.capability) return abandon(`type ${type.code} requires a capability; none supplied`);
    if (!payload.capabilityExpiresAt) {
      // A capability with no deadline would have no retention ceiling at all,
      // which is the one thing the design cannot allow (FR-035).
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
      variables: payload.variables,
      capability: payload.capability,
      capabilityExpiresAt: expiresAt,
    }),
  };
}

/**
 * Deliberately permissive. Address syntax is not worth being clever about -
 * the provider is the authority, and over-strict local rules reject valid
 * addresses. This catches the obviously-not-an-address case so nothing is
 * handed to the provider that cannot possibly work.
 */
function isPlausibleAddress(value: string): boolean {
  const at = value.indexOf('@');
  if (at <= 0 || at !== value.lastIndexOf('@')) return false;
  const domain = value.slice(at + 1);
  if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.')) return false;
  return !/\s/.test(value);
}
