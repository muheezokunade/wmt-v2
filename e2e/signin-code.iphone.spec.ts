import { expect, test } from '@playwright/test';

// D-15 (Muheez's iPhone, 4 Dec): the sign-in code is one plain, visible field, so iPhone's own
// press-and-hold → Paste works. Runs in WebKit as an iPhone 13 (390 wide). No email is sent:
// the code screen is opened as if one had been.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.sessionStorage.setItem('wmt.signin.email', 'member@example.test');
    window.sessionStorage.setItem('wmt.signin.sent_at', String(Date.now()));
  });
});

test('the code field is visible, big enough not to zoom, and takes a pasted code', async ({ page }, testInfo) => {
  await page.goto('/signin/code');
  const field = page.getByLabel('8-digit code', { exact: true });
  await expect(field).toBeVisible();
  const style = await field.evaluate((el) => {
    const css = getComputedStyle(el);
    return { opacity: Number(css.opacity), fontSize: parseFloat(css.fontSize), width: el.getBoundingClientRect().width };
  });
  expect(style.opacity).toBe(1);
  expect(style.fontSize).toBeGreaterThanOrEqual(16);
  expect(style.width).toBeGreaterThan(300);
  await expect(field).toHaveAttribute('autocomplete', 'one-time-code');

  // A paste with words and spaces around the code keeps just the eight digits.
  await field.focus();
  await field.evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'Your WMT code is 1234 5678');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(field).toHaveValue('12345678');
  await page.screenshot({ path: `test-results/screens/${testInfo.project.name}/signin-code.png`, fullPage: true });
});
