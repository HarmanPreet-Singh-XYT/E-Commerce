import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';

/**
 * URL redirects.
 *
 * `router` is the public lookup the storefront calls when a page is not found. `adminRouter`
 * is mounted inside the admin router, so it inherits requireAdmin — mounting the admin
 * paths here instead would have skipped auth entirely.
 */
const router = express.Router();
const adminRouter = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const id = { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const };

/** Normalises a path so '/Product/5/' and '/product/5' are the same redirect. */
export const normalisePath = (raw: string): string => {
  let p = raw.trim();
  if (!p.startsWith('/')) p = `/${p}`;
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p.toLowerCase();
};

/** A destination must be an internal path or a well-formed http(s) URL, never javascript:. */
const validTarget = (target: string): boolean => {
  if (target.startsWith('/')) return !target.startsWith('//');
  try {
    const u = new URL(target);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
};

/**
 * Public lookup: the storefront asks what a missing path should become.
 *
 * Kept as a lookup rather than a server-side 3xx because the Next.js client owns routing;
 * it asks once when a page is not found and issues the redirect itself.
 */
router.get('/redirect', checkSchema({
  path: { in: ['query'], isString: true, trim: true, isLength: { options: { min: 1, max: 255 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const path = normalisePath(matchedData(req).path as string);
  try {
    const row = (await client.query(
      `SELECT redirectid, to_path, status FROM redirects WHERE lower(from_path) = $1 AND active LIMIT 1`, [path])).rows[0];
    if (!row) return res.status(404).json({ error: 'No redirect' });
    // Counted for the admin report; a failure here must not stop the redirect working.
    void client.query(`UPDATE redirects SET hits = hits + 1 WHERE redirectid = $1`, [row.redirectid]).catch(() => {});
    res.set('Cache-Control', 'public, max-age=300').json({ to: row.to_path, status: row.status });
  } catch (err) { fail(res, err); }
});

adminRouter.get('/redirects', async (_req: Request, res: Response) => {
  try {
    const redirects = (await client.query(
      `SELECT redirectid, from_path, to_path, status, hits, active, createdat FROM redirects
       ORDER BY active DESC, hits DESC, createdat DESC LIMIT 500`)).rows;
    res.json({ redirects });
  } catch (err) { fail(res, err); }
});

adminRouter.post('/redirects', checkSchema({
  fromPath: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 255 } } },
  toPath: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 500 } } },
  status: { in: ['body'], optional: true, isInt: { options: { min: 301, max: 302 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Enter both paths.' });
  const d = matchedData(req);
  if (!validTarget(d.toPath as string)) return res.status(400).json({ error: 'Send it to an internal path starting with /, or a full http(s) URL.' });
  try {
    const row = (await client.query(
      `INSERT INTO redirects (from_path, to_path, status) VALUES ($1,$2,$3) RETURNING redirectid`,
      [normalisePath(d.fromPath as string), d.toPath, d.status ?? 301])).rows[0];
    res.status(201).json({ redirectid: row.redirectid });
  } catch (err: any) {
    if (err?.code === '23505') return res.status(409).json({ error: 'A redirect already exists for that path.' });
    fail(res, err);
  }
});

adminRouter.patch('/redirects/:id', checkSchema({
  id,
  toPath: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { max: 500 } } },
  active: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
  status: { in: ['body'], optional: true, isInt: { options: { min: 301, max: 302 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  if (d.toPath !== undefined && !validTarget(d.toPath as string)) return res.status(400).json({ error: 'Send it to an internal path starting with /, or a full http(s) URL.' });
  try {
    const r = await client.query(
      `UPDATE redirects SET to_path = COALESCE($2, to_path), active = COALESCE($3, active), status = COALESCE($4, status)
       WHERE redirectid = $1 RETURNING redirectid`,
      [d.id, d.toPath ?? null, d.active ?? null, d.status ?? null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Redirect not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

adminRouter.delete('/redirects/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const r = await client.query(`DELETE FROM redirects WHERE redirectid = $1 RETURNING redirectid`, [matchedData(req).id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Redirect not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
export { adminRouter };
