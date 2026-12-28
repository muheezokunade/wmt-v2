// MY-PROGRESS: a page of the report as a picture, drawn on the phone from the page itself, so the PDF looks like the screen.
// The page is copied with every style written on it, its pictures and fonts put inside, wrapped in an SVG and drawn on a
// canvas. Same-origin files only; nothing is sent anywhere.

const blobUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});
const cache = new Map<string, Promise<string>>();
function inline(url: string): Promise<string> {
  if (url.startsWith('data:')) return Promise.resolve(url);
  const absolute = new URL(url, location.href).href;
  if (!cache.has(absolute)) cache.set(absolute, fetch(absolute).then((r) => { if (!r.ok) throw new Error('file ' + r.status); return r.blob(); }).then(blobUrl));
  return cache.get(absolute)!;
}
const URLS = /url\((['"]?)([^'")]+)\1\)/g;
async function inlineUrls(css: string): Promise<string> {
  const found = [...css.matchAll(URLS)].map((m) => m[2]!).filter((u) => !u.startsWith('data:') && !u.startsWith('#'));
  const done = await Promise.all(found.map((u) => inline(u).catch(() => '')));
  let i = 0;
  return css.replace(URLS, (whole, _q: string, u: string) => (u.startsWith('data:') || u.startsWith('#') ? whole : `url("${done[i++]}")`));
}

/** The @font-face rules of the fonts the page uses, with their files inside. */
async function fontFaces(families: Set<string>): Promise<string> {
  const rules: string[] = [];
  for (const sheet of [...document.styleSheets]) {
    let list: CSSRuleList;
    try { list = sheet.cssRules; } catch { continue; }
    for (const rule of [...list]) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const family = rule.style.getPropertyValue('font-family').replace(/['"]/g, '').trim();
      if (families.has(family)) rules.push(rule.cssText);
    }
  }
  return inlineUrls(rules.join('\n'));
}

/** Copies the element with its computed styles written on every node. */
async function styledCopy(node: Element, families: Set<string>): Promise<Element> {
  const copy = node.cloneNode(false) as Element;
  if (node instanceof HTMLElement || node instanceof SVGElement) {
    const cs = getComputedStyle(node);
    let style = '';
    for (const name of [...cs]) style += `${name}:${cs.getPropertyValue(name)};`;
    if (/url\(/.test(style)) style = await inlineUrls(style);
    copy.setAttribute('style', style);
    cs.fontFamily.split(',').forEach((f) => families.add(f.replace(/['"]/g, '').trim()));
  }
  if (node instanceof HTMLImageElement) copy.setAttribute('src', await inline(node.currentSrc || node.src).catch(() => ''));
  for (const child of [...node.childNodes]) {
    if (child.nodeType === Node.ELEMENT_NODE) copy.appendChild(await styledCopy(child as Element, families));
    else if (child.nodeType === Node.TEXT_NODE) copy.appendChild(child.cloneNode());
  }
  return copy;
}

/** The page as a JPEG, `scale` times its size on screen. */
export async function pageJpeg(page: HTMLElement, scale = 2, pageHeight?: number): Promise<{ jpeg: Uint8Array; width: number; height: number }> {
  const { width } = page.getBoundingClientRect();
  const height = Math.max(pageHeight ?? 0, page.getBoundingClientRect().height);
  const families = new Set<string>();
  const copy = await styledCopy(page, families) as HTMLElement;
  // In the file a page fills its paper: no round corners showing the paper behind, and every page the same length, the
  // page's own colour filling the rest and its footer at the bottom (Reviewer, #830 15:29).
  copy.style.margin = '0';
  copy.style.borderRadius = '0';
  copy.style.height = height + 'px';
  copy.style.boxSizing = 'border-box';
  // The footer's written-out position is its place on screen; in the longer page it belongs at the bottom.
  for (const foot of copy.querySelectorAll<HTMLElement>('footer')) for (const side of ['top', 'inset-block-start']) foot.style.setProperty(side, 'auto');
  const fonts = await fontFaces(families);
  const html = new XMLSerializer().serializeToString(copy);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><style>${fonts}</style>` +
    `<foreignObject x="0" y="0" width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${html}</div></foreignObject></svg>`;
  const img = new Image();
  img.decoding = 'sync';
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = getComputedStyle(page).backgroundColor || '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/jpeg', .9));
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
}
