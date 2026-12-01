// Builds every logo, icon, favicon and splash file from the official WMT logo files in
// brand/official, copied unchanged from Drive (WMT Rebuild > Logo (official WMT files)):
// WMT COLOURED, WMT WHITE, WMT BLACK and the coloured, white and black "Logo solo" marks.
//
// Rules (DS-02, Logo board on the design canvas):
// - Never redraw, stretch or recolour. Path data, fills and gradients are copied as they are.
// - "Mark alone" = the official "Logo solo" files, unchanged. Aspect ratio is always kept.
// - App icon and browser tab: the coloured mark alone on near-black #0c0d10.
// - Coloured on white: the coloured mark from WMT COLOURED with the lettering from WMT BLACK,
//   so the lettering can be read on white. Both come unchanged from the official files.
//
// Run: npm run brand   (outputs are committed; re-run only if the official files change)

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const OFFICIAL = 'brand/official';
const OUT_PUBLIC = 'public';
const OUT_SRC = 'src/assets/brand';
const NEAR_BLACK = '#0c0d10';
const MARK_VIEWBOX = { x: 0, y: 0, w: 187, h: 110 };
const FULL_VIEWBOX = { w: 372, h: 275 };

const EXPECTED_SHA256 = {
  'WMT COLOURED.svg': 'b336ce2fb9884199f3e301b08ac397c83eac4d872f5f15c3e67d24d2a04ffa81',
  'WMT WHITE.svg': '3b0b4b223d867a8584092c458124403e01cf8c72278e6c01655a7f8ee0a63789',
  'WMT BLACK.svg': '24941a7d867a3c16d5132fc18a72d0a613956a91e89b0eae11bb879bd1067afb',
  'coloured Logo solo.svg': 'a4bbaf88f152c9984a0fd3deb24cd1892facb9aba816616304cb2ded193db9be',
  'white Logo solo.svg': '7a65d54328f8473dbd6b7addb6cef1b14b5e520c906cd538d5b92b6726ffe10a',
  'black Logo solo.svg': '137b61d2c3a37b60e5fdaa364e095bf1b6c3ad73cf08c17cdcb660a5e21a99ce',
};

function readOfficial(name) {
  const buf = readFileSync(join(OFFICIAL, name));
  const sha = createHash('sha256').update(buf).digest('hex');
  if (sha !== EXPECTED_SHA256[name]) {
    throw new Error(`${name} does not match the official file from Drive (sha256 ${sha}).`);
  }
  const svg = buf.toString('utf8');
  const paths = [...svg.matchAll(/<path\b[\s\S]*?\/>/g)].map((m) => m[0]);
  const defs = (svg.match(/<defs>[\s\S]*?<\/defs>/) ?? [''])[0];
  // The first path in every full logo file is the WMT lettering; the rest are the mark.
  return { svg, paths, lettering: paths[0], mark: paths.slice(1), defs };
}

// Inner markup of a "Logo solo" file (its paths and gradients, unchanged).
function soloInner(file) {
  return [...file.paths, file.defs].filter(Boolean).join('\n');
}

const coloured = readOfficial('WMT COLOURED.svg');
const white = readOfficial('WMT WHITE.svg');
const black = readOfficial('WMT BLACK.svg');
const soloColoured = readOfficial('coloured Logo solo.svg');
const soloWhite = readOfficial('white Logo solo.svg');
const soloBlack = readOfficial('black Logo solo.svg');

// Gradient ids are made unique per file so two logos on one page never share ids.
function scopeIds(markup, suffix) {
  return markup.replace(/paint(\d)_linear_18_(\d+)/g, `paint$1_linear_18_$2_${suffix}`);
}

function svgDoc({ width, height, viewBox, body }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}" fill="none">\n${body}\n</svg>\n`;
}

const vb = (v) => `${v.x} ${v.y} ${v.w} ${v.h}`;

