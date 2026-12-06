import { DeliveryPayload } from '../../src/delivery/delivery-payload';

/**
 * The failure mode worth most of the effort: a logger or error handler
 * serialising the payload defeats the design while every other test passes.
 */
describe('DeliveryPayload redacts itself', () => {
  const CAPABILITY = 'cap_secret_value_0123456789abcdef';
  const ADDRESS = 'ana@example.test';

  const payload = () =>
    new DeliveryPayload({
      tenantId: '3af7e5c2-0000-4000-8000-000000000001',
      messageType: 'PASSWORD_RECOVERY',
      eventId: 'evt-1',
      to: ADDRESS,
      variables: { gymName: 'Gimnasio Norte' },
      capability: CAPABILITY,
      capabilityExpiresAt: new Date(Date.now() + 60_000),
    });

  it('leaks nothing through JSON.stringify', () => {
    const json = JSON.stringify(payload());
    expect(json).not.toContain(CAPABILITY);
    expect(json).not.toContain(ADDRESS);
    expect(json).toContain('redacted');
  });

  it('leaks nothing through string interpolation', () => {
    expect(`${payload()}`).not.toContain(CAPABILITY);
    expect(`${payload()}`).not.toContain(ADDRESS);
  });

  it('leaks nothing when nested inside a logged object', () => {
    const line = JSON.stringify({ msg: 'delivery failed', payload: payload() });
    expect(line).not.toContain(CAPABILITY);
    expect(line).not.toContain(ADDRESS);
  });

  it('still exposes what telemetry legitimately needs', () => {
    const json = JSON.parse(JSON.stringify(payload()));
    expect(json.tenantId).toBe('3af7e5c2-0000-4000-8000-000000000001');
    expect(json.messageType).toBe('PASSWORD_RECOVERY');
  });

  it('reports expiry against the capability deadline', () => {
    const expired = new DeliveryPayload({
      tenantId: 't', messageType: 'PASSWORD_RECOVERY', eventId: 'e',
      to: ADDRESS, variables: {}, capability: CAPABILITY,
      capabilityExpiresAt: new Date(Date.now() - 1),
    });
    expect(expired.hasExpired()).toBe(true);
    expect(payload().hasExpired()).toBe(false);
  });
});
