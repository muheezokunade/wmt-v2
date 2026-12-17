import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { launch, open } from './harness.mjs';
await mkdir('diag-out', { recursive: true });
const b = await launch('webkit');
// The lightest pixel where the title and the big number are: white text in Dusk reads near 255, black text under about 100.
async function lightest(page, buf) {
  const box = await page.locator('h1').first().boundingBox();
  const { data, info } = await sharp(buf).extract({ left: Math.floor(box.x), top: Math.floor(box.y), width: Math.max(10, Math.floor(Math.min(box.width, 70))), height: Math.floor(box.height) }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let top = 0; for (let i = 0; i < data.length; i += info.channels) top = Math.max(top, Math.min(data[i], data[i + 1], data[i + 2])); return top;
}
const ink = (page) => page.evaluate(() => [getComputedStyle(document.body).color, getComputedStyle(document.querySelector('h1')).color, getComputedStyle(document.documentElement).getPropertyValue('--ink').trim()].join(' | '));
for (const [server, origin] of [['dev', 'http://127.0.0.1:5173'], ['built', 'http://127.0.0.1:5176']]) for (const path of ['/dev/today?overdue', '/dev/today', '/dev/goals']) {
  let bad = 0, errors = 0; const n = 40; const notes = [];
  for (let i = 0; i < n; i += 1) {
    try {
      const { ctx, page } = await open(b, { origin, pathname: path, look: 'dusk', width: 390, size: [390, 844] });
      const first = await page.screenshot({ animations: 'disabled' }); const one = await lightest(page, first); const c1 = await ink(page);
      if (one < 180) {
        bad += 1; await page.waitForTimeout(600); const two = await lightest(page, await page.screenshot({ animations: 'disabled' }));
        await page.evaluate(() => { document.body.style.zoom = '1.0001'; }); const three = await lightest(page, await page.screenshot());
        notes.push(`load ${i}: lightest ${one}, computed ${c1}; 0.6 s later ${two}; after a repaint ${three}`); await writeFile(`diag-out/${server}${path.replace(/\W+/g, '-')}-${i}.png`, first);
      }
      await ctx.close();
    } catch (e) { errors += 1; if (errors === 1) notes.push('error: ' + e.message.split('\n')[0]); }
  }
  console.log(`${server} ${path}: ${bad} of ${n} dark, ${errors} errors`); for (const t of notes) console.log('  ' + t);
}
await b.close();
