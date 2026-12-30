import { Controller, Get } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { RedisService } from '../redis/redis.service';
import { StorageService } from '../storage/storage.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly db: DatabaseService,
    private readonly redis: RedisService,
    private readonly storage: StorageService,
  ) {}

  @Get()
  async check() {
    const [database, redis, objectStorage] = await Promise.all([
      this.db.ping(),
      this.redis.ping(),
      this.storage.ping(),
    ]);
    return {
      status: database ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      services: {
        database,
        redis,
        objectStorage,
      },
    };
  }
}
