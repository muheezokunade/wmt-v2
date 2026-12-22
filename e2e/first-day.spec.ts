import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// FIRST-DAY (#27, 22 Dec): what a new member does on launch night, start to finish in a browser on a phone, with no
// invite: the Join page, the emailed code, Welcome, a goal of her own, then on her first day a tick and closing the day.
// Local Supabase only: it reads the code from the local test mailbox and moves her plan on by a day in the database.
// Two things stand in: the registration Worker (its own tests cover it; the same database function saves her place), and
// the night passing (her actions start "tomorrow", so they're moved to today).
const DB = process.env.DB_URL ?? '';
const MAIL = process.env.MAIL_URL ?? 'http://127.0.0.1:54324';
const local = /@(127\.0\.0\.1|localhost)[:/]/.test(DB);

/** One statement on the local database. Values are passed as psql variables, never put into the SQL. */
function sql(statement: string, values: Record<string, string>): string {
  const vars = Object.entries(values).flatMap(([k, v]) => ['-v', `${k}=${v}`]);
  return execFileSync('psql', [DB, '-qAt', '-v', 'ON_ERROR_STOP=1', ...vars], { input: statement }).toString().trim();
}

/** The code in the newest email to this address, from the local test mailbox. Nothing is really sent. */
async function emailedCode(address: string): Promise<string> {
  let code = '';
  await expect.poll(async () => {
    const found = (await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`)).json()) as { messages?: Array<{ ID: string }> };
    const id = found.messages?.[0]?.ID;
    if (!id) return '';
    const { Text } = (await (await fetch(`${MAIL}/api/v1/message/${encodeURIComponent(id)}`)).json()) as { Text: string };
    code = /\b\d{8}\b/.exec(Text)?.[0] ?? '';
    return code;
  }, { message: 'the sign-in code arrives', timeout: 30_000 }).toMatch(/^\d{8}$/);
  return code;
}

test('FIRST-DAY: a new member joins, says her welcome, sets a goal, ticks and closes her day', async ({ page }, testInfo) => {
  test.skip(!local, 'needs the local Supabase (e2e-local.yml)');
  test.skip(testInfo.project.name !== '390', 'one new member, on a phone');
  test.setTimeout(180_000);
  const seen = watch(page);
  const screen = (name: string, heading?: string | RegExp) => checkScreen(page, testInfo, seen, `first-day-${name}`, heading);
  const next = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const email = `qa-first-day-${Date.now().toString(36)}@example.test`;

  await test.step('Join page: her place is saved', async () => {
    await page.route('**/v1/register', async (route) => {
      const sent = route.request().postDataJSON() as { season: string; name: string; email: string; phone: string; focus: string[] };
      sql("select public.register_website_season(:'season', :'name', :'email', :'phone', array[:'focus'])", { ...sent, focus: sent.focus[0]! });
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto('/join/2027');
    await page.getByLabel('First name').fill('Newcomer');
    await page.getByLabel('WhatsApp number').fill('0801 234 5678');
    await page.getByLabel('Email').fill(email);
    await next('Continue');
    await page.getByRole('checkbox', { name: 'Fitness' }).check();
    await next('Save my place');
    await screen('1-place-saved', 'Your place is saved');
  });

  await test.step('Open the app: she signs in with a code and is in WMT, with no invite', async () => {
    await page.getByRole('link', { name: 'Open the app' }).click();
    await expect(page).toHaveURL(/\/signin$/);
    await page.getByRole('textbox', { name: /email/i }).fill(email);
    await next('Send me a code');
    await page.getByLabel('8-digit code', { exact: true }).fill(await emailedCode(email));
    await expect(page).toHaveURL(/\/welcome\/1$/, { timeout: 30_000 });
  });

  await test.step('Welcome, all six steps and the manifesto', async () => {
    await page.getByLabel('What should we call you?').fill('Newcomer');
    await page.getByRole('radio', { name: 'Sister' }).click();
    await page.getByRole('checkbox', { name: /18 or over/ }).check();
    await next('Continue');
    await page.locator('main').getByRole('button').first().click();
    await next('That’s me');
    await next('None of these');
    await screen('2-starter-plan', /Start with a plan/);
    await next('Looks good');
    await page.getByRole('checkbox', { name: /accept the WMT rules/ }).check();
    await next('I commit, bi’idhnillah');
    await next('I agree');
    await next('Continue to the manifesto');
    await next("I've read it, Bismillah");
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByText(/Your first day starts tomorrow/)).toBeVisible();
    await screen('3-today-before', 'Today');
  });

  await test.step('A goal of her own', async () => {
    await page.goto('/goals/new');
    await page.getByRole('radiogroup', { name: 'Pillar' }).getByRole('radio', { name: 'Health' }).click();
    await page.getByLabel('Your goal', { exact: true }).fill('Stretch every morning');
    await page.getByLabel('Target number').fill('10');
    await page.getByLabel('Target unit').fill('stretches');
    await page.locator('#action-title').fill('Stretch for 5 minutes');
    await next('Done');
    await next('Save goal');
    await expect(page).toHaveURL(/\/goals$/);
    await expect(page.getByText('Stretch every morning').first()).toBeVisible();
    await screen('4-goals', 'Goals');
  });

  await test.step('Her first day: she ticks her action, and it stays ticked', async () => {
    // The night passes: what starts tomorrow starts today, and she joined yesterday.
    const member = sql("select id from auth.users where email = :'email'", { email });
    expect(member).toMatch(/^[0-9a-f-]{36}$/);
    sql(`begin;
      update public.tasks set effective_from = effective_from - 1 where owner_id = :'member';
      update public.goals set month = date_trunc('month', now() at time zone 'Africa/Lagos')::date where owner_id = :'member';
      update public.memberships set created_at = created_at - interval '1 day' where user_id = :'member';
      commit;`, { member });
    await page.goto('/today');
    const tick = page.getByRole('checkbox', { name: /Stretch for 5 minutes/ });
    await expect(tick).toBeVisible();
    await tick.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Yes, Alhamdulillah' }).click();
    await expect(tick).toBeChecked();
    await expect.poll(() => sql("select count(*) from public.task_days td join public.tasks t on t.id = td.task_id where t.owner_id = :'member' and t.title = 'Stretch for 5 minutes'", { member })).toBe('1');
    await page.reload();
    await expect(tick).toBeChecked();
    await screen('5-ticked', 'Today');
  });

  await test.step('She closes her day', async () => {
    await page.goto('/today/close');
    await page.getByRole('radiogroup').first().getByRole('radio').nth(3).click();
    await page.locator('#gratitude').fill('My first day');
    await next('Close my day');
    await expect(page.getByText(/khayran for showing up today/)).toBeVisible();
    await screen('6-closed');
    await page.goto('/today/close');
    await expect(page.locator('#gratitude')).toHaveValue('My first day');
  });
});
