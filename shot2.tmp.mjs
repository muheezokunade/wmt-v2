import { chromium } from '@playwright/test';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const scr of process.argv.slice(2)) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => { try { localStorage.setItem('wmt.look', 'dawn'); } catch {} });
  const p = await ctx.newPage();
  await p.goto(`http://localhost:5179/dev/quran/${scr}`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `/tmp/shots/quran-${scr || 'home'}.png` });
  await ctx.close();
}
await b.close();
