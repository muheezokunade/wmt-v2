import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { ButtonLink, Chip, ChipGroup, LoadError, SubHeader } from '../../components/ui';
import { skyEnd } from '../../components/ui/sky';
import { Toggle } from '../../components/ui/Toggle';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { PILLARS } from '../../lib/goals';
import { useProfile } from '../../lib/you';
import { useGoalSimLines } from '../../lib/goalSimRecord';
import { ACTIVITY_WORDS } from '../../lib/simulator/activity';
import { addDays, sameDayMonthsOn, todayFor } from '../../lib/simulator/core';
import { dayAtAge } from '../../lib/simulator/explore';
import { outcome, unitKind } from '../../lib/simulator/general';
import { futureOf, type FutureLine } from '../../lib/simulator/future';
import { hasOwnPace, totalOf, type SimLine } from '../../lib/simulator/projection';
import { aboutWords, amountWords, BOOKED_NOTE, keptWords, wholeDate } from '../../lib/simulator/words';
import { KeepPicker } from './KeepPicker';
import { NumberField } from './NumberField';
import s from './Goals.module.css';
import t from './Simulator2.module.css';

/** GOAL-SIM 3: left out of the build while any of the three switches is off. */
const KeepHeading = import.meta.env.VITE_GOAL_SIMULATOR === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_2 === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_3 === 'true'
  ? lazy(() => import('./HeadingParts').then((m) => ({ default: m.KeepHeading }))) : null;
const ShareHeading = import.meta.env.VITE_GOAL_SIMULATOR === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_2 === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_3 === 'true'
  ? lazy(() => import('./HeadingParts').then((m) => ({ default: m.ShareHeading }))) : null;

/**
 * GOAL-SIM 2: YOUR FUTURE SELF, opened from Goals. Every goal they have, by pillar, on a day they choose. Read once as it
 * opens; nothing is read while they change anything, and nothing here is saved, an age least of all. Only behind both
 * switches.
 */
type When = 'months' | 'year' | 'twelve' | 'five' | 'date' | 'age';
const WHENS: ReadonlyArray<[When, string]> = [['months', '3 months'], ['year', 'End of the year'], ['twelve', 'A year'], ['five', '5 years'], ['date', 'Choose a date'], ['age', 'At an age']];

