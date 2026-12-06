import type { Broker } from '../../messaging/broker';
import type { NoticePublisher } from '../../notices/notice.publisher';
import type { Metrics } from '../../observability/metrics';
import type { CircuitBreaker } from '../../provider/circuit-breaker';
import type { DeliveryService } from '../delivery.service';
import type { RetryPolicy } from './retry-policy.interface';

/** What the consumer needs: the broker, delivery, notices, the breaker, metrics and the retry policy. */
export interface ConsumerDeps {
  readonly broker: Broker;
  readonly delivery: DeliveryService;
  readonly notices: NoticePublisher;
  readonly breaker: CircuitBreaker;
  readonly metrics: Metrics;
  readonly retry: RetryPolicy;
}
