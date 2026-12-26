/**
 * Accessibility extras in Dawn and Dusk, with Plain on main beside them, so a problem the looks add is told apart
 * from one that was there already ("main too").
 *   forced colours   Windows high contrast: text readable, and what's chosen still looks chosen
 *   text at 200%     390 px: nothing cut off, overlapping or wider than the screen
 *   focus            Tab through each screen: the ring has 3:1 contrast with what it covers, along most of the edge
 */
import sharp from 'sharp';
import { blind, launch, legible, open, origins, report, save, shoot, sideways, SIZES } from './harness.mjs';

const only = new RegExp(process.env.LOOKS_ROUTE_FILTER ?? '');
const screens = [
  ['Today', '/dev/today'], ['Today overdue', '/dev/today?overdue'], ['Goals', '/dev/goals'], ['Goal editor', '/dev/goals/g1/edit'],
  ['Community', '/dev/community'], ['Post', '/dev/community/post/sample'], ['New post', '/dev/community/new'], ['Qur’an', '/dev/quran'],
  ['Reader', '/dev/quran/read?page=604'], ['Learn', '/dev/learn'], ['Money', '/dev/money'], ['You', '/dev/you'], ['Settings', '/dev/you/settings'],
  ['Membership', '/dev/you/membership?paid'], ['Family', '/dev/family'], ['Close your day', '/dev/today/close'], ['Notifications', '/dev/today/notifications'],
  ['Leave and grace', '/dev/looks/grace'], ['Certificates', '/dev/looks/certificates'], ['Season', '/dev/seasons/s-now'], ['Month recap', '/dev/looks-states/recap/2026-11-01'],
  ['Sign in', '/signin'], ['Welcome, focus', '/dev/looks/welcome/2'],
  ['Admin members', '/dev/you/members'], ['Admin missed days', '/dev/you/missed-days'], ['Admin payments', '/dev/admin-payments'],
].filter(([name]) => only.test(name));
const still = () => document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '* { transition: none !important; }'; document.head.append(s); });
const browser = await launch();
const rows = [];
const areas = (process.env.LOOKS_AREAS ?? 'forced,zoom,focus').split(',');

const views = [['main', origins.main, 'plain'], ['dawn', origins.on, 'dawn'], ['dusk', origins.on, 'dusk']];
const slug = (value) => value.replace(/[^a-z0-9]+/gi, '-').toLowerCase();

/** Chosen things (tabs, chips, radios, the current page) that look exactly like the ones beside them. */
const unmarked = () => {
  const on = '[aria-pressed="true"], [aria-selected="true"], [aria-checked="true"], [aria-current]:not([aria-current="false"])';
  const off = '[aria-pressed="false"], [aria-selected="false"], [aria-checked="false"], a, button';
  const look = (el) => [el, ...el.querySelectorAll('*')].slice(0, 8).map((node) => {
    const own = ['', '::before', '::after'].map((pseudo) => {
      const c = getComputedStyle(node, pseudo || undefined);
      if (pseudo && c.content === 'none') return '';
      return [c.color, c.backgroundColor, c.borderColor, c.borderWidth, c.borderStyle, c.outlineStyle, c.outlineColor, c.textDecorationLine, c.fontWeight, c.backgroundImage === 'none' ? '' : 'image'].join(',');
    });
    return own.join('/');
  }).join('|');
  const lost = [];
  for (const el of document.querySelectorAll(on)) {
    if (!el.checkVisibility() || el.matches('input')) continue;
    const beside = [...(el.parentElement?.children ?? [])].find((x) => x !== el && x.tagName === el.tagName && x.matches(off) && !x.matches(on));
    if (beside && look(el) === look(beside)) lost.push((el.getAttribute('aria-label') || el.textContent).trim().slice(0, 40));
  }
  return lost;
};

