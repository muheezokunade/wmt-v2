/**
 * The states nobody had shown yet. [name, path, { steps, api, ... }]: `steps` puts the real screen in that state and
 * throws if it can't, so nothing is skipped quietly. `api` answers the stubbed addresses (harness.mjs).
 */
import { expect } from '@playwright/test';

const button = (page, name, options = {}) => page.getByRole('button', { name, ...options }).first();
/** Pages with a Next: on to a later one. Main may still show it all at once, with no Next. */
const toTheEnd = async (page, times) => {
  await expect(page.getByRole('heading').first()).toBeVisible();
  await page.waitForTimeout(400);
  for (let i = 0; i < times && await page.getByRole('button', { name: 'Next', exact: true }).count(); i += 1) await press(page, 'Next');
};
const press = (page, name, options) => button(page, name, options).click();
const S = '/dev/looks-states/';
const L = '/dev/looks/';

/**
 * Records for `seconds`, then stops. Since TEN-MINUTES the recorder counts the sound it has really been given, not the clock, so
 * the stand-in microphone gives nothing until asked, then exactly `seconds` of tone, quickly (giveSound, below). The page's own
 * clock is moved on as well, for a recorder that counts by the clock (main).
 */
async function record(page, seconds) {
  await press(page, 'Start recording');
  // The encoder loads for real while the page's clock stands still, so nudge the clock until it starts.
  await expect(async () => { await page.clock.runFor(50); await expect(button(page, 'Stop recording')).toBeVisible({ timeout: 100 }); }).toPass({ timeout: 15_000 });
  await page.evaluate((s) => window.__giveSound?.(s), seconds);
  await page.clock.runFor((seconds - 2) * 1000);
  // To the same second every time, however many nudges the start took.
  const shown = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  await expect(async () => { await page.clock.runFor(100); expect(await page.getByRole('timer').textContent()).toBe(shown); }).toPass({ timeout: 20_000 });
}
async function recorded(page, seconds) {
  await record(page, seconds);
  await press(page, 'Stop recording');
  await expect(button(page, 'Play your note')).toBeVisible();
}
/**
 * The stand-in microphone for a recording: silence that counts for nothing until `window.__giveSound(seconds)`, then exactly that
 * much tone, about 50 times faster than it would play. Nothing else reads a buffer's samples on these pages.
 */
const giveSound = () => {
  const real = AudioBuffer.prototype.getChannelData;
  let left = 0;
  window.__giveSound = (seconds) => { left = Math.round(seconds * new AudioContext().sampleRate); };
  AudioBuffer.prototype.getChannelData = function (channel) {
    const data = real.call(this, channel);
    if (left <= 0) return new Float32Array(0);
    const n = Math.min(left, data.length * 50);
    left -= n;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i += 1) out[i] = data[i % data.length];
    return out;
  };
};
const note = { clock: 'run', init: giveSound };
// No fades on the printed page, so each picture is taken of the finished page. Same on every side.
const still = { init: () => document.addEventListener('DOMContentLoaded', () => {
  const style = document.createElement('style'); style.textContent = '* { transition: none !important; }'; document.head.append(style);
}) };
const lastDay = new Date('2026-12-31T13:00:00Z'); // Goals can be changed from noon on the month's last day.
// The end of the sample membership's paid period (30 days from the harness's clock), as the database gives it.
const quote = { in_trial: false, access_until: '2027-01-15T09:30:00Z', days_remaining: 30, fee_kobo: 0, amount_kobo: 0, voice_notes: 0 };
const askToCancel = async (page) => {
  await press(page, 'Cancel membership');
  await expect(page.getByRole('group', { name: /^Cancel your membership\?|early-exit charge/i })).toBeVisible();
};
const alertSays = (page, text) => expect(page.getByRole('alert').filter({ hasText: text })).toBeVisible();
const png = async (page, width, height) => Buffer.from((await page.evaluate(([w, h]) => {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const c = canvas.getContext('2d'); c.fillStyle = '#f2a65a'; c.fillRect(0, 0, w, h); c.fillStyle = '#23395d'; c.fillRect(0, 0, w, h / 2);
  return canvas.toDataURL('image/png');
}, [width, height])).split(',')[1], 'base64');
const attach = async (page, count) => {
  const files = await Promise.all(Array.from({ length: count }, async (_, i) => ({ name: `sample-${i}.png`, mimeType: 'image/png', buffer: await png(page, 400, [500, 300, 400, 700][i]) })));
  await page.locator('#post-photo').setInputFiles(files);
  await expect(page.getByText(count === 1 ? 'Photo attached.' : `${count} photos attached.`)).toBeVisible();
};

