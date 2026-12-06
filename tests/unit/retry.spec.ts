import { DeliveryPayload } from '../../src/delivery/delivery-payload';
import { decideRetry } from '../../src/delivery/retry';

/**
 * FR-025, FR-026, FR-035: retries are bounded, jittered, and never outlive the
 * capability they carry. The broker-level case - a capability that expired
 * while queued - is tests/integration/resilience.spec.ts; this is the other
 * half of quickstart scenario 5, a capability that would expire between one
 * attempt and the retry that would follow.
 */
const policy = { maxAttempts: 4, delaysMs: [60_000, 300_000, 900_000] };
const NOW = new Date('2026-11-04T12:00:00Z');

const payload = (expiresInMs?: number) =>
  new DeliveryPayload({
    tenantId: '3af7e5c2-0000-4000-8000-000000000001',
    messageType: 'PASSWORD_RECOVERY',
    eventId: 'e-1',
    to: 'ana@example.test',
    variables: { gymName: 'Gimnasio Norte', gymSlug: 'gimnasio-norte' },
    ...(expiresInMs === undefined
      ? {}
      : { capability: 'capability-value', capabilityExpiresAt: new Date(NOW.getTime() + expiresInMs) }),
  });

describe('retry decisions', () => {
  it('FR-026 expiry: gives up rather than retry past the capability expiry', () => {
    // The second retry waits ~5 minutes; the capability has 2 left.
    const d = decideRetry(payload(2 * 60_000), 2, policy, NOW, () => 0.5);
    expect(d).toMatchObject({ action: 'giveUp', reason: 'next retry would fall after the capability expires' });
  });

  it('FR-026 expiry: gives up on a capability already expired at the attempt', () => {
    expect(decideRetry(payload(-1), 1, policy, NOW)).toMatchObject({ action: 'giveUp', reason: 'capability expired' });
  });

  it('FR-035 expiry: the retry carries the capability expiry as its ceiling, not a fresh one', () => {
    const d = decideRetry(payload(30 * 60_000), 1, policy, NOW, () => 0.5);
    expect(d).toMatchObject({ action: 'retry', nextAttempt: 2, routingKey: 'notification.retry.60000', expiration: String(30 * 60_000) });
  });

  it('FR-025: gives up once the stated attempts are spent', () => {
    expect(decideRetry(payload(), 4, policy, NOW)).toMatchObject({ action: 'giveUp', reason: 'exhausted 4 attempts' });
  });

  it('FR-025: a message with no capability has no ceiling beyond the attempts', () => {
    expect(decideRetry(payload(), 3, policy, NOW)).toMatchObject({ action: 'retry', nextAttempt: 4, expiration: undefined });
  });
});
