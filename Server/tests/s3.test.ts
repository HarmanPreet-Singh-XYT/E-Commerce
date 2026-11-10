import { DeleteObjectsCommand, GetObjectCommand, HeadBucketCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { mkdtempSync } from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import request from 'supertest';
import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { api, app, db, makeUser, resetData } from './helpers';
import { getStorage, s3ConfigFromEnv, s3Storage, setStorage } from '../lib/storage';

process.env.UPLOAD_DIR = mkdtempSync(path.join(os.tmpdir(), 'uploads-s3-test-'));

/** Stands in for the AWS client: remembers objects and answers the few commands the app uses, like S3 does. */
const fakeS3 = () => {
  const objects = new Map<string, { body: Buffer; contentType?: string; cacheControl?: string }>();
  const calls: { command: string; input: any }[] = [];
  const notFound = () => Object.assign(new Error('NotFound'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } });
  return {
    objects, calls,
    send: async (cmd: any) => {
      const input = cmd.input;
      calls.push({ command: cmd.constructor.name, input });
      if (cmd instanceof PutObjectCommand) { objects.set(input.Key, { body: input.Body, contentType: input.ContentType, cacheControl: input.CacheControl }); return {}; }
      if (cmd instanceof HeadObjectCommand) { if (!objects.has(input.Key)) throw notFound(); return {}; }
      if (cmd instanceof GetObjectCommand) {
        const o = objects.get(input.Key);
        if (!o) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });
        return { Body: Readable.from(o.body), ContentType: o.contentType, ContentLength: o.body.length };
      }
      if (cmd instanceof DeleteObjectsCommand) { for (const k of input.Delete.Objects) objects.delete(k.Key); return {}; }
      if (cmd instanceof HeadBucketCommand) { if (input.Bucket !== 'shop-bucket') throw Object.assign(new Error('NoSuchBucket'), { name: 'NotFound' }); return {}; }
      throw new Error(`unexpected command ${cmd.constructor.name}`);
    },
  };
};

