import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useMatch, useNavigate, useParams } from 'react-router-dom';
import { useSpace } from '../../app/space';
import { Button, ButtonLink, LoadError, SubHeader } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import {
  choiceLine, dayCapsule, dayRange, focusChallengesEnabled, longDay, nextInPart, partDone, partName, readInPart, running,
  saySalaam, startsOn, useAnswerChallenge, useLeaveChallenge, useMarkChallenge, useQuranChallenges, useStartChallenge,
  weekday, withWords, type ChallengeChoice, type ChallengeInvitation, type MyChallenge, type QuranChallenges,
} from '../../lib/focusChallenges';
import { notLoaded } from '../../lib/loaded';
import { ayahAtOrdinal } from '../../lib/quranFocusMetadata';
import { ReaderText } from './ReaderText';
import { Photo, Play, Tick, type FocusPhoto } from './FocusNight';
import { useAyahPage } from './focusAyah';
import q from './Quran.module.css';
import s from './FocusNight.module.css';
import c from './Challenges.module.css';

/**
 * FOCUS-CHALLENGES (Focus part 2; Reviewer, #830 26 Dec 15:00; pictures e119f118).
 *   /grow/quran/challenges            Choose one, then who it's with, in a sheet
 *   /grow/quran/challenges/:id        Day 4 of 7, today's part first; or an invitation; or finished
 *   /grow/quran/challenges/:id/read   Today's part, one ayah at a time, from the source as the reader shows it
 * Never a streak, never a reward word, never who hasn't read. It doesn't move the khatm place (c434).
 */
export function Component() {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const { reading } = useParams();
  const read = Boolean(useMatch('/grow/quran/challenges/:reading/read'));
  const list = useQuranChallenges(space, user, focusChallengesEnabled);
  if (!focusChallengesEnabled) return <Navigate to="/grow/quran" replace />;
  if (!list.data) {
    return <>
      <SubHeader title="Challenges" backTo="/grow/quran" />
      <main className={s.page}>
        {notLoaded(list) ? <LoadError what="your challenges" reads={[list]} /> : <p role="status">Loading…</p>}
      </main>
    </>;
  }
  const data = list.data;
  if (reading) {
    const mine = data.mine.find((m) => m.id === reading);
    const invited = data.invitations.find((i) => i.id === reading);
    if (mine && read && mine.today && !mine.finished_on && mine.day_no !== null) return <ReadPart key={mine.id} challenge={mine} />;
    if (mine) return mine.finished_on ? <Finished challenge={mine} /> : <Running challenge={mine} />;
    if (invited) return <Invitation invitation={invited} />;
    return <Navigate to="/grow/quran/challenges" replace />;
  }
  return <Choose data={data} />;
}

