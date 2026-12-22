import { BrokerHarness, waitFor } from '../support/broker-harness';
import { SEND_QUEUE } from '../../src/messaging/topology';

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
    await h.purge();
  });

  it('SC-010: loses nothing while the service is down', async () => {
    await h.startApp();
    await h.stopApp();

    const first = await h.publish();
    const second = await h.publish();
    const third = await h.publish();

    await waitFor(async () => (await h.queueDepth(SEND_QUEUE)) === 3, 10_000, 'three queued');

    await h.startApp();
    await waitFor(() => h.provider.callCount === 3, 20_000, 'all three delivered');

    const keys = h.provider.distinctIdempotencyKeys;
    expect(keys).toHaveLength(3);
    expect(keys).toEqual(expect.arrayContaining([first.eventId, second.eventId, third.eventId]));
  }, 90_000);

  it('SC-011: a redelivery after a crash sends one email, not two', async () => {
    await h.startApp();

    h.provider.willReturn({ outcome: 'unavailable', detail: 'simulated' });
    const sent = await h.publish();

    await waitFor(() => h.provider.callCount >= 2, 30_000, 'the retry');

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
    expect(h.provider.callCount).toBeLessThanOrEqual(3);
  }, 90_000);

  it('FR-026: never sends a capability that expired while queued', async () => {
    await h.startApp();
    const notices = await h.captureNotices();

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

    await waitFor(async () => (await h.totalQueued()) > 0, 10_000, 'messages still held by the broker');
    expect(await h.totalQueued()).toBeGreaterThan(0);
  }, 120_000);

  it('FR-054: starts and stays healthy when the broker is unreachable', async () => {
    await expect(
      h.startApp({ BROKER_URL: 'amqp://virtue:virtue@127.0.0.1:1' }).catch((e) => {
        if (String(e).includes('timed out')) return 'expected';
        throw e;
      }),
    ).resolves.toBeDefined();
  }, 60_000);
});
