import { DomainError, type ErrorResponse, HTTP_STATUS_BY_CATEGORY } from '@ccwis/contracts';
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { CORRELATION_HEADER } from './correlation-id.middleware.js';

/**
 * The one place where errors become HTTP responses (engineering-standard §3, §4; PR4).
 * Body is always `{code, message, details[], correlationId}`; unknown errors never leak internals.
 */
@Catch()
export class DomainErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(DomainErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const correlationId = String(req.headers[CORRELATION_HEADER] ?? '');
    const [status, body] = this.toResponse(exception, correlationId);
    if (status >= 500) {
      this.logger.error(
        `Unhandled error ${correlationId}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }
    res.status(status).json(body);
  }

  private toResponse(exception: unknown, correlationId: string): [number, ErrorResponse] {
    if (exception instanceof DomainError) {
      const status = HTTP_STATUS_BY_CATEGORY[exception.category];
      return [
        status,
        { code: exception.code, message: exception.message, details: exception.details, correlationId },
      ];
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      return [status, { code: `HTTP_${status}`, message: exception.message, details: [], correlationId }];
    }
    return [
      500,
      {
        code: 'INTERNAL',
        message: 'Something went wrong. Quote the reference to support.',
        details: [],
        correlationId,
      },
    ];
  }
}
