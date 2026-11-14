import PDFDocument from 'pdfkit';

export interface LabelData {
  consignmentid: number;
  orderid: number;
  seller: string | null;
  carrier: string | null;
  trackingnumber: string | null;
  to: { name: string; line1: string; line2?: string | null; city: string; state: string; postalcode: string; country: string } | null;
  items: { title: string; quantity: number }[];
}

/** A 4x6 inch shipping label: where it goes, who sent it and what is inside. */
export const renderLabelPdf = (d: LabelData): PDFKit.PDFDocument => {
  const doc = new PDFDocument({ size: [288, 432], margin: 18 });
  doc.fontSize(15).fillColor('#111').text('SHIPPING LABEL', { align: 'center' });
  doc.moveDown(0.4);
  doc.fontSize(9).fillColor('#555').text(`Order #${d.orderid}   Consignment #${d.consignmentid}`, { align: 'center' });
  doc.moveDown(0.8);

  doc.fontSize(10).fillColor('#111').text('SHIP TO', { underline: true });
  doc.fontSize(11);
  if (d.to) {
    doc.text(d.to.name || 'Customer');
    doc.text(d.to.line1);
    if (d.to.line2) doc.text(d.to.line2);
    doc.text(`${d.to.city}, ${d.to.state} ${d.to.postalcode}`);
    doc.text(d.to.country);
  } else {
    doc.text('Address unavailable');
  }

  doc.moveDown(0.8);
  doc.fontSize(10).text('FROM', { underline: true });
  doc.fontSize(11).text(d.seller ?? 'The store');
  doc.moveDown(0.8);
  doc.fontSize(10).text('CARRIER', { underline: true });
  doc.fontSize(11).text(`${d.carrier ?? 'Not assigned'}${d.trackingnumber ? ` · ${d.trackingnumber}` : ''}`);
  doc.moveDown(0.8);
  doc.fontSize(10).text('CONTENTS', { underline: true });
  doc.fontSize(9).fillColor('#333').text(d.items.map(i => `${i.quantity} × ${i.title}`).join('\n'), { width: 252 });
  doc.end();
  return doc;
};
