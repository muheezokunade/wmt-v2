import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { ButtonLink, LoadError, SubHeader, Tabs, TextButton } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useQuran, writeQuran } from '../../lib/quran';
import { readerPage } from '../../lib/quranIndex';
import { practicePortion, type PracticeRange } from '../../lib/quranMemorise';
import { readerContent, type MushafPage, type MushafVerse } from '../../lib/quranReader';
import { ayahName, mushafNumber, surahName } from '../../lib/surahNames';
import { PageProblem } from './PageProblem';
import { OFFLINE_PAGE, waitsOffline } from './offlinePage';
import { PageTurn } from './PageTurn';
import { LogRevision } from './Revision';
import './Reader.module.css';
import './quranFont.css';
import s from './Memorise.module.css';

const options = [{ id: 'ayah', label: 'By ayah' }, { id: 'word', label: 'By word' }];

/** Where a hidden word sits: about as long as the word, and nothing of the word itself. */
const dots = (word: string) => ({ width: Math.min(6, Math.max(1.5, word.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '').length * .5)) + 'em' });
const wordsOf = (verse: MushafVerse) => verse.text.trim().split(/\s+/);

/** N-63: one ayah in the list. What's hidden is dots the length of the words; tapping it shows it, and again hides it. */
function PracticeAyah({ verse, byWord, shown, onToggle }: {
  verse: MushafVerse; byWord: boolean; shown: ReadonlySet<string>; onToggle: (id: string) => void;
}) {
  const name = ayahName(verse.key);
  const words = wordsOf(verse);
  const open = shown.has(verse.key);
  return <li className={s.ayah} aria-label={name}>
    <span className={s.marker} aria-hidden="true">{mushafNumber(verse.key.split(':')[1]!)}</span>
    {byWord ? <div dir="rtl" className={s.words}>
      {words.map((word, index) => {
        const id = verse.key + ':' + index;
        const visible = shown.has(id);
        return <button key={index} type="button" className={s.word} aria-pressed={visible} onClick={() => onToggle(id)}
          aria-label={visible ? undefined : 'Reveal word ' + (index + 1) + ' of ' + name}>
          {visible ? <span className={s.arabic} lang="ar" translate="no">{word}</span> : <span className={s.hidden} style={dots(word)} />}
        </button>;
      })}
    </div> : <button type="button" dir="rtl" className={s.line} aria-pressed={open} onClick={() => onToggle(verse.key)}
      aria-label={open ? undefined : 'Reveal ' + name}>
      {open ? <span className={s.arabic} lang="ar" translate="no">{verse.text}</span>
        : words.map((word, index) => <span key={index} className={s.hidden} style={dots(word)} />)}
    </button>}
  </li>;
}

export function Memorise({ initialPage, range, backTo, after, load = readerContent, testTo }: {
  initialPage: number;
  /** TEST YOURSELF (pictures only so far): where this portion's test opens. Left out in the app until the switch is on. */
  testTo?: string;
  range?: PracticeRange | null;
  backTo: string;
  /** N-64: log the revision. On every page, loaded or not: they may know it by heart. Always in this one place, so turning a page can't log it twice. */
  after?: ReactNode;
  load?: typeof readerContent;
}) {
  const [page, setPage] = useState(initialPage);
  const [mode, setMode] = useState('ayah');
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const source = load === readerContent ? 'member' : 'preview';
  const reading = useQuery({
    queryKey: ['quran-memorise', source, page],
    queryFn: ({ signal }) => load<MushafPage>('/v1/mushaf/' + page, signal),
    staleTime: 3_600_000,
    retry: false,
  });
  const verses = reading.data?.verses.filter(({ key }) => {
    if (!range) return true;
    const [surah, ayah] = key.split(':').map(Number);
    return surah === range.surah && ayah! >= range.first && ayah! <= range.last;
  });

  const byWord = mode === 'word';
  const all = verses?.flatMap((verse) => byWord ? wordsOf(verse).map((_, index) => verse.key + ':' + index) : verse.key) ?? [];
  const count = all.filter((id) => shown.has(id)).length;
  const surahs = [...new Set(verses?.map((verse) => surahName(verse.key)))];
  const hideAll = () => setShown(new Set());
  function toggle(id: string) {
    setShown((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
  const turn = (to: number) => () => { setPage(to); hideAll(); };

  return <>
    <SubHeader title="Memorise" subline={(surahs[0] ? surahs[0] + ' · ' : '') + 'Page ' + page} backTo={backTo} />
    <div className={s.practice} data-preview={source === 'preview' || undefined}>
      <Tabs label="Reveal Qur’an text" tabs={options} value={mode} onChange={(next) => { setMode(next); hideAll(); }} />
      {reading.isPending && <p role="status">{waitsOffline(reading) ? OFFLINE_PAGE : 'Loading this page…'}</p>}
      {reading.isError && <PageProblem read={reading} logTo="/grow/quran" />}
      {verses?.length === 0 && <p role="status">This portion isn’t on this page.</p>}
      {all.length > 0 && <div className={s.progress}>
        <p role="status">{count} of {all.length}{byWord ? ' words' : ''} revealed</p>
        <TextButton onClick={() => (count ? hideAll() : setShown(new Set(all)))}>{count ? 'Hide all' : 'Reveal all'}</TextButton>
      </div>}
      {testTo && all.length > 0 && <ButtonLink block variant="secondary" to={testTo}>Test yourself</ButtonLink>}
      {surahs.map((surah) => <section key={surah} className={s.card} aria-label={surah}>
        {surahs.length > 1 && <h2 className={s.surah}>{surah}</h2>}
        <ol className={s.list}>
          {verses!.filter((verse) => surahName(verse.key) === surah).map((verse) =>
            <PracticeAyah key={verse.key} verse={verse} byWord={byWord} shown={shown} onToggle={toggle} />)}
        </ol>
      </section>)}
      <PageTurn page={page} label="Practice pages" onNext={page < (range?.lastPage ?? 604) ? turn(page + 1) : null}
        onPrevious={page > (range?.firstPage ?? 1) ? turn(page - 1) : null} />
      {after && <section className={s.card + ' ' + s.after} aria-label="When you’ve finished">{after}</section>}
    </div>
  </>;
}

/** The portion being revised, from the member's own bank, with the question to answer once it's done. */
function AfterRevision({ id }: { id: string }) {
  const quran = useQuran();
  const cache = useQueryClient();
  if (notLoaded(quran)) return <LoadError what="your revision bank" reads={[quran]} />;
  const log = quran.data?.logs.find((item) => item.id === id && !item.revises);
  if (!quran.data || !log) return null;
  return <LogRevision log={log} today={quran.data.progress.today} save={async (action, args) => {
    await writeQuran(action, { ...args, p_space: quran.space });
    await cache.invalidateQueries({ queryKey: ['quran', quran.space, quran.user] });
  }} />;
}

export function Component() {
  const [search] = useSearchParams();
  const log = search.get('log');
  const range = practicePortion(search.get('portion') ?? '');
  const page = range?.firstPage ?? readerPage(search.get('page')) ?? 1;
  const back = search.get('from') === 'revision' ? '/grow/quran/revision' : search.get('from') === 'reader'
    ? '/grow/quran/read' : '/grow/quran';
  return <Memorise key={search.toString()} initialPage={page} range={range} backTo={back} after={log && <AfterRevision id={log} />} />;
}
