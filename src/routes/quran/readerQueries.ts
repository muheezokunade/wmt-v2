import { queryClient as appQueryClient } from '../../lib/queryClient';
import { readerContent, type MushafPage, type Reciter } from '../../lib/quranReader';
import { hintedPage, readerHint } from '../../lib/quranReaderHint';
import type { QuranLanguage } from '../../lib/quranAyah';
import { qpcFont } from './qpcFont';

type ContentLoader = typeof readerContent;

export function mushafPageQuery(load: ContentLoader, source: string, page: number, language: QuranLanguage, reciter?: number) {
  return {
    queryKey: ['mushaf-page', source, page, language, reciter] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) => load<MushafPage>(
      '/v1/mushaf/' + page + '?lang=' + language + (reciter ? '&reciter=' + reciter : ''), signal),
    staleTime: 3_600_000,
    gcTime: 3_600_000,
    retry: false as const,
  };
}
export function recitersQuery(load: ContentLoader) {
  return {
    queryKey: ['quran-recitation-list'] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) => load<Reciter[]>('/v1/reciters', signal),
    staleTime: 3_600_000, gcTime: 3_600_000, retry: false as const,
  };
}

// G-15d speed (#27, 17 Dec): on a cold open the page was asked for only after two rounds of Supabase
// reads (the Space, then the member's Qur'an settings and progress), 1.8 s after the app's code had
// arrived on slow 4G. Start it as soon as this code arrives, from the page in the address or the
// last page shown on this device, so the page and the Supabase reads load side by side. The reader
// then finds the page already loaded or on its way, under the same query.
export function startReaderEarly(search: string, client = appQueryClient, load: ContentLoader = readerContent) {
  const hint = readerHint();
  const page = hintedPage(search, hint);
  if (page === null) return null;
  const language = hint?.language ?? 'en';
  void client.prefetchQuery(mushafPageQuery(load, 'member', page, language));
  void client.prefetchQuery(recitersQuery(load));
  if (hint?.reciter) void client.prefetchQuery(mushafPageQuery(load, 'member', page, language, hint.reciter));
  if ((hint?.mode ?? 'mushaf') === 'mushaf' && (hint?.script ?? 'qpc') === 'qpc' && typeof FontFace !== 'undefined') {
    void qpcFont(page).catch(() => undefined);
  }
  return page;
}