// Logo files for the app (imported by the Logo component).
const logoFiles = {
  'wmt-coloured.svg': coloured.svg, // coloured, on dark and on photos
  'wmt-white.svg': white.svg, // one colour, white: on teal or busy colour
  'wmt-black.svg': black.svg, // one colour, black: print and stamps
  'wmt-coloured-on-light.svg': svgDoc({
    width: FULL_VIEWBOX.w,
    height: FULL_VIEWBOX.h,
    viewBox: `0 0 ${FULL_VIEWBOX.w} ${FULL_VIEWBOX.h}`,
    body: [black.lettering, ...coloured.mark, coloured.defs].join('\n'),
  }),
  'wmt-mark-coloured.svg': soloColoured.svg,
  'wmt-mark-white.svg': soloWhite.svg,
  'wmt-mark-black.svg': soloBlack.svg,
};

// A square tile with the coloured mark centred at `markWidth` (fraction of the tile).
function markTile({ size, markWidth, radius = 0, background = NEAR_BLACK, suffix }) {
  const w = size * markWidth;
  const h = (w * MARK_VIEWBOX.h) / MARK_VIEWBOX.w;
  const x = (size - w) / 2;
  const y = (size - h) / 2;
  const bg = background
    ? `<rect width="${size}" height="${size}" rx="${radius}" fill="${background}"/>`
    : '';
  const inner = scopeIds(soloInner(soloColoured), suffix);
  return svgDoc({
    width: size,
    height: size,
    viewBox: `0 0 ${size} ${size}`,
    body: `${bg}\n<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${vb(MARK_VIEWBOX)}" preserveAspectRatio="xMidYMid meet">\n${inner}\n</svg>`,
  });
}

// The full coloured logo centred on near-black (splash screens).
function splash({ width, height, suffix }) {
  const w = width * 0.42;
  const h = (w * FULL_VIEWBOX.h) / FULL_VIEWBOX.w;
  const x = (width - w) / 2;
  const y = (height - h) / 2;
  const inner = scopeIds(coloured.svg.replace(/^<svg[^>]*>|<\/svg>\s*$/g, ''), suffix);
  return svgDoc({
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    body: `<rect width="${width}" height="${height}" fill="${NEAR_BLACK}"/>\n<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${FULL_VIEWBOX.w} ${FULL_VIEWBOX.h}" preserveAspectRatio="xMidYMid meet">\n${inner}\n</svg>`,
  });
}

async function png(svg, file, size) {
  // Render the SVG at the output size (density scales from its own width) so nothing is blurred.
  const svgWidth = Number(svg.match(/<svg[^>]*\bwidth="([\d.]+)"/)[1]);
  const img = sharp(Buffer.from(svg), { density: Math.max(72, (72 * size.width) / svgWidth) });
  await img.resize(size.width, size.height).png({ compressionLevel: 9 }).toFile(file);
}

// ICO with embedded PNGs (supported by every current browser).
function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach(({ size, data }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o);
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(data.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...pngs.map((p) => p.data)]);
}

// iPhone launch screens (portrait, device pixels). Media queries are written into index.html.
export const IOS_SPLASH = [
  [440, 956, 3],
  [402, 874, 3],
  [430, 932, 3],
  [393, 852, 3],
  [428, 926, 3],
  [390, 844, 3],
  [375, 812, 3],
  [414, 896, 3],
  [414, 896, 2],
  [375, 667, 2],
  [320, 568, 2],
];

