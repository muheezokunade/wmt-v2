type Content = <T>(path: string) => Promise<T>;
type EncLanguage = 'yo' | 'ha';
type Language = 'en' | EncLanguage | 'ar';

type Edition = { key: string; version: string; title: string };
type EncVerse = { sura: string; aya: string; translation: string; footnotes?: string };
type FoundationTafsir = {
  text?: string;
  resource_name?: string;
  verses?: Record<string, { text?: string }>;
};

// Not offered by this Quran Foundation server (pre-live carries fewer resources than production).
export class NotAvailable extends Error {}

// English: The Clear Quran (131) where the server has it; pre-live only carries M.A.S. Abdel Haleem (85).
const englishNames: Record<number, string> = { 131: 'The Clear Quran · Mustafa Khattab', 85: 'The Qur’an · M.A.S. Abdel Haleem' };
export const englishTranslationIds = '131,85';
export function englishTranslation(rows: Array<{ resource_id?: number; text: string }> | undefined) {
  const row = [131, 85].map((id) => rows?.find((item) => item.resource_id === id && item.text)).find(Boolean);
  return row ? { text: row.text, name: englishNames[row.resource_id!]! } : null;
}

const editions: Record<EncLanguage, string> = { yo: 'yoruba_mikail', ha: 'hausa_gummi' };
const quranEnc = 'https://quranenc.com/api/v1';

async function encJson<T>(path: string): Promise<T> {
  const response = await fetch(quranEnc + path, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('translation_unavailable');
  return response.json() as Promise<T>;
}

async function encEdition(language: EncLanguage) {
  const { translations } = await encJson<{ translations: Edition[] }>('/translations/list/' + language + '/?localization=en');
  const edition = translations.find((item) => item.key === editions[language]);
  if (!edition?.version || !edition.title) throw new Error('edition_unavailable');
  return edition;
}

function projectTranslation(row: EncVerse, language: EncLanguage, edition: Edition) {
  return {
    text: row.translation, footnotes: row.footnotes ?? '', language,
    name: edition.title, source: 'QuranEnc.com', version: edition.version,
  };
}

export async function encChapterTranslations(chapters: string[], language: EncLanguage) {
  const [edition, ...chapterRows] = await Promise.all([
    encEdition(language),
    ...chapters.map((chapter) => encJson<{ result: EncVerse[] }>('/translation/sura/' + editions[language] + '/' + chapter)),
  ]);
  return new Map(chapterRows.flatMap(({ result }) => result.map((row) =>
    [row.sura + ':' + row.aya, projectTranslation(row, language, edition)] as const)));
}

export async function getTranslation(getContent: Content, ayah: string, language: Exclude<Language, 'ar'>) {
  const [chapter, verse] = ayah.split(':');
  if (language === 'en') {
    const { verse } = await getContent<{ verse: { verse_key?: string; translations?: Array<{ resource_id?: number; text: string }> } }>(
      '/verses/by_key/' + ayah + '?translations=' + englishTranslationIds + '&fields=verse_key',
    );
    const row = verse?.verse_key === undefined || verse.verse_key === ayah ? englishTranslation(verse?.translations) : null;
    if (!row) throw new NotAvailable('translation');
    return { text: row.text, name: row.name, language: 'en', source: 'Quran Foundation' };
  }
  const [edition, { result }] = await Promise.all([
    encEdition(language),
    encJson<{ result: EncVerse }>('/translation/aya/' + editions[language] + '/' + chapter + '/' + verse),
  ]);
  if (!result?.translation || String(result.sura) + ':' + String(result.aya) !== ayah) throw new Error('translation_unavailable');
  return projectTranslation(result, language, edition);
}

type Resource = { id: number; name: string; author_name: string; slug: string; language_name: string };

async function sadiResource(getContent: Content) {
  const { tafsirs } = await getContent<{ tafsirs: Resource[] }>('/resources/tafsirs?language=ar');
  const matching = tafsirs.filter((item) => {
    if (!['arabic', 'english'].includes(item.language_name.toLowerCase())) return false;
    const searchable = (item.name + ' ' + item.author_name + ' ' + item.slug).toLowerCase()
      .replace(/['’‘ʻ-]/g, '').replace(/\s+/g, '');
    return /saadi|sadi|السعدي/.test(searchable);
  });
  const selected = matching.find((item) => item.language_name.toLowerCase() === 'english') ?? matching[0];
  // Production has the Arabic as-Sa'di (91); pre-live only has it in Russian, which we don't show.
  if (!selected) throw new NotAvailable('tafsir');
  return { id: selected.id, name: selected.name, language: selected.language_name.toLowerCase() === 'english' ? 'en' : 'ar' };
}

/** Whether a passage's own range (the ayat it's given for) starts in a surah before this ayah's. */
export function startsInAnotherSurah(ayah: string, verses: FoundationTafsir['verses']): boolean {
  const surah = Number(ayah.split(':')[0]);
  const surahs = Object.keys(verses ?? {}).map((key) => Number(key.split(':')[0])).filter((n) => Number.isInteger(n) && n > 0);
  return surahs.length > 0 && Math.min(...surahs) !== surah;
}

export async function getTafsir(getContent: Content, ayah: string, choice: 'ibn-kathir' | 'sadi') {
  const resource = choice === 'sadi' ? await sadiResource(getContent) : { id: 169, name: 'Ibn Kathir', language: 'en' };
  const { tafsir } = await getContent<{ tafsir: FoundationTafsir }>('/tafsirs/' + resource.id + '/by_ayah/' + ayah);
  // QURAN-105 (Reviewer, #830 26 Dec): a passage that starts in another surah isn't this ayah's explanation (the public API gives
  // all of Al-Feel Ibn Kathir's passage on Al-Humazah, 104:1 to 105:1; production's source had it right on 29 Dec). A passage may run on into the next surah; it may not start before.
  if (startsInAnotherSurah(ayah, tafsir.verses)) throw new NotAvailable('tafsir');
  const text = tafsir.verses?.[ayah]?.text || tafsir.text;
  if (!text) throw new Error('tafsir_unavailable');
  return { text, name: tafsir.resource_name || resource.name, language: resource.language };
}
