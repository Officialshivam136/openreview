import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  createReviewSchema,
  updateReviewSchema,
  upsertDraftSchema,
  type CreateReviewInput,
  type UpdateReviewInput,
  type UpsertDraftInput,
} from '@openreview/shared';
import { JwtAuthGuard, OptionalJwtAuthGuard, RateLimitGuard } from '../common/guards';
import { CurrentUser, RateLimit } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ReviewsService } from './reviews.service';

@Controller()
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get('places/:idOrSlug/reviews')
  @UseGuards(OptionalJwtAuthGuard)
  listPlaceReviews(
    @Param('idOrSlug') idOrSlug: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.reviewsService.listPlaceReviews(
      idOrSlug,
      Number(page ?? 1),
      Number(limit ?? 20),
      user?.id,
    );
  }

  @Get('reviews/drafts')
  @UseGuards(JwtAuthGuard)
  listDrafts(@CurrentUser() user: AuthUser) {
    return this.reviewsService.listDrafts(user.id);
  }

  @Put('reviews/drafts/:placeId')
  @UseGuards(JwtAuthGuard)
  upsertDraft(
    @CurrentUser() user: AuthUser,
    @Param('placeId') placeId: string,
    @Body(new ZodValidationPipe(upsertDraftSchema)) body: UpsertDraftInput,
  ) {
    return this.reviewsService.upsertDraft(user.id, placeId, body);
  }

  @Delete('reviews/drafts/:placeId')
  @UseGuards(JwtAuthGuard)
  deleteDraft(@CurrentUser() user: AuthUser, @Param('placeId') placeId: string) {
    return this.reviewsService.deleteDraft(user.id, placeId);
  }

  @Get('reviews/mine')
  @UseGuards(JwtAuthGuard)
  listMine(@CurrentUser() user: AuthUser) {
    return this.reviewsService.listMyReviews(user.id);
  }

  @Post('reviews')
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'review_create', limit: 20, windowSeconds: 300 })
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createReviewSchema)) body: CreateReviewInput,
  ) {
    return this.reviewsService.createReview(user.id, user.role, body);
  }

  @Patch('reviews/:id')
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'review_edit', limit: 30, windowSeconds: 300 })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateReviewSchema)) body: UpdateReviewInput,
  ) {
    return this.reviewsService.updateReview(user.id, user.role, id, body);
  }

  @Get('reviews/:id/history')
  getHistory(@Param('id') id: string) {
    return this.reviewsService.getReviewHistory(id);
  }
}
