import { resolve } from 'node:path';
import { BrokerHarness, waitFor } from '../support/broker-harness';
import { LeakDetector } from '../support/leak-detector';

/**
 * US6 - two gyms' messages never cross, in a service that stores nothing.
 *
 * Isolation here is not row-level security: there are no rows. It is that one
 * message's facts never reach another message, nothing tenant-attributable is
 * left behind once a delivery settles, and no metric mixes tenants.
 */
const NORTE = { tenantId: '3af7e5c2-0000-4000-8000-00000000000a', gymName: 'Gimnasio Norte', gymSlug: 'gimnasio-norte' };
const SUR = { tenantId: '3af7e5c2-0000-4000-8000-00000000000b', gymName: 'Box Sur Crossfit', gymSlug: 'box-sur' };
const GYMS = [NORTE, SUR];
const PER_GYM = 3;

describe('US6 two gyms never cross', () => {
  const h = new BrokerHarness();
  let detector: LeakDetector;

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
    detector = new LeakDetector();
  });

  afterEach(async () => {
    await h.stopApp();
  });

  /** Interleaves both gyms' recovery requests so they are in flight together. */
  async function publishInterleaved() {
    const published = [];
    for (let i = 0; i < PER_GYM; i++) {
      for (const g of GYMS) {
        const m = await h.publish({ tenantId: g.tenantId, variables: { gymName: g.gymName, gymSlug: g.gymSlug } });
        published.push({ gym: g, ...m });
        detector.watch(m.to, m.capability);
      }
    }
    return published;
  }

  it('AS-2: processed concurrently, each message names only its own gym and carries nothing of the other', async () => {
    const published = await publishInterleaved();
    await waitFor(() => h.provider.callCount === published.length, 20_000, 'every message');

    for (const email of h.provider.sent) {
      const own = published.find((p) => p.to === email.to)!;
      const other = GYMS.find((g) => g !== own.gym)!;
      expect(email.tenantId).toBe(own.gym.tenantId);
      expect(email.fromName).toBe(own.gym.gymName);
      expect(email.html).toContain(`/g/${own.gym.gymSlug}/`);
      expect(email.html).toContain(own.capability);

      const leaked = [other.gymName, other.gymSlug, ...published.filter((p) => p.gym === other).flatMap((p) => [p.to, p.capability!])];
      for (const value of leaked) {
        expect({ to: email.to, carries: value, found: `${email.subject}\n${email.html}\n${email.text}`.includes(value) }).toMatchObject({ found: false });
      }
    }
  });

  it('SC-013: once every delivery settles, nothing tenant-attributable remains in this service', async () => {
    const notices = await h.captureNotices();
    await publishInterleaved();
    await notices.waitFor(GYMS.length * PER_GYM);

    // The broker holds nothing for either gym: every message was acknowledged.
    await waitFor(async () => (await h.totalQueued()) === 0, 10_000, 'the queues to drain');

    // Nothing reached the disk - there is no datastore to reach (FR-029). This
    // watches only this run's addresses and capabilities: gym names also
    // appear as sample values in scripts/, which is not a leak.
    detector.assertNothingOnDisk(resolve(__dirname, '..', '..'), 'two gyms settled');

    // Metrics are aggregate: no address, capability, gym name or tenant.
    const scraped = await h.app!.metrics.scrape();
    detector.watch(...GYMS.flatMap((g) => [g.tenantId, g.gymName]));
    detector.record(scraped);
    detector.assertNoLeak('metrics after settling');
  });

  it('FR-050, SC-014: no metric label carries a tenant identifier', async () => {
    await publishInterleaved();
    await waitFor(() => h.provider.callCount === GYMS.length * PER_GYM, 20_000, 'every message');

    const scraped = await h.app!.metrics.scrape();
    const labels = [...scraped.matchAll(/\{([^}]*)\}/g)].flatMap((m) => [...m[1].matchAll(/(\w+)="([^"]*)"/g)]);
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.filter(([, name]) => /tenant/i.test(name))).toEqual([]);
    expect(labels.filter(([, , value]) => GYMS.some((g) => value === g.tenantId))).toEqual([]);
  });

  it('FR-017: a message with no tenant, among two gyms\' messages, is quarantined and never processed against either', async () => {
    const notices = await h.captureNotices();
    await h.publish({ tenantId: NORTE.tenantId, variables: { gymName: NORTE.gymName, gymSlug: NORTE.gymSlug } });
    const orphan = await h.publish({ tenantId: '', variables: { gymName: 'Sin Gimnasio', gymSlug: 'sin-gimnasio' } });
    await h.publish({ tenantId: SUR.tenantId, variables: { gymName: SUR.gymName, gymSlug: SUR.gymSlug } });

    await notices.waitFor(2);
    await waitFor(async () => /^notification_quarantined_total 1$/m.test(await h.app!.metrics.scrape()), 10_000, 'the quarantine');

    // Two emails, one per gym; the orphan was never handed to the provider.
    expect(h.provider.sent.map((e) => e.tenantId).sort()).toEqual([NORTE.tenantId, SUR.tenantId]);
    expect(h.provider.sent.some((e) => e.to === orphan.to)).toBe(false);
    // Every notice belongs to one of the two gyms - none was attributed to a default.
    await new Promise((r) => setTimeout(r, 500));
    expect(notices.all.map((n) => n.tenantId).sort()).toEqual([NORTE.tenantId, SUR.tenantId]);
  });
});
