import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import {
  createAppealSchema,
  createReportSchema,
  moderationDecisionSchema,
  type CreateAppealInput,
  type CreateReportInput,
  type ModerationDecisionInput,
} from '@openreview/shared';
import { JwtAuthGuard, RateLimitGuard, RolesGuard } from '../common/guards';
import { CurrentUser, RateLimit, Roles } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ModerationService } from './moderation.service';

@Controller()
export class ModerationController {
  constructor(private readonly moderationService: ModerationService) {}

  @Post('reports')
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'reports_create', limit: 20, windowSeconds: 300 })
  createReport(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createReportSchema)) body: CreateReportInput,
  ) {
    return this.moderationService.createReport(user.id, user.role, body);
  }

  @Get('reports/mine')
  @UseGuards(JwtAuthGuard)
  myReports(@CurrentUser() user: AuthUser) {
    return this.moderationService.listMyReports(user.id);
  }

  @Post('appeals')
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'appeals_create', limit: 15, windowSeconds: 300 })
  createAppeal(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createAppealSchema)) body: CreateAppealInput,
  ) {
    return this.moderationService.createAppeal(user.id, user.role, body);
  }

  @Get('appeals/mine')
  @UseGuards(JwtAuthGuard)
  myAppeals(@CurrentUser() user: AuthUser) {
    return this.moderationService.listMyAppeals(user.id);
  }

  @Get('admin/moderation/queue')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'moderator')
  getQueue() {
    return this.moderationService.getQueue();
  }

  @Post('admin/moderation/:id/decision')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'moderator')
  decide(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(moderationDecisionSchema)) body: ModerationDecisionInput,
    @CurrentUser() moderator: AuthUser,
  ) {
    return this.moderationService.decide(id, body, moderator);
  }

  @Post('admin/moderation/purge-expired-proofs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  purgeProofs(@Query('forceAll') forceAll?: string) {
    return this.moderationService.purgeExpiredProofs(forceAll === 'true');
  }
}
