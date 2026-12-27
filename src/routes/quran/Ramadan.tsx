import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useSpace } from '../../app/space';
import { Button, ButtonLink, LoadError, SubHeader } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { notLoaded } from '../../lib/loaded';
import { useProfile } from '../../lib/you';
import { firstAyahOfPage } from '../../lib/quranIndex';
import { surahName } from '../../lib/surahNames';
import {
  juzRead, juzSpan, longDate, ramadanEnabled, ramadanError, tonight, useGiveBackJuz, useMarkJuz, useRamadan, useStartKhatm, useTakeJuz,
  useTakeJuzBack, type FamilyKhatm, type RamadanState,
} from '../../lib/ramadan';
import { ReaderText } from './ReaderText';
import { Photo } from './FocusNight';
import { useAyahPage } from './focusAyah';
import q from './Quran.module.css';
import s from './FocusNight.module.css';
import c from './Challenges.module.css';
import rs from './Ramadan.module.css';

/**
 * RAMADAN (pictures on c4-ramadan-pictures; database 20270223011000). The family sees who has finished each juz, never
 * who hasn't, and never who took a juz that isn't finished. No streak and no reward words; the dates follow the moon.
 *   /grow/quran/ramadan                Ramadan: the countdown, their plan, the family khatm, the last ten nights
 *   /grow/quran/ramadan/khatm          The family khatm: 30 juz, finished by name, being read, or open
 *   /grow/quran/ramadan/khatm/:juz     Taking an open juz
 *   /grow/quran/ramadan/juz            Their own juz (or the one opened again while they waited)
 *   /grow/quran/ramadan/read           Their juz, a page at a time, from the source as the reader shows it
 *   /grow/quran/ramadan/nights         The last ten nights
 *   /grow/quran/ramadan/together       The family finished the Qur'an together
 */
export function Component() {
  const { screen, juz } = useParams();
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const data = useRamadan(space, user, ramadanEnabled);
  if (!ramadanEnabled) return <Navigate to="/grow/quran" replace />;
  if (!data.data) {
    return <>
      <SubHeader title="Ramadan" backTo="/grow/quran" />
      <main className={s.page}>{notLoaded(data) ? <LoadError what="Ramadan" reads={[data]} /> : <p className={s.meta} role="status">Loading…</p>}</main>
    </>;
  }
  const d = data.data;
  if (screen === 'khatm') return <Khatm d={d} take={juz ? Number(juz) : null} />;
  if (screen === 'juz') return <Mine d={d} />;
  if (screen === 'read') return <ReadJuz d={d} />;
  if (screen === 'nights') return <Nights d={d} />;
  if (screen === 'together') return <Together d={d} />;
  return <Home d={d} />;
}

/** A secondary way on, as the pictures draw it: a soft shade, no line, 18px corners. */
const SoftLink = ({ to, children }: { to: string; children: React.ReactNode }) => <Link className={`${s.soft} ${rs.softLink}`} to={to}>{children}</Link>;
const withLine = (d: RamadanState) => `${d.family ? `With ${d.family} · ` : ''}Ramadan`;
const Check = ({ size = 16 }: { size?: number }) =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>;

