import { useCallback, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { BottomNav, SubHeader, TabHeader, Tabs } from '../../components/ui';
import { CircleChecks, CircleWorkspace } from '../quran/Circle';
import { QuranPersonal } from '../quran/Personal';
import { LogRevision, QuranRevision } from '../quran/Revision';
import { SAMPLE_CARDS, SAMPLE_PERSON, askedForCards } from './shareCardSamples';
import { ReaderIndex } from '../quran/ReaderIndex';
import { pageForAyah, readerPage } from '../../lib/quranIndex';
import { AyahSheet } from '../quran/AyahSheet';
import { sharePreviewAyat, sharePreviewSource } from './quranSharePreviewText';
import { Memorise } from '../quran/Memorise';
import { TestCantOpen, TestRun, WatchFirst, WordsToWatch } from '../quran/HifdhTest';
import type { WatchWord } from '../../lib/hifdhTest';
import { MushafReader } from '../quran/Reader';
import { practicePortion } from '../../lib/quranMemorise';
import { emptyReaderPlace } from '../../lib/quranReaderPlace';
import type { readerContent, ReaderSettings } from '../../lib/quranReader';
import { type CircleDetails, type HifdhLog, type QuranCircle, type QuranProgress, type QuranWrite } from '../../lib/quran';
import s from '../quran/Quran.module.css';
import { previewFacingPage } from './quranFacingPreview';
import { PREVIEW_LAYOUT, PREVIEW_PAGES, PREVIEW_SURAHS } from './quranPreviewPages';

const details: CircleDetails = {
  members: ['Mariam', 'Abdullah', 'Yusuf', 'Halimah', 'Zainab'].map((first_name, i) => ({
    first_name, user_id: String(i), member_status: 'active', member_role: i < 2 ? 'checker' : 'member',
    pages: [14, 22, 30, 6, 0][i]!, goal_done: i < 3,
  })),
  checks: [
    { id: 'check-1', member_id: '2', checker_id: '0', portion: 'Al-Mulk 10–12', rating: null, feedback: null, revision_due_on: null },
    { id: 'check-2', member_id: '0', checker_id: '1', portion: 'Al-Fatihah 2–3', rating: null, feedback: null, revision_due_on: null },
  ],
  // A meeting three days from whenever the preview is opened, so "Circle meeting" shows.
  meetings: [{ id: 'm1', title: 'Circle meeting', starts_at: new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 3 * 86_400_000).toISOString(), quran_attendance: [] }], notes: [],
};

const logs: HifdhLog[] = [
  { id: 'p1', day: '2026-11-28', portion: 'Al-Mulk 10–12', unit: 'ayat', units: 3, firmness: 3, revises: null },
  { id: 'p2', day: '2026-11-12', portion: 'Al-Mulk 1–9', unit: 'ayat', units: 9, firmness: 4, revises: null },
];
const circle: QuranCircle = { id: 'sample', name: 'Ihsan circle', goal: 'Read Surah Al-Kahf together before Jumu’ah.', role: 'checker' };

// A local preview fixture: the whole of pages 604 and 1. No provider credentials are used here.
const readerPreview: typeof readerContent = async <T,>(path: string) => {
  if (path === '/v1/reciters') return [] as T;
  // G-16: the ayah sheet, with sample text clearly marked as a preview.
  const ayah = /^\/v1\/ayah\/(\d+:\d+)\/(translation|tafsir)\/([a-z-]+)$/.exec(path);
  if (ayah?.[2] === 'translation') {
    const verse = Object.values(PREVIEW_PAGES).flat().find((item) => item.key === ayah[1]);
    return { text: verse?.translation ?? 'Preview: the translation shows here.', language: 'en', name: 'Preview translation', source: 'Quran Foundation' } as T;
  }
  if (ayah?.[2] === 'tafsir') {
    return { text: '<p>Preview: the tafsir of ' + ayah[1] + ' shows here, from Quran Foundation.</p>', name: ayah[3] === 'sadi' ? 'As-Sa’di (preview)' : 'Ibn Kathir (preview)', language: 'en' } as T;
  }
  const page = Number(/\/v1\/mushaf\/(\d+)/.exec(path)?.[1]);
  if (page === 2) return previewFacingPage as T;
  return { page, juz: page === 604 ? 30 : 1, verses: PREVIEW_PAGES[page] ?? PREVIEW_PAGES[1]!, surahs: PREVIEW_SURAHS[page] ?? PREVIEW_SURAHS[1],
    ...(PREVIEW_LAYOUT[page] ?? PREVIEW_LAYOUT[1]),
  } as T;
};

