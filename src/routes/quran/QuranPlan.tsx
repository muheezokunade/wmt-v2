import { useState } from 'react';
import { Link, Navigate, useMatch, useNavigate, useSearchParams } from 'react-router-dom';
import { useSpace } from '../../app/space';
import { Button, ButtonLink, LoadError, SubHeader, Toggle } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { notLoaded } from '../../lib/loaded';
import {
  addDays, longDay, nextPart, pagesADay, PRAYERS, quranPlanEnabled, shortDay, surahOfPage, useChangePlanFinish, useQuranPlan,
  useStartPlan, useStopPlan, type PlanFinish, type QuranPlan as Plan, type QuranPlanState,
} from '../../lib/quranPlan';
import { Photo, Tick } from './FocusNight';
import q from './Quran.module.css';
import s from './FocusNight.module.css';
import c from './Challenges.module.css';
import p from './QuranPlan.module.css';

/**
 * QURAN-PLAN (Focus part 3; Reviewer, #830 26 Dec 18:48; pictures 47d4ee1c).
 *   /grow/quran/plan          Choose when to finish; or the plan: today's pages from the khatm place
 *   /grow/quran/plan/change   Change the finish day
 * The plan never writes a page: reading happens in the Mushaf, which moves the khatm place as it always has.
 */
export function Component() {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const change = Boolean(useMatch('/grow/quran/plan/change'));
  const another = useSearchParams()[0].has('another');
  const plan = useQuranPlan(space, user, quranPlanEnabled);
  if (!quranPlanEnabled) return <Navigate to="/grow/quran" replace />;
  if (!plan.data) {
    return <>
      <SubHeader title="Finish the Qur'an" backTo="/grow/quran" />
      <main className={s.page}>{notLoaded(plan) ? <LoadError what="your plan" reads={[plan]} /> : <p role="status">Loading…</p>}</main>
    </>;
  }
  const data = plan.data;
  if (change && data.plan && !data.plan.finished) return <Change data={data} plan={data.plan} />;
  if (!data.plan || (data.plan.finished && another)) return <Choose data={data} />;
  if (data.plan.finished) return <Finished plan={data.plan} />;
  if (data.plan.waiting) return <Waits data={data} plan={data.plan} />;
  return <Running data={data} plan={data.plan} />;
}

const ERRORS: Record<string, string> = {
  plan_running: 'You already have a plan. Open it from the Qur’an page.',
  invalid_date: 'Choose a day from today on.',
  no_ramadan: 'The next Ramadan’s dates aren’t in yet.',
};
const sayError = (e: unknown) => {
  const m = e instanceof Error ? e.message : '';
  const key = Object.keys(ERRORS).find((k) => m.includes(k));
  return key ? ERRORS[key]! : 'That didn’t save. Check your connection and try again.';
};
const subline = (finish: PlanFinish) => (finish === 'ramadan' ? 'This Ramadan' : finish === 'days' ? 'In 30 days' : 'By a day you chose');
const readerAt = (page: number) => `/grow/quran/read?page=${page}`;

