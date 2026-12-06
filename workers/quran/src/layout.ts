type Content = <T>(path: string) => Promise<T>;
type Chapter = { id: number; name_arabic: string; bismillah_pre: boolean };
type Word = { key: string };
export type Heading = { before: number; text: string; kind: 'surah' | 'bismillah' };

let cached: { until: number; contents: Promise<{ chapters: Chapter[]; bismillah: string }> } | undefined;

function manuscript(get: Content) {
  if (cached && cached.until > Date.now()) return cached.contents;
  const contents = Promise.all([
    get<{ chapters: Chapter[] }>('/chapters?language=ar'),
    get<{ verse: { words: { char_type_name: string; text_qpc_hafs: string }[] } }>(
      '/verses/by_key/1:1?mushaf=1&words=true&word_fields=text_qpc_hafs',
    ),
  ]).then(([{ chapters }, { verse }]) => ({
    chapters,
    bismillah: verse.words.filter((word) => word.char_type_name === 'word').map((word) => word.text_qpc_hafs).join(' '),
  })).catch((error: unknown) => { cached = undefined; throw error; });
  cached = { until: Date.now() + 24 * 3_600_000, contents };
  return contents;
}

/** Fill the empty heading slots in the Foundation’s QCF v2 line layout. */
export async function manuscriptHeadings(get: Content, page: number, lines: Map<number, Word[]>): Promise<Heading[]> {
  const occupied = [...lines.entries()].sort(([a], [b]) => a - b);
  const count = page <= 2 ? 8 : 15;
  if (!occupied.length || occupied.length === count) return [];
  const source = await manuscript(get);
  const chapters = new Map(source.chapters.map((chapter) => [chapter.id, chapter]));
  const headings: Heading[] = [];
  let priorLine = 0;
  for (const [index, [line, words]] of occupied.entries()) {
    const gap = line - priorLine - 1;
    const [chapter, ayah] = (words[0]?.key ?? '').split(':');
    const details = chapters.get(Number(chapter));
    if (gap > 0 && ayah === '1' && details) {
      if (!details.bismillah_pre || gap > 1) headings.push({ before: index, text: details.name_arabic, kind: 'surah' });
      if (details.bismillah_pre && source.bismillah) headings.push({ before: index, text: source.bismillah, kind: 'bismillah' });
    }
    priorLine = line;
  }

  const lastWord = occupied.at(-1)?.[1].at(-1);
  const next = chapters.get(Number(lastWord?.key.split(':')[0]) + 1);
  if (priorLine < count && next) {
    headings.push({ before: occupied.length, text: next.name_arabic, kind: 'surah' });
    if (count - priorLine > 1 && next.bismillah_pre && source.bismillah) {
      headings.push({ before: occupied.length, text: source.bismillah, kind: 'bismillah' });
    }
  }
  return headings;
}

export type SurahStart = { key: string; name: string; bismillah: string | null };

/**
 * The surahs that begin on this page, for the flowing text and verse mode (the printed QCF page uses
 * manuscriptHeadings): each one's Arabic name and, unless the chapter data says otherwise (al-Fatiha,
 * whose basmalah is its first ayah, and at-Tawbah), the basmalah. Layout only: the ayah text is unchanged.
 */
export async function surahStarts(get: Content, verseKeys: string[]): Promise<SurahStart[]> {
  const firsts = verseKeys.filter((key) => key.endsWith(':1'));
  if (!firsts.length) return [];
  const source = await manuscript(get);
  const chapters = new Map(source.chapters.map((chapter) => [chapter.id, chapter]));
  return firsts.flatMap((key) => {
    const chapter = chapters.get(Number(key.split(':')[0]));
    return chapter ? [{ key, name: chapter.name_arabic, bismillah: chapter.bismillah_pre && source.bismillah ? source.bismillah : null }] : [];
  });
}
