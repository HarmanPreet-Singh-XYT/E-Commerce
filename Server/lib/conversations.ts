import { client, withTransaction } from '../data/DB';
import { CheckoutError } from './errors';
import { requireVerified } from './account';
import { sendConversationMail } from './mailer';
import { UPLOAD_REF } from './uploads';

export type Sender = 'customer' | 'seller' | 'admin';
export const MAX_BODY = 2000;

/** Only pictures uploaded to this store can be attached, so a message can never point at someone else's server. */
const cleanImage = (image: unknown): string | null => {
  if (image === undefined || image === null || image === '') return null;
  if (typeof image !== 'string' || !UPLOAD_REF.test(image)) throw new CheckoutError('INVALID', 'Attach a picture uploaded here.');
  return image;
};
const clean = (body: unknown, hasImage = false): string => {
  const t = typeof body === 'string' ? body.trim() : '';
  if (!t && !hasImage) throw new CheckoutError('INVALID', 'Write a message first.');
  if (t.length > MAX_BODY) throw new CheckoutError('INVALID', `Messages can be up to ${MAX_BODY} characters.`);
  return t;
};

const notifySeller = async (conversationid: number, text: string) => {
  const r = (await client.query(
    `SELECT c.subject, u.username AS who, COALESCE(s.email, su.email) AS email
     FROM conversations c JOIN users u ON u.userid = c.userid JOIN sellers s ON s.seller_id = c.seller_id LEFT JOIN users su ON su.userid = s.userid
     WHERE c.conversationid = $1`, [conversationid])).rows[0];
  if (r?.email) void sendConversationMail(r.email, r.who ?? 'A customer', r.subject, text || '(a picture)', `/seller/messages/${conversationid}`);
};
const notifyCustomer = async (conversationid: number, from: string, text: string) => {
  const r = (await client.query(
    `SELECT c.subject, u.email FROM conversations c JOIN users u ON u.userid = c.userid WHERE c.conversationid = $1`, [conversationid])).rows[0];
  if (r?.email) void sendConversationMail(r.email, from, r.subject, text || '(a picture)', `/messages/${conversationid}`);
};

/** A customer opens a conversation with a seller, optionally about one of that seller's products or one of their own orders. */
export const startConversation = async (p: { userid: number; sellerId: number; productid?: number | null; orderid?: number | null; subject: string; body: string; image?: string | null }): Promise<number> => {
  const image = cleanImage(p.image);
  const body = clean(p.body, !!image);
  const subject = (p.subject ?? '').trim();
  if (subject.length < 2 || subject.length > 200) throw new CheckoutError('INVALID', 'Give your message a short subject.');
  await requireVerified(client, p.userid);
  const seller = (await client.query(`SELECT userid FROM sellers WHERE seller_id = $1 AND status = 'approved'`, [p.sellerId])).rows[0];
  if (!seller) throw new CheckoutError('NOT_FOUND', 'This seller is not available.');
  if (seller.userid === p.userid) throw new CheckoutError('INVALID', 'You cannot message your own store.');
  if (p.productid && !(await client.query(`SELECT 1 FROM products WHERE productid = $1 AND seller_id = $2`, [p.productid, p.sellerId])).rowCount) {
    throw new CheckoutError('NOT_FOUND', 'That product does not belong to this seller.');
  }
  if (p.orderid && !(await client.query(
    `SELECT 1 FROM orders o JOIN orderitems oi ON oi.orderid = o.orderid WHERE o.orderid = $1 AND o.userid = $2 AND oi.seller_id = $3 LIMIT 1`, [p.orderid, p.userid, p.sellerId])).rowCount) {
    throw new CheckoutError('NOT_FOUND', 'That order has nothing from this seller.');
  }
  const id = await withTransaction(async conn => {
    const c = await conn.query(
      `INSERT INTO conversations (userid, seller_id, productid, orderid, subject, seller_unread) VALUES ($1,$2,$3,$4,$5,1) RETURNING conversationid`,
      [p.userid, p.sellerId, p.productid ?? null, p.orderid ?? null, subject]);
    await conn.query(`INSERT INTO conversation_messages (conversationid, sender, body, image) VALUES ($1,'customer',$2,$3)`, [c.rows[0].conversationid, body, image]);
    return c.rows[0].conversationid as number;
  });
  await notifySeller(id, body);
  return id;
};

