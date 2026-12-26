import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client, withTransaction } from '../data/DB';
import { verifyUnsubscribeToken } from '../lib/auth';
import { addItemsToCart } from '../lib/cartItems';
import { toHttp } from '../lib/errors';
import { badRequest } from '../lib/http';

const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };

// ---- email preferences -------------------------------------------------------------------

router.post('/user/preferences', checkSchema({ promotional: { in: ['body'], isBoolean: true, toBoolean: true } }), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  try {
    await client.query(`UPDATE users SET promotional = $2 WHERE userid = $1`, [req.userId, matchedData(req).promotional]);
    res.status(200).json({ promotional: matchedData(req).promotional });
  } catch (err) { fail(res, err); }
});

// Public: the link in a marketing email. The signed token is the credential.
router.post('/user/unsubscribe', checkSchema({ token: { in: ['body'], isString: true, isLength: { options: { min: 20, max: 600 } } } }), async (req: Request, res: Response) => {
  const v = validationResult(req);
  const uid = v.isEmpty() ? verifyUnsubscribeToken(matchedData(req).token) : null;
  if (!uid) return res.status(400).json({ error: 'This unsubscribe link is not valid' });
  try {
    await client.query(`UPDATE users SET promotional = false WHERE userid = $1`, [uid]);
    res.status(200).json({ message: 'You have been unsubscribed' });
  } catch (err) { fail(res, err); }
});

// ---- wishlist -> cart --------------------------------------------------------------------

/**
 * Moves a saved item into the cart when there is no choice to make (no options, or exactly
 * one available colour and size). Otherwise answers 409 NEEDS_OPTIONS so the page can send
 * the customer to the product to choose.
 */
router.post('/user/wishlist/move-to-cart', checkSchema({ wishlistItemID: { in: ['body'], isInt: { options: { min: 1 } }, toInt: true } }), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  try {
    const out = await withTransaction(async conn => {
      const w = (await conn.query(`SELECT productid FROM wishlistitems WHERE wishlistitemid = $1 AND userid = $2`, [matchedData(req).wishlistItemID, req.userId])).rows[0];
      if (!w) return { status: 404, body: { error: 'Item not found in your wishlist' } };
      const p = (await conn.query(`SELECT stock, archived_at FROM products WHERE productid = $1`, [w.productid])).rows[0];
      if (!p || p.archived_at) return { status: 404, body: { error: 'This product is no longer available' } };
      if (p.stock <= 0) return { status: 409, body: { error: 'This product is out of stock', code: 'OUT_OF_STOCK' } };
      const colors = (await conn.query(`SELECT colorid FROM productcolors WHERE productid = $1`, [w.productid])).rows;
      const sizes = (await conn.query(`SELECT sizeid FROM productsizes WHERE productid = $1 AND instock`, [w.productid])).rows;
      const sizeCount = (await conn.query(`SELECT COUNT(*)::int AS n FROM productsizes WHERE productid = $1`, [w.productid])).rows[0].n;
      if (colors.length > 1 || sizes.length > 1 || (sizeCount > 0 && sizes.length === 0)) {
        return { status: 409, body: { error: 'Choose a colour and size on the product page', code: 'NEEDS_OPTIONS', productid: w.productid } };
      }
      const r = await addItemsToCart(conn, req.userId as number, [{ productID: w.productid, colorID: colors[0]?.colorid ?? 0, sizeID: sizes[0]?.sizeid ?? 0, quantity: 1 }]);
      if (!r.added) return { status: 409, body: { error: 'Could not add this item', code: 'NEEDS_OPTIONS', productid: w.productid } };
      await conn.query(`DELETE FROM wishlistitems WHERE wishlistitemid = $1 AND userid = $2`, [matchedData(req).wishlistItemID, req.userId]);
      return { status: 200, body: { moved: true, productid: w.productid } };
    });
    res.status(out.status).json(out.body);
  } catch (err) { fail(res, err); }
});

// ---- blog ---------------------------------------------------------------------------------

router.get('/articles/:id', checkSchema({ id: { in: ['params'], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true } }), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(404).json({ error: 'Article not found' });
  try {
    const { rows } = await client.query(`SELECT article_id, category, title, imglink, imgalt, author, published_date, content FROM articles WHERE article_id = $1 AND published_date IS NOT NULL`, [matchedData(req).id]);
    if (!rows[0]) return res.status(404).json({ error: 'Article not found' });
    res.json({ data: rows[0] });
  } catch (err) { fail(res, err); }
});

export default router;
