import type { FailureClass } from '../../delivery/interfaces/failure-class.interface';

/** An abandoned notice names the message type and why. */
export interface AbandonedPayload {
  readonly messageType: string;
  /**
   * A closed vocabulary, never a provider error string. Provider errors
   * routinely quote the address they failed on, which would smuggle a leak
   * past every other control.
   */
  readonly failureClass: FailureClass;
}
