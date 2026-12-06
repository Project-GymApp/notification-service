/**
 * Publishes one delivery request by hand - quickstart scenario 2.
 *
 *   npx tsx scripts/publish.ts --type ACTIVATION --to ana@example.test \
 *     --var gymName="Gimnasio Norte" --var gymSlug=gimnasio-norte \
 *     --var staffDisplayName=Ana --expires-in 30m
 */
import amqplib from 'amqplib';
import { randomUUID } from 'node:crypto';
import { declareTopology, EXCHANGE, SEND_ROUTING_KEY } from '../src/messaging/topology';
import { CATALOGUE } from '../src/templates/catalogue';

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

function vars(): Record<string, string> {
  const out: Record<string, string> = {};
  process.argv.forEach((a, i) => {
    if (a === '--var') {
      const [k, ...rest] = (process.argv[i + 1] ?? '').split('=');
      if (k) out[k] = rest.join('=');
    }
  });
  return out;
}

function minutes(spec: string): number {
  const m = /^(\d+)m$/.exec(spec);
  return m ? Number(m[1]) * 60_000 : Number(spec);
}

async function main(): Promise<void> {
  const type = arg('type', 'PASSWORD_RECOVERY')!;
  if (!CATALOGUE[type]) throw new Error(`unknown type ${type}; known: ${Object.keys(CATALOGUE).join(', ')}`);

  const ttlMs = minutes(arg('expires-in', '30m')!);
  const expiresAt = new Date(Date.now() + ttlMs);
  const carries = CATALOGUE[type].carriesCapability;

  const message = {
    eventId: randomUUID(),
    eventType: 'notification.message.send',
    eventVersion: 1,
    tenantId: arg('tenant', '3af7e5c2-0000-4000-8000-000000000001'),
    occurredAt: new Date().toISOString(),
    actorType: 'SYSTEM',
    actorStaffId: null,
    payload: {
      type,
      to: arg('to', 'ana@example.test'),
      variables: vars(),
      ...(carries
        ? { capability: arg('capability', `cap-${randomUUID()}`), capabilityExpiresAt: expiresAt.toISOString() }
        : {}),
    },
  };

  const conn = await amqplib.connect(arg('broker', 'amqp://virtue:virtue@localhost:5672')!);
  const ch = await conn.createChannel();
  await declareTopology(ch, [60000, 300000, 900000]);

  ch.publish(EXCHANGE, SEND_ROUTING_KEY, Buffer.from(JSON.stringify(message)), {
    persistent: true,
    // The retention ceiling, enforced by the broker (FR-035).
    ...(carries ? { expiration: String(ttlMs) } : {}),
  });

  console.log(`published ${type} (eventId ${message.eventId}, expires ${expiresAt.toISOString()})`);
  await ch.close();
  await conn.close();
}

void main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
