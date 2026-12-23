import { expect, test } from '@playwright/test';

// The next action's time goes under its name. It used to be drawn over the second line of a longer one, and over the
// MUST DO pill when that wrapped. Sample data.
for (const title of ['Walk', '90-minute deep work', 'Read two pages of the Qur’an with their meaning, then write one line about them']) {
  test(`the next action's time is clear of its name: "${title.slice(0, 20)}"`, async ({ page }) => {
    await page.goto('/dev/today?at=15:00');
    const next = page.getByRole('region', { name: 'Next', exact: true });
    await expect(next).toBeVisible();
    // The sample starts with a prayer, which has no time without a city: tick on to an action that has one.
    const time = next.getByRole('button', { name: /^When do you usually do/ });
    for (let i = 0; i < 6 && !(await time.count()); i += 1) {
      const now = await next.getByRole('checkbox').getAttribute('aria-label');
      await next.getByRole('checkbox').click();
      await page.getByRole('dialog').getByRole('button', { name: 'Yes, Alhamdulillah' }).click();
      await expect(next.getByRole('checkbox')).not.toHaveAttribute('aria-label', now!);
    }
    await expect(time).toBeVisible();
    const seen = await next.evaluate((card, words) => {
      const button = card.querySelector('[role=checkbox]')!;
      const [name, tick] = [button.children[0]!, button.children[1]!];
      const under = card.querySelector('[role=checkbox] ~ *')!;
      name.textContent = '';
      name.append(words, ' ');
      const pill = Object.assign(document.createElement('span'), { textContent: 'MUST DO' });
      pill.style.cssText = 'display:inline-block;padding:1px 8px;line-height:18px;font-size:11px;white-space:nowrap';
      name.append(pill);
      const text = document.createRange();
      text.selectNodeContents(under);
      return { name: name.getBoundingClientRect().bottom, time: text.getBoundingClientRect().top, button: button.getBoundingClientRect().height, tick: tick.getBoundingClientRect().height };
    }, title);
    expect(seen.time).toBeGreaterThanOrEqual(seen.name - 1);
    expect(seen.time - seen.name).toBeLessThan(12);
    expect(Math.min(seen.button, seen.tick)).toBeGreaterThanOrEqual(44);
  });
}
