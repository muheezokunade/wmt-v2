import { notLoaded } from '../../lib/loaded';
import { useWakeLock } from '../../lib/wakeLock';
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { LoadError, Button, ButtonLink, SegmentedControl, Sheet, Skeleton, Row, SubHeader, TextLink, useThemed } from '../../components/ui';
import { GearIcon } from '../../components/ui/icons';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { useMyShareCards } from '../../lib/shareCards';
import { useProfile } from '../../lib/you';
import { writeQuran, type QuranProgress, readingWeeksKey } from '../../lib/quran';
import { defaultReaderSettings, mushafPageAt, readerContent, ReaderPageUnavailable, rememberBismillah, wordAt, type MushafPage, type ReaderProgress, type ReaderSettings as Preferences } from '../../lib/quranReader';
import { memorisePath } from '../../lib/quranMemorise';
import { emptyReaderPlace, readerPlaceKey, useReaderPlace } from '../../lib/quranReaderPlace';
import { neighbourAyah, pageForAyah, readerPage } from '../../lib/quranIndex';
import { pagesWords, uncounted } from '../../lib/quranCatchUp';
import { saveReaderHint } from '../../lib/quranReaderHint';
import { mushafPageQuery, recitersQuery, startReaderEarly } from './readerQueries';
import { myDayKey } from '../../lib/today';
import { surahName } from '../../lib/surahNames';
import { quranLanguages, quranLanguageKey, quranRevisionAyahsKey, useQuranLanguage, useRevisionAyahs, type QuranLanguage } from '../../lib/quranAyah';
import { facingPage, useFacingPages } from './facingPages';
import { AyahSheet } from './AyahSheet';
import { ReaderSettings } from './ReaderSettings';
import { qpcFont } from './qpcFont';
import { ReaderText } from './ReaderText';
import { PageProblem } from './PageProblem';
import { OFFLINE_PAGE, waitsOffline } from './offlinePage';
import { PageTurn } from './PageTurn';
import { ReaderOpening } from './ReaderOpening';

// G-15 speed: open the connections to the Mushaf fonts and the reader Worker as soon as the reader's
// code arrives, while the member's Qur'an settings are still loading from Supabase.
function preconnect(href: string | undefined) {
  if (!href || typeof document === 'undefined') return;
  let origin: string;
  try { origin = new URL(href).origin; } catch { return; }
  if (document.head.querySelector('link[rel="preconnect"][href="' + origin + '"]')) return;
  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = origin;
  link.crossOrigin = 'anonymous';
  document.head.append(link);
}
preconnect('https://verses.quran.foundation');
preconnect(import.meta.env.VITE_QURAN_READER_URL as string | undefined);
import { Field } from './QuranForms';
import s from './Reader.module.css';

type ContentLoader = typeof readerContent;

if (typeof window !== 'undefined' && window.location.pathname === '/grow/quran/read') {
  startReaderEarly(window.location.search);
}

/** G-15c: light, sepia or dark, remembered on this device (it suits the room more than the member). */
/** M-44: or, until they choose one, the app's own look: a dark page in Dusk, a light one otherwise. */
export type ReaderTheme = 'auto' | 'light' | 'sepia' | 'dark';
const THEME_KEY = 'wmt-reader-theme';
function savedTheme(): ReaderTheme {
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    // 'light' was written for everyone who opened the reader before M-44, chosen or not, so it isn't a choice.
    return value === 'sepia' || value === 'dark' ? value : value === 'paper' ? 'light' : 'auto';
  } catch { return 'auto'; }
}

type ReaderProps = {
  data: ReaderProgress;
  backTo: string;
  memoriseTo?: string;
  /** CARD-02: her first name, for an ayah card. */
  cardName?: string | null | undefined;
  hideCard?: boolean | undefined;
  resume?: { page?: number; browse?: boolean; ayah?: string; trackedTo: string };
  onPlace?: (page: number, ayah?: string) => void;
  bookmarks?: Record<string, number>;
  onBookmark?: (ayah: string, page: number, saved: boolean) => Promise<void>;
  indexTo?: string;
  load?: ContentLoader;
  onSettings: (settings: Preferences) => Promise<unknown>;
  onLink: (action: string | null) => Promise<unknown>;
  onSave: (start: QuranProgress, session: string, count: number) => Promise<unknown>;
  onReload: () => void;
  focusTo?: string;
  /** G-16: the member's translation language (Arabic only hides it), their saved ayat, and saving one. */
  language?: QuranLanguage;
  onLanguage?: (language: QuranLanguage) => Promise<unknown>;
  savedAyahs?: string[];
  onSaveAyah?: (key: string, page: number) => Promise<unknown>;
};