export function Component() {
  const space = useSpace();
  const auth = useAuth();
  const user = auth.user?.id ?? null;
  const profile = useProfile(user);
  const today = todayFor(new Date(), profile.data?.time_zone);
  const found = useGoalSimLines(space.id, user, today, !profile.isLoading);

  const [when, setWhen] = useState<When>('twelve');
  const [picked, setPicked] = useState<string | null>(null);
  const [age, setAge] = useState<number | null>(null);
  const [then, setThen] = useState<number | null>(null);
  const [all, setAll] = useState<number | null>(null);
  const [each, setEach] = useState<Record<string, number>>({});
  const [out, setOut] = useState<ReadonlySet<string>>(new Set());
  const [extra, setExtra] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<string | null>(null);

  const limit = sameDayMonthsOn(today, 120);
  const atAge = age && then ? dayAtAge(today, age, then) : null;
  const year = `${today.slice(0, 4)}-12-31`;
  const date = when === 'months' ? sameDayMonthsOn(today, 3)
    : when === 'year' ? (addDays(today, 30) < year ? year : `${Number(today.slice(0, 4)) + 1}-12-31`)
      : when === 'twelve' ? sameDayMonthsOn(today, 12)
        : when === 'five' ? sameDayMonthsOn(today, 60)
          : when === 'date' ? picked ?? sameDayMonthsOn(today, 12) : atAge ?? sameDayMonthsOn(today, 12);
  const data = found.data;
  const future = data ? futureOf(data, date, { all, each, out, extra: new Set(Object.keys(extra).filter((k) => extra[k])) }) : null;
  const anyOwn = Boolean(data?.lines.some(hasOwnPace));

  return (
    <>
      <SubHeader title="Your Future Self" backTo="/goals" />
      <div className={t.meet} data-sky-end="" ref={skyEnd}>
        <p>Meet yourself on</p>
        <p className={t.meetDay} aria-live="polite">{wholeDate(date)}</p>
        <p>if you carry these goals on.</p>
      </div>
      <div className={s.body}>
        {KeepHeading && <Suspense fallback={null}><KeepHeading found={data} today={today} /></Suspense>}
        <ChipGroup label="When" single>
          {WHENS.map(([id, name]) => <Chip key={id} mode="radio" selected={when === id} onClick={() => setWhen(id)}>{name}</Chip>)}
        </ChipGroup>
        {when === 'date' && (
          <>
            <label className={s.label} htmlFor="future-date">The day to look at</label>
            <input id="future-date" className={s.input} type="date" min={addDays(today, 1)} max={limit} value={date}
              onChange={(e) => { const d = e.target.value; if (d) setPicked(d > limit ? limit : d <= today ? addDays(today, 1) : d); }} />
          </>
        )}
        {when === 'age' && (
          <>
            <div className={t.field2}>
              <div><NumberField id="future-age" label="Your age now" value={age} onChange={setAge} max={120} help="Only to find the date. It’s never saved, and it’s gone when you leave this page." /></div>
              <div><NumberField id="future-then" label="Age to look at" value={then} onChange={setThen} max={130} help="Up to ten years ahead. The day shown is this day in that year, near enough." /></div>
            </div>
            {age && then && !atAge ? <p className={s.help} role="status" style={{ marginTop: 8 }}>Choose an age one to ten years from now.</p> : null}
          </>
        )}

        {found.isError ? <LoadError what="your goals" reads={[found]} />
          : !future ? <div aria-busy="true" role="status" style={{ minHeight: 280, paddingTop: 20 }}>Getting your goals…</div>
            : !data!.lines.length && !data!.asks.length ? (
              <>
                <p className={s.empty} style={{ marginTop: 20 }}>There’s nothing to look ahead with yet. Add a goal with something you can count, like pages or minutes, and it shows here.</p>
                <ButtonLink to="/goals/new" block>Add a goal</ButtonLink>
              </>
            ) : (
              <>
                <span className={s.label}>How you keep them</span>
                <ChipGroup label="How you keep them" single>
                  <Chip mode="radio" selected={all === null} onClick={() => { setAll(null); setEach({}); }}>{anyOwn ? 'My own pace' : 'As planned, 80%'}</Chip>
                  <Chip mode="radio" selected={all !== null} onClick={() => { setAll(0.8); setEach({}); }}>The same for all</Chip>
                </ChipGroup>
                {all !== null && <KeepPicker id="future-keep" label="How often you keep them" keep={all} own={null} onKeep={(rate) => { setAll(rate); setEach({}); }} />}
                {all !== null && data!.lines.some((l) => l.ownPerDay !== undefined) && <p className={t.foot}>Your page tracker stays at your own pace: it already counts what you really read.</p>}

                {future.pillars.map(({ pillar, lines }) => (
                  <section key={pillar} className={t.pillar} aria-label={PILLARS.find((p) => p.id === pillar)?.label}>
                    <h2 className={t.pillarName}><span className={`${s.dot} ${s[pillar]}`} aria-hidden="true" />{PILLARS.find((p) => p.id === pillar)?.label}</h2>
                    <div className={t.lines}>{lines.map((l) => (
                      <GoalLine key={l.line.key} item={l} open={open === l.line.key} own={each[l.line.key] ?? null} all={all}
                        onOpen={() => setOpen(open === l.line.key ? null : l.line.key)}
                        onIn={(on) => { const next = new Set(out); if (on) next.delete(l.line.key); else next.add(l.line.key); setOut(next); }}
                        onKeep={(rate) => setEach({ ...each, [l.line.key]: rate })} />
                    ))}</div>
                  </section>
                ))}

                {data!.asks.map((a) => (
                  <div key={a.key} className={t.ask}>
                    <p>Your page tracker counts your reading already. Is “{a.counts[0]?.title}” the same reading?</p>
                    <div className={t.askBoth}>
                      <button type="button" className={t.pick} aria-pressed={extra[a.key] === false} onClick={() => setExtra({ ...extra, [a.key]: false })}>The same</button>
                      <button type="button" className={t.pick} aria-pressed={extra[a.key] === true} onClick={() => setExtra({ ...extra, [a.key]: true })}>Extra reading</button>
                    </div>
                    {extra[a.key] === undefined && <p className={t.how}>Until you say, it isn’t added.</p>}
                  </div>
                ))}

                {future.week && (
                  <section className={`${t.card} ${t.time}`}>
                    <h2 className={t.pillarName} style={{ margin: 0 }}>Your week</h2>
                    <p className={t.big}>{timeWords(future.week.minutes)}</p>
                    <p className={t.for}>planned, in the {future.week.of === 1 ? 'goal you count' : `${future.week.of} goals you count`} in time.</p>
                    {future.week.of < future.counted && <p className={t.how}>The others don’t say how long they take, so they aren’t in it.</p>}
                  </section>
                )}

                {ShareHeading && (
                  <Suspense fallback={null}>
                    <div style={{ marginTop: 16 }}><ShareHeading lines={future.pillars.flatMap((p) => p.lines).filter((l) => !l.out).map((l) => l.projection)} today={today} /></div>
                  </Suspense>
                )}

                <p className={t.foot}>{BOOKED_NOTE} The five prayers aren’t counted here.</p>
                <p className={t.foot}>Looking ahead changes nothing in your goals. Small actions add up.</p>
              </>
            )}
      </div>
    </>
  );
}

