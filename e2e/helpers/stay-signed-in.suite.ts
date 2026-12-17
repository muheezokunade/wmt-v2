import { expect, test } from '@playwright/test';
import { Account, DAY, Member } from './stay-signed-in';

/** SESS-01 (Muheez, 15 Dec): members stay signed in until they sign out, "like Instagram". Run in Chromium and in Safari's engine. */
export function staySignedIn(only: string) {
  test.describe('SESS-01: staying signed in', () => {
    let member: Member;
    test.beforeEach(({ browser, baseURL }, info) => {
      member = new Member(browser, baseURL!);
      test.skip(info.project.name !== only, 'once per engine');
    });
    test.afterEach(async () => { await member.close(); });

    test('the app opened every day for 10 days, then after 70 more: never a code', async () => {
      test.setTimeout(120_000);
      await member.signIn();
      for (let day = 1; day <= 10; day += 1) await member.onToday(await member.open(DAY));
      expect(member.refreshes, 'a fresh sign-in token each day').toBeGreaterThanOrEqual(10);
      await member.onToday(await member.open(70 * DAY));
      expect(member.codesAsked).toBe(0);
    });

    for (const [name, mode] of [['with no connection', 'offline'], ['while the sign-in service is busy', 'busy']] as const) {
      test(`opened after a day ${name}: still signed in, and carries on by itself`, async () => {
        test.setTimeout(120_000);
        await member.signIn();
        member.mode = mode;
        const page = await member.open(DAY);
        await expect(page.getByRole('heading', { name: 'Reconnecting…' })).toBeVisible({ timeout: 15_000 });
        await page.waitForTimeout(32_000); // Past the point where the library stops trying and reports nobody signed in.
        await expect(page).not.toHaveURL(/signin/);
        await expect(page.getByRole('heading', { name: 'Reconnecting…' })).toBeVisible();
        expect(member.anonymousReads, 'nothing read as a stranger').toBe(0);
        member.mode = 'ok';
        await page.getByRole('button', { name: 'Try again' }).click();
        await member.onToday(page);
        // And the next day, with no trouble at all.
        await member.onToday(await member.open(DAY));
        expect(member.codesAsked).toBe(0);
      });
    }

    test('a sign-in that was ended asks for a code at once', async () => {
      await member.signIn();
      member.mode = 'refused'; // The account was deleted, or an admin ended the session.
      const page = await member.open(DAY);
      await member.asksToSignIn(page);
      member.mode = 'ok';
      await member.asksToSignIn(await member.open());
    });

    for (const mode of ['ok', 'offline'] as const) {
      test(`signing out ${mode === 'ok' ? 'ends it' : 'with no connection ends it on this phone too'}`, async () => {
        const page = await member.signIn();
        await page.goto('/you');
        const out = page.getByRole('button', { name: 'Sign out' });
        await expect(out).toBeVisible();
        member.mode = mode;
        await out.click();
        await member.asksToSignIn(page);
        expect(await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((key) => key === 'wmt-auth'))).toEqual([]);
        member.mode = 'ok';
        await member.asksToSignIn(await member.open());
      });
    }

    for (const everywhere of [false, true]) {
      test(everywhere ? '"Sign out everywhere" ends it on the other device too' : 'signing out leaves the other device signed in', async ({ browser, baseURL }) => {
        const account = new Account();
        const [phone, laptop] = [new Member(browser, baseURL!, account), new Member(browser, baseURL!, account)];
        try {
          await laptop.signIn();
          const page = await phone.signIn();
          phone.turnOnPush('phone');
          laptop.turnOnPush('laptop');
          await page.goto(everywhere ? '/you/settings' : '/you');
          await page.getByRole('button', { name: everywhere ? 'Sign out everywhere' : 'Sign out', exact: true }).click();
          if (everywhere) await page.getByRole('dialog', { name: 'Sign out everywhere?' }).getByRole('button', { name: 'Sign out everywhere' }).click();
          await phone.asksToSignIn(page);
          // SESS-01b: our server already has no device to push to that is signed out, before the laptop is opened again.
          expect([...account.pushTo]).toEqual(everywhere ? [] : ['https://push.example.test/laptop']);
          await expect.poll(() => phone.push?.here).toBe(false);
          const other = await laptop.open(DAY);
          if (everywhere) await laptop.asksToSignIn(other);
          else await laptop.onToday(other);
          await expect.poll(() => laptop.push?.here).toBe(!everywhere);
        } finally { await phone.close(); await laptop.close(); }
      });
    }

    test('signing out hours into flight mode ends it within seconds', async () => {
      const page = await member.signIn();
      await page.goto('/you');
      const out = page.getByRole('button', { name: 'Sign out' });
      await expect(out).toBeVisible();
      member.turnOnPush('phone');
      await member.flightMode();
      await page.clock.fastForward('03:00:00');
      const from = Date.now();
      await out.click();
      await member.asksToSignIn(page);
      expect(Date.now() - from).toBeLessThan(15_000);
      // SESS-01b: the browser's own subscription ends without a connection, so a push can't arrive later.
      await expect.poll(() => member.push?.here).toBe(false);
    });

    test('signing out from the Reconnecting screen', async () => {
      test.setTimeout(90_000);
      await member.signIn();
      member.mode = 'busy';
      const page = await member.open(DAY);
      await page.getByRole('button', { name: 'Sign out' }).click({ timeout: 15_000 });
      await member.asksToSignIn(page);
      member.mode = 'ok';
      await member.asksToSignIn(await member.open());
    });

    test('a certificate can still be checked while the sign-in service is busy', async () => {
      test.setTimeout(90_000);
      await member.signIn();
      member.mode = 'busy';
      const page = await member.open(DAY, '/verify/ABCD-1234');
      await expect(page.getByRole('heading', { name: 'No certificate with this code' })).toBeVisible({ timeout: 60_000 });
    });

    test('a shared phone: with "Stay signed in" off, closing the app ends it', async () => {
      await member.signIn({ keep: false });
      await member.asksToSignIn(await member.open());
    });
  });
}
