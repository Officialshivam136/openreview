import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { analyticsEventSchema, type AnalyticsEventInput } from '@openreview/shared';
import { OptionalJwtAuthGuard, RateLimitGuard } from '../common/guards';
import { CurrentUser, RateLimit } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AnalyticsService } from './analytics.service';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Post('events')
  @UseGuards(OptionalJwtAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'analytics', limit: 120, windowSeconds: 60 })
  track(
    @Body(new ZodValidationPipe(analyticsEventSchema)) body: AnalyticsEventInput,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.analyticsService.track(body, user?.id);
  }
}