export function Choose({ data }: { data: QuranPlanState }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const start = useStartPlan(space, user);
  const ramadan = data.ramadan && !data.ramadan.started ? data.ramadan : null;
  const [finish, setFinish] = useState<PlanFinish>(ramadan ? 'ramadan' : 'days');
  const [date, setDate] = useState(addDays(data.day, 59));
  const [split, setSplit] = useState(false);
  const [error, setError] = useState('');
  const thirty = addDays(data.day, 29);
  const options: Array<{ id: PlanFinish; name: string; line: string }> = [
    ...(data.ramadan ? [{
      id: 'ramadan' as const, name: 'This Ramadan',
      line: data.ramadan.started
        ? `Until ${longDay(data.ramadan.ends_on)} · about ${pagesADay(data.left, data.ramadan.days)} pages a day`
        : `From 1 Ramadan, expected ${longDay(data.ramadan.starts_on)} · about ${pagesADay(data.left, data.ramadan.days)} pages a day`,
    }] : []),
    { id: 'days', name: 'In 30 days', line: `By ${longDay(thirty)} · about ${pagesADay(data.left, 30)} pages a day` },
    { id: 'date', name: 'By a date', line: finish === 'date' ? `About ${pagesADay(data.left, daysTo(data.day, date))} pages a day` : 'You choose the day' },
  ];
  async function go(now = false) {
    setError('');
    try {
      await start.mutateAsync({ finish, date: finish === 'date' ? date : null, now, split });
      navigate('/grow/quran/plan', { replace: true });
    } catch (e) { setError(sayError(e)); }
  }
  const todayDays = ramadan ? daysTo(data.day, ramadan.ends_on) : 0;
  return <>
    <SubHeader title="Finish the Qur'an" subline={`From page ${data.page}, where you are`} backTo="/grow/quran" />
    <main className={s.page}>
      <Photo title="Your khatm" line={`${data.left} pages left, from Surah ${surahOfPage(data.page)}`} />
      <p className={s.label} id="when-h">When do you want to finish?</p>
      <div className={c.list} role="radiogroup" aria-labelledby="when-h">
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={finish === o.id} className={c.choice} data-chosen={finish === o.id ? '' : undefined}
            style={{ gridTemplateColumns: '1fr auto' }} onClick={() => setFinish(o.id)}>
            <span className={c.choiceWords}><span className={c.choiceName}>{o.name}</span><span className={s.meta}>{o.line}</span></span>
            {finish === o.id && <span className={c.days}>Chosen</span>}
          </button>
        ))}
      </div>
      {finish === 'date' && (
        <label className={s.field} style={{ paddingLeft: 0 }}>
          <span>Finish by</span>
          <input type="date" className={p.date} value={date} min={addDays(data.day, 1)} max={addDays(data.day, 730)} onChange={(e) => setDate(e.target.value)} />
        </label>
      )}
      <div className={`${c.today} ${p.toggleCard}`}>
        <Toggle title="Read it after the prayers" subline="Today’s pages in five parts, after each prayer" checked={split} onChange={setSplit} />
      </div>
      {finish === 'ramadan' && ramadan ? <>
        <div className={s.wide}><Button disabled={start.isPending} onClick={() => void go(false)}>Start on 1 Ramadan</Button></div>
        <div className={s.wide}><button type="button" className={`${s.soft} ${p.wideSoft}`} disabled={start.isPending} onClick={() => void go(true)}>Start today</button></div>
        <p className={c.status}>About {pagesADay(data.left, todayDays)} pages a day, finished by {shortDay(ramadan.ends_on)}.</p>
      </> : <div className={s.wide}><Button disabled={start.isPending} onClick={() => void go(false)}>Start today</Button></div>}
      <p className={s.note}>Reading here moves your khatm place, as the Mushaf does.</p>
      {error && <p className={s.error} role="alert">{error}</p>}
    </main>
  </>;
}
const daysTo = (from: string, to: string) => Math.max(1, Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1);

