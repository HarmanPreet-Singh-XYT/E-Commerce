import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { withTransaction } from '../data/DB';
import { addItemsToCart } from '../lib/cartItems';
import { toHttp } from '../lib/errors';
import { cartItemRules } from './guest';

const router = express.Router();

/**
 * Folds a cart the visitor built while logged out into their account cart when
 * they sign in. Quantities add up; lines that are no longer valid are skipped.
 */
router.post('/user/cart/merge', checkSchema({ items: { in: ['body'], isArray: { options: { min: 1, max: 50 } } }, ...cartItemRules('items.*') }), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  try {
    const result = await withTransaction(conn => addItemsToCart(conn, req.userId as number, matchedData(req).items));
    res.status(200).json(result);
  } catch (err) {
    const { status, body } = toHttp(err);
    res.status(status).json(body);
  }
});

export default router;
