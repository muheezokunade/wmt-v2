import { notLoaded } from '../../lib/loaded';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useSpace } from '../../app/space';
import { LoadError, SubHeader } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { writeQuran, readingWeeksKey } from '../../lib/quran';
import { quranRevisionAyahsKey, useQuranLanguage } from '../../lib/quranAyah';
import { defaultReaderSettings, readerContent, type ReaderProgress } from '../../lib/quranReader';
import type { FocusSummary } from '../../lib/quranFocus';
import { supabase } from '../../lib/supabase';
import { myDayKey } from '../../lib/today';
import { FocusSession } from './FocusSession';
import s from './Focus.module.css';

export function Component() {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const cache = useQueryClient();
  const [parameters] = useSearchParams();
  const backTo = '/grow/quran/read' + (parameters.get('from') === 'today' ? '?from=today' : '');
  const key = ['quran-reader', space, user] as const;
  const language = useQuranLanguage(space, user);
  const reader = useQuery({
    queryKey: key, enabled: Boolean(user),
    queryFn: async () => await writeQuran('my_quran_reader', { p_space: space }) as ReaderProgress,
    retry: false,
  });

  if (!reader.data || !user) return <>
    <SubHeader title="Focus session" backTo={backTo} />
    <main className={s.focus}>
      {notLoaded(reader) ? <LoadError what="your reader" reads={[reader]} />
        : <p role="status">Loading your reader…</p>}
    </main>
  </>;

  const { progress, preferences } = reader.data;
  return <FocusSession key={space + ':' + user} draftKey={'wmt.quran.focus.v1:' + space + ':' + user}
    start={progress} settings={preferences ?? defaultReaderSettings} backTo={backTo} load={readerContent}
    language={language.data ?? 'en'}
    onFinish={async (session) => {
      const result = await writeQuran('finish_quran_focus', {
        p_space: space, p_session: session.id, p_started: new Date(session.startedAt).toISOString(),
        p_mode: session.goal.mode, p_goal: session.goal.amount, p_verses: session.verses.length,
        p_pages: session.pages.length, p_full_pages: session.fullPages.length, p_start_page: session.startPage,
      }) as FocusSummary;
      void Promise.all([
        cache.invalidateQueries({ queryKey: key }),
        cache.invalidateQueries({ queryKey: ['quran', space, user] }),
        cache.invalidateQueries({ queryKey: readingWeeksKey(space, user) }),
        cache.invalidateQueries({ queryKey: myDayKey(space, user) }),
      ]);
      return result;
    }}
    listNotes={async () => {
      const { data, error } = await supabase().from('quran_focus_notes').select('ayah,body')
        .eq('space_id', space).eq('user_id', user).order('updated_at', { ascending: false });
      if (error) throw error;
      return data;
    }}
    actions={{
      addRevision: async (ayah, page) => {
        await writeQuran('save_quran_revision_ayah', { p_space: space, p_ayah: ayah, p_page: page });
        void cache.invalidateQueries({ queryKey: quranRevisionAyahsKey(space, user) });
      },
      readNote: async (ayah) => {
        const { data, error } = await supabase().from('quran_focus_notes').select('body')
          .eq('space_id', space).eq('user_id', user).eq('ayah', ayah).maybeSingle();
        if (error) throw error;
        return data?.body ?? '';
      },
      saveNote: (ayah, body) => writeQuran('save_quran_focus_note', { p_space: space, p_ayah: ayah, p_body: body }),
    }} />;
}