export function Running({ data, plan, askStop = false }: { data: QuranPlanState; plan: Plan; askStop?: boolean }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const stop = useStopPlan(space, user);
  const [asking, setAsking] = useState(askStop);
  const share = plan.share ?? 0;
  const read = plan.read ?? 0;
  const from = plan.from ?? data.page;
  const part = plan.parts && plan.parts.length ? nextPart(plan.parts) : null;
  return <>
    <SubHeader title="Finish the Qur'an" subline={subline(plan.finish)} backTo="/grow/quran" />
    <main className={s.page}>
      {plan.day_no !== undefined && !plan.over && <span className={s.capsule}>Day {Math.min(plan.day_no, plan.days)} of {plan.days}</span>}

      {plan.over ? (
        <section className={c.private} aria-labelledby="over-h">
          <span className={c.icon} aria-hidden="true">i</span>
          <div>
            <p className={c.privateTitle} id="over-h">Your finish day has passed</p>
            <p className={s.meta}>{data.left} pages are left. Choose a new day, and the pages for each day follow.</p>
          </div>
        </section>
      ) : plan.excused ? (
        <section className={c.today} aria-labelledby="today-h">
          <p className={c.kicker}>Today</p>
          <h2 id="today-h" className={c.todayTitle}>No pages today</h2>
          <p className={s.meta}>Today waits for you. If you read anyway, it counts.</p>
        </section>
      ) : (
        <section className={c.today} aria-labelledby="today-h">
          <p className={c.kicker}>Today</p>
          <h2 id="today-h" className={c.todayTitle}>Pages {from} to {from + share - 1}</h2>
          <p className={s.meta}>{share} pages · {read} read · Surah {surahOfPage(data.page)}</p>
          <div className={s.bar} role="progressbar" aria-label="Today's pages" aria-valuemin={0} aria-valuemax={share} aria-valuenow={read}>
            <span style={{ width: `${share ? Math.round((read / share) * 100) : 0}%` }} />
          </div>
          {!plan.parts?.length && (
            <div className={s.go}>{read >= share
              ? <p className={c.finished}><Tick size={14} /> Today&apos;s pages are read</p>
              : <ButtonLink to={readerAt(data.page)}>{read ? `Continue at page ${data.page}` : `Open the Mushaf at page ${data.page}`}</ButtonLink>}</div>
          )}
        </section>
      )}

      {!plan.over && !plan.excused && plan.parts && plan.parts.length > 0 && <>
        <ol className={c.days7} aria-label="After the prayers">
          {plan.parts.map((x) => (
            <li key={x.n} className={c.day} data-state={x.read >= x.pages ? 'done' : x === part ? 'today' : 'later'}>
              <span className={c.dayMark}>{x.read >= x.pages ? <><Tick size={16} /><span className={s.srOnly}>read</span></> : x.n}</span>
              <span className={c.dayWords}>
                <span className={c.dayName}>After {PRAYERS[x.n - 1]}</span>
                <span className={s.meta}>Pages {x.from} to {x.to}{x.read > 0 && x.read < x.pages ? ` · ${x.read} of ${x.pages} read` : ''}</span>
              </span>
            </li>
          ))}
        </ol>
        {part && <div className={s.wide}><ButtonLink to={readerAt(data.page)}>Read after {PRAYERS[part.n - 1]}: page {data.page}</ButtonLink></div>}
      </>}

      {!plan.over && !plan.excused && share > plan.planned && (
        <section className={c.private} aria-label="Only you see this">
          <span className={c.icon} aria-hidden="true">i</span>
          <p className={s.meta} style={{ margin: 0 }}>
            The days left take {share} pages instead of {plan.planned}, so you still finish on {longDay(plan.last_day)}. Only you see this.
          </p>
        </section>
      )}

      <section className={c.people} aria-labelledby="where-h">
        <p className={c.kicker} id="where-h">Your khatm</p>
        <p className={c.personName} style={{ margin: 0 }}>Page {data.page} of 604</p>
        <div className={s.bar} aria-hidden="true"><span style={{ width: `${Math.round((data.page / 604) * 100)}%` }} /></div>
        <p className={s.meta}>{data.left} pages left{plan.over ? '' : ` · by ${longDay(plan.last_day)}`}</p>
      </section>
      {plan.action && data.action_title && !plan.excused && !plan.over && <p className={s.note}>Ticks &ldquo;{data.action_title}&rdquo; on Today when today&apos;s pages are read.</p>}
      <div className={s.wide}>
        {plan.over || plan.heavy
          ? <Button onClick={() => navigate('/grow/quran/plan/change')}>Change the finish day</Button>
          : <button type="button" className={`${s.soft} ${p.wideSoft}`} onClick={() => navigate('/grow/quran/plan/change')}>Change the finish day</button>}
      </div>
      {!asking
        ? <button type="button" className={c.leave} onClick={() => setAsking(true)}>Stop this plan</button>
        : (
          <section className={c.confirm} aria-label="Stop this plan">
            <p>Stop the plan? Your khatm place stays where it is.</p>
            <div className={c.actions}>
              <button type="button" className={`${s.soft} ${p.wideSoft}`} onClick={() => setAsking(false)}>Keep going</button>
              <button type="button" className={`${s.soft} ${p.wideSoft}`} disabled={stop.isPending} onClick={() => void stop.mutateAsync(undefined).then(() => navigate('/grow/quran', { replace: true }))}>Stop</button>
            </div>
          </section>
        )}
    </main>
  </>;
}

