import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import sharp from 'sharp';
import {
  MAX_MEDIA_BYTES,
  type MediaAllowedMime,
  type PresignMediaInput,
  type ReviewMediaPublic,
} from '@openreview/shared';
import { DatabaseService } from '../db/database.service';
import { StorageService } from '../storage/storage.service';
import { sha256Hex } from '../common/crypto.util';
import type { AuthUser } from '../common/auth.types';

interface MediaRow {
  id: string;
  user_id: string;
  place_id: string;
  review_id: string | null;
  object_key: string;
  raw_object_key: string | null;
  mime_type: MediaAllowedMime;
  size_bytes: number;
  sha256_hash: string;
  exif_stripped: boolean;
  width: number | null;
  height: number | null;
  moderation_status: ReviewMediaPublic['moderationStatus'];
  duplicate_warning: boolean;
}

const MIME_TO_EXT: Record<MediaAllowedMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const FORMAT_TO_MIME: Record<string, MediaAllowedMime | undefined> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

@Injectable()
export class MediaService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
  ) {}

  private async stripMetadataAndInspect(rawBuffer: Buffer): Promise<{
    cleanBuffer: Buffer;
    mimeType: MediaAllowedMime;
    width: number;
    height: number;
    sha256Hash: string;
  }> {
    if (rawBuffer.length === 0 || rawBuffer.length > MAX_MEDIA_BYTES) {
      throw new BadRequestException({
        code: 'INVALID_MEDIA_SIZE',
        message: 'Image must be between 1 byte and 5 MB.',
      });
    }

    let metadata: sharp.Metadata;
    try {
      metadata = await sharp(rawBuffer).metadata();
    } catch {
      throw new BadRequestException({
        code: 'UNSUPPORTED_IMAGE',
        message: 'File is not a valid JPEG, PNG, or WebP image.',
      });
    }

    const mimeType = metadata.format ? FORMAT_TO_MIME[metadata.format] : undefined;
    if (!mimeType) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_IMAGE_FORMAT',
        message: 'Only JPEG, PNG, and WebP photos are allowed.',
      });
    }

    // Rotate honors EXIF orientation first, then re-encoding without .withMetadata() strips EXIF/GPS/XMP/IPTC!
    let pipeline = sharp(rawBuffer).rotate().resize({
      width: 1920,
      height: 1920,
      fit: 'inside',
      withoutEnlargement: true,
    });

    if (mimeType === 'image/jpeg') {
      pipeline = pipeline.jpeg({ quality: 84, mozjpeg: false });
    } else if (mimeType === 'image/png') {
      pipeline = pipeline.png({ compressionLevel: 8 });
    } else {
      pipeline = pipeline.webp({ quality: 82 });
    }

    const { data: cleanBuffer, info } = await pipeline.toBuffer({ resolveWithObject: true });
    return {
      cleanBuffer,
      mimeType,
      width: info.width,
      height: info.height,
      sha256Hash: sha256Hex(cleanBuffer.toString('base64')),
    };
  }

  private async hasDuplicatePhoto(sha256Hash: string, userId: string): Promise<boolean> {
    const dupRes = await this.db.query(
      `SELECT 1 FROM review_media
       WHERE sha256_hash = $1 AND user_id <> $2 AND moderation_status <> 'rejected'
       LIMIT 1`,
      [sha256Hash, userId],
    );
    return (dupRes.rowCount ?? 0) > 0;
  }

  async createPresignedUpload(userId: string, input: PresignMediaInput) {
    const placeRes = await this.db.query('SELECT id FROM places WHERE id = $1 AND status = $2', [
      input.placeId,
      'active',
    ]);
    if (!placeRes.rowCount) {
      throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Active place not found.' });
    }

    const ext = MIME_TO_EXT[input.mimeType];
    const token = randomBytes(16).toString('hex');
    const rawKey = `raw/${input.placeId}/${token}.${ext}`;
    const cleanKey = `clean/${input.placeId}/${token}.${ext}`;

    const inserted = await this.db.query<{ id: string }>(
      `INSERT INTO review_media (
         user_id, place_id, object_key, raw_object_key, mime_type,
         size_bytes, sha256_hash, exif_stripped, moderation_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'pending', FALSE, 'awaiting_upload')
       RETURNING id`,
      [userId, input.placeId, cleanKey, rawKey, input.mimeType, input.sizeBytes],
    );

    const signed = await this.storage.createSignedUploadUrl(rawKey, input.mimeType);
    return {
      mediaId: inserted.rows[0].id,
      uploadUrl: signed.url,
      expiresInSeconds: signed.expiresIn,
      requiredContentType: input.mimeType,
    };
  }

  async finalizePresignedUpload(userId: string, mediaId: string): Promise<ReviewMediaPublic> {
    const res = await this.db.query<MediaRow>('SELECT * FROM review_media WHERE id = $1', [mediaId]);
    const media = res.rows[0];
    if (!media) {
      throw new NotFoundException({ code: 'MEDIA_NOT_FOUND', message: 'Media record not found.' });
    }
    if (media.user_id !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Not your media upload.' });
    }
    if (!media.raw_object_key) {
      throw new BadRequestException({ code: 'ALREADY_FINALIZED', message: 'Media already processed.' });
    }

    const rawBuf = await this.storage.getObjectBuffer(media.raw_object_key);
    const inspected = await this.stripMetadataAndInspect(rawBuf);
    const duplicateWarning = await this.hasDuplicatePhoto(inspected.sha256Hash, userId);

    await this.storage.putObject(media.object_key, inspected.cleanBuffer, inspected.mimeType);
    await this.storage.deleteObject(media.raw_object_key).catch(() => {});

    const nextStatus = duplicateWarning ? 'pending_review' : 'approved';
    await this.db.query(
      `UPDATE review_media
       SET raw_object_key = NULL,
           mime_type = $2,
           size_bytes = $3,
           sha256_hash = $4,
           exif_stripped = TRUE,
           width = $5,
           height = $6,
           duplicate_warning = $7,
           moderation_status = $8
       WHERE id = $1`,
      [
        mediaId,
        inspected.mimeType,
        inspected.cleanBuffer.length,
        inspected.sha256Hash,
        inspected.width,
        inspected.height,
        duplicateWarning,
        nextStatus,
      ],
    );

    const readSigned = await this.storage.createSignedReadUrl(media.object_key);
    return {
      id: media.id,
      mimeType: inspected.mimeType,
      width: inspected.width,
      height: inspected.height,
      moderationStatus: nextStatus,
      url: readSigned.url,
      exifStripped: true,
      duplicateWarning,
    };
  }

  async uploadDirect(
    userId: string,
    placeId: string,
    consentConfirmed: boolean,
    fileBuffer: Buffer,
  ): Promise<ReviewMediaPublic> {
    if (!consentConfirmed) {
      throw new BadRequestException({
        code: 'MEDIA_CONSENT_REQUIRED',
        message: 'Confirm the photo avoids identifiable bystanders and personal/payment receipt details.',
      });
    }
    const placeRes = await this.db.query('SELECT id FROM places WHERE id = $1 AND status = $2', [
      placeId,
      'active',
    ]);
    if (!placeRes.rowCount) {
      throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Active place not found.' });
    }

    const inspected = await this.stripMetadataAndInspect(fileBuffer);
    const duplicateWarning = await this.hasDuplicatePhoto(inspected.sha256Hash, userId);
    const ext = MIME_TO_EXT[inspected.mimeType];
    const cleanKey = `clean/${placeId}/${randomBytes(16).toString('hex')}.${ext}`;

    await this.storage.putObject(cleanKey, inspected.cleanBuffer, inspected.mimeType);

    const nextStatus = duplicateWarning ? 'pending_review' : 'approved';
    const inserted = await this.db.query<MediaRow>(
      `INSERT INTO review_media (
         user_id, place_id, object_key, mime_type, size_bytes, sha256_hash,
         exif_stripped, width, height, duplicate_warning, moderation_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8, $9, $10)
       RETURNING *`,
      [
        userId,
        placeId,
        cleanKey,
        inspected.mimeType,
        inspected.cleanBuffer.length,
        inspected.sha256Hash,
        inspected.width,
        inspected.height,
        duplicateWarning,
        nextStatus,
      ],
    );

    const readSigned = await this.storage.createSignedReadUrl(cleanKey);
    return {
      id: inserted.rows[0].id,
      mimeType: inspected.mimeType,
      width: inspected.width,
      height: inspected.height,
      moderationStatus: nextStatus,
      url: readSigned.url,
      exifStripped: true,
      duplicateWarning,
    };
  }

  async getSignedReadUrl(mediaId: string, viewer?: AuthUser): Promise<{ url: string; expiresInSeconds: number }> {
    const res = await this.db.query<MediaRow>('SELECT * FROM review_media WHERE id = $1', [mediaId]);
    const media = res.rows[0];
    if (!media) {
      throw new NotFoundException({ code: 'MEDIA_NOT_FOUND', message: 'Media not found.' });
    }
    const isOwnerOrStaff =
      viewer && (viewer.id === media.user_id || viewer.role === 'admin' || viewer.role === 'moderator');
    if (media.moderation_status !== 'approved' && !isOwnerOrStaff) {
      throw new ForbiddenException({ code: 'MEDIA_UNAVAILABLE', message: 'Photo is not publicly available.' });
    }
    const signed = await this.storage.createSignedReadUrl(media.object_key);
    return { url: signed.url, expiresInSeconds: signed.expiresIn };
  }

  async hydratePublicMedia(mediaRows: MediaRow[]): Promise<ReviewMediaPublic[]> {
    return Promise.all(
      mediaRows.map(async (m) => {
        let url: string | null = null;
        if (m.moderation_status !== 'awaiting_upload') {
          try {
            const signed = await this.storage.createSignedReadUrl(m.object_key);
            url = signed.url;
          } catch {
            url = null;
          }
        }
        return {
          id: m.id,
          mimeType: m.mime_type,
          width: m.width,
          height: m.height,
          moderationStatus: m.moderation_status,
          url,
          exifStripped: m.exif_stripped,
          duplicateWarning: m.duplicate_warning,
        };
      }),
    );
  }
}
