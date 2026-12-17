import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Button, SubHeader, Tabs } from '../../components/ui';
import { readerPage } from '../../lib/quranIndex';
import { practicePortion, type PracticeRange } from '../../lib/quranMemorise';
import { readerContent, ReaderPageUnavailable, type MushafPage, type MushafVerse } from '../../lib/quranReader';
import './Reader.module.css';
import './quranFont.css';
import s from './Memorise.module.css';

const options = [{ id: 'ayah', label: 'By ayah' }, { id: 'word', label: 'By word' }];

function PracticeAyah({ verse, byWord }: { verse: MushafVerse; byWord: boolean }) {
  const [ayahVisible, setAyahVisible] = useState(false);
  const [wordsVisible, setWordsVisible] = useState<ReadonlySet<number>>(new Set());
  const words = verse.text.trim().split(/\s+/);

  function toggleWord(index: number) {
    setWordsVisible((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  return <section className={s.card} aria-label={'Ayah ' + verse.key}>
    <h2 className={s.reference}>Ayah {verse.key}</h2>
    {byWord ? <div dir="rtl" className={s.words}>
      {words.map((word, index) => {
        const visible = wordsVisible.has(index);
        return <button key={index} type="button" aria-pressed={visible} onClick={() => toggleWord(index)}
          aria-label={visible ? undefined : 'Reveal word ' + (index + 1) + ' of ayah ' + verse.key}>
          {visible ? <span className={s.arabic} lang="ar" translate="no">{word}</span> : index + 1}
        </button>;
      })}
    </div> : <>
      {ayahVisible && <p className={s.arabic} lang="ar" dir="rtl" translate="no">{verse.text}</p>}
      <div><Button variant="secondary" onClick={() => setAyahVisible(!ayahVisible)} aria-pressed={ayahVisible}>
        {ayahVisible ? 'Hide ayah ' + verse.key : 'Reveal ayah ' + verse.key}
      </Button></div>
    </>}
  </section>;
}

export function Memorise({ initialPage, range, backTo, load = readerContent }: {
  initialPage: number;
  range?: PracticeRange | null;
  backTo: string;
  load?: typeof readerContent;
}) {
  const [page, setPage] = useState(initialPage);
  const [mode, setMode] = useState('ayah');
  const [reset, setReset] = useState(0);
  const source = load === readerContent ? 'member' : 'preview';
  const reading = useQuery({
    queryKey: ['quran-memorise', source, page],
    queryFn: ({ signal }) => load<MushafPage>('/v1/mushaf/' + page, signal),
    staleTime: 3_600_000,
    retry: false,
  });
  const unavailable = reading.error instanceof ReaderPageUnavailable;
  const verses = reading.data?.verses.filter(({ key }) => {
    if (!range) return true;
    const [surah, ayah] = key.split(':').map(Number);
    return surah === range.surah && ayah! >= range.first && ayah! <= range.last;
  });

  return <>
    <SubHeader title="Memorise" subline={'Page ' + page} backTo={backTo} />
    <div className={s.practice} data-preview={source === 'preview' || undefined}>
      <Tabs label="Reveal Qur’an text" tabs={options} value={mode} onChange={setMode} />
      {reading.isPending && <p role="status">Loading this page…</p>}
      {reading.isError && <div>
        <p role="status">{unavailable ? 'This page isn’t available on the test server.' : 'This page couldn’t load.'}</p>
        {!unavailable && <Button variant="secondary" onClick={() => void reading.refetch()}>Try again</Button>}
      </div>}
      {verses?.length === 0 && <p role="status">This portion isn’t available on this page.</p>}
      {verses?.map((verse) => <PracticeAyah key={mode + ':' + reset + ':' + verse.key} verse={verse} byWord={mode === 'word'} />)}
      <nav className={s.controls} aria-label="Practice pages">
        <Button variant="secondary" disabled={page <= (range?.firstPage ?? 1)} onClick={() => setPage(page - 1)}>Previous page</Button>
        <Button variant="secondary" disabled={page >= (range?.lastPage ?? 604)} onClick={() => setPage(page + 1)}>Next page</Button>
        <Button variant="secondary" disabled={!verses?.length} onClick={() => setReset(reset + 1)}>Hide all</Button>
      </nav>
    </div>
  </>;
}

export function Component() {
  const [search] = useSearchParams();
  const range = practicePortion(search.get('portion') ?? '');
  const page = range?.firstPage ?? readerPage(search.get('page')) ?? 1;
  const back = search.get('from') === 'revision' ? '/grow/quran/revision' : search.get('from') === 'reader'
    ? '/grow/quran/read' : '/grow/quran';
  return <Memorise key={search.toString()} initialPage={page} range={range} backTo={back} />;
}
