import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Button, SubHeader, TextLink } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { writeQuran, type QuranProgress } from '../../lib/quran';
import { defaultReaderSettings, mushafPageAt, readerContent, wordAt, type MushafPage, type ReaderProgress, type ReaderSettings as Preferences, type Reciter } from '../../lib/quranReader';
import { myDayKey } from '../../lib/today';
import { surahName } from '../../lib/surahNames';
import { quranLanguages, quranLanguageKey, quranRevisionAyahsKey, useQuranLanguage, useRevisionAyahs, type QuranLanguage } from '../../lib/quranAyah';
import { AyahSheet } from './AyahSheet';
import { ReaderSettings } from './ReaderSettings';
import { ReaderText } from './ReaderText';
import { Field } from './QuranForms';
import s from './Reader.module.css';

type ContentLoader = typeof readerContent;

/** G-15c: light, sepia or dark, remembered on this device (it suits the room more than the member). */
export type ReaderTheme = 'light' | 'sepia' | 'dark';
const THEME_KEY = 'wmt-reader-theme';
function savedTheme(): ReaderTheme {
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return value === 'sepia' || value === 'dark' ? value : 'light';
  } catch { return 'light'; }
}

/** G-15c: keep the screen awake while the reader is open and visible (where the browser allows it). */
function useWakeLock() {
  useEffect(() => {
    type Sentinel = { release: () => Promise<void> };
    const wake = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<Sentinel> } }).wakeLock;
    if (!wake) return;
    let lock: Sentinel | null = null;
    let live = true;
    const request = () => {
      if (document.visibilityState !== 'visible') return;
      void wake.request('screen').then((sentinel) => {
        if (live) lock = sentinel; else void sentinel.release().catch(() => undefined);
      }, () => undefined);
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', request);
      void lock?.release().catch(() => undefined);
    };
  }, []);
}
type ReaderProps = {
  data: ReaderProgress;
  backTo: string;
  load?: ContentLoader;
  onSettings: (settings: Preferences) => Promise<unknown>;
  onLink: (action: string | null) => Promise<unknown>;
  onSave: (start: QuranProgress, session: string, count: number) => Promise<unknown>;
  onReload: () => void;
  /** G-16: the member's translation language (Arabic only hides it), their saved ayat, and saving one. */
  language?: QuranLanguage;
  onLanguage?: (language: QuranLanguage) => Promise<unknown>;
  savedAyahs?: string[];
  onSaveAyah?: (key: string, page: number) => Promise<unknown>;
};

