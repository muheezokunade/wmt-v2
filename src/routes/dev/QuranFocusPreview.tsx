import { useRef } from 'react';
import { focusProgress, focusSeconds } from '../../lib/quranFocus';
import { defaultReaderSettings, mushafPageAt, type readerContent } from '../../lib/quranReader';
import { FocusSession } from '../quran/FocusSession';
import { focusPreviewPages } from './quranFocusPreviewText';

const load: typeof readerContent = async <T,>(path: string) => {
  if (path === '/v1/reciters') return [] as T;
  const page = Number(path.split('/').at(-1)?.split('?')[0]);
  const verses = focusPreviewPages[page];
  if (!verses) throw new Error('Preview page unavailable');
  return { page, juz: page === 604 ? 30 : 1, verses } as T;
};

export function Component() {
  const notes = useRef(new Map<string, string>());
  return <FocusSession preview draftKey="wmt.dev.quran.focus.v1"
    start={{ today: '2026-12-05', page: 604, start_page: 1, today_pages: 0, month_pages: 5,
      monthly_goal: 60, focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0 }}
    settings={defaultReaderSettings} backTo="/dev/quran/read" load={load}
    onFinish={async (session) => {
      const seconds = focusSeconds(session.startedAt, Date.now());
      return { seconds, verses: session.verses.length, pages: session.pages.length,
        khatm_page: mushafPageAt(session.startPage, session.pages.length),
        reached: focusProgress(session, seconds) >= session.goal.amount };
    }}
    listNotes={async () => [...notes.current].map(([ayah, body]) => ({ ayah, body }))}
    actions={{
      addRevision: async () => undefined,
      readNote: async (ayah) => notes.current.get(ayah) ?? '',
      saveNote: async (ayah, body) => notes.current.set(ayah, body),
    }} />;
}
