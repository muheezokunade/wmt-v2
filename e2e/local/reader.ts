import type { Page } from '@playwright/test';
import { PREVIEW_LAYOUT, PREVIEW_PAGES, PREVIEW_SURAHS } from '../../src/routes/dev/quranPreviewPages';

// The local CI build has no provider credentials. Only its loopback content URL is
// intercepted. Auth, goal saves, reading progress and linked ticks go to local Supabase.
export async function installReaderSamples(page: Page) {
  const root = 'http://127.0.0.1:8788/__reader/v1/';
  await page.route(root + '**', async route => {
    const path = route.request().url().slice(root.length).split('?')[0];
    if (path === 'reciters') return route.fulfill({ json: [] });
    if (path === 'mushaf/1') {
      return route.fulfill({ json: {
        page: 1, juz: 1, verses: PREVIEW_PAGES[1], surahs: PREVIEW_SURAHS[1], ...PREVIEW_LAYOUT[1],
      } });
    }
    const match = /^mushaf\/(2|10|11|12|13|14|15)$/.exec(path ?? '');
    if (match) {
      const number = Number(match[1]);
      // Explicit placeholders, never fabricated religious text.
      return route.fulfill({ json: {
        page: number, juz: 1,
        verses: [{ key: '2:1', text: 'Local reading sample ' + number, audio: null }],
      } });
    }
    if (path === 'ayah/1:2/translation/yo') {
      return route.fulfill({ json: {
        text: 'Local translation sample', language: 'yo', name: 'Yoruba fixture', source: 'QuranEnc.com',
      } });
    }
    if (path === 'ayah/1:2/tafsir/ibn-kathir') {
      return route.fulfill({ json: {
        text: '<p>Local tafsir sample for the reader test.</p>', language: 'en', name: 'Ibn Kathir (fixture)',
      } });
    }
    return route.fulfill({ status: 404, json: { error: 'Missing local reader sample' } });
  });
}
