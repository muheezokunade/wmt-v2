import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate, useMatch, useNavigate, useParams } from 'react-router-dom';
import { useSpace } from '../../app/space';
import { Button, ButtonLink, LoadError, SubHeader, TextLink } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import {
  ayatIn, focusNightEnabled, goWords, hourWords, listInWords, isFinished, nextAyah, nextReading, notTickedWords, readCount, readingName, useFocusNight,
  useMarkFocusReading, useSetFocusNight, type FocusNight as Night, type FocusReading,
} from '../../lib/focusNight';
import { notLoaded } from '../../lib/loaded';
import { writeQuran } from '../../lib/quran';
import { useQuranLanguage } from '../../lib/quranAyah';
import { ayahAtOrdinal } from '../../lib/quranFocusMetadata';
import { pageForAyah } from '../../lib/quranIndex';
import { defaultReaderSettings, readerContent, type MushafPage, type ReaderProgress, type Reciter } from '../../lib/quranReader';
import { ReaderText } from './ReaderText';
import q from './Quran.module.css';
import s from './FocusNight.module.css';

/**
 * FOCUS-NIGHT (Focus part 1; Reviewer, #830 25 Dec 17:46 and 26 Dec 15:00; pictures f9c16c6d).
 *   /grow/quran/tonight            Tonight's recitation: done (with its time), next, later; or Start, the first time
 *   /grow/quran/tonight/settings   Turn the list and Friday's Al-Kahf on or off, and the action each ticks
 *   /grow/quran/tonight/:reading   One ayah at a time, then the finish page
 *   /grow/quran/friday             Friday: Al-Kahf
 * The ayah comes from the source, as the reader shows it. Nobody types an ayah. These never move the khatm place (c434).
 */
export function Component() {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const { reading } = useParams();
  const friday = Boolean(useMatch('/grow/quran/friday'));
  const night = useFocusNight(space, user, focusNightEnabled);
  // Not open to them yet (null): the Qur'an home, as if the address weren't there.
  if (!focusNightEnabled || night.data === null) return <Navigate to="/grow/quran" replace />;
  if (!night.data) {
    return <>
      <SubHeader title={friday ? 'Friday' : 'Tonight'} backTo="/grow/quran" />
      <main className={s.page}>
        {notLoaded(night) ? <LoadError what="tonight's recitation" reads={[night]} /> : <p role="status">Loading…</p>}
      </main>
    </>;
  }
  const data = night.data;
  if (reading === 'settings') return <Settings data={data} />;
  if (reading) {
    const found = [...data.night, ...(data.kahf ? [data.kahf] : [])].find((r) => r.id === reading);
    return found ? <OneAyah key={found.id} data={data} reading={found} /> : <Navigate to="/grow/quran/tonight" replace />;
  }
  if (friday) return <Friday data={data} />;
  if (data.night.length === 0 && !data.kahf) return <FirstNight />;
  return <Tonight data={data} />;
}

