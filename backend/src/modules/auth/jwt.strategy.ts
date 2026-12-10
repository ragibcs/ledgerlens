import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { DatabaseService } from '../../database/database.service';

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  fullName: string;
  ver?: number;
  mustChangePassword?: boolean;
}

function extractFromCookie(req: Request): string | null {
  return req?.cookies?.ll_session || null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly db: DatabaseService,
  ) {
    super({
      // LL-S01: Never accept ?token= in URLs; accept httpOnly cookie or Authorization header only
      jwtFromRequest: ExtractJwt.fromExtractors([
        extractFromCookie,
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('jwtSecret') || 'dev-only-change-in-production-32chars-minimum',
    });
  }

  async validate(payload: JwtPayload) {
    // LL-S03: Re-check active status & token_version against DB so logout/disable takes effect immediately
    if (process.env.SKIP_DB_INIT !== 'true') {
      const res = await this.db.query<{
        role: string;
        is_active: boolean;
        token_version: number;
        must_change_password: boolean;
      }>('SELECT role, is_active, token_version, must_change_password FROM users WHERE id = $1', [
        payload.sub,
      ]);
      const user = res.rows[0];
      if (!user || !user.is_active) {
        throw new UnauthorizedException({ code: 'ACCOUNT_DISABLED', message: 'Session is no longer active.' });
      }
      if (payload.ver !== undefined && user.token_version !== payload.ver) {
        throw new UnauthorizedException({ code: 'TOKEN_REVOKED', message: 'Session has been revoked. Please sign in again.' });
      }
      return {
        id: payload.sub,
        email: payload.email,
        role: user.role,
        fullName: payload.fullName,
        mustChangePassword: Boolean(user.must_change_password),
      };
    }

    return {
      id: payload.sub,
      email: payload.email,
      role: payload.role,
      fullName: payload.fullName,
      mustChangePassword: Boolean(payload.mustChangePassword),
    };
  }
}
