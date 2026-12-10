import { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function extractOrigin(headerVal: string | undefined): string | null {
  if (!headerVal) return null;
  try {
    return new URL(headerVal).origin.toLowerCase();
  } catch {
    return null;
  }
}

export function createCsrfOriginMiddleware(allowedOrigins: string[]) {
  const normalizedAllowed = new Set(
    allowedOrigins
      .map((o) => extractOrigin(o) || o.trim().toLowerCase().replace(/\/+$/, ''))
      .filter(Boolean),
  );

  return (req: Request & { requestId?: string }, res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const hasSessionCookie =
      Boolean(req.cookies?.ll_session || req.cookies?.ll_refresh) ||
      /(?:^|;\s*)ll_(?:session|refresh)=/.test(req.headers.cookie || '');

    const rawOrigin = req.headers.origin as string | undefined;
    const rawReferer = req.headers.referer as string | undefined;
    const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();

    // Always block explicit cross-site fetches carrying session cookies
    if (hasSessionCookie && secFetchSite === 'cross-site') {
      res.status(403).json({
        error: {
          code: 'CSRF_ORIGIN_MISMATCH',
          message: 'Cross-site write request rejected.',
          requestId: req.requestId || 'unknown',
          details: {},
        },
      });
      return;
    }

    const requestOrigin = extractOrigin(rawOrigin) || extractOrigin(rawReferer);
    if (requestOrigin) {
      const host = req.headers.host;
      const sameOriginHttp = host ? `http://${host}`.toLowerCase() : null;
      const sameOriginHttps = host ? `https://${host}`.toLowerCase() : null;
      const isAllowed =
        normalizedAllowed.has(requestOrigin) ||
        requestOrigin === sameOriginHttp ||
        requestOrigin === sameOriginHttps;

      if (!isAllowed) {
        res.status(403).json({
          error: {
            code: 'CSRF_ORIGIN_MISMATCH',
            message: 'Origin is not permitted for state-changing requests.',
            requestId: req.requestId || 'unknown',
            details: { origin: requestOrigin },
          },
        });
        return;
      }
    }

    next();
  };
}
