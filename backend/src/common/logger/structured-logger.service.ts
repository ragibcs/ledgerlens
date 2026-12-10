import { Injectable, LoggerService } from '@nestjs/common';

export interface LogContext {
  document_id?: string;
  job_id?: string;
  request_id?: string;
  stage?: string;
  duration_ms?: number;
  [key: string]: unknown;
}

const SENSITIVE_KEY_RE = /(password|secret|token|authorization|cookie|api[_-]?key|refresh)/i;
const SENSITIVE_VALUE_PATTERNS: Array<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]'],
  [/ll_(?:session|refresh)=[^;\s]+/gi, 'll_cookie=[REDACTED]'],
  [/\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|gsk_[A-Za-z0-9_-]{12,})\b/g, '[REDACTED_KEY]'],
];

export function redactString(input: string): string {
  let out = input;
  for (const [re, replacement] of SENSITIVE_VALUE_PATTERNS) {
    out = out.replace(re, replacement);
  }
  return out;
}

export function redactObject(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return value.map((v) => redactObject(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? '[REDACTED]' : redactObject(v, depth + 1);
    }
    return out;
  }
  return value;
}

@Injectable()
export class StructuredLogger implements LoggerService {
  private write(level: string, message: unknown, context?: string | LogContext): void {
    const rawMsg = typeof message === 'string' ? message : JSON.stringify(redactObject(message));
    const entry: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      service: 'ledgerlight-backend',
      message: redactString(rawMsg),
    };
    if (typeof context === 'string') {
      entry.context = context;
    } else if (context && typeof context === 'object') {
      Object.assign(entry, redactObject(context) as Record<string, unknown>);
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
