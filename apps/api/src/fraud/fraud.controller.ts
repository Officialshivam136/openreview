import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { resolveFraudAlertSchema, type ResolveFraudAlertInput } from '@openreview/shared';
import { JwtAuthGuard, RolesGuard } from '../common/guards';
import { CurrentUser, Roles } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { FraudService } from './fraud.service';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'moderator')
export class FraudController {
  constructor(private readonly fraudService: FraudService) {}

  @Get('fraud-alerts')
  listAlerts() {
    return this.fraudService.listAlerts();
  }

  @Post('fraud-alerts/:id/resolve')
  @Roles('admin')
  resolve(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(resolveFraudAlertSchema)) body: ResolveFraudAlertInput,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.fraudService.resolveAlert(id, body, actor);
  }

  @Get('analytics/summary')
  summary() {
    return this.fraudService.getPilotScorecard();
  }
}
