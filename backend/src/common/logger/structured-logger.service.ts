import { Injectable, LoggerService } from '@nestjs/common';

export interface LogContext {
  document_id?: string;
  job_id?: string;
  stage?: string;
  duration_ms?: number;
  [key: string]: unknown;
}

@Injectable()
export class StructuredLogger implements LoggerService {
  private write(level: string, message: unknown, context?: string | LogContext): void {
    const entry: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      service: 'ledgerlight-backend',
      message: typeof message === 'string' ? message : JSON.stringify(message),
    };
    if (typeof context === 'string') {
      entry.context = context;
    } else if (context && typeof context === 'object') {
      Object.assign(entry, context);
    }
    process.stdout.write(JSON.stringify(entry) + '\n');
  }

  log(message: unknown, context?: string | LogContext): void {
    this.write('INFO', message, context);
  }

  error(message: unknown, trace?: string, context?: string | LogContext): void {
    const meta = typeof context === 'object' && context ? { ...context, trace } : { context, trace };
    this.write('ERROR', message, meta);
  }

  warn(message: unknown, context?: string | LogContext): void {
    this.write('WARN', message, context);
  }

  debug(message: unknown, context?: string | LogContext): void {
    if (process.env.LOG_LEVEL === 'debug') {
      this.write('DEBUG', message, context);
    }
  }
}
