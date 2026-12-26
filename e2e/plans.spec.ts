import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// PLANS-01: 3, 6 and 12-month plans, at 390, 820 and 1440 in Plain, Dawn and Dusk. A synthetic member (and owner); every
// request is answered here, with the flag on as the database would say once Muheez turns it on. Nothing is paid.
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const LOOKS = ['plain', 'dawn', 'dusk'] as const;
const SPACE = { id: 'a4000000-0000-4000-8000-0000000000a1', slug: 'wmt', name: 'We Move Tomorrow' };
const plan = (months: number, amount_kobo: number) => ({ id: `a4000000-0000-4000-8000-0000000000${String(months).padStart(2, '0')}`, months, amount_kobo, currency: 'NGN' });
const PLANS = [plan(1, 500000), plan(3, 1350000), plan(6, 2600000), plan(12, 5000000)];
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

type State = { role: 'member' | 'owner'; status: 'none' | 'trialing' | 'active'; next: string | null; mine: number; saved?: unknown; chosen?: string | null };

async function noAxeViolations(page: Page) {
  await page.evaluate(axeSource);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (c: Document) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run(document))
      .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`));
  expect(violations).toEqual([]);
}

async function signedIn(page: Page, look: string, state: State) {
  const user = { id: 'a4000000-0000-4000-8000-0000000000e9', email: 'plans-browser@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: expires, role: user.role,
    // The owner's second sign-in step (admin pages need it): synthetic, read by the app only.
    aal: 'aal2', amr: [{ method: 'totp', timestamp: expires - 600 }] })).toString('base64url'), 'test'].join('.');
  await page.addInitScript(({ user, jwt, expires, look }) => {
    localStorage.setItem('wmt.remember_until', String(expires * 1000));
    localStorage.setItem('wmt-auth', JSON.stringify({ access_token: jwt, refresh_token: 'synthetic', expires_at: expires, token_type: 'bearer', user }));
    localStorage.setItem('wmt.look', look);
  }, { user, jwt, expires, look });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  await page.route('**/auth/v1/**', (route) => route.fulfill({ status: 200, json: user, headers: cors }));
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const endpoint = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return; }
    let value: unknown = req.headers().accept?.includes('object+json') ? null : [];
    const mine = PLANS.find((p) => p.months === state.mine)!;
    if (endpoint.endsWith('/memberships')) value = [{ role: state.role, space: SPACE }];
    if (endpoint.endsWith('/onboarding')) value = { step: 6, focus: [], blockers: [], completed_at: '2027-01-04T08:00:00Z' };
    if (endpoint.endsWith('/subscriptions')) value = state.status === 'none' ? null : state.status === 'trialing'
      ? { id: 's1', status: 'trialing', trial_ends_at: inDays(3), current_period_end: null, next_charge_at: null, grace_ends_at: null }
      : { id: 's1', status: 'active', trial_ends_at: null, current_period_end: inDays(20), next_charge_at: inDays(20), grace_ends_at: null };
    if (endpoint.endsWith('/member_plans')) value = { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 };
    if (endpoint.endsWith('/payment_methods') && state.status === 'active') value = { card_brand: 'visa', last4: '4081', channel: 'card' };
    if (endpoint.endsWith('/rpc/membership_plans')) value = {
      on: true, plans: PLANS, mine, next: PLANS.find((p) => p.id === state.next) ?? null, first_payment: state.status !== 'active',
    };
    if (endpoint.endsWith('/rpc/my_free_days')) value = inDays(10);
    if (endpoint.endsWith('/rpc/choose_next_plan')) { state.chosen = (req.postDataJSON() as { p_plan: string | null }).p_plan; state.next = state.chosen; value = {}; }
    if (endpoint.endsWith('/rpc/admin_payment_overview')) value = { members: [], payments: [], exits: [] };
    if (endpoint.endsWith('/rpc/member_plan_history')) value = [
      { at: '2026-12-18T08:00:00Z', actor_name: 'Muheez', months: 12, from_kobo: null, to_kobo: 5000000, currency: 'NGN' }];
    if (endpoint.endsWith('/rpc/save_member_plans')) { state.saved = (req.postDataJSON() as { p_plans: unknown }).p_plans; value = []; }
    await route.fulfill({ status: 200, json: value, headers: cors });
  });
}

async function looksRight(page: Page, look: string) {
  const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
  if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
  else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
}

for (const look of LOOKS) {
  test(`PLANS-01: choosing a plan at the first payment, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await signedIn(page, look, { role: 'member', status: 'trialing', next: null, mine: 1 });
    await page.goto('/you/membership');
    await looksRight(page, look);
    const group = page.getByRole('group', { name: 'Choose your plan' });
    await expect(group).toBeVisible();
    await expect(page.getByRole('radio', { name: /Monthly/ })).toBeChecked();
    await expect(group).toContainText('Save 17%');
    // PLANS-UI: cards with 12 months marked Best value and 6 months Popular; a tap anywhere on a card picks it.
    await expect(group.locator('label', { hasText: '12 months' })).toContainText('Best value');
    await expect(group.locator('label', { hasText: '6 months' })).toContainText('Popular');
    await group.locator('label', { hasText: '6 months' }).click({ position: { x: 24, y: 70 } });
    await expect(page.getByRole('radio', { name: /6 months/ })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Pay ₦26,000' })).toBeVisible();
    await page.getByRole('radio', { name: /12 months/ }).check();
    await expect(page.getByRole('button', { name: 'Pay ₦50,000' })).toBeVisible();
    await expect(page.getByText(/^Pay ₦50,000 today and your 12 months start on .* and run to .* can’t be refunded if you leave early\.$/)).toBeVisible();
    // Each choice is a full-width row a thumb can hit.
    const box = await page.getByText('12 months', { exact: true }).locator('xpath=ancestor::label').boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(56);
    await checkScreen(page, testInfo, seen, `plans-choose-${look}`);
    await noAxeViolations(page);
  });

  test(`FREE-DAYS: paying before the first check-in keeps the free days, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await signedIn(page, look, { role: 'member', status: 'none', next: null, mine: 1 });
    await page.goto('/you/membership');
    await looksRight(page, look);
    // FEE-WORDS: the group's own number of days, not "free days".
    await expect(page.getByText('your 10 days start at your first check-in. If you pay now, you keep them.')).toBeVisible();
    await expect(page.getByText(/your month starts on .* If your first check-in is after today, both dates move on\./)).toBeVisible();
    await checkScreen(page, testInfo, seen, `free-days-before-${look}`);
    await noAxeViolations(page);
  });

  test(`PLANS-01: moving to a longer plan, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    const state: State = { role: 'member', status: 'active', next: null, mine: 1 };
    await signedIn(page, look, state);
    await page.goto('/you/membership');
    await looksRight(page, look);
    const section = page.getByRole('region', { name: 'Your plan' });
    await expect(section).toContainText('Monthly, ₦5,000 a month.');
    await expect(section).toContainText('Nothing is charged now.');
    await section.getByRole('radio', { name: /6 months/ }).check();
    await section.getByRole('button', { name: 'Move to 6 months' }).click();
    await expect.poll(() => state.chosen).toBe(PLANS[2]!.id);
    await expect(section).toContainText('6 months, ₦26,000. Nothing is charged before then.');
    await expect(page.getByRole('region', { name: 'Next payment' })).toContainText('₦26,000 for 6 months');
    await expect(page.getByText(/Leaving early isn't refunded/)).toBeVisible();
    await checkScreen(page, testInfo, seen, `plans-move-${look}`);
    await noAxeViolations(page);
  });

  test(`PLANS-01: the owner sets the prices, in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '1440' && testInfo.project.name !== '390', 'the admin screen at a phone and a laptop');
    const seen = watch(page);
    const state: State = { role: 'owner', status: 'active', next: null, mine: 1 };
    await signedIn(page, look, state);
    await page.goto('/admin/payments');
    await looksRight(page, look);
    const plans = page.getByRole('region', { name: 'Plans' });
    await expect(plans.getByLabel('3 months, in naira')).toHaveValue('13500');
    await expect(plans).toContainText('Muheez · 12 months: off → ₦50,000');
    await plans.getByLabel('6 months, in naira').fill('25000');
    await expect(plans).toContainText('₦4,167 a month · Save 17%');
    await plans.getByRole('button', { name: 'Save plans' }).click();
    await expect.poll(() => state.saved).toEqual([
      { months: 3, amount_kobo: 1350000 }, { months: 6, amount_kobo: 2500000 }, { months: 12, amount_kobo: 5000000 }]);
    await checkScreen(page, testInfo, seen, `plans-admin-${look}`);
    await noAxeViolations(page);
  });
}
