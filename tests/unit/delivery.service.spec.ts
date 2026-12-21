import { DeliveryService } from '../../src/delivery/delivery.service';
import { DeliveryPayload } from '../../src/delivery/delivery-payload';
import { StubProvider } from '../support/stub-provider';

const payload = (over: Partial<ConstructorParameters<typeof DeliveryPayload>[0]> = {}) =>
  new DeliveryPayload({
    tenantId: '3af7e5c2-0000-4000-8000-000000000001',
    messageType: 'PASSWORD_RECOVERY',
    eventId: 'evt-stable-1',
    to: 'ana@example.test',
    variables: { gymName: 'Gimnasio Norte', gymSlug: 'gimnasio-norte' },
    capability: 'cap-abcdef123456',
    capabilityExpiresAt: new Date(Date.now() + 30 * 60_000),
    ...over,
  });

describe('DeliveryService', () => {
  let provider: StubProvider;
  const service = () => new DeliveryService({ provider, appBaseUrl: 'https://virtue.app', consoleBaseUrl: 'https://consola.virtue.app' });

  beforeEach(() => { provider = new StubProvider(); });

  it('sends with the gym as sender name (FR-014)', async () => {
    await service().attempt(payload());
    expect(provider.lastSent?.fromName).toBe('Gimnasio Norte');
  });

  it('builds a link carrying the gym short code so nobody types one (FR-012a)', async () => {
    await service().attempt(payload());
    expect(provider.lastSent?.html).toContain('https://virtue.app/g/gimnasio-norte/set-password');
    expect(provider.lastSent?.html).toContain('cap-abcdef123456');
  });

  it('passes a stable idempotency key so redelivery is one email (FR-028)', async () => {
    const p = payload();
    await service().attempt(p);
    await service().attempt(p); // the broker redelivering after a crash
    expect(provider.callCount).toBe(2);
    expect(provider.distinctIdempotencyKeys).toEqual(['evt-stable-1']);
  });

  it('attaches the tenant to provider metadata so lookup needs no storage (FR-053)', async () => {
    await service().attempt(payload());
    expect(provider.lastSent?.tenantId).toBe('3af7e5c2-0000-4000-8000-000000000001');
  });

  it('refuses to send an expired capability and sends nothing (FR-026)', async () => {
    const settlement = await service().attempt(
      payload({ capabilityExpiresAt: new Date(Date.now() - 1) }),
    );
    expect(settlement).toMatchObject({ outcome: 'abandoned', failureClass: 'CAPABILITY_EXPIRED' });
    expect(provider.callCount).toBe(0);
  });

  it('does not retry an address the provider rejects (FR-027)', async () => {
    provider.alwaysReturn({ outcome: 'rejected', detail: 'no such mailbox' });
    const settlement = await service().attempt(payload());
    expect(settlement).toMatchObject({
      outcome: 'abandoned',
      failureClass: 'PROVIDER_REJECTED_ADDRESS',
    });
  });

  it('asks for a retry when the provider is unavailable (FR-025)', async () => {
    provider.alwaysReturn({ outcome: 'unavailable', detail: 'connect ETIMEDOUT' });
    expect((await service().attempt(payload())).outcome).toBe('retry');
  });

  it('abandons rather than sending an empty message when content is missing (FR-013)', async () => {
    const settlement = await service().attempt(payload({ messageType: 'NOT_REGISTERED' }));
    expect(settlement).toMatchObject({ outcome: 'abandoned' });
    expect(provider.callCount).toBe(0);
  });

  it('never lets the publisher choose the link target', async () => {
    // A publisher able to set actionUrl could point every Virtue email
    // anywhere. It is derived, so a supplied value must be ignored.
    await service().attempt(
      payload({
        variables: {
          gymName: 'Norte', gymSlug: 'gimnasio-norte',
          actionUrl: 'http://evil.test/steal',
        },
      }),
    );
    expect(provider.lastSent?.html).not.toContain('evil.test/steal');
    expect(provider.lastSent?.html).toContain('virtue.app/g/gimnasio-norte');
  });
});
