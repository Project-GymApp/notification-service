import type { FailureClass } from '../../delivery/interfaces/failure-class.interface';

export interface AbandonedPayload {
  readonly messageType: string;
  readonly failureClass: FailureClass;
}
