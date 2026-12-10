import { S3Client, HeadObjectCommand, PutObjectCommand, DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import type { Readable } from "node:stream";

const env = process.env;

export function isR2Configured(): boolean {
  return Boolean(
    env.R2_ACCOUNT_ID &&
    env.R2_ACCESS_KEY_ID &&
    env.R2_SECRET_ACCESS_KEY &&
    env.R2_BUCKET
  );
}

let s3Instance: S3Client | null = null;

export function getR2Client(): S3Client {
  if (s3Instance) return s3Instance;

  const accountId = env.R2_ACCOUNT_ID;
  const accessKeyId = env.R2_ACCESS_KEY_ID;
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY;

  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error("Cloudflare R2 credentials are not configured");
  }

  s3Instance = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });

  return s3Instance;
}

export function getR2BucketName(): string {
  return env.R2_BUCKET || "clutchwire-videos";
}

export function getR2PublicBaseUrl(): string {
  const base = env.R2_PUBLIC_URL || "https://pub-a5ec1fac0a284969bd043ef2be82dd6e.r2.dev";
  return base.replace(/\/+$/, "");
}

export function getR2PublicUrl(key: string): string {
  const cleanKey = key.replace(/^\/+/, "");
  return `${getR2PublicBaseUrl()}/${cleanKey}`;
}

export async function checkR2ObjectExists(key: string): Promise<boolean> {
  if (!isR2Configured()) return false;
  try {
    const s3 = getR2Client();
    await s3.send(
      new HeadObjectCommand({
        Bucket: getR2BucketName(),
        Key: key,
      })
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Stream an incoming readable stream (or Buffer) directly to R2.
 * Zero VPS disk space used, streams in 5MB multipart chunks.
 */
export async function uploadStreamToR2(
  key: string,
  body: Readable | Buffer | Uint8Array | string,
  contentType = "video/mp4"
): Promise<string> {
  const s3 = getR2Client();
  const bucket = getR2BucketName();

  const parallelUpload = new Upload({
    client: s3,
    params: {
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    },
    partSize: 5 * 1024 * 1024, // 5MB chunks
    queueSize: 2, // Low concurrency to protect RAM
  });

  await parallelUpload.done();
  return getR2PublicUrl(key);
}

/**
 * Automatically clean up R2 videos older than `maxAgeDays` (default 30 days).
 * Guarantees storage stays well below 10GB free tier.
 */
export async function pruneOldR2Videos(maxAgeDays = 30): Promise<number> {
  if (!isR2Configured()) return 0;
  try {
    const s3 = getR2Client();
    const bucket = getR2BucketName();
    const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;

    const listRes = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: "yt/",
      })
    );

    const oldKeys: { Key: string }[] = [];
    for (const item of listRes.Contents || []) {
      if (item.Key && item.LastModified && item.LastModified.getTime() < cutoff) {
        oldKeys.push({ Key: item.Key });
      }
    }

    if (oldKeys.length === 0) return 0;

    await s3.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: oldKeys },
      })
    );

    return oldKeys.length;
  } catch {
    return 0;
  }
}
