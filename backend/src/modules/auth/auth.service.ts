import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../../database/database.service';
import {
  hashPassword,
  signSessionToken,
  UserRole,
  verifyPassword,
  verifySessionToken,
} from './auth.crypto';

const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
  isSystem?: boolean;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
  ) {}

  private get secret(): string | undefined {
    return this.config.get<string>('authSecret');
  }

  getAuthMode(): 'optional' | 'required' {
    const raw = (this.config.get<string>('authMode') || process.env.AUTH_MODE || 'optional')
      .trim()
      .toLowerCase();
    return raw === 'required' ? 'required' : 'optional';
  }

  async register(emailRaw: string, password: string, requestedRole?: UserRole) {
    const email = (emailRaw || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException({ code: 'INVALID_EMAIL', message: 'A valid email address is required.' });
    }
    if (!password || password.length < 8) {
      throw new BadRequestException({
        code: 'WEAK_PASSWORD',
        message: 'Password must be at least 8 characters long.',
      });
    }

    const existing = await this.db.query<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1',
      [email],
    );
    if (existing.rowCount && existing.rowCount > 0) {
      throw new ConflictException({ code: 'EMAIL_EXISTS', message: 'An account with this email already exists.' });
    }

    // First non-system registered user becomes admin; subsequent public signups default to reviewer
    const realUsers = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users WHERE email <> 'system@ledgerlight.local'`,
    );
    const isFirstUser = Number(realUsers.rows[0]?.count || '0') === 0;
    const role: UserRole = isFirstUser ? 'admin' : requestedRole && requestedRole !== 'admin' ? requestedRole : 'reviewer';

    const pwHash = hashPassword(password);
    const inserted = await this.db.query<{ id: string; email: string; role: UserRole }>(
      `INSERT INTO users (email, password_hash, role, is_active)
       VALUES ($1, $2, $3, TRUE)
       RETURNING id, email, role`,
      [email, pwHash, role],
    );
    const user = inserted.rows[0];
    return this.issueTokens(user);
  }

  async login(emailRaw: string, password: string) {
    const email = (emailRaw || '').trim().toLowerCase();
    if (!email || !password) {
      throw new BadRequestException({ code: 'INVALID_CREDENTIALS', message: 'Email and password are required.' });
    }

    const res = await this.db.query<{
      id: string;
      email: string;
      password_hash: string;
      role: UserRole;
      is_active: boolean;
      failed_login_attempts: number;
      locked_until: string | null;
    }>(
      `SELECT id, email, password_hash, role, COALESCE(is_active, TRUE) AS is_active,
              COALESCE(failed_login_attempts, 0) AS failed_login_attempts, locked_until
       FROM users WHERE LOWER(email) = $1 LIMIT 1`,
      [email],
    );

    if (!res.rowCount || res.rowCount === 0) {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' });
    }

    const row = res.rows[0];
    if (!row.is_active) {
      throw new ForbiddenException({ code: 'ACCOUNT_DISABLED', message: 'Account is disabled.' });
    }
    if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: 'Too many failed login attempts. Try again later.',
      });
    }

    if (!verifyPassword(password, row.password_hash)) {
      const nextAttempts = row.failed_login_attempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      await this.db.query(
        `UPDATE users
         SET failed_login_attempts = $2,
             locked_until = CASE WHEN $3 THEN NOW() + ($4 || ' minutes')::interval ELSE locked_until END
         WHERE id = $1`,
        [row.id, nextAttempts, shouldLock, String(LOCKOUT_MINUTES)],
      );
      throw new UnauthorizedException({
        code: shouldLock ? 'ACCOUNT_LOCKED' : 'INVALID_CREDENTIALS',
        message: shouldLock
          ? `Account locked for ${LOCKOUT_MINUTES} minutes after ${MAX_FAILED_ATTEMPTS} failed attempts.`
          : 'Invalid email or password.',
      });
    }

    await this.db.query(
      'UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1',
      [row.id],
    );

    return this.issueTokens({ id: row.id, email: row.email, role: row.role });
  }

  refresh(refreshToken: string) {
    const payload = verifySessionToken(refreshToken, 'refresh', this.secret);
    if (!payload) {
      throw new UnauthorizedException({ code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token is invalid or expired.' });
    }
    return this.issueTokens({ id: payload.sub, email: payload.email, role: payload.role });
  }

  verifyAccess(token: string): AuthenticatedUser | null {
    const payload = verifySessionToken(token, 'access', this.secret);
    if (!payload) return null;
    return { id: payload.sub, email: payload.email, role: payload.role };
  }

  private issueTokens(user: { id: string; email: string; role: UserRole }) {
    const accessToken = signSessionToken(
      { sub: user.id, email: user.email, role: user.role, typ: 'access' },
      ACCESS_TTL_SECONDS,
      this.secret,
    );
    const refreshToken = signSessionToken(
      { sub: user.id, email: user.email, role: user.role, typ: 'refresh' },
      REFRESH_TTL_SECONDS,
      this.secret,
    );
    return {
      user,
      accessToken,
      refreshToken,
      expiresIn: ACCESS_TTL_SECONDS,
      authMode: this.getAuthMode(),
    };
  }
}
