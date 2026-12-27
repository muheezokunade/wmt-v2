import { useQuery } from '@tanstack/react-query';
import { writeQuran } from '../../lib/quran';
import { useQuranLanguage } from '../../lib/quranAyah';
import { pageForAyah } from '../../lib/quranIndex';
import { defaultReaderSettings, readerContent, type MushafPage, type ReaderProgress, type Reciter } from '../../lib/quranReader';

// FOCUS (parts 1 and 2): what Focus night's and the challenges' one-ayah reader share.

/** "9:42pm" on her phone's clock. */
export const timeOf = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)).replace(/\s/g, '').toLowerCase();

/** The ayah and its translation exactly as the source gives them, drawn by the reader. */
export function useAyahPage(space: string, user: string | undefined, key: string) {
  const language = useQuranLanguage(space, user);
  const prefs = useQuery({
    queryKey: ['quran-reader', space, user] as const, enabled: Boolean(user),
    queryFn: async () => await writeQuran('my_quran_reader', { p_space: space }) as ReaderProgress, retry: false,
  });
  const settings = prefs.data?.preferences ?? defaultReaderSettings;
  const reciters = useQuery({
    queryKey: ['quran-recitation-list'], staleTime: 3_600_000, retry: false,
    queryFn: ({ signal }) => readerContent<Reciter[]>('/v1/reciters', signal),
  });
  const reciter = reciters.data?.find((r) => r.id === settings.reciter) ?? reciters.data?.[0];
  const page = pageForAyah(key)?.page ?? 1;
  const lang = language.data ?? 'en';
  const content = useQuery({
    queryKey: ['mushaf-page', page, reciter?.id, lang],
    queryFn: ({ signal }) => readerContent<MushafPage>('/v1/mushaf/' + page + '?lang=' + lang + (reciter ? '&reciter=' + reciter.id : ''), signal),
    enabled: !reciters.isPending, staleTime: 3_600_000, retry: false,
  });
  return { content, settings };
}

