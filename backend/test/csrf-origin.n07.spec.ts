import { createCsrfOriginMiddleware } from '../src/common/middleware/csrf-origin.middleware';

describe('LL-N07 CSRF / Origin enforcement on cookie-authenticated writes', () => {
  const middleware = createCsrfOriginMiddleware(['http://localhost:3000', 'https://app.ledgerlight.io']);

  const run = (method: string, headers: Record<string, string>, cookies: Record<string, string> = {}) => {
    let statusCode = 200;
    let body: any = null;
    let calledNext = false;
    const req: any = { method, headers, cookies, requestId: 'req-csrf-1' };
    const res: any = {
      status: (c: number) => {
        statusCode = c;
        return res;
      },
      json: (b: any) => {
        body = b;
        return res;
      },
    };
    middleware(req, res, () => {
      calledNext = true;
    });
    return { statusCode, body, calledNext };
  };

  it('rejects foreign-origin POST with cookie with 403 CSRF_ORIGIN_MISMATCH', () => {
    const res = run('POST', { origin: 'http://evil.example', host: 'localhost:4000' }, { ll_session: 'jwt' });
    expect(res.calledNext).toBe(false);
    expect(res.statusCode).toBe(403);
    expect(res.body?.error?.code).toBe('CSRF_ORIGIN_MISMATCH');
  });

  it('rejects foreign Referer PATCH with cookie with 403', () => {
    const res = run('PATCH', { referer: 'https://evil.example/attack', host: 'localhost:4000' }, { ll_session: 'jwt' });
    expect(res.calledNext).toBe(false);
    expect(res.statusCode).toBe(403);
  });

  it('rejects cross-site Sec-Fetch-Site DELETE with session cookie', () => {
    const res = run('DELETE', { 'sec-fetch-site': 'cross-site', host: 'localhost:4000' }, { ll_session: 'jwt' });
    expect(res.calledNext).toBe(false);
    expect(res.statusCode).toBe(403);
  });

  it('allows POST from configured CORS origin', () => {
    const res = run('POST', { origin: 'http://localhost:3000', host: 'localhost:4000' }, { ll_session: 'jwt' });
    expect(res.calledNext).toBe(true);
  });

  it('allows safe GET requests regardless of Origin', () => {
    const res = run('GET', { origin: 'http://evil.example', host: 'localhost:4000' }, { ll_session: 'jwt' });
    expect(res.calledNext).toBe(true);
  });
});
