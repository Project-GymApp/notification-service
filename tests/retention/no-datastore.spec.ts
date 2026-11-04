import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

/**
 * SC-005: the service owns zero datastores - verified by inspecting what it
 * depends on and what it deploys, not by trusting that nobody wrote to one.
 * Nothing can be retained because there is nowhere to retain it.
 *
 * eslint.config.js refuses the imports; this refuses the dependency and the
 * container, so adding either is a failing build rather than a review comment.
 */
const ROOT = join(__dirname, '..', '..');

const FORBIDDEN_PACKAGES = [
  /^pg$/, /^pg-/, /^postgres/, /^mysql/, /^mariadb/, /^sqlite/, /^better-sqlite3$/, /^mongodb$/, /^mongoose$/,
  /^typeorm$/, /^@prisma\//, /^prisma$/, /^drizzle-orm$/, /^sequelize$/, /^knex$/, /^@mikro-orm\//,
  /^redis$/, /^ioredis$/, /^@redis\//, /^memcached$/, /^cache-manager/, /^@nestjs\/(typeorm|mongoose|sequelize|cache-manager)$/,
  /^bullmq$/, /^bull$/, /^pg-boss$/, /^agenda$/, /^@nestjs\/bull/,
];

const FORBIDDEN_IMAGES = /postgres|mysql|mariadb|mongo|redis|memcached|valkey|keydb|sqlite|cockroach/i;

describe('SC-005 the service owns no datastore', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as Record<string, Record<string, string> | undefined>;
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies });

  it('found the dependency list', () => {
    expect(deps).toContain('amqplib');
  });

  it('depends on no database driver, ORM, cache client or job library', () => {
    expect(deps.filter((d) => FORBIDDEN_PACKAGES.some((p) => p.test(d)))).toEqual([]);
  });

  it('compose.yaml declares the broker and nothing that stores data', () => {
    const compose = parse(readFileSync(join(ROOT, 'compose.yaml'), 'utf8')) as {
      services: Record<string, { image?: string; volumes?: unknown }>;
      volumes?: unknown;
    };
    expect(Object.keys(compose.services)).toEqual(['rabbitmq']);
    for (const [name, svc] of Object.entries(compose.services)) {
      expect({ name, image: svc.image, storesData: FORBIDDEN_IMAGES.test(svc.image ?? '') }).toMatchObject({ storesData: false });
    }
    // No persistent volume: not on a service, not declared at the top level.
    expect(Object.values(compose.services).filter((s) => s.volumes)).toEqual([]);
    expect(compose.volumes).toBeUndefined();
  });
});
