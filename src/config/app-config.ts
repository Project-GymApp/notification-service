import { applyDecorators } from '@nestjs/common';
import { Transform, Type, plainToInstance } from 'class-transformer';
import { ArrayMinSize, IsArray, IsInt, IsString, Max, Min, MinLength, ValidateBy, validateSync } from 'class-validator';

/**
 * Every operational bound is configuration, not code.
 *
 * The retry bounds and the circuit-breaker thresholds must be stated and
 * changeable without a release. The values in .env.example are starting
 * points; nothing in the design depends on their magnitude.
 *
 * Note what is absent: no database URL, no cache URL, no connection pool. The
 * service owns no datastore.
 */
const IsUrl = () =>
  ValidateBy({ name: 'isUrl', validator: { validate: (v) => typeof v === 'string' && URL.canParse(v) } });

const Int = (min: number) => applyDecorators(Type(() => Number), IsInt(), Min(min));

/** "60000,300000" -> [60000, 300000]. Anything that is not a non-negative integer fails validation. */
const CsvOfInts = () =>
  applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string'
        ? value
            .split(',')
            .map((p) => p.trim())
            .filter((p) => p.length > 0)
            .map(Number)
        : value,
    ),
    IsArray(),
    ArrayMinSize(1),
    IsInt({ each: true }),
    Min(0, { each: true }),
  );

export class AppConfig {
  @IsString() @MinLength(1) BROKER_URL!: string;

  // Blank is legitimate: local development and most tests run the stub
  // adapter and send nothing. Production supplies a real key.
  @IsString() PROVIDER_API_KEY = '';
  @IsString() @MinLength(1) SENDING_DOMAIN!: string;
  @IsString() @MinLength(1) SENDING_LOCAL_PART = 'no-reply';

  // Links in messages are built from this plus the gym's short code, so a
  // recipient never types the code.
  @IsUrl() APP_BASE_URL!: string;
  // The console of Virtue's operators, on an origin of its own (015).
  @IsUrl() CONSOLE_BASE_URL!: string;

  @Int(1) RETRY_MAX_ATTEMPTS = 4;
  @CsvOfInts() RETRY_DELAYS_MS: number[] = [60_000, 300_000, 900_000];

  @Int(1) BREAKER_FAILURE_THRESHOLD = 5;
  @Int(1000) BREAKER_RESET_MS = 60_000;

  // The sustained-failure condition: failing while this share
  // of the attempts settled in the window did not deliver.
  @Int(1) @Max(100) FAILURE_ALERT_THRESHOLD_PERCENT = 50;
  @Int(1000) FAILURE_ALERT_WINDOW_MS = 300_000;
  @Int(1) FAILURE_ALERT_MIN_ATTEMPTS = 5;

  @Int(1) @Max(65535) MANAGEMENT_PORT = 8184;
}

// Class fields use define semantics (ES2022+), so every declared variable is an own key.
const KEYS = new Set(Object.keys(new AppConfig()));

/** Validates `env` into an AppConfig, or throws naming the variables at fault - never their values. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const declared = Object.fromEntries(Object.entries(env).filter(([k]) => KEYS.has(k)));
  const config = plainToInstance(AppConfig, declared, { exposeDefaultValues: true });
  const issues = validateSync(config).map((e) => `${e.property}: ${Object.keys(e.constraints ?? {}).join(', ')}`);

  // One delay per retry after the first attempt. A mismatch means either
  // silent immediate retries or unused configuration, both of which make the
  // stated bound untrue.
  if (!issues.length && config.RETRY_DELAYS_MS.length !== config.RETRY_MAX_ATTEMPTS - 1) {
    issues.push(
      `RETRY_DELAYS_MS: expected ${config.RETRY_MAX_ATTEMPTS - 1} delays for ${config.RETRY_MAX_ATTEMPTS} attempts, got ${config.RETRY_DELAYS_MS.length}`,
    );
  }

  // Report which variables are wrong, never their values - a provider key
  // must not reach a crash log (Constitution IX).
  if (issues.length) throw new Error(`Invalid configuration - ${issues.join('; ')}`);
  return config;
}
