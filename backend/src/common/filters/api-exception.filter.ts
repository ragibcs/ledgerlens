import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request & { requestId?: string }>();
    const response = ctx.getResponse<Response>();
    const requestId = request?.requestId || String(request?.headers?.['x-request-id'] || '');

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_SERVER_ERROR';
    let message = 'An internal error occurred';
    let details: unknown = requestId ? { requestId } : {};

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
        code = HttpStatus[status] || 'HTTP_ERROR';
      } else if (typeof res === 'object' && res !== null) {
        const obj = res as Record<string, unknown>;
        if (typeof obj.error === 'object' && obj.error !== null) {
          response.status(status).json(obj);
          return;
        }
        code = String(obj.code || HttpStatus[status] || 'HTTP_ERROR');
        if (Array.isArray(obj.message)) {
          message = obj.message.join('; ');
          details = { validation: obj.message, ...(requestId ? { requestId } : {}) };
        } else {
          message = String(obj.message || message);
          details = {
            ...(typeof obj.details === 'object' && obj.details ? (obj.details as Record<string, unknown>) : {}),
            ...(requestId ? { requestId } : {}),
          };
        }
      }
    } else if (exception instanceof Error) {
      // LL-S07: Log internal 5xx details with requestId, NEVER leak SQL/driver error text to clients
      process.stderr.write(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'ERROR',
          service: 'ledgerlight-backend',
          requestId,
          message: exception.message,
          stack: exception.stack,
        }) + '\n',
      );
      message = 'An unexpected internal error occurred.';
    }

    response.status(status).json({
      error: {
        code,
        message,
        details,
      },
    });
  }
}
