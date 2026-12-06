/** The only fields a log line may carry. */
export interface LogContext {
  readonly tenantId?: string;
  readonly correlationId?: string;
  readonly messageType?: string;
  readonly outcome?: string;
  readonly failureClass?: string;
  readonly detail?: string;
  readonly attempt?: number;
}
