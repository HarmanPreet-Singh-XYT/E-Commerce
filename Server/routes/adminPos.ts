import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client, withTransaction } from '../data/DB';
import { getConfig } from '../lib/config';
import { CheckoutError, toHttp } from '../lib/errors';

/** In-store point of sale. Admins can use it; support staff only with pos_access. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();

const mayUsePos = async (req: Request): Promise<boolean> => {
  if (req.adminRole !== 'support') return true;
  const staff = (await client.query(`SELECT pos_access FROM staff_members WHERE userid = $1 AND active`, [req.userId])).rows[0];
  return staff?.pos_access === true;
};

router.get('/pos/products', checkSchema({
  q: { in: ['query'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 120 } } },
}), async (req: Request, res: Response) => {
  if (!(await mayUsePos(req))) return res.status(403).json({ error: 'Your staff account does not have POS access.' });
  if (!ok(req)) return res.status(400).json({ error: 'Invalid search' });
  const q = String(matchedData(req).q ?? '');
  try {
    const like = `%${q}%`;
    const rows = (await client.query(
      `SELECT p.productid, p.title, p.sku, p.barcode, p.stock, p.discount, p.price, p.tax_class, p.allow_backorder,
              (SELECT imglink FROM productimages i WHERE i.productid = p.productid AND i.isprimary LIMIT 1) AS imglink
       FROM products p
       WHERE p.archived_at IS NULL AND p.pos_channel
         AND ($1 = '' OR p.title ILIKE $2 OR COALESCE(p.sku,'') ILIKE $2 OR COALESCE(p.barcode,'') ILIKE $2 OR p.productid::text = $1)
       ORDER BY p.title LIMIT 40`, [q, like])).rows;
    res.json({ products: rows });
  } catch (err) { fail(res, err); }
});

router.get('/pos/customers', checkSchema({
  q: { in: ['query'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 120 } } },
}), async (req: Request, res: Response) => {
  if (!(await mayUsePos(req))) return res.status(403).json({ error: 'Your staff account does not have POS access.' });
  const q = String(matchedData(req).q ?? '');
  try {
    const rows = (await client.query(
      `SELECT userid, username, email, mobile_number FROM users
       WHERE ($1 = '' OR email ILIKE $2 OR username ILIKE $2 OR mobile_number ILIKE $2) AND role <> 'admin' AND NOT is_guest AND deleted_at IS NULL
       ORDER BY username LIMIT 20`, [q, `%${q}%`])).rows;
    res.json({ customers: rows });
  } catch (err) { fail(res, err); }
});

router.post('/pos/sale', checkSchema({
  payment_method: { in: ['body'], isIn: { options: [['cash', 'card', 'transfer']] } },
  customer_userid: { in: ['body'], optional: { options: { values: 'falsy' } }, isInt: { options: { min: 1 } }, toInt: true },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
  items: {
    in: ['body'],
    custom: {
      options: (v: unknown) => Array.isArray(v) && v.length > 0 && v.length <= 100 && v.every(i => {
        const x = i as Record<string, unknown>;
        return Number.isInteger(Number(x.productid)) && Number(x.productid) > 0 && Number.isInteger(Number(x.quantity)) && Number(x.quantity) > 0 && Number(x.quantity) <= 999;
      }),
    },
    errorMessage: 'Add at least one product',
  },
}), async (req: Request, res: Response) => {
  if (!(await mayUsePos(req))) return res.status(403).json({ error: 'Your staff account does not have POS access.' });
  if (!ok(req)) return res.status(400).json({ error: 'Check the sale items' });
  const d = matchedData(req);
  try {
    const out = await withTransaction(async conn => {
      if (d.customer_userid) {
        const exists = (await conn.query(`SELECT 1 FROM users WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL`, [d.customer_userid])).rowCount;
        if (!exists) throw new CheckoutError('NOT_FOUND', 'Customer not found');
      }
      const lines: { productid: number; title: string; quantity: number; unit_price: number; tax_class: string; stock: number; allow_backorder: boolean }[] = [];
      for (const item of d.items as { productid: number; quantity: number }[]) {
        const p = (await conn.query(
          `SELECT productid, title, stock, discount, tax_class, allow_backorder FROM products
           WHERE productid = $1 AND archived_at IS NULL AND pos_channel FOR UPDATE`, [item.productid])).rows[0];
        if (!p) throw new CheckoutError('NOT_FOUND', 'Product not found');
        if (!p.allow_backorder && Number(p.stock) < item.quantity) throw new CheckoutError('OUT_OF_STOCK', `${p.title} has only ${p.stock} left`);
        lines.push({ ...p, quantity: item.quantity, unit_price: Number(p.discount), stock: Number(p.stock) });
      }
      const subtotal = Math.round(lines.reduce((n, l) => n + l.unit_price * l.quantity, 0) * 100) / 100;
      const cfg = getConfig();
      const tax = Math.round(lines.reduce((n, l) => {
        const rate = l.tax_class === 'zero' || l.tax_class === 'exempt' ? 0 : l.tax_class === 'reduced' ? cfg.taxReducedPercent : cfg.taxRatePercent;
        return n + l.unit_price * l.quantity * rate / 100;
      }, 0) * 100) / 100;
      const total = Math.round((subtotal + tax) * 100) / 100;
      for (const l of lines) {
        if (!l.allow_backorder) await conn.query(`UPDATE products SET stock = stock - $2 WHERE productid = $1`, [l.productid, l.quantity]);
      }
      const sale = await conn.query(
        `INSERT INTO pos_sales (cashier_userid, customer_userid, payment_method, subtotal, tax, total, note) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [req.adminId, d.customer_userid ?? null, d.payment_method, subtotal, tax, total, d.note ?? null]);
      for (const l of lines) {
        await conn.query(
          `INSERT INTO pos_sale_items (saleid, productid, title, quantity, unit_price, line_total) VALUES ($1,$2,$3,$4,$5,$6)`,
          [sale.rows[0].saleid, l.productid, l.title, l.quantity, l.unit_price, Math.round(l.unit_price * l.quantity * 100) / 100]);
      }
      return { sale: sale.rows[0], items: lines };
    });
    res.status(201).json(out);
  } catch (err) { fail(res, err); }
});

router.get('/pos/sales', async (req: Request, res: Response) => {
  if (!(await mayUsePos(req))) return res.status(403).json({ error: 'Your staff account does not have POS access.' });
  try {
    const rows = (await client.query(
      `SELECT s.*, u.username AS customer_name, c.username AS cashier_name,
              (SELECT COUNT(*)::int FROM pos_sale_items i WHERE i.saleid = s.saleid) AS items
       FROM pos_sales s LEFT JOIN users u ON u.userid = s.customer_userid LEFT JOIN users c ON c.userid = s.cashier_userid
       ORDER BY s.saleid DESC LIMIT 50`)).rows;
    res.json({ sales: rows });
  } catch (err) { fail(res, err); }
});

export default router;
