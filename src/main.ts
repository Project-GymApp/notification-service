import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { HealthController } from './observability/health.controller';
import { Metrics } from './observability/metrics';
import { loadConfig } from './config/config.schema';
import { Logger } from './observability/logging';
import { wire } from './app';

/**
 * Bootstraps the MANAGEMENT port only - 8184 by default.
 *
 * There is no application port and no operator port. The service subscribes
 * to a broker queue; it serves no business API to anyone (FR-020, FR-051).
 */
async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const log = new Logger('bootstrap');

  const app = wire(config);

  // Starts the consumer. Neither call throws when the broker is unreachable -
  // the service must start and report healthy regardless (FR-054, SC-019),
  // and the broker reconnects in the background.
  await app.broker.start();
  await app.consumer.start();

  @Module({
    controllers: [HealthController],
    providers: [{ provide: Metrics, useValue: app.metrics }],
  })
  class ManagementModule {}

  const http = await NestFactory.create(ManagementModule, { logger: false });
  await http.listen(config.MANAGEMENT_PORT);

  log.info('management endpoint listening', { detail: `port ${config.MANAGEMENT_PORT}` });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      void (async () => {
        log.info('shutting down', { detail: signal });
        await app.stop();
        await http.close();
        process.exit(0);
      })();
    });
  }
}

void bootstrap();
