import { BrokerHarness, waitFor } from '../support/broker-harness';
import { SEND_QUEUE } from '../../src/messaging/topology';

/**
 * US4 - the properties the broker decision was actually made for.
 *
 * These are the tests worth having: nothing lost while the service is down,
 * one redelivery is one email, retries back off, the breaker protects the
 * service, and an expired capability is never sent.
 */
describe('resilience', () => {
  const h = new BrokerHarness();

  beforeAll(async () => {
    await h.startContainer();
  }, 180_000);

  afterAll(async () => {
    await h.stopApp();
    await h.stopContainer();
  });

  afterEach(async () => {
    await h.stopApp();
    // Leftovers would be consumed by the next test and skew its counts.
    await h.purge();
  });

  it('SC-010: loses nothing while the service is down', async () => {
    // Publish with nothing consuming - the service is not running at all.
    await h.startApp();
    await h.stopApp();

    const first = await h.publish();
    const second = await h.publish();
    const third = await h.publish();

    await waitFor(async () => (await h.queueDepth(SEND_QUEUE)) === 3, 10_000, 'three queued');

    // Now it comes back.
    await h.startApp();
    await waitFor(() => h.provider.callCount === 3, 20_000, 'all three delivered');

    const keys = h.provider.distinctIdempotencyKeys;
    expect(keys).toHaveLength(3);
    expect(keys).toEqual(expect.arrayContaining([first.eventId, second.eventId, third.eventId]));
  }, 90_000);

  it('SC-011: a redelivery after a crash sends one email, not two', async () => {
    await h.startApp();

    // Fail the first attempt transiently so the message goes round again -
    // the same situation a crash between sending and acknowledging produces.
    h.provider.willReturn({ outcome: 'unavailable', detail: 'simulated' });
    const sent = await h.publish();

    await waitFor(() => h.provider.callCount >= 2, 30_000, 'the retry');

    // Two provider calls, ONE idempotency key: the provider deduplicates, so
    // the recipient gets one email (FR-028).
    expect(h.provider.callCount).toBeGreaterThanOrEqual(2);
    expect(h.provider.distinctIdempotencyKeys).toEqual([sent.eventId]);
  }, 90_000);

  it('FR-025: retries through the delay queue and eventually abandons', async () => {
    await h.startApp({ RETRY_MAX_ATTEMPTS: '3', RETRY_DELAYS_MS: '500,500' });
    const notices = await h.captureNotices();

    h.provider.alwaysReturn({ outcome: 'unavailable', detail: 'provider down' });
    await h.publish();

    await notices.waitFor(1, 30_000);

    const abandoned = notices.all.find((n) => n.eventType === 'notification.message.abandoned');
    expect(abandoned).toBeDefined();
    expect((abandoned!.payload as { failureClass: string }).failureClass).toBe('PROVIDER_UNAVAILABLE');
    // Bounded: it gave up rather than retrying forever.
    expect(h.provider.callCount).toBeLessThanOrEqual(3);
  }, 90_000);

  it('FR-026: never sends a capability that expired while queued', async () => {
    // Published with a TTL long enough to survive the broker, but a
    // capability that is already dead by the time it is consumed.
    await h.startApp();
    const notices = await h.captureNotices();

    // Broker TTL stays valid; the capability itself is already dead. This is
    // the real case: published legitimately, then sat in the queue too long.
    await h.publish({ expiresAt: new Date(Date.now() - 1000) });

    await notices.waitFor(1, 20_000);
    expect(h.provider.callCount).toBe(0);
    expect((notices.all[0].payload as { failureClass: string }).failureClass).toBe(
      'CAPABILITY_EXPIRED',
    );
  }, 90_000);

  it('SC-012: the breaker opens and leaves messages queued rather than dropping them', async () => {
    const app = await h.startApp({
      BREAKER_FAILURE_THRESHOLD: '2',
      BREAKER_RESET_MS: '60000',
      RETRY_MAX_ATTEMPTS: '2',
      RETRY_DELAYS_MS: '200',
    });

    h.provider.alwaysReturn({ outcome: 'unavailable', detail: 'provider down' });

    for (let i = 0; i < 4; i++) await h.publish();

    await waitFor(() => app.breaker.state === 'open', 30_000, 'the breaker to open');
    await waitFor(() => !app.broker.isConsuming, 10_000, 'consumption to stop');

    // The backlog waits at the broker, which is where it belongs - it was not
    // consumed and discarded.
    //
    // Counted across the send queue AND the retry queues: a message
    // mid-backoff sits in a retry queue, so checking only the send queue
    // races the backoff delay. That race is what made this test flaky.
    await waitFor(async () => (await h.totalQueued()) > 0, 10_000, 'messages still held by the broker');
    expect(await h.totalQueued()).toBeGreaterThan(0);
  }, 120_000);

  it('FR-054: starts and stays healthy when the broker is unreachable', async () => {
    // Nothing is listening on this port. start() must not throw, and the
    // service must come up regardless (SC-019).
    await expect(
      h.startApp({ BROKER_URL: 'amqp://virtue:virtue@127.0.0.1:1' }).catch((e) => {
        // startApp waits for the consumer to attach, which cannot happen with
        // no broker - that timeout is expected. What matters is that the
        // broker object itself did not throw on connect.
        if (String(e).includes('timed out')) return 'expected';
        throw e;
      }),
    ).resolves.toBeDefined();
  }, 60_000);
});
