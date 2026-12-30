import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import {
  createPartnerQrSchema,
  decideReceiptSchema,
  submitReceiptProofSchema,
  verifyQrVisitSchema,
  type CreatePartnerQrInput,
  type DecideReceiptInput,
  type SubmitReceiptProofInput,
  type VerifyQrVisitInput,
} from '@openreview/shared';
import { JwtAuthGuard, RateLimitGuard, RolesGuard } from '../common/guards';
import { CurrentUser, RateLimit, Roles } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ExpandedProofService } from './expanded-proof.service';

@Controller()
export class ExpandedProofController {
  constructor(private readonly service: ExpandedProofService) {}

  @Post('merchant/places/:placeId/qr-token')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('merchant', 'admin')
  createQr(
    @Param('placeId') placeId: string,
    @CurrentUser() actor: AuthUser,
    @Body(new ZodValidationPipe(createPartnerQrSchema)) body: CreatePartnerQrInput,
  ) {
    return this.service.createPartnerQrToken(placeId, actor, body);
  }

  @Get('merchant/places/:placeId/qr-tokens')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('merchant', 'admin')
  listQr(@Param('placeId') placeId: string, @CurrentUser() actor: AuthUser) {
    return this.service.listPartnerQrTokens(placeId, actor);
  }

  @Post('visits/qr-verify')
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'qr_verify', limit: 20, windowSeconds: 300 })
  verifyQr(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(verifyQrVisitSchema)) body: VerifyQrVisitInput,
  ) {
    return this.service.verifyByQr(user, body);
  }

  @Post('visits/receipt-proof')
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'receipt_submit', limit: 10, windowSeconds: 300 })
  submitReceipt(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(submitReceiptProofSchema)) body: SubmitReceiptProofInput,
  ) {
    return this.service.submitReceiptProof(user, body);
  }

  @Get('visits/receipt-proofs/mine')
  @UseGuards(JwtAuthGuard)
  myReceipts(@CurrentUser() user: AuthUser) {
    return this.service.listMyReceipts(user.id);
  }

  @Get('admin/proofs/receipts')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'moderator')
  adminReceipts() {
    return this.service.listAdminReceipts();
  }

  @Post('admin/proofs/receipts/:id/decision')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'moderator')
  decideReceipt(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(decideReceiptSchema)) body: DecideReceiptInput,
    @CurrentUser() moderator: AuthUser,
  ) {
    return this.service.decideReceipt(id, body, moderator);
  }
}
