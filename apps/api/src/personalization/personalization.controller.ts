import { Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, OptionalJwtAuthGuard } from '../common/guards';
import { CurrentUser } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { PersonalizationService } from './personalization.service';

@Controller()
export class PersonalizationController {
  constructor(private readonly service: PersonalizationService) {}

  @Get('saved-places')
  @UseGuards(JwtAuthGuard)
  listSaved(@CurrentUser() user: AuthUser) {
    return this.service.listSavedPlaces(user.id);
  }

  @Post('saved-places/:placeId')
  @UseGuards(JwtAuthGuard)
  save(@CurrentUser() user: AuthUser, @Param('placeId') placeId: string) {
    return this.service.savePlace(user.id, placeId);
  }

  @Delete('saved-places/:placeId')
  @UseGuards(JwtAuthGuard)
  unsave(@CurrentUser() user: AuthUser, @Param('placeId') placeId: string) {
    return this.service.unsavePlace(user.id, placeId);
  }

  @Post('reviews/:reviewId/helpful')
  @UseGuards(JwtAuthGuard)
  voteHelpful(@CurrentUser() user: AuthUser, @Param('reviewId') reviewId: string) {
    return this.service.toggleHelpful(user.id, reviewId, true);
  }

  @Delete('reviews/:reviewId/helpful')
  @UseGuards(JwtAuthGuard)
  removeHelpful(@CurrentUser() user: AuthUser, @Param('reviewId') reviewId: string) {
    return this.service.toggleHelpful(user.id, reviewId, false);
  }

  @Get('recommendations')
  @UseGuards(OptionalJwtAuthGuard)
  recommendations(@CurrentUser() user?: AuthUser) {
    return this.service.getRecommendations(user?.id);
  }
}
