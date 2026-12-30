import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as jwt from 'jsonwebtoken';
import type { UserRole } from '@openreview/shared';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { RedisService } from '../redis/redis.service';
import type { AuthenticatedRequest, AuthUser } from './auth.types';
import { RATE_LIMIT_KEY, ROLES_KEY, type RateLimitOptions } from './decorators';

interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  displayName: string;
  mfaEnabled: boolean;
  typ: 'access' | 'refresh';
}

function extractBearer(req: AuthenticatedRequest): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  return header.slice(7).trim();
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearer(req);
    if (!token) {
      throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Authentication required.' });
    }
    try {
      const payload = jwt.verify(token, this.config.jwtAccessSecret) as JwtPayload;
      if (payload.typ !== 'access') {
        throw new UnauthorizedException({ code: 'INVALID_TOKEN', message: 'Invalid token type.' });
      }
      const user: AuthUser = {
        id: payload.sub,
        email: payload.email,
        role: payload.role,
        displayName: payload.displayName,
        mfaEnabled: payload.mfaEnabled,
      };
      req.user = user;
      return true;
    } catch {
      throw new UnauthorizedException({ code: 'INVALID_TOKEN', message: 'Invalid or expired access token.' });
    }
  }
}

@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearer(req);
    if (!token) {
      return true;
    }
    try {
      const payload = jwt.verify(token, this.config.jwtAccessSecret) as JwtPayload;
      if (payload.typ === 'access') {
        req.user = {
          id: payload.sub,
          email: payload.email,
          role: payload.role,
          displayName: payload.displayName,
          mfaEnabled: payload.mfaEnabled,
        };
      }
    } catch {
      // Guest browse stays accessible even if a stale token is sent.
    }
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.user) {
      throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Authentication required.' });
    }
    if (!requiredRoles.includes(req.user.role)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ROLE',
        message: 'You do not have permission to perform this action.',
      });
    }
    return true;
  }
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly redis: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const opts = this.reflector.getAllAndOverride<RateLimitOptions>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!opts) {
      return true;
    }
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const subject = req.user?.id ?? req.ip ?? 'anonymous';
    const key = `rl:${opts.keyPrefix}:${subject}`;
    const result = await this.redis.checkRateLimit(key, opts.limit, opts.windowSeconds);
    if (!result.allowed) {
      throw new HttpException(
        {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please slow down and try again.',
          retryAfterSeconds: result.retryAfterSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }
}
