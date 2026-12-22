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
    await channel.assertQueue(name, {
      durable: true,
      messageTtl: delayMs,
      deadLetterExchange: EXCHANGE,
      deadLetterRoutingKey: SEND_ROUTING_KEY,
    });
    await channel.bindQueue(name, RETRY_EXCHANGE, name);
  }
}

export function withJitter(delayMs: number, random: () => number = Math.random): number {
  const spread = Math.floor(delayMs * 0.2);
  return delayMs - spread + Math.floor(random() * spread * 2);
}
