/**
 * Broker topology (contracts/delivery.md, research R-104).
 *
 * Backoff is implemented in broker configuration rather than code: a retry
 * queue with a message TTL and no consumer, dead-lettering back to the main
 * queue when the TTL elapses. No scheduler, no timer, no stored state.
 *
 * Note what is deliberately absent: a long-retention dead-letter queue. An
 * expired reset email has no diagnostic value, and retaining one is the single
 * thing this design forbids (FR-030).
 */
import type { Channel } from 'amqplib';

export const EXCHANGE = 'notification';
export const SEND_QUEUE = 'notification.send';
export const SEND_ROUTING_KEY = 'message.send';
export const RETRY_EXCHANGE = 'notification.retry';

export function retryQueueName(delayMs: number): string {
  return `notification.retry.${delayMs}`;
}

export async function declareTopology(channel: Channel, retryDelaysMs: number[]): Promise<void> {
  await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
  await channel.assertExchange(RETRY_EXCHANGE, 'direct', { durable: true });

  await channel.assertQueue(SEND_QUEUE, { durable: true });
  await channel.bindQueue(SEND_QUEUE, EXCHANGE, SEND_ROUTING_KEY);

  for (const delayMs of retryDelaysMs) {
    const name = retryQueueName(delayMs);
    // No consumer. A message waits here for its TTL, then dead-letters back to
    // the main exchange - which is the backoff.
    await channel.assertQueue(name, {
      durable: true,
      messageTtl: delayMs,
      deadLetterExchange: EXCHANGE,
      deadLetterRoutingKey: SEND_ROUTING_KEY,
    });
    await channel.bindQueue(name, RETRY_EXCHANGE, name);
  }
}

/** Jitter stops a recovering provider being struck by the whole backlog at once. */
export function withJitter(delayMs: number, random: () => number = Math.random): number {
  const spread = Math.floor(delayMs * 0.2);
  return delayMs - spread + Math.floor(random() * spread * 2);
}
