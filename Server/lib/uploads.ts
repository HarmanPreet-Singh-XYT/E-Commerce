import express, { NextFunction, Request, Response } from 'express';
import sharp from 'sharp';
import { randomBytes } from 'crypto';
import path from 'path';
import { client } from '../data/DB';
import { getStorage, uploadDir } from './storage';
import { keyedLimiter } from '../middleware/rateLimit';

/**
 * Image uploads for product photos, banners and blog pictures. Files are checked by their actual bytes (never by the
 * name or declared type the browser sent), then re-encoded: turned upright, shrunk to at most 2000px, converted to WebP and
 * stripped of camera metadata (including GPS location). Smaller copies for fast page loads and a 1200x630 crop for social
 * previews are made alongside. The database stores one short `/uploads/<id>.webp` reference; the other sizes are found by name.
 */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const UPLOAD_IMAGE_REF = /^\/uploads\/[a-f0-9]{32}\.(jpg|png|gif|webp)$/;
/** DISABLE_UPLOADS=true turns off picking files from a computer everywhere: only pasted links work. Pictures already uploaded keep being served. */
export const uploadsDisabled = (): boolean => /^(1|true|yes|on)$/i.test((process.env.DISABLE_UPLOADS ?? '').trim());
export const UPLOADS_OFF_MESSAGE = 'Image uploads are turned off on this store. Paste a link to the image instead.';
export { uploadDir };
export const UPLOAD_REF = /^\/uploads\/[a-f0-9]{32}\.(jpg|png|gif|webp|pdf)$/;
export const UPLOAD_NAME = /^[a-f0-9]{32}(_w400|_w800|_og)?\.(jpg|png|gif|webp|pdf)$/;
/** Largest edge of the stored picture, and the widths of the smaller copies served to listings and thumbnails. */
export const FULL_EDGE = 2000;
export const WIDTHS = [400, 800] as const;
export const OG_SIZE = { width: 1200, height: 630 } as const;
const MAX_PIXELS = 40_000_000; // refuses decompression bombs: a tiny file that unpacks to gigabytes
export const CONTENT_TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf' };

/** JPEG, PNG, GIF and WebP only. SVG is deliberately left out: it can carry scripts. */
export const detectImage = (b: Buffer): 'jpg' | 'png' | 'gif' | 'webp' | null => {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.subarray(0, 4).toString('latin1') === 'GIF8') return 'gif';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
};

/** A picture shipped with the storefront (Client/public/assets); the seed data points at these. No ".." segments. */
const BUNDLED_IMAGE_REF = /^\/assets\/(?:[\w-]+\/)*[\w-]+\.(?:jpe?g|png|webp|gif)$/i;

/** What an image link may be: a file uploaded here, one shipped with the storefront, or a full http(s) link. */
export const isImageRef = (v: unknown): boolean => {
  if (typeof v !== 'string' || v.length > 255) return false;
  if (UPLOAD_IMAGE_REF.test(v) || BUNDLED_IMAGE_REF.test(v)) return true;
  try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; }
};
export const IMAGE_REF_MESSAGE = 'Upload an image, or use a full http(s) link';

