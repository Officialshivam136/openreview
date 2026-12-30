import { Module } from '@nestjs/common';
import { PlacesModule } from '../places/places.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [PlacesModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
