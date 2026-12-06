import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { loadConfig } from './config/app-config';
import { DeliveryModule } from './delivery/delivery.module';
import { HealthModule } from './health/health.module';

/**
 * The whole service. Configuration is validated from `env` alone and never
 * written back into process.env, so a test can boot it with its own settings.
 */
@Module({})
export class AppModule {
  static forRoot(env: NodeJS.ProcessEnv = process.env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, skipProcessEnv: true, load: [() => ({ ...loadConfig(env) })] }),
        DeliveryModule,
        HealthModule,
      ],
    };
  }
}