export function Change({ data, plan }: { data: QuranPlanState; plan: Plan }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const navigate = useNavigate();
  const save = useChangePlanFinish(space, user);
  const current = plan.last_day < data.day ? null : plan.last_day;
  const later = addDays(current ?? data.day, 10);
  const [choice, setChoice] = useState<string>(current ?? later);
  const [other, setOther] = useState(addDays(data.day, 30));
  const [error, setError] = useState('');
  const options = [
    ...(current ? [{ day: current, name: longDay(current), line: `${plan.finish === 'ramadan' ? 'The end of Ramadan' : 'Your finish day now'} · ${pagesADay(data.left, daysTo(data.day, current))} pages a day` }] : []),
    { day: later, name: longDay(later), line: `${current ? '10 days later' : 'In 10 days'} · ${pagesADay(data.left, daysTo(data.day, later))} pages a day` },
  ];
  const chosen = choice === 'other' ? other : choice;
  async function go() {
    setError('');
    try { await save.mutateAsync({ date: chosen }); navigate('/grow/quran/plan', { replace: true }); }
    catch (e) { setError(sayError(e)); }
  }
  return <>
    <SubHeader title="Change the finish day" subline={`Page ${data.page}, ${data.left} pages left`} backTo="/grow/quran/plan" />
    <main className={s.page}>
      <div className={c.list} role="radiogroup" aria-label="Finish by">
        {options.map((o) => (
          <button key={o.day} type="button" role="radio" aria-checked={choice === o.day} className={c.choice} data-chosen={choice === o.day ? '' : undefined}
            style={{ gridTemplateColumns: '1fr auto' }} onClick={() => setChoice(o.day)}>
            <span className={c.choiceWords}><span className={c.choiceName}>{o.name}</span><span className={s.meta}>{o.line}</span></span>
            {o.day === current && <span className={c.days}>Now</span>}
          </button>
        ))}
        <button type="button" role="radio" aria-checked={choice === 'other'} className={c.choice} data-chosen={choice === 'other' ? '' : undefined}
          style={{ gridTemplateColumns: '1fr auto' }} onClick={() => setChoice('other')}>
          <span className={c.choiceWords}><span className={c.choiceName}>Another day</span><span className={s.meta}>{choice === 'other' ? `${pagesADay(data.left, daysTo(data.day, other))} pages a day` : 'You choose the day'}</span></span>
        </button>
      </div>
      {choice === 'other' && (
        <label className={s.field} style={{ paddingLeft: 0 }}>
          <span>Finish by</span>
          <input type="date" className={p.date} value={other} min={data.day} max={addDays(data.day, 730)} onChange={(e) => setOther(e.target.value)} />
        </label>
      )}
      <div className={s.wide}><Button disabled={save.isPending || chosen === current} onClick={() => void go()}>Save</Button></div>
      <p className={s.note}>What you&apos;ve read stays read. Only the pages for each day change.</p>
      {error && <p className={s.error} role="alert">{error}</p>}
    </main>
  </>;
}

