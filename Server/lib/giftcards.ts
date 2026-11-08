import { Pool, PoolClient } from 'pg';
import { getConfig } from './config';
import { CheckoutError } from './errors';
import { fromCents, toCents } from './pricing';

type Db = Pool | PoolClient;

export interface GiftCard {
  cardid: number;
  code: string;
  balance: number;
}

const bad = (m: string) => new CheckoutError('GIFT_CARD_INVALID', m);

/**
 * Looks a card up by its code and checks it can be spent today. Unknown, disabled and mistyped
 * codes all get the same answer, so the endpoint can't be used to confirm a code exists.
 */
export const findGiftCard = async (db: Db, rawCode: string): Promise<GiftCard> => {
  const { rows } = await db.query(
    `SELECT cardid, cardcode, balance, currency, status, expirydate >= CURRENT_DATE AS unexpired FROM giftcards WHERE upper(cardcode) = $1`,
    [rawCode.trim().toUpperCase()]);
  const c = rows[0];
  if (!c || c.status !== 'Active') throw bad('Gift card not found');
  if (!c.unexpired) throw bad('This gift card has expired');
  if (String(c.currency).toLowerCase() !== getConfig().currency) throw bad('This gift card is in a different currency');
  if (toCents(c.balance) <= 0) throw bad('This gift card has no balance left');
  return { cardid: c.cardid, code: c.cardcode, balance: Number(c.balance) };
};

/** Takes money off a card inside the order's transaction. The guard is in the UPDATE, so two checkouts can't both spend the same balance. */
export const takeGiftCard = async (conn: PoolClient, cardid: number, amount: number): Promise<void> => {
  const r = await conn.query(
    `UPDATE giftcards SET balance = balance - $2 WHERE cardid = $1 AND status = 'Active' AND balance >= $2 AND expirydate >= CURRENT_DATE`,
    [cardid, amount]);
  if (r.rowCount === 0) throw bad('This gift card no longer has enough balance');
};

/**
 * Puts an order's gift-card money back, exactly once (cancellation, failed payment, full refund).
 * Safe to call repeatedly: the order remembers that it has already been restored.
 */
export const restoreGiftCard = async (conn: PoolClient, orderid: number): Promise<number> => {
  const o = (await conn.query(
    `UPDATE orders SET gift_restored = true WHERE orderid = $1 AND gift_card_id IS NOT NULL AND gift_card_amount > 0 AND NOT gift_restored
     RETURNING gift_card_id, gift_card_amount`, [orderid])).rows[0];
  if (!o) return 0;
  await conn.query(`UPDATE giftcards SET balance = balance + $2 WHERE cardid = $1`, [o.gift_card_id, o.gift_card_amount]);
  return Number(o.gift_card_amount);
};

export { fromCents };
