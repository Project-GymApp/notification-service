import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import type { AppConfig } from './config/app-config';
import { Logger } from './observability/logging';

/**
 * Bootstraps the MANAGEMENT port only - 8184 by default.
 *
 * There is no application port and no operator port. The service subscribes
 * to a broker queue; it serves no business API to anyone (FR-020, FR-051).
 * It starts with the broker unreachable (FR-054, SC-019).
 */
async function bootstrap(): Promise<void> {
  // abortOnError: false, or Nest calls process.abort() instead of rejecting.
  const app = await NestFactory.create(AppModule.forRoot(), { logger: false, abortOnError: false });
  app.enableShutdownHooks();
  const port = app.get<ConfigService<AppConfig, true>>(ConfigService).get('MANAGEMENT_PORT', { infer: true });
  await app.listen(port);
  new Logger('bootstrap').info('management endpoint listening', { detail: `port ${port}` });
}

bootstrap().catch((err: Error) => {
  // The message names a variable, never a value (app-config.ts).
  new Logger('bootstrap').error('refusing to start', { detail: err.message });
  process.exit(1);
});
