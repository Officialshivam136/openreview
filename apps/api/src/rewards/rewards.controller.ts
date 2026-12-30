import { Body, Controller, Get, Headers, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  redeemOfferSchema,
  updateProgramControlsSchema,
  type RedeemOfferInput,
  type UpdateProgramControlsInput,
} from '@openreview/shared';
import { JwtAuthGuard, RateLimitGuard, RolesGuard } from '../common/guards';
import { CurrentUser, RateLimit, Roles } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RewardsService } from './rewards.service';

@Controller()
export class RewardsController {
  constructor(private readonly rewardsService: RewardsService) {}

  @Get('offers')
  listOffers() {
    return this.rewardsService.listPublicOffers();
  }

  @Get('wallet')
  @UseGuards(JwtAuthGuard)
  wallet(@CurrentUser() user: AuthUser) {
    return this.rewardsService.getWallet(user.id);
  }

  @Post('redemptions')
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'redeem', limit: 20, windowSeconds: 300 })
  redeem(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(redeemOfferSchema)) body: RedeemOfferInput,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.rewardsService.redeemOffer(user.id, user.role, body, idempotencyKey);
  }

  @Get('admin/rewards/controls')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'moderator')
  getControls() {
    return this.rewardsService.getControls();
  }

  @Patch('admin/rewards/controls')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  updateControls(
    @Body(new ZodValidationPipe(updateProgramControlsSchema)) body: UpdateProgramControlsInput,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.rewardsService.updateControls(body, actor);
  }

  @Post('admin/rewards/settle')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  settle(@Query('ignoreDelay') ignoreDelay?: string) {
    return this.rewardsService.settlePendingRewards(ignoreDelay === 'true');
  }

  @Post('admin/rewards/reverse/:reviewId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  reverse(
    @Param('reviewId') reviewId: string,
    @Body('reason') reason: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.rewardsService.reverseReviewByAdmin(
      reviewId,
      (reason ?? '').trim() || 'Admin ledger reversal',
      actor,
    );
  }

  @Get('admin/rewards/reconciliation')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  reconciliation() {
    return this.rewardsService.getReconciliation();
  }
}
