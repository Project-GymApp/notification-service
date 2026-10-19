/**
 * Structured logging carrying tenant and correlation id, with personal data
 * structurally excluded (FR-033).
 *
 * The only sensitive type in the service redacts itself on serialisation
 * (consumer/payload.ts), so this logger cannot leak one even if handed a
 * payload by mistake. This narrows the fields it will emit on top of that:
 * belt and braces, because a logger is the likeliest route for a capability
 * to escape.
 */
export interface LogContext {
  readonly tenantId?: string;
  readonly correlationId?: string;
  readonly messageType?: string;
  readonly outcome?: string;
  readonly failureClass?: string;
  readonly detail?: string;
  readonly attempt?: number;
}

/** Anything not on this list is dropped rather than trusted. */
const ALLOWED: ReadonlyArray<keyof LogContext> = [
  'tenantId',
  'correlationId',
  'messageType',
  'outcome',
  'failureClass',
  'detail',
  'attempt',
];

export class Logger {
  constructor(private readonly scope: string) {}

  info(message: string, context: LogContext = {}): void {
    this.emit('info', message, context);
  }

  warn(message: string, context: LogContext = {}): void {
    this.emit('warn', message, context);
  }

  error(message: string, context: LogContext = {}): void {
    this.emit('error', message, context);
  }

  private emit(level: string, message: string, context: LogContext): void {
    const safe: Record<string, unknown> = {};
    for (const key of ALLOWED) {
      const value = context[key];
      if (value !== undefined) safe[key] = value;
    }
    const line = JSON.stringify({
      level,
      scope: this.scope,
      message,
      ...safe,
      at: new Date().toISOString(),
    });
    if (level === 'error') process.stderr.write(line + '\n');
    else process.stdout.write(line + '\n');
  }
}
