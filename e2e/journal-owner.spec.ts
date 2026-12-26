import { expect, test, type Page } from '@playwright/test';

// JOURNAL-OWNER (#27, 22 Dec): two members of one group share a phone. What one of them wrote on Close your day, sent
// or not, is never shown to the other, never sent as the other's, and isn't lost. The real app, with made-up members
// and every answer given here; nothing leaves this browser.
const SPACE = { id: 'a4000000-0000-4000-8000-0000000000a1', slug: 'wmt', name: 'We Move Tomorrow' };
const AMINA = { id: 'a4000000-0000-4000-8000-0000000000e1', name: 'Amina', words: 'Something only Amina should read' };
const MARYAM = { id: 'a4000000-0000-4000-8000-0000000000e2', name: 'Maryam', words: 'What Maryam wrote herself' };
type Person = typeof AMINA;
/** OFFLINE-1: a build with VITE_OFFLINE on. */
const OFFLINE = process.env.OFFLINE_ON === '1';
type Saved = { by: string; reflection: string; body: Record<string, unknown> };

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
const authUser = (p: Person) => ({ id: p.id, email: `${p.name.toLowerCase()}@example.test`, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} });

class Phone {
  saves: Saved[] = [];
  /** The connection drops as an entry is sent, which is when it has to wait on the phone. */
  dropSaves = false;
  constructor(private page: Page) {}

