import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { APP_CONFIG, type AppConfig } from '../config/env';

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly s3: S3Client | null;
  private readonly bucket: string;
  private readonly ttlSeconds: number;
  private bucketEnsured = false;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.bucket = config.s3.bucket;
    this.ttlSeconds = config.s3.signedUrlTtlSeconds;
    if (config.s3.endpoint) {
      this.s3 = new S3Client({
        endpoint: config.s3.endpoint,
        region: config.s3.region,
        forcePathStyle: config.s3.forcePathStyle,
        credentials: {
          accessKeyId: config.s3.accessKey,
          secretAccessKey: config.s3.secretKey,
        },
      });
    } else {
      this.s3 = null;
    }
  }

  async ensureBucket(): Promise<void> {
    if (!this.s3 || this.bucketEnsured) return;
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
      this.bucketEnsured = true;
    } catch {
      await this.s3.send(new CreateBucketCommand({ Bucket: this.bucket }));
      this.bucketEnsured = true;
      this.logger.log(`Created private bucket ${this.bucket}`);
    }
  }

  async putObject(key: string, body: Buffer, contentType: string): Promise<void> {
    if (!this.s3) {
      throw new Error('Object storage S3_ENDPOINT is not configured.');
    }
    await this.ensureBucket();
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    if (!this.s3) {
      throw new Error('Object storage S3_ENDPOINT is not configured.');
    }
    await this.ensureBucket();
    const res = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!res.Body) {
      throw new Error(`Empty object body for key ${key}`);
    }
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async deleteObject(key: string): Promise<void> {
    if (!this.s3) return;
    await this.ensureBucket();
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async createSignedUploadUrl(key: string, contentType: string): Promise<{ url: string; expiresIn: number }> {
    if (!this.s3) {
      throw new Error('Object storage S3_ENDPOINT is not configured.');
    }
    await this.ensureBucket();
    const cmd = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: contentType,
    });
    const url = await getSignedUrl(this.s3, cmd, { expiresIn: this.ttlSeconds });
    return { url, expiresIn: this.ttlSeconds };
  }

  async createSignedReadUrl(key: string): Promise<{ url: string; expiresIn: number }> {
    if (!this.s3) {
      throw new Error('Object storage S3_ENDPOINT is not configured.');
    }
    await this.ensureBucket();
    const cmd = new GetObjectCommand({ Bucket: this.bucket, Key: key });
    const url = await getSignedUrl(this.s3, cmd, { expiresIn: this.ttlSeconds });
    return { url, expiresIn: this.ttlSeconds };
  }

  async ping(): Promise<boolean> {
    if (!this.s3) return false;
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
      return true;
    } catch {
      return false;
    }
  }
}
