import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { HealthController } from './observability/health.controller';
import { Metrics } from './observability/metrics';
import { loadConfig } from './config/config.schema';
import { Logger } from './observability/logging';

@Module({ controllers: [HealthController], providers: [Metrics] })
class ManagementModule {}

/**
 * Bootstraps the MANAGEMENT port only - 8184 by default.
 *
 * There is no application port and no operator port. The service subscribes to
 * a broker queue; it serves no business API to anyone (FR-020, FR-051).
 */
async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const log = new Logger('bootstrap');

  const app = await NestFactory.create(ManagementModule, { logger: false });
  await app.listen(config.MANAGEMENT_PORT);

  log.info('management endpoint listening', { detail: `port ${config.MANAGEMENT_PORT}` });
}

void bootstrap();