  async start() {
    await this.page.route('**/auth/v1/**', (route) => route.fulfill({ status: 200, json: {}, headers: cors }));
    await this.page.route('**/rest/v1/**', async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const endpoint = new URL(req.url()).pathname;
      let value: unknown = req.headers().accept?.includes('object+json') ? null : [];
      if (endpoint.endsWith('/memberships')) value = [{ role: 'member', space: SPACE }];
      if (endpoint.endsWith('/onboarding')) value = { step: 6, focus: [], blockers: [], completed_at: '2026-01-04T08:00:00Z' };
      if (endpoint.endsWith('/my_day')) value = {
        day, now: new Date().toISOString(), lock_at: `${day}T22:00:00Z`, time_zone: 'Africa/Lagos', standard_pct: 80,
        tasks: [{ id: 't1', title: 'Read a page', anchor: 'evening', at_time: null, must: false, goal_id: 'g1', pillar: 'learning', done: false }],
        result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
      };
      if (endpoint.endsWith('/save_journal_entry')) {
        if (this.dropSaves) return route.abort();
        const token = (req.headers().authorization ?? '').replace('Bearer ', '').split('.')[1] ?? '';
        const { p } = req.postDataJSON() as { p: Record<string, unknown> };
        this.saves.push({ by: (JSON.parse(Buffer.from(token, 'base64url').toString() || '{}') as { sub?: string }).sub ?? 'nobody', reflection: String(p.reflection), body: p });
        value = 1;
      }
      return route.fulfill({ status: 200, json: value, headers: cors });
    });
  }

  async signIn(person: Person, stay = true) {
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const jwt = [part({ alg: 'HS256', typ: 'JWT' }), part({ sub: person.id, exp: expires, role: 'authenticated' }), 'test'].join('.');
    await this.page.goto('/signin');
    await this.page.evaluate(({ session, stay }) => {
      if (!stay) sessionStorage.setItem('wmt.session_only', '1');
      (stay ? localStorage : sessionStorage).setItem('wmt-auth', session);
    }, { stay, session: JSON.stringify({ access_token: jwt, refresh_token: 'synthetic', expires_at: expires, token_type: 'bearer', user: authUser(person) }) });
  }

  async openClose() {
    await this.page.goto('/today/close');
    await expect(this.page.getByRole('button', { name: 'Close my day' })).toBeVisible();
    // Another moment, so a draft that is going to appear has appeared.
    await this.page.waitForTimeout(500);
  }

  reflection() { return this.page.getByRole('textbox').last(); }

  async signOut() {
    await this.page.goto('/you');
    await this.page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(this.page).toHaveURL(/\/signin/);
  }

  /**
   * This member's sign-in is over and the next one's turn has come, with nothing asked. With the switch on, signing out
   * warns and then removes what they wrote (the test after these), so there it's the server that ended the sign-in.
   */
  async nextPerson() {
    if (!OFFLINE) return this.signOut();
    await this.page.goto('/privacy');
    await this.page.evaluate(() => localStorage.removeItem('wmt-auth'));
    await this.page.goto('/signin');
    // Long enough for the app to tidy up after her.
    await this.page.waitForTimeout(1000);
  }

  /** Another screen, without loading the app again. */
  async goInside(path: string) {
    await this.page.evaluate((to) => { window.history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
  }

  /** Everything saved on the phone, as text. */
  onPhone() {
    return this.page.evaluate(async () => {
      const rows: unknown[] = [];
      for (const { name } of await indexedDB.databases()) {
        if (!name?.startsWith('wmt-offline')) continue;
        const db = await new Promise<IDBDatabase>((done) => { const ask = indexedDB.open(name); ask.onsuccess = () => done(ask.result); });
        for (const table of db.objectStoreNames) rows.push(await new Promise((done) => { const ask = db.transaction(table).objectStore(table).getAll(); ask.onsuccess = () => done(ask.result); }));
        db.close();
      }
      return JSON.stringify([{ ...localStorage }, { ...sessionStorage }, rows]);
    });
  }
}

test('a draft: the next member doesn’t see it, and it’s there when its writer comes back', async ({ page }) => {
  const phone = new Phone(page);
  await phone.start();
  await phone.signIn(AMINA);
  await phone.openClose();
  await phone.reflection().fill(AMINA.words);
  await phone.nextPerson();

  await phone.signIn(MARYAM);
  await phone.openClose();
  await expect(phone.reflection()).toHaveValue('');
  await phone.reflection().fill(MARYAM.words);
  await phone.nextPerson();

  await phone.signIn(AMINA);
  await phone.openClose();
  await expect(phone.reflection()).toHaveValue(AMINA.words);
  expect(phone.saves).toEqual([]);
});

test('an entry still waiting is sent as its writer’s, never as the next member’s', async ({ page }) => {
  const phone = new Phone(page);
  await phone.start();
  await phone.signIn(AMINA);
  phone.dropSaves = true;
  await phone.openClose();
  await phone.reflection().fill(AMINA.words);
  await page.getByRole('button', { name: 'Close my day' }).click();
  await expect(page.getByText(/Saved on this phone/)).toBeVisible();
  await phone.nextPerson();
  phone.dropSaves = false;

  await phone.signIn(MARYAM);
  await phone.openClose();
  await expect(phone.reflection()).toHaveValue('');
  await phone.reflection().fill(MARYAM.words);
  await page.getByRole('button', { name: 'Close my day' }).click();
  await expect(page.getByRole('link', { name: 'Back to Today' })).toBeVisible();
  expect(phone.saves.map((s) => [s.by, s.reflection])).toEqual([[MARYAM.id, MARYAM.words]]);
  await phone.nextPerson();

  // Back as Amina: hers goes by itself, once, as hers.
  await phone.signIn(AMINA);
  await page.goto('/today');
  await expect.poll(() => phone.saves.map((s) => [s.by, s.reflection])).toEqual([[MARYAM.id, MARYAM.words], [AMINA.id, AMINA.words]]);
  expect(phone.saves.every((s) => !('user_id' in s.body)), 'whose it is stays on the phone').toBe(true);
  await expect.poll(() => phone.onPhone()).not.toContain(AMINA.words);
});

test('OFFLINE-5: signing out names what isn’t sent; staying keeps it, and leaving takes it off the phone', async ({ page }) => {
  test.skip(!OFFLINE, 'with the switch off it stays on the phone (the two tests above)');
  const phone = new Phone(page);
  await phone.start();
  const signOut = async () => {
    await page.goto('/you');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    return page.getByRole('dialog');
  };
  const lose = async () => {
    await page.getByRole('button', { name: 'Sign out and lose it' }).press('Enter');
    await expect(page).toHaveURL(/\/signin/);
    await expect.poll(() => phone.onPhone()).not.toContain(AMINA.words);
  };

  // A draft.
  await phone.signIn(AMINA);
  await phone.openClose();
  await phone.reflection().fill(AMINA.words);
  let sheet = await signOut();
  await expect(sheet).toContainText('Your journal entry, not finished');
  await expect(sheet).not.toContainText(AMINA.words);
  await sheet.getByRole('button', { name: 'Stay signed in' }).click();
  await phone.openClose();
  await expect(phone.reflection()).toHaveValue(AMINA.words);
  await signOut();
  await lose();

  // An entry that can't be sent.
  await phone.signIn(AMINA);
  phone.dropSaves = true;
  await phone.openClose();
  await expect(phone.reflection()).toHaveValue('');
  await phone.reflection().fill(AMINA.words);
  await page.getByRole('button', { name: 'Close my day' }).click();
  await expect(page.getByText(/Saved on this phone/)).toBeVisible();
  sheet = await signOut();
  await expect(sheet).toContainText('1 thing hasn’t been sent');
  await expect(sheet).not.toContainText(AMINA.words);
  await lose();
  phone.dropSaves = false;

  await phone.signIn(AMINA);
  await page.goto('/today');
  await page.waitForTimeout(1500);
  expect(phone.saves).toEqual([]);
});

test('signing out sends an entry that waits, once', async ({ page }) => {
  const phone = new Phone(page);
  await phone.start();
  await phone.signIn(AMINA);
  phone.dropSaves = true;
  await phone.openClose();
  await phone.reflection().fill(AMINA.words);
  await page.getByRole('button', { name: 'Close my day' }).click();
  await expect(page.getByText(/Saved on this phone/)).toBeVisible();
  phone.dropSaves = false;
  await phone.goInside('/you');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/signin/);
  await page.waitForTimeout(1000);
  expect(phone.saves.map((s) => [s.by, s.reflection])).toEqual([[AMINA.id, AMINA.words]]);
  expect(await phone.onPhone()).not.toContain(AMINA.words);
});

