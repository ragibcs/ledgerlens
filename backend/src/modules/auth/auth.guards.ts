import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

export const ALLOW_PASSWORD_CHANGE_KEY = 'allow_password_change_required';
export const AllowPasswordChangeRequired = () => SetMetadata(ALLOW_PASSWORD_CHANGE_KEY, true);

const ALLOWED_WHEN_PASSWORD_CHANGE_REQUIRED = [
  /\/auth\/me\/?$/,
  /\/auth\/change-password\/?$/,
  /\/auth\/logout\/?$/,
];

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(@Optional() private readonly reflector?: Reflector) {
    super();
  }

  override handleRequest<TUser = Record<string, unknown>>(
    err: unknown,
    user: TUser,
    info: unknown,
    context: ExecutionContext,
  ): TUser {
    const resolved = super.handleRequest(err, user, info, context) as Record<string, unknown> | undefined;
    if (!resolved) {
      throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Authentication required.' });
    }
    if (resolved.mustChangePassword === true) {
      const allowedByMeta = this.reflector?.getAllAndOverride<boolean>(ALLOW_PASSWORD_CHANGE_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
      const req = context.switchToHttp().getRequest<{ path?: string; url?: string; originalUrl?: string }>();
      const rawPath = (req?.path || req?.originalUrl || req?.url || '').split('?')[0];
      const allowedByPath = ALLOWED_WHEN_PASSWORD_CHANGE_REQUIRED.some((re) => re.test(rawPath));
      if (!allowedByMeta && !allowedByPath) {
        throw new ForbiddenException({
          code: 'PASSWORD_CHANGE_REQUIRED',
          message: 'Password change is required before accessing this resource.',
        });
      }
    }
    return resolved as TUser;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) {
      return true;
    }
    const request = context.switchToHttp().getRequest();
    const user = request.user as { role?: string } | undefined;
    return Boolean(user?.role && required.includes(user.role));
  }
}
