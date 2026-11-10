import express, { Request, Response } from 'express';
import { randomBytes } from 'crypto';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';

/** Share a wishlist as a read-only link. The owner side is mounted behind requireUser; the shared view is public. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };

router.get('/user/wishlist/share', async (req: Request, res: Response) => {
  try { res.json({ token: (await client.query(`SELECT token FROM wishlist_shares WHERE userid = $1`, [req.userId])).rows[0]?.token ?? null }); } catch (err) { fail(res, err); }
});

// Creating a link twice returns the same one, so a link already sent to a friend keeps working.
router.post('/user/wishlist/share', async (req: Request, res: Response) => {
  try {
    const token = randomBytes(24).toString('base64url');
    const r = await client.query(
      `INSERT INTO wishlist_shares (userid, token) VALUES ($1, $2) ON CONFLICT (userid) DO UPDATE SET userid = EXCLUDED.userid RETURNING token`, [req.userId, token]);
    res.status(201).json({ token: r.rows[0].token });
  } catch (err) { fail(res, err); }
});

router.delete('/user/wishlist/share', async (req: Request, res: Response) => {
  try { await client.query(`DELETE FROM wishlist_shares WHERE userid = $1`, [req.userId]); res.json({ token: null }); } catch (err) { fail(res, err); }
});

router.get('/wishlist/shared/:token', async (req: Request, res: Response) => {
  const token = String(req.params.token);
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return res.status(404).json({ error: 'This wishlist is not shared.' });
  try {
    const owner = (await client.query(
      `SELECT u.userid, split_part(u.username, ' ', 1) AS first_name FROM wishlist_shares s JOIN users u ON u.userid = s.userid
       WHERE s.token = $1 AND u.deleted_at IS NULL AND u.disabled_at IS NULL`, [token])).rows[0];
    if (!owner) return res.status(404).json({ error: 'This wishlist is not shared.' });
    const items = (await client.query(
      `SELECT p.productid, p.title, p.price, p.discount, p.stock, COALESCE(pp.stars, 0) AS stars, i.imglink, i.imgalt
       FROM wishlistitems w JOIN products p ON p.productid = w.productid AND p.archived_at IS NULL
       JOIN productimages i ON i.productid = p.productid AND i.isprimary LEFT JOIN productparams pp ON pp.productid = p.productid
       WHERE w.userid = $1 ORDER BY w.wishlistitemid DESC LIMIT 100`, [owner.userid])).rows;
    // Only a first name and what they want: no email, no address, no account number.
    res.set('Cache-Control', 'private, no-store').json({ owner: owner.first_name, items });
  } catch (err) { fail(res, err); }
});

export default router;
