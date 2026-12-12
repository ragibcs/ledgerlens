import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import {
  hashPassword,
  parseCookieHeader,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from '../src/modules/auth/auth.crypto';
import { AuthGuard, RequestWithUser } from '../src/modules/auth/auth.guard';
import { AuthService } from '../src/modules/auth/auth.service';
import { DatabaseService } from '../src/database/database.service';

describe('Auth & RBAC Security (V2.0)', () => {
  it('hashes passwords with random scrypt salts and verifies timing-safely', () => {
    const h1 = hashPassword('Str0ng!Pass#2026');
    const h2 = hashPassword('Str0ng!Pass#2026');
    expect(h1).not.toEqual(h2);
    expect(h1.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('Str0ng!Pass#2026', h1)).toBe(true);
    expect(verifyPassword('WrongPassword', h1)).toBe(false);
    expect(verifyPassword('Str0ng!Pass#2026', 'malformed')).toBe(false);
  });

  it('signs and verifies HMAC-SHA256 tokens and rejects tampered or wrong-type tokens', () => {
    const secret = 'test-auth-secret-32-chars-minimum';
    const access = signSessionToken(
      { sub: 'u-1', email: 'ragib@example.com', role: 'admin', typ: 'access' },
      300,
      secret,
    );
    const decoded = verifySessionToken(access, 'access', secret);
    expect(decoded?.sub).toBe('u-1');
    expect(decoded?.role).toBe('admin');

    // Wrong token type rejected
    expect(verifySessionToken(access, 'refresh', secret)).toBeNull();
    // Tampered payload rejected
    const parts = access.split('.');
    const tampered = `${parts[0]}.${parts[1]}x.${parts[2]}`;
    expect(verifySessionToken(tampered, 'access', secret)).toBeNull();
    // Expired token rejected
    const expired = signSessionToken(
      { sub: 'u-1', email: 'ragib@example.com', role: 'admin', typ: 'access' },
      -5,
      secret,
    );
    expect(verifySessionToken(expired, 'access', secret)).toBeNull();
  });

  it('parses cookie headers safely', () => {
    const parsed = parseCookieHeader('foo=bar; ll_access=abc.def.ghi; theme=dark');
    expect(parsed.ll_access).toBe('abc.def.ghi');
    expect(parsed.theme).toBe('dark');
  });

  it('locks account after 5 failed login attempts', async () => {
    const updates: unknown[][] = [];
    const pwHash = hashPassword('CorrectPass123!');
    const mockDb = {
      query: jest.fn().mockImplementation(async (sql: string, params?: unknown[]) => {
        if (sql.includes('SELECT id, email')) {
          return {
            rowCount: 1,
            rows: [
              {
                id: 'user-1',
                email: 'user@example.com',
                password_hash: pwHash,
                role: 'reviewer',
                is_active: true,
                failed_login_attempts: 4,
                locked_until: null,
              },
            ],
          };
        }
        updates.push(params || []);
        return { rowCount: 1, rows: [] };
      }),
    } as unknown as DatabaseService;

    const cfg = new ConfigService({ authMode: 'required', authSecret: 'unit-test-secret' });
    const svc = new AuthService(mockDb, cfg);

    await expect(svc.login('user@example.com', 'WrongPass')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(updates.length).toBe(1);
    expect(updates[0][1]).toBe(5);
    expect(updates[0][2]).toBe(true); // shouldLock = true
  });

  it('enforces AUTH_MODE=required (401) and RBAC roles (403) while preserving AUTH_MODE=optional compatibility', () => {
    const mockDb = {} as DatabaseService;
    const makeCtx = (req: RequestWithUser) =>
      ({
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({ getRequest: () => req }),
      }) as never;

    // 1. Optional mode falls back to system actor for backward compatibility
    const optSvc = new AuthService(mockDb, new ConfigService({ authMode: 'optional', authSecret: 's1' }));
    const optReflector = { getAllAndOverride: jest.fn().mockReturnValue(undefined) } as unknown as Reflector;
    const optGuard = new AuthGuard(optSvc, optReflector);
    const req1: RequestWithUser = { headers: {} };
    expect(optGuard.canActivate(makeCtx(req1))).toBe(true);
    expect(req1.user?.isSystem).toBe(true);

    // 2. Required mode rejects unauthenticated request with 401
    const reqSvc = new AuthService(mockDb, new ConfigService({ authMode: 'required', authSecret: 's1' }));
    const reqGuard = new AuthGuard(reqSvc, optReflector);
    expect(() => reqGuard.canActivate(makeCtx({ headers: {} }))).toThrow(UnauthorizedException);

    // 3. Required mode with viewer token fails admin-only role check with 403
    const viewerToken = signSessionToken(
      { sub: 'v-1', email: 'viewer@example.com', role: 'viewer', typ: 'access' },
      300,
      's1',
    );
    const roleReflector = {
      getAllAndOverride: jest.fn().mockImplementation((key: string) =>
        key === 'll_roles' ? ['admin'] : false,
      ),
    } as unknown as Reflector;
    const roleGuard = new AuthGuard(reqSvc, roleReflector);
    const reqViewer: RequestWithUser = { headers: { authorization: `Bearer ${viewerToken}` } };
    expect(() => roleGuard.canActivate(makeCtx(reqViewer))).toThrow(ForbiddenException);

    // 4. Admin token passes admin role check
    const adminToken = signSessionToken(
      { sub: 'a-1', email: 'admin@example.com', role: 'admin', typ: 'access' },
      300,
      's1',
    );
    const reqAdmin: RequestWithUser = { headers: { cookie: `ll_access=${adminToken}` } };
    expect(roleGuard.canActivate(makeCtx(reqAdmin))).toBe(true);
    expect(reqAdmin.user?.role).toBe('admin');
  });
});
