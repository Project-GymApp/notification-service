import { z } from 'zod';

/**
 * Every operational bound is configuration, not code.
 *
 * The spec requires the retry bounds (FR-025) and the circuit-breaker
 * thresholds (FR-028a) to be stated and changeable without a release. The
 * values in .env.example are starting points chosen by research R-107; nothing
 * in the design depends on their magnitude.
 *
 * Note what is absent: no database URL, no cache URL, no connection pool. The
 * service owns no datastore (FR-029).
 */
const csvOfInts = z
  .string()
  .transform((raw, ctx) => {
    const parts = raw
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (parts.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must not be empty' });
      return z.NEVER;
    }
    const nums = parts.map(Number);
    if (nums.some((n) => !Number.isInteger(n) || n < 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be non-negative integers' });
      return z.NEVER;
    }
    return nums;
  });

export const configSchema = z
  .object({
    BROKER_URL: z.string().min(1),

    // Blank is legitimate: local development and most tests run the stub
    // adapter and send nothing. Production supplies a real key.
    PROVIDER_API_KEY: z.string().default(''),
    SENDING_DOMAIN: z.string().min(1),
    SENDING_LOCAL_PART: z.string().min(1).default('no-reply'),

    // Links in messages are built from this plus the gym's short code, so a
    // recipient never types the code (FR-012a).
    APP_BASE_URL: z.string().url(),

    RETRY_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(4),
    RETRY_DELAYS_MS: csvOfInts.default('60000,300000,900000'),

    BREAKER_FAILURE_THRESHOLD: z.coerce.number().int().min(1).default(5),
    BREAKER_RESET_MS: z.coerce.number().int().min(1000).default(60_000),

    MANAGEMENT_PORT: z.coerce.number().int().min(1).max(65535).default(8184),
  })
  .superRefine((cfg, ctx) => {
    // One delay per retry after the first attempt. A mismatch means either
    // silent immediate retries or unused configuration, both of which make the
    // stated bound untrue.
    if (cfg.RETRY_DELAYS_MS.length !== cfg.RETRY_MAX_ATTEMPTS - 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['RETRY_DELAYS_MS'],
        message: `expected ${cfg.RETRY_MAX_ATTEMPTS - 1} delays for ${cfg.RETRY_MAX_ATTEMPTS} attempts, got ${cfg.RETRY_DELAYS_MS.length}`,
      });
    }
  });

export type AppConfig = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    // Report which variables are wrong, never their values - a provider key
    // must not reach a crash log (Constitution IX).
    const fields = parsed.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid configuration - ${fields}`);
  }
  return parsed.data;
}

export const CONFIG = Symbol('CONFIG');
