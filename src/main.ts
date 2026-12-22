import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import type { AppConfig } from './config/app-config';
import { Logger } from './observability/logging';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule.forRoot(), { logger: false, abortOnError: false });
  app.enableShutdownHooks();
  const port = app.get<ConfigService<AppConfig, true>>(ConfigService).get('MANAGEMENT_PORT', { infer: true });
  await app.listen(port);
  new Logger('bootstrap').info('management endpoint listening', { detail: `port ${port}` });
}

bootstrap().catch((err: Error) => {
  new Logger('bootstrap').error('refusing to start', { detail: err.message });
  process.exit(1);
});
