import { expect, type Page } from '@playwright/test';

/** Quran Foundation's fonts: the Mushaf's page fonts, the Hafs text font and IndoPak. */
export const FONT_HOST = 'https://verses.quran.foundation/**';

/**
 * Every mark the Hafs text uses on a letter (counted over the whole Qur'an, 17 Dec 2026), and the letters and signs that stand alone.
 * U+06E1, the Qur'an's own sukun, is there about 37,000 times.
 */
const MARKS = [0x64b, 0x64c, 0x64d, 0x64e, 0x64f, 0x650, 0x651, 0x652, 0x653, 0x654, 0x655, 0x65c, 0x670, 0x6d6, 0x6d7, 0x6d8, 0x6d9, 0x6da, 0x6db, 0x6dc, 0x6e0, 0x6e1, 0x6e2, 0x6e3, 0x6e4, 0x6e7, 0x6e8, 0x6ec, 0x6ed, 0x8f0, 0x8f1, 0x8f2];
const ALONE = [...'ءآأؤإئابةتثجحخدذرزسشصضطظعغفقكلمنهوىيٱ١٢٣٤٥٦٧٨٩٠'].map((c) => c.codePointAt(0)!).concat([0x6e5, 0x6e6, 0x6de, 0x6e9]);
export const EVERY_CLUSTER = [...ALONE.map((c) => String.fromCodePoint(c)), ...MARKS.map((m) => 'ل' + String.fromCodePoint(m)), ...MARKS.filter((m) => m !== 0x651).map((m) => 'لّ' + String.fromCodePoint(m))];

/**
 * The Arabic on the page whose words aren't as wide as the font that should draw them makes them: the sign of a phone's own
 * font stepping in, and of letters it leaves out. Works in every browser. Returns the words, so an empty list is a pass.
 */
export async function wordsInAnotherFont(page: Page, words: string, font = "'Amiri'"): Promise<string[]> {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(([selector, family]) => {
    const wrong: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(selector!)) {
      const text = el.textContent?.trim();
      if (!text || !/[\u0600-\u08ff]/.test(text)) continue;
      const measure = (fontFamily: string) => {
        const probe = document.createElement('span');
        probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${getComputedStyle(el).fontSize} ${fontFamily}`;
        probe.textContent = text;
        document.body.append(probe);
        const { width } = probe.getBoundingClientRect();
        probe.remove();
        return width;
      };
      if (Math.abs(measure(getComputedStyle(el).fontFamily) - measure(family!)) > 0.5) wrong.push(text);
    }
    return wrong;
  }, [words, font] as const);
}

/** Chromium only: the fonts that really drew these elements. `own` is false for a font of the machine's, which must never draw the Qur'an. */
export async function fontsThatDrew(page: Page, selector: string): Promise<Array<{ family: string; own: boolean; text: string }>> {
  const client = await page.context().newCDPSession(page);
  await client.send('DOM.enable');
  await client.send('CSS.enable');
  const { root } = await client.send('DOM.getDocument', { depth: 0 });
  const { nodeIds } = await client.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
  const found = new Map<string, { family: string; own: boolean; text: string }>();
  const texts = await page.locator(selector).allTextContents();
  for (const [i, nodeId] of nodeIds.entries()) {
    const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId });
    for (const { familyName, isCustomFont } of fonts) if (!found.has(familyName)) found.set(familyName, { family: familyName, own: isCustomFont, text: texts[i] ?? '' });
  }
  await client.detach();
  return [...found.values()];
}

/**
 * The preview pages skip Quran Foundation's fonts (`data-preview` in Reader.module.css), and go straight to the font that stands in.
 * Members get theirs first, then that one. This takes the mark off, so the page is drawn as it is for members.
 */
export async function asMembersSeeIt(page: Page): Promise<void> {
  await page.evaluate(() => { for (const el of document.querySelectorAll('[data-preview]')) el.removeAttribute('data-preview'); });
}

/** The reader on a page, with Quran Foundation's fonts refused or left hanging. */
export async function readerWithout(page: Page, how: 'refused' | 'slow', address = '/dev/quran/read?page=604'): Promise<void> {
  await page.route(FONT_HOST, (route) => (how === 'refused' ? route.abort() : new Promise(() => undefined)));
  await page.goto(address);
  await expect(page.locator('[data-line] [data-key]').first()).toBeVisible();
  await asMembersSeeIt(page);
}
