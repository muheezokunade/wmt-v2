import { expect, test, type Page } from '@playwright/test';

// #830 (24 Dec), voice notes of up to 10 minutes: a call, a closed tab and a lost microphone don't lose what was said.
// Chrome only: it can stand in for a microphone. The sound is a beep.
test.use({
  permissions: ['microphone'], serviceWorkers: 'block',
  // These replace the config's launch options, so a machine with its own browser names it in PW_CHROMIUM (GitHub doesn't need it).
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], executablePath: process.env.PW_CHROMIUM || undefined },
});
test.skip(({ browserName }) => browserName !== 'chromium', 'No stand-in microphone');
test.beforeEach(() => { test.skip(test.info().project.name !== '390', 'the same at every width'); });

type Held = Window & { held: { sound?: AudioContext; mic?: MediaStream; note?: Blob; asked: number } };
// NOTES-ON-WHATSAPP: the recorder shows where a Space doesn't take WhatsApp notes (?nowhatsapp).
async function open(page: Page, at = '/dev/looks/missed/note?nowhatsapp') {
  await page.addInitScript(() => {
    const held: Held['held'] = { asked: 0 };
    (window as unknown as Held).held = held;
    const Real = window.AudioContext;
    window.AudioContext = class extends Real { constructor(o?: AudioContextOptions) { super(o); held.sound = this; } };
    const devices = navigator.mediaDevices;
    const ask = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (what) => { held.asked += 1; held.mic = await ask(what); return held.mic; };
    const url = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (what: Blob | MediaSource) => { if (what instanceof Blob && what.type.startsWith('audio')) held.note = what; return url(what); };
  });
  await page.goto(at);
}
const timer = async (page: Page) => {
  const [m, s] = (await page.getByRole('timer').innerText()).split(':').map(Number);
  return m! * 60 + s!;
};
/** How long the note really plays for. */
const sound = (page: Page) => page.evaluate(async () => {
  const note = (window as unknown as Held).held.note!;
  return (await new OfflineAudioContext(1, 48_000, 48_000).decodeAudioData(await note.arrayBuffer())).duration;
});
const paused = (page: Page) => page.getByText('Recording paused. What you’ve said is kept.').or(page.getByText("Recording paused. What you've said is kept."));
const carryOn = (page: Page) => page.getByRole('button', { name: 'Carry on recording' });
async function record(page: Page, seconds: number) {
  await page.getByRole('button', { name: 'Start recording' }).click();
  await expect.poll(() => timer(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(seconds);
}
async function finish(page: Page) {
  await page.getByRole('button', { name: 'Stop recording' }).click();
  await expect(page.getByRole('button', { name: 'Play your note' })).toBeEnabled();
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as Held).held.note))).toBe(true);
}

test('a call pauses the note, the time stands still, and they carry on in the same one', async ({ page }) => {
  await open(page);
  await record(page, 3);
  await page.evaluate(() => (window as unknown as Held).held.sound!.suspend()); // as an iPhone does for a call
  await expect(paused(page)).toBeVisible();
  const at = await timer(page);
  await page.waitForTimeout(3000);
  expect(await timer(page)).toBe(at);
  await carryOn(page).click();
  await expect.poll(() => timer(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(at + 3);
  await finish(page);
  // What the timer says is what an admin will hear.
  expect(Math.abs((await sound(page)) - (await timer(page)))).toBeLessThan(1.2);
});

test('a call that takes the microphone for good: carrying on asks for it again', async ({ page }) => {
  await open(page);
  await record(page, 2);
  await page.evaluate(() => (window as unknown as Held).held.mic!.getTracks().forEach((t) => { t.stop(); t.dispatchEvent(new Event('ended')); }));
  await expect(paused(page)).toBeVisible();
  const at = await timer(page);
  await carryOn(page).click();
  await expect.poll(() => timer(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(at + 2);
  expect(await page.evaluate(() => (window as unknown as Held).held.asked)).toBe(2);
  await finish(page);
  expect(Math.abs((await sound(page)) - (await timer(page)))).toBeLessThan(1.2);
});

test('the tab closes in the middle: the note is there again, and carries on', async ({ page }) => {
  await open(page);
  await record(page, 5);
  await page.reload();
  await expect(paused(page)).toBeVisible();
  const at = await timer(page);
  expect(at).toBeGreaterThanOrEqual(3); // at most the last second or two is lost
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
  await carryOn(page).click();
  await expect.poll(() => timer(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(at + 3);
  await finish(page);
  expect(Math.abs((await sound(page)) - (await timer(page)))).toBeLessThan(1.2);
});

test('a finished note that was never sent is there to play and send; Redo throws it away', async ({ page }) => {
  await open(page);
  await record(page, 3);
  await finish(page);
  // Five minutes would take five minutes: say the kept note is that long.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const asked = indexedDB.open('wmt-voice');
    asked.onsuccess = () => {
      const work = asked.result.transaction('parts', 'readwrite');
      const cursor = work.objectStore('parts').openCursor();
      cursor.onsuccess = () => { const c = cursor.result; if (c) { c.update({ ...c.value, seconds: 301 }); c.continue(); } };
      work.oncomplete = () => { asked.result.close(); resolve(); };
      work.onerror = () => reject(work.error);
    };
  }));
  await page.reload();
  await expect(page.getByText(/^This is your note from before\. It hasn.t been sent yet\.$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play your note' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled();
  await page.getByRole('button', { name: 'Redo' }).click();
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeEnabled();
  await expect(page.getByRole('timer')).toHaveText('0:00');
});

test("a phone that uses its own recorder: the call pauses it, and a closed tab doesn't lose it", async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(window, 'WebAssembly', { value: undefined }); });
  await open(page);
  await record(page, 3);
  await page.evaluate(() => (window as unknown as Held).held.sound!.suspend());
  await expect(paused(page)).toBeVisible();
  const at = await timer(page);
  await page.waitForTimeout(2000);
  expect(await timer(page)).toBe(at);
  await carryOn(page).click();
  await expect.poll(() => timer(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(at + 2);
  await page.reload();
  // It can't be added to, but it's there to hear.
  await expect(page.getByText(/^This is your note from before/)).toBeVisible();
  expect(await timer(page)).toBeGreaterThanOrEqual(at);
  expect(await sound(page)).toBeGreaterThan(at - 1.2);
});

test('a voice rant that was attached and never posted is there when they record again', async ({ page }) => {
  await open(page, '/dev/community/new?kind=rant');
  await page.getByRole('button', { name: 'Record a voice rant' }).click();
  await expect(page.getByText('Up to 10:00')).toBeVisible();
  await record(page, 3);
  await finish(page);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Voice rant attached.')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Record a voice rant' }).click();
  await expect(page.getByText(/^This is your note from before/)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel recording' }).click();
  await page.getByRole('button', { name: 'Record a voice rant' }).click();
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeEnabled();
  await expect(page.getByRole('timer')).toHaveText('0:00');
});
