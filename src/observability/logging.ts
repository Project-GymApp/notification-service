import type { LogContext } from './interfaces/log-context.interface';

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