export function MushafReader({ data, backTo, load = readerContent, onSettings, onLink, onSave, onReload,
  focusTo, language = 'en', onLanguage, savedAyahs = [], onSaveAyah, resume, indexTo, onPlace, bookmarks, onBookmark, memoriseTo, cardName, hideCard }: ReaderProps) {
  const navigate = useNavigate();
  const [start] = useState(data.progress);
  const [initialPlace] = useState(resume);
  const initialPage = initialPlace?.page ?? start.page;
  const target = initialPlace?.ayah;
  const browsing = Boolean(initialPlace?.browse) || initialPage !== start.page;
  // PAGES-READ: Previous always goes back, to page 1, whether or not this is the khatm's own page.
  const minOffset = 1 - initialPage;
  const lastLoadedPage = useRef<number>();
  const [opened, setOpened] = useState(false);
  const openedTarget = useRef(false);
  const [session] = useState(() => crypto.randomUUID());
  const [offset, setOffset] = useState(0);
  const [settings, setSettings] = useState(data.preferences ?? defaultReaderSettings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // G-15c: nothing but the page while reading; a tap on the page (or the top line's button) brings the controls back.
  const [immersive, setImmersive] = useState(false);
  const [chosenTheme, setTheme] = useState<ReaderTheme>(savedTheme);
  const look = useThemed();
  const theme = chosenTheme !== 'auto' ? chosenTheme : look === 'dusk' ? 'dark' : 'light';
  useWakeLock();
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.readerTheme = theme;
    return () => { delete root.dataset.readerTheme; };
  }, [theme]);
  function chooseTheme(next: ReaderTheme) {
    setTheme(next);
    try {
      if (next === 'auto') window.localStorage.removeItem(THEME_KEY);
      else window.localStorage.setItem(THEME_KEY, next === 'light' ? 'paper' : next);
    } catch { /* private window: this visit only */ }
  }
  const toggleControls = () => setImmersive((on) => !on);
  // G-15c c2: listening for hifz. Each ayah N times, a range on a loop, a speed; pages turn by themselves.
  const [repeat, setRepeat] = useState(1);
  const [speed, setSpeed] = useState(1);
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  const plays = useRef(0);
  const playNextPage = useRef(false);
  const [verseStart, setVerseStart] = useState(0);
  const [activeAyah, setActiveAyah] = useState<string | null>(null);
  const [activeWord, setActiveWord] = useState<number | null>(null);
  const [openAyah, setOpenAyah] = useState<{ key: string; page: number; arabic: string } | null>(null);
  const [languageError, setLanguageError] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [linking, setLinking] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error' | 'changed'>('idle');
  const previousTurns = useRef(new Map<number, number>());
  const facingViewport = useFacingPages();
  const player = useRef<HTMLAudioElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  const page = mushafPageAt(initialPage, offset);
  const maxPages = browsing ? 605 - initialPage : 604 - start.today_pages;
  const facing = facingPage(page, offset + 1 < maxPages, facingViewport && settings.mode === 'mushaf');
  const face = facing?.page ?? null;
  // An even page's spread starts with the page before it: shown on the right, not counted again.
  const faceBefore = facing?.before ?? false;
  const reciters = useQuery(recitersQuery(load));
  const reciter = reciters.data?.find((item) => item.id === settings.reciter) ?? reciters.data?.[0];
  const reciterId = reciter?.id;
  const visible = settings.mode !== 'mushaf'
    ? Array.from({ length: offset - verseStart + 1 }, (_, index) => mushafPageAt(initialPage, verseStart + index))
    : [page];
  const queryClient = useQueryClient();
  const source = load === readerContent ? 'member' : 'preview';
  // G-15d: a page whose recitation is already loaded has its text too; don't ask for it again.
  const contentQuery = (number: number, audio?: number) => {
    const query = mushafPageQuery(load, source, number, language, audio);
    if (audio || !reciter) return query;
    const withAudio = mushafPageQuery(load, source, number, language, reciter.id).queryKey;
    return {
      ...query,
      initialData: () => queryClient.getQueryData<MushafPage>(withAudio),
      initialDataUpdatedAt: () => queryClient.getQueryState(withAudio)?.dataUpdatedAt,
    };
  };
  const pages = useQueries({ queries: visible.map((number) => contentQuery(number)) });
  const reading = pages.at(-1)!;
  const companion = useQuery({ ...contentQuery(face ?? page), enabled: face !== null });
  const following = face !== null && companion.data?.page === face ? companion.data : undefined;
  const span = following && !faceBefore ? 2 : 1;
  const shownPages = offset + span;
  // PAGES-READ: opened at their own place, a little ahead of the khatm: Done reading counts from where the khatm stopped.
  const catchUp = browsing && !initialPlace?.browse && uncounted(start.page, initialPage) > 0;
  const lastShown = initialPage + shownPages - 1;
  const counted = catchUp ? lastShown - start.page + 1 : shownPages;
  // Back to check an earlier page: their place and their count wait where they were.
  const lookingBack = offset < 0 && (!browsing || catchUp);
  const canCount = !lookingBack && (!browsing || (catchUp && counted > 0 && counted <= 604 - start.today_pages));
  const awaitFacing = face !== null && !faceBefore && companion.isPending;
  // QURAN-WALK 1: offline, a page not saved yet waits. Previous turns as always; when she's browsing, Next goes on only
  // to a page already saved (on her khatm place, Next counts pages read, so it waits for this one).
  const offline = waitsOffline(reading);
  const nextSaved = offline && browsing && shownPages < maxPages
    && queryClient.getQueryData(contentQuery(mushafPageAt(initialPage, shownPages)).queryKey) !== undefined;
  const canTurnNext = (!!reading.data && !awaitFacing && shownPages < maxPages) || nextSaved;
  useEffect(() => {
    if (!reading.data || reading.data.page !== page || lastLoadedPage.current === page) return;
    lastLoadedPage.current = page;
    setOpened(true);
    rememberBismillah(reading.data);
    const ayah = !openedTarget.current && target
      ? reading.data.verses.find((item) => item.key === target)
      : undefined;
    openedTarget.current = true;
    if (ayah) setOpenAyah({ key: ayah.key, page, arabic: ayah.text });
    if (!lookingBack) onPlace?.(page, ayah?.key);
  }, [lookingBack, onPlace, page, reading.data, target]);
  const audioReading = useQuery({ ...contentQuery(page, reciter?.id), enabled: Boolean(reciter) });
  const facingAudio = useQuery({ ...contentQuery(face ?? page, reciter?.id), enabled: face !== null && Boolean(reciter) });
  const audioVerses = reciter
    ? faceBefore
      ? [...(following && audioReading.data ? facingAudio.data?.verses ?? [] : []), ...(audioReading.data?.verses ?? [])]
      : [...(audioReading.data?.verses ?? []), ...(following && audioReading.data ? facingAudio.data?.verses ?? [] : [])]
    : faceBefore
      ? [...(following?.verses ?? []), ...(reading.data?.verses ?? [])]
      : [...(reading.data?.verses ?? []), ...(following?.verses ?? [])];
  // G-15c c2: after turning by itself, the recitation goes on from the new page once its audio has loaded.
  const firstAudioKey = audioVerses[0]?.audio ? audioVerses[0].key : null;
  useEffect(() => {
    if (!playNextPage.current || !firstAudioKey || audioReading.data?.page !== page) return;
    playNextPage.current = false;
    play(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstAudioKey, audioReading.data?.page, page]);
  useEffect(() => { if (player.current) player.current.playbackRate = speed; }, [speed]);
  const nextPage = shownPages < maxPages ? mushafPageAt(initialPage, shownPages) : null;
  const hasPage = Boolean(reading.data);
  useEffect(() => {
    if (hasPage && !awaitFacing && nextPage !== null && nextPage !== face) {
      void queryClient.prefetchQuery(mushafPageQuery(load, source, nextPage, language));
      // G-15d: and its recitation, so listening carries on to the next page without a wait.
      if (reciterId) void queryClient.prefetchQuery(mushafPageQuery(load, source, nextPage, language, reciterId));
    }
  }, [hasPage, awaitFacing, face, nextPage, queryClient, load, source, language, reciterId]);
  // G-15d: remember what was shown, so the next open can start loading it straight away.
  const shownPage = reading.data?.page;
  useEffect(() => {
    if (source !== 'member' || shownPage !== page) return;
    saveReaderHint({ page, language, reciter: reciterId ?? null, script: settings.script, mode: settings.mode });
  }, [source, shownPage, page, language, reciterId, settings.script, settings.mode]);
  // G-15 speed (#27, 15 Dec): each page's glyph font was asked for only once its text had come, so the
  // Mushaf look came 1.4 to 1.8 s after the lines, on the first page and on every turn (4G at 390 px).
  // Ask for the page's font with its text, and for the next page's once this one's is in.
  const qpcFonts = source === 'member' && settings.mode === 'mushaf' && settings.script === 'qpc'
    && typeof FontFace !== 'undefined';
  useEffect(() => {
    if (!qpcFonts) return;
    const shown = [page, ...(face === null ? [] : [face])].map((number) => qpcFont(number).catch(() => undefined));
    if (hasPage && !awaitFacing && nextPage !== null && nextPage !== face) {
      void Promise.all(shown).then(() => qpcFont(nextPage)).catch(() => undefined);
    }
  }, [qpcFonts, page, face, hasPage, awaitFacing, nextPage]);
  const locked = saveState === 'saving' || saveState === 'saved' || saveState === 'changed';

  // G-15c: the sheet's Next and Previous ayah. The page holding it is usually loaded already (this page or the
  // next one); otherwise it is fetched like any page. Only the newest press opens, if presses overlap.
  const stepRequest = useRef(0);
  async function stepAyah(key: string) {
    const at = pageForAyah(key);
    if (!at) return;
    const request = ++stepRequest.current;
    const loaded = await queryClient.fetchQuery(contentQuery(at.page)).catch(() => null);
    if (request !== stepRequest.current) return;
    setOpenAyah({ key, page: at.page, arabic: loaded?.verses.find((item) => item.key === key)?.text ?? '' });
  }

  function showAyah(key: string, page: MushafPage) {
    const verse = page.verses.find((item) => item.key === key);
    if (!verse) return;
    setOpenAyah({ key, page: page.page, arabic: verse.text });
    if (!lookingBack) onPlace?.(page.page, key);
  }

  function stop() {
    player.current?.pause();
    setActiveAyah(null);
    setActiveWord(null);
    setAudioError(false);
  }

  function turn(direction: number) {
    if (locked || (direction > 0 && !canTurnNext) || (direction < 0 && offset === minOffset)) return;
    stop();
    setRange(null);
    const next = direction > 0 ? shownPages : previousTurns.current.get(offset) ?? offset - 1;
    if (direction > 0) previousTurns.current.set(next, offset);
    if (next < verseStart) setVerseStart(next);
    setOffset(next);
  }

  function backToPlace() {
    if (locked) return;
    stop();
    setRange(null);
    setVerseStart(0);
    setOffset(0);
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
    const item = audioVerses[index];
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
    const index = audioVerses.findIndex((verse) => verse.key === activeAyah);
    const audio = player.current;
    plays.current += 1;
    if (audio && index >= 0 && plays.current < repeat) {
      audio.currentTime = 0;
      setActiveWord(null);
      void audio.play().catch(() => undefined);
      return;
    }
    if (range && index === range.to) return play(range.from);
    if (index >= 0 && index + 1 < audioVerses.length) return play(index + 1);
    if (!range && index >= 0 && canTurnNext && !locked) {
      playNextPage.current = true;
      turn(1);
      return;
    }
    stop();
  }

  async function finish() {
    if (!canCount || !reading.data || locked || offset >= maxPages) return;
    setSaveState('saving');
    try {
      await onSave(start, session, counted);
      onPlace?.(mushafPageAt(start.page, counted));
      stop();
      setSaveState('saved');
    } catch (error) {
      const changed = (error as { message?: string })?.message === 'quran_progress_changed';
      setSaveState(changed ? 'changed' : 'error');
    }
  }

  const sharedJuz = reading.data && following?.juz === reading.data.juz;
  const content = following
    ? 'Pages ' + Math.min(page, following.page) + '–' + Math.max(page, following.page) + ' of 604' + (sharedJuz ? ' · Juz ' + following.juz : '')
    : 'Page ' + page + (reading.data ? ' of 604 · Juz ' + reading.data.juz : ' of 604');
  function printedPage(data: MushafPage) {
    return <section aria-label={'Mushaf page ' + data.page} key={data.page} className={s.printedPage}>
      {face !== null && <p className={s.printedNumber}>{data.page}</p>}
      <ReaderText data={data} settings={settings} playing={activeAyah} playingWord={activeWord} preview={load !== readerContent}
        onAyah={(key) => showAyah(key, data)} onBackground={toggleControls} />
    </section>;
  }

  const firstKey = reading.data?.verses[0]?.key;
  const placeLine = (firstKey ? surahName(firstKey) + ' · ' : '') + (reading.data ? 'Juz ' + reading.data.juz + ' · ' : '') + 'Page ' + page;
  const pageBookmarked = Boolean(firstKey && bookmarks?.[firstKey]);
  return <>
    {!immersive && <SubHeader title="Mushaf" subline={following ? content : placeLine} backTo={backTo}
      action={indexTo ? { label: 'Index', onClick: () => navigate(indexTo) } : undefined}
      iconAction={{ label: 'Reading settings', icon: <GearIcon />, onClick: () => setSettingsOpen(true) }} />}
    <div className={s.reader} data-facing={face !== null || undefined} data-theme={theme} data-immersive={immersive || undefined}>
      {immersive && <div className={s.topLine}>
        <span>{placeLine}</span>
        <button type="button" className={s.controlsToggle} aria-pressed={immersive} onClick={toggleControls}>
          Show controls
        </button>
      </div>}

      {reading.isPending && !opened && <ReaderOpening label={offline ? OFFLINE_PAGE : 'Loading page…'} />}
      {reading.isPending && opened && offline && <p className={s.offlinePage} role="status">{OFFLINE_PAGE}</p>}
      {reading.isPending && opened && <div className={s.pagePlaceholder} role={offline ? undefined : 'status'}>
        {!offline && <span className={s.assistive}>Loading page…</span>}
        {Array.from({ length: 15 }, (_, index) => <span key={index} aria-hidden="true" />)}
      </div>}
      {reading.isError && <PageProblem read={reading} logTo="/grow/quran" />}
      {settings.mode === 'mushaf' && reading.data && (
        <div className={s.swipe} data-reading-paper="" data-spread={face !== null || undefined}
          onPointerDown={(event) => {
            if (event.pointerType === 'touch' && event.isPrimary) {
              swipe.current = { x: event.clientX, y: event.clientY };
              event.currentTarget.setPointerCapture(event.pointerId);
            }
          }} onPointerUp={finishSwipe} onPointerCancel={() => { swipe.current = null; }}>
          {faceBefore && following && printedPage(following)}
          {printedPage(reading.data)}
          {following && !faceBefore ? printedPage(following) : awaitFacing ? <div role="status"><Skeleton width="100%" height={480} /><span className={s.assistive}>Loading the facing page</span></div>
            : face !== null && companion.isError ? <div role="status">
              <p>{companion.error instanceof ReaderPageUnavailable ? 'The facing page isn’t available on the test server.' : 'Couldn’t open the facing page.'}</p>
              {!(companion.error instanceof ReaderPageUnavailable) &&
                <Button variant="secondary" onClick={() => void companion.refetch()}>Try again</Button>}
            </div> : null}
        </div>
      )}
      {settings.mode !== 'mushaf' && pages.map((result) => result.data && <section key={result.data.page} className={s.readingPage} data-reading-paper="">
        <h2 className={s.pageMarker}>Page {result.data.page}</h2>
        <ReaderText data={result.data} settings={{ ...settings, show_translation: settings.show_translation && language !== 'ar' }} playing={activeAyah} preview={load !== readerContent}
          onAyah={(key) => showAyah(key, result.data!)} onBackground={toggleControls} />
      </section>)}
      {/* #99 follow-up 1: the page first under the header; turning pages below it. */}
      {/* UI audit finding 9: a Mushaf turns forward to the left. Next is on the left, Previous on the
          right, and a swipe to the right turns forward. */}
      {settings.mode === 'mushaf' && <PageTurn page={page} label="Mushaf pages"
        onNext={canTurnNext && !locked ? () => turn(1) : null} onPrevious={offset !== minOffset && !locked ? () => turn(-1) : null} />}
      {settings.mode !== 'mushaf' && <div className={s.continue}>
        <Button variant="secondary" disabled={!canTurnNext || locked}
          onClick={() => turn(1)}>Continue to next page</Button>
      </div>}

      {/* Finding 24: Play stays by the page; when there's nothing to play it says why instead. */}
      {/* G-15c: hidden, not removed, while reading, so the recitation keeps playing. */}
      <section className={s.audio} aria-label="Recitation" hidden={immersive}>
        {audioVerses[0]?.audio ? (<>
          <button type="button" className={s.play} aria-label={activeAyah ? 'Stop recitation' : 'Play recitation'} onClick={() => {
            if (activeAyah) { playNextPage.current = false; stop(); }
            else { setAudioError(false); play(range?.from ?? 0); }
          }}>
            {activeAyah
              ? <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
              : <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 001.5.86l10.5-6.5a1 1 0 000-1.72L9.5 4.64A1 1 0 008 5.5z" /></svg>}
          </button>
          <span className={s.nowPlaying}>
            <button type="button" className={s.reciter} onClick={() => setSettingsOpen(true)} aria-label={'Reciter: ' + (reciter?.name ?? '') + '. Change in Reading settings'}>
              {reciter?.name}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
            </button>
            <span className={s.nowWhat}>{activeAyah ? 'Ayah ' + activeAyah : firstKey ? surahName(firstKey) : ''}</span>
          </span>
        </>) : reciters.isError || reciter
          ? <p className={s.audioNote}>{reciters.isError ? 'Recitation is unavailable right now.' : 'There’s no recitation for this page yet.'}</p>
          : <Row title="Choose a reciter" subline="To listen as you read" onClick={() => setSettingsOpen(true)} />}
        <audio ref={player} preload="none" onError={() => { setActiveAyah(null); setActiveWord(null); setAudioError(true); }}
          onTimeUpdate={(event) => {
            // #99 follow-up 2: the word being recited, from the verse's segment timings.
            const verse = audioVerses.find((item) => item.key === activeAyah);
            const word = wordAt(verse?.segments, event.currentTarget.currentTime * 1000);
            if (word !== activeWord) setActiveWord(word);
          }}
          onEnded={ended} />
      </section>
      {audioError && <p role="status">This recitation couldn’t play. Try again or choose another reciter.</p>}
      {settingsOpen && <Sheet title="Reading settings" closeLabel="Done" onClose={() => setSettingsOpen(false)}>
        <div className={s.sheetStack}>
          <SegmentedControl label="Reading mode" value={settings.mode}
            options={[{ id: 'mushaf', name: 'Page by page' }, { id: 'verse', name: 'Verse by verse' }, { id: 'translation', name: 'Translation only' }]}
            onChange={(mode) => { if (!savingSettings && !locked && mode !== settings.mode) void updateSettings({ mode }); }} />
          <Field label="Reciter">
          {(id) => <select id={id} value={reciter?.id ?? ''} disabled={!reciters.data?.length || savingSettings || locked}
            onChange={(event) => void updateSettings({ reciter: Number(event.target.value) })}>
            {!reciter && <option value="">Choose a reciter</option>}
            {reciters.data?.map((item) => <option key={item.id} value={item.id}>
              {item.name}{item.style ? ' · ' + item.style : ''}
            </option>)}
          </select>}
        </Field>
          {/* G-15c c2: listening for hifz. */}
          <Field label="Repeat each ayah">
            {(id) => <select id={id} value={repeat} onChange={(event) => setRepeat(Number(event.target.value))}>
              {[1, 2, 3, 5, 10].map((n) => <option key={n} value={n}>{n === 1 ? 'Once' : n + ' times'}</option>)}
            </select>}
          </Field>
          <Field label="Repeat ayat from" hint="Loops until you stop.">
            {(id) => <select id={id} value={range?.from ?? ''} disabled={!audioVerses.length}
              onChange={(event) => {
                const from = event.target.value === '' ? null : Number(event.target.value);
                setRange(from === null ? null : { from, to: Math.max(from, range?.to ?? from) });
              }}>
              <option value="">No range</option>
              {audioVerses.map((verse, index) => <option key={verse.key} value={index}>{verse.key}</option>)}
            </select>}
          </Field>
          {range && <Field label="Repeat ayat to">
            {(id) => <select id={id} value={range.to} onChange={(event) => setRange({ from: range.from, to: Number(event.target.value) })}>
              {audioVerses.map((verse, index) => index >= range.from &&
                <option key={verse.key} value={index}>{verse.key}</option>)}
            </select>}
          </Field>}
          <Field label="Speed">
            {(id) => <select id={id} value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
              {[0.75, 1, 1.25, 1.5].map((n) => <option key={n} value={n}>{n === 1 ? 'Normal' : n + '×'}</option>)}
            </select>}
          </Field>
          <Field label="Theme" help="Match the app gives you a dark page when the app is dark. This phone remembers it.">
            {(id) => <select id={id} value={chosenTheme} onChange={(event) => chooseTheme(event.target.value as ReaderTheme)}>
              <option value="auto">Match the app</option>
              <option value="light">Light</option>
              <option value="sepia">Sepia</option>
              <option value="dark">Dark</option>
            </select>}
          </Field>
          <ReaderSettings value={settings} disabled={savingSettings || locked} onChange={(patch) => void updateSettings(patch)}>
        {onLanguage && <Field label="Translation language">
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
        </div>
      </Sheet>}
      {settingsError && <p role="alert">Couldn’t save your reading settings. Please try again.</p>}


      {openAyah && <AyahSheet ayah={openAyah.key} arabic={openAyah.arabic} language={language} load={load}
        saved={savedAyahs.includes(openAyah.key)}
        onSave={async () => { await onSaveAyah?.(openAyah.key, openAyah.page); }}
        bookmarked={Boolean(bookmarks?.[openAyah.key])}
        onBookmark={onBookmark && ((saved) => onBookmark(openAyah.key, openAyah.page, saved))}
        previous={neighbourAyah(openAyah.key, -1)} next={neighbourAyah(openAyah.key, 1)}
        onStep={(key) => void stepAyah(key)} cardName={cardName} hideCard={hideCard}
        onClose={() => { stepRequest.current++; setOpenAyah(null); }} />}

      {!immersive && <nav className={s.tools} aria-label="Reader tools">
        {onBookmark && firstKey && reading.data && <button type="button" className={s.tool} aria-pressed={pageBookmarked}
          onClick={() => void onBookmark(firstKey, page, !pageBookmarked)}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill={pageBookmarked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z" /></svg>
          {pageBookmarked ? 'Bookmarked' : 'Bookmark'}
        </button>}
        <button type="button" className={s.tool} disabled={savingSettings || locked}
          onClick={() => void updateSettings(settings.mode === 'mushaf' ? { mode: 'verse', show_translation: true } : { mode: 'mushaf' })}>
          {settings.mode === 'mushaf'
            ? <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h8M8 3v2M10 5c-1 4-3.5 7-6 8.5M6 9c1.2 2 3 3.6 5 4.5M13 21l4-10 4 10M14.5 17.5h5" /></svg>
            : <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14" /></svg>}
          {settings.mode === 'mushaf' ? 'Translation' : 'Mushaf page'}
        </button>
        {memoriseTo && reading.data && <Link className={s.tool} to={memorisePath(memoriseTo, null, page, 'reader')}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4a3 3 0 00-3 3 3 3 0 00-2 5 3 3 0 002 5 3 3 0 006 1V5a3 3 0 00-3-1zM15 4a3 3 0 013 3 3 3 0 012 5 3 3 0 01-2 5 3 3 0 01-6 1" /></svg>
          Memorise
        </Link>}
        <button type="button" className={s.tool} onClick={toggleControls}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" /></svg>
          Full page
        </button>
      </nav>}
      <div className={s.footer} hidden={immersive}>
        {focusTo && !locked && <ButtonLink variant="secondary" to={focusTo}>Start focus session</ButtonLink>}
        {lookingBack ? <Button variant="secondary" block disabled={locked} onClick={backToPlace}>Back to page {initialPage}</Button>
          : browsing && initialPlace && !canCount ? page !== start.page && <Row title={'Resume at page ' + start.page} to={initialPlace.trackedTo} />
          // N-71: nothing was read on a page that didn't load.
          : reading.isError && !reading.data ? null : saveState === 'saved' ? <>
          <p role="status">Reading saved.</p>
          <TextLink to={backTo}>Back</TextLink>
        </> : <>
          <Button block disabled={locked || linking || !reading.data || offset >= maxPages} onClick={() => void finish()}>
            {saveState === 'saving' ? 'Saving…' : 'Done reading · log ' + counted + ' ' + (counted === 1 ? 'page' : 'pages')}
          </Button>
          {catchUp && <p className={s.catchUp}>{pagesWords(start.page, lastShown)}, from where your khatm stopped</p>}
          {maxPages === 0 && <p role="status">You’ve already logged 604 pages today.</p>}
          {saveState === 'error' && <p role="alert">Couldn’t save your reading. Please try again.</p>}
          {saveState === 'changed' && <>
            <p role="alert">Your reading progress changed. Reopen the reader at your saved page.</p>
            <Button variant="secondary" onClick={onReload}>Reopen reader</Button>
          </>}
        </>}
      </div>
    </div>
  </>;
}

export function Component() {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const cache = useQueryClient();
  const [parameters] = useSearchParams();
  // Following someone's recitation: Back is that check, and this reader's own place stays where it was.
  const checking = parameters.get('from') === 'check';
  const circle = parameters.get('circle');
  const backTo = checking ? '/grow/quran/check' + (circle ? '?circle=' + encodeURIComponent(circle) : '')
    : parameters.get('from') === 'today' ? '/today' : '/grow/quran';
  const cardName = useProfile(user ?? null).data?.first_name;
  const worshipHidden = useMyShareCards(space, user).worship_hidden;
  const [version, setVersion] = useState(0);
  const browsePage = readerPage(parameters.get('page')) ?? undefined;
  const chosenAyah = pageForAyah(parameters.get('ayah') ?? '');
  const target = chosenAyah?.page === browsePage ? chosenAyah?.ayah : undefined;
  const from = parameters.get('from') === 'today' ? '?from=today' : '';
  const key = ['quran-reader', space, user] as const;
  const language = useQuranLanguage(space, user);
  const saved = useRevisionAyahs(space, user);
  const place = useReaderPlace(space, user);
  const placeKey = readerPlaceKey(space, user);
  const { mutate: remember } = useMutation({
    scope: { id: 'quran-place:' + space + ':' + user },
    mutationFn: (value: { page: number; ayah?: string }) => writeQuran('save_quran_reader_place', {
      p_space: space, p_page: value.page, p_ayah: value.ayah ?? null,
    }),
    onSuccess: (_, value) => cache.setQueryData(placeKey, (current: typeof place.data) => ({
      ...(current ?? emptyReaderPlace), reader_page: value.page, reader_ayah: value.ayah ?? null,
    })),
  });
  const onPlace = useCallback((page: number, ayah?: string) => remember({ page, ayah }), [remember]);
  const fromToday = parameters.get('from') === 'today';
  const tracked = fromToday || parameters.get('track') === '1';
  const bookmark = parameters.get('bookmark');
  const bookmarkPage = bookmark ? place.data?.reader_bookmarks[bookmark] : undefined;
  const requested = browsePage ? { page: browsePage, ayah: target, browse: true }
    : bookmarkPage !== undefined && bookmark ? { page: bookmarkPage, ayah: bookmark }
    : !tracked ? { page: place.data?.reader_page ?? undefined, ayah: place.data?.reader_ayah ?? undefined } : undefined;
  const reader = useQuery({
    queryKey: key, enabled: Boolean(user),
    queryFn: async () => await writeQuran('my_quran_reader', { p_space: space }) as ReaderProgress,
    retry: false,
  });

  if (!reader.data || (!tracked && !browsePage && place.isPending)) return <>
    <SubHeader title="Mushaf" backTo={backTo} />
    <div className={s.reader}>{notLoaded(reader)
      ? <LoadError what="your reader" reads={[reader]} />
      : <ReaderOpening label="Loading your reader" />}</div>
  </>;

  return <MushafReader key={space + ':' + user + ':' + version + ':' + tracked + ':' + bookmark + ':' + browsePage + ':' + target} data={reader.data} backTo={browsePage && !checking ? '/grow/quran/find' + from : backTo}
    indexTo={'/grow/quran/find' + from}
    resume={{ ...requested, trackedTo: '/grow/quran/read?track=1' + (fromToday ? '&from=today' : '') }}
    cardName={cardName} hideCard={worshipHidden} onPlace={checking ? undefined : onPlace} bookmarks={place.data?.reader_bookmarks}
    onBookmark={async (ayah, page, value) => {
      await writeQuran('set_quran_reader_bookmark', { p_space: space, p_page: page, p_ayah: ayah, p_saved: value });
      await cache.invalidateQueries({ queryKey: placeKey });
    }}
    memoriseTo="/grow/quran/memorise"
    focusTo={'/grow/quran/focus' + (parameters.get('from') === 'today' ? '?from=today' : '')}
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
        cache.invalidateQueries({ queryKey: readingWeeksKey(space, user) }),
        ...(user ? [cache.invalidateQueries({ queryKey: myDayKey(space, user) })] : []),
      ]);
    }} />;
}