function Home({ d }: { d: RamadanState }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const start = useStartKhatm(space, user);
  const [error, setError] = useState('');
  const r = d.ramadan;
  if (!r) {
    return <>
      <SubHeader title="Ramadan" backTo="/grow/quran" />
      <main className={s.page}><p className={s.meta}>The next Ramadan&apos;s dates aren&apos;t in yet.</p></main>
    </>;
  }
  const plan = d.plan.plan;
  const left = d.plan.left;
  const perDay = r.ends_on && d.plan.ramadan ? Math.ceil(left / Math.max(1, d.plan.ramadan.days)) : null;
  const firstNight = d.nights[0];
  async function openKhatm() {
    setError('');
    if (d.khatm) { navigate('/grow/quran/ramadan/khatm'); return; }
    try {
      await start.mutateAsync(undefined);
      navigate('/grow/quran/ramadan/khatm');
    } catch (e) { setError(ramadanError(e)); }
  }
  return <>
    <SubHeader title="Ramadan" subline={r.day_no ? `Day ${r.day_no}` : `Expected ${longDate(r.starts_on)}`} backTo="/grow/quran" />
    <main className={s.page}>
      <Photo photo="crescent"
        title={r.day_no ? `Ramadan, day ${r.day_no}` : r.days_to_go === 1 ? 'Ramadan tomorrow' : `${r.days_to_go} days to Ramadan`}
        line={r.day_no ? `Expected to end ${longDate(r.ends_on)}` : `Expected ${longDate(r.starts_on)}, if the moon is seen`} />
      <section className={c.today} aria-labelledby="plan-h">
        <p className={c.kicker}>Your plan</p>
        <h2 id="plan-h" className={c.todayTitle}>Finish the Qur&apos;an this Ramadan</h2>
        {plan && !plan.finished
          ? <p className={s.meta}>{plan.waiting ? 'Starts on 1 Ramadan' : plan.day_no !== undefined ? `Day ${Math.min(plan.day_no, plan.days)} of ${plan.days}` : ''}</p>
          : <p className={s.meta}>From page {d.plan.page}{perDay ? ` · about ${perDay} pages a day` : ''}</p>}
        <div className={s.go}><SoftLink to="/grow/quran/plan">{plan && !plan.finished ? 'Open your plan' : 'Make a plan'}</SoftLink></div>
      </section>
      {d.family && (
        <section className={c.today} aria-labelledby="fam-h">
          <p className={c.kicker}>With {d.family}</p>
          <h2 id="fam-h" className={c.todayTitle}>A khatm together</h2>
          <p className={s.meta}>{d.khatm ? `${d.khatm.finished} of 30 juz finished` : '30 juz shared between you. Each of you takes one or more.'}</p>
          {(d.khatm || r.taking_open)
            ? <div className={s.go}><button type="button" className={s.soft} disabled={start.isPending} onClick={() => void openKhatm()}>Open the family khatm</button></div>
            : <p className={s.meta}>It opens {longDate(addDays(r.starts_on, -7))}, 7 days before Ramadan.</p>}
          {error && <p className={s.error} role="alert">{error}</p>}
        </section>
      )}
      {firstNight && (
        <section className={c.today} aria-labelledby="nights-h">
          <p className={c.kicker}>{tonight(d.nights, d.day) ? 'Tonight' : `Expected from ${longDate(firstNight.evening_of)}`}</p>
          <h2 id="nights-h" className={c.todayTitle}>The last ten nights</h2>
          <p className={s.meta}>Tonight&apos;s recitation each night, then your khatm</p>
          {d.day >= firstNight.evening_of && <div className={s.go}><SoftLink to="/grow/quran/ramadan/nights">See the nights</SoftLink></div>}
        </section>
      )}
      <p className={s.note}>The dates follow the moon: if Ramadan starts a day earlier or later, everything here moves with it.</p>
    </main>
  </>;
}

