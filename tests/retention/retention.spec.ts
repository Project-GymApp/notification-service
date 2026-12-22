import { resolve } from 'node:path';
import { LeakDetector } from '../support/leak-detector';
import { StubProvider } from '../support/stub-provider';
import { DeliveryService } from '../../src/delivery/delivery.service';
import { validate } from '../../src/delivery/validate';
import { DeliveryPayload } from '../../src/delivery/delivery-payload';

describe('FR-034 nothing sensitive outlives a delivery', () => {
  const CAPABILITY = 'cap_7f3a9e21b4c8d05e6f1a2b3c4d5e6f70';
  const ADDRESS = 'ana.perez.testing@example.test';
  const REPO_ROOT = resolve(__dirname, '..', '..');

  let detector: LeakDetector;
  let provider: StubProvider;

  const envelope = (over: Record<string, unknown> = {}) => ({
    eventId: '01JQ8Z5R4T6Y8U0I2O4P6A8S0D',
    eventType: 'notification.message.send',
    eventVersion: 1,
    tenantId: '3af7e5c2-0000-4000-8000-000000000001',
    occurredAt: new Date().toISOString(),
    payload: {
      type: 'PASSWORD_RECOVERY',
      to: ADDRESS,
      variables: { gymName: 'Gimnasio Norte', gymSlug: 'gimnasio-norte' },
      capability: CAPABILITY,
      capabilityExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      ...over,
    },
  });

  const service = () =>
    new DeliveryService({ provider, appBaseUrl: 'https://virtue.app', consoleBaseUrl: 'https://consola.virtue.app' });

  beforeEach(() => {
    detector = new LeakDetector();
    detector.watch(CAPABILITY, ADDRESS);
    provider = new StubProvider();
    detector.captureOutput();
  });

  afterEach(() => {
    detector.stopCapturing();
  });

  const recordEverythingButTheProviderCall = (settlement: unknown) => {
    detector.record(settlement);
    detector.record(provider.sent.map((s) => ({ ...s, to: '[provider]', html: '[provider]', text: '[provider]' })));
  };

  it('leaves nothing after a successful delivery (SC-002)', async () => {
    const result = validate(envelope());
    expect(result.outcome).toBe('ok');
    const payload = (result as { payload: DeliveryPayload }).payload;

    const settlement = await service().attempt(payload);
    expect(settlement.outcome).toBe('delivered');

    recordEverythingButTheProviderCall(settlement);
    detector.assertNoLeak('success');
    detector.assertNothingOnDisk(REPO_ROOT, 'success');
  });

  it('leaves nothing after the provider refuses permanently (SC-003)', async () => {
    provider.alwaysReturn({ outcome: 'rejected', detail: 'mailbox does not exist' });

    const result = validate(envelope());
    const payload = (result as { payload: DeliveryPayload }).payload;
    const settlement = await service().attempt(payload);

    expect(settlement).toMatchObject({
      outcome: 'abandoned',
      failureClass: 'PROVIDER_REJECTED_ADDRESS',
    });
    expect(JSON.stringify(settlement)).not.toContain(ADDRESS);

    recordEverythingButTheProviderCall(settlement);
    detector.assertNoLeak('permanent failure');
    detector.assertNothingOnDisk(REPO_ROOT, 'permanent failure');
  });

  it('leaves nothing after abandonment at a capability expiry (SC-004)', async () => {
    const expired = envelope({
      capabilityExpiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    const result = validate(expired);
    const payload = (result as { payload: DeliveryPayload }).payload;

    const settlement = await service().attempt(payload);

    expect(settlement).toMatchObject({
      outcome: 'abandoned',
      failureClass: 'CAPABILITY_EXPIRED',
    });
    expect(provider.callCount).toBe(0);

    recordEverythingButTheProviderCall(settlement);
    detector.assertNoLeak('expiry abandonment');
    detector.assertNothingOnDisk(REPO_ROOT, 'expiry abandonment');
  });

  it('leaves nothing after a malformed message is refused (SC-004)', async () => {
    const malformed = envelope({ variables: { gymName: 'Gimnasio Norte' } });
    const result = validate(malformed);

    expect(result.outcome).toBe('abandon');
    expect(JSON.stringify(result)).not.toContain(ADDRESS);
    expect(JSON.stringify(result)).not.toContain(CAPABILITY);

    detector.record(result);
    detector.assertNoLeak('malformed');
    detector.assertNothingOnDisk(REPO_ROOT, 'malformed');
  });

  it('redacts the payload however it is serialised or interpolated (FR-030)', () => {
    const payload = new DeliveryPayload({
      tenantId: '3af7e5c2-0000-4000-8000-000000000001',
      messageType: 'PASSWORD_RECOVERY',
      eventId: 'evt-1',
      to: ADDRESS,
      variables: { gymName: 'Gimnasio Norte' },
      capability: CAPABILITY,
    });

    detector.record(JSON.stringify(payload));
    detector.record(`${payload}`);
    detector.record(payload);
    console.error('delivery failed', { payload });

    detector.assertNoLeak('serialisation');
  });
});
