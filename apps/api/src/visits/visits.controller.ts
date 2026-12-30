import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import {
  visitChallengeSchema,
  visitCheckSchema,
  type VisitChallengeInput,
  type VisitCheckInput,
} from '@openreview/shared';
import { JwtAuthGuard, RateLimitGuard } from '../common/guards';
import { CurrentUser, RateLimit } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { VisitsService } from './visits.service';

@Controller('visits')
@UseGuards(JwtAuthGuard)
export class VisitsController {
  constructor(private readonly visitsService: VisitsService) {}

  @Post('challenge')
  @UseGuards(RateLimitGuard)
  @RateLimit({ keyPrefix: 'visit_challenge', limit: 30, windowSeconds: 300 })
  createChallenge(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(visitChallengeSchema)) body: VisitChallengeInput,
  ) {
    return this.visitsService.createChallenge(user.id, body.placeId);
  }

  @Post('check')
  @UseGuards(RateLimitGuard)
  @RateLimit({ keyPrefix: 'visit_check', limit: 25, windowSeconds: 300 })
  checkVisit(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(visitCheckSchema)) body: VisitCheckInput,
  ) {
    return this.visitsService.checkVisit(user.id, body);
  }

  @Get('mine')
  listMine(@CurrentUser() user: AuthUser) {
    return this.visitsService.listMyVisits(user.id);
  }
}
