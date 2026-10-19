import { Controller, Get, Header } from '@nestjs/common';
import { Metrics } from './metrics';

/**
 * Health and metrics on the management port - the only surface this service
 * exposes. There is no business API and no operator API (FR-020, FR-051).
 */
@Controller()
export class HealthController {
  constructor(private readonly metrics: Metrics) {}

  /**
   * Reports UP with the broker and the provider unreachable (FR-056).
   *
   * Reporting unhealthy for a dependency outage would make an orchestrator
   * stop routing to a service that is working. The broker holds the backlog
   * meanwhile and nothing is lost (FR-055).
   */
  @Get('health')
  health(): { status: 'UP'; stateless: true } {
    return { status: 'UP', stateless: true };
  }

  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4')
  async scrape(): Promise<string> {
    return this.metrics.scrape();
  }
}
