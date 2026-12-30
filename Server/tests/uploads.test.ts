import { mkdtempSync, existsSync, readdirSync, writeFileSync, readFileSync } from 'fs';
import sharp from 'sharp';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { api, app, db, makeUser, resetData } from './helpers';
import { isImageRef } from '../lib/uploads';

process.env.UPLOAD_DIR = mkdtempSync(path.join(os.tmpdir(), 'uploads-test-'));
beforeEach(resetData);

// Real (tiny) pictures: uploads are decoded and re-encoded, so a file that merely starts with the right bytes is not enough.
let PNG: Buffer, JPG: Buffer, WEBP: Buffer;
const solid = (width: number, height: number, c = { r: 200, g: 30, b: 30 }) => sharp({ create: { width, height, channels: 3, background: c } });
beforeAll(async () => {
  PNG = await solid(64, 48).png().toBuffer();
  JPG = await solid(64, 48).jpeg().toBuffer();
  WEBP = await solid(64, 48).webp().toBuffer();
});
const dims = async (ref: string, suffix = '.webp') => { const f = path.join(process.env.UPLOAD_DIR as string, `${path.basename(ref, '.webp')}${suffix}`); return { ...(await sharp(f).metadata()), file: f }; };

const upload = (url: string, body: Buffer | string, type: string, token?: string) => {
  const r = request(app).post(url).set('x-api-secret', process.env.API_SECRET as string).set('Content-Type', type);
  if (token) r.set('x-user-token', token);
  return r.send(body);
};
const makeSeller = async () => {
  const admin = await makeUser('admin'); const user = await makeUser();
  const a = await api.post('/api/seller/apply', { accept_terms: true, company_name: 'TEST Uploader' }, user.token);
  await api.post(`/api/admin/sellers/${a.body.seller_id}/status`, { status: 'approved' }, admin.token);
  return { admin, user, sellerId: a.body.seller_id as number };
};
const category = async () => (await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid;

describe('image uploads', () => {
  it('stores a valid image, serves it back, and uses the stored reference on a new product', async () => {
    const s = await makeSeller();
    const up = await upload('/api/seller/uploads/image', PNG, 'image/png', s.user.token);
    expect(up.status).toBe(201);
    expect(up.body.url).toMatch(/^\/uploads\/[a-f0-9]{32}\.webp$/);
    expect(up.body).toMatchObject({ width: 64, height: 48 });

    const got = await request(app).get(`/api/${up.body.url.slice(1)}`).set('x-api-secret', process.env.API_SECRET as string);
    expect(got.status).toBe(200);
    expect(got.headers['content-type']).toBe('image/webp');
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect((await sharp(got.body).metadata()).format).toBe('webp');

    const made = await api.post('/api/seller/products', { title: 'TEST Photo item', description: 'd', categoryID: await category(), price: 10, discount: 10, stock: 3, images: [{ link: up.body.url, alt: 'front' }] }, s.user.token);
    expect(made.status).toBe(201);
    expect((await db.query(`SELECT imglink FROM productimages WHERE productid = $1`, [made.body.productid])).rows[0].imglink).toBe(up.body.url);
  });

  it('accepts JPEG, PNG, GIF and WebP, judged by their bytes rather than the declared type, and stores them all as WebP', async () => {
    const s = await makeSeller();
    const gif = await solid(20, 20).gif().toBuffer();
    for (const [buf, type] of [[JPG, 'image/jpeg'], [WEBP, 'image/webp'], [gif, 'image/gif'], [JPG, 'image/png']] as const) {
      const r = await upload('/api/seller/uploads/image', buf, type, s.user.token);
      expect(r.status, type).toBe(201);
      expect(r.body.url).toMatch(/\.webp$/);
    }
  });

  it('shrinks big pictures and makes smaller copies plus a social-preview crop', async () => {
    const s = await makeSeller();
    const big = await solid(4000, 3000).jpeg({ quality: 60 }).toBuffer();
    const r = await upload('/api/seller/uploads/image', big, 'image/jpeg', s.user.token);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ width: 2000, height: 1500 });
    expect(await dims(r.body.url)).toMatchObject({ width: 2000, height: 1500, format: 'webp' });
    expect(await dims(r.body.url, '_w800.webp')).toMatchObject({ width: 800, height: 600 });
    expect(await dims(r.body.url, '_w400.webp')).toMatchObject({ width: 400, height: 300 });
    expect(await dims(r.body.url, '_og.jpg')).toMatchObject({ width: 1200, height: 630, format: 'jpeg' });
    // the smaller copies are served at their own addresses
    const w400 = await request(app).get(`/api/uploads/${path.basename(r.body.url, '.webp')}_w400.webp`).set('x-api-secret', process.env.API_SECRET as string);
    expect(w400.status).toBe(200);
    expect((await sharp(w400.body).metadata()).width).toBe(400);
    const og = await request(app).get(`/api/uploads/${path.basename(r.body.url, '.webp')}_og.jpg`).set('x-api-secret', process.env.API_SECRET as string);
    expect(og.headers['content-type']).toBe('image/jpeg');
  });

  it('never enlarges a small picture, and turns a sideways phone photo upright', async () => {
    const s = await makeSeller();
    const small = await upload('/api/seller/uploads/image', await solid(100, 80).png().toBuffer(), 'image/png', s.user.token);
    expect(await dims(small.body.url)).toMatchObject({ width: 100, height: 80 });
    expect(await dims(small.body.url, '_w800.webp')).toMatchObject({ width: 100 }); // no upscaling of the copies either
    // 100x50 stored with "rotate 90°" in its metadata displays as 50x100
    const sideways = await solid(100, 50).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const r = await upload('/api/seller/uploads/image', sideways, 'image/jpeg', s.user.token);
    expect(r.body).toMatchObject({ width: 50, height: 100 });
  });

  it('strips camera metadata such as location', async () => {
    const s = await makeSeller();
    const withExif = await solid(64, 64).jpeg().withExif({ IFD0: { Copyright: 'Secret Holder', Artist: 'Home Address 12' } }).toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeTruthy();
    const r = await upload('/api/seller/uploads/image', withExif, 'image/jpeg', s.user.token);
    for (const suffix of ['.webp', '_w400.webp', '_og.jpg']) {
      const f = (await dims(r.body.url, suffix)).file;
      expect((await sharp(f).metadata()).exif, suffix).toBeUndefined();
      expect(readFileSync(f).includes(Buffer.from('Secret Holder'))).toBe(false);
    }
  });

  it('refuses files that only pretend to be pictures, and decompression bombs', async () => {
    const s = await makeSeller();
    const fakeJpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
    expect((await upload('/api/seller/uploads/image', fakeJpeg, 'image/jpeg', s.user.token)).status).toBe(415);
    const bomb = await solid(8000, 8000).png({ compressionLevel: 9 }).toBuffer(); // 64 megapixels, a few KB on disk
    expect(bomb.length).toBeLessThan(5 * 1024 * 1024);
    expect((await upload('/api/seller/uploads/image', bomb, 'image/png', s.user.token)).status).toBe(415);
  });

  it('serves the original when a smaller copy was never made (pictures uploaded before resizing)', async () => {
    const id = 'c'.repeat(32);
    writeFileSync(path.join(process.env.UPLOAD_DIR as string, `${id}.png`), PNG);
    const r = await request(app).get(`/api/uploads/${id}_w400.webp`).set('x-api-secret', process.env.API_SECRET as string);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('image/png');
  });

  it('refuses anything that is not a safe image', async () => {
    const s = await makeSeller();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    expect((await upload('/api/seller/uploads/image', svg, 'image/svg+xml', s.user.token)).status).toBe(415);
    expect((await upload('/api/seller/uploads/image', Buffer.from('<html>not an image at all</html>'), 'image/png', s.user.token)).status).toBe(415);
    expect((await upload('/api/seller/uploads/image', 'plain text, long enough', 'text/plain', s.user.token)).status).toBe(415);
    expect((await upload('/api/seller/uploads/image', Buffer.alloc(0), 'image/png', s.user.token)).status).toBe(415);
    const tooLarge = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024 + 10)]);
    expect((await upload('/api/seller/uploads/image', tooLarge, 'image/png', s.user.token)).status).toBe(413);
  });

  it('is closed to customers, pending sellers and visitors', async () => {
    const customer = await makeUser();
    expect((await upload('/api/seller/uploads/image', PNG, 'image/png', customer.token)).status).toBe(404);
    expect((await upload('/api/seller/uploads/image', PNG, 'image/png')).status).toBe(401);
    const pending = await makeUser();
    await api.post('/api/seller/apply', { accept_terms: true, company_name: 'TEST Pending' }, pending.token);
    expect((await upload('/api/seller/uploads/image', PNG, 'image/png', pending.token)).status).toBe(403);
    expect((await upload('/api/admin/uploads/image', PNG, 'image/png', customer.token)).status).toBe(403);
  });

  it('lets an admin upload for banners, and rejects image links that are neither uploads nor http(s)', async () => {
    const a = await makeUser('admin');
    const up = await upload('/api/admin/uploads/image', JPG, 'image/jpeg', a.token);
    expect(up.status).toBe(201);
    const banner = { toptitle: 'TEST t', middletitle: 'm', bottomtitle: 'b', startprice: 1, buttontitle: 'go' };
    expect((await api.post('/api/admin/banners', { ...banner, imglink: up.body.url }, a.token)).status).toBe(201);
    for (const bad of ['/etc/passwd', '/uploads/../../etc/passwd', '/uploads/notahash.png', 'javascript:alert(1)', 'ftp://x.test/a.png', '//evil.test/a.png']) {
      expect((await api.post('/api/admin/banners', { ...banner, imglink: bad }, a.token)).status, bad).toBe(400);
    }
    await db.query(`DELETE FROM banners WHERE toptitle = 'TEST t'`);
  });

  it('only serves well-formed names', async () => {
    const get = (p: string) => request(app).get(`/api/uploads/${p}`).set('x-api-secret', process.env.API_SECRET as string);
    expect((await get('..%2F..%2Fetc%2Fpasswd')).status).toBe(404);
    expect((await get('nothex.png')).status).toBe(404);
    expect((await get(`${'a'.repeat(32)}.png`)).status).toBe(404); // well-formed but absent
  });

  it('removes the file when its image or product is deleted, but not while something else still uses it', async () => {
    const s = await makeSeller();
    const file = async () => (await upload('/api/seller/uploads/image', PNG, 'image/png', s.user.token)).body.url as string;
    const onDisk = (ref: string) => existsSync(path.join(process.env.UPLOAD_DIR as string, path.basename(ref)));
    const [a, b] = [await file(), await file()];
    const made = await api.post('/api/seller/products', { title: 'TEST Two photos', description: 'd', categoryID: await category(), price: 10, discount: 10, stock: 3, images: [{ link: a, alt: 'a' }, { link: b, alt: 'b' }] }, s.user.token);
    const imgs = (await db.query(`SELECT imageid, imglink FROM productimages WHERE productid = $1 ORDER BY imageid`, [made.body.productid])).rows;
    expect((await api.delete(`/api/seller/images/${imgs[1].imageid}`, {}, s.user.token)).status).toBe(200);
    expect(onDisk(b)).toBe(false);
    expect(onDisk(b.replace('.webp', '_og.jpg'))).toBe(false); // the other sizes go with it
    expect(onDisk(b.replace('.webp', '_w400.webp'))).toBe(false);
    expect(onDisk(a)).toBe(true);
    expect(onDisk(a.replace('.webp', '_og.jpg'))).toBe(true);
    expect((await api.delete(`/api/seller/products/${made.body.productid}`, {}, s.user.token)).status).toBe(200);
    expect(onDisk(a)).toBe(false);
    expect(readdirSync(process.env.UPLOAD_DIR as string).filter(f => f.startsWith(path.basename(a, '.webp')) || f.startsWith(path.basename(b, '.webp')))).toEqual([]);
  });
});

