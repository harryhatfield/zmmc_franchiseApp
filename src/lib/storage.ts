import "server-only";
import { Files } from "files-sdk";
import { neon } from "files-sdk/neon";
import { env } from "@/lib/env";

/**
 * Neon object storage, private bucket "uploads".
 *
 * Credentials come from the AWS-standard variables Neon injects for the branch
 * (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3, AWS_REGION).
 *
 * Rules for using it:
 * - Store the object key in Postgres, never the bytes.
 * - Keys start with the farm id (`farms/<farmId>/...`) so access follows farm scoping.
 * - The bucket is private: hand files out only through a permission-checked route,
 *   as a short-lived presigned URL.
 */
export const UPLOADS_BUCKET = "uploads";

let files: Files | undefined;

export function isStorageConfigured(): boolean {
  const config = env();
  return Boolean(config.AWS_ACCESS_KEY_ID && config.AWS_SECRET_ACCESS_KEY && config.AWS_ENDPOINT_URL_S3);
}

export function getUploads(): Files {
  if (!isStorageConfigured()) {
    throw new Error(
      "Object storage is not configured. Set AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and AWS_ENDPOINT_URL_S3 (run `neon env pull`).",
    );
  }
  if (!files) {
    const config = env();
    files = new Files({
      adapter: neon({
        bucket: UPLOADS_BUCKET,
        endpoint: config.AWS_ENDPOINT_URL_S3,
        region: config.AWS_REGION,
        accessKeyId: config.AWS_ACCESS_KEY_ID,
        secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
        defaultUrlExpiresIn: 300,
      }),
    });
  }
  return files;
}

/** Object key for a farm's file. Farm id first, so a key always shows whose file it is. */
export function farmObjectKey(farmId: string, ...parts: string[]): string {
  const safe = parts.map((p) => p.replace(/[^a-zA-Z0-9._-]/g, "_"));
  return ["farms", farmId, ...safe].join("/");
}
