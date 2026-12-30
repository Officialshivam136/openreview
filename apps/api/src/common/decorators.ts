import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { UserRole } from '@openreview/shared';
import type { AuthenticatedRequest, AuthUser } from './auth.types';

export const ROLES_KEY = 'openreview:roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export const RATE_LIMIT_KEY = 'openreview:rate_limit';
export interface RateLimitOptions {
  limit: number;
  windowSeconds: number;
  keyPrefix: string;
}
export const RateLimit = (options: RateLimitOptions) => SetMetadata(RATE_LIMIT_KEY, options);

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser | undefined => {
  const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
  return req.user;
});
