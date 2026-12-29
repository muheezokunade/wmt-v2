// SEE-THROUGH: everything that opens over a page, each in Dusk and Dawn at 390, over a page scrolled so there are words
// behind. Made-up members on the local Saturday copy (stm). node scenarios.mjs <port> [name filter]
import { execFileSync } from 'node:child_process';
const port = +process.argv[2];
const only = process.argv[3] ? new RegExp(process.argv[3]) : null;
const member = { id: 'aa0d0000-0000-4000-8000-000000000133', email: 'admin-wkd-133@example.test', sid: '5e800b7d-53cf-52a5-857d-f4a63c378215' };
const owner = { id: 'aa0d0000-0000-4000-8000-000000000001', email: 'admin-wkd-001@example.test', sid: '2e800b7d-53cf-52a5-857d-f4a63c378215', aal: 'aal2' };
const newcomer = { id: 'aa0d0000-0000-4000-8000-000000000416', email: 'admin-wkd-416@example.test', sid: '6e800b7d-53cf-52a5-857d-f4a63c378215' };
const now = '2027-01-02T12:30:00Z';
const cls = (c) => `[class*="_${c}_"]`;
const S = [
  { name: 'tab-bar', user: member, path: '/today', scroll: 700, overlay: cls('nav') },
  { name: 'tick-sheet', user: member, path: '/today', scroll: 500,
    act: "const b = p.locator('button[aria-pressed=\"false\"], [role=checkbox][aria-checked=\"false\"]').first(); await b.scrollIntoViewIfNeeded(); await b.click();", overlay: cls('sheet') },
  { name: 'belt-sheet', user: member, path: '/today', scroll: 400, overlay: cls('sheet') },
  { name: 'goal-editor-save-bar', user: member, path: '/goals/new', scroll: 400, overlay: cls('saveBar') },
  { name: 'family-write-bar', user: member, path: '/community/family', scroll: 400, overlay: cls('write') },
  { name: 'compose-publish-bar', user: member, path: '/community/new', act: "await p.locator('textarea').first().fill('A made-up post with enough words to fill the box and show the bar.');", overlay: cls('publishBar') },
  { name: 'close-actions', user: member, path: '/today/close', scroll: 300, overlay: cls('actions'), now: '2027-01-02T20:30:00Z' },
  { name: 'post-reply-bar', user: member, path: '/community/post/aa0d0000-0000-4000-8000-00000000c001', scroll: 300, overlay: cls('write') },
  { name: 'quran-ayah-sheet', user: member, path: '/grow/quran/read', scroll: 300, act: "await p.locator('[data-ayah], button[aria-label*=yah]').first().click();", overlay: 'dialog[open]' },
  { name: 'week-story', user: member, path: '/today/week', overlay: cls('screen') },
  { name: 'store-header', user: member, path: '/store', scroll: 500, overlay: cls('top') },
  { name: 'admin-clear-sheet', user: owner, path: '/admin/missed-days', scroll: 200,
    act: "await p.getByRole('button', { name: /^Clear / }).first().click();", overlay: '[role=dialog]' },
  { name: 'admin-space-save-bar', user: owner, path: '/admin/space', scroll: 200,
    act: "await p.getByText('70%', { exact: true }).first().click(); await p.waitForTimeout(300); await p.evaluate(() => window.scrollTo(0, 300));", overlay: cls('saveOn') },
  { name: 'admin-video', user: owner, path: '/admin', act: "await p.getByRole('button', { name: /Watch: the daily round/ }).first().click();", overlay: 'dialog[open], [role=dialog]' },
  { name: 'welcome-go-bar', user: newcomer, path: '/welcome/1', scroll: 200, overlay: cls('go') },
];
for (const s of S) {
  if (only && !only.test(s.name)) continue;
  for (const look of ['dusk', 'dawn']) {
    const cfg = { now, ...s, name: `${s.name}-${look}`, look, port, width: 390 };
    try { console.log(execFileSync('node', ['/tmp/st-tools/measure.mjs', JSON.stringify(cfg)], { encoding: 'utf8', timeout: 120000 }).trim()); }
    catch (e) { console.log(JSON.stringify({ name: cfg.name, error: String(e.message).slice(0, 200) })); }
  }
}
