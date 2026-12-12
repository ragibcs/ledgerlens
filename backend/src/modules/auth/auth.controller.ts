import { Body, Controller, Get, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import { Request, Response } from 'express';
import { parseCookieHeader, UserRole } from './auth.crypto';
import { Public, RequestWithUser } from './auth.guard';
import { AuthService } from './auth.service';

class RegisterDto {
  @ApiProperty({ example: 'reviewer@example.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8)
  password!: string;

  @ApiPropertyOptional({ enum: ['reviewer', 'viewer'] })
  @IsOptional()
  @IsIn(['reviewer', 'viewer'])
  role?: UserRole;
}

class LoginDto {
  @ApiProperty()
  @IsEmail()
  email!: string;

  @ApiProperty()
  @IsString()
  password!: string;
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
    const isProd = process.env.NODE_ENV === 'production';
    res.cookie('ll_access', accessToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: '/',
      maxAge: 15 * 60 * 1000,
    });
    res.cookie('ll_refresh', refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: '/api/v1/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }

  @Public()
  @Post('register')
  async register(@Body() body: RegisterDto, @Res({ passthrough: true }) res: Response) {
    const session = await this.authService.register(body.email, body.password, body.role);
    this.setAuthCookies(res, session.accessToken, session.refreshToken);
    return { user: session.user, expiresIn: session.expiresIn, authMode: session.authMode };
  }

  @Public()
  @Post('login')
  async login(@Body() body: LoginDto, @Res({ passthrough: true }) res: Response) {
    const session = await this.authService.login(body.email, body.password);
    this.setAuthCookies(res, session.accessToken, session.refreshToken);
    return { user: session.user, expiresIn: session.expiresIn, authMode: session.authMode };
  }

  @Public()
  @Post('refresh')
  refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookies = parseCookieHeader(req.headers.cookie);
    const token = cookies.ll_refresh;
    if (!token) {
      throw new UnauthorizedException({ code: 'NO_REFRESH_TOKEN', message: 'Missing refresh token.' });
    }
    const session = this.authService.refresh(token);
    this.setAuthCookies(res, session.accessToken, session.refreshToken);
    return { user: session.user, expiresIn: session.expiresIn, authMode: session.authMode };
  }

  @Public()
  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie('ll_access', { path: '/' });
    res.clearCookie('ll_refresh', { path: '/api/v1/auth' });
    return { ok: true };
  }

  @Get('me')
  me(@Req() req: RequestWithUser) {
    return {
      user: req.user || null,
      authMode: this.authService.getAuthMode(),
    };
  }
}
