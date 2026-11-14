import PDFDocument from 'pdfkit';
import { code39Bars, drawCode39 } from './barcode';

export interface LabelProduct {
  title: string;
  sku: string | null;
  barcode: string | null;
  price: number;
  currency: string;
}

/** A sheet of 60x35mm product labels: title, price, SKU and a Code 39 barcode. */
export const renderProductLabelsPdf = (p: LabelProduct, count: number, store: string): PDFKit.PDFDocument => {
  const doc = new PDFDocument({ size: 'A4', margin: 24 });
  const W = 170, H = 110, cols = 3, rows = 7, gx = 10, gy = 10;
  const perPage = cols * rows;
  const code = (p.barcode || p.sku || '').trim();
  for (let i = 0; i < count; i++) {
    if (i > 0 && i % perPage === 0) doc.addPage();
    const idx = i % perPage;
    const x = 24 + (idx % cols) * (W + gx);
    const y = 24 + Math.floor(idx / cols) * (H + gy);
    doc.save();
    doc.rect(x, y, W, H).lineWidth(0.8).stroke('#9ca3af');
    doc.fontSize(7).fillColor('#6b7280').text(store, x + 8, y + 5, { width: W - 16, height: 9, ellipsis: true });
    doc.fontSize(9.5).fillColor('#111827').text(p.title, x + 8, y + 16, { width: W - 16, height: 24, ellipsis: true });
    doc.fontSize(7.5).fillColor('#4b5563').text(`SKU: ${p.sku || '—'}`, x + 8, y + 42, { width: W - 16 });
    doc.fontSize(10).fillColor('#111827').text(p.price.toFixed(2) + ' ' + p.currency.toUpperCase(), x + 8, y + 40, { width: W - 16, align: 'right' });
    if (code) {
      const unit = 1.0;
      const width = code39Bars(code, unit).width;
      const bx = x + Math.max(6, (W - width) / 2);
      drawCode39(doc, code, bx, y + 60, 30, unit);
      doc.fontSize(7).fillColor('#374151').text(code, x + 8, y + 93, { width: W - 16, align: 'center' });
    }
    doc.restore();
  }
  doc.end();
  return doc;
};
