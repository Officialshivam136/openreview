import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module';
import { VisitsModule } from '../visits/visits.module';
import { RewardsModule } from '../rewards/rewards.module';
import { ModerationController } from './moderation.controller';
import { ModerationService } from './moderation.service';

@Module({
  imports: [AnalyticsModule, VisitsModule, RewardsModule],
  controllers: [ModerationController],
  providers: [ModerationService],
})
export class ModerationModule {}
