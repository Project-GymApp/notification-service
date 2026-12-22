import { applyDecorators } from '@nestjs/common';
import { Transform, Type, plainToInstance } from 'class-transformer';
import { ArrayMinSize, IsArray, IsInt, IsString, Max, Min, MinLength, ValidateBy, validateSync } from 'class-validator';

const IsUrl = () =>
  ValidateBy({ name: 'isUrl', validator: { validate: (v) => typeof v === 'string' && URL.canParse(v) } });

const Int = (min: number) => applyDecorators(Type(() => Number), IsInt(), Min(min));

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

  @IsString() PROVIDER_API_KEY = '';
  @IsString() @MinLength(1) SENDING_DOMAIN!: string;
  @IsString() @MinLength(1) SENDING_LOCAL_PART = 'no-reply';

  @IsUrl() APP_BASE_URL!: string;
  @IsUrl() CONSOLE_BASE_URL!: string;

  @Int(1) RETRY_MAX_ATTEMPTS = 4;
  @CsvOfInts() RETRY_DELAYS_MS: number[] = [60_000, 300_000, 900_000];

  @Int(1) BREAKER_FAILURE_THRESHOLD = 5;
  @Int(1000) BREAKER_RESET_MS = 60_000;

  @Int(1) @Max(100) FAILURE_ALERT_THRESHOLD_PERCENT = 50;
  @Int(1000) FAILURE_ALERT_WINDOW_MS = 300_000;
  @Int(1) FAILURE_ALERT_MIN_ATTEMPTS = 5;

  @Int(1) @Max(65535) MANAGEMENT_PORT = 8184;
}

const KEYS = new Set(Object.keys(new AppConfig()));

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const declared = Object.fromEntries(Object.entries(env).filter(([k]) => KEYS.has(k)));
  const config = plainToInstance(AppConfig, declared, { exposeDefaultValues: true });
  const issues = validateSync(config).map((e) => `${e.property}: ${Object.keys(e.constraints ?? {}).join(', ')}`);

  if (!issues.length && config.RETRY_DELAYS_MS.length !== config.RETRY_MAX_ATTEMPTS - 1) {
    issues.push(
      `RETRY_DELAYS_MS: expected ${config.RETRY_MAX_ATTEMPTS - 1} delays for ${config.RETRY_MAX_ATTEMPTS} attempts, got ${config.RETRY_DELAYS_MS.length}`,
    );
  }

  if (issues.length) throw new Error(`Invalid configuration - ${issues.join('; ')}`);
  return config;
}
