import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

export type QuranLanguage = 'en' | 'yo' | 'ha' | 'ar';
export const quranLanguages: { code: QuranLanguage; label: string }[] = [
  { code: 'en', label: 'English' }, { code: 'yo', label: 'Yoruba' },
  { code: 'ha', label: 'Hausa' }, { code: 'ar', label: 'Arabic only' },
];

export type Translation = {
  text: string;
  footnotes?: string;
  language: Exclude<QuranLanguage, 'ar'>;
  name: string;
  source: 'Quran Foundation' | 'QuranEnc.com';
  version?: string;
};
export type AyahWord = { position: number; arabic: string; meaning: string | null; audio: string | null };
export type TafsirName = 'ibn-kathir' | 'sadi';
export type Tafsir = { name: string; text: string; language: 'en' | 'ar' };
export type SavedAyah = { ayah_key: string; page: number };

export const quranLanguageKey = (space: string, user?: string) => ['quran-translation-language', space, user];
export const quranRevisionAyahsKey = (space: string, user?: string) => ['quran-revision-ayahs', space, user];

export function useQuranLanguage(space: string, user?: string) {
  return useQuery({
    queryKey: quranLanguageKey(space, user),
    enabled: Boolean(user),
    queryFn: async (): Promise<QuranLanguage | null> => {
      const db = supabase();
      // G-15d speed (#27, 17 Dec): both reads at once, not one after the other (0.65 to 0.75 s each on
      // slow 4G). The member's own row is only read; it's dropped if the Space has the Qur'an off.
      const [{ data: settings, error: settingsError }, { data, error }] = await Promise.all([
        db.from('space_settings').select('module_quran').eq('space_id', space).single(),
        db.from('quran_profiles').select('translation_language').eq('space_id', space).eq('user_id', user!).maybeSingle(),
      ]);
      if (settingsError) throw settingsError;
      if (!settings.module_quran) return null;
      if (error) throw error;
      return (data?.translation_language as QuranLanguage | undefined) ?? 'en';
    },
  });
}

export function useRevisionAyahs(space: string, user?: string, enabled = true) {
  return useQuery({
    queryKey: quranRevisionAyahsKey(space, user),
    enabled: Boolean(user) && enabled,
    queryFn: async (): Promise<SavedAyah[]> => {
      const { data, error } = await supabase().from('quran_revision_ayahs').select('ayah_key,page')
        .eq('space_id', space).eq('user_id', user!).order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}
