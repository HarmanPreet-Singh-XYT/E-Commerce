import PDFDocument from 'pdfkit';
import { Pool, PoolClient } from 'pg';
import { InvoiceData } from './invoice';
import { formatMoney } from './money';

type Db = Pool | PoolClient;

export interface InvoiceSettings {
  header: string | null;
  footer: string | null;
  accent: string;
  showTaxId: boolean;
}

export const loadInvoiceSettings = async (db: Db): Promise<InvoiceSettings> => {
  const r = (await db.query(`SELECT header, footer, accent, show_tax_id FROM invoice_settings WHERE id`)).rows[0];
  return { header: r?.header ?? null, footer: r?.footer ?? null, accent: r?.accent ?? '#e8607c', showTaxId: r?.show_tax_id !== false };
};

const toBuffer = (doc: PDFKit.PDFDocument): Promise<Buffer> => new Promise((resolve, reject) => {
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  doc.on('end', () => resolve(Buffer.concat(chunks)));
  doc.on('error', reject);
  doc.end();
});

/** An 80mm till receipt (POS). */
export const renderPosReceipt = (d: InvoiceData, s: InvoiceSettings): Promise<Buffer> => {
  const doc = new PDFDocument({ size: [226, 720], margin: 12, info: { Title: `Receipt ${d.invoiceNumber}` } });
  doc.fontSize(11).fillColor(s.accent).text(s.header || 'Receipt', { align: 'center' });
  doc.moveDown(0.3);
  doc.fontSize(8).fillColor('#444').text(d.invoiceNumber, { align: 'center' });
  doc.text(new Date(d.createdat).toLocaleString(), { align: 'center' });
  doc.moveDown(0.5);
  doc.fillColor('#111').fontSize(8);
  for (const i of d.items) {
    doc.text(`${i.quantity} × ${i.title}`, { width: 202 });
    doc.text(`   ${formatMoney(Number(i.unit_price) * i.quantity)}`, { align: 'right' });
  }
  doc.moveDown(0.3);
  const line = (label: string, value: number, bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').text(label, { continued: true }).text(formatMoney(value), { align: 'right' });
  };
  line('Subtotal', d.subtotal);
  if (d.discount) line('Discount', -d.discount);
  if (d.shipping) line('Shipping', d.shipping);
  if (d.codFee) line('Cash fee', d.codFee);
  if (d.tax) line('Tax', d.tax);
  line('TOTAL', d.total, true);
  if (d.refunded) line('Refunded', -d.refunded);
  doc.moveDown(0.4);
  doc.font('Helvetica').fontSize(7).fillColor('#555').text(`${d.paymentMethod} · ${d.paymentStatus}`, { align: 'center' });
  if (s.footer) { doc.moveDown(0.4); doc.text(s.footer, { align: 'center' }); }
  doc.moveDown(0.6);
  doc.fontSize(7).fillColor('#999').text('Thank you', { align: 'center' });
  return toBuffer(doc);
};

/** A small parcel sticker for the box. */
export const renderSticker = (d: InvoiceData, s: InvoiceSettings): Promise<Buffer> => {
  const doc = new PDFDocument({ size: [288, 144], margin: 12, info: { Title: `Sticker ${d.invoiceNumber}` } });
  doc.fontSize(10).fillColor(s.accent).text(s.header || 'Order');
  doc.fontSize(16).fillColor('#111').text(`#${d.orderid}`, { continued: true }).fontSize(9).fillColor('#555').text(`   ${d.invoiceNumber}`);
  if (d.address) {
    doc.moveDown(0.3).fontSize(10).fillColor('#111').text(d.customer.name || 'Customer');
    doc.fontSize(9).fillColor('#333').text(`${d.address.city}, ${d.address.state} ${d.address.postalcode}`);
    doc.text(d.address.country);
  }
  doc.moveDown(0.4).fontSize(9).fillColor('#333').text(`${d.items.reduce((n, i) => n + i.quantity, 0)} item(s)`);
  if (s.footer) doc.fontSize(7).fillColor('#777').text(s.footer);
  return toBuffer(doc);
};