/** Drawings (SVG) that keep their own colours: parts under 3:1 against the window's background, by drawing. */
const faint = () => {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  const rgb = (colour, over) => { c.fillStyle = over ?? 'Canvas'; c.fillRect(0, 0, 1, 1); c.fillStyle = colour; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const light = (v) => v.map((x) => x / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
  const back = light(rgb('Canvas'));
  return [...document.querySelectorAll('body svg')].filter((svg) => svg.checkVisibility() && svg.getBoundingClientRect().width > 60).map((svg) => {
    const parts = [...svg.querySelectorAll('path, circle, line, rect, text, polyline')];
    const weak = parts.filter((part) => {
      const style = getComputedStyle(part);
      const inks = [style.stroke, style.fill].filter((v) => v && v !== 'none' && !v.startsWith('url'));
      return inks.length > 0 && inks.every((ink) => { const l = light(rgb(ink)); return (Math.max(l, back) + 0.05) / (Math.min(l, back) + 0.05) < 3; });
    }).length;
    return { name: svg.getAttribute('aria-label') ?? svg.closest('[aria-label]')?.getAttribute('aria-label') ?? 'drawing', weak, of: parts.length };
  });
};

/** Text cut off by its own box, and pieces of text lying on each other. */
const squeezed = () => {
  // The space that ends a line can hang past the box's edge. Nobody sees it, so only the words count as cut.
  const words = (node) => [...node.textContent.matchAll(/\S+/g)].flatMap((word) => {
    const range = document.createRange();
    range.setStart(node, word.index);
    range.setEnd(node, word.index + word[0].length);
    return [...range.getClientRects()];
  });
  const out = [];
  const seen = [];
  // A row that scrolls sideways ([data-scroll], NEW-POST) may hold items past its edge, but only when each one can be scrolled
  // fully into view and the keyboard's focus brings it there (Reviewer, #830 26 Dec, c564). Proved here, item by item; a row
  // that fails keeps its cut-off text reported, and says why.
  const scrolls = new Set();
  for (const row of document.querySelectorAll('[data-scroll]')) {
    const was = row.scrollLeft;
    const active = document.activeElement;
    const items = [...row.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')];
    const shown = (el) => {
      const r = (el.closest('label') ?? el).getBoundingClientRect();
      const box = row.getBoundingClientRect();
      return r.left >= box.left - 1 && r.right <= box.right + 1;
    };
    const proven = items.length > 0 && items.every((el) => {
      row.scrollLeft = 0;
      el.focus({ preventScroll: false });
      // Focus lands on it, and the row has brought the whole item into view.
      return document.activeElement === el && shown(el);
    });
    row.scrollLeft = was;
    if (active instanceof HTMLElement) active.focus({ preventScroll: true }); else document.activeElement?.blur?.();
    if (proven) scrolls.add(row);
    else out.push(`a sideways row that can't bring each item into view: "${(row.getAttribute('aria-label') ?? row.textContent ?? '').trim().slice(0, 40)}"`);
  }
  // An open sheet is on document.body (SHEET-PORTAL): read it rather than the page behind it.
  const covers = [...document.querySelectorAll('dialog[open], [role="dialog"]')].filter((d) => d.checkVisibility()).pop();
  const walker = document.createTreeWalker(covers ?? document.getElementById('root'), NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim();
    const parent = node.parentElement;
    if (!text || !parent || parent.closest('svg, script, style, option, [aria-hidden="true"]') || !parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    // A long post shows its first lines and a "see more" button right after them: the lines behind it aren't lost.
    const more = parent.matches('[data-clamped]') && parent.nextElementSibling?.matches('button') ? parent.getBoundingClientRect() : null;
    const rects = [...range.getClientRects()].filter((r) => r.width > 2 && r.height > 2 && !(more && r.top > more.bottom - r.height / 2));
    if (!rects.length) continue;
    const style = getComputedStyle(parent);
    if (style.clipPath !== 'none' || (parent.offsetWidth <= 2 && parent.offsetHeight <= 2)) continue; // For screen readers only.
    let pinned = false;
    for (let el = parent; el && el.id !== 'root'; el = el.parentElement) {
      const c = getComputedStyle(el);
      if (['fixed', 'sticky'].includes(c.position)) pinned = true;
      if (el.offsetWidth <= 2 || el.offsetHeight <= 2) { pinned = true; break; }
      const box = el.getBoundingClientRect();
      // Past the edge of a proven sideways row is reached by scrolling it, so it isn't cut (only "off the side" asks the same).
      const inRow = [...scrolls].some((row) => row.contains(parent));
      const cutX = !inRow && ['hidden', 'clip'].includes(c.overflowX) && rects.some((r) => r.right > box.right + 2 || r.left < box.left - 2) && words(node).some((r) => r.right > box.right + 2 || r.left < box.left - 2);
      const cutY = ['hidden', 'clip'].includes(c.overflowY) && rects.some((r) => r.bottom > box.bottom + 3 || r.top < box.top - 3);
      if (cutX || cutY) { out.push(`cut off: "${text.slice(0, 40)}"`); break; }
    }
    if (rects.some((r) => r.right > innerWidth + 1 || r.left < -1) && !parent.closest('[role="tablist"], [data-scroll]')) out.push(`off the side: "${text.slice(0, 40)}"`);
    if (!pinned) seen.push({ text, parent, rects });
  }
  for (let i = 0; i < seen.length; i += 1) for (let j = i + 1; j < Math.min(seen.length, i + 40); j += 1) {
    const [a, b] = [seen[i], seen[j]];
    if (a.parent === b.parent) continue;
    for (const p of a.rects) for (const q of b.rects) {
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
      const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      // Line boxes are taller than letters, so a shared sliver isn't an overlap.
      if (w > 4 && h > Math.min(p.height, q.height) * 0.45) { out.push(`overlap: "${a.text.slice(0, 25)}" and "${b.text.slice(0, 25)}"`); break; }
    }
  }
  return [...new Set(out)];
};

const lum = (r, g, b) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
/** Tabs through the page. For each stop, the pixels that focus changed: how many changed by 3:1 or more, against the edge's length. */
async function rings(page, keep, limit = 45) {
  const weak = [];
  let stops = 0;
  await page.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); });
  for (let i = 0; i < limit; i += 1) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(async () => {
      const el = document.activeElement;
      if (!el || el === document.body || el.dataset.seenFocus) return null;
      el.dataset.seenFocus = '1';
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      // Until it holds still: a slow machine can still be scrolling or laying out, and a box measured then is the wrong spot.
      for (let still = 0, last = '', frames = 0; still < 3 && frames < 120; frames += 1) {
        await new Promise((done) => requestAnimationFrame(done));
        const { x, y, width, height } = el.getBoundingClientRect();
        const now = [x, y, width, height].join();
        still = now === last ? still + 1 : 0;
        last = now;
      }
      // A control drawn by another element (a hidden radio inside its label) shows its ring there.
      // So does one whose ring goes round the whole box it sits in, as "Your post" does.
      const ringed = (node) => { const c = getComputedStyle(node); return c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0; };
      let holder = el;
      while (holder && holder.id !== 'root' && !ringed(holder)) holder = holder.parentElement;
      const own = (holder && holder.id !== 'root' ? holder : el).getBoundingClientRect();
      const box = own.width < 4 || Number(getComputedStyle(el).opacity) === 0 ? (el.closest('label') ?? el.parentElement).getBoundingClientRect() : own;
      return { x: box.x, y: box.y, w: box.width, h: box.height, name: (el.getAttribute('aria-label') || el.labels?.[0]?.textContent || el.textContent || el.id || el.tagName).trim().slice(0, 40), tag: el.tagName.toLowerCase() };
    });
    if (!at) break;
    if (at.w < 4 || at.h < 4) continue;
    stops += 1;
    const view = page.viewportSize();
    const pad = 6;
    const x = Math.max(0, Math.floor(at.x - pad)); const y = Math.max(0, Math.floor(at.y - pad));
    const clip = { x, y, width: Math.min(view.width - x, Math.ceil(at.w + pad * 2)), height: Math.min(view.height - y, Math.ceil(at.h + pad * 2)) };
    if (clip.width < 4 || clip.height < 4) continue;
    const style = 'input, textarea { caret-color: transparent !important; }';
    const focused = await page.screenshot({ clip, animations: 'disabled', style });
    await page.evaluate(() => { window.__was = document.activeElement; window.__was.blur(); });
    const resting = await page.screenshot({ clip, animations: 'disabled', style });
    await page.evaluate(() => window.__was.focus({ preventScroll: true, focusVisible: true }));
    const [a, b] = await Promise.all([focused, resting].map((png) => sharp(png).removeAlpha().raw().toBuffer()));
    let strong = 0; let any = 0;
    for (let p = 0; p < a.length; p += 3) {
      const one = lum(a[p], a[p + 1], a[p + 2]); const two = lum(b[p], b[p + 1], b[p + 2]);
      if (a[p] !== b[p] || a[p + 1] !== b[p + 1] || a[p + 2] !== b[p + 2]) any += 1;
      if ((Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05) >= 3) strong += 1;
    }
    const edge = 2 * (Math.min(at.w, view.width) + Math.min(at.h, view.height));
    if (strong < edge * 0.8) {
      await keep(`${stops}-focused`, focused);
      await keep(`${stops}-resting`, resting);
      weak.push(`${at.tag} "${at.name}" ${any ? `${Math.round((strong / edge) * 100)}% of its edge at 3:1` : 'shows nothing'}`);
    }
  }
  return { stops, weak };
}

