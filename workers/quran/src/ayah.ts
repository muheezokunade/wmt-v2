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
    const { translations } = await getContent<{ translations: Array<{ text: string; verse_key?: string }> }>(
      '/translations/131/by_ayah/' + ayah + '?fields=verse_key,text',
    );
    const row = translations.find((item) => !item.verse_key || item.verse_key === ayah);
    if (!row?.text) throw new Error('translation_unavailable');
    return { text: row.text, name: 'The Clear Quran · Mustafa Khattab', language: 'en', source: 'Quran Foundation' };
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
    const searchable = (item.name + ' ' + item.author_name + ' ' + item.slug).toLowerCase()
      .replace(/['’‘ʻ\-]/g, '').replace(/\s+/g, '');
    return /saadi|sadi|السعدي/.test(searchable);
  });
  const selected = matching.find((item) => item.language_name.toLowerCase() === 'english') ?? matching[0];
  if (!selected) throw new Error('tafsir_unavailable');
  return { id: selected.id, name: selected.name, language: selected.language_name.toLowerCase() === 'english' ? 'en' : 'ar' };
}

export async function getTafsir(getContent: Content, ayah: string, choice: 'ibn-kathir' | 'sadi') {
  const resource = choice === 'sadi' ? await sadiResource(getContent) : { id: 169, name: 'Ibn Kathir', language: 'en' };
  const { tafsir } = await getContent<{ tafsir: FoundationTafsir }>('/tafsirs/' + resource.id + '/by_ayah/' + ayah);
  const text = tafsir.verses?.[ayah]?.text || tafsir.text;
  if (!text) throw new Error('tafsir_unavailable');
  return { text, name: tafsir.resource_name || resource.name, language: resource.language };
}