const dayTitle = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
/** "9:42pm" on her phone's clock. */
const timeOf = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)).replace(/\s/g, '').toLowerCase();
const ayat = (n: number) => `${n} ${n === 1 ? 'ayah' : 'ayat'}`;
const listNames = (night: FocusReading[]) => {
  const names = night.map(readingName);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]!.replace(/^The /, 'the ')}` : names[0] ?? '';
};

function Tick({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>;
}
function Play() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>;
}
/** The licensed photo for each reading (public/img/focus/CREDITS.md), under the 60% to 0% shade; the evening sky if none. */
export type FocusPhoto = 'moon' | 'cave' | 'grass' | 'crescent' | 'sun';
export function Photo({ title, line, photo }: { title: string; line: string; photo?: FocusPhoto }) {
  return (
    <div className={s.photo} data-photo={photo} role="img" aria-label={`${title}. ${line}`}>
      <div className={s.photoWords}><h2>{title}</h2><p>{line}</p></div>
    </div>
  );
}

function Step({ r, index, state }: { r: FocusReading; index: number; state: 'done' | 'next' | 'later' }) {
  const total = ayatIn(r);
  const read = readCount(r);
  return (
    <li className={`${s.step} ${s[state]}`}>
      <span className={s.mark}>{state === 'done' ? <Tick /> : index + 1}</span>
      <div>
        <p className={s.name}>{readingName(r)}</p>
        {state === 'done' && <p className={s.meta}>Read at {timeOf(r.read_at!)} · {ayat(total)}</p>}
        {state === 'later' && <p className={s.meta}>Later</p>}
        {state === 'next' && <>
          <p className={s.meta}>{read > 0 ? `${read} of ${total} ayat` : ayat(total)}</p>
          {read > 0 && <div className={s.bar} role="progressbar" aria-label={readingName(r)} aria-valuemin={0} aria-valuemax={total} aria-valuenow={read}>
            <span style={{ width: `${Math.round((read / total) * 100)}%` }} />
          </div>}
          <div className={s.go}><ButtonLink to={`/grow/quran/tonight/${r.id}`}>{goWords(r)}</ButtonLink></div>
        </>}
      </div>
    </li>
  );
}

/**
 * Nothing to set up (Muheez, 2 Jan): for many it isn't one of their actions. The first Start turns tonight's list on, and
 * Al-Kahf on Fridays, with no action linked, and opens the first one.
 */
function StartNight({ variant }: { variant?: 'secondary' }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const save = useSetFocusNight(space, user);
  const [error, setError] = useState('');
  async function start() {
    setError('');
    try {
      const data = await save.mutateAsync({ night: true, kahf: true, nightAction: null, kahfAction: null });
      const first = nextReading(data.night);
      navigate(first ? `/grow/quran/tonight/${first.id}` : '/grow/quran/tonight');
    } catch {
      setError('We couldn’t open it. Check your connection and try again.');
    }
  }
  return <>
    <Button {...(variant ? { variant } : {})} disabled={save.isPending} onClick={() => void start()}>{save.isPending ? 'Opening…' : 'Start Al-Mulk'}</Button>
    {error && <p className={s.error} role="alert">{error}</p>}
  </>;
}

/** Tonight opened by its address, before the first Start. */
export function FirstNight() {
  return <>
    <SubHeader title="Tonight" subline="Before you sleep" backTo="/grow/quran" />
    <main className={s.page}>
      <Photo photo="moon" title="Before you sleep" line="Al-Mulk, As-Sajdah and the last two ayat of Al-Baqarah, one ayah at a time" />
      <div className={s.wide}><StartNight /></div>
      <p className={s.note}>Your khatm place stays where it is: these don&apos;t move it.</p>
    </main>
  </>;
}

export function Tonight({ data }: { data: Night }) {
  const next = nextReading(data.night);
  const pages = data.night.reduce((n, r) => n + r.pages, 0);
  const all = data.night.length > 0 && !next;
  return <>
    <SubHeader title="Tonight" subline={dayTitle(data.day)} backTo="/grow/quran" />
    <main className={s.page}>
      {data.night.length > 0 && <>
        <Photo photo="moon" title="Before you sleep" line={`${listInWords(data.night)}, about ${pages} pages`} />
        <p className={s.label}>Tonight&apos;s recitation</p>
        <section className={s.card} aria-label="Tonight's recitation">
          <ol className={s.timeline}>
            {data.night.map((r, i) => <Step key={r.id} r={r} index={i} state={isFinished(r) ? 'done' : r === next ? 'next' : 'later'} />)}
          </ol>
        </section>
        {all && data.night_ticked && data.night_action_title && <div className={s.ticked} role="status"><Tick /> Ticked on Today: {data.night_action_title}</div>}
      </>}
      {data.friday && data.kahf && <ButtonLink variant="secondary" to="/grow/quran/friday">Today is Friday: Al-Kahf</ButtonLink>}
      <p className={s.note}>Your khatm place stays where it is: these don&apos;t move it.</p>
      <TextLink to="/grow/quran/tonight/settings">{data.night_action ? <>Change tonight&apos;s recitation</> : 'Tick one of your actions with it, or turn it off'}</TextLink>
    </main>
  </>;
}

/** The ayah and its translation exactly as the source gives them, drawn by the reader. */
function useAyahPage(space: string, user: string | undefined, key: string) {
  const language = useQuranLanguage(space, user);
  const prefs = useQuery({
    queryKey: ['quran-reader', space, user] as const, enabled: Boolean(user),
    queryFn: async () => await writeQuran('my_quran_reader', { p_space: space }) as ReaderProgress, retry: false,
  });
  const settings = prefs.data?.preferences ?? defaultReaderSettings;
  const reciters = useQuery({
    queryKey: ['quran-recitation-list'], staleTime: 3_600_000, retry: false,
    queryFn: ({ signal }) => readerContent<Reciter[]>('/v1/reciters', signal),
  });
  const reciter = reciters.data?.find((r) => r.id === settings.reciter) ?? reciters.data?.[0];
  const page = pageForAyah(key)?.page ?? 1;
  const lang = language.data ?? 'en';
  const content = useQuery({
    queryKey: ['mushaf-page', page, reciter?.id, lang],
    queryFn: ({ signal }) => readerContent<MushafPage>('/v1/mushaf/' + page + '?lang=' + lang + (reciter ? '&reciter=' + reciter.id : ''), signal),
    enabled: !reciters.isPending, staleTime: 3_600_000, retry: false,
  });
  return { content, settings };
}

export function OneAyah({ data, reading }: { data: Night; reading: FocusReading }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const mark = useMarkFocusReading(space, user);
  const [at, setAt] = useState(() => (isFinished(reading) ? reading.from : nextAyah(reading)));
  const [finished, setFinished] = useState(isFinished(reading));
  const [error, setError] = useState('');
  const audio = useRef<HTMLAudioElement>(null);
  const ayah = ayahAtOrdinal(at)!;
  const { content, settings } = useAyahPage(space, user, ayah.key);
  const verse = content.data?.verses.find((v) => v.key === ayah.key);
  const total = ayatIn(reading);
  const index = at - reading.from + 1;
  const name = readingName(reading);
  const whole = ayah.verse - index === 0 && total === ayah.total;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [finished]);

  async function next() {
    setError('');
    try {
      const after = await mark.mutateAsync({ reading: reading.id, upto: at });
      if (at >= reading.to) setFinished(true);
      else setAt(at + 1);
      void after;
    } catch (e) {
      // c538 5: Al-Kahf opened on another day (an old tab, or past midnight): Friday's page says when it's next.
      if (e instanceof Error && e.message.includes('not_today')) { navigate('/grow/quran/friday', { replace: true }); return; }
      setError('We couldn’t save where you are. Check your connection and try again.');
    }
  }

  /** As in the Mushaf: a swipe to the right goes on, to the left goes back. The last ayah is finished with its button. */
  const swipe = useRef<{ x: number; y: number } | null>(null);
  function swiped(event: PointerEvent) {
    const from = swipe.current;
    swipe.current = null;
    if (!from) return;
    const x = event.clientX - from.x;
    if (Math.abs(x) < 55 || Math.abs(x) <= 1.6 * Math.abs(event.clientY - from.y)) return;
    if (x < 0) { if (at > reading.from) setAt(at - 1); } else if (at < reading.to && verse && !mark.isPending) void next();
  }

  if (finished) {
    const now = [...data.night, ...(data.kahf ? [data.kahf] : [])].find((r) => r.id === reading.id) ?? reading;
    const following = reading.kind === 'night' ? nextReading(data.night) : null;
    const allNight = reading.kind === 'night' && !following;
    const ticked = reading.kind === 'kahf' ? (data.kahf_ticked ? data.kahf_action_title : null) : (data.night_ticked ? data.night_action_title : null);
    return <>
      <SubHeader title={reading.kind === 'kahf' ? 'Friday' : 'Tonight'} subline={dayTitle(data.day)} backTo={reading.kind === 'kahf' ? '/grow/quran/friday' : '/grow/quran/tonight'} />
      <main className={s.page}>
        <section className={s.finish} aria-labelledby="finished-h">
          <span className={s.finishMark}><Tick size={30} /></span>
          <h2 id="finished-h" tabIndex={-1} ref={heading}>{allNight ? 'Tonight’s recitation, finished' : `${name}, finished`}</h2>
          <p>{allNight ? `${listNames(data.night)} · ${now.read_at ? timeOf(now.read_at) : ''}` : now.read_at ? `Read at ${timeOf(now.read_at)}` : ''}</p>
        </section>
        {(allNight || reading.kind === 'kahf') && ticked && <div className={s.ticked} role="status"><Tick /> Ticked on Today: {ticked}</div>}
        {(allNight || reading.kind === 'kahf') && !ticked && (reading.kind === 'kahf' ? data.kahf_action : data.night_action) && notTickedWords(data) && (
          <p className={s.notTicked} role="status">{notTickedWords(data)}</p>
        )}
        <div className={s.wide}>
          {following
            ? <Button onClick={() => navigate(`/grow/quran/tonight/${following.id}`)}>Next: {readingName(following).replace(/^The /, 'the ')}</Button>
            : <ButtonLink variant="secondary" to="/grow/quran">Back to the Qur&apos;an</ButtonLink>}
        </div>
      </main>
    </>;
  }

  return <>
    <SubHeader title={name} subline={whole ? `Ayah ${ayah.verse} of ${total}` : `Ayah ${ayah.verse} · ${index} of ${total}`}
      backTo={reading.kind === 'kahf' ? '/grow/quran/friday' : '/grow/quran/tonight'} />
    <main className={s.page}>
      <h2 className={s.srOnly} tabIndex={-1} ref={heading}>{name}, ayah {ayah.verse}</h2>
      <div className={s.bar} role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={total} aria-valuenow={index - 1}>
        <span style={{ width: `${Math.round(((index - 1) / total) * 100)}%` }} />
      </div>
      <section className={s.ayahBox} aria-label={`${ayah.name}, ayah ${ayah.verse}`} aria-busy={!verse}
        onPointerDown={(event) => { if (event.pointerType === 'touch' && event.isPrimary) swipe.current = { x: event.clientX, y: event.clientY }; }}
        onPointerUp={swiped} onPointerCancel={() => { swipe.current = null; }}>
        {verse && content.data
          ? <ReaderText data={{ ...content.data, verses: [verse] }} settings={{ ...settings, mode: 'verse', show_translation: true }} playing={null} />
          : notLoaded(content) ? <LoadError what="this ayah" reads={[content]} /> : <p className={s.source} role="status">Loading the ayah…</p>}
      </section>
      <div className={s.row2}>
        <button type="button" className={s.soft} disabled={!verse?.audio}
          onClick={() => { const a = audio.current; if (a) { a.currentTime = 0; void a.play().catch(() => setError('Couldn’t play this recitation. Try again.')); } }}>
          <Play /> Listen
        </button>
        <button type="button" className={s.soft} disabled={at <= reading.from} onClick={() => setAt(at - 1)}>Previous</button>
      </div>
      {verse?.audio && <audio ref={audio} preload="none" src={verse.audio} />}
      <div className={s.wide}>
        <Button disabled={!verse || mark.isPending} onClick={() => void next()}>{at >= reading.to ? `Finish ${name.replace(/^The /, 'the ')}` : 'Next ayah'}</Button>
      </div>
      {error && <p className={s.error} role="alert">{error}</p>}
    </main>
  </>;
}

export function Friday({ data }: { data: Night }) {
  const kahf = data.kahf;
  return <>
    <SubHeader title="Friday" subline={dayTitle(data.day)} backTo="/grow/quran" />
    <main className={s.page}>
      {kahf ? <>
        <Photo photo="cave" title="Al-Kahf" line={`${ayat(ayatIn(kahf))}, about ${kahf.pages} pages`} />
        {data.friday ? <span className={s.capsule}>Today is Friday</span> : <p className={s.note}>Al-Kahf is read on Fridays.</p>}
        {data.friday && <section className={s.card} aria-label="Al-Kahf">
          <ol className={s.timeline}>
            {isFinished(kahf) || kahf.upto === null ? <Step r={kahf} index={0} state={isFinished(kahf) ? 'done' : 'next'} /> : <KahfSoFar kahf={kahf} />}
          </ol>
        </section>}
        {isFinished(kahf) && data.kahf_ticked && data.kahf_action_title && <div className={s.ticked} role="status"><Tick /> Ticked on Today: {data.kahf_action_title}</div>}
        <p className={s.note}>Al-Kahf doesn&apos;t move your khatm place{data.kahf_action ? ', and it ticks your Friday action when you finish' : ''}.</p>
      </> : <>
        <p className={s.note}>Al-Kahf on Fridays isn&apos;t on.</p>
        <TextLink to="/grow/quran/tonight/settings">Turn it on</TextLink>
      </>}
    </main>
  </>;
}

/** Friday, part read: "Ayat 1 to 45, read at 6:20am", then "Ayat 46 to 110" with where to continue. */
function KahfSoFar({ kahf }: { kahf: FocusReading }) {
  const upto = ayahAtOrdinal(kahf.upto!)!.verse;
  const total = ayatIn(kahf);
  const read = readCount(kahf);
  return <>
    <li className={`${s.step} ${s.done}`}>
      <span className={s.mark}><Tick /></span>
      <div><p className={s.name}>Ayat 1 to {upto}</p>{kahf.marked_at && <p className={s.meta}>Read at {timeOf(kahf.marked_at)}</p>}</div>
    </li>
    <li className={`${s.step} ${s.next}`}>
      <span className={s.mark}>2</span>
      <div>
        <p className={s.name}>Ayat {upto + 1} to {total}</p>
        <p className={s.meta}>{read} of {total} ayat read</p>
        <div className={s.bar} role="progressbar" aria-label="Al-Kahf" aria-valuemin={0} aria-valuemax={total} aria-valuenow={read}><span style={{ width: `${Math.round((read / total) * 100)}%` }} /></div>
        <div className={s.go}><ButtonLink to={`/grow/quran/tonight/${kahf.id}`}>{goWords(kahf)}</ButtonLink></div>
      </div>
    </li>
  </>;
}

/** Turn them on or off, and choose the action each ticks: one of her own, or none. */
export function Settings({ data }: { data: Night }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const save = useSetFocusNight(space, user);
  const [error, setError] = useState('');
  /** Nothing is on: both are offered, as Start would turn them on. */
  const none = data.night.length === 0 && !data.kahf;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const night = form.get('night') === 'on';
    const kahf = form.get('kahf') === 'on';
    setError('');
    try {
      await save.mutateAsync({
        night, kahf,
        nightAction: String(form.get('night_action') ?? '') || null, kahfAction: String(form.get('kahf_action') ?? '') || null,
      });
      navigate(night || kahf ? '/grow/quran/tonight' : '/grow/quran', { replace: true });
    } catch {
      setError('We couldn’t save this. Check your connection and try again.');
    }
  }
  const options = data.actions.map((a) => <option key={a.series} value={a.series}>{a.title}</option>);
  return <>
    <SubHeader title="Tonight" subline="Change" backTo="/grow/quran/tonight" />
    <main className={s.page}>
      <form className={s.card} onSubmit={(event) => void submit(event)}>
        <label className={s.check}>
          <input type="checkbox" name="night" defaultChecked={none || data.night.length > 0} />
          <span><b>Tonight&apos;s recitation</b><br />Al-Mulk, As-Sajdah and the last two ayat of Al-Baqarah, every night</span>
        </label>
        {options.length > 0 && <label className={s.field}>
          <span>Is it one of your actions? Tick it when the list is read</span>
          <select name="night_action" defaultValue={data.night_action ?? ''}>
            <option value="">No, it isn’t</option>{options}
          </select>
        </label>}
        <label className={s.check}>
          <input type="checkbox" name="kahf" defaultChecked={none || Boolean(data.kahf)} />
          <span><b>Al-Kahf on Fridays</b><br />110 ayat, read through the day</span>
        </label>
        {options.length > 0 && <label className={s.field}>
          <span>Is it one of your actions? Tick it when Al-Kahf is read</span>
          <select name="kahf_action" defaultValue={data.kahf_action ?? ''}>
            <option value="">No, it isn’t</option>{options}
          </select>
        </label>}
        {options.length > 0 && <p className={s.note}>To tick today&apos;s action, finish before {hourWords(data.closes_at)}.</p>}
        <p className={s.note}>Neither moves your khatm place.</p>
        <div className={s.wide}><Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button></div>
        {error && <p className={s.error} role="alert">{error}</p>}
      </form>
    </main>
  </>;
}

/** The way in, on the Qur'an home under the khatm: tonight's list, and on a Friday Al-Kahf. */
export function FocusNightOnHome({ space, user }: { space: string; user: string | undefined }) {
  const night = useFocusNight(space, user, focusNightEnabled);
  if (!focusNightEnabled || !night.data) return null;
  const data = night.data;
  const next = nextReading(data.night);
  const read = data.night.filter(isFinished).length;
  if (data.night.length === 0 && !data.kahf) {
    return (
      <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-tonight">
        <div className={s.homeHead}><h2 id="home-tonight">Tonight</h2></div>
        <p className={s.meta}>Al-Mulk, As-Sajdah and the last two ayat of Al-Baqarah, one ayah at a time.</p>
        <div className={s.go}><StartNight variant="secondary" /></div>
      </section>
    );
  }
  const kahf = data.kahf;
  return <>
    {data.friday && kahf && (
      <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-kahf">
        <div className={s.homeHead}><h2 id="home-kahf">Al-Kahf</h2><span className={s.capsule}>Today is Friday</span></div>
        <p className={s.meta}>{readCount(kahf)} of {ayatIn(kahf)} ayat · about {kahf.pages} pages</p>
        <div className={s.bar} aria-hidden="true"><span style={{ width: `${Math.round((readCount(kahf) / ayatIn(kahf)) * 100)}%` }} /></div>
        <div className={s.go}>{isFinished(kahf)
          ? <ButtonLink variant="secondary" to="/grow/quran/friday">Read at {timeOf(kahf.read_at!)}</ButtonLink>
          : <ButtonLink to={`/grow/quran/tonight/${kahf.id}`}>{goWords(kahf)}</ButtonLink>}</div>
      </section>
    )}
    {data.night.length > 0 && (
      <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-tonight">
        <div className={s.homeHead}><h2 id="home-tonight">Tonight</h2><span className={s.meta}>{read} of {data.night.length} read</span></div>
        <p className={s.meta}>{data.night.map((r, i) => (
          <span key={r.id}>{i > 0 && ' · '}{i > 0 && !isFinished(r) && r !== next ? 'then ' : ''}{i > 0 && !isFinished(r) && r !== next ? readingName(r).replace(/^The /, 'the ') : readingName(r)}
            {isFinished(r) ? <> <Tick size={12} /><span className={s.srOnly}> read</span></> : r === next ? ' next' : ''}</span>
        ))}</p>
        <div className={s.go}>
          {next
            ? <ButtonLink variant="secondary" to={`/grow/quran/tonight/${next.id}`}>{next.upto === null ? goWords(next) : `Continue at ${readingName(next)}, ayah ${ayahAtOrdinal(nextAyah(next))?.verse ?? ''}`}</ButtonLink>
            : <ButtonLink variant="secondary" to="/grow/quran/tonight">Tonight&apos;s recitation, finished</ButtonLink>}
        </div>
      </section>
    )}
  </>;
}