export const areas = {
  voice: [
    ['recording', L + 'missed/buddy?nowhatsapp', { ...note, steps: (page) => record(page, 70) }],
    ['recorded, ready to send', L + 'missed/buddy?nowhatsapp', { ...note, steps: (page) => recorded(page, 130) }],
    ['playing it back', L + 'missed/buddy?nowhatsapp', { ...note, steps: async (page) => { await recorded(page, 130); await press(page, 'Play your note'); await expect(button(page, 'Pause')).toBeVisible(); } }],
    ['uploading', L + 'missed/buddy?nowhatsapp', { ...note, api: { '/v1/files': 'hang' }, steps: async (page) => { await recorded(page, 130); await press(page, 'Send'); await expect(button(page, 'Sending…')).toBeVisible(); } }],
    ['upload failed', L + 'missed/buddy?nowhatsapp', { ...note, api: { '/v1/files': 'offline' }, steps: async (page) => { await recorded(page, 130); await press(page, 'Send'); await alertSays(page, 'Your recording is still here'); } }],
    ['microphone blocked', L + 'missed/buddy?nowhatsapp', { steps: async (page) => {
      await page.evaluate(() => { MediaDevices.prototype.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError')); });
      await press(page, 'Start recording'); await alertSays(page, 'WMT needs your microphone');
    } }],
    ['voice rant, ready', S + 'post/voice', { steps: async (page) => { await press(page, 'Load voice rant'); await expect(button(page, 'Play voice rant')).toBeVisible(); await page.waitForTimeout(200); } }],
    ['voice rant, playing', S + 'post/voice', { steps: async (page) => { await press(page, 'Load voice rant'); await page.waitForTimeout(200); await press(page, 'Play voice rant'); await expect(button(page, 'Pause voice rant')).toBeVisible(); } }],
  ],
  photo: [
    ['one photo, before posting', '/dev/community/new', { steps: (page) => attach(page, 1) }],
    ['four photos, before posting', '/dev/community/new', { steps: (page) => attach(page, 4) }],
    ['a file that isn’t a photo', '/dev/community/new', { steps: async (page) => {
      await page.locator('#post-photo').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a photo') });
      await alertSays(page, 'Couldn’t prepare that photo');
    } }],
    ...[1, 2, 4].map((n) => [`${n} in a post`, S + 'post/photo-' + n, { steps: async (page) => {
      const photos = page.getByRole('img', { name: /^Photo/ });
      await expect(photos.first()).toBeVisible();
      await page.waitForTimeout(200);
    } }]),
    ['photo that can’t open', S + 'post/failed', { steps: async (page) => {
      const show = page.getByRole('button', { name: /^Show/ });
      if (await show.count()) await show.click();
      await expect(page.getByText('couldn’t be opened').first()).toBeVisible();
    } }],
    ['donation proof chosen', L + 'missed/open', { steps: async (page) => {
      await page.locator('input[type="file"]').setInputFiles({ name: 'a-very-long-receipt-file-name-from-my-bank-app-2026-12-16.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
      await expect(button(page, 'Send proof')).toBeEnabled();
    } }],
  ],
  recitation: [
    ['ready', S + 'reader', { ...still, steps: (page) => expect(button(page, 'Play recitation')).toBeVisible() }],
    ['playing, word marked', S + 'reader', { ...still, steps: async (page) => { await press(page, 'Play recitation'); await expect(button(page, 'Stop recitation')).toBeVisible(); await expect(page.locator('[data-playing]').first()).toBeVisible(); } }],
    ['couldn’t play', S + 'reader', { ...still, steps: async (page) => { await page.evaluate(() => { window.__soundFails = true; }); await press(page, 'Play recitation'); await expect(page.getByText('This recitation couldn’t play.')).toBeVisible(); } }],
    ['none for this page', S + 'reader?silent', { ...still, steps: (page) => expect(page.getByText('There’s no recitation for this page yet.')).toBeVisible() }],
    ['listening settings', S + 'reader', { ...still, steps: async (page) => { await press(page, 'Reading settings'); await page.getByRole('combobox', { name: 'Repeat ayat from' }).selectOption('0'); await expect(page.getByRole('combobox', { name: 'Repeat ayat to' })).toBeVisible(); } }],
  ],
  cancelling: [
    ['asked', '/dev/you/membership?paid', { api: { 'rpc/membership_exit_quote': quote }, steps: askToCancel }],
    ['still in the trial', '/dev/you/membership?paid', { api: { 'rpc/membership_exit_quote': { ...quote, in_trial: true } }, steps: askToCancel }],
    ['being cancelled', '/dev/you/membership?paid', { api: { 'rpc/membership_exit_quote': quote, 'rpc/cancel_membership': 'hang' }, steps: async (page) => { await askToCancel(page); await press(page, /^Cancel (membership|and owe)/); await expect(button(page, 'Cancelling…')).toBeVisible(); } }],
    ['couldn’t cancel', '/dev/you/membership?paid', { api: { 'rpc/membership_exit_quote': quote, 'rpc/cancel_membership': 'fail' }, steps: async (page) => { await askToCancel(page); await press(page, /^Cancel (membership|and owe)/); await alertSays(page, "We couldn't cancel just now"); } }],
    ['cancelled', '/dev/you/membership?paid', { api: { 'rpc/membership_exit_quote': quote, 'rpc/cancel_membership': quote }, steps: async (page) => { await askToCancel(page); await press(page, /^Cancel (membership|and owe)/); await expect(page.getByText(/^Cancelled\. Your access runs to/)).toBeVisible(); } }],
  ],
  certificate: [
    ['earned, in the list', L + 'certificates', { steps: (page) => expect(page.getByText('Yellow belt').first()).toBeVisible() }],
    ['earned, opened', L + 'certificates/c1', { steps: (page) => expect(page.getByText('Yellow belt').first()).toBeVisible() }],
  ],
  recap: [
    ['month recap', S + 'recap/2026-11-01', { steps: (page) => expect(page.getByText('24').first()).toBeVisible() }],
    ['month so far', S + 'recap/2026-11-01?early', {}],
    ['month recap, review filled', S + 'recap/2026-11-01?review', { steps: (page) => expect(page.getByLabel('What worked this month?')).toHaveValue(/Fajr/) }],
    ['month recap, couldn’t save', S + 'recap/2026-11-01?review', { api: { 'rpc/save_month_review': 'fail' }, steps: async (page) => { await toTheEnd(page, 2); await press(page, 'Save review'); await expect(page.getByText("We couldn't save it.")).toBeVisible(); } }],
    ['year Wrapped', S + 'wrapped/2026', { steps: async (page) => { await expect(page.getByRole('button', { name: /^(Start|Next)$/ })).toBeVisible(); if (await button(page, 'Start').count()) await press(page, 'Start'); await toTheEnd(page, 11); await expect(page.getByText(/May Allaah accept what you did|belts? reached/).first()).toBeVisible(); } }],
    ['year Wrapped, big numbers', S + 'wrapped/2026?long', {}],
    ['year Wrapped, joined as it ended', S + 'wrapped/2026?new', {}],
  ],
  'long text': [
    ['goals', S + 'goals', { sky: 'goals' }],
    ['a goal open', S + 'goals', { sky: 'goals', steps: async (page) => { await page.getByRole('button', { name: /Finish memorising/ }).first().click(); await page.waitForTimeout(200); } }],
    ['editing a goal', S + 'goals/g1/edit', {}],
    ['family and thread', S + 'family', { sky: 'family' }],
    ['month recap', S + 'recap/2026-11-01?long', {}],
    ['Today', '/dev/today?long', { prayers: false, steps: (page) => expect(page.getByText("Prayer times couldn't load.")).toBeVisible({ timeout: 20_000 }) }],
    ['a post and reply', S + 'post/voice', {}],
  ],
  'offline and errors': [
    ['Close your day, saved on this phone', '/dev/today/close', { api: { 'rpc/': 'offline' }, steps: async (page) => {
      await page.getByRole('radio').nth(3).click(); await press(page, /^Close (my|your) day/); await expect(page.getByText("Saved on this phone.")).toBeVisible();
    } }],
    ['Community, not in a family yet', S + 'community?nofamily', { sky: 'community', steps: (page) => expect(page.getByRole('tab', { name: 'Rant' }).or(page.getByText('Rant').first()).first()).toBeVisible() }],
    ['goal not saved', S + 'goals/n1/edit?month=2027-01-01', { now: lastDay, api: { 'rpc/': 'offline' }, steps: async (page) => { await press(page, /^Save/); await expect(page.getByRole('alert').first()).toBeVisible(); } }],
    ['certificates didn’t load', L + 'certificates?state=error', { api: { '/rest/': 'fail' }, steps: (page) => expect(page.getByRole('alert').or(page.getByText(/couldn.t/i)).first()).toBeVisible() }],
    ['cancelling didn’t load', '/dev/you/membership?paid', { api: { 'rpc/membership_exit_quote': 'offline' }, steps: async (page) => { await press(page, 'Cancel membership'); await alertSays(page, /We couldn't (check when your access|work out your early-exit)/); } }],
    ['bail-out refused', L + 'missed/open?coins', { api: { 'rpc/bail_out_miss_item': 'fail' }, steps: async (page) => { await press(page, 'Use 50 coins instead'); await press(page, /^Use 50 coins$/); await expect(page.getByRole('alert').first()).toBeVisible(); } }],
  ],
};
