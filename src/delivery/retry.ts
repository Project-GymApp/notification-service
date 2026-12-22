import { RETRY_EXCHANGE, retryQueueName, withJitter } from '../messaging/topology';
import type { DeliveryPayload } from './delivery-payload';
import type { RetryDecision } from './interfaces/retry-decision.interface';
import type { RetryPolicy } from './interfaces/retry-policy.interface';

export const ATTEMPT_HEADER = 'x-virtue-attempt';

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
  const delay = withJitter(base, random);

  const remaining = payload.msUntilExpiry(now);
  if (remaining !== undefined) {
    if (remaining <= 0) {
      return { action: 'giveUp', reason: 'capability expired' };
    }
    if (delay >= remaining) {
      return { action: 'giveUp', reason: 'next retry would fall after the capability expires' };
    }
  }

  const expiration = remaining !== undefined ? String(Math.floor(remaining)) : undefined;

  return {
    action: 'retry',
    routingKey: retryQueueName(base),
    expiration,
    nextAttempt: currentAttempt + 1,
  };
}

export { RETRY_EXCHANGE };

export function attemptOf(headers: Record<string, unknown> | undefined): number {
  const raw = headers?.[ATTEMPT_HEADER];
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 1;
}
