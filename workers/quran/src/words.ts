import { NotAvailable } from './ayah';

type Content = <T>(path: string) => Promise<T>;
type Word = {
  position: number;
  char_type_name: string;
  text_qpc_hafs?: string;
  audio_url?: string | null;
  translation?: { text?: string | null; language_name?: string } | null;
};

function wordAudio(path?: string | null) {
  if (!path) return null;
  let url: URL;
  try { url = new URL(path, 'https://audio.qurancdn.com/'); }
  catch { return null; }
  return url.origin === 'https://audio.qurancdn.com' && /^\/wbw\/\d{3}_\d{3}_\d{3}\.mp3$/.test(url.pathname)
    ? url.origin + url.pathname : null;
}

export async function getAyahWords(get: Content, ayah: string, language: 'en' | 'yo' | 'ha') {
  async function load(code: string) {
    const params = new URLSearchParams({ words: 'true', word_fields: 'text_qpc_hafs', language: code });
    const { verse } = await get<{ verse?: { verse_key: string; words?: Word[] } }>('/verses/by_key/' + ayah + '?' + params);
    return verse?.verse_key === ayah ? (verse.words ?? []).filter((word) =>
      word.char_type_name === 'word' && Boolean(word.text_qpc_hafs) && Number.isInteger(word.position)) : [];
  }
  const localized = language === 'en' ? await load('en') : await load(language).catch(() => []);
  const english = language !== 'en' && (!localized.length || localized.some((word) => !word.translation?.text))
    ? await load('en').catch(() => [])
    : [];
  const words = localized.length ? localized : english;
  if (!words.length) throw new NotAvailable('words');
  const fallback = new Map(english.map((word) => [word.position, word.translation?.text]));
  return {
    words: [...words].sort((a, b) => a.position - b.position).map((word) => ({
      position: word.position, arabic: word.text_qpc_hafs!,
      meaning: word.translation?.text || fallback.get(word.position) || null,
      audio: wordAudio(word.audio_url),
    })),
  };
}
