import { DeliveryService } from '../../src/consumer/delivery.service';
import { validate } from '../../src/consumer/validate';
import { StubProvider } from '../support/stub-provider';

/**
 * C20 - the delivery request, from the consumer's side (contracts/delivery.md).
 *
 * Owned jointly with Auth (FR-043): Auth's tests/contract/delivery-request.spec.ts
 * hands the messages its real flows produce to this service's validator, and
 * this suite holds the validator to the contract document. A change on either
 * side that breaks the contract fails one of the two.
 *
 * Redelivery producing one email and the retention clause are covered where
 * they need a broker or a leak detector: tests/integration and tests/retention.
 */
const TENANT = '3af7e5c2-0000-4000-8000-000000000001';
const inThirtyMinutes = () => new Date(Date.now() + 30 * 60_000).toISOString();

const VALID: Record<string, Record<string, unknown>> = {
  ACTIVATION: {
    type: 'ACTIVATION',
    to: 'ana@gimnasio.test',
    variables: { gymName: 'Gimnasio Norte', gymSlug: 'gimnasio-norte', staffDisplayName: 'Ana' },
    capability: 'activation-capability-value',
    capabilityExpiresAt: inThirtyMinutes(),
  },
  PASSWORD_RECOVERY: {
    type: 'PASSWORD_RECOVERY',
    to: 'ana@gimnasio.test',
    variables: { gymName: 'Gimnasio Norte', gymSlug: 'gimnasio-norte' },
    capability: 'recovery-capability-value',
    capabilityExpiresAt: inThirtyMinutes(),
  },
  PASSWORD_CHANGED: {
    type: 'PASSWORD_CHANGED',
    to: 'ana@gimnasio.test',
    variables: { gymName: 'Gimnasio Norte', changedAt: '2026-10-19T18:02:11Z' },
  },
};

/** The envelope exactly as the contract document shows it (001 events.md). */
function envelope(payload: Record<string, unknown>, over: Record<string, unknown> = {}) {
  return {
    eventId: '01JQ8Z5R4T6Y8U0I2O4P6A8S0D',
    eventType: 'notification.message.send',
    eventVersion: 1,
    tenantId: TENANT,
    occurredAt: '2026-10-19T18:02:11.004Z',
    actorType: 'SYSTEM',
    actorStaffId: null,
    traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
    payload,
    ...over,
  };
}

const without = (o: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

describe('contract C20: the delivery request', () => {
  it.each(Object.keys(VALID))('accepts a valid %s message', (type) => {
    const result = validate(envelope(VALID[type]));
    expect(result.outcome).toBe('ok');
    if (result.outcome !== 'ok') return;
    expect(result.payload.tenantId).toBe(TENANT);
    expect(result.payload.messageType).toBe(type);
    // eventId doubles as the provider idempotency key (FR-028).
    expect(result.payload.eventId).toBe('01JQ8Z5R4T6Y8U0I2O4P6A8S0D');
  });

  it('accepts the ACTIVATION example as the contract document prints it', () => {
    const example = {
      type: 'ACTIVATION',
      to: 'ana@gimnasio.com',
      // The document's example omits gymSlug; the catalogue requires it for a link (FR-012a).
      variables: { gymName: 'Gimnasio Norte', gymSlug: 'gimnasio-norte', staffDisplayName: 'Ana' },
      capability: 'c',
      capabilityExpiresAt: inThirtyMinutes(),
    };
    expect(validate(envelope(example)).outcome).toBe('ok');
  });

  describe('abandons, sending nothing (FR-016, SC-007)', () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ['an unknown type', { ...VALID.ACTIVATION, type: 'NOT_A_TYPE' }],
      ['ACTIVATION without gymName', { ...VALID.ACTIVATION, variables: { gymSlug: 'gimnasio-norte', staffDisplayName: 'Ana' } }],
      ['an address that is not one', { ...VALID.ACTIVATION, to: 'not-an-address' }],
      // FR-043's named case: a capability-bearing type with no capability.
      ['ACTIVATION with no capability', without(without(VALID.ACTIVATION, 'capability'), 'capabilityExpiresAt')],
      ['PASSWORD_RECOVERY with no capability', without(without(VALID.PASSWORD_RECOVERY, 'capability'), 'capabilityExpiresAt')],
      ['a capability with no expiry', without(VALID.PASSWORD_RECOVERY, 'capabilityExpiresAt')],
      ['PASSWORD_CHANGED carrying a capability', { ...VALID.PASSWORD_CHANGED, capability: 'x', capabilityExpiresAt: inThirtyMinutes() }],
      ['an expiry that is not a date', { ...VALID.PASSWORD_RECOVERY, capabilityExpiresAt: 'tomorrow' }],
    ];

    it.each(cases)('abandons %s, against its own tenant', (_name, payload) => {
      const result = validate(envelope(payload));
      expect(result).toMatchObject({ outcome: 'abandon', tenantId: TENANT });
    });

    it('abandons without echoing the address, capability or a variable value (FR-022)', () => {
      for (const [, payload] of cases) {
        const reason = JSON.stringify(validate(envelope(payload)));
        expect(reason).not.toContain('ana@gimnasio.test');
        expect(reason).not.toContain('recovery-capability-value');
        expect(reason).not.toContain('activation-capability-value');
        expect(reason).not.toContain('Gimnasio Norte');
      }
    });
  });

  it.each([
    ['absent', undefined],
    ['not a uuid', 'gym-1'],
  ])('quarantines a message whose tenant is %s, never defaulting one (FR-017)', (_name, tenantId) => {
    const raw = envelope(VALID.ACTIVATION, { tenantId });
    if (tenantId === undefined) delete (raw as Record<string, unknown>).tenantId;
    expect(validate(raw).outcome).toBe('quarantine');
  });

  it('variables are text: markup and a link in gymName add no structure (FR-012, SC-008)', async () => {
    const provider = new StubProvider();
    const hostile = '<script>alert(1)</script> <a href="http://evil.test">click here</a>';
    const result = validate(envelope({ ...VALID.PASSWORD_RECOVERY, variables: { gymName: hostile, gymSlug: 'gimnasio-norte' } }));
    expect(result.outcome).toBe('ok');
    if (result.outcome !== 'ok') return;

    await new DeliveryService({ provider, appBaseUrl: 'https://virtue.test' }).attempt(result.payload);
    const html = provider.lastSent!.html;
    expect(html).not.toContain('<script>');
    expect(html).not.toMatch(/<a[^>]*evil\.test/);
    expect(html).toContain('&lt;script&gt;');
  });
});
