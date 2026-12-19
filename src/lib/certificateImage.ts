import type { Certificate } from './certificates';

/**
 * CERT-PDF (#27, Reviewer 19 Dec 07:58 and 08:10): the certificate as a real picture on the phone.
 * "Save as PDF or print" called window.print(), which an iPhone home-screen app (and some Android
 * WebViews) ignores. The certificate is now drawn on a canvas over Muheez's background
 * (public/certificates/certificate-bg.jpg, 1491 x 1055, no text in it), in the Reviewer's layout
 * (docs/design/evidence/cert-sample-layout.py: positions in the picture's own pixels, centred at
 * x = 745), and saved as a PNG or shared. Print stays where it works: a browser tab, not the
 * home-screen app.
 */
export const CERT_WIDTH = 1491;
export const CERT_HEIGHT = 1055;
const CX = 745;

const INK = 'rgb(28, 33, 46)';
const EMERALD = 'rgb(14, 84, 56)';
const GOLD = 'rgb(150, 112, 40)';
const SOFT = 'rgb(88, 84, 76)';
const SERIF = "'WMT Cert Serif'";
const SCRIPT = "'WMT Cert Script'";

/** The ribbon on the seal is black (the Black belt's). Other belts tint it (the Reviewer's mask). */
export const RIBBON: Record<string, [number, number, number] | null> = {
  yellow: [205, 150, 28],
  green: [20, 110, 70],
  blue: [34, 74, 160],
  brown: [110, 66, 36],
  black: null,
};

export type CertificateText = {
  eyebrow: string;
  title: string;
  name: string;
  citation: [string, string];
  date: string;
  code: string;
  verify: string;
  /** The belt whose colour the ribbon takes, or null to leave it black. */
  ribbon: string | null;
};

const titleCase = (s: string) => s.replace(/\b\p{L}/gu, (m) => m.toUpperCase());

/** What goes on the certificate, from the certificate row and the member's first name. */
export function certificateText(c: Pick<Certificate, 'kind' | 'title' | 'code' | 'issued_at'>, firstName: string | null): CertificateText {
  const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }).format(new Date(c.issued_at));
  const belt = c.kind === 'belt' ? (/^(\p{L}+)\s+belt/iu.exec(c.title)?.[1]?.toLowerCase() ?? null) : null;
  const days = c.kind === 'streak' ? /(\d+)/.exec(c.title)?.[1] : undefined;
  const title = belt ? `${titleCase(belt)} Belt` : days ? `${days}-Day Streak` : c.title.charAt(0).toUpperCase() + c.title.slice(1);
  const first = belt
    ? `has reached the ${title} in We Move Tomorrow,`
    : days
      ? `has kept a ${days}-day streak in We Move Tomorrow,`
      : `has earned ${/^(the|a|an)\b/i.test(c.title) ? c.title : `the ${c.title}`} in We Move Tomorrow,`;
  return {
    eyebrow: 'CERTIFICATE OF ACHIEVEMENT',
    title,
    name: (firstName ?? '').trim() || 'Member',
    citation: [first, 'showing up day after day with discipline and intention.'],
    date,
    code: c.code,
    verify: 'app.wemovetomorrow.com/verify',
    ribbon: belt && belt in RIBBON ? belt : null,
  };
}

/** The drawing calls the renderer needs (a CanvasRenderingContext2D, or a stand-in in tests). */
export type CertCtx = Pick<CanvasRenderingContext2D, 'fillText' | 'measureText' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke'> & {
  font: string;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  textBaseline: CanvasTextBaseline;
  textAlign: CanvasTextAlign;
};

/**
 * PIL draws a line with the top of the font's ascender at y. A canvas 'top' baseline is the top of the em box, which
 * for Great Vibes sits lower than its ascender, so the name rose into "This is to certify that". Draw on the
 * alphabetic baseline at y + the font's own ascent instead, as PIL does; 'top' only where a browser gives no ascent.
 */
function baselineFor(ctx: CertCtx, y: number, text: string): number {
  const ascent = ctx.measureText(text).fontBoundingBoxAscent;
  if (typeof ascent === 'number' && ascent > 0) {
    ctx.textBaseline = 'alphabetic';
    return y + ascent;
  }
  ctx.textBaseline = 'top';
  return y;
}

function centre(ctx: CertCtx, top: number, text: string, font: string, fill: string, cx = CX, track = 0) {
  ctx.font = font;
  ctx.fillStyle = fill;
  ctx.textAlign = 'left';
  const y = baselineFor(ctx, top, text);
  if (!track) {
    ctx.fillText(text, cx - ctx.measureText(text).width / 2, y);
    return;
  }
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  let x = cx - (widths.reduce((a, b) => a + b, 0) + track * (text.length - 1)) / 2;
  [...text].forEach((ch, i) => {
    ctx.fillText(ch, x, y);
    x += (widths[i] ?? 0) + track;
  });
}

function rule(ctx: CertCtx, x0: number, x1: number, y: number, width: number) {
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.stroke();
}