describe('turning uploads off (DISABLE_UPLOADS)', () => {
  const off = async (fn: () => Promise<void>) => {
    process.env.DISABLE_UPLOADS = 'true';
    try { await fn(); } finally { delete process.env.DISABLE_UPLOADS; }
  };

  it('tells the pages whether to offer the button', async () => {
    const ask = () => request(app).get('/api/upload-settings').set('x-api-secret', process.env.API_SECRET as string);
    expect((await ask()).body).toMatchObject({ enabled: true });
    await off(async () => expect((await ask()).body).toMatchObject({ enabled: false }));
    for (const v of ['1', 'TRUE', 'yes', 'on']) { process.env.DISABLE_UPLOADS = v; expect((await ask()).body.enabled, v).toBe(false); }
    for (const v of ['false', '0', '']) { process.env.DISABLE_UPLOADS = v; expect((await ask()).body.enabled, v).toBe(true); }
    delete process.env.DISABLE_UPLOADS;
  });

  it('refuses uploads from sellers and admins, but pasted links and existing pictures still work', async () => {
    const s = await makeSeller();
    const admin = await makeUser('admin');
    const existing = (await upload('/api/seller/uploads/image', PNG, 'image/png', s.user.token)).body.url as string;
    await off(async () => {
      const a = await upload('/api/seller/uploads/image', PNG, 'image/png', s.user.token);
      expect(a.status).toBe(403);
      expect(a.body).toMatchObject({ code: 'UPLOADS_DISABLED' });
      expect(a.body.error).toMatch(/paste a link/i);
      expect((await upload('/api/admin/uploads/image', PNG, 'image/png', admin.token)).status).toBe(403);

      const made = await api.post('/api/seller/products', { title: 'TEST Linked item', description: 'd', categoryID: await category(), price: 9, discount: 9, stock: 2, images: [{ link: 'https://images.example.com/a.jpg', alt: 'pasted' }] }, s.user.token);
      expect(made.status).toBe(201);
      expect((await api.post(`/api/seller/products/${made.body.productid}/images`, { link: 'https://images.example.com/b.jpg', alt: 'second' }, s.user.token)).status).toBe(201);
      // the picture uploaded earlier is still served, so existing products do not break
      const got = await request(app).get(`/api${existing}`).set('x-api-secret', process.env.API_SECRET as string);
      expect(got.status).toBe(200);
    });
    expect((await upload('/api/seller/uploads/image', PNG, 'image/png', s.user.token)).status).toBe(201); // back on once the switch is removed
  });
});

