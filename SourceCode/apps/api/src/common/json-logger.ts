import type { LoggerService } from '@nestjs/common';

/**
 * Structured JSON logs (engineering-standard §3, §7.4). Messages only: never request bodies,
 * tokens or PII. Correlation, tenant and user ids are added by the request context in increment 1.
 */
export class JsonLogger implements LoggerService {
  constructor(private readonly service: string) {}

  log(message: unknown, context?: string): void {
    this.write('info', message, context);
  }

  error(message: unknown, trace?: string, context?: string): void {
    this.write('error', message, context, trace);
  }

  warn(message: unknown, context?: string): void {
    this.write('warn', message, context);
  }

  debug(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }

  verbose(message: unknown, context?: string): void {
    this.write('verbose', message, context);
  }

  private write(level: string, message: unknown, context?: string, trace?: string): void {
    const line = {
      ts: new Date(Date.now()).toISOString(),
      level,
      service: this.service,
      context,
      msg: typeof message === 'string' ? message : String(message),
      trace,
    };
    process.stdout.write(`${JSON.stringify(line)}\n`);
  }
}
