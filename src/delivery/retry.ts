import { RETRY_EXCHANGE, retryQueueName, withJitter } from '../messaging/topology';
import type { DeliveryPayload } from './delivery-payload';
import type { RetryDecision } from './interfaces/retry-decision.interface';
import type { RetryPolicy } from './interfaces/retry-policy.interface';

export const ATTEMPT_HEADER = 'x-virtue-attempt';

/**
 * Decides what happens to a message whose delivery failed transiently.
 *
 * Attempts are tracked in an explicit header rather than read from RabbitMQ's
 * `x-death`. `x-death` counts dead-letterings, which is *nearly* the same
 * number and diverges the moment anything else dead-letters a message - an
 * off-by-one in a retry limit is the kind of bug nobody notices until a
 * provider outage.
 */
export function decideRetry(
  payload: DeliveryPayload,
  currentAttempt: number,
  policy: RetryPolicy,
  now: Date = new Date(),
  random: () => number = Math.random,
): RetryDecision {
  if (currentAttempt >= policy.maxAttempts) {
    return { action: 'giveUp', reason: `exhausted ${policy.maxAttempts} attempts` };
  }

  const base = policy.delaysMs[currentAttempt - 1] ?? policy.delaysMs.at(-1) ?? 60_000;
  // Jitter stops every queued message striking a recovering provider in the
  // same instant (FR-025).
  const delay = withJitter(base, random);

  // The capability's expiry is an absolute ceiling and must survive the
  // republish. Without recomputing it here, a retried message would carry a
  // fresh TTL and could outlive the secret it holds - the exact thing FR-035
  // exists to prevent.
  const remaining = payload.msUntilExpiry(now);
  if (remaining !== undefined) {
    if (remaining <= 0) {
      return { action: 'giveUp', reason: 'capability expired' };
    }
    if (delay >= remaining) {
      // Waiting that long would guarantee the capability is dead on arrival.
      // Abandoning now is honest; retrying would burn an attempt for nothing.
      return { action: 'giveUp', reason: 'next retry would fall after the capability expires' };
    }
  }

  // The delay queue holds it for `delay`, then dead-letters it back to the
  // main exchange. The expiration below is the *capability* ceiling, which is
  // deliberately longer than the delay - it bounds the whole journey, not one
  // hop.
  const expiration = remaining !== undefined ? String(Math.floor(remaining)) : undefined;

  return {
    action: 'retry',
    routingKey: retryQueueName(base),
    expiration,
    nextAttempt: currentAttempt + 1,
  };
}

export { RETRY_EXCHANGE };

/** Reads the attempt number from a message's headers; absent means first. */
export function attemptOf(headers: Record<string, unknown> | undefined): number {
  const raw = headers?.[ATTEMPT_HEADER];
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 1;
}
