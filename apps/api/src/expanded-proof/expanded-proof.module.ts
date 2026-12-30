import { Module } from '@nestjs/common';
import { RewardsModule } from '../rewards/rewards.module';
import { ExpandedProofController } from './expanded-proof.controller';
import { ExpandedProofService } from './expanded-proof.service';

@Module({
  imports: [RewardsModule],
  controllers: [ExpandedProofController],
  providers: [ExpandedProofService],
})
export class ExpandedProofModule {}
