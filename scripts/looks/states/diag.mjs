// Diagnosis only, never merged: why can't Safari's engine press "Start recording" on main in Plain?
import { areas } from './states.mjs';
import { launch, open, origins } from './harness.mjs';
const item = areas.voice.find(([name]) => name === 'recording');
const { steps: _steps, ...options } = item[2];
const browser = await launch('webkit');
for (const [side, look] of [['on', 'dawn'], ['on', 'plain'], ['main', 'plain'], ['off', 'plain']]) for (const clock of [options.clock ?? 'fixed', 'real']) for (let turn = 1; turn <= 2; turn += 1) {
  const opened = await open(browser, { origin: origins[side], pathname: item[1], look, width: 390, ...options, clock }).catch((e) => ({ failed: e.message }));
  const label = `${side} ${look} clock=${clock} #${turn}`;
  if (opened.failed) { console.log(label, 'OPEN FAILED', opened.failed.slice(0, 600)); continue; }
  const { page, ctx, errors } = opened;
  const b = page.getByRole('button', { name: 'Start recording' }).first();
  const at = await b.evaluate((el) => { const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { box: [r.x, r.y, r.width, r.height].map(Math.round), top: top?.outerHTML.slice(0, 160), same: el.contains(top), look: document.documentElement.dataset.look }; }).catch((e) => e.message.slice(0, 200));
  let click = 'ok';
  try { await b.click({ timeout: 8000 }); } catch (e) { click = e.message.slice(0, 1500); }
  await page.clock.runFor(2000).catch(() => undefined); await page.waitForTimeout(3000);
  const after = await page.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || e.textContent)).catch((e) => e.message.slice(0, 200));
  const said = await page.getByRole('alert').allTextContents().catch(() => []);
  console.log(`\n### ${label}\n`, JSON.stringify(at), '\nclick:', click, '\nafter:', JSON.stringify(after), JSON.stringify(said), '\nerrors:', JSON.stringify(errors.slice(0, 4)));
  await ctx.close();
}
await browser.close();
