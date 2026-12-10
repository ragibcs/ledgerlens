import { Body, Controller, ForbiddenException, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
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

  private setSessionCookie(res: Response, token: string): void {
    const isProd = this.config.get<string>('nodeEnv') === 'production';
    res.cookie('ll_session', token, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'strict' : 'lax',
      path: '/',
      maxAge: 12 * 60 * 60 * 1000,
    });
  }

  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.login(dto);
    this.setSessionCookie(res, result.accessToken);
    return { user: result.user };
  }

  @Post('logout')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @AllowPasswordChangeRequired()
  async logout(@Req() req: { user: { id: string } }, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.logout(req.user.id);
    res.clearCookie('ll_session', { path: '/' });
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
    this.setSessionCookie(res, result.accessToken);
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
