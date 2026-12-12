import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SYSTEM_USER_EMAIL, SYSTEM_USER_ID } from '../../common/system-user';
import { parseCookieHeader, UserRole } from './auth.crypto';
import { AuthenticatedUser, AuthService } from './auth.service';

export const ROLES_KEY = 'll_roles';
export const PUBLIC_KEY = 'll_public';

export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
export const Public = () => SetMetadata(PUBLIC_KEY, true);

export interface RequestWithUser {
  headers: Record<string, string | string[] | undefined>;
  user?: AuthenticatedUser;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const req = context.switchToHttp().getRequest<RequestWithUser>();

    // Extract token from httpOnly cookie or Authorization: Bearer <token>
    const authHeader = typeof req.headers?.authorization === 'string' ? req.headers.authorization : '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookies = parseCookieHeader(
      typeof req.headers?.cookie === 'string' ? req.headers.cookie : undefined,
    );
    const token = bearer || cookies.ll_access || '';

    const verified = token ? this.authService.verifyAccess(token) : null;
    if (verified) {
      req.user = verified;
    } else if (isPublic) {
      return true;
    } else if (this.authService.getAuthMode() === 'optional') {
      // Backward-compatible single-workspace mode
      req.user = {
        id: SYSTEM_USER_ID,
        email: SYSTEM_USER_EMAIL,
        role: 'admin',
        isSystem: true,
      };
    } else {
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Authentication is required to access this resource.',
      });
    }

    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiredRoles && requiredRoles.length > 0 && req.user) {
      if (!requiredRoles.includes(req.user.role)) {
        throw new ForbiddenException({
          code: 'INSUFFICIENT_ROLE',
          message: `Requires one of roles: ${requiredRoles.join(', ')}.`,
        });
      }
    }

    return true;
  }
}
