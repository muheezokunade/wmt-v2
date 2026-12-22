import { useQuery } from '@tanstack/react-query';
import { pageForAyah } from './quranIndex';
import { supabase } from './supabase';

export type ReaderPlace = {
  reader_page: number | null;
  reader_ayah: string | null;
  reader_bookmarks: Record<string, number>;
};

export const emptyReaderPlace: ReaderPlace = { reader_page: null, reader_ayah: null, reader_bookmarks: {} };
export const readerPlaceKey = (space: string, user?: string) => ['quran-reader-place', space, user] as const;

export function useReaderPlace(space: string, user?: string, enabled = true) {
  return useQuery({
    queryKey: readerPlaceKey(space, user),
    enabled: Boolean(user) && enabled,
    queryFn: async ({ signal }): Promise<ReaderPlace> => {
      const { data, error } = await supabase().from('quran_profiles')
        .select('reader_page,reader_ayah,reader_bookmarks').eq('space_id', space).eq('user_id', user!)
        .abortSignal(signal).maybeSingle();
      if (error) throw error;
      return data ? placedAyahs(data as ReaderPlace) : emptyReaderPlace;
    },
    retry: false,
  });
}

/** A saved ayah opens on the page that prints it: 56 ayat could be saved with the page beside theirs before 22 Dec. */
export function placedAyahs(place: ReaderPlace): ReaderPlace {
  const on = (ayah: string | null, page: number) => pageForAyah(ayah ?? '')?.page ?? page;
  return {
    ...place,
    reader_page: place.reader_page === null ? null : on(place.reader_ayah, place.reader_page),
    reader_bookmarks: Object.fromEntries(Object.entries(place.reader_bookmarks).map(([ayah, page]) => [ayah, on(ayah, page)])),
  };
}

/** UX-GROW (Qur'an home, N-72): "Continue from page 134", never a code like 2:71. The ayah still opens the reader there. */
export function readerPlaceLabel(page: number, _ayah?: string | null) {
  return 'Continue from page ' + page;
}

export function bookmarkedAyahs(bookmarks: Record<string, number>) {
  return Object.entries(bookmarks).sort(([a, first], [b, second]) => first - second || a.localeCompare(b, 'en', { numeric: true }));
}
