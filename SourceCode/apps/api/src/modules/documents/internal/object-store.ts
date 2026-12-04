import { Readable } from 'node:stream';
import {
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { AppConfig } from '../../../infrastructure/app-config.js';

/** Signed-URL access to the object store; the API never streams file bytes itself (§6.6). */
export interface ObjectStore {
  presignUpload(key: string, contentType: string, sizeBytes: number, expiresIn: number): Promise<string>;
  presignDownload(key: string, expiresIn: number): Promise<string>;
  /** The stored file, read by the server to hash and scan it (increment 68); null when missing. */
  read(key: string): Promise<Readable | null>;
  /** C7: a multipart upload for a large file from the mobile app; its upload id. */
  startMultipart(key: string, contentType: string): Promise<string>;
  /** C7: a signed URL the device PUTs one part to (1 to 10,000). */
  presignPart(key: string, uploadId: string, partNumber: number, expiresIn: number): Promise<string>;
  /** C7: the parts the store holds, in order. */
  listParts(key: string, uploadId: string): Promise<StoredPart[]>;
  /** C7: joins the parts into the object. */
  completeMultipart(key: string, uploadId: string, parts: readonly StoredPart[]): Promise<void>;
}

export interface StoredPart {
  readonly partNumber: number;
  readonly etag: string;
  readonly size: number;
}
export const OBJECT_STORE = Symbol('OBJECT_STORE');

/**
 * S3 implementation. In AWS it uses the task role (no keys); locally it points at the dev stack's
 * S3-compatible store with keys from `.env` (ADR-0010).
 */
export class S3ObjectStore implements ObjectStore {
  private readonly client: S3Client;

  constructor(private readonly config: AppConfig) {
    const credentials =
      config.S3_ACCESS_KEY && config.S3_SECRET_KEY
        ? { accessKeyId: config.S3_ACCESS_KEY, secretAccessKey: config.S3_SECRET_KEY }
        : undefined;
    this.client = new S3Client({
      region: config.S3_REGION,
      ...(config.S3_ENDPOINT ? { endpoint: config.S3_ENDPOINT, forcePathStyle: true } : {}),
      ...(credentials ? { credentials } : {}),
    });
  }

  presignUpload(key: string, contentType: string, sizeBytes: number, expiresIn: number): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.config.S3_BUCKET,
      Key: key,
      ContentType: contentType,
      ContentLength: sizeBytes,
      // CPS-024 (client defects 2026-11): no ServerSideEncryption here. The presigner never moves the
      // x-amz-server-side-encryption header into the URL, so a signed 'aws:kms' made S3 expect that
      // header on the browser's PUT; the browser sends only Content-Type, S3 answered 403 and the
      // upload failed on AWS (not locally, where S3_ENDPOINT left it out). The documents bucket's
      // default encryption (SSE-KMS with the platform key, Terraform) encrypts every object anyway,
      // and with that key rather than the AWS-managed aws/s3 key an explicit 'aws:kms' would choose.
    });
    return getSignedUrl(this.client, command, { expiresIn });
  }

  async read(key: string): Promise<Readable | null> {
    try {
      const out = await this.client.send(new GetObjectCommand({ Bucket: this.config.S3_BUCKET, Key: key }));
      return out.Body instanceof Readable ? out.Body : null;
    } catch (err) {
      if (err instanceof Error && (err.name === 'NoSuchKey' || err.name === 'NotFound')) return null;
      throw err;
    }
  }

  async startMultipart(key: string, contentType: string): Promise<string> {
    // As presignUpload: the bucket's default encryption applies (CPS-024).
    const out = await this.client.send(
      new CreateMultipartUploadCommand({ Bucket: this.config.S3_BUCKET, Key: key, ContentType: contentType }),
    );
    if (!out.UploadId) throw new Error('The object store returned no upload id');
    return out.UploadId;
  }

  presignPart(key: string, uploadId: string, partNumber: number, expiresIn: number): Promise<string> {
    const command = new UploadPartCommand({
      Bucket: this.config.S3_BUCKET,
      Key: key,
      UploadId: uploadId,
      PartNumber: partNumber,
    });
    return getSignedUrl(this.client, command, { expiresIn });
  }

  async listParts(key: string, uploadId: string): Promise<StoredPart[]> {
    const parts: StoredPart[] = [];
    let marker: string | undefined;
    for (;;) {
      const out = await this.client.send(
        new ListPartsCommand({
          Bucket: this.config.S3_BUCKET,
          Key: key,
          UploadId: uploadId,
          ...(marker ? { PartNumberMarker: marker } : {}),
        }),
      );
      for (const p of out.Parts ?? [])
        if (p.PartNumber && p.ETag) parts.push({ partNumber: p.PartNumber, etag: p.ETag, size: p.Size ?? 0 });
      if (!out.IsTruncated || !out.NextPartNumberMarker) break;
      marker = out.NextPartNumberMarker;
    }
    return parts.sort((a, b) => a.partNumber - b.partNumber);
  }

  async completeMultipart(key: string, uploadId: string, parts: readonly StoredPart[]): Promise<void> {
    await this.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.config.S3_BUCKET,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
      }),
    );
  }

  presignDownload(key: string, expiresIn: number): Promise<string> {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.config.S3_BUCKET, Key: key }), {
      expiresIn,
    });
  }
}