/** The words, in the Reviewer's layout (the top of each line at its y, as PIL draws). */
export function drawCertificateText(ctx: CertCtx, t: CertificateText) {
  centre(ctx, 218, t.eyebrow, `600 26px ${SERIF}`, EMERALD, CX, 6);
  centre(ctx, 258, t.title, `700 ${t.title.length > 18 ? 64 : 84}px ${SERIF}`, INK);
  centre(ctx, 372, 'This is to certify that', `italic 500 32px ${SERIF}`, SOFT);
  centre(ctx, 405, t.name, `400 ${t.name.length > 12 ? 84 : 112}px ${SCRIPT}`, INK);
  rule(ctx, 520, 970, 535, 2);
  centre(ctx, 552, t.citation[0], `italic 500 31px ${SERIF}`, SOFT);
  centre(ctx, 590, t.citation[1], `italic 500 31px ${SERIF}`, SOFT);
  for (const [cx, value, label] of [[410, t.date, 'DATE'], [1080, t.code, 'VERIFICATION CODE']] as const) {
    centre(ctx, 742, value, `600 30px ${SERIF}`, INK, cx);
    rule(ctx, cx - 150, cx + 150, 785, 1);
    centre(ctx, 795, label, `600 20px ${SERIF}`, SOFT, cx, 2);
  }
  centre(ctx, 828, t.verify, `italic 500 20px ${SERIF}`, SOFT, 1080);
}

/** The Reviewer's ribbon mask: tints only the dark satin of the seal's ribbon, keeping its highlights. */
export function tintRibbon(data: Uint8ClampedArray, width: number, colour: [number, number, number]) {
  for (let y = 873; y < 1010; y += 1) {
    for (let x = 656; x < 830; x += 1) {
      if (y > 893 && y < 912 && (x < 668 || x > 820)) continue;
      const i = (y * width + x) * 4;
      const r = data[i] ?? 0, g = data[i + 1] ?? 0, b = data[i + 2] ?? 0;
      const lum = (r + g + b) / 3;
      if (lum >= 70 || g - r >= 12) continue;
      const shade = 0.45 + 0.75 * (lum / 70);
      data[i] = Math.min(255, colour[0] * shade);
      data[i + 1] = Math.min(255, colour[1] * shade);
      data[i + 2] = Math.min(255, colour[2] * shade);
    }
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`couldn't load ${src}`));
    img.src = src;
  });
}

let fontsReady: Promise<void> | null = null;
/** The certificate's fonts (Cormorant Garamond, Great Vibes), loaded only when a certificate (or an engraved medal) is shown. */
export function loadCertificateFonts(): Promise<void> {
  fontsReady ??= (async () => {
    const [s700, s600, s500i, script] = await Promise.all([
      import('@fontsource/cormorant-garamond/files/cormorant-garamond-latin-700-normal.woff2?url'),
      import('@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2?url'),
      import('@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-italic.woff2?url'),
      import('@fontsource/great-vibes/files/great-vibes-latin-400-normal.woff2?url'),
    ]);
    const faces = [
      new FontFace('WMT Cert Serif', `url(${s700.default})`, { weight: '700' }),
      new FontFace('WMT Cert Serif', `url(${s600.default})`, { weight: '600' }),
      new FontFace('WMT Cert Serif', `url(${s500i.default})`, { weight: '500', style: 'italic' }),
      new FontFace('WMT Cert Script', `url(${script.default})`, { weight: '400' }),
    ];
    for (const f of await Promise.all(faces.map((f) => f.load()))) document.fonts.add(f);
  })().catch((err) => {
    fontsReady = null;
    throw err;
  });
  return fontsReady;
}

/** The WMT logo in the ink colour (its white parts made ink), at the given height. */
async function inkLogo(height: number): Promise<HTMLCanvasElement | null> {
  try {
    const img = await loadImage('/brand/wmt-coloured.svg');
    const width = Math.round((img.naturalWidth / img.naturalHeight) * height) || height * 3;
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const g = c.getContext('2d');
    if (!g) return null;
    g.drawImage(img, 0, 0, width, height);
    const px = g.getImageData(0, 0, width, height);
    for (let i = 0; i < px.data.length; i += 4) {
      if ((px.data[i] ?? 0) > 200 && (px.data[i + 1] ?? 0) > 200 && (px.data[i + 2] ?? 0) > 200 && (px.data[i + 3] ?? 0) > 0) {
        px.data[i] = 28; px.data[i + 1] = 33; px.data[i + 2] = 46;
      }
    }
    g.putImageData(px, 0, 0);
    return c;
  } catch {
    return null; // the certificate still reads without the logo
  }
}

/** The certificate as a PNG, ready to save or share. */
export async function renderCertificate(c: Pick<Certificate, 'kind' | 'title' | 'code' | 'issued_at'>, firstName: string | null): Promise<Blob> {
  const text = certificateText(c, firstName);
  const [bg, logo] = await Promise.all([loadImage('/certificates/certificate-bg.jpg'), inkLogo(70), loadCertificateFonts()]);
  const canvas = document.createElement('canvas');
  canvas.width = CERT_WIDTH;
  canvas.height = CERT_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.drawImage(bg, 0, 0, CERT_WIDTH, CERT_HEIGHT);
  const colour = text.ribbon ? RIBBON[text.ribbon] : null;
  if (colour) {
    const px = ctx.getImageData(0, 0, CERT_WIDTH, CERT_HEIGHT);
    tintRibbon(px.data, CERT_WIDTH, colour);
    ctx.putImageData(px, 0, 0);
  }
  if (logo) ctx.drawImage(logo, CX - logo.width / 2, 128);
  drawCertificateText(ctx, text);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/png'));
}

/** The file name a saved certificate gets. */
export const certificateFileName = (code: string) => `WMT certificate ${code}.png`;

/** True in the home-screen app (iPhone or Android), where window.print() does nothing. */
export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches);
}

/** True where the phone can share a file (navigator.share with files). */
export function canShareFile(file: File): boolean {
  const nav = typeof navigator === 'undefined' ? null : (navigator as Navigator & { canShare?: (d: ShareData) => boolean });
  return Boolean(nav?.share && nav.canShare?.({ files: [file] }));
}
