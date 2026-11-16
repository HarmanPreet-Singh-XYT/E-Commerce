import { LIVE_ITEM } from './sql';
import PDFDocument from 'pdfkit';
import { Pool, PoolClient } from 'pg';
import { formatMoney } from './money';
import { baseCode, formatIn } from './currency';
import { parseBreakdown } from './tax';

type Db = Pool | PoolClient;

export interface InvoiceData {
  orderid: number;
  invoiceNumber: string;
  createdat: Date;
  customer: { name: string; email: string };
  address: { line1: string; line2?: string; city: string; state: string; postalcode: string; country: string } | null;
  items: { title: string; quantity: number; unit_price: number }[];
  subtotal: number;
  discount: number;
  couponCode: string | null;
  giftCard: number;
  shipping: number;
  codFee: number;
  tax: number;
  /** Tax split by rate, so the invoice shows what was charged at each rate (VAT rules require it). */
  taxBreakdown: { label: string; ratePercent: number; amount: number; taxable: number }[];
  total: number;
  refunded: number;
  /** What the customer was charged, when that was not in the store's currency. */
  charged?: { text: string; code: string; rate: number };
  paymentMethod: string;
  paymentStatus: string;
  orderStatus: string;
}

const n = (v: unknown) => Number(v ?? 0);

/** Loads an order's invoice figures. Returns null if the order doesn't exist (callers check ownership). */
export const loadInvoice = async (db: Db, orderid: number): Promise<(InvoiceData & { userid: number }) | null> => {
  const o = (await db.query(
    `SELECT o.*, u.username, u.email, p.paymentmethod, p.paymentstatus, p.refunded_amount, p.currency, p.fx_rate, p.charge_minor,
            s.shippingcost, a.addressline1, a.addressline2, a.city, a.state, a.postalcode, a.country
     FROM orders o
     JOIN users u ON u.userid = o.userid
     JOIN payments p ON p.orderid = o.orderid
     LEFT JOIN shipping s ON s.orderid = o.orderid
     LEFT JOIN addresses a ON a.addressid = s.addressid
     WHERE o.orderid = $1`, [orderid])).rows[0];
  if (!o) return null;
  const items = (await db.query(
    `SELECT pr.title, oi.quantity, COALESCE(oi.unit_price, pr.discount) AS unit_price
     FROM orderitems oi JOIN products pr ON pr.productid = oi.productid WHERE oi.orderid = $1 AND ${LIVE_ITEM} ORDER BY oi.orderitemid`, [orderid])).rows;
  const lines = items.map(i => ({ title: i.title, quantity: i.quantity, unit_price: n(i.unit_price) }));
  const subtotal = o.subtotal !== null ? n(o.subtotal) : lines.reduce((s, l) => s + l.unit_price * l.quantity, 0);
  const discount = n(o.discount_amount);
  const shipping = n(o.shippingcost);
  const tax = n(o.tax_amount);
  const total = n(o.totalamount);
  return {
    userid: o.userid,
    orderid,
    invoiceNumber: `INV-${String(orderid).padStart(8, '0')}`,
    createdat: o.createdat,
    customer: { name: o.username, email: o.email },
    address: o.addressline1 ? { line1: o.addressline1, line2: o.addressline2 || undefined, city: o.city, state: o.state, postalcode: o.postalcode, country: o.country } : null,
    items: lines,
    ...(o.currency && o.charge_minor !== null && String(o.currency).trim() !== baseCode() ? { charged: { code: String(o.currency).trim(), rate: Number(o.fx_rate), text: formatIn(String(o.currency).trim() === 'JPY' ? Number(o.charge_minor) : Number(o.charge_minor) / 100, String(o.currency).trim()) } } : {}),
    subtotal, discount, couponCode: o.coupon_code, giftCard: n(o.gift_card_amount), shipping, tax,
    taxBreakdown: parseBreakdown(o.tax_breakdown).map(r => ({ label: r.label, ratePercent: r.ratePercent, amount: r.amount, taxable: r.taxable })),
    total,
    // Whatever isn't explained by items, discount, shipping and tax is the cash-on-delivery fee.
    codFee: Math.max(0, Math.round((total - (subtotal - discount + shipping + tax)) * 100) / 100),
    refunded: n(o.refunded_amount),
    paymentMethod: o.paymentmethod,
    paymentStatus: o.paymentstatus,
    orderStatus: o.orderstatus,
  };
};

const money = (v: number) => formatMoney(v);

