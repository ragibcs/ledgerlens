import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { ChangePasswordDto, LoginDto, RegisterDto } from './auth.dto';
import { AllowPasswordChangeRequired, JwtAuthGuard, Roles, RolesGuard } from './auth.guards';
import { AuthService } from './auth.service';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  private setSessionCookies(res: Response, accessToken: string, refreshToken?: string): void {
    const isProd = this.config.get<string>('nodeEnv') === 'production';
    const sameSite = isProd ? 'strict' : 'lax';
    res.cookie('ll_session', accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite,
      path: '/',
      maxAge: 15 * 60 * 1000, // 15 minutes (LL-N06)
    });
    if (refreshToken) {
      res.cookie('ll_refresh', refreshToken, {
        httpOnly: true,
        secure: isProd,
        sameSite,
        path: '/api/v1/auth/refresh',
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days rotating refresh token
      });
    }
  }

  @Post('login')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      const clientIp = req.ip || (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || 'unknown';
      const result = await this.authService.login(dto, clientIp);
      this.setSessionCookies(res, result.accessToken, result.refreshToken);
      return { user: result.user };
    } catch (err) {
      if (err instanceof HttpException && err.getStatus() === HttpStatus.TOO_MANY_REQUESTS) {
        const body = err.getResponse() as { retryAfterSeconds?: number };
        if (body?.retryAfterSeconds) {
          res.setHeader('Retry-After', String(body.retryAfterSeconds));
        }
      }
      throw err;
    }
  }

  @Post('refresh')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const refreshToken = req.cookies?.ll_refresh as string | undefined;
    const result = await this.authService.refresh(refreshToken);
    this.setSessionCookies(res, result.accessToken, result.refreshToken);
    return { user: result.user };
  }

  @Post('logout')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @AllowPasswordChangeRequired()
  async logout(@Req() req: { user: { id: string } }, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.logout(req.user.id);
    res.clearCookie('ll_session', { path: '/' });
    res.clearCookie('ll_refresh', { path: '/api/v1/auth/refresh' });
    return result;
  }

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response) {
    if (!this.config.get<boolean>('allowPublicRegistration')) {
      throw new ForbiddenException({
        code: 'REGISTRATION_DISABLED',
        message: 'Access is by invitation. Ask an administrator to create your account.',
      });
    }
    const result = await this.authService.register(dto);
    this.setSessionCookies(res, result.accessToken, result.refreshToken);
    return { user: result.user };
  }

  @Post('invite')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  invite(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('change-password')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @AllowPasswordChangeRequired()
  changePassword(@Req() req: { user: { id: string } }, @Body() dto: ChangePasswordDto) {
    return this.authService.changePassword(req.user.id, dto);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @AllowPasswordChangeRequired()
  me(@Req() req: { user: Record<string, unknown> }) {
    return { user: req.user };
  }
}