function GoalLine({ item, open, own, all, onOpen, onIn, onKeep }: {
  item: FutureLine; open: boolean; own: number | null; all: number | null; onOpen: () => void; onIn: (on: boolean) => void; onKeep: (rate: number) => void;
}) {
  const { line, projection: p, out } = item;
  const title = line.goal?.title ?? 'Your Qur’an reading';
  const books = line.activity === 'general' && unitKind(line.unit) === 'pages' ? outcome(totalOf(p), line.unit) : null;
  return (
    <div className={t.goalLine} data-out={out ? '' : undefined}>
      <div>
        <button type="button" className={t.look} aria-expanded={open} onClick={onOpen}>
          <span className={t.big}>{out ? 'Left out' : `About ${totalWords(totalOf(p), line.unit)}`}</span>{' '}
          <span className={t.for}>{title}</span>{' '}
          <span className={t.how}>{!out && `${ACTIVITY_WORDS[line.activity]} ${howWords(item)} `}<span className={t.more}>{open ? 'Close' : 'Look closer'}</span></span>
        </button>
        {open && (
          <div className={t.closer}>
            {line.recorded.amount > 0 && <p className={t.how}>{amountWords(line.recorded.amount, line.unit)} logged since 1 January, and about {aboutWords(p.projected, line.unit)} still to come.</p>}
            {books && <p className={t.how}>That’s about {books.text}.</p>}
            {p.capped && <p className={t.how}>That’s the whole Mushaf, so it stops there.</p>}
            {line.counts.length > 1 && <p className={t.how}>From {line.counts.map((c) => c.title).join(' and ')}.</p>}
            {line.ownPerDay === undefined && <KeepPicker id={`keep-${line.key}`} label="How often you keep this one" keep={own ?? all ?? line.ownRate ?? 0.8} own={line.ownRate} onKeep={onKeep} />}
            <p style={{ margin: '10px 0 0' }}><Link className={s.textLink} to={simulateLink(line)}>Simulate this one</Link></p>
          </div>
        )}
      </div>
      <Toggle compact title={`Count ${title}`} checked={!out} onChange={onIn} />
    </div>
  );
}

function howWords({ line, projection: p }: FutureLine): string {
  if (line.ownPerDay !== undefined) return 'At your own pace, from your page tracker.';
  const daily = line.counts.every((c) => c.schedule.kind === 'daily');
  return p.basis === 'own' ? `At your own pace, ${keptWords(p.rate ?? 0, daily)}.` : `From your plan, keeping ${keptWords(p.rate ?? 0, daily)}.`;
}

/** Minutes are said in hours once there are a few of them; everything else in its own unit. */
const totalWords = (n: number, unit: string) => (unitKind(unit) === 'minutes' && n >= 180 ? aboutWords(n / 60, 'hours') : aboutWords(n, unit));
const simulateLink = (line: SimLine) => (line.goal ? `/goals/simulate?goal=${line.goal.id}` : '/goals/simulate?quran');

/** "About 3 hours 20 minutes". */
function timeWords(minutes: number): string {
  const all = Math.round(minutes);
  const h = Math.floor(all / 60), m = all % 60;
  return `About ${[h && `${h} ${h === 1 ? 'hour' : 'hours'}`, (m || !h) && `${m} ${m === 1 ? 'minute' : 'minutes'}`].filter(Boolean).join(' ')}`;
}
