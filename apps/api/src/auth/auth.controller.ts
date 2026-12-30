import {
  Body,
  Controller,
  Get,
  Headers,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  loginSchema,
  mfaVerifySchema,
  refreshTokenSchema,
  registerSchema,
  updateProfileSchema,
  type LoginInput,
  type RegisterInput,
  type UpdateProfileInput,
} from '@openreview/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { JwtAuthGuard, RateLimitGuard } from '../common/guards';
import { CurrentUser, RateLimit } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @UseGuards(RateLimitGuard)
  @RateLimit({ keyPrefix: 'auth_register', limit: 20, windowSeconds: 60 })
  register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.authService.register(body, userAgent);
  }

  @Post('login')
  @UseGuards(RateLimitGuard)
  @RateLimit({ keyPrefix: 'auth_login', limit: 30, windowSeconds: 60 })
  login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.authService.login(body, userAgent);
  }

  @Post('refresh')
  refresh(
    @Body(new ZodValidationPipe(refreshTokenSchema)) body: { refreshToken: string },
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.authService.refresh(body.refreshToken, userAgent);
  }

  @Post('logout')
  logout(@Body(new ZodValidationPipe(refreshTokenSchema)) body: { refreshToken: string }) {
    return this.authService.logout(body.refreshToken);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthUser) {
    return this.authService.getMe(user.id);
  }

  @Patch('me')
  @UseGuards(JwtAuthGuard)
  updateMe(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: UpdateProfileInput,
  ) {
    return this.authService.updateMe(user.id, body);
  }

  @Post('mfa/setup')
  @UseGuards(JwtAuthGuard)
  setupMfa(@CurrentUser() user: AuthUser) {
    return this.authService.setupMfa(user.id);
  }

  @Post('mfa/enable')
  @UseGuards(JwtAuthGuard)
  enableMfa(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(mfaVerifySchema)) body: { totpCode: string },
  ) {
    return this.authService.enableMfa(user.id, body.totpCode);
  }

  @Post('mfa/disable')
  @UseGuards(JwtAuthGuard)
  disableMfa(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(mfaVerifySchema)) body: { totpCode: string },
  ) {
    return this.authService.disableMfa(user.id, body.totpCode);
  }
}
