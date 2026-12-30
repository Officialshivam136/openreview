import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { randomBytes } from 'crypto';
import {
  PILOT_DEFAULTS,
  type AuthTokenResponse,
  type PublicUser,
  type RegisterInput,
  type LoginInput,
  type UpdateProfileInput,
} from '@openreview/shared';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { DatabaseService } from '../db/database.service';
import { AuditService } from '../audit/audit.service';
import {
  buildOtpAuthUri,
  decryptAesGcm,
  encryptAesGcm,
  generateBase32Secret,
  hashPassword,
  sha256Hex,
  verifyPassword,
  verifyTotpCode,
} from '../common/crypto.util';

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  role: PublicUser['role'];
  status: PublicUser['status'];
  preferred_locale: PublicUser['preferredLocale'];
  age_verified_18_plus: boolean;
  mfa_enabled: boolean;
  mfa_secret_enc: string | null;
  mfa_pending_secret_enc: string | null;
  created_at: Date;
}

export function mapUserRow(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    preferredLocale: row.preferred_locale,
    ageVerified18Plus: row.age_verified_18_plus,
    mfaEnabled: row.mfa_enabled,
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  private signAccessToken(user: PublicUser): string {
    return jwt.sign(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
        displayName: user.displayName,
        mfaEnabled: user.mfaEnabled,
        typ: 'access',
      },
      this.config.jwtAccessSecret,
      { expiresIn: this.config.jwtAccessTtlSeconds },
    );
  }

  private async issueTokens(user: PublicUser, userAgent?: string): Promise<AuthTokenResponse> {
    const accessToken = this.signAccessToken(user);
    const rawRefresh = randomBytes(48).toString('base64url');
    const refreshTokenHash = sha256Hex(rawRefresh);
    const expiresAt = new Date(Date.now() + this.config.jwtRefreshTtlSeconds * 1000);

    await this.db.query(
      `INSERT INTO user_sessions (user_id, refresh_token_hash, expires_at, user_agent)
       VALUES ($1, $2, $3, $4)`,
      [user.id, refreshTokenHash, expiresAt, userAgent?.slice(0, 255) ?? null],
    );

    return {
      accessToken,
      refreshToken: rawRefresh,
      expiresInSeconds: this.config.jwtAccessTtlSeconds,
      user,
    };
  }

  async register(input: RegisterInput, userAgent?: string): Promise<AuthTokenResponse> {
    const email = input.email.toLowerCase();
    const existing = await this.db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rowCount && existing.rowCount > 0) {
      throw new ConflictException({
        code: 'EMAIL_EXISTS',
        message: 'An account with this email already exists.',
      });
    }

    const passwordHash = hashPassword(input.password);
    const publicUser = await this.db.withTransaction(async (client) => {
      const inserted = await client.query<UserRow>(
        `INSERT INTO users (email, password_hash, display_name, preferred_locale, age_verified_18_plus)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, email, password_hash, display_name, role, status, preferred_locale,
                   age_verified_18_plus, mfa_enabled, mfa_secret_enc, mfa_pending_secret_enc, created_at`,
        [email, passwordHash, input.displayName, input.preferredLocale, input.confirmAge18Plus],
      );
      const user = inserted.rows[0];
      const version = PILOT_DEFAULTS.currentPolicyVersion;

      const consentEntries: Array<[string, boolean]> = [
        ['terms', true],
        ['privacy', true],
        ['age_18_plus', input.confirmAge18Plus],
      ];
      for (const [type, granted] of consentEntries) {
        await client.query(
          `INSERT INTO consents (user_id, consent_type, version, granted) VALUES ($1, $2, $3, $4)`,
          [user.id, type, version, granted],
        );
      }

      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'user.registered',
          targetType: 'user',
          targetId: user.id,
          metadata: { locale: input.preferredLocale, age18PlusAttested: input.confirmAge18Plus },
        },
        client,
      );

      return mapUserRow(user);
    });

    return this.issueTokens(publicUser, userAgent);
  }

  async login(input: LoginInput, userAgent?: string): Promise<AuthTokenResponse> {
    const email = input.email.toLowerCase();
    const res = await this.db.query<UserRow>(
      `SELECT id, email, password_hash, display_name, role, status, preferred_locale,
              age_verified_18_plus, mfa_enabled, mfa_secret_enc, mfa_pending_secret_enc, created_at
       FROM users WHERE email = $1`,
      [email],
    );
    const row = res.rows[0];
    if (!row || !verifyPassword(input.password, row.password_hash)) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }
    if (row.status === 'deleted') {
      throw new ForbiddenException({
        code: 'ACCOUNT_DELETED',
        message: 'This account has been deleted.',
      });
    }
    if (row.status === 'suspended') {
      throw new ForbiddenException({
        code: 'ACCOUNT_SUSPENDED',
        message: 'This account is suspended. Contact support for assistance.',
      });
    }

    if (row.mfa_enabled) {
      if (!input.totpCode) {
        throw new UnauthorizedException({
          code: 'MFA_REQUIRED',
          message: 'A 6-digit authenticator code is required for this account.',
        });
      }
      if (!row.mfa_secret_enc) {
        throw new UnauthorizedException({
          code: 'MFA_MISCONFIGURED',
          message: 'MFA secret is missing for this account.',
        });
      }
      const secret = decryptAesGcm(row.mfa_secret_enc, this.config.rawProofEncryptionKey);
      if (!verifyTotpCode(secret, input.totpCode)) {
        throw new UnauthorizedException({
          code: 'MFA_INVALID',
          message: 'Invalid authenticator code.',
        });
      }
    }

    return this.issueTokens(mapUserRow(row), userAgent);
  }

  async refresh(refreshToken: string, userAgent?: string): Promise<AuthTokenResponse> {
    const hash = sha256Hex(refreshToken);
    const res = await this.db.query<{ id: string; user_id: string; expires_at: Date; revoked_at: Date | null }>(
      `SELECT id, user_id, expires_at, revoked_at FROM user_sessions WHERE refresh_token_hash = $1`,
      [hash],
    );
    const session = res.rows[0];
    if (!session || session.revoked_at || session.expires_at.getTime() < Date.now()) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Refresh session is invalid or expired.',
      });
    }

    const userRes = await this.db.query<UserRow>(
      `SELECT id, email, password_hash, display_name, role, status, preferred_locale,
              age_verified_18_plus, mfa_enabled, mfa_secret_enc, mfa_pending_secret_enc, created_at
       FROM users WHERE id = $1`,
      [session.user_id],
    );
    const userRow = userRes.rows[0];
    if (!userRow || userRow.status === 'deleted' || userRow.status === 'suspended') {
      throw new UnauthorizedException({
        code: 'ACCOUNT_UNAVAILABLE',
        message: 'Account is no longer active.',
      });
    }

    // Rotate refresh token
    await this.db.query('UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1', [session.id]);
    return this.issueTokens(mapUserRow(userRow), userAgent);
  }

  async logout(refreshToken: string): Promise<{ ok: true }> {
    const hash = sha256Hex(refreshToken);
    await this.db.query(
      'UPDATE user_sessions SET revoked_at = NOW() WHERE refresh_token_hash = $1 AND revoked_at IS NULL',
      [hash],
    );
    return { ok: true };
  }

  async getMe(userId: string): Promise<PublicUser> {
    const res = await this.db.query<UserRow>(
      `SELECT id, email, password_hash, display_name, role, status, preferred_locale,
              age_verified_18_plus, mfa_enabled, mfa_secret_enc, mfa_pending_secret_enc, created_at
       FROM users WHERE id = $1`,
      [userId],
    );
    if (!res.rows[0]) {
      throw new UnauthorizedException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }
    return mapUserRow(res.rows[0]);
  }

  async updateMe(userId: string, input: UpdateProfileInput): Promise<PublicUser> {
    const res = await this.db.query<UserRow>(
      `UPDATE users
       SET display_name = COALESCE($2, display_name),
           preferred_locale = COALESCE($3, preferred_locale),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, email, password_hash, display_name, role, status, preferred_locale,
                 age_verified_18_plus, mfa_enabled, mfa_secret_enc, mfa_pending_secret_enc, created_at`,
      [userId, input.displayName ?? null, input.preferredLocale ?? null],
    );
    if (!res.rows[0]) {
      throw new UnauthorizedException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }
    return mapUserRow(res.rows[0]);
  }

  async setupMfa(userId: string): Promise<{ secret: string; otpAuthUri: string }> {
    const user = await this.getMe(userId);
    const secret = generateBase32Secret(20);
    const encrypted = encryptAesGcm(secret, this.config.rawProofEncryptionKey);
    await this.db.query(
      'UPDATE users SET mfa_pending_secret_enc = $2, updated_at = NOW() WHERE id = $1',
      [userId, encrypted],
    );
    return {
      secret,
      otpAuthUri: buildOtpAuthUri(this.config.mfaIssuer, user.email, secret),
    };
  }

  async enableMfa(userId: string, totpCode: string): Promise<{ mfaEnabled: true }> {
    const res = await this.db.query<{ role: string; mfa_pending_secret_enc: string | null }>(
      'SELECT role, mfa_pending_secret_enc FROM users WHERE id = $1',
      [userId],
    );
    const row = res.rows[0];
    if (!row?.mfa_pending_secret_enc) {
      throw new BadRequestException({
        code: 'MFA_NOT_INITIALIZED',
        message: 'Start MFA setup before verifying a code.',
      });
    }
    const secret = decryptAesGcm(row.mfa_pending_secret_enc, this.config.rawProofEncryptionKey);
    if (!verifyTotpCode(secret, totpCode)) {
      throw new BadRequestException({
        code: 'MFA_INVALID_CODE',
        message: 'Invalid authenticator code.',
      });
    }
    await this.db.query(
      `UPDATE users
       SET mfa_enabled = TRUE,
           mfa_secret_enc = mfa_pending_secret_enc,
           mfa_pending_secret_enc = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [userId],
    );
    await this.audit.record({
      actorUserId: userId,
      actorRole: row.role,
      action: 'user.mfa_enabled',
      targetType: 'user',
      targetId: userId,
    });
    return { mfaEnabled: true };
  }

  async disableMfa(userId: string, totpCode: string): Promise<{ mfaEnabled: false }> {
    const res = await this.db.query<{ role: string; mfa_enabled: boolean; mfa_secret_enc: string | null }>(
      'SELECT role, mfa_enabled, mfa_secret_enc FROM users WHERE id = $1',
      [userId],
    );
    const row = res.rows[0];
    if (!row?.mfa_enabled || !row.mfa_secret_enc) {
      throw new BadRequestException({ code: 'MFA_NOT_ENABLED', message: 'MFA is not enabled.' });
    }
    const secret = decryptAesGcm(row.mfa_secret_enc, this.config.rawProofEncryptionKey);
    if (!verifyTotpCode(secret, totpCode)) {
      throw new BadRequestException({
        code: 'MFA_INVALID_CODE',
        message: 'Invalid authenticator code.',
      });
    }
    await this.db.query(
      `UPDATE users
       SET mfa_enabled = FALSE,
           mfa_secret_enc = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [userId],
    );
    await this.audit.record({
      actorUserId: userId,
      actorRole: row.role,
      action: 'user.mfa_disabled',
      targetType: 'user',
      targetId: userId,
    });
    return { mfaEnabled: false };
  }
}
