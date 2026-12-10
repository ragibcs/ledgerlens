import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from '../src/modules/auth/auth.guards';
import { AuthController } from '../src/modules/auth/auth.controller';

describe('LL-N05 Forced password change API guard', () => {
  const makeContext = (url: string, user: Record<string, unknown>, handler: Function = () => {}) =>
    ({
      getHandler: () => handler,
      getClass: () => AuthController,
      switchToHttp: () => ({
        getRequest: () => ({
          url,
          path: url,
          originalUrl: url,
          user,
        }),
      }),
    }) as unknown as ExecutionContext;

  it('blocks POST /api/v1/documents with 403 PASSWORD_CHANGE_REQUIRED when mustChangePassword is true', () => {
    const guard = new JwtAuthGuard(new Reflector());
    const ctx = makeContext('/api/v1/documents', {
      id: 'u1',
      role: 'admin',
      mustChangePassword: true,
    });
    expect(() =>
      guard.handleRequest(null, { id: 'u1', role: 'admin', mustChangePassword: true }, null, ctx),
    ).toThrow(ForbiddenException);
    try {
      guard.handleRequest(null, { id: 'u1', role: 'admin', mustChangePassword: true }, null, ctx);
    } catch (err) {
      const resp = (err as ForbiddenException).getResponse() as { code?: string };
      expect(resp.code).toBe('PASSWORD_CHANGE_REQUIRED');
    }
  });

  it.each(['/api/v1/auth/me', '/api/v1/auth/change-password', '/api/v1/auth/logout'])(
    'allows %s while mustChangePassword is true',
    (allowedPath) => {
      const guard = new JwtAuthGuard(new Reflector());
      const user = { id: 'u1', role: 'admin', mustChangePassword: true };
      const ctx = makeContext(allowedPath, user);
      const result = guard.handleRequest(null, user, null, ctx);
      expect(result).toEqual(user);
    },
  );

  it('allows POST /api/v1/documents once mustChangePassword is false', () => {
    const guard = new JwtAuthGuard(new Reflector());
    const user = { id: 'u1', role: 'admin', mustChangePassword: false };
    const ctx = makeContext('/api/v1/documents', user);
    const result = guard.handleRequest(null, user, null, ctx);
    expect(result).toEqual(user);
  });
});