let PNG: Buffer;
beforeAll(async () => { PNG = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#2a6' } }).png().toBuffer(); });
beforeEach(resetData);
afterEach(() => setStorage(undefined));

const makeSeller = async () => {
  const admin = await makeUser('admin'); const user = await makeUser();
  const a = await api.post('/api/seller/apply', { accept_terms: true, company_name: 'TEST S3 Shop' }, user.token);
  await api.post(`/api/admin/sellers/${a.body.seller_id}/status`, { status: 'approved' }, admin.token);
  return { user };
};
const upload = (token: string) => request(app).post('/api/seller/uploads/image').set('x-api-secret', process.env.API_SECRET as string).set('x-user-token', token).set('Content-Type', 'image/png').send(PNG);
const get = (p: string) => request(app).get(`/api/uploads/${p}`).set('x-api-secret', process.env.API_SECRET as string).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', d => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });

describe('configuration', () => {
  it('stays on local disk unless S3 is asked for, and explains a half-finished setup', () => {
    expect(s3ConfigFromEnv({})).toBeNull();
    expect(s3ConfigFromEnv({ UPLOAD_STORAGE: 'local', S3_BUCKET: 'b' })).toBeNull();
    expect(() => s3ConfigFromEnv({ UPLOAD_STORAGE: 's3' })).toThrow(/S3_BUCKET/);
    expect(s3ConfigFromEnv({ S3_BUCKET: 'b' })).toMatchObject({ bucket: 'b', prefix: 'uploads/', region: 'us-east-1' });
    expect(s3ConfigFromEnv({ S3_BUCKET: 'b', S3_PREFIX: '/shop/img', AWS_REGION: 'eu-west-1', S3_PUBLIC_URL: 'https://cdn.example.com/' }))
      .toMatchObject({ prefix: 'shop/img/', region: 'eu-west-1', publicUrl: 'https://cdn.example.com/' });
    expect(getStorage().kind).toBe('local');
  });
});

describe('uploading to S3', () => {
  it('writes every size under the prefix with the right type and a one-year cache, and serves them back', async () => {
    const s3 = fakeS3();
    setStorage(s3Storage(s3, { bucket: 'shop-bucket', prefix: 'uploads/' }));
    const s = await makeSeller();
    const up = await upload(s.user.token);
    expect(up.status).toBe(201);
    const id = path.basename(up.body.url, '.webp');
    expect([...s3.objects.keys()].sort()).toEqual([`uploads/${id}.webp`, `uploads/${id}_og.jpg`, `uploads/${id}_w400.webp`, `uploads/${id}_w800.webp`]);
    expect(s3.objects.get(`uploads/${id}.webp`)).toMatchObject({ contentType: 'image/webp', cacheControl: 'public, max-age=31536000, immutable' });
    expect(s3.objects.get(`uploads/${id}_og.jpg`)!.contentType).toBe('image/jpeg');
    expect(s3.calls.every(c => c.input.Bucket === 'shop-bucket')).toBe(true);
    expect(path.isAbsolute(process.env.UPLOAD_DIR!) && require('fs').readdirSync(process.env.UPLOAD_DIR!).filter((f: string) => f.startsWith(id))).toEqual([]); // nothing on local disk

    const full = await get(`${id}.webp`);
    expect(full.status).toBe(200);
    expect(full.headers['content-type']).toBe('image/webp');
    expect(full.headers['content-length']).toBe(String(s3.objects.get(`uploads/${id}.webp`)!.body.length));
    expect((await sharp(full.body).metadata()).width).toBe(64);
    expect((await get(`${id}_og.jpg`)).headers['content-type']).toBe('image/jpeg');
    expect((await get(`${'e'.repeat(32)}.webp`)).status).toBe(404);
  });

  it('redirects browsers to the CDN when a public address is configured', async () => {
    const s3 = fakeS3();
    setStorage(s3Storage(s3, { bucket: 'shop-bucket', prefix: 'img/', publicUrl: 'https://cdn.example.com/' }));
    const s = await makeSeller();
    const id = path.basename((await upload(s.user.token)).body.url, '.webp');
    const r = await request(app).get(`/api/uploads/${id}_w400.webp`).set('x-api-secret', process.env.API_SECRET as string).redirects(0);
    expect(r.status).toBe(302);
    expect(r.headers.location).toBe(`https://cdn.example.com/img/${id}_w400.webp`);
    expect((await request(app).get(`/api/uploads/${'f'.repeat(32)}.webp`).set('x-api-secret', process.env.API_SECRET as string).redirects(0)).status).toBe(404); // no redirect to nothing
  });

  it('removes all the sizes from the bucket when the picture goes, but not while another product still uses it', async () => {
    const s3 = fakeS3();
    setStorage(s3Storage(s3, { bucket: 'shop-bucket', prefix: 'uploads/' }));
    const s = await makeSeller();
    const cat = (await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid;
    const url = (await upload(s.user.token)).body.url as string;
    const body = (t: string) => ({ title: t, description: 'd', categoryID: cat, price: 5, discount: 5, stock: 2, images: [{ link: url, alt: 'x' }] });
    const one = (await api.post('/api/seller/products', body('TEST S3 one'), s.user.token)).body.productid;
    const two = (await api.post('/api/seller/products', body('TEST S3 two'), s.user.token)).body.productid;
    expect((await api.delete(`/api/seller/products/${one}`, {}, s.user.token)).status).toBe(200);
    expect(s3.objects.size).toBe(4); // still used by the other product
    expect((await api.delete(`/api/seller/products/${two}`, {}, s.user.token)).status).toBe(200);
    expect(s3.objects.size).toBe(0);
  });

  it('cleans up a partial upload and reports failure when the bucket rejects a write', async () => {
    const s3 = fakeS3();
    let puts = 0;
    const flaky = { send: async (cmd: any) => { if (cmd instanceof PutObjectCommand && ++puts === 3) throw new Error('AccessDenied'); return s3.send(cmd); } };
    setStorage(s3Storage(flaky, { bucket: 'shop-bucket', prefix: 'uploads/' }));
    const s = await makeSeller();
    const r = await upload(s.user.token);
    expect(r.status).toBe(500);
    expect(s3.objects.size).toBe(0);
  });

  it('checks the bucket at startup and says what is wrong', async () => {
    await expect(s3Storage(fakeS3(), { bucket: 'shop-bucket', prefix: 'uploads/' }).check()).resolves.toBeUndefined();
    await expect(s3Storage(fakeS3(), { bucket: 'wrong-bucket', prefix: 'uploads/' }).check()).rejects.toThrow(/NoSuchBucket/);
  });
});