export function MushafReader({ data, backTo, load = readerContent, onSettings, onLink, onSave, onReload,
  language = 'en', onLanguage, savedAyahs = [], onSaveAyah }: ReaderProps) {
  const [start] = useState(data.progress);
  const [session] = useState(() => crypto.randomUUID());
  const [offset, setOffset] = useState(0);
  const [settings, setSettings] = useState(data.preferences ?? defaultReaderSettings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState(false);
  const [verseStart, setVerseStart] = useState(0);
  const [activeAyah, setActiveAyah] = useState<string | null>(null);
  const [activeWord, setActiveWord] = useState<number | null>(null);
  const [openAyah, setOpenAyah] = useState<{ key: string; page: number; arabic: string } | null>(null);
  const [languageError, setLanguageError] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [linking, setLinking] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error' | 'changed'>('idle');
  const player = useRef<HTMLAudioElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  // G-15c: nothing but the page while reading; a tap on the page (or the top line's button) brings the controls back.
  const [immersive, setImmersive] = useState(false);
  const [theme, setTheme] = useState<ReaderTheme>(savedTheme);
  useWakeLock();
  useEffect(() => {
    const root = document.documentElement;
    if (immersive) root.dataset.readerImmersive = '';
    else delete root.dataset.readerImmersive;
    return () => { delete root.dataset.readerImmersive; };
  }, [immersive]);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.readerTheme = theme;
    try { window.localStorage.setItem(THEME_KEY, theme); } catch { /* private window: this visit only */ }
    return () => { delete root.dataset.readerTheme; };
  }, [theme]);
  const toggleControls = () => setImmersive((on) => !on);
  // G-15c c2: listening for hifz. Each ayah N times, a range on a loop, a speed; pages turn by themselves.
  const [repeat, setRepeat] = useState(1);
  const [speed, setSpeed] = useState(1);
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  const plays = useRef(0);
  const playNextPage = useRef(false);
  useEffect(() => { if (player.current) player.current.playbackRate = speed; }, [speed]);

  const page = mushafPageAt(start.page, offset);
  const maxPages = 604 - start.today_pages;
  const reciters = useQuery({
    queryKey: ['quran-recitation-list'],
    queryFn: ({ signal }) => load<Reciter[]>('/v1/reciters', signal),
    staleTime: 3_600_000, gcTime: 3_600_000, retry: false,
  });
  const reciter = reciters.data?.find((item) => item.id === settings.reciter) ?? reciters.data?.[0];
  const visible = settings.mode !== 'mushaf'
    ? Array.from({ length: offset - verseStart + 1 }, (_, index) => mushafPageAt(start.page, verseStart + index))
    : [page];
  const pages = useQueries({ queries: visible.map((number) => ({
    queryKey: ['mushaf-page', number, reciter?.id, language],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      load<MushafPage>('/v1/mushaf/' + number + '?lang=' + language + (reciter ? '&reciter=' + reciter.id : ''), signal),
    staleTime: 3_600_000, gcTime: 3_600_000, retry: false,
  })) });
  const reading = pages.at(-1)!;
  const locked = saveState === 'saving' || saveState === 'saved' || saveState === 'changed';

  function showAyah(key: string, page: MushafPage) {
    const verse = page.verses.find((item) => item.key === key);
    if (verse) setOpenAyah({ key, page: page.page, arabic: verse.text });
  }

  function stop() {
    player.current?.pause();
    setActiveAyah(null);
    setActiveWord(null);
    setAudioError(false);
  }

  function turn(direction: number) {
    if (locked || (direction > 0 && (!reading.data || offset + 1 >= maxPages)) || offset + direction < 0) return;
    stop();
    setRange(null);
    const next = offset + direction;
    if (next < verseStart) setVerseStart(next);
    setOffset(next);
  }

  async function updateSettings(patch: Partial<Preferences>) {
    if (savingSettings) return;
    const next = { ...settings, ...patch };
    const previousStart = verseStart;
    setSettingsError(false);
    setSavingSettings(true);
    if (patch.mode) setVerseStart(offset);
    if ('reciter' in patch || patch.mode) stop();
    setSettings(next);
    try { await onSettings(next); }
    catch {
      setSettings(settings);
      setVerseStart(previousStart);
      setSettingsError(true);
    } finally { setSavingSettings(false); }
  }

  function finishSwipe(event: PointerEvent<HTMLElement>) {
    const first = swipe.current;
    swipe.current = null;
    if (!first) return;
    const x = event.clientX - first.x;
    const y = event.clientY - first.y;
    if (Math.abs(x) >= 55 && Math.abs(x) > 1.6 * Math.abs(y)) turn(x > 0 ? 1 : -1);
  }

  function play(index: number) {
    const item = reading.data?.verses[index];
    const audio = player.current;
    if (!item || !audio || !item.audio) {
      stop();
      if (item) setAudioError(true);
      return;
    }
    plays.current = 0;
    audio.src = item.audio;
    audio.playbackRate = speed;
    setActiveAyah(item.key);
    setActiveWord(null);
    void audio.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (audio.src === item.audio) {
        setActiveAyah(null);
        setAudioError(true);
      }
    });
  }

  /** An ayah finished: again (repeat), back to the range's start, the next ayah, or the next page. */
  function ended() {
    const verses = reading.data?.verses ?? [];
    const index = verses.findIndex((verse) => verse.key === activeAyah);
    const audio = player.current;
    plays.current += 1;
    if (audio && index >= 0 && plays.current < repeat) {
      audio.currentTime = 0;
      setActiveWord(null);
      void audio.play().catch(() => undefined);
      return;
    }
    if (range && index === range.to) return play(range.from);
    if (index + 1 < verses.length) return play(index + 1);
    if (!range && reading.data && offset + 1 < maxPages && !locked) {
      playNextPage.current = true;
      turn(1);
      return;
    }
    stop();
  }
  // After turning by itself, the recitation goes on from the new page's first ayah once it has loaded.
  useEffect(() => {
    if (!playNextPage.current || !reading.data || reading.data.page !== page) return;
    playNextPage.current = false;
    play(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading.data, page]);

  async function finish() {
    if (!reading.data || locked || offset >= maxPages) return;
    setSaveState('saving');
    try {
      await onSave(start, session, offset + 1);
      stop();
      setSaveState('saved');
    } catch (error) {
      const changed = (error as { message?: string })?.message === 'quran_progress_changed';
      setSaveState(changed ? 'changed' : 'error');
    }
  }

  const firstKey = reading.data?.verses[0]?.key;
  return <>
    {!immersive && <SubHeader title="Mushaf" subline={'Page ' + page + (reading.data ? ' of 604 · Juz ' + reading.data.juz : ' of 604')} backTo={backTo} />}
    <div className={s.reader} data-theme={theme} data-immersive={immersive || undefined}>
      <div className={s.topLine}>
        <span>{firstKey ? surahName(firstKey) + ' · ' : ''}{reading.data ? 'Juz ' + reading.data.juz + ' · ' : ''}Page {page}</span>
        <button type="button" className={s.controlsToggle} aria-pressed={immersive} onClick={toggleControls}>
          {immersive ? 'Show controls' : 'Hide controls'}
        </button>
      </div>

      {reading.isPending && <p role="status">Loading page…</p>}
      {reading.isError && <div role="status">
        <p>Couldn’t open this page.</p>
        <Button variant="secondary" onClick={() => void reading.refetch()}>Try again</Button>
        {' '}<TextLink to="/grow/quran">Log pages read elsewhere</TextLink>
      </div>}
      {settings.mode === 'mushaf' && reading.data && (
        <section className={s.swipe}
          onPointerDown={(event) => {
            if (event.pointerType === 'touch' && event.isPrimary) {
              swipe.current = { x: event.clientX, y: event.clientY };
              event.currentTarget.setPointerCapture(event.pointerId);
            }
          }} onPointerUp={finishSwipe} onPointerCancel={() => { swipe.current = null; }}>
          <ReaderText data={reading.data} settings={settings} playing={activeAyah} playingWord={activeWord} preview={load !== readerContent}
            onAyah={(key) => showAyah(key, reading.data!)} onBackground={toggleControls} />
        </section>
      )}
      {settings.mode !== 'mushaf' && pages.map((result) => result.data && <section key={result.data.page}>
        <h2 className={s.pageMarker}>Page {result.data.page}</h2>
        <ReaderText data={result.data} settings={settings} playing={activeAyah} preview={load !== readerContent}
          onAyah={(key) => showAyah(key, result.data!)} onBackground={toggleControls} />
      </section>)}
      {/* #99 follow-up 1: the page first under the header; turning pages below it. */}
      {settings.mode === 'mushaf' && <nav className={s.navigation} aria-label="Mushaf pages">
        <Button variant="secondary" disabled={offset === 0 || locked} onClick={() => turn(-1)}>Previous page</Button>
        <Button variant="secondary" disabled={!reading.data || offset + 1 >= maxPages || locked} onClick={() => turn(1)}>Next page</Button>
      </nav>}
      {settings.mode !== 'mushaf' && <div className={s.continue}>
        <Button variant="secondary" disabled={!reading.data || offset + 1 >= maxPages || locked}
          onClick={() => turn(1)}>Continue to next page</Button>
      </div>}

      {/* Hidden, not removed, while reading: the recitation keeps playing. */}
      <div hidden={immersive}>
      <section className={s.audio} aria-label="Recitation">
        <Field label="Reciter" help="Choose whose recitation you want to hear.">
          {(id) => <select id={id} value={reciter?.id ?? ''} disabled={!reciters.data?.length || savingSettings || locked}
            onChange={(event) => void updateSettings({ reciter: Number(event.target.value) })}>
            {!reciter && <option value="">Choose a reciter</option>}
            {reciters.data?.map((item) => <option key={item.id} value={item.id}>
              {item.name}{item.style ? ' · ' + item.style : ''}
            </option>)}
          </select>}
        </Field>
        <Button variant="secondary" disabled={!reading.data?.verses[0]?.audio} onClick={() => {
          if (activeAyah) { playNextPage.current = false; stop(); }
          else { setAudioError(false); play(range?.from ?? 0); }
        }}>{activeAyah ? 'Stop recitation' : 'Play recitation'}</Button>
        <Field label="Repeat each ayah" help="Hear each ayah this many times before the next one. Useful when memorising.">
          {(id) => <select id={id} value={repeat} onChange={(event) => setRepeat(Number(event.target.value))}>
            {[1, 2, 3, 5, 10].map((n) => <option key={n} value={n}>{n === 1 ? 'Once' : n + ' times'}</option>)}
          </select>}
        </Field>
        <Field label="Repeat ayat from" help="Loop a few ayat on this page until you stop. Choose the first here and the last below.">
          {(id) => <select id={id} value={range?.from ?? ''} disabled={!reading.data}
            onChange={(event) => {
              const from = event.target.value === '' ? null : Number(event.target.value);
              setRange(from === null ? null : { from, to: Math.max(from, range?.to ?? from) });
            }}>
            <option value="">No range</option>
            {reading.data?.verses.map((verse, index) => <option key={verse.key} value={index}>{verse.key}</option>)}
          </select>}
        </Field>
        {range && <Field label="Repeat ayat to" help="The last ayah of the loop.">
          {(id) => <select id={id} value={range.to} onChange={(event) => setRange({ from: range.from, to: Number(event.target.value) })}>
            {reading.data?.verses.map((verse, index) => index >= range.from &&
              <option key={verse.key} value={index}>{verse.key}</option>)}
          </select>}
        </Field>}
        <Field label="Speed" help="Slower helps you follow each word; faster helps revision.">
          {(id) => <select id={id} value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
            {[0.75, 1, 1.25, 1.5].map((n) => <option key={n} value={n}>{n === 1 ? 'Normal' : n + '×'}</option>)}
          </select>}
        </Field>
        <audio ref={player} preload="none" onError={() => { setActiveAyah(null); setActiveWord(null); setAudioError(true); }}
          onTimeUpdate={(event) => {
            // #99 follow-up 2: the word being recited, from the verse's segment timings.
            const verse = reading.data?.verses.find((item) => item.key === activeAyah);
            const word = wordAt(verse?.segments, event.currentTarget.currentTime * 1000);
            if (word !== activeWord) setActiveWord(word);
          }}
          onEnded={ended} />
      </section>
      {audioError && <p role="status">This recitation couldn’t play. Try again or choose another reciter.</p>}
      {reciters.isError && <p role="status">Recitation is unavailable right now.</p>}
      <div className={s.readerModes} role="group" aria-label="Reading mode">
        <Button variant="secondary" aria-pressed={settings.mode === 'mushaf'}
          disabled={savingSettings || locked} onClick={() => { if (settings.mode !== 'mushaf') void updateSettings({ mode: 'mushaf' }); }}>
          Page by page
        </Button>
        <Button variant="secondary" aria-pressed={settings.mode === 'verse'}
          disabled={savingSettings || locked} onClick={() => { if (settings.mode !== 'verse') void updateSettings({ mode: 'verse' }); }}>
          Verse by verse
        </Button>
        <Button variant="secondary" aria-pressed={settings.mode === 'translation'}
          disabled={savingSettings || locked} onClick={() => { if (settings.mode !== 'translation') void updateSettings({ mode: 'translation' }); }}>
          Translation only
        </Button>
      </div>
      <ReaderSettings value={settings} disabled={savingSettings || locked} onChange={(patch) => void updateSettings(patch)}>
        {onLanguage && <Field label="Translation language" help="For the ayah sheet and verse mode. Arabic only hides the translation.">
          {(id) => <select id={id} value={language} disabled={locked}
            onChange={async (event) => {
              setLanguageError(false);
              try { await onLanguage(event.target.value as QuranLanguage); }
              catch { setLanguageError(true); }
            }}>
            {quranLanguages.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
          </select>}
        </Field>}
        {languageError && <p role="alert">Couldn’t save the translation language. Please try again.</p>}
        <Field label="Theme" help="Sepia and dark are easier on the eyes at night. This phone remembers it.">
          {(id) => <select id={id} value={theme} onChange={(event) => setTheme(event.target.value as ReaderTheme)}>
            <option value="light">Light</option>
            <option value="sepia">Sepia</option>
            <option value="dark">Dark</option>
          </select>}
        </Field>
        {/* #99 follow-up 4: in Reading settings, in plain words. */}
        <Field label="Count this toward a daily action" help="Choose your reading action from today’s Faith goals. Done reading ticks it when it’s due.">
          {(id) => <select id={id} value={data.action ?? ''} disabled={linking || locked}
          onChange={async (event) => {
            const action = event.target.value || null;
            setActionError(false);
            setLinking(true);
            try { await onLink(action); }
            catch { setActionError(true); }
            finally { setLinking(false); }
          }}>
          <option value="">Don’t count it toward an action</option>
          {data.action && !data.actions.some((action) => action.id === data.action) &&
            <option value={data.action}>The chosen action isn’t due today</option>}
          {data.actions.map((action) => <option key={action.id} value={action.id}>{action.title}</option>)}
          </select>}
        </Field>
        {actionError && <p role="alert">Couldn’t update the daily action. Please try again.</p>}
      </ReaderSettings>
      {settingsError && <p role="alert">Couldn’t save your reading settings. Please try again.</p>}
      </div>
      <p className={s.credit}><a href="https://quran.foundation/">Text and audio: Quran Foundation</a>{reciter && <> · Recited by {reciter.name}</>}</p>


      {openAyah && <AyahSheet ayah={openAyah.key} arabic={openAyah.arabic} language={language} load={load}
        saved={savedAyahs.includes(openAyah.key)}
        onSave={async () => { await onSaveAyah?.(openAyah.key, openAyah.page); }}
        onClose={() => setOpenAyah(null)} />}

      {!immersive && <div className={s.footer}>
        {saveState === 'saved' ? <>
          <p role="status">Reading saved.</p>
          <TextLink to={backTo}>Back</TextLink>
        </> : <>
          <Button disabled={locked || linking || !reading.data || offset >= maxPages} onClick={() => void finish()}>
            {saveState === 'saving' ? 'Saving…' : 'Done reading · log ' + (offset + 1) + ' ' + (offset === 0 ? 'page' : 'pages')}
          </Button>
          {maxPages === 0 && <p role="status">You’ve already logged 604 pages today.</p>}
          {saveState === 'error' && <p role="alert">Couldn’t save your reading. Please try again.</p>}
          {saveState === 'changed' && <>
            <p role="alert">Your reading progress changed. Reopen the reader at your saved page.</p>
            <Button variant="secondary" onClick={onReload}>Reopen reader</Button>
          </>}
        </>}
      </div>}
    </div>
  </>;
}

export function Component() {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const cache = useQueryClient();
  const [parameters] = useSearchParams();
  const backTo = parameters.get('from') === 'today' ? '/today' : '/grow/quran';
  const [version, setVersion] = useState(0);
  const key = ['quran-reader', space, user] as const;
  const language = useQuranLanguage(space, user);
  const saved = useRevisionAyahs(space, user);
  const reader = useQuery({
    queryKey: key, enabled: Boolean(user),
    queryFn: async () => await writeQuran('my_quran_reader', { p_space: space }) as ReaderProgress,
    retry: false,
  });

  if (!reader.data) return <>
    <SubHeader title="Mushaf" backTo={backTo} />
    <div className={s.reader}>{reader.isError
      ? <p role="status">Couldn’t load your reader. <TextLink to="/grow/quran">Back to Qur’an</TextLink></p>
      : <p role="status">Loading your reader…</p>}</div>
  </>;

  return <MushafReader key={space + ':' + user + ':' + version} data={reader.data} backTo={backTo}
    language={language.data ?? 'en'}
    onLanguage={async (value) => {
      await writeQuran('set_quran_translation_language', { p_space: space, p_language: value });
      cache.setQueryData(quranLanguageKey(space, user), value);
    }}
    savedAyahs={saved.data?.map((item) => item.ayah_key) ?? []}
    onSaveAyah={async (ayah, page) => {
      await writeQuran('save_quran_revision_ayah', { p_space: space, p_ayah: ayah, p_page: page });
      await cache.invalidateQueries({ queryKey: quranRevisionAyahsKey(space, user) });
    }}
    onSettings={async (settings) => {
      await writeQuran('save_quran_reader_preferences', {
        p_space: space, p_mode: settings.mode, p_script: settings.script, p_arabic_size: settings.arabic_size,
        p_translation_size: settings.translation_size, p_show_translation: settings.show_translation, p_reciter: settings.reciter,
      });
      cache.setQueryData<ReaderProgress>(key, (current) => current && { ...current, preferences: settings });
    }}
    onLink={async (action) => {
      await writeQuran('link_quran_reader_action', { p_space: space, p_series: action });
      cache.setQueryData<ReaderProgress>(key, (current) => current && { ...current, action });
    }}
    onReload={() => {
      void reader.refetch().then((result) => { if (result.isSuccess) setVersion(version + 1); });
    }}
    onSave={async (start, session, count) => {
      await writeQuran('complete_quran_reading', {
        p_space: space, p_session: session, p_day: start.today, p_start: start.page, p_before: start.today_pages, p_pages: count,
      });
      await Promise.all([
        cache.invalidateQueries({ queryKey: key }),
        cache.invalidateQueries({ queryKey: ['quran', space, user] }),
        ...(user ? [cache.invalidateQueries({ queryKey: myDayKey(space, user) })] : []),
      ]);
    }} />;
}