/** Decodes, normalises and resizes. Throws if the bytes are not really a readable picture. */
export const processImage = async (input: Buffer) => {
  const source = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: 'error' }); // first frame only: animation is flattened
  const full = await source.clone().rotate().resize({ width: FULL_EDGE, height: FULL_EDGE, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  const { width = 0, height = 0 } = await sharp(full).metadata();
  const sizes = await Promise.all(WIDTHS.map(async w => [`_w${w}.webp`, await sharp(full).resize({ width: w, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer()] as const));
  const og = await sharp(full).resize(OG_SIZE.width, OG_SIZE.height, { fit: 'cover', position: 'attention' }).flatten({ background: '#ffffff' }).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
  return { files: [['.webp', full] as const, ...sizes, ['_og.jpg', og] as const], width, height };
};

export const saveImage = async (buf: Buffer): Promise<{ url: string; width: number; height: number }> => {
  if (!detectImage(buf)) throw Object.assign(new Error('Unsupported image'), { status: 415 });
  let out: Awaited<ReturnType<typeof processImage>>;
  try { out = await processImage(buf); } catch { throw Object.assign(new Error('Unreadable image'), { status: 415 }); }
  const id = randomBytes(16).toString('hex');
  const storage = getStorage();
  const written: string[] = [];
  try {
    for (const [suffix, data] of out.files) { await storage.put(`${id}${suffix}`, data, CONTENT_TYPES[suffix.split('.').pop() as string]); written.push(`${id}${suffix}`); }
  } catch (err) {
    await storage.remove(written).catch(() => {}); // never leave half a set behind
    throw err;
  }
  return { url: `/uploads/${id}.webp`, width: out.width, height: out.height };
};

/** Saves a PDF document for an onboarding answer. Served as an attachment, never rendered inline. */
export const saveDocument = async (buf: Buffer): Promise<{ url: string }> => {
  if (buf.length < 5 || buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw Object.assign(new Error('Unsupported document'), { status: 415 });
  const id = randomBytes(16).toString('hex');
  await getStorage().put(`${id}.pdf`, buf, 'application/pdf');
  return { url: `/uploads/${id}.pdf` };
};

const tooBigDocument = (req: Request, res: Response, next: NextFunction) =>
  Number(req.headers['content-length'] ?? 0) > MAX_DOCUMENT_BYTES ? res.status(413).json({ error: 'Documents can be at most 10 MB.' }) : next();
const rawDocument = express.raw({ type: ['application/pdf'], limit: MAX_DOCUMENT_BYTES });

/** POST with PDF bytes. Mount behind authentication like the image upload. */
export const documentHandlers = [
  (_req: Request, res: Response, next: NextFunction) => (uploadsDisabled() ? res.status(403).json({ error: UPLOADS_OFF_MESSAGE, code: 'UPLOADS_DISABLED' }) : next()),
  keyedLimiter(20, 60 * 60, req => (req.userId ? `document:${req.userId}` : undefined), 'Too many uploads. Please try again later.'),
  tooBigDocument, rawDocument,
  async (req: Request, res: Response) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(415).json({ error: 'Send a PDF.' });
    try { res.status(201).json(await saveDocument(req.body)); }
    catch (err: any) {
      if (err.status === 415) return res.status(415).json({ error: 'That file is not a readable PDF.' });
      console.error(err);
      res.status(500).json({ error: 'Could not save the document.' });
    }
  },
];

/** Deletes an uploaded file once nothing in the catalogue points at it any more. Best effort: a leftover file is harmless. */
export const removeUploadIfOrphan = async (ref: string | null | undefined): Promise<void> => {
  if (!ref || !UPLOAD_REF.test(ref)) return;
  try {
    const used = await client.query(
      `SELECT 1 FROM productimages WHERE imglink = $1
       UNION ALL SELECT 1 FROM banners WHERE imglink = $1
       UNION ALL SELECT 1 FROM articles WHERE imglink = $1
       UNION ALL SELECT 1 FROM conversation_messages WHERE image = $1
       UNION ALL SELECT 1 FROM sellers WHERE profile_image_url = $1 OR banner_url = $1
       UNION ALL SELECT 1 FROM campaign_banners WHERE image_url = $1
       LIMIT 1`, [ref]);
    if (used.rowCount) return;
    const base = path.basename(ref).replace(/\.[a-z]+$/, '');
    await getStorage().remove(['.webp', '.jpg', '.png', '.gif', '_w400.webp', '_w800.webp', '_og.jpg'].map(suffix => `${base}${suffix}`));
  } catch { /* already gone */ }
};

const limiter = keyedLimiter(40, 60 * 60, req => (req.userId ? `upload:${req.userId}` : undefined), 'Too many uploads. Please try again later.');
const tooBig = (req: Request, res: Response, next: NextFunction) =>
  Number(req.headers['content-length'] ?? 0) > MAX_UPLOAD_BYTES ? res.status(413).json({ error: 'Images can be at most 5 MB.' }) : next();
const rawImage = express.raw({ type: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'], limit: MAX_UPLOAD_BYTES });

/** POST /uploads/image with the image bytes as the request body. Mount behind whatever decides who may upload. */
export const uploadHandlers = [(_req: Request, res: Response, next: NextFunction) => (uploadsDisabled() ? res.status(403).json({ error: UPLOADS_OFF_MESSAGE, code: 'UPLOADS_DISABLED' }) : next()), limiter, tooBig, rawImage, async (req: Request, res: Response) => {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(415).json({ error: 'Send a JPEG, PNG, GIF or WebP image.' });
  try {
    res.status(201).json(await saveImage(req.body));
  } catch (err: any) {
    if (err.status === 415) return res.status(415).json({ error: 'That file is not a readable JPEG, PNG, GIF or WebP image.' });
    console.error(err);
    res.status(500).json({ error: 'Could not save the image.' });
  }
}];

/** Public: serves an uploaded file. The name is a random hex string, so there is nothing to guess or traverse.
 *  A smaller copy that does not exist (pictures uploaded before resizing existed) falls back to the original. */
export const serveUpload = async (req: Request, res: Response) => {
  const name = String(req.params.name);
  if (!UPLOAD_NAME.test(name)) return res.status(404).json({ error: 'Not found' });
  const id = name.slice(0, 32);
  const storage = getStorage();
  try {
    let file: string | undefined;
    for (const candidate of [name, ...['webp', 'jpg', 'png', 'gif'].map(e => `${id}.${e}`)]) if (await storage.exists(candidate)) { file = candidate; break; }
    if (!file) return res.status(404).json({ error: 'Not found' });
    // With a CDN in front of the bucket, send browsers there instead of carrying the bytes ourselves.
    const direct = storage.publicUrl(file);
    if (direct) return res.redirect(302, direct);
    const stored = await storage.read(file);
    if (!stored) return res.status(404).json({ error: 'Not found' });
    res.set({ 'Content-Type': CONTENT_TYPES[file.split('.').pop() as string], 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'cross-origin' });
    if (file.endsWith('.pdf')) res.set('Content-Disposition', 'attachment; filename="document.pdf"');
    if (Buffer.isBuffer(stored.body)) return void res.end(stored.body);
    if (stored.length) res.set('Content-Length', String(stored.length));
    stored.body.on('error', () => res.destroy()).pipe(res);
  } catch (err) {
    console.error('serving upload failed', err);
    if (!res.headersSent) res.status(502).json({ error: 'Could not load the image.' });
  }
};

/** Public: lets the pages know whether to offer an "Upload image" button. */
export const uploadSettings = (_req: Request, res: Response) => { res.json({ enabled: !uploadsDisabled(), maxBytes: MAX_UPLOAD_BYTES }); };
