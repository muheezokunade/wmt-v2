// MY-PROGRESS: a PDF made on the phone, with no library: one JPEG picture of each page, one page each. window.print() is
// ignored by an iPhone home-screen app (CERT-PDF, 19 Dec), so the report builds its own file. Nothing leaves the phone.

export type PdfPage = { jpeg: Uint8Array; width: number; height: number };

const enc = new TextEncoder();

/** A PDF of the pages, each drawn to fill a page of `pageWidth` points, keeping its shape. */
export function pdfFromJpegs(pages: PdfPage[], title: string, pageWidth = 360): Uint8Array {
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (chunk: Uint8Array | string) => { const b = typeof chunk === 'string' ? enc.encode(chunk) : chunk; parts.push(b); length += b.length; };
  const object = (n: number, body: Array<Uint8Array | string>) => { offsets[n] = length; push(`${n} 0 obj\n`); body.forEach(push); push('\nendobj\n'); };
  const pdfText = (t: string) => '(' + t.replace(/[\\()]/g, (c) => '\\' + c).replace(/[^\x20-\x7e]/g, '') + ')';

  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  // 1 catalog, 2 pages, 3 info; then for each page i: page, image, contents.
  const first = 4, per = 3;
  const kids = pages.map((_, i) => `${first + i * per} 0 R`).join(' ');
  object(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
  object(2, [`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`]);
  object(3, [`<< /Title ${pdfText(title)} /Producer (WMT) >>`]);
  pages.forEach((p, i) => {
    const n = first + i * per, w = pageWidth, h = Math.round(pageWidth * p.height / p.width * 100) / 100;
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Im${i} Do Q`;
    object(n, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im${i} ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`]);
    object(n + 1, [`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream']);
    object(n + 2, [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]);
  });
  const count = first + pages.length * per;
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) push(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
