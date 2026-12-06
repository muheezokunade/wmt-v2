// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { getAyahWords } from './words';

it('uses the selected language, fills missing meanings by position, and keeps only word audio', async () => {
  const get = vi.fn(async (path: string) => {
    const english = path.endsWith('language=en');
    return { verse: { verse_key: '1:1', words: [
      { position: 1, char_type_name: 'word', text_qpc_hafs: 'Arabic fixture', audio_url: 'wbw/001_001_001.mp3',
        translation: { text: english ? 'English first' : 'Yoruba first' } },
      { position: 2, char_type_name: 'word', text_qpc_hafs: 'Second fixture', audio_url: 'https://example.test/wbw/001_001_002.mp3',
        translation: { text: english ? 'English second' : null } },
      { position: 3, char_type_name: 'end', text_qpc_hafs: '١' },
    ] } };
  });
  expect(await getAyahWords(get as Parameters<typeof getAyahWords>[0], '1:1', 'yo')).toEqual({ words: [
    { position: 1, arabic: 'Arabic fixture', meaning: 'Yoruba first', audio: 'https://audio.qurancdn.com/wbw/001_001_001.mp3' },
    { position: 2, arabic: 'Second fixture', meaning: 'English second', audio: null },
  ] });
  expect(get.mock.calls.map(([path]) => new URLSearchParams(path.split('?')[1]).get('language'))).toEqual(['yo', 'en']);
});
