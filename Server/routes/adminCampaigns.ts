import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { isImageRef, IMAGE_REF_MESSAGE } from '../lib/uploads';

/** Scheduled campaign banners. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const id = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };

const fields = {
  title: { in: ['body' as const], isString: true as const, trim: true as const, isLength: { options: { min: 1, max: 120 } } },
  body: { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isString: true as const, trim: true as const, isLength: { options: { max: 500 } } },
  link_url: {
    in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isString: true as const, trim: true as const, isLength: { options: { max: 255 } },
    custom: { options: (v: unknown) => v === undefined || v === '' || (typeof v === 'string' && (/^\/(?!\/)/.test(v) || /^https?:\/\//i.test(v))) },
    errorMessage: 'Use a full http(s) link or a path starting with /',
  },
  image_url: { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, custom: { options: (v: unknown) => v === undefined || v === '' || isImageRef(v) }, errorMessage: IMAGE_REF_MESSAGE },
  placement: { in: ['body' as const], optional: true as const, isString: true as const, trim: true as const, isLength: { options: { max: 40 } } },
  starts_at: { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isISO8601: true as const },
  ends_at: { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isISO8601: true as const },
  priority: { in: ['body' as const], optional: true as const, isInt: { options: { min: -1000, max: 1000 } }, toInt: true as const },
  active: { in: ['body' as const], optional: true as const, isBoolean: true as const, toBoolean: true as const },
};

router.get('/campaigns', async (_req: Request, res: Response) => {
  try { res.json({ campaigns: (await client.query(`SELECT * FROM campaign_banners ORDER BY priority DESC, bannerid DESC`)).rows }); } catch (err) { fail(res, err); }
});

router.post('/campaigns', checkSchema(fields), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the campaign details' });
  const d = matchedData(req);
  try {
    const r = await client.query(
      `INSERT INTO campaign_banners (title, body, link_url, image_url, placement, starts_at, ends_at, priority, active)
       VALUES ($1,$2,$3,$4,$5,COALESCE($6::timestamptz, now()),$7::timestamptz,$8,$9) RETURNING *`,
      [d.title, d.body ?? null, d.link_url ?? null, d.image_url ?? null, d.placement ?? 'home_top', d.starts_at ?? null, d.ends_at ?? null, d.priority ?? 0, d.active ?? true]);
    res.status(201).json({ campaign: r.rows[0] });
  } catch (err) { fail(res, err); }
});

router.patch('/campaigns/:id', checkSchema({ id, ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { ...v, optional: true }])) } as never), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the campaign details' });
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE campaign_banners SET title = COALESCE($2,title), body = COALESCE($3,body), link_url = COALESCE($4,link_url),
              image_url = COALESCE($5,image_url), placement = COALESCE($6,placement), starts_at = COALESCE($7::timestamptz, starts_at),
              ends_at = CASE WHEN $8::timestamptz IS NULL THEN ends_at ELSE $8::timestamptz END, priority = COALESCE($9,priority), active = COALESCE($10,active)
       WHERE bannerid = $1 RETURNING *`,
      [d.id, d.title ?? null, d.body ?? null, d.link_url ?? null, d.image_url ?? null, d.placement ?? null, d.starts_at ?? null, d.ends_at ?? null, d.priority ?? null, d.active ?? null]);
    if (!r.rowCount) return res.status(404).json({ error: 'Campaign not found' });
    res.json({ campaign: r.rows[0] });
  } catch (err) { fail(res, err); }
});

router.delete('/campaigns/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try { await client.query(`DELETE FROM campaign_banners WHERE bannerid = $1`, [matchedData(req).id]); res.json({ ok: true }); } catch (err) { fail(res, err); }
});

export default router;
