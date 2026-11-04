import { BrokerHarness, waitFor } from '../support/broker-harness';

/**
 * US7 - an operator can see whether mail is arriving (FR-049 to FR-052).
 *
 * The requester is told nothing by design, so metrics are the only place a
 * broken delivery path shows. They must be right, and must hold no recipient.
 */
const TENANT = '3af7e5c2-0000-4000-8000-000000000001';

describe('US7 observability', () => {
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
  });

  afterEach(async () => {
    await h.stopApp();
  });

  const sample = (scraped: string, series: string) =>
    Number(new RegExp(`^${series.replace(/[{}"=,]/g, '\\$&')} (\\d+)$`, 'm').exec(scraped)?.[1] ?? 0);

  it('AS-1, AS-2: counts are right by type and failure class, and carry no recipient or content', async () => {
    await h.startApp();
    const sent: Array<{ to: string; capability?: string }> = [];
    const one = async (over: Parameters<BrokerHarness['publish']>[0], calls: number) => {
      sent.push(await h.publish(over));
      await waitFor(() => h.provider.callCount === calls, 15_000, `provider call ${calls}`);
    };

    // One at a time, so each provider verdict is matched to its own message.
    const activation = { type: 'ACTIVATION', variables: { gymName: 'Gimnasio Norte', gymSlug: 'gimnasio-norte', staffDisplayName: 'Ana' } };
    await one(activation, 1);
    await one(activation, 2);
    h.provider.willReturn({ outcome: 'rejected', detail: 'provider rejected the destination' });
    await one({}, 3); // PASSWORD_RECOVERY, rejected
    // Malformed: never reaches the provider.
    await h.publishRaw({ eventId: 'e', eventType: 'notification.message.send', tenantId: TENANT, occurredAt: new Date().toISOString(), payload: { type: 'NOT_A_TYPE', to: 'x@example.test', variables: {} } });

    let scraped = '';
    await waitFor(async () => {
      scraped = await h.app!.metrics.scrape();
      return sample(scraped, 'notification_messages_total{type="NOT_A_TYPE",outcome="abandoned",failure_class="MALFORMED_MESSAGE"}') === 1;
    }, 10_000, 'the malformed message to be counted');

    expect(sample(scraped, 'notification_messages_total{type="ACTIVATION",outcome="delivered",failure_class="none"}')).toBe(2);
    expect(sample(scraped, 'notification_messages_total{type="PASSWORD_RECOVERY",outcome="abandoned",failure_class="PROVIDER_REJECTED_ADDRESS"}')).toBe(1);
    expect(sample(scraped, 'notification_delivery_attempts_total{type="ACTIVATION"}')).toBe(2);
    expect(sample(scraped, 'notification_delivery_attempts_total{type="PASSWORD_RECOVERY"}')).toBe(1);
    expect(h.provider.callCount).toBe(3);

    for (const s of sent) {
      expect(scraped).not.toContain(s.to);
      if (s.capability) expect(scraped).not.toContain(s.capability);
    }
    expect(scraped).not.toContain('Gimnasio Norte');
    expect(scraped).not.toContain(TENANT);
  }, 90_000);

  it('AS-3, SC-015: a provider that keeps failing raises the sustained-failure condition, distinct from the counts', async () => {
    await h.startApp({ FAILURE_ALERT_MIN_ATTEMPTS: '2', FAILURE_ALERT_WINDOW_MS: '60000' });
    const failing = async () => sample(await h.app!.metrics.scrape(), 'notification_delivery_failing');
    expect(await failing()).toBe(0);

    h.provider.alwaysReturn({ outcome: 'unavailable', detail: 'provider down' });
    await h.publish();
    await h.publish();

    await waitFor(async () => (await failing()) === 1, 15_000, 'the sustained-failure condition');
  }, 60_000);
});
