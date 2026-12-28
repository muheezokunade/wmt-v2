import { expect, test, type Page } from '@playwright/test';

// TEN-MINUTES (Reviewer, #830 25 Dec 01:48): Record is held while the phone looks for a note it kept (VoiceRecorder's
// `looking`). A member can always tap it: with storage that answers, with storage that never answers (some phones), and in
// a private window, where the phone keeps nothing. Chrome only: it can stand in for a microphone. Sample data.
test.use({
  permissions: ['microphone'], serviceWorkers: 'block',
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], executablePath: process.env.PW_CHROMIUM || undefined },
});
test.skip(({ browserName }) => browserName !== 'chromium', 'No stand-in microphone');
test.beforeEach(() => { test.skip(test.info().project.name !== '390', 'the same at every width'); });

const STORAGE = {
  answers: null,
  // indexedDB.open hands back a request that never says anything.
  'never answers': () => { (window.indexedDB as unknown as { open: () => object }).open = () => ({}); },
  // Private windows: refused at once, as Safari and Firefox have done.
  'a private window (refused)': () => { window.indexedDB.open = () => { throw new DOMException('No storage in private browsing', 'InvalidStateError'); }; },
  'a private window (fails)': () => {
    window.indexedDB.open = () => {
      const request = { error: new DOMException('No storage', 'UnknownError') } as unknown as IDBOpenDBRequest;
      setTimeout(() => (request.onerror as ((e: Event) => void) | null)?.(new Event('error')), 10);
      return request;
    };
  },
} as const;

async function tapRecord(page: Page) {
  const start = page.getByRole('button', { name: 'Start recording' });
  // Storage gets up to 2 seconds (STORAGE_WAIT_MS), then Record is free whatever it says. Those 2 seconds start when the
  // page has drawn, and on a busy machine 1 second to spare wasn't enough (measured by hand: 1.7 to 2.0 seconds).
  await expect(start).toBeEnabled({ timeout: 8_000 });
  await start.click();
  await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible();
  await expect.poll(async () => (await page.getByRole('timer').innerText()) !== '0:00', { timeout: 10_000 }).toBe(true);
  await page.getByRole('button', { name: 'Stop recording' }).click();
  await expect(page.getByRole('button', { name: 'Play your note' })).toBeEnabled();
}

for (const [name, storage] of Object.entries(STORAGE)) {
  test(`Record can always be tapped: ${name.startsWith('a private') ? '' : 'storage that '}${name}`, async ({ page }) => {
    if (storage) await page.addInitScript(storage);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/dev/looks/missed/note?nowhatsapp'); // NOTES-ON-WHATSAPP: where the recorder still shows
    await tapRecord(page);
    expect(errors).toEqual([]);
  });
}
