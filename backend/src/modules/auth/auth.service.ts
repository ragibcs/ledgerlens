import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  OnModuleDestroy,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import Redis from 'ioredis';
import { DatabaseService } from '../../database/database.service';
import { ChangePasswordDto, LoginDto, RegisterDto } from './auth.dto';

// Pre-computed dummy hash for constant-time comparison when account does not exist (LL-S03)
const DUMMY_BCRYPT_HASH = '$2a$12$KIXQ1V2W3X4Y5Z6A7B8C9u8M4j6H5k3L2m1N0p9Q8r7S6t5U4v3W2';
const LOCKOUT_THRESHOLD = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  role: string;
  must_change_password?: boolean;
  is_active?: boolean;
  token_version?: number;
}

interface LockoutRecord {
  failures: number;
  lockedUntil: number;
  expiresAt: number;
}

function progressiveLockoutSeconds(failures: number): number {
  if (failures < LOCKOUT_THRESHOLD) return 0;
  const over = failures - LOCKOUT_THRESHOLD;
  if (over === 0) return 60;
  if (over === 1) return 120;
  if (over === 2) return 300;
  return 900;
}

@Injectable()
export class AuthService implements OnModuleDestroy {
  private readonly memoryLockouts = new Map<string, LockoutRecord>();
  private redis: Redis | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    @Optional() private readonly config?: ConfigService,
  ) {
    if (process.env.DISABLE_WORKERS !== 'true' && process.env.SKIP_DB_INIT !== 'true' && config?.get<string>('redisHost')) {
      try {
        this.redis = new Redis({
          host: config.get<string>('redisHost') || 'localhost',
          port: config.get<number>('redisPort') || 6379,
          password: config.get<string>('redisPassword') || undefined,
          lazyConnect: true,
          maxRetriesPerRequest: 1,
        });
        this.redis.on('error', () => {
          // Graceful fallback to in-memory lockout map if Redis is unreachable
        });
      } catch {
        this.redis = null;
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => {});
    }
  }

  private lockoutKey(email: string, ip: string): string {
    return `ll:lockout:${email.trim().toLowerCase()}:${(ip || 'unknown').trim()}`;
  }

  private async checkLockout(email: string, ip: string): Promise<void> {
    const key = this.lockoutKey(email, ip);
    const now = Date.now();

    if (this.redis && this.redis.status === 'ready') {
      try {
        const raw = await this.redis.get(key);
        if (raw) {
          const rec = JSON.parse(raw) as LockoutRecord;
          if (rec.lockedUntil > now) {
            const retryAfter = Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000));
            throw new HttpException(
              {
                code: 'TOO_MANY_ATTEMPTS',
                message: 'Too many failed login attempts. Please try again later.',
                retryAfterSeconds: retryAfter,
              },
              HttpStatus.TOO_MANY_REQUESTS,
            );
          }
        }
        return;
      } catch (err) {
        if (err instanceof HttpException) throw err;
      }
    }

    const rec = this.memoryLockouts.get(key);
    if (rec && rec.expiresAt > now && rec.lockedUntil > now) {
      const retryAfter = Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000));
      throw new HttpException(
        {
          code: 'TOO_MANY_ATTEMPTS',
          message: 'Too many failed login attempts. Please try again later.',
          retryAfterSeconds: retryAfter,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async recordFailedLogin(email: string, ip: string): Promise<void> {
    const key = this.lockoutKey(email, ip);
    const now = Date.now();
    let rec: LockoutRecord = { failures: 0, lockedUntil: 0, expiresAt: now + LOCKOUT_WINDOW_MS };

    if (this.redis && this.redis.status === 'ready') {
      try {
        const raw = await this.redis.get(key);
        if (raw) rec = JSON.parse(raw) as LockoutRecord;
      } catch {
        // fallback to memory
      }
    } else {
      const existing = this.memoryLockouts.get(key);
      if (existing && existing.expiresAt > now) rec = existing;
    }

    rec.failures += 1;
    rec.expiresAt = now + LOCKOUT_WINDOW_MS;
    const lockSecs = progressiveLockoutSeconds(rec.failures);
    if (lockSecs > 0) {
      rec.lockedUntil = now + lockSecs * 1000;
    }

    this.memoryLockouts.set(key, rec);
    if (this.redis && this.redis.status === 'ready') {
      await this.redis.set(key, JSON.stringify(rec), 'PX', LOCKOUT_WINDOW_MS).catch(() => {});
    }
  }

  private async clearFailedLogins(email: string, ip: string): Promise<void> {
    const key = this.lockoutKey(email, ip);
    this.memoryLockouts.delete(key);
    if (this.redis && this.redis.status === 'ready') {
      await this.redis.del(key).catch(() => {});
    }
  }

  private async issueTokenPair(user: {
    id: string;
    email: string;
    role: string;
    fullName: string;
    tokenVersion: number;
    mustChangePassword: boolean;
  }) {
    const accessToken = await this.jwt.signAsync(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
        fullName: user.fullName,
        ver: user.tokenVersion,
        mustChangePassword: user.mustChangePassword,
      },
      { expiresIn: '15m' },
    );
    const refreshToken = await this.jwt.signAsync(
      {
        sub: user.id,
        type: 'refresh',
        ver: user.tokenVersion,
        jti: crypto.randomUUID(),
      },
      { expiresIn: '7d' },
    );
    return { accessToken, refreshToken };
  }

  async login(dto: LoginDto, clientIp = 'unknown') {
    await this.checkLockout(dto.email, clientIp);

    const res = await this.db.query<UserRow>(
      `SELECT id, email, password_hash, full_name, role, must_change_password, is_active, token_version
       FROM users WHERE LOWER(email) = LOWER($1)`,
      [dto.email],
    );
    const user = res.rows[0];
    // Constant-time password compare even when email is missing to prevent account enumeration
    const hashToCompare = user?.password_hash || DUMMY_BCRYPT_HASH;
    const ok = await bcrypt.compare(dto.password, hashToCompare);

    if (!user || !ok || user.is_active === false) {
      await this.recordFailedLogin(dto.email, clientIp);
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' });
    }

    await this.clearFailedLogins(dto.email, clientIp);

    const tokens = await this.issueTokenPair({
      id: user.id,
      email: user.email,
      role: user.role,
      fullName: user.full_name,
      tokenVersion: user.token_version ?? 1,
      mustChangePassword: Boolean(user.must_change_password),
    });

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        mustChangePassword: Boolean(user.must_change_password),
      },
    };
  }

  async refresh(refreshToken: string | undefined) {
    if (!refreshToken) {
      throw new UnauthorizedException({ code: 'REFRESH_REQUIRED', message: 'Refresh token is required.' });
    }

    let payload: { sub?: string; type?: string; ver?: number };
    try {
      payload = await this.jwt.verifyAsync(refreshToken);
    } catch {
      throw new UnauthorizedException({ code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token is invalid or expired.' });
    }

    if (payload.type !== 'refresh' || !payload.sub) {
      throw new UnauthorizedException({ code: 'INVALID_REFRESH_TOKEN', message: 'Invalid refresh token type.' });
    }

    const res = await this.db.query<UserRow>(
      `SELECT id, email, full_name, role, must_change_password, is_active, token_version
       FROM users WHERE id = $1`,
      [payload.sub],
    );
    const user = res.rows[0];
    if (!user || user.is_active === false) {
      throw new UnauthorizedException({ code: 'ACCOUNT_DISABLED', message: 'Session is no longer active.' });
    }
    if (payload.ver !== (user.token_version ?? 1)) {
      throw new UnauthorizedException({
        code: 'TOKEN_REVOKED',
        message: 'Refresh token has been revoked or already rotated. Please sign in again.',
      });
    }

    // Rotate token_version so any replay of the old refresh token is immediately rejected
    const rotated = await this.db.query<{ token_version: number }>(
      `UPDATE users SET token_version = token_version + 1, updated_at = NOW()
       WHERE id = $1 RETURNING token_version`,
      [user.id],
    );
    const nextVersion = rotated.rows[0]?.token_version ?? (user.token_version ?? 1) + 1;

    const tokens = await this.issueTokenPair({
      id: user.id,
      email: user.email,
      role: user.role,
      fullName: user.full_name,
      tokenVersion: nextVersion,
      mustChangePassword: Boolean(user.must_change_password),
    });

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        mustChangePassword: Boolean(user.must_change_password),
      },
    };
  }

  async logout(userId: string) {
    await this.db.query(
      'UPDATE users SET token_version = token_version + 1, updated_at = NOW() WHERE id = $1',
      [userId],
    );
    return { loggedOut: true };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException({
        code: 'SAME_PASSWORD',
        message: 'New password must differ from current password.',
      });
    }
    const res = await this.db.query<UserRow>('SELECT id, password_hash FROM users WHERE id = $1', [userId]);
    const user = res.rows[0];
    if (!user) {
      throw new UnauthorizedException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }
    const ok = await bcrypt.compare(dto.currentPassword, user.password_hash);
    if (!ok) {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Current password is incorrect.' });
    }
    const newHash = await bcrypt.hash(dto.newPassword, 12);
    await this.db.query(
      `UPDATE users
       SET password_hash = $2, must_change_password = FALSE, token_version = token_version + 1, updated_at = NOW()
       WHERE id = $1`,
      [userId, newHash],
    );
    return { changed: true };
  }

  async register(dto: RegisterDto) {
    const existing = await this.db.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [dto.email]);
    if ((existing.rowCount || 0) > 0) {
      throw new ConflictException({ code: 'EMAIL_EXISTS', message: 'An account with this email already exists.' });
    }
    const hash = await bcrypt.hash(dto.password, 12);
    const res = await this.db.query<UserRow>(
      `INSERT INTO users (email, password_hash, full_name, role, is_active, token_version)
       VALUES ($1, $2, $3, 'reviewer', TRUE, 1)
       RETURNING id, email, full_name, role, token_version`,
      [dto.email, hash, dto.fullName],
    );
    const user = res.rows[0];
    const tokens = await this.issueTokenPair({
      id: user.id,
      email: user.email,
      role: user.role,
      fullName: user.full_name,
      tokenVersion: user.token_version ?? 1,
      mustChangePassword: false,
    });
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        mustChangePassword: false,
      },
    };
  }
}