async function visit(area, name, pathname, width) {
  const seen = {};
  for (const [view, origin, look] of views) {
    let found = [];
    let stops = 0;
    try {
      const { ctx, page } = await open(browser, {
        origin, pathname, look, width, size: SIZES[width], init: pathname.includes('/read') ? still : undefined, context: area === 'forced' ? { forcedColors: 'active' } : {},
      });
      try {
        if (area === 'forced') {
          const height = await page.evaluate(() => document.documentElement.scrollHeight);
          let texts = 0;
          for (let y = 0; y < height; y += 600) {
            await page.evaluate((top) => window.scrollTo(0, top), y);
            const ink = await legible(page);
            texts += ink.read;
            found.push(...ink.low.map((l) => 'hard to read: ' + l));
          }
          if (view === 'main') seen.texts = texts;
          found.push(...blind(texts, seen.texts));
          found.push(...(await page.evaluate(unmarked)).map((l) => `chosen looks like the rest: "${l}"`));
          await page.evaluate(() => window.scrollTo(0, 0));
          const drawings = await page.evaluate(faint);
          if (view === 'main') seen.drawings = drawings;
          for (const [i, d] of drawings.entries()) if (d.weak > (seen.drawings?.[i]?.weak ?? 0)) found.push(`drawing "${d.name}": ${d.weak} of ${d.of} parts nearly invisible (main ${seen.drawings?.[i]?.weak ?? 0})`);
        } else if (area === 'zoom') {
          await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
          await page.waitForTimeout(300);
          found = await page.evaluate(squeezed);
          const over = await sideways(page);
          if (over > 1) found.push(`${over}px wider than the screen`);
        } else {
          const result = await rings(page, (stop, png) => save(`focus-${width}-${slug(name)}-${view}-${stop}`, png));
          stops = result.stops;
          found = result.weak;
          if (!stops) found.push('nothing took focus');
        }
        if (area !== 'focus') await save(`${area}-${width}-${slug(name)}-${view}`, await shoot(page));
      } finally { await ctx.close(); }
    } catch (error) { found = ['could not check: ' + error.message.split('\n')[0]]; }
    found = [...new Set(found)];
    seen[view] = found;
    if (view === 'main') continue;
    // A check that didn't really run is never "also on main": both sides failing that way means nothing was checked.
    const both = found.filter((f) => seen.main.includes(f) && !/^(could read only|could not check|nothing took focus)/.test(f));
    rows.push({ state: `${area}: ${name}`, width, look: view, problems: found.filter((f) => !both.includes(f)), mainToo: both, stops });
  }
}

const jobs = [];
for (const area of areas) for (const [name, pathname] of screens) for (const width of area === 'zoom' ? [390] : [390, 1440]) jobs.push(() => visit(area, name, pathname, width));
await Promise.all(Array.from({ length: Number(process.env.LOOKS_WORKERS ?? 3) }, async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await job(); }));
await browser.close();
await report('a11y', rows);
const shared = [...new Set(rows.flatMap((r) => r.mainToo.map((m) => `${r.state} ${r.width}: ${m}`)))];
console.log(`Also on main, not added by the looks: ${shared.length}`);
for (const line of shared.slice(0, 60)) console.log('  main too  ' + line);
