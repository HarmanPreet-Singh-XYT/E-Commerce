import PDFDocument from 'pdfkit';

/** Code 39 patterns: 9 elements per character, 'w' = wide (3 units), 'n' = narrow (1 unit), starting with a bar. */
const CODE39: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn',
  G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn', K: 'wnnnnnnww', L: 'nnwnnnnww',
  M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn',
  S: 'nnwnnnwwn', T: 'nnnnwnwwn', U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn',
  '$': 'nwnwnwnnn', '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn', '*': 'nwnnwnwnn',
};

const encodable = (text: string) => text.toUpperCase().split('').filter(c => CODE39[c]).join('');

/** Positions of the bars for a Code 39 barcode (checksum is not required by the format). */
export const code39Bars = (text: string, unit = 1): { bars: { x: number; w: number }[]; width: number } => {
  const encoded = `*${encodable(text)}*`;
  const bars: { x: number; w: number }[] = [];
  let x = 0;
  for (const ch of encoded) {
    const pattern = CODE39[ch];
    pattern.split('').forEach((el, i) => {
      const w = el === 'w' ? 3 * unit : unit;
      if (i % 2 === 0) bars.push({ x, w }); // even elements are bars
      x += w;
    });
    x += unit; // gap between characters
  }
  return { bars, width: x };
};

/** Draws a Code 39 barcode into a pdfkit document. Returns the drawn width, or 0 when nothing is encodable. */
export const drawCode39 = (doc: PDFKit.PDFDocument, text: string, x: number, y: number, height: number, unit = 1): number => {
  const { bars, width } = code39Bars(text, unit);
  if (!bars.length) return 0;
  doc.save().fillColor('#000');
  for (const b of bars) doc.rect(x + b.x, y, b.w, height).fill();
  doc.restore();
  return width;
};