function addDays(day: string, n: number): string {
  const t = new Date(`${day}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

function Khatm({ d, take }: { d: RamadanState; take: number | null }) {
  const k = d.khatm;
  if (!k) return <Navigate to="/grow/quran/ramadan" replace />;
  if (k.together) return <Navigate to="/grow/quran/ramadan/together" replace />;
  const mine = k.mine && !k.mine.freed ? k.mine : null;
  const read = mine ? juzRead(mine) : null;
  const opened = take !== null && k.juz[take - 1]?.state === 'open' && !mine ? take : null;
  return <>
    <SubHeader title="A khatm together" subline={withLine(d)} backTo="/grow/quran/ramadan" />
    <main className={s.page}>
      <span className={s.capsule}>{k.finished} of 30 juz finished</span>
      {mine && read && (
        <section className={c.today} aria-labelledby="mine-h">
          <p className={c.kicker}>Your juz</p>
          <h2 id="mine-h" className={c.todayTitle}>Juz {mine.juz}</h2>
          <p className={s.meta}>Pages {mine.from} to {mine.to} · {read.read} of {mine.to - mine.from + 1} read</p>
          <div className={s.bar} aria-hidden="true"><span style={{ width: `${Math.round((read.read / (mine.to - mine.from + 1)) * 100)}%` }} /></div>
          <div className={s.go}><ButtonLink to="/grow/quran/ramadan/read">{read.read ? `Continue at page ${read.at}` : 'Start reading'}</ButtonLink></div>
        </section>
      )}
      {k.mine?.freed && <div className={s.go}><SoftLink to="/grow/quran/ramadan/juz">Your juz is open again</SoftLink></div>}
      <p className={s.label}>All 30</p>
      <ol className={c.days7} aria-label="All 30 juz">
        {k.juz.map((j) => {
          const own = mine?.juz === j.juz;
          const state = j.state === 'finished' ? 'done' : own ? 'today' : 'later';
          const words = j.state === 'finished' ? `Finished by ${j.name ?? 'a member'}` : own ? 'You are reading it' : j.state === 'reading' ? 'Being read' : 'Open';
          const inner = <>
            <span className={c.dayMark}>{j.state === 'finished' ? <Check /> : j.juz}</span>
            <span className={c.dayWords}><span className={c.dayName}>Juz {j.juz}</span><span className={s.meta}>{words}</span></span>
          </>;
          return (
            <li key={j.juz} className={`${c.day} ${rs.day}`} data-state={state}>
              {j.state === 'open' && !mine
                ? <Link className={rs.take} to={`/grow/quran/ramadan/khatm/${j.juz}`} aria-label={`Juz ${j.juz}, open: take it`}>{inner}</Link>
                : inner}
            </li>
          );
        })}
      </ol>
      <p className={s.note}>Only finished juz show a name.</p>
    </main>
    {opened && <TakeSheet khatm={k} juz={opened} />}
  </>;
}

function TakeSheet({ khatm, juz }: { khatm: FamilyKhatm; juz: number }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const takeJuz = useTakeJuz(space, user);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const span = juzSpan(juz);
  useEffect(() => { heading.current?.focus(); }, []);
  const close = () => navigate('/grow/quran/ramadan/khatm', { replace: true });
  async function take() {
    setError('');
    try {
      await takeJuz.mutateAsync({ reading: khatm.id, juz });
      navigate('/grow/quran/ramadan/khatm', { replace: true });
    } catch (e) { setError(ramadanError(e)); }
  }
  return (
    <div className={c.sheetBack} onClick={close} onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
      <section className={c.sheet} role="dialog" aria-modal="true" aria-labelledby="take-h" onClick={(e) => e.stopPropagation()}>
        <span className={c.grip} aria-hidden="true" />
        <h2 id="take-h" className={c.sheetTitle} tabIndex={-1} ref={heading}>Juz {juz}</h2>
        <p className={s.meta}>Pages {span.from} to {span.to} · {span.pages} pages</p>
        <div className={s.wide}><Button disabled={takeJuz.isPending} onClick={() => void take()}>Take juz {juz}</Button></div>
        {error && <p className={s.error} role="alert">{error}</p>}
        <p className={c.sheetNote}>It&apos;s yours to read. If 3 days pass with nothing read, not counting days you&apos;re excused, it opens again for the family.</p>
        <button type="button" className={c.leave} onClick={close}>Not now</button>
      </section>
    </div>
  );
}

function Mine({ d }: { d: RamadanState }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const back = useTakeJuzBack(space, user);
  const give = useGiveBackJuz(space, user);
  const [error, setError] = useState('');
  const k = d.khatm;
  const m = k?.mine;
  if (!k || !m) return <Navigate to="/grow/quran/ramadan/khatm" replace />;
  const { read, at } = juzRead(m);
  const pages = m.to - m.from + 1;
  const freed = m.freed;
  async function act(fn: () => Promise<unknown>, then?: string) {
    setError('');
    try { await fn(); if (then) navigate(then, { replace: true }); } catch (e) { setError(ramadanError(e)); }
  }
  return <>
    <SubHeader title={`Juz ${m.juz}`} subline={withLine(d)} backTo="/grow/quran/ramadan/khatm" />
    <main className={s.page}>
      {freed && (
        <section className={c.private} aria-label="Only you see this">
          <span className={c.icon} aria-hidden="true">i</span>
          <div>
            <p className={c.privateTitle}>This juz is open again</p>
            <p className={s.meta}>What you read is kept: {read} of {pages} pages. {m.can_take_back ? 'Take it back to carry on, if nobody else has.' : 'Someone else has taken it since.'} Only you see this.</p>
          </div>
        </section>
      )}
      <section className={c.today} aria-labelledby="j-h">
        <p className={c.kicker}>{freed ? 'Open' : 'Your juz'}</p>
        <h2 id="j-h" className={c.todayTitle}>Pages {m.from} to {m.to}</h2>
        <p className={s.meta}>{pages} pages · {read} read · Surah {surahName(firstAyahOfPage(at) ?? '1:1')}</p>
        <div className={s.bar} aria-hidden="true"><span style={{ width: `${Math.round((read / pages) * 100)}%` }} /></div>
        <div className={s.go}>
          {freed
            ? m.can_take_back && <Button disabled={back.isPending} onClick={() => void act(() => back.mutateAsync({ reading: k.id }), '/grow/quran/ramadan/khatm')}>Take it back</Button>
            : <ButtonLink to="/grow/quran/ramadan/read">{read ? `Continue at page ${at}` : 'Start reading'}</ButtonLink>}
        </div>
      </section>
      {!freed && <div className={s.go}><button type="button" className={s.soft} disabled={give.isPending}
        onClick={() => void act(() => give.mutateAsync({ reading: k.id }), '/grow/quran/ramadan/khatm')}>Give it back to the family</button></div>}
      {error && <p className={s.error} role="alert">{error}</p>}
      <p className={s.note}>Reading your juz doesn&apos;t move your own khatm place.</p>
    </main>
  </>;
}

/** Their juz, a page at a time, in the reader's own look and words from the source. */
function ReadJuz({ d }: { d: RamadanState }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const mark = useMarkJuz(space, user);
  const k = d.khatm;
  const m = k?.mine && !k.mine.freed ? k.mine : null;
  const [page, setPage] = useState(() => (m ? juzRead(m).at : 1));
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const { content, settings } = useAyahPage(space, user, firstAyahOfPage(page) ?? '1:1');
  useEffect(() => { heading.current?.focus(); }, [page]);
  if (!k || !m) return <Navigate to="/grow/quran/ramadan/khatm" replace />;
  const pages = m.to - m.from + 1;
  const index = page - m.from + 1;
  async function next() {
    setError('');
    try {
      await mark.mutateAsync({ reading: k!.id, juz: m!.juz, upto: page });
      if (page >= m!.to) navigate('/grow/quran/ramadan/khatm', { replace: true });
      else setPage(page + 1);
    } catch (e) { setError(ramadanError(e)); }
  }
  return <>
    <SubHeader title={`Juz ${m.juz}`} subline={`Page ${page} · ${index} of ${pages}`} backTo="/grow/quran/ramadan/juz" />
    <main className={s.page}>
      <h2 className={s.srOnly} tabIndex={-1} ref={heading}>Page {page}</h2>
      <div className={s.bar} role="progressbar" aria-label="Your juz" aria-valuemin={0} aria-valuemax={pages} aria-valuenow={index - 1}>
        <span style={{ width: `${Math.round(((index - 1) / pages) * 100)}%` }} />
      </div>
      <section className={s.ayahBox} aria-label={`Page ${page}`} aria-busy={!content.data}>
        {content.data
          ? <ReaderText data={content.data} settings={settings} playing={null} />
          : notLoaded(content) ? <LoadError what="this page" reads={[content]} /> : <p className={s.source} role="status">Loading the page…</p>}
      </section>
      <div className={s.row2}>
        <button type="button" className={s.soft} disabled={page <= m.from} onClick={() => setPage(page - 1)}>Previous page</button>
      </div>
      <div className={s.wide}>
        <Button disabled={!content.data || mark.isPending} onClick={() => void next()}>{page >= m.to ? `Finish juz ${m.juz}` : 'Next page'}</Button>
      </div>
      {error && <p className={s.error} role="alert">{error}</p>}
    </main>
  </>;
}

function Nights({ d }: { d: RamadanState }) {
  const now = tonight(d.nights, d.day);
  const m = d.khatm?.mine && !d.khatm.mine.freed ? d.khatm.mine : null;
  const at = m ? juzRead(m).at : null;
  return <>
    <SubHeader title="The last ten nights" subline="Ramadan" backTo="/grow/quran/ramadan" />
    <main className={s.page}>
      {now && <span className={s.capsule}>Night {now.night}</span>}
      {now && (
        <section className={c.today} aria-labelledby="t-h">
          <p className={c.kicker}>Tonight</p>
          <h2 id="t-h" className={c.todayTitle}>Tonight&apos;s recitation</h2>
          <p className={s.meta}>Al-Mulk · As-Sajdah · the last two ayat of Al-Baqarah</p>
          <div className={s.go}><ButtonLink to="/grow/quran/tonight">Start Al-Mulk</ButtonLink></div>
        </section>
      )}
      {now && m && at !== null && (
        <section className={c.today} aria-labelledby="k-h">
          <p className={c.kicker}>Then</p>
          <h2 id="k-h" className={c.todayTitle}>Carry on with your khatm</h2>
          <p className={s.meta}>Juz {m.juz}{d.family ? ` with ${d.family}` : ''} · pages {at} to {m.to}</p>
          <div className={s.go}><SoftLink to="/grow/quran/ramadan/read">Continue at page {at}</SoftLink></div>
        </section>
      )}
      <p className={s.label}>The ten nights</p>
      <p className={s.meta} style={{ margin: 0 }}>The odd nights are marked.</p>
      <ol className={c.days7} aria-label="The ten nights">
        {d.nights.map((n) => {
          const past = n.evening_of < d.day;
          const isTonight = now?.night === n.night;
          return (
            <li key={n.night} className={c.day} data-state={past ? 'done' : isTonight ? 'today' : 'later'}>
              <span className={c.dayMark}>{past ? <Check /> : n.night}</span>
              <span className={c.dayWords} style={{ gridAutoFlow: 'column', justifyContent: 'start', alignItems: 'center', gap: 8 }}>
                <span className={c.dayName}>{isTonight ? 'Tonight' : `Night ${n.night}`}</span>
                {n.odd && <span role="img" aria-label="an odd night" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)', display: 'inline-block' }} />}
              </span>
            </li>
          );
        })}
      </ol>
      <p className={s.note}>If you miss a night, carry on with the next one.</p>
    </main>
  </>;
}

function Together({ d }: { d: RamadanState }) {
  const user = useAuth().user?.id ?? null;
  const me = useProfile(user).data?.first_name?.trim() ?? null;
  const k = d.khatm;
  if (!k?.together) return <Navigate to="/grow/quran/ramadan/khatm" replace />;
  // Everyone who read a juz, by name in alphabetical order: no counts, so no ranking and no last place. Their own name
  // shows as "You" when they finished one.
  const mine = k.finished_by_me.length > 0;
  const names = [...k.together.filter((n) => !(mine && me && n === me)), ...(mine ? ['You'] : [])]
    .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  return <>
    <SubHeader title="A khatm together" subline={withLine(d)} backTo="/grow/quran/ramadan" />
    <main className={s.page}>
      <Photo photo="crescent" title="The Qur'an, finished together" line={`${k.family ?? 'Your family'} · all 30 juz`} />
      <section className={c.people} aria-labelledby="who-h">
        <p className={c.kicker} id="who-h">Read by</p>
        {names.map((name) => (
          <div className={c.person} key={name}>
            <span className={c.face} aria-hidden="true">{name.slice(0, 2).toUpperCase()}</span>
            <div className={c.personWords}><p className={c.personName}>{name}</p></div>
          </div>
        ))}
      </section>
      <div className={s.go}><SoftLink to="/grow/quran/ramadan">Back to Ramadan</SoftLink></div>
    </main>
  </>;
}

/** The way in, on the Qur'an home, in the Focus slot: from 40 days before 1 Ramadan to its last day. */
export function RamadanOnHome({ space, user }: { space: string; user: string | undefined }) {
  const data = useRamadan(space, user, ramadanEnabled);
  if (!ramadanEnabled || !data.data) return null;
  return <RamadanCard data={data.data} />;
}
export function RamadanCard({ data }: { data: RamadanState }) {
  const r = data.ramadan;
  if (!r || (!r.day_no && r.days_to_go > 40)) return null;
  return (
    <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-ramadan">
      <div className={s.homeHead}><h2 id="home-ramadan">Ramadan</h2><span className={s.capsule}>{r.day_no ? `Day ${r.day_no}` : r.days_to_go === 1 ? 'Tomorrow' : `In ${r.days_to_go} days`}</span></div>
      <p className={s.meta}>{r.day_no ? 'Your plan' : `Expected ${longDate(r.starts_on)} · a plan`}{data.family ? `, a khatm with ${data.family}` : ''}, and the last ten nights</p>
      <div className={s.go}><SoftLink to="/grow/quran/ramadan">{r.day_no ? 'Open Ramadan' : 'Get ready for Ramadan'}</SoftLink></div>
    </section>
  );
}
