import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../db/database.service';

export interface AuditEntry {
  actorUserId?: string | null;
  actorRole?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  async record(entry: AuditEntry, client?: PoolClient): Promise<void> {
    const query = `
      INSERT INTO audit_events (actor_user_id, actor_role, action, target_type, target_id, reason, metadata)
      VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
    `;
    const params = [
      entry.actorUserId ?? null,
      entry.actorRole ?? null,
      entry.action,
      entry.targetType,
      entry.targetId,
      entry.reason ?? null,
      JSON.stringify(entry.metadata ?? {}),
    ];
    if (client) {
      await client.query(query, params);
    } else {
      await this.db.query(query, params);
    }
  }
}