test('“Stay signed in” off: signing out sends what’s waiting and leaves no draft behind', async ({ page }) => {
  const phone = new Phone(page);
  await phone.start();
  await phone.signIn(AMINA, false);
  phone.dropSaves = true;
  await phone.openClose();
  await phone.reflection().fill(AMINA.words);
  await page.getByRole('button', { name: 'Close my day' }).click();
  // Offline, a phone that isn't theirs never gets what they wrote. Only the open app has it, so it isn't loaded again here.
  await expect(page.getByText(OFFLINE ? /not saved on this phone/ : /Saved on this phone/)).toBeVisible();
  if (OFFLINE) {
    expect(await phone.onPhone()).not.toContain(AMINA.words);
    await phone.goInside('/today');
    await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
    await phone.goInside('/today/close');
    await expect(page.getByRole('button', { name: 'Close my day' })).toBeVisible();
  } else await phone.openClose();
  await phone.reflection().fill('A second thought, not sent');
  if (OFFLINE) expect(await phone.onPhone()).not.toContain('A second thought');
  else expect(await phone.onPhone()).toContain('A second thought');
  phone.dropSaves = false;
  if (OFFLINE) {
    await phone.goInside('/you');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(/\/signin/);
  } else await phone.signOut();
  expect(phone.saves.map((s) => [s.by, s.reflection])).toEqual([[AMINA.id, AMINA.words]]);
  const left = await phone.onPhone();
  expect(left).not.toContain('A second thought');
  expect(left).not.toContain(AMINA.words);
});