function Icon({ name }: { name: 'person' | 'people' | 'family' | 'salaam' | 'lock' | 'book' }) {
  const p = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  if (name === 'person') return <svg {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>;
  if (name === 'people') return <svg {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><circle cx="17" cy="9" r="3" /><path d="M16 14.2A5.5 5.5 0 0 1 22 19.5" /></svg>;
  if (name === 'family') return <svg {...p}><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /><path d="M10 20v-5h4v5" /></svg>;
  if (name === 'salaam') return <svg {...p}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>;
  if (name === 'lock') return <svg {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
  return <svg {...p}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z" /><path d="M4 5.5v16" /></svg>;
}

/** Each challenge's licensed photo (public/img/focus/CREDITS.md); a challenge an admin adds later shows the evening sky. */
const PHOTOS: Record<string, FocusPhoto> = { 'al-baqarah': 'grass', 'al-mulk-nightly': 'moon', 'juz-amma': 'crescent', 'a-page-a-day': 'sun' };

const initials = (name: string) => name.trim().slice(0, 2).toUpperCase();
function Face({ name, tone }: { name: string; tone: number }) {
  return <span className={c.face} data-tone={tone % 3 + 1} aria-hidden="true">{initials(name)}</span>;
}

const ERRORS: Record<string, string> = {
  challenge_running: 'Finish the challenge you’re reading first, or leave it.',
  no_buddy: 'You don’t have a buddy right now.',
  no_family: 'You’re not in a family right now.',
  nobody_reading: 'Nobody is reading it with you right now.',
};
const sayError = (e: unknown) => {
  const m = e instanceof Error ? e.message : '';
  const key = Object.keys(ERRORS).find((k) => m.includes(k));
  return key ? ERRORS[key]! : 'That didn’t save. Check your connection and try again.';
};

export function Choose({ data, open = null, openWith }: { data: QuranChallenges; open?: string | null; openWith?: 'alone' | 'buddy' | 'family' }) {
  const [chosen, setChosen] = useState<ChallengeChoice | null>(() => data.choices.find((x) => x.id === open) ?? null);
  const current = running(data);
  return <>
    <SubHeader title="Challenges" subline="Read with a goal, for a few days" backTo="/grow/quran" />
    <main className={s.page}>
      {current && (
        <p className={s.note} role="status">You&apos;re reading {current.name}. <Link to={`/grow/quran/challenges/${current.id}`}>Open it</Link></p>
      )}
      <p className={s.label}>Choose one</p>
      <ul className={c.list} aria-label="Challenges">
        {data.choices.map((item) => (
          <li key={item.id}>
            <button type="button" className={c.photoChoice} data-photo={PHOTOS[item.slug]} data-chosen={chosen?.id === item.id ? '' : undefined}
              aria-haspopup="dialog" onClick={() => setChosen(item)}>
              <span className={c.photoChoiceWords}>
                <span className={c.photoChoiceName}>{item.name}</span>
                <span className={c.photoChoiceLine}>{choiceLine(item)}</span>
              </span>
              <span className={c.photoDays}>{item.days} days</span>
            </button>
          </li>
        ))}
      </ul>
      <p className={s.note}>Challenges don&apos;t move your khatm place.</p>
    </main>
    {chosen && <Who data={data} choice={chosen} first={openWith} close={() => setChosen(null)} />}
  </>;
}

function Who({ data, choice, first = 'alone', close }: { data: QuranChallenges; choice: ChallengeChoice; first?: 'alone' | 'buddy' | 'family'; close: () => void }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const start = useStartChallenge(space, user);
  const [who, setWho] = useState<'alone' | 'buddy' | 'family'>(first);
  const [error, setError] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [close]);
  const begins = startsOn(data.day, who === 'alone');
  async function go() {
    setError('');
    try {
      const after = await start.mutateAsync({ challenge: choice.id, with: who });
      const made = running(after);
      navigate(made ? `/grow/quran/challenges/${made.id}` : '/grow/quran/challenges');
    } catch (e) { setError(sayError(e)); }
  }
  const options: Array<{ key: 'alone' | 'buddy' | 'family'; label: string; sub?: string; icon: 'person' | 'people' | 'family' }> = [
    { key: 'alone', label: 'Just me', icon: 'person' },
    ...(data.buddy ? [{ key: 'buddy' as const, label: `With ${data.buddy}`, sub: 'Your buddy', icon: 'people' as const }] : []),
    ...(data.family ? [{ key: 'family' as const, label: `With ${data.family}`, sub: 'Your family', icon: 'family' as const }] : []),
  ];
  return (
    <div className={c.sheetBack} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <section className={c.sheet} role="dialog" aria-modal="true" aria-labelledby="who-h">
        <span className={c.grip} aria-hidden="true" />
        <h2 id="who-h" className={c.sheetTitle} tabIndex={-1} ref={title}>{choice.name}</h2>
        <p className={s.meta}>Who is it with?</p>
        <div className={c.who} role="radiogroup" aria-label="Who is it with?" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
          {options.map((o) => (
            <button key={o.key} type="button" role="radio" aria-checked={who === o.key} className={c.whoOption}
              data-chosen={who === o.key ? '' : undefined} onClick={() => setWho(o.key)}>
              <Icon name={o.icon} /><span>{o.label}</span>{o.sub && <span className={c.whoSub}>{o.sub}</span>}
            </button>
          ))}
        </div>
        <div className={s.wide}>
          <Button disabled={start.isPending} onClick={() => void go()}>{who === 'alone' ? 'Start today' : `Start on ${longDay(begins)}`}</Button>
        </div>
        {who === 'buddy' && <p className={c.sheetNote}>{data.buddy} gets an invitation. It starts for each of you when you say yes.</p>}
        {who === 'family' && <p className={c.sheetNote}>Everyone in {data.family} gets an invitation. It starts for each of you when you say yes.</p>}
        {error && <p className={s.error} role="alert">{error}</p>}
        <button type="button" className={c.leave} onClick={close}>Not now</button>
      </section>
    </div>
  );
}

export function Invitation({ invitation }: { invitation: ChallengeInvitation }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const answer = useAnswerChallenge(space, user);
  const [error, setError] = useState('');
  async function say(yes: boolean) {
    setError('');
    try {
      await answer.mutateAsync({ reading: invitation.id, yes });
      navigate(yes ? `/grow/quran/challenges/${invitation.id}` : '/grow/quran', { replace: true });
    } catch (e) { setError(sayError(e)); }
  }
  return <>
    <SubHeader title={invitation.name} subline={`From ${invitation.from_name}`} backTo="/grow/quran" />
    <main className={s.page}>
      <section className={c.invite} aria-labelledby="invite-h">
        <p className={c.kicker}>An invitation</p>
        <h2 id="invite-h" className={c.inviteTitle}>{invitation.from_name} invited you to {invitation.name}</h2>
        <p className={s.meta}>{invitation.with === 'family' ? `With ${invitation.family ?? 'your family'}` : `With ${invitation.from_name}`} · {invitation.days} days · from {longDay(invitation.starts_on)}</p>
      </section>
      <div className={c.actions}>
        <Button disabled={answer.isPending} onClick={() => void say(true)}>Say yes</Button>
        <button type="button" className={s.soft} disabled={answer.isPending} onClick={() => void say(false)}>Not this time</button>
      </div>
      <p className={s.note}>If you say no, nobody is told.</p>
      {error && <p className={s.error} role="alert">{error}</p>}
    </main>
  </>;
}

/** The last few of her days before today, today, tomorrow, and the day she finishes. */
function shownDays(ch: MyChallenge) {
  const today = ch.timeline.findIndex((d) => d.state === 'today' || d.day === ch.timeline.find((x) => x.state === 'later')?.day);
  const cut = Math.max(0, (today < 0 ? ch.timeline.length : today) - 4);
  return ch.timeline.slice(cut);
}

export function Running({ challenge: ch }: { challenge: MyChallenge }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const leave = useLeaveChallenge(space, user);
  const [asking, setAsking] = useState(false);
  const [salaam, setSalaam] = useState('');
  const [error, setError] = useState('');
  const t = ch.today;
  const capsule = dayCapsule(ch);
  const started = ch.day_no !== null || ch.timeline.some((d) => d.state !== 'later');
  const waited = [...ch.timeline].reverse().find((d) => d.state === 'waited');
  const todayAt = ch.timeline.findIndex((d) => d.state === 'today');
  const waitedYesterday = Boolean(waited) && todayAt > 0 && ch.timeline[todayAt - 1]?.day === waited?.day;
  const others = ch.with === 'family' ? (ch.family ?? 'your family') : (ch.people[0]?.name ?? 'your buddy');
  async function hello() {
    setError('');
    try { setSalaam(await saySalaam(space, ch.id) === 'sent' ? 'Salaam sent.' : 'Your salaam was sent today.'); }
    catch (e) { setError(sayError(e)); }
  }
  async function out() {
    setError('');
    try { await leave.mutateAsync({ reading: ch.id }); navigate('/grow/quran', { replace: true }); }
    catch (e) { setError(sayError(e)); }
  }
  return <>
    <SubHeader title={ch.name} subline={withWords(ch)} backTo="/grow/quran" />
    <main className={s.page}>
      <span className={s.capsule}>{capsule ?? (started ? 'Today waits for you' : `Starts ${longDay(ch.starts_on)}`)}</span>
      {t && (
        <section className={c.today} aria-labelledby="today-h">
          <p className={c.kicker}>{started ? 'Today' : `Day 1, ${weekday(ch.starts_on)}`}</p>
          <h2 id="today-h" className={c.todayTitle}>{partName(t.from, t.to)}</h2>
          <p className={s.meta}>About {t.pages} {t.pages === 1 ? 'page' : 'pages'} · {readInPart(t)} of {t.to - t.from + 1} ayat read</p>
          <div className={s.bar} role="progressbar" aria-label="Today's part" aria-valuemin={0} aria-valuemax={t.to - t.from + 1} aria-valuenow={readInPart(t)}>
            <span style={{ width: `${Math.round((readInPart(t) / (t.to - t.from + 1)) * 100)}%` }} />
          </div>
          {started && ch.day_no !== null && (
            <div className={s.go}>{partDone(t)
              ? <p className={c.finished}><Tick size={14} /> Today&apos;s part is read</p>
              : <ButtonLink to={`/grow/quran/challenges/${ch.id}/read`}>{t.upto < t.from ? 'Start reading' : `Continue at ayah ${ayahAtOrdinal(nextInPart(t))?.verse ?? ''}`}</ButtonLink>}</div>
          )}
        </section>
      )}

      {waited && (
        <section className={c.private} aria-label="Only you see this">
          <span className={c.icon}><Icon name="lock" /></span>
          <div>
            <p className={c.privateTitle}>{weekday(waited.day)} waited for you</p>
            <p className={s.meta}>{waitedYesterday ? 'Its part is today’s' : 'Its part moved to the next day'}, and you finish a day later.{ch.with === 'alone' ? ' Only you see this.' : ` Only you see this: ${others} ${ch.with === 'family' ? 'see' : 'sees'} nothing about it.`}</p>
          </div>
        </section>
      )}

      {ch.with === 'buddy' && ch.people[0] && (
        <section className={c.people} aria-labelledby="with-h">
          <p className={c.kicker} id="with-h">With you</p>
          <div className={c.person}>
            <Face name={ch.people[0].name} tone={0} />
            <div className={c.personWords}>
              <p className={c.personName}>{ch.people[0].name}</p>
              {ch.people[0].invited && <p className={s.meta}>Invited</p>}
              {ch.people[0].finished_today && <p className={c.finished}><Tick size={14} /> Finished today</p>}
            </div>
            {ch.can_salaam && <button type="button" className={`${s.soft} ${c.salaam}`} onClick={() => void hello()}><Icon name="salaam" /> Say salaam</button>}
          </div>
        </section>
      )}
      {ch.with === 'family' && (ch.can_salaam || ch.people.some((p) => p.finished_today)) && (
        <section className={c.people} aria-labelledby="fam-h">
          <p className={c.kicker} id="fam-h">Finished today</p>
          {ch.people.filter((p) => p.finished_today).map((p, i) => (
            <div className={c.person} key={p.id}>
              <Face name={p.name} tone={i + 1} />
              <div className={c.personWords}><p className={c.personName}>{p.name}</p><p className={c.finished}><Tick size={14} /> Finished today</p></div>
            </div>
          ))}
          {ch.can_salaam && <button type="button" className={`${s.soft} ${c.salaamWide}`} onClick={() => void hello()}><Icon name="salaam" /> Say salaam to {others}</button>}
        </section>
      )}
      {salaam && <p className={c.status} role="status">{salaam}</p>}

      <p className={s.label}>Your days</p>
      <ol className={c.days7} aria-label="Your days">
        {shownDays(ch).map((d) => (
          <li key={d.day} className={c.day} data-state={d.state === 'open' ? 'later' : d.state}>
            <span className={c.dayMark}>{d.state === 'done' ? <><Tick size={16} /><span className={s.srOnly}>read</span></> : d.n ?? '·'}</span>
            <span className={c.dayWords}>
              <span className={c.dayName}>{d.state === 'today' ? 'Today' : weekday(d.day)}</span>
              {d.state === 'waited' ? <span className={s.meta}>It waited for you</span>
                : d.from !== null && d.to !== null && d.state !== 'later' ? <span className={s.meta}>{partName(d.from, d.to)}</span> : null}
            </span>
          </li>
        ))}
        {ch.timeline[ch.timeline.length - 1]?.day !== ch.ends_on && (
          <li className={c.day} data-state="later"><span className={c.dayMark}>…</span><span className={c.dayWords}><span className={c.dayName}>Until {weekday(ch.ends_on)}</span></span></li>
        )}
      </ol>

      {!asking
        ? <button type="button" className={c.leave} onClick={() => setAsking(true)}>Leave this challenge</button>
        : (
          <section className={c.confirm} aria-label="Leave this challenge">
            <p>Leave {ch.name}? What you&apos;ve read stays yours.{ch.with !== 'alone' ? ' Nobody is told.' : ''}</p>
            <div className={c.actions}>
              <button type="button" className={`${s.soft} ${c.confirmButton}`} onClick={() => setAsking(false)}>Keep reading</button>
              <button type="button" className={`${s.soft} ${c.confirmButton}`} disabled={leave.isPending} onClick={() => void out()}>Leave</button>
            </div>
          </section>
        )}
      {error && <p className={s.error} role="alert">{error}</p>}
    </main>
  </>;
}

export function Finished({ challenge: ch }: { challenge: MyChallenge }) {
  const { id: space } = useSpace();
  const together = ch.people.filter((p) => p.finished_on);
  const [salaam, setSalaam] = useState('');
  const [error, setError] = useState('');
  async function hello() {
    setError('');
    try { setSalaam(await saySalaam(space, ch.id) === 'sent' ? 'Salaam sent.' : 'Your salaam was sent today.'); }
    catch (e) { setError(sayError(e)); }
  }
  return <>
    <SubHeader title={ch.name} subline={withWords(ch)} backTo="/grow/quran" />
    <main className={s.page}>
      <Photo photo={PHOTOS[ch.slug]} title={`${ch.name}, finished`} line={dayRange(ch.starts_on, ch.finished_on!)} />
      {together.length > 0 && (
        <section className={c.people} aria-label="Together">
          {together.map((p, i) => (
            <div className={c.person} key={p.id}>
              <Face name={p.name} tone={i} />
              <div className={c.personWords}><p className={c.personName}>{p.name} finished too</p><p className={s.meta}>On {weekday(p.finished_on!)}</p></div>
              {ch.can_salaam && i === 0 && <button type="button" className={`${s.soft} ${c.salaam}`} onClick={() => void hello()}><Icon name="salaam" /> Say salaam</button>}
            </div>
          ))}
        </section>
      )}
      {salaam && <p className={c.status} role="status">{salaam}</p>}
      {error && <p className={s.error} role="alert">{error}</p>}
      <p className={s.label}>What next</p>
      <div className={s.wide}><ButtonLink to="/grow/quran/challenges">Choose another challenge</ButtonLink></div>
      <div className={s.wide}><ButtonLink variant="secondary" to="/grow/quran">Back to the Qur&apos;an</ButtonLink></div>
      <p className={s.note}>Your khatm place is where you left it.</p>
    </main>
  </>;
}

/** Today's part, one ayah at a time: the ayah and its translation exactly as the source gives them. */
export function ReadPart({ challenge: ch }: { challenge: MyChallenge }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const mark = useMarkChallenge(space, user);
  const t = ch.today!;
  const [at, setAt] = useState(() => nextInPart(t));
  const [error, setError] = useState('');
  const audio = useRef<HTMLAudioElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const ayah = ayahAtOrdinal(at)!;
  const { content, settings } = useAyahPage(space, user, ayah.key);
  const verse = content.data?.verses.find((v) => v.key === ayah.key);
  const total = t.to - t.from + 1;
  const index = at - t.from + 1;
  useEffect(() => { heading.current?.focus(); }, [at]);
  async function next() {
    setError('');
    try {
      await mark.mutateAsync({ reading: ch.id, upto: at });
      if (at >= t.to) navigate(`/grow/quran/challenges/${ch.id}`, { replace: true });
      else setAt(at + 1);
    } catch (e) { setError(sayError(e)); }
  }
  return <>
    <SubHeader title={ch.name} subline={`${partName(t.from, t.to)} · ${index} of ${total}`} backTo={`/grow/quran/challenges/${ch.id}`} />
    <main className={s.page}>
      <h2 className={s.srOnly} tabIndex={-1} ref={heading}>{ayah.name}, ayah {ayah.verse}</h2>
      <div className={s.bar} role="progressbar" aria-label="Today's part" aria-valuemin={0} aria-valuemax={total} aria-valuenow={index - 1}>
        <span style={{ width: `${Math.round(((index - 1) / total) * 100)}%` }} />
      </div>
      <section className={s.ayahBox} aria-label={`${ayah.name}, ayah ${ayah.verse}`} aria-busy={!verse}>
        {verse && content.data
          ? <ReaderText data={{ ...content.data, verses: [verse] }} settings={{ ...settings, mode: 'verse', show_translation: true }} playing={null} />
          : notLoaded(content) ? <LoadError what="this ayah" reads={[content]} /> : <p className={s.source} role="status">Loading the ayah…</p>}
      </section>
      <div className={s.row2}>
        <button type="button" className={s.soft} disabled={!verse?.audio}
          onClick={() => { const a = audio.current; if (a) { a.currentTime = 0; void a.play().catch(() => setError('Couldn’t play this recitation. Try again.')); } }}>
          <Play /> Listen
        </button>
        <button type="button" className={s.soft} disabled={at <= t.from} onClick={() => setAt(at - 1)}>Previous</button>
      </div>
      {verse?.audio && <audio ref={audio} preload="none" src={verse.audio} />}
      <div className={s.wide}>
        <Button disabled={!verse || mark.isPending} onClick={() => void next()}>{at >= t.to ? 'Finish today’s part' : 'Next ayah'}</Button>
      </div>
      {error && <p className={s.error} role="alert">{error}</p>}
    </main>
  </>;
}

/** The way in, on the Qur'an home: an invitation, the one she's reading, or a quiet way to start one. */
export function ChallengeOnHome({ space, user }: { space: string; user: string | undefined }) {
  const list = useQuranChallenges(space, user, focusChallengesEnabled);
  if (!focusChallengesEnabled || !list.data) return null;
  return <ChallengeCard data={list.data} />;
}
export function ChallengeCard({ data }: { data: QuranChallenges }) {
  const invite = data.invitations[0];
  const ch = running(data);
  if (invite) {
    return (
      <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-challenge">
        <div className={s.homeHead}><h2 id="home-challenge">{invite.name}</h2><span className={s.capsule}>{invite.days} days</span></div>
        <p className={s.meta}>{invite.from_name} invited you · from {longDay(invite.starts_on)}</p>
        <div className={s.go}><ButtonLink to={`/grow/quran/challenges/${invite.id}`}>See the invitation</ButtonLink></div>
      </section>
    );
  }
  if (!ch) {
    return (
      <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-challenge">
        <div className={c.homeRow}>
          <span className={c.icon}><Icon name="book" /></span>
          <div className={c.choiceWords}><h2 id="home-challenge" className={c.homeTitle}>Challenges</h2><span className={s.meta}>Read with a goal, alone or together</span></div>
        </div>
        <div className={s.go}><ButtonLink variant="secondary" to="/grow/quran/challenges">Choose a challenge</ButtonLink></div>
      </section>
    );
  }
  const t = ch.today;
  const capsule = dayCapsule(ch) ?? `Starts ${weekday(ch.starts_on)}`;
  return (
    <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-challenge">
      <div className={s.homeHead}><h2 id="home-challenge">{ch.name}</h2><span className={s.capsule}>{capsule}</span></div>
      {t && <p className={s.meta}>{ch.day_no !== null ? 'Today' : `Day 1`}: {partName(t.from, t.to).replace(/^Ayat/, 'ayat')}{ch.with !== 'alone' ? ` · ${withWords(ch).replace(/^With/, 'with')}` : ''}</p>}
      {t && <div className={s.bar} aria-hidden="true"><span style={{ width: `${Math.round((readInPart(t) / (t.to - t.from + 1)) * 100)}%` }} /></div>}
      <div className={s.go}>
        {t && ch.day_no !== null && !partDone(t)
          ? <ButtonLink to={`/grow/quran/challenges/${ch.id}/read`}>{t.upto < t.from ? 'Start reading' : `Continue at ayah ${ayahAtOrdinal(nextInPart(t))?.verse ?? ''}`}</ButtonLink>
          : <ButtonLink variant="secondary" to={`/grow/quran/challenges/${ch.id}`}>{t && partDone(t) ? 'Today’s part is read' : 'Open it'}</ButtonLink>}
      </div>
    </section>
  );
}
