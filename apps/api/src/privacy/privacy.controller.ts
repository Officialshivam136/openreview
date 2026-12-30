import { Body, Controller, Delete, Get, Post, UseGuards } from '@nestjs/common';
import {
  consentUpdateSchema,
  deletionRequestSchema,
  type ConsentUpdateInput,
  type DeletionRequestInput,
} from '@openreview/shared';
import { JwtAuthGuard, RolesGuard } from '../common/guards';
import { CurrentUser, Roles } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PrivacyService } from './privacy.service';

@Controller('privacy')
@UseGuards(JwtAuthGuard)
export class PrivacyController {
  constructor(private readonly privacyService: PrivacyService) {}

  @Get('consents')
  getConsents(@CurrentUser() user: AuthUser) {
    return this.privacyService.getConsents(user.id);
  }

  @Post('consents')
  updateConsent(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(consentUpdateSchema)) body: ConsentUpdateInput,
  ) {
    return this.privacyService.updateConsent(user.id, user.role, body);
  }

  @Get('export')
  exportData(@CurrentUser() user: AuthUser) {
    return this.privacyService.exportUserData(user.id);
  }

  @Post('deletion-requests')
  requestDeletion(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(deletionRequestSchema)) body: DeletionRequestInput,
  ) {
    return this.privacyService.requestDeletion(user.id, user.role, body);
  }

  @Delete('deletion-requests/current')
  cancelDeletion(@CurrentUser() user: AuthUser) {
    return this.privacyService.cancelDeletion(user.id, user.role);
  }

  @Post('admin/process-deletions')
  @UseGuards(RolesGuard)
  @Roles('admin')
  processDeletions() {
    return this.privacyService.purgeDueDeletedAccounts();
  }
}