async function main() {
  mkdirSync(OUT_SRC, { recursive: true });
  mkdirSync(join(OUT_PUBLIC, 'icons'), { recursive: true });
  mkdirSync(join(OUT_PUBLIC, 'splash'), { recursive: true });

  for (const [name, svg] of Object.entries(logoFiles)) {
    writeFileSync(join(OUT_SRC, name), svg);
  }
  // The launch splash in index.html loads the coloured logo before the app's JavaScript.
  mkdirSync(join(OUT_PUBLIC, 'brand'), { recursive: true });
  writeFileSync(join(OUT_PUBLIC, 'brand/wmt-coloured.svg'), coloured.svg);

  // App icons: mark at 67% of the tile, as on the Logo board (the mark is 80 px wide on a 120 px tile).
  const MARK_ON_TILE = 0.67;
  const anyIcon = (size) => markTile({ size, markWidth: MARK_ON_TILE, radius: size * (28 / 120), suffix: `any${size}` });
  const fullBleed = (size, markWidth) => markTile({ size, markWidth, radius: 0, suffix: `fb${size}` });

  await png(anyIcon(512), join(OUT_PUBLIC, 'icons/icon-192.png'), { width: 192, height: 192 });
  await png(anyIcon(512), join(OUT_PUBLIC, 'icons/icon-512.png'), { width: 512, height: 512 });
  // Maskable: full-bleed near-black, mark kept inside the 80% safe circle.
  await png(fullBleed(512, 0.6), join(OUT_PUBLIC, 'icons/icon-maskable-192.png'), { width: 192, height: 192 });
  await png(fullBleed(512, 0.6), join(OUT_PUBLIC, 'icons/icon-maskable-512.png'), { width: 512, height: 512 });
  // iPhone home screen: full-bleed square, no transparency (iOS rounds the corners itself).
  await png(fullBleed(512, MARK_ON_TILE), join(OUT_PUBLIC, 'icons/apple-touch-icon.png'), { width: 180, height: 180 });
  // Android notification badge: Android uses only the alpha channel, so this is the white mark
  // alone on transparent (the official white Logo solo), sized to the 96 px badge grid.
  const badgeSvg = svgDoc({
    width: 96,
    height: 96,
    viewBox: '0 0 96 96',
    body: `<svg x="8" y="${(96 - 80 * (MARK_VIEWBOX.h / MARK_VIEWBOX.w)) / 2}" width="80" height="${80 * (MARK_VIEWBOX.h / MARK_VIEWBOX.w)}" viewBox="${vb(MARK_VIEWBOX)}">\n${soloInner(soloWhite)}\n</svg>`,
  });
  await png(badgeSvg, join(OUT_PUBLIC, 'icons/badge-96.png'), { width: 96, height: 96 });

  // Browser tab: rounded near-black tile, as on the Logo board (32 px tile, 7 px radius).
  const tab = markTile({ size: 32, markWidth: MARK_ON_TILE, radius: 7, suffix: 'tab' });
  writeFileSync(join(OUT_PUBLIC, 'favicon.svg'), tab);
  const icoPngs = [];
  for (const size of [16, 32, 48]) {
    const data = await sharp(Buffer.from(markTile({ size: 256, markWidth: MARK_ON_TILE, radius: 256 * (7 / 32), suffix: `ico${size}` })), { density: 288 })
      .resize(size, size)
      .png()
      .toBuffer();
    icoPngs.push({ size, data });
  }
  writeFileSync(join(OUT_PUBLIC, 'favicon.ico'), ico(icoPngs));

  // Splash screens for iPhone (Android builds its own from the manifest colour and icon).
  for (const [w, h, r] of IOS_SPLASH) {
    const pw = w * r;
    const ph = h * r;
    await png(splash({ width: w, height: h, suffix: `s${w}x${h}` }), join(OUT_PUBLIC, `splash/splash-${pw}x${ph}.png`), {
      width: pw,
      height: ph,
    });
  }

  // Email header (F-12): email apps can't show SVG, so the official coloured-on-white logo is
  // rasterized as it is (no redraw) at 2x for a 48 px tall header.
  mkdirSync(join(OUT_PUBLIC, 'email'), { recursive: true });
  const emailHeight = 96;
  await png(logoFiles['wmt-coloured-on-light.svg'], join(OUT_PUBLIC, 'email/wmt-logo.png'), {
    width: Math.round((emailHeight * FULL_VIEWBOX.w) / FULL_VIEWBOX.h),
    height: emailHeight,
  });

  console.log('Brand files written to public/ and src/assets/brand/.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
