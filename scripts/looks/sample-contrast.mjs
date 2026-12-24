/** Supplemental gradient/photo check; axe cannot decide every background. Local synthetic previews only. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { listedElsewhere, runSteps, secondHalf } from './second-half.mjs';

const origin = new URL(process.env.LOOKS_CANDIDATE_URL ?? 'http://127.0.0.1:5173');
if (origin.protocol !== 'http:' || !['127.0.0.1', '[::1]', 'localhost'].includes(origin.hostname))
  throw new Error('This diagnostic only runs on an isolated local preview.');
// LOOKS_SAMPLE_SET=second-half samples those screens and their states instead of the seven pictured ones.
const filter = new RegExp(process.env.LOOKS_ROUTE_FILTER ?? '');
const routes = process.env.LOOKS_SAMPLE_SET === 'second-half' ? [...listedElsewhere, ...secondHalf].filter(([slug]) => filter.test(slug))
  : ['/dev/today', '/dev/goals', '/dev/community', '/dev/quran', '/dev/you', '/dev/family', '/dev/today/close'].map((path) => [path, path]);
const onlyWidths = process.env.LOOKS_WIDTHS?.split(',').map(Number);
const widths = [[390, 844], [820, 1180], [1440, 900]].filter(([w]) => !onlyWidths || onlyWidths.includes(w));
const browser = await chromium.launch({
  executablePath: process.env.LOOKS_CHROMIUM || undefined,
  args: ['--disable-gpu', '--disable-lcd-text'],
});
const observations = [];
const linear = (v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
const luminance = (rgb) => rgb.reduce((sum, v, index) => sum + [0.2126, 0.7152, 0.0722][index] * linear(v / 255), 0);
function contrast(fg, bg) {
  const alpha = fg[3] / 255;
  const l = luminance(bg);
  const paint = luminance(bg.map((v, i) => fg[i] * alpha + v * (1 - alpha)));
  return (Math.max(l, paint) + 0.05) / (Math.min(l, paint) + 0.05);
}

try {
  await Promise.all(widths.map(async ([width, height]) => {
    for (const look of ['dawn', 'dusk']) {
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1,
        reducedMotion: 'reduce', timezoneId: 'Africa/Lagos', serviceWorkers: 'block' });
      try {
        await ctx.route('**/*', (r) => new URL(r.request().url()).origin === origin.origin ? r.continue() : r.abort());
        const page = await ctx.newPage();
        await page.clock.setFixedTime(new Date('2026-12-16T09:30:00Z'));
        await page.addInitScript((value) => {
          localStorage.setItem('wmt.look', value);
          if (location.pathname === '/signin/code') {
            sessionStorage.setItem('wmt.signin.email', 'member@example.test');
            sessionStorage.setItem('wmt.signin.sent_at', String(Date.now()));
          }
        }, look);
        for (const [route, pathname, steps, onlyWidth] of routes) {
          if (onlyWidth && onlyWidth !== width) continue;
          await page.goto(new URL(pathname, origin).href, { waitUntil: 'networkidle' });
          try { await runSteps(page, steps); } catch (error) {
            observations.push({ route, width, look, error: error.message });
            console.log(width, look, route, 'STEP FAILED', error.message.split('\n')[0]);
            continue;
          }
          if (await page.locator('html').getAttribute('data-look') !== look) throw new Error('Start candidate with VITE_LOOKS=true.');
          await page.evaluate(() => window.scrollTo(0, 0)); // Text positions are read from the top.
          // A full-page still should not sample a viewport-stuck action over lower text.
          await page.evaluate(() => {
            document.querySelectorAll('body *').forEach((node) => {
              if (getComputedStyle(node).position === 'sticky') node.style.setProperty('position', 'static', 'important');
            });
          });
          const samples = await page.evaluate(async () => {
            await document.fonts.ready;
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 1;
            const colour = canvas.getContext('2d', { willReadFrequently: true });
            // An open sheet or dialog covers the page, so only its own text is on show.
            const open = [...document.querySelectorAll('dialog[open], [role="dialog"]')].filter((d) => d.checkVisibility()).pop();
            const walker = document.createTreeWalker(open ?? document.getElementById('root'), NodeFilter.SHOW_TEXT);
            const reads = [];
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const parent = node.parentElement;
              const value = node.textContent.trim();
              if (!value || !parent || parent.closest('svg, script, style, [hidden], [aria-hidden="true"], [disabled]')) continue;
              if (!parent.checkVisibility()) continue; // Inside a closed disclosure.
              const style = getComputedStyle(parent);
              const font = Number.parseFloat(style.fontSize);
              if (!font || style.visibility !== 'visible') continue;
              // Ignore clipped accessibility-only spans and decorative controls.
              const range = document.createRange();
              range.selectNodeContents(node);
              const bounds = range.getBoundingClientRect();
              if (bounds.width < 6 || bounds.height < 8 || Number.parseFloat(style.opacity) === 0) continue;
              colour.clearRect(0, 0, 1, 1);
              colour.fillStyle = style.color;
              colour.fillRect(0, 0, 1, 1);
              const fg = [...colour.getImageData(0, 0, 1, 1).data];
              const large = font >= 24 || (Number.parseInt(style.fontWeight) >= 700 && font >= 18.667);
              // Text scrolled past a sheet's edge isn't on show.
              const edge = open?.getBoundingClientRect();
              const rects = [...range.getClientRects()].filter((r) => !edge || (r.top >= edge.top && r.bottom <= edge.bottom && r.bottom <= innerHeight))
                .map(r => [r.x, r.y, r.width, r.height]);
              if (!rects.length) continue;
              reads.push({ value: value.slice(0, 70), fg, threshold: large ? 3 : 4.5, rects });
            }
            return reads;
          });
          // Keep style/layout/underlays, remove only the foreground paint to sample the real pixels behind it.
          const sheet = await page.locator('dialog[open], [role="dialog"]').count();
          const image = await page.screenshot({ fullPage: !sheet, animations: 'disabled',
            style: 'body * { -webkit-text-fill-color: transparent !important; text-shadow: none !important; }' });
          const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
          const failures = [];
          for (const { value, fg, threshold, rects } of samples) {
            let minimum = Infinity;
            for (const [x, y, w, h] of rects) {
              for (const dx of [.15, .33, .5, .66, .85]) for (const dy of [.33, .5, .66]) {
                const px = Math.floor(x + w * dx), py = Math.floor(y + h * dy);
                if (px < 0 || py < 0 || px >= info.width || py >= info.height) continue;
                const offset = (py * info.width + px) * info.channels;
                const pixel = [...data.subarray(offset, offset + info.channels)];
                minimum = Math.min(minimum, contrast(fg, pixel));
              }
            }
            if (minimum < threshold) failures.push({ text: value, minimum: +minimum.toFixed(2), threshold });
          }
          observations.push({ route, width, look, sampled: samples.length, failures });
          console.log(width, look, route, failures.length + ' items for manual review');
        }
      } finally { await ctx.close(); }
    }
  }));
} finally {
  await browser.close();
  const output = process.env.LOOKS_CONTRAST_REPORT ?? 'test-results/looks/gradient-samples.json';
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(observations, null, 2));
}
