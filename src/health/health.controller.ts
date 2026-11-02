import { Controller, Get, Header } from '@nestjs/common';
import { HealthCheck, HealthCheckService, type HealthCheckResult } from '@nestjs/terminus';
import { Metrics } from '../observability/metrics';

/**
 * Health and metrics on the management port - the only surface this service
 * exposes. There is no business API and no operator API (FR-020, FR-051).
 */
@Controller()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly metrics: Metrics,
  ) {}

  /**
   * Up with the broker and the provider unreachable (FR-056), so it checks
   * neither. Reporting unhealthy for a dependency outage would make an
   * orchestrator stop routing to a service that is working. The broker holds
   * the backlog meanwhile and nothing is lost (FR-055).
   */
  @Get('health')
  @HealthCheck()
  check(): Promise<HealthCheckResult> {
    return this.health.check([]);
  }

  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4')
  scrape(): Promise<string> {
    return this.metrics.scrape();
  }
}
