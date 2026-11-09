import { DeleteObjectsCommand, GetObjectCommand, HeadBucketCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { mkdir, readFile, stat, unlink, writeFile } from 'fs/promises';
import path from 'path';
import type { Readable } from 'stream';

/**
 * Where uploaded pictures are kept. The rest of the app only knows "put / exists / read / remove by file name", so the
 * same references (`/uploads/<id>.webp`) work on a local disk or in an S3 bucket and a store can move between them.
 *
 *   local (default)  UPLOAD_DIR            a folder on the server; must be a persistent volume
 *   s3               S3_BUCKET             AWS S3, or anything that speaks S3 (MinIO, Cloudflare R2, DigitalOcean Spaces)
 *                    S3_REGION             defaults to AWS_REGION, then us-east-1
 *                    S3_PREFIX             folder inside the bucket, default "uploads/"
 *                    S3_ENDPOINT           only for S3-compatible services
 *                    S3_FORCE_PATH_STYLE   "true" for MinIO and similar
 *                    S3_PUBLIC_URL         e.g. a CloudFront address; when set, browsers fetch pictures from there directly
 *                    credentials           the standard AWS ones (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY, or an IAM role)
 */
export interface StoredFile { body: Readable | Buffer; contentType?: string; length?: number }

export interface Storage {
  readonly kind: 'local' | 's3';
  put(name: string, data: Buffer, contentType: string): Promise<void>;
  exists(name: string): Promise<boolean>;
  read(name: string): Promise<StoredFile | null>;
  remove(names: string[]): Promise<void>;
  /** An address browsers can use directly, when the files are served by something other than this app. */
  publicUrl(name: string): string | undefined;
  describe(): string;
  /** Throws if the store cannot be used (wrong bucket, no permission...). */
  check(): Promise<void>;
}

export const uploadDir = () => process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads');

export const localStorage = (): Storage => ({
  kind: 'local',
  async put(name, data) {
    await mkdir(uploadDir(), { recursive: true });
    await writeFile(path.join(uploadDir(), name), data, { flag: 'wx' });
  },
  exists: name => stat(path.join(uploadDir(), name)).then(s => s.isFile(), () => false),
  async read(name) {
    try { const b = await readFile(path.join(uploadDir(), name)); return { body: b, length: b.length }; } catch { return null; }
  },
  async remove(names) { for (const n of names) await unlink(path.join(uploadDir(), n)).catch(() => {}); },
  publicUrl: () => undefined,
  describe: () => `local folder ${uploadDir()}`,
  async check() { await mkdir(uploadDir(), { recursive: true }); },
});

export interface S3Config { bucket: string; prefix: string; publicUrl?: string; region?: string }

const isNotFound = (err: any) => err?.name === 'NotFound' || err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404;

/** `client` is injectable so the behaviour can be tested without a bucket. */
export const s3Storage = (client: Pick<S3Client, 'send'>, cfg: S3Config): Storage => {
  const key = (name: string) => `${cfg.prefix}${name}`;
  return {
    kind: 's3',
    async put(name, data, contentType) {
      await client.send(new PutObjectCommand({
        Bucket: cfg.bucket, Key: key(name), Body: data, ContentType: contentType,
        // The name is a random id, so a file never changes: browsers and CDNs may keep it for a year.
        CacheControl: 'public, max-age=31536000, immutable',
      }));
    },
    async exists(name) {
      try { await client.send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: key(name) })); return true; } catch (err) { if (isNotFound(err)) return false; throw err; }
    },
    async read(name) {
      try {
        const r = await client.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key(name) }));
        return r.Body ? { body: r.Body as Readable, contentType: r.ContentType, length: r.ContentLength } : null;
      } catch (err) { if (isNotFound(err)) return null; throw err; }
    },
    async remove(names) {
      if (!names.length) return;
      // Deleting a key that does not exist is not an error in S3, so no existence check is needed.
      await client.send(new DeleteObjectsCommand({ Bucket: cfg.bucket, Delete: { Objects: names.map(n => ({ Key: key(n) })), Quiet: true } }));
    },
    publicUrl: name => (cfg.publicUrl ? `${cfg.publicUrl.replace(/\/$/, '')}/${key(name)}` : undefined),
    describe: () => `S3 bucket ${cfg.bucket} (prefix "${cfg.prefix}"${cfg.publicUrl ? `, public at ${cfg.publicUrl}` : ''})`,
    async check() { await client.send(new HeadBucketCommand({ Bucket: cfg.bucket })); },
  };
};

export const s3ConfigFromEnv = (env: NodeJS.ProcessEnv = process.env): S3Config | null => {
  const wanted = env.UPLOAD_STORAGE?.toLowerCase();
  if (wanted === 'local') return null;
  if (wanted !== 's3' && !env.S3_BUCKET) return null;
  if (!env.S3_BUCKET) throw new Error('UPLOAD_STORAGE=s3 needs S3_BUCKET to be set.');
  let prefix = (env.S3_PREFIX ?? 'uploads/').replace(/^\/+/, '');
  if (prefix && !prefix.endsWith('/')) prefix += '/';
  return { bucket: env.S3_BUCKET, prefix, publicUrl: env.S3_PUBLIC_URL || undefined, region: env.S3_REGION || env.AWS_REGION || 'us-east-1' };
};

const buildFromEnv = (): Storage => {
  const cfg = s3ConfigFromEnv();
  if (!cfg) return localStorage();
  const client = new S3Client({
    region: cfg.region,
    ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT } : {}),
    ...(process.env.S3_FORCE_PATH_STYLE === 'true' ? { forcePathStyle: true } : {}),
  });
  return s3Storage(client, cfg);
};

let current: Storage | undefined;
/** Chosen from the environment on first use. */
export const getStorage = (): Storage => (current ??= buildFromEnv());
/** Test hook: swap the storage (or pass undefined to choose from the environment again). */
export const setStorage = (s: Storage | undefined) => { current = s; };
