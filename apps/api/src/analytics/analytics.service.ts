import { Injectable } from '@nestjs/common';
import type { AnalyticsEventInput } from '@openreview/shared';
import { DatabaseService } from '../db/database.service';

@Injectable()
export class AnalyticsService {
  constructor(private readonly db: DatabaseService) {}

  async track(input: AnalyticsEventInput, userId?: string): Promise<{ recorded: true }> {
    await this.db.query(
      `INSERT INTO analytics_events (event_name, user_id, place_id, locality, category, metadata)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        input.eventName,
        userId ?? null,
        input.placeId ?? null,
        input.locality ?? null,
        input.category ?? null,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    return { recorded: true };
  }
}
