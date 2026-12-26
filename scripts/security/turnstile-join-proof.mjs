// TURNSTILE-JOIN staging proof (Reviewer, #830 26 Dec 17:41), run by .github/workflows/turnstile-join-proof.yml.
// STAGING ONLY, a made-up person (qa-turnstile+<run>@example.test, a made-up Nigerian number). Prints statuses and error
// names only: never a token, an address typed, or a reply's text.
import { createRequire } from 'node:module';

const { PREVIEW_URL: preview = '', REGISTRATION_URL: registration = '', STEP: step = 'app', RUN_TAG: tag = 'local' } = process.env;

/** A pull request preview on staging, nothing else: never the live app or the main address. */
export const isStagingPreview = (url) => /^https:\/\/[a-z0-9-]+\.wmt-v2\.pages\.dev$/.test(url) && !/^https:\/\/wmt-v2\.pages\.dev$/.test(url);
/** The staging registration Worker, never production's. */
export const isStagingWorker = (url) => /^https:\/\/wmt-registration-staging\.[a-z0-9-]+\.workers\.dev$/.test(url) || /^https:\/\/[a-z0-9.-]*staging[a-z0-9.-]*$/.test(url);
/** The fixed error word in a refusal, or "". */
export const errorWord = (body) => (typeof body?.error === 'string' ? body.error.toLowerCase().replace(/[^a-z_]/g, '').slice(0, 40) : '');

const fail = (line) => { console.log(`not ok - ${line}`); process.exitCode = 1; };
const person = (n) => ({ name: 'Proof', email: `qa-turnstile+${String(tag).replace(/[^a-z0-9]/gi, '').slice(0, 20)}-${n}@example.test`, phone: '+2348100000000' });

async function appSide() {
  const { chromium } = createRequire(import.meta.url)('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const sent = { request: null, status: null, error: '' };
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/v1/register') sent.request = request;
    });
    await page.goto(`${preview}/join/2027`);
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: 'Continue' }).click();
    const who = person('app');
    await page.getByLabel('First name').fill(who.name);
    await page.getByLabel('WhatsApp number').fill(who.phone);
    await page.getByLabel('Email').fill(who.email);
    const answered = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/v1/register', { timeout: 60_000 }).catch(() => null);
    await page.getByRole('button', { name: 'Save my place' }).click();
    const response = await answered;
    if (!response) {
      // No request at all: Cloudflare may be asking this automatic browser to prove itself, or the token never came.
      const challenge = await page.frameLocator('iframe[src*="challenges.cloudflare.com"]').locator('body').count().catch(() => 0);
      fail(challenge ? 'Cloudflare asked this automatic browser to prove itself, so nothing was sent: test by hand on a phone' : 'no sign-up request was sent within 60 seconds');
      return;
    }
    const body = JSON.parse(sent.request?.postData() ?? response.request().postData() ?? '{}');
    const carries = typeof body.turnstile === 'string' && body.turnstile.length > 20;
    console.log(`${carries ? 'ok' : 'not ok'} - 1. the sign-up request carries a robot-check token: ${carries ? 'yes' : 'no'}`);
    if (!carries) process.exitCode = 1;
    const status = response.status();
    const word = status >= 400 ? errorWord(await response.json().catch(() => null)) : '';
    if (status >= 200 && status < 300) console.log(`ok - 2. it saved: ${status}`);
    else fail(`2. it didn't save: ${status} ${word}`.trim());
  } finally {
    await browser.close();
  }
}

async function workerSide() {
  const who = person('worker');
  const response = await fetch(`${registration}/v1/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: preview },
    body: JSON.stringify({ season: '2027', name: who.name, email: who.email, phone: who.phone, focus: ['Qur’an'] }),
  });
  const word = errorWord(await response.json().catch(() => null));
  if (response.status === 403 && word === 'robot_check') console.log('ok - 3. without a token: 403 robot_check');
  else fail(`3. without a token: ${response.status} ${word}${response.ok ? ' (the Worker isn’t asking yet)' : ''}`.trim());
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  if (!isStagingPreview(preview)) { console.log('A staging pull request preview is needed: https://<name>.wmt-v2.pages.dev'); process.exit(1); }
  if (step !== 'app' && !isStagingWorker(registration)) { console.log('The staging registration Worker address is missing or not staging\'s.'); process.exit(1); }
  if (step === 'app' || step === 'all') await appSide();
  if (step === 'worker' || step === 'all') await workerSide();
}
