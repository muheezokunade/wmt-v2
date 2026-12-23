import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, SubHeader, TextLink } from '../../components/ui';
import { countAyah, focusProgress, focusSeconds, formatFocusTime, goalLimit, loadFocusDraft, storeFocusDraft,
  type FocusDraft, type FocusGoal, type FocusMode, type FocusSession as DraftSession, type FocusSummary } from '../../lib/quranFocus';
import type { QuranLanguage } from '../../lib/quranAyah';
import { focusAyahDetails } from '../../lib/quranFocusMetadata';
import type { QuranProgress } from '../../lib/quran';
import { mushafPageAt, type MushafPage, type ReaderSettings, type Reciter, type readerContent } from '../../lib/quranReader';
import { FocusCard, type FocusActions } from './FocusCard';
import { Field } from './QuranForms';
import { FocusJournal, type FocusNote } from './FocusJournal';
import s from './Focus.module.css';

type FocusProps = {
  draftKey: string;
  start: QuranProgress;
  settings: ReaderSettings;
  language?: QuranLanguage;
  backTo: string;
  load: typeof readerContent;
  onFinish: (session: DraftSession) => Promise<FocusSummary>;
  actions: FocusActions;
  listNotes?: () => Promise<FocusNote[]>;
  preview?: boolean;
};

const units = { verses: 'Ayat', pages: 'Pages', minutes: 'Minutes' };
const verseChoices = [5, 10, 20];

function SetGoal({ goal, onStart }: { goal: FocusGoal; onStart: (goal: FocusGoal) => void }) {
  const [mode, setMode] = useState(goal.mode);
  const [target, setTarget] = useState(goal.amount);
  const [preset, setPreset] = useState(verseChoices.includes(goal.amount) ? String(goal.amount) : 'custom');
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = mode === 'verses' && preset !== 'custom' ? Number(preset) : target;
    if (Number.isInteger(amount) && amount >= 1 && amount <= goalLimit(mode)) onStart({ mode, amount });
  }

  return <form className={s.goal} onSubmit={submit}>
    <h1>Set a reading goal</h1>
    <Field label="Goal type" help="Read a number of ayat or pages, or read for a set time.">
      {(id) => <select id={id} value={mode} onChange={(event) => {
        const next = event.target.value as FocusMode;
        setMode(next);
        setTarget(next === goal.mode ? goal.amount : next === 'pages' ? 1 : 10);
      }}>
        {Object.entries(units).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>}
    </Field>
    {mode === 'verses' && <Field label="Ayah goal" help="Pick a suggested goal or enter your own.">
      {(id) => <select id={id} value={preset} onChange={(event) => setPreset(event.target.value)}>
        {verseChoices.map((amount) => <option key={amount} value={amount}>{amount} ayat</option>)}
        <option value="custom">Custom</option>
      </select>}
    </Field>}
    {(mode !== 'verses' || preset === 'custom') && <Field label={units[mode]} help="Enter a whole number.">
      {(id) => <input id={id} type="number" min={1} max={goalLimit(mode)} value={target || ''}
        onChange={(event) => setTarget(Number(event.target.value))} required />}
    </Field>}
    <Button type="submit">Start reading</Button>
  </form>;
}

