import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module';
import { DatabaseModule } from './db/database.module';
import { RedisModule } from './redis/redis.module';
import { StorageModule } from './storage/storage.module';
import { AuditModule } from './audit/audit.module';
import { FraudModule } from './fraud/fraud.module';
import { AuthModule } from './auth/auth.module';
import { PrivacyModule } from './privacy/privacy.module';
import { PlacesModule } from './places/places.module';
import { AdminModule } from './admin/admin.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { HealthModule } from './health/health.module';
import { VisitsModule } from './visits/visits.module';
import { MediaModule } from './media/media.module';
import { ReviewsModule } from './reviews/reviews.module';
import { ModerationModule } from './moderation/moderation.module';
import { RewardsModule } from './rewards/rewards.module';
import { MerchantModule } from './merchant/merchant.module';
import { PersonalizationModule } from './personalization/personalization.module';
import { ExpandedProofModule } from './expanded-proof/expanded-proof.module';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    RedisModule,
    StorageModule,
    AuditModule,
    FraudModule,
    HealthModule,
    AuthModule,
    PrivacyModule,
    PlacesModule,
    VisitsModule,
    MediaModule,
    ReviewsModule,
    RewardsModule,
    MerchantModule,
    PersonalizationModule,
    ExpandedProofModule,
    ModerationModule,
    AdminModule,
    AnalyticsModule,
  ],
})
export class AppModule {}
