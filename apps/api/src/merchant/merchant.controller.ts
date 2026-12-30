import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import {
  createClaimSchema,
  createOfferSchema,
  decideClaimSchema,
  merchantReplySchema,
  updateOfferSchema,
  validateVoucherCodeSchema,
  type CreateClaimInput,
  type CreateOfferInput,
  type DecideClaimInput,
  type MerchantReplyInput,
  type UpdateOfferInput,
} from '@openreview/shared';
import { JwtAuthGuard, RolesGuard } from '../common/guards';
import { CurrentUser, Roles } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { MerchantService } from './merchant.service';

@Controller()
export class MerchantController {
  constructor(private readonly merchantService: MerchantService) {}

  @Post('places/:id/claim')
  @UseGuards(JwtAuthGuard)
  claimPlace(
    @Param('id') placeId: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createClaimSchema)) body: CreateClaimInput,
  ) {
    return this.merchantService.submitClaim(placeId, user, body);
  }

  @Get('merchant/claims')
  @UseGuards(JwtAuthGuard)
  myClaims(@CurrentUser() user: AuthUser) {
    return this.merchantService.listMyClaims(user.id);
  }

  @Get('admin/claims')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'moderator')
  adminClaims() {
    return this.merchantService.listAdminClaims();
  }

  @Post('admin/claims/:id/decision')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  decideClaim(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(decideClaimSchema)) body: DecideClaimInput,
    @CurrentUser() admin: AuthUser,
  ) {
    return this.merchantService.decideClaim(id, body, admin);
  }

  @Get('merchant/places')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('merchant', 'admin')
  places(@CurrentUser() user: AuthUser) {
    return this.merchantService.listApprovedPlaces(user);
  }

  @Get('merchant/reviews')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('merchant', 'admin')
  reviews(@CurrentUser() user: AuthUser) {
    return this.merchantService.listMerchantReviews(user);
  }

  @Post('merchant/reviews/:id/reply')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('merchant', 'admin')
  reply(
    @Param('id') reviewId: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(merchantReplySchema)) body: MerchantReplyInput,
  ) {
    return this.merchantService.replyToReview(reviewId, user, body);
  }

  @Get('merchant/offers')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('merchant', 'admin')
  offers(@CurrentUser() user: AuthUser) {
    return this.merchantService.listMerchantOffers(user);
  }

  @Post('merchant/offers')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('merchant', 'admin')
  createOffer(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createOfferSchema)) body: CreateOfferInput,
  ) {
    return this.merchantService.createOffer(user, body);
  }

  @Patch('merchant/offers/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('merchant', 'admin')
  updateOffer(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateOfferSchema)) body: UpdateOfferInput,
  ) {
    return this.merchantService.updateOffer(id, user, body);
  }

  @Post('merchant/redemptions/:id/validate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('merchant', 'admin')
  validateById(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.merchantService.validateRedemption(user, { redemptionId: id });
  }

  @Post('merchant/redemptions/validate-code')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('merchant', 'admin')
  validateByCode(
    @Body(new ZodValidationPipe(validateVoucherCodeSchema)) body: { code: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.merchantService.validateRedemption(user, { rawCode: body.code });
  }

  @Get('merchant/insights')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('merchant', 'admin')
  insights(@CurrentUser() user: AuthUser) {
    return this.merchantService.getInsights(user);
  }
}