describe('pictures in messages', () => {
  it('lets a customer attach an uploaded picture (with or without text) and the seller see and answer with one', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const up = await upload('/api/messages/upload', PNG, 'image/png', buyer.token);
    expect(up.status).toBe(201);
    const start = await api.post('/api/messages', { seller_id: s.sellerId, subject: 'Damaged', body: '', image: up.body.url }, buyer.token);
    expect(start.status).toBe(201);
    const id = start.body.conversationid;
    const list = await api.get('/api/seller/conversations', s.user.token);
    expect(list.body.conversations[0].last_body).toBe('Sent a picture');
    const thread = await api.get(`/api/seller/conversations/${id}`, s.user.token);
    expect(thread.body.messages[0]).toMatchObject({ sender: 'customer', body: '', image: up.body.url });
    // The picture itself can be fetched.
    const file = await request(app).get(`/api/${up.body.url.slice(1)}`).set('x-api-secret', process.env.API_SECRET as string);
    expect(file.status).toBe(200);

    const sellerUp = await upload('/api/seller/uploads/image', JPG, 'image/jpeg', s.user.token);
    expect((await api.post(`/api/seller/conversations/${id}/reply`, { body: 'Sorry! Here is the return label.', image: sellerUp.body.url }, s.user.token)).status).toBe(201);
    expect((await api.get(`/api/messages/${id}`, buyer.token)).body.messages[1]).toMatchObject({ sender: 'seller', image: sellerUp.body.url });
  });

  it('refuses pictures from elsewhere, empty messages, and uploads from signed-out visitors', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const msg = { seller_id: s.sellerId, subject: 'Hello' };
    expect((await api.post('/api/messages', { ...msg, body: 'hi', image: 'https://evil.example/pixel.png' }, buyer.token)).status).toBe(400);
    expect((await api.post('/api/messages', { ...msg, body: 'hi', image: '/uploads/../../etc/passwd' }, buyer.token)).status).toBe(400);
    expect((await api.post('/api/messages', { ...msg, body: '' }, buyer.token)).status).toBe(400);
    expect((await upload('/api/messages/upload', PNG, 'image/png')).status).toBe(401);
    expect((await upload('/api/messages/upload', Buffer.from('not a picture'), 'image/png', buyer.token)).status).toBeGreaterThanOrEqual(400);
  });
});

describe('pictures shipped with the storefront', () => {
  it('are accepted as image links, but other local paths are not', () => {
    expect(isImageRef('/assets/images/products/clothes-1.jpg')).toBe(true);
    for (const bad of ['/assets/../secret.jpg', '/assets/icon.svg', '/etc/passwd', '//evil.test/a.jpg', 'javascript:alert(1)']) expect(isImageRef(bad)).toBe(false);
  });
});