export function Waits({ data, plan }: { data: QuranPlanState; plan: Plan }) {
  const { id: space } = useSpace();
  const user = useAuth().user?.id;
  const stop = useStopPlan(space, user);
  const start = useStartPlan(space, user);
  const navigate = useNavigate();
  const [error, setError] = useState('');
  async function now() {
    setError('');
    try {
      await stop.mutateAsync(undefined);
      await start.mutateAsync({ finish: 'ramadan', now: true, split: plan.split, action: plan.action });
      navigate('/grow/quran/plan', { replace: true });
    } catch (e) { setError(sayError(e)); }
  }
  return <>
    <SubHeader title="Finish the Qur'an" subline="This Ramadan" backTo="/grow/quran" />
    <main className={s.page}>
      <span className={s.capsule}>Starts on 1 Ramadan</span>
      <section className={c.today} aria-labelledby="w-h">
        <p className={c.kicker}>Expected {longDay(plan.first_day)}</p>
        <h2 id="w-h" className={c.todayTitle}>Pages {data.page} to {data.page + (plan.share ?? 0) - 1}</h2>
        <p className={s.meta}>{plan.share} pages a day for {plan.days} days</p>
      </section>
      <div className={s.wide}><button type="button" className={`${s.soft} ${p.wideSoft}`} disabled={stop.isPending || start.isPending} onClick={() => void now()}>Start today</button></div>
      <p className={c.status}>About {pagesADay(data.left, daysTo(data.day, plan.last_day))} pages a day, finished by {shortDay(plan.last_day)}.</p>
      <p className={s.note}>If 1 Ramadan comes a day earlier or later, the plan starts then. Until it starts, what you read in the Mushaf moves your khatm place as now, and the plan starts from there.</p>
      {error && <p className={s.error} role="alert">{error}</p>}
    </main>
  </>;
}

export function Finished({ plan }: { plan: Plan }) {
  return <>
    <SubHeader title="Finish the Qur'an" subline={subline(plan.finish)} backTo="/grow/quran" />
    <main className={s.page}>
      <Photo title="The Qur'an, finished" line={`${longDay(plan.starts_on)} to ${longDay(plan.finished_on ?? plan.last_day)}`} />
      <p className={s.label}>What next</p>
      <div className={s.wide}><ButtonLink to="/grow/quran/plan?another">Start another khatm</ButtonLink></div>
      <div className={s.wide}><Link className={`${s.soft} ${p.wideSoft} ${p.softLink}`} to="/grow/quran">Back to the Qur&apos;an</Link></div>
      <p className={s.note}>Your khatm place goes back to page 1 when you start again.</p>
    </main>
  </>;
}

/** The way in, on the Qur'an home, in the Focus slot: the plan running, or a quiet way to start one. */
export function PlanOnHome({ space, user }: { space: string; user: string | undefined }) {
  const plan = useQuranPlan(space, user, quranPlanEnabled);
  if (!quranPlanEnabled || !plan.data) return null;
  return <PlanCard data={plan.data} />;
}
export function PlanCard({ data }: { data: QuranPlanState }) {
  const x = data.plan;
  if (!x || x.finished) {
    return (
      <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-plan">
        <div className={s.homeHead}><h2 id="home-plan">Finish the Qur&apos;an</h2></div>
        <p className={s.meta}>Choose a day, and see the pages for each day</p>
        <div className={s.go}><ButtonLink variant="secondary" to="/grow/quran/plan">Make a plan</ButtonLink></div>
      </section>
    );
  }
  const share = x.share ?? 0;
  const read = x.read ?? 0;
  return (
    <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-plan">
      <div className={s.homeHead}>
        <h2 id="home-plan">{subline(x.finish)}</h2>
        {!x.over && <span className={s.capsule}>{x.waiting ? 'Starts on 1 Ramadan' : x.day_no !== undefined ? `Day ${Math.min(x.day_no, x.days)} of ${x.days}` : ''}</span>}
      </div>
      {!x.waiting && !x.over && !x.excused && <>
        <p className={s.meta}>Today: pages {x.from} to {(x.from ?? 0) + share - 1} · {read} of {share} read</p>
        <div className={s.bar} aria-hidden="true"><span style={{ width: `${share ? Math.round((read / share) * 100) : 0}%` }} /></div>
      </>}
      {x.excused && <p className={s.meta}>No pages today</p>}
      {x.over && <p className={s.meta}>Your finish day has passed</p>}
      <div className={s.go}>
        {!x.waiting && !x.over && !x.excused && read < share
          ? <ButtonLink to={readerAt(data.page)}>Continue at page {data.page}</ButtonLink>
          : <ButtonLink variant="secondary" to="/grow/quran/plan">Open the plan</ButtonLink>}
      </div>
    </section>
  );
}
