import { BrokerHarness, waitFor } from '../support/broker-harness';
import { SEND_QUEUE } from '../../src/messaging/topology';

/**
 * End to end against a real RabbitMQ.
 *
 * Covers US1 (activation), US2 (recovery), US5 (password changed), the
 * malformed cases of FR-016, and the quarantine rule of FR-017.
 */
describe('delivery end to end', () => {
  const h = new BrokerHarness();

  beforeAll(async () => {
    await h.startContainer();
  }, 180_000);

  afterAll(async () => {
    await h.stopApp();
    await h.stopContainer();
  });

  beforeEach(async () => {
    await h.purge();
    await h.startApp();
  });

  afterEach(async () => {
    await h.stopApp();
  });

  it('US1: delivers an activation message naming the gym, then empties the queue', async () => {
    const notices = await h.captureNotices();
    const sent = await h.publish({
      type: 'ACTIVATION',
      variables: { gymName: 'Gimnasio Norte', gymSlug: 'gimnasio-norte', staffDisplayName: 'Ana' },
    });

    await waitFor(() => h.provider.callCount === 1, 15_000, 'the activation email');

    const email = h.provider.lastSent!;
    expect(email.to).toBe(sent.to);
    expect(email.fromName).toBe('Gimnasio Norte');
    // The link carries the gym short code, so the recipient never types one.
    expect(email.html).toContain('/g/gimnasio-norte/set-password');
    expect(email.html).toContain(sent.capability!);
    expect(email.idempotencyKey).toBe(sent.eventId);
    expect(email.tenantId).toBe('3af7e5c2-0000-4000-8000-000000000001');

    await notices.waitFor(1);
    expect(notices.all[0]).toMatchObject({
      eventType: 'notification.message.delivered',
      actorType: 'SYSTEM',
      actorStaffId: null,
      payload: { messageType: 'ACTIVATION' },
    });
    // The notice carries nothing sensitive (FR-048).
    const asText = JSON.stringify(notices.all[0]);
    expect(asText).not.toContain(sent.to);
    expect(asText).not.toContain(sent.capability);

    // Acknowledged after settling, so nothing is left behind.
    await waitFor(async () => (await h.queueDepth(SEND_QUEUE)) === 0, 10_000, 'an empty queue');
  }, 60_000);

  it('US2: two recovery requests each carry their own capability', async () => {
    const first = await h.publish();
    const second = await h.publish();

    await waitFor(() => h.provider.callCount === 2, 20_000, 'both recovery emails');

    const capabilities = h.provider.sent.map((s) => s.html);
    expect(capabilities.some((html) => html.includes(first.capability!))).toBe(true);
    expect(capabilities.some((html) => html.includes(second.capability!))).toBe(true);
    // No correlation between them - this service never caches a capability.
    expect(h.provider.distinctIdempotencyKeys).toHaveLength(2);
  }, 60_000);

  it('US5: a password-changed message carries no capability and no action link', async () => {
    await h.publish({
      type: 'PASSWORD_CHANGED',
      capability: null,
      variables: { gymName: 'Gimnasio Norte', changedAt: '2026-10-19 18:00' },
    });

    await waitFor(() => h.provider.callCount === 1, 15_000, 'the notice email');

    const email = h.provider.lastSent!;
    expect(email.html).not.toContain('set-password');
    expect(email.html).not.toMatch(/<a\s/);
  }, 60_000);

  it('FR-016: malformed messages send nothing and publish an abandonment notice', async () => {
    const notices = await h.captureNotices();

    // Missing a required variable - gymSlug.
    await h.publish({ variables: { gymName: 'Gimnasio Norte' } });
    // Unknown type.
    await h.publish({ type: 'NOT_A_TYPE' });
    // Invalid address.
    await h.publish({ to: 'not-an-address' });

    await notices.waitFor(3);

    expect(h.provider.callCount).toBe(0);
    for (const n of notices.all) {
      expect(n.eventType).toBe('notification.message.abandoned');
      expect((n.payload as { failureClass: string }).failureClass).toBe('MALFORMED_MESSAGE');
    }
  }, 60_000);

  it('FR-017: a message with no resolvable tenant is quarantined, never defaulted', async () => {
    const notices = await h.captureNotices();

    await h.publishRaw({
      eventId: 'evt-no-tenant',
      eventType: 'notification.message.send',
      occurredAt: new Date().toISOString(),
      payload: { type: 'PASSWORD_RECOVERY', to: 'ana@example.test', variables: {} },
    });

    // Give it room to be wrong: if the service were going to invent a tenant
    // or send anyway, it would have done so well inside this window.
    await new Promise((r) => setTimeout(r, 3000));

    expect(h.provider.callCount).toBe(0);
    // No notice either - a notice needs a tenant, and inventing one is the
    // very thing FR-017 forbids.
    expect(notices.all).toHaveLength(0);
    expect(await h.queueDepth(SEND_QUEUE)).toBe(0);
  }, 60_000);
});
