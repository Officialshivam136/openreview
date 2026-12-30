import type { Request } from 'express';
import type { UserRole } from '@openreview/shared';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  displayName: string;
  mfaEnabled: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}