export const renderInvoicePdf = (d: InvoiceData): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: d.invoiceNumber } });
    const chunks: Buffer[] = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const store = process.env.STORE_NAME || process.env.SMTP_SENDERNAME || 'Store';
    doc.fontSize(20).text(store, { continued: false });
    doc.fontSize(9).fillColor('#555');
    if (process.env.STORE_ADDRESS) doc.text(process.env.STORE_ADDRESS);
    if (process.env.STORE_TAX_ID) doc.text(`Tax ID: ${process.env.STORE_TAX_ID}`);

    doc.fillColor('#000').fontSize(16).text('INVOICE', 400, 50, { align: 'right' });
    doc.fontSize(10).text(d.invoiceNumber, { align: 'right' });
    doc.text(`Order #${d.orderid}`, { align: 'right' });
    doc.text(new Date(d.createdat).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }), { align: 'right' });

    doc.moveDown(3);
    doc.x = 50;
    doc.fontSize(10).fillColor('#555').text('BILL TO');
    doc.fillColor('#000').text(d.customer.name).text(d.customer.email);
    if (d.address) {
      doc.text(d.address.line1);
      if (d.address.line2) doc.text(d.address.line2);
      doc.text(`${d.address.city}, ${d.address.state} ${d.address.postalcode}`).text(d.address.country);
    }

    const tableTop = doc.y + 25;
    doc.fontSize(9).fillColor('#555');
    doc.text('ITEM', 50, tableTop).text('QTY', 340, tableTop, { width: 40, align: 'right' })
      .text('PRICE', 390, tableTop, { width: 70, align: 'right' }).text('AMOUNT', 470, tableTop, { width: 75, align: 'right' });
    doc.moveTo(50, tableTop + 14).lineTo(545, tableTop + 14).strokeColor('#ccc').stroke();

    let y = tableTop + 22;
    doc.fillColor('#000').fontSize(10);
    for (const it of d.items) {
      doc.text(it.title, 50, y, { width: 280 });
      const rowHeight = doc.heightOfString(it.title, { width: 280 });
      doc.text(String(it.quantity), 340, y, { width: 40, align: 'right' })
        .text(money(it.unit_price), 390, y, { width: 70, align: 'right' })
        .text(money(it.unit_price * it.quantity), 470, y, { width: 75, align: 'right' });
      y += Math.max(rowHeight, 14) + 6;
      if (y > 700) { doc.addPage(); y = 60; }
    }

    doc.moveTo(300, y).lineTo(545, y).strokeColor('#ccc').stroke();
    y += 10;
    const row = (label: string, value: string, bold = false) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').text(label, 300, y, { width: 160 }).text(value, 470, y, { width: 75, align: 'right' });
      y += 16;
    };
    row('Subtotal', money(d.subtotal));
    if (d.discount > 0) row(`Discount${d.couponCode ? ` (${d.couponCode})` : ''}`, `-${money(d.discount)}`);
    row('Shipping', money(d.shipping));
    if (d.codFee > 0) row('Cash on delivery fee', money(d.codFee));
    // Per-rate rows when the order carries a breakdown; one total line otherwise (older orders).
    if (d.tax > 0) {
      if (d.taxBreakdown.length > 1 || (d.taxBreakdown[0] && d.taxBreakdown[0].ratePercent > 0)) {
        for (const r of d.taxBreakdown) {
          if (r.amount === 0 && r.ratePercent === 0) continue;
          row(`${r.label} ${r.ratePercent}% on ${money(r.taxable)}`, money(r.amount));
        }
        if (d.taxBreakdown.length > 1) row('Tax total', money(d.tax));
      } else {
        row('Tax', money(d.tax));
      }
    }
    row('Total', money(d.total), true);
    if (d.giftCard > 0) row('Paid by gift card', `-${money(d.giftCard)}`);
    if (d.refunded > 0) row('Refunded', `-${money(d.refunded)}`);
    if (d.charged) row(`Charged in ${d.charged.code}`, d.charged.text);

    doc.font('Helvetica').fontSize(9).fillColor('#555');
    const paid = d.paymentStatus === 'Confirmed';
    const status = d.paymentStatus === 'Refunded' || (d.refunded >= d.total && d.total > 0) ? 'REFUNDED' : d.orderStatus === 'Cancelled' ? 'CANCELLED' : paid ? 'PAID' : 'PAYMENT DUE ON DELIVERY';
    doc.text(`Payment: ${d.paymentMethod} — ${status}`, 50, y + 20);
    doc.end();
  });