/** Adds a message. The caller has already proved they belong to the conversation (see the *Access helpers below). */
export const reply = async (conversationid: number, sender: Sender, bodyIn: unknown, imageIn?: unknown): Promise<void> => {
  const image = cleanImage(imageIn);
  const body = clean(bodyIn, !!image);
  await withTransaction(async conn => {
    const c = (await conn.query(`SELECT closed_at FROM conversations WHERE conversationid = $1 FOR UPDATE`, [conversationid])).rows[0];
    if (!c) throw new CheckoutError('NOT_FOUND', 'Conversation not found');
    if (c.closed_at && sender !== 'admin') throw new CheckoutError('INVALID_STATE', 'This conversation is closed.');
    await conn.query(`INSERT INTO conversation_messages (conversationid, sender, body, image) VALUES ($1,$2,$3,$4)`, [conversationid, sender, body, image]);
    await conn.query(
      `UPDATE conversations SET last_message_at = now(),
              customer_unread = customer_unread + CASE WHEN $2 = 'customer' THEN 0 ELSE 1 END,
              seller_unread = seller_unread + CASE WHEN $2 = 'seller' THEN 0 ELSE 1 END
       WHERE conversationid = $1`, [conversationid, sender]);
  });
  if (sender === 'customer') await notifySeller(conversationid, body);
  else await notifyCustomer(conversationid, sender === 'admin' ? 'The store' : (await client.query(`SELECT company_name FROM sellers s JOIN conversations c ON c.seller_id = s.seller_id WHERE c.conversationid = $1`, [conversationid])).rows[0]?.company_name ?? 'The seller', body);
};

export const setClosed = async (conversationid: number, closed: boolean): Promise<void> => {
  const r = await client.query(`UPDATE conversations SET closed_at = CASE WHEN $2 THEN COALESCE(closed_at, now()) ELSE NULL END WHERE conversationid = $1`, [conversationid, closed]);
  if (!r.rowCount) throw new CheckoutError('NOT_FOUND', 'Conversation not found');
};

const LIST = `SELECT c.conversationid, c.subject, c.createdat, c.last_message_at, c.closed_at, c.productid, c.orderid, c.customer_unread, c.seller_unread,
       s.seller_id, s.company_name, u.userid, u.username AS customer_name,
       (SELECT COALESCE(NULLIF(m.body, ''), 'Sent a picture') FROM conversation_messages m WHERE m.conversationid = c.conversationid ORDER BY m.messageid DESC LIMIT 1) AS last_body,
       (SELECT title FROM products p WHERE p.productid = c.productid) AS product_title
     FROM conversations c JOIN sellers s ON s.seller_id = c.seller_id JOIN users u ON u.userid = c.userid`;

export type Who = { kind: 'customer'; userid: number } | { kind: 'seller'; sellerId: number } | { kind: 'admin' };
const scope = (who: Who): [string, unknown[]] =>
  who.kind === 'customer' ? ['c.userid = $1', [who.userid]] : who.kind === 'seller' ? ['c.seller_id = $1', [who.sellerId]] : ['TRUE', []];

export const listConversations = async (who: Who, opts: { page?: number; unreadOnly?: boolean; closed?: boolean } = {}) => {
  const [where, args] = scope(who);
  const unreadCol = who.kind === 'customer' ? 'customer_unread' : 'seller_unread';
  const filters = [where, opts.closed === undefined ? 'TRUE' : opts.closed ? 'c.closed_at IS NOT NULL' : 'c.closed_at IS NULL', opts.unreadOnly ? `c.${unreadCol} > 0` : 'TRUE'];
  const page = Math.max(1, opts.page ?? 1);
  const rows = (await client.query(`${LIST} WHERE ${filters.join(' AND ')} ORDER BY c.last_message_at DESC LIMIT 30 OFFSET ${(page - 1) * 30}`, args)).rows;
  const unread = who.kind === 'admin' ? 0 : (await client.query(`SELECT COALESCE(SUM(c.${unreadCol}) FILTER (WHERE c.${unreadCol} > 0), 0)::int AS n FROM conversations c WHERE ${where}`, args)).rows[0].n;
  return { conversations: rows, unread, page };
};

/** One conversation with its messages. Opening it as a customer or seller clears that side's unread count. */
export const readConversation = async (id: number, who: Who) => {
  const [where, args] = scope(who);
  const c = (await client.query(`${LIST} WHERE c.conversationid = $${args.length + 1} AND ${where}`, [...args, id])).rows[0];
  if (!c) throw new CheckoutError('NOT_FOUND', 'Conversation not found');
  const messages = (await client.query(`SELECT messageid, sender, body, image, createdat FROM conversation_messages WHERE conversationid = $1 ORDER BY messageid`, [id])).rows;
  if (who.kind !== 'admin') {
    await client.query(`UPDATE conversations SET ${who.kind === 'customer' ? 'customer_unread' : 'seller_unread'} = 0 WHERE conversationid = $1`, [id]);
  }
  return { conversation: c, messages };
};

/** Throws NOT_FOUND unless the conversation is this person's. */
export const assertAccess = async (id: number, who: Who): Promise<void> => {
  const [where, args] = scope(who);
  if (!(await client.query(`SELECT 1 FROM conversations c WHERE c.conversationid = $${args.length + 1} AND ${where}`, [...args, id])).rowCount) {
    throw new CheckoutError('NOT_FOUND', 'Conversation not found');
  }
};