export function Component() {
  const { screen } = useParams();
  const [search] = useSearchParams();
  // ?place: a member with a saved place, so the home says "You were last on page 597" (?khatm=2 is a khatm just begun).
  const [place, setPlace] = useState(() => new URLSearchParams(window.location.search).has('place') ? { ...emptyReaderPlace, reader_page: 597 } : emptyReaderPlace);
  const savePlace = useCallback((page: number, ayah?: string) => {
    setPlace((previous) => ({ ...previous, reader_page: page, reader_ayah: ayah ?? null }));
  }, []);
  const bookmark = search.get('bookmark');
  const bookmarkPage = bookmark ? place.reader_bookmarks[bookmark] : undefined;
  const tracked = search.get('track') === '1';
  const page = readerPage(search.get('page')) ?? undefined;
  const reference = pageForAyah(search.get('ayah') ?? '');
  const ayah = reference?.page === page ? reference?.ayah : undefined;
  const [showShare, setShowShare] = useState(true);
  const practice = practicePortion(search.get('portion') ?? '');
  const [preferences, setPreferences] = useState<ReaderSettings>();
  const [section, setSection] = useState('quran');
  const [progress, setProgress] = useState<QuranProgress>({
    today: '2026-11-30', start_page: 1, ...(search.has('khatm') ? { page: Number(search.get('khatm')), month_pages: 1 } : { page: 134, month_pages: 46 }), today_pages: 0, monthly_goal: 60,
    focus: 'Surah Al-Mulk', unit: 'ayat', target: 30, memorised: 12, streak: 4,
  });
  const save: QuranWrite = async (action, args) => {
    if (action === 'log_quran_pages') {
      const pages = Number(args.p_pages);
      setProgress((previous) => ({
        ...previous, today_pages: pages, month_pages: previous.month_pages - previous.today_pages + pages,
        page: 1 + (previous.page - 1 - previous.today_pages + pages + 604) % 604,
      }));
    }
  };
  if (screen === 'share') {
    const ayah = search.get('ayah') ?? '112:1';
    const arabic = sharePreviewAyat[ayah] ?? PREVIEW_PAGES[604]![0]!.text;
    const loadShare: typeof readerContent = async <T,>(path: string) => {
      if (path.includes('/words/')) return { words: arabic.split(/\s+/).map((word, index) => ({
        position: index + 1, arabic: word, meaning: 'Preview meaning ' + (index + 1), audio: null,
      })) } as T;
      // ?long=1: a translation about as long as the longest there is.
      return { text: 'Preview translation for the card layout. '.repeat(search.get('long') === '1' ? 50 : 1).trim(), language: 'en', name: 'Preview', source: 'Quran Foundation' } as T;
    };
    return <>
      <SubHeader title="Share card preview" backTo="/dev/quran" />
      <p>Arabic for the long-ayah samples is from <a href={sharePreviewSource.url}>{sharePreviewSource.name}</a>, copied by script. Translations are sample labels.</p>
      {showShare && <AyahSheet ayah={ayah} arabic={arabic} language="en" load={loadShare}
        saved={false} onSave={async () => undefined} onClose={() => setShowShare(false)} />}
    </>;
  }
  if (screen === 'memorise') {
    const from = search.get('from');
    return <Memorise initialPage={practice?.firstPage ?? readerPage(search.get('page')) ?? 1}
      backTo={from === 'reader' ? '/dev/quran/read' : from === 'revision' ? '/dev/quran/revision' : '/dev/quran'}
      range={practice} load={readerPreview}
      after={search.get('log') && <LogRevision log={logs.find((log) => log.id === search.get('log')) ?? logs[0]!} today={progress.today} save={save} />} />;
  }
  // TEST YOURSELF (hifdh test plan), pictures only: An-Nas 1–6, whose text is the source's own (quranPreviewPages.ts, from
  // Quran.com's public API). /dev/quran/test-revision (?nowatch), test-memorise, test (?offline), test-cue, test-short, test-shown,
  // test-end, test-watch (?told), test-watch-none, test-notsaved.
  if (screen?.startsWith('test')) {
    const portion = 'An-Nas 1–6';
    const verses = (PREVIEW_PAGES[604] ?? []).filter((verse) => verse.key.startsWith('114:'));
    const nas = (ayah: number, word: number): WatchWord => ({ verse_key: '114:' + ayah, word_position: word });
    const watching = [nas(5, 3), nas(4, 3)];
    const testLog: HifdhLog = { id: 'p-nas', day: progress.today, portion, unit: 'ayat', units: 6, firmness: 3, revises: null };
    const after = <LogRevision log={testLog} today={progress.today} save={save} />;
    const frame = (title: string, subline: string, body: React.ReactNode, back = '/dev/quran/test-revision') => (
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <SubHeader title={title} subline={subline} backTo={back} />
        {body}
        <BottomNav at="/grow" />
      </div>
    );
    const run = (initial: Parameters<typeof TestRun>[0]['initial']) => frame('Test yourself', portion,
      <TestRun portion={portion} verses={verses} after={after} watchTo="/dev/quran/test-watch" initial={initial} arabicSize={preferences?.arabic_size} />);
    if (screen === 'test-revision') {
      // Due before the others, so it's the first portion of the day and its words to watch come first.
      const dueLog: HifdhLog = { ...testLog, day: '2026-11-01' };
      return frame('Revision', circle.name, <div className={s.body}>
        <QuranRevision progress={progress} logs={[dueLog, ...logs]} user="0" save={save} memoriseTo="/dev/quran/memorise"
          // With words to watch, their card carries Test yourself; without them (?nowatch), it sits under Start.
          {...(search.has('nowatch') ? { testTo: () => '/dev/quran/test' }
            : { watch: <WatchFirst portion={portion} words={watching} verses={verses} testTo="/dev/quran/test" /> })} />
      </div>, '/dev/quran');
    }
    if (screen === 'test-memorise') return <Memorise initialPage={604} range={practicePortion(portion)} backTo="/dev/quran/test-revision" load={readerPreview} testTo="/dev/quran/test" />;
    if (screen === 'test-cue') return run({ stage: 'ayah', at: 4 });
    if (screen === 'test-short') return run({ stage: 'ayah', at: 1 });
    if (screen === 'test-shown') return run({ stage: 'ayah', at: 4, shown: true, marked: [nas(5, 3)] });
    if (screen === 'test-end') return run({ stage: 'end', marked: [nas(5, 3)],
      results: verses.map((verse, i) => ({ key: verse.key, had: i !== 3 && i !== 4 })) });
    if (screen === 'test-watch' || screen === 'test-watch-none') return frame('Words to watch', 'Memorise',
      <WordsToWatch words={screen === 'test-watch-none' ? [] : watching} verses={verses} memoriseTo={() => '/dev/quran/test-memorise'}
        onKnown={() => undefined} told={search.has('told') ? nas(2, 1) : null} />, '/dev/quran/test-memorise');
    if (screen === 'test-notsaved') return frame('Test yourself', portion, <TestCantOpen onRetry={() => undefined} />);
    return run({ stage: 'start', offline: search.has('offline') });
  }
  if (screen === 'index') return <ReaderIndex readerTo="/dev/quran/read" />;
  if (screen === 'read') return <MushafReader key={String(tracked) + ':' + bookmark + ':' + page + ':' + ayah} indexTo="/dev/quran/index"
    resume={{ page: page ?? (tracked ? undefined : bookmarkPage ?? place.reader_page ?? undefined), browse: Boolean(page),
      ayah: page ? ayah : tracked ? undefined : (bookmarkPage && bookmark) || place.reader_ayah || undefined,
      trackedTo: '/dev/quran/read?track=1' }}
    onPlace={savePlace} bookmarks={place.reader_bookmarks}
    onBookmark={async (ayah, page, saved) => setPlace((previous) => {
      const reader_bookmarks = { ...previous.reader_bookmarks };
      if (saved) reader_bookmarks[ayah] = page;
      else delete reader_bookmarks[ayah];
      return { ...previous, reader_bookmarks };
    })}
    data={{ progress: { ...progress, page: 604 }, preferences, action: null, actions: [] }}
    backTo="/dev/quran" memoriseTo="/dev/quran/memorise" focusTo="/dev/quran-focus" load={readerPreview} onSettings={async (value) => setPreferences(value)} onLink={async () => undefined} onSave={async () => undefined}
    onReload={() => undefined} />;
  if (screen === 'revision' || screen === 'check') return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <SubHeader title={screen === 'revision' ? 'Revision' : 'Recitation check'} subline={circle.name} backTo="/dev/quran" />
      <div className={s.body}>
        {screen === 'revision' ? <QuranRevision progress={progress} logs={logs} user="0" save={save} memoriseTo="/dev/quran/memorise"
            savedAyahs={[{ ayah_key: "1:2", page: 1 }]} />
          : <CircleChecks circle={circle} details={details} user="0" save={save} readerTo="/dev/quran/read" />}
      </div>
      <BottomNav at="/grow" />
    </div>
  );

  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <TabHeader title="Grow" subline="Qur'an, learning and money" unread={0} />
      <Tabs label="Grow sections" tabs={[{ id: 'quran', label: "Qur'an" }, { id: 'learn', label: 'Learn' }, { id: 'money', label: 'Money' }]}
        value={section} onChange={setSection} />
      {section === 'quran' && <div className={s.body}>
        <QuranPersonal progress={progress} save={save} revisionTo="/dev/quran/revision" readerTo="/dev/quran/read" memoriseTo="/dev/quran/memorise" place={place}
          khatm={askedForCards() ? SAMPLE_CARDS.khatm : null} sample={SAMPLE_PERSON} logs={logs}
          week={[4, 0, 2, 3, 0, 5, progress.today_pages].map((pages, i) => ({ day: `2026-12-${String(16 + i).padStart(2, '0')}`, pages }))} />
        <h2 className={s.sectionLabel} id="quran-circle">Your Qur’an circle</h2>
        <section className={`${s.block} ${s.lookCircle}`} aria-labelledby="quran-circle">
          <CircleWorkspace circle={circle}
            details={details} user="0" checkTo="/dev/quran/check" memoriseTo="/dev/quran/memorise" />
        </section>
      </div>}
      <BottomNav at="/grow" />
    </div>
  );
}
