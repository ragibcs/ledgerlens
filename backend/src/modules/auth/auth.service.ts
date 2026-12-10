import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { DatabaseService } from '../../database/database.service';
import { ChangePasswordDto, LoginDto, RegisterDto } from './auth.dto';

// Pre-computed dummy hash for constant-time comparison when account does not exist (LL-S03)
const DUMMY_BCRYPT_HASH = '$2a$12$KIXQ1V2W3X4Y5Z6A7B8C9u8M4j6H5k3L2m1N0p9Q8r7S6t5U4v3W2';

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

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
  ) {}

  async login(dto: LoginDto) {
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
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' });
    }

    const token = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
      role: user.role,
      fullName: user.full_name,
      ver: user.token_version ?? 1,
      mustChangePassword: Boolean(user.must_change_password),
    });

    return {
      accessToken: token,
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
    const token = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
      role: user.role,
      fullName: user.full_name,
      ver: user.token_version ?? 1,
      mustChangePassword: Boolean(user.must_change_password),
    });
    return {
      accessToken: token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
      },
    };
  }
}
