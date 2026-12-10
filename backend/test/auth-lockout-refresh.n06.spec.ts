import { HttpException, HttpStatus, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { AuthService } from '../src/modules/auth/auth.service';
import { AuthController } from '../src/modules/auth/auth.controller';

describe('LL-N06 Progressive login lockout, 15m access token & rotating refresh token', () => {
  const jwt = new JwtService({ secret: 'test-secret-at-least-32-chars-long-0000' });

  it('locks out after 5 consecutive bad logins with 429 and Retry-After header', async () => {
    const hash = await bcrypt.hash('CorrectPass123!', 4);
    const db = {
      query: jest.fn().mockResolvedValue({
        rows: [
          {
            id: 'u-lock',
            email: 'admin@ledgerlight.local',
            password_hash: hash,
            full_name: 'Admin',
            role: 'admin',
            is_active: true,
            token_version: 1,
          },
        ],
      }),
    } as any;
    const svc = new AuthService(db, jwt);
    const ctrl = new AuthController(svc, { get: () => 'development' } as any);

    const headers: Record<string, string> = {};
    const mockRes: any = {
      cookie: jest.fn(),
      setHeader: (k: string, v: string) => {
        headers[k] = v;
      },
    };
    const mockReq: any = { ip: '10.0.0.5', headers: {} };

    // 5 failed logins -> 401
    for (let i = 0; i < 5; i++) {
      await expect(
        ctrl.login({ email: 'admin@ledgerlight.local', password: 'WrongPassword!' }, mockReq, mockRes),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    }

    // 6th attempt -> 429 Too Many Requests + Retry-After header
    try {
      await ctrl.login({ email: 'admin@ledgerlight.local', password: 'WrongPassword!' }, mockReq, mockRes);
      fail('Expected 429 HttpException');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect(Number(headers['Retry-After'])).toBeGreaterThanOrEqual(60);
    }
  });

  it('rotates refresh token on POST /auth/refresh and rejects replay of old token with 401 TOKEN_REVOKED', async () => {
    const hash = await bcrypt.hash('CorrectPass123!', 4);
    let currentVersion = 1;
    const db = {
      query: jest.fn().mockImplementation(async (sql: string) => {
        if (sql.includes('UPDATE users SET token_version = token_version + 1')) {
          currentVersion += 1;
          return { rows: [{ token_version: currentVersion }] };
        }
        return {
          rows: [
            {
              id: 'u-rot',
              email: 'rev@ledgerlight.local',
              password_hash: hash,
              full_name: 'Reviewer',
              role: 'reviewer',
              is_active: true,
              must_change_password: false,
              token_version: currentVersion,
            },
          ],
        };
      }),
    } as any;

    const svc = new AuthService(db, jwt);
    const loginRes = await svc.login({ email: 'rev@ledgerlight.local', password: 'CorrectPass123!' }, '127.0.0.1');
    expect(loginRes.accessToken).toBeTruthy();
    expect(loginRes.refreshToken).toBeTruthy();

    // Verify access token exp is <= 15 minutes
    const decodedAccess = jwt.decode(loginRes.accessToken) as { iat: number; exp: number };
    expect(decodedAccess.exp - decodedAccess.iat).toBeLessThanOrEqual(900);

    // Rotate refresh token once -> succeeds and increments token_version to 2
    const rotated = await svc.refresh(loginRes.refreshToken);
    expect(rotated.accessToken).toBeTruthy();
    expect(rotated.refreshToken).not.toBe(loginRes.refreshToken);
    expect(currentVersion).toBe(2);

    // Replaying the old (version 1) refresh token MUST fail with 401 TOKEN_REVOKED
    try {
      await svc.refresh(loginRes.refreshToken);
      fail('Expected UnauthorizedException on refresh token replay');
    } catch (err) {
      expect(err).toBeInstanceOf(UnauthorizedException);
      expect(((err as UnauthorizedException).getResponse() as any).code).toBe('TOKEN_REVOKED');
    }
  });
});
