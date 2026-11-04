import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';
import { Metrics } from './metrics';

@Module({
  providers: [
    {
      provide: Metrics,
      useFactory: (c: ConfigService<AppConfig, true>) =>
        new Metrics({
          thresholdPercent: c.get('FAILURE_ALERT_THRESHOLD_PERCENT', { infer: true }),
          windowMs: c.get('FAILURE_ALERT_WINDOW_MS', { infer: true }),
          minAttempts: c.get('FAILURE_ALERT_MIN_ATTEMPTS', { infer: true }),
        }),
      inject: [ConfigService],
    },
  ],
  exports: [Metrics],
})
export class ObservabilityModule {}