export function FocusSession({ draftKey, start, settings, language = 'en', backTo, load, onFinish, actions, listNotes, preview = false }: FocusProps) {
  const [draft, setDraft] = useState(() => loadFocusDraft(draftKey));
  const [summary, setSummary] = useState<FocusSummary>();
  const [now, setNow] = useState(Date.now);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [canRestart, setCanRestart] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const inFlight = useRef(false);
  const summaryHeading = useRef<HTMLHeadingElement>(null);
  const session = draft.session;
  const sessionActive = Boolean(session && !draft.pending);
  const seconds = session ? focusSeconds(session.startedAt, now) : 0;
  const steps = session ? focusProgress(session, seconds) : 0;
  const percentage = session ? Math.min(100, Math.floor(steps * 100 / session.goal.amount)) : 0;
  const pageNumber = session?.position.page ?? start.page;
  const reciters = useQuery({
    queryKey: [preview ? 'focus-preview-reciters' : 'quran-recitation-list'],
    queryFn: ({ signal }) => load<Reciter[]>('/v1/reciters', signal),
    enabled: Boolean(session), staleTime: 3_600_000, retry: false,
  });
  const reciter = reciters.data?.find((item) => item.id === settings.reciter) ?? reciters.data?.[0];
  const page = useQuery({
    queryKey: [preview ? 'focus-preview-page' : 'mushaf-page', pageNumber, reciter?.id, language],
    queryFn: ({ signal }) => load<MushafPage>('/v1/mushaf/' + pageNumber + '?lang=' + language + (reciter ? '&reciter=' + reciter.id : ''), signal),
    enabled: Boolean(session), staleTime: 3_600_000, retry: false,
  });
  const index = session?.position.index === -1 ? (page.data?.verses.length ?? 1) - 1 : session?.position.index ?? 0;
  const verse = page.data?.verses[index];
  const ayah = verse && focusAyahDetails(verse.key);
  const lastOnPage = index === (page.data?.verses.length ?? 0) - 1;

  const saveDraft = useCallback((next: FocusDraft) => {
    setDraft(next);
    setStorageError(!storeFocusDraft(draftKey, next));
  }, [draftKey]);

  useEffect(() => {
    if (!sessionActive) return;
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('pageshow', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('pageshow', update);
    };
  }, [sessionActive]);

  const finish = useCallback(async (completed: DraftSession) => {
    if (inFlight.current) return;
    inFlight.current = true;
    saveDraft({ goal: completed.goal, session: completed, pending: completed });
    setSaving(true);
    setError('');
    setCanRestart(false);
    try {
      const result = await onFinish(completed);
      saveDraft({ goal: completed.goal });
      setSummary(result);
    } catch (cause) {
      const message = typeof cause === 'object' && cause !== null && 'message' in cause ? cause.message : null;
      const changed = message === 'quran_progress_changed' || message === 'quran_daily_limit';
      setCanRestart(changed || message === 'invalid_focus_session');
      setError(changed ? 'Your saved reading progress changed. You can start again from your saved page.'
        : message === 'invalid_focus_session' ? 'This session couldn’t be saved. Check your device time and start again.'
          : 'Couldn’t save your session. Try again.');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }, [saveDraft, onFinish]);

  const countCurrent = useCallback((reading: DraftSession) =>
    verse ? countAyah(reading, verse.key, lastOnPage) : reading, [verse, lastOnPage]);
  useEffect(() => {
    if (session?.goal.mode === 'minutes' && seconds >= session.goal.amount * 60 && verse && !draft.pending) {
      void finish(countCurrent(session));
    }
  }, [session, seconds, draft.pending, verse, finish, countCurrent]);

  useEffect(() => { if (summary) summaryHeading.current?.focus(); }, [summary]);

  function begin(goal: FocusGoal) {
    const startedAt = Date.now();
    setNow(startedAt);
    saveDraft({ goal, session: {
      id: crypto.randomUUID(), startedAt, goal, startPage: start.page, position: { page: start.page, index: 0 },
      verses: [], pages: [], fullPages: [],
    } });
  }

  const unavailable = 604 - (start.today_pages || 0);
  const pageOffset = session ? (pageNumber - session.startPage + 604) % 604 : 0;
  const atLimit = lastOnPage && pageOffset + 1 >= unavailable;

  function navigate(direction: 1 | -1) {
    if (!session || !verse || draft.pending) return;
    if (direction < 0) {
      if (index === 0 && pageNumber === session.startPage) return;
      const position = index === 0 ? { page: mushafPageAt(pageNumber, 603), index: -1 } : { page: pageNumber, index: index - 1 };
      saveDraft({ goal: session.goal, session: { ...session, position } });
      return;
    }

    const counted = countCurrent(session);
    if (focusProgress(counted, focusSeconds(session.startedAt, Date.now())) >= session.goal.amount || atLimit) {
      void finish(counted);
      return;
    }
    saveDraft({ goal: session.goal, session: {
      ...counted, position: lastOnPage ? { page: mushafPageAt(pageNumber, 1), index: 0 } : { page: pageNumber, index: index + 1 },
    } });
  }

  return <>
    <SubHeader title="Focus session" backTo={backTo} />
    <main className={s.focus}>
      {summary ? <section className={s.summary} aria-labelledby="focus-summary">
        <h1 id="focus-summary" tabIndex={-1} ref={summaryHeading}>{summary.reached ? 'Goal reached' : 'Session complete'}</h1>
        <dl>
          <div><dt>Reading time</dt><dd>{formatFocusTime(summary.seconds)}</dd></div>
          <div><dt>Ayat read</dt><dd>{summary.verses}</dd></div>
          <div><dt>Pages covered</dt><dd>{summary.pages}</dd></div>
          <div><dt>Continue your khatm at</dt><dd>Page {summary.khatm_page} of 604</dd></div>
        </dl>
        <TextLink to={backTo}>Back to reader</TextLink>
      </section> : !session ? (unavailable > 0
        ? <SetGoal goal={draft.goal} onStart={begin} /> : <p>You’ve already logged 604 pages today.</p>) : <>
        <div className={s.timer}>
          <p aria-label="Session time"><time>{formatFocusTime(seconds)}</time></p>
          <p>{Math.min(steps, session.goal.amount)}/{session.goal.amount} {units[session.goal.mode].toLowerCase()} · {percentage}%</p>
          <progress aria-label="Reading goal" value={Math.min(steps, session.goal.amount)} max={session.goal.amount} />
        </div>
        {ayah && <p>Juz {ayah.juz} · {ayah.juzLeft} ayat left<br />
          {ayah.name} {ayah.verse}/{ayah.total} · {ayah.surahLeft} ayat left</p>}
        {page.isPending && <p role="status">Loading ayah…</p>}
        {page.isError && <div role="status">We couldn’t load this page. Check your connection and try again. <Button variant="secondary"
          onClick={() => void page.refetch()}>Try again</Button></div>}
        {page.data && verse && !draft.pending && <FocusCard key={pageNumber + '/' + verse.key}
          page={page.data} verse={verse} settings={{ ...settings, show_translation: settings.show_translation && language !== 'ar' }} actions={actions} onSwipe={navigate} preview={preview} />}
        {!draft.pending && <nav className={s.nav} aria-label="Ayah navigation">
          <Button variant="secondary" disabled={!verse || (pageOffset === 0 && index === 0)} onClick={() => navigate(-1)}>
            Previous ayah
          </Button>
          <Button variant="secondary" disabled={!verse} onClick={() => navigate(1)}>Next ayah</Button>
        </nav>}
        <footer>
          <Button disabled={saving} onClick={() => void finish(draft.pending ?? countCurrent(session))}>
            {saving ? 'Saving…' : draft.pending ? 'Retry saving' : 'I’m done'}
          </Button>
          {error && <p role="alert">{error}</p>}
          {canRestart && <Button variant="secondary" onClick={() => {
            setError('');
            setCanRestart(false);
            saveDraft({ goal: draft.goal });
          }}>Start again from saved page</Button>}
          <small>Page {pageNumber} of 604</small>
          <small>{preview
            ? <a href="https://tanzil.net/docs/quran_metadata">Qur’an text and metadata from Tanzil</a>
            : <>Content from <a href="https://quran.foundation/">Quran Foundation</a>. Ayah counts from <a href="https://tanzil.net/docs/quran_metadata">Tanzil</a>.</>}
          </small>
        </footer>
      </>}
      {!session && listNotes && <FocusJournal load={listNotes} />}
      {storageError && <p role="alert">This browser couldn’t save your place. Keep this tab open until you finish.</p>}
    </main>
  </>;
}
