import { useParams } from 'react-router-dom';
import { BottomNav, Button, SubHeader } from '../../components/ui';
import { Photo } from '../quran/FocusNight';
import q from '../quran/Quran.module.css';
import s from './FocusNightPreview.module.css';
import c from '../quran/Challenges.module.css';

/**
 * FOCUS part 3 pictures (c4-quran-plan; Reviewer, #830 26 Dec 15:00 and 17:27): a plan to finish the Qur'an, before any
 * code. Made-up progress, no sign-in, nothing saved; the look is the challenges' (the app's own colours and sky, shades
 * and no lines, 18px corners). Unlike a challenge, a plan reads on from her khatm place and moves it. No streak, no
 * reward words; a day missed only makes the days left a little longer.
 *   /dev/quran-plan              Choose when to finish: This Ramadan, in 30 days, or by a date
 *   /dev/quran-plan/split        …and whether to read it in five parts, after each prayer
 *   /dev/quran-plan/today        The plan: today's pages, from her khatm place
 *   /dev/quran-plan/prayers      The same, in five parts after the prayers
 *   /dev/quran-plan/behind       Two days with less read: the days left take a page more each, the end stays
 *   /dev/quran-plan/waits        Before 1 Ramadan: it starts then, with "Start today" beside it
 *   /dev/quran-plan/finished     The Qur'an finished, and what next
 * The way in, on the Qur'an home: /dev/quran?focus=plan (a plan running) and /dev/quran?focus=no-plan.
 */
export function Component() {
  const { screen } = useParams();
  if (screen === 'split') return <Choose split />;
  if (screen === 'today') return <Plan />;
  if (screen === 'prayers') return <Plan prayers />;
  if (screen === 'behind') return <Plan behind />;
  if (screen === 'waits') return <Waits />;
  if (screen === 'finished') return <Finished />;
  return <Choose />;
}

// Her khatm place is page 134; the Mushaf has 604 pages, so 471 are left. Ramadan 1448 is Monday 8 February to
// Monday 8 March 2027 (private.ramadan_periods): 29 days.
const LEFT = 604 - 134 + 1;
const perDay = (days: number) => Math.ceil(LEFT / days);

function Screen({ children }: { children: React.ReactNode }) {
  return <div className={s.shell}>{children}<div className={s.dock}><BottomNav at="/grow" /></div></div>;
}

function Choose({ split = false }: { split?: boolean }) {
  const options = [
    { id: 'ramadan', name: 'This Ramadan', line: `From 1 Ramadan, Monday 8 February · about ${perDay(29)} pages a day`, chosen: true },
    { id: 'thirty', name: 'In 30 days', line: `By Saturday 6 February · about ${perDay(30)} pages a day` },
    { id: 'date', name: 'By a date', line: 'You choose the day' },
  ];
  return (
    <Screen>
      <SubHeader title="Finish the Qur'an" subline="From page 134, where you are" backTo="/dev/quran?focus=no-plan" />
      <main className={s.page}>
        <Photo title="Your khatm" line={`${LEFT} pages left, from Surah Al-An'am`} />
        <p className={s.label}>When do you want to finish?</p>
        <ul className={c.list} aria-label="When">
          {options.map((o) => (
            <li key={o.id}>
              <button type="button" className={c.choice} data-chosen={o.chosen ? '' : undefined} style={{ gridTemplateColumns: '1fr auto' }}>
                <span className={c.choiceWords}><span className={c.choiceName}>{o.name}</span><span className={s.meta}>{o.line}</span></span>
                {o.chosen && <span className={c.days}>Chosen</span>}
              </button>
            </li>
          ))}
        </ul>
        <label className={c.choice} style={{ gridTemplateColumns: '1fr auto', cursor: 'default' }}>
          <span className={c.choiceWords}><span className={c.choiceName}>Read it after the prayers</span><span className={s.meta}>Today&apos;s pages in five parts, after each prayer</span></span>
          <input type="checkbox" defaultChecked={split} style={{ width: 22, height: 22 }} aria-label="Read it after the prayers" />
        </label>
        <div className={s.go}><Button>Start on 1 Ramadan</Button></div>
        <div className={s.go}><button type="button" className={s.soft} style={{ width: '100%', minHeight: 48, borderRadius: 18 }}>Start today</button></div>
        <p className={s.note}>Reading here moves your khatm place, as the Mushaf does. Excused days wait for you: nobody is told.</p>
      </main>
    </Screen>
  );
}

const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

function Plan({ prayers = false, behind = false }: { prayers?: boolean; behind?: boolean }) {
  // Day 1 of 29: today is pages 134 to 150. Behind: only 17 read in three days, so the 454 left
  // over the 26 days left take 18 a day.
  const today = behind ? Math.ceil((604 - 151 + 1) / 26) : perDay(29);
  const from = behind ? 151 : 134;
  const read = behind ? 0 : 5;
  const slices = [4, 4, 3, 3, 3].reduce<Array<[number, number]>>((all, n) => { const start = all.length ? all[all.length - 1]![1] + 1 : from; return [...all, [start, start + n - 1]]; }, []);
  return (
    <Screen>
      <SubHeader title="Finish the Qur'an" subline="This Ramadan" backTo="/dev/quran?focus=plan" />
      <main className={s.page}>
        <span className={s.capsule}>{behind ? 'Day 4 of 29' : 'Day 1 of 29'}</span>
        <section className={c.today} aria-labelledby="today-h">
          <p className={c.kicker}>Today</p>
          <h2 id="today-h" className={c.todayTitle}>Pages {from} to {from + today - 1}</h2>
          <p className={s.meta}>{today} pages · {read} read · Surah Al-A&apos;raf</p>
          <div className={s.bar} role="progressbar" aria-label="Today's pages" aria-valuemin={0} aria-valuemax={today} aria-valuenow={read}><span style={{ width: `${Math.round((read / today) * 100)}%` }} /></div>
          {!prayers && <div className={s.go}><Button>{read ? `Continue at page ${from + read}` : `Open the Mushaf at page ${from}`}</Button></div>}
        </section>

        {prayers && (
          <ol className={c.days7} aria-label="After the prayers">
            {PRAYERS.map((p, i) => (
              <li key={p} className={c.day} data-state={i === 0 ? 'done' : i === 1 ? 'today' : 'later'}>
                <span className={c.dayMark}>{i === 0 ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg> : i + 1}</span>
                <span className={c.dayWords}><span className={c.dayName}>After {p}</span><span className={s.meta}>Pages {slices[i]![0]} to {slices[i]![1]}</span></span>
              </li>
            ))}
          </ol>
        )}
        {prayers && <div className={s.go}><Button>Read after Dhuhr: page {slices[1]![0]}</Button></div>}

        {behind && (
          <section className={c.private} aria-label="Only you see this">
            <span className={c.icon} aria-hidden="true">i</span>
            <div>
              <p className={c.privateTitle}>A page more each day</p>
              <p className={s.meta}>Some days had less read, so the days left take {today} pages instead of {perDay(29)}. You still finish on Monday 8 March. Only you see this.</p>
            </div>
          </section>
        )}

        <section className={c.people} aria-labelledby="where-h">
          <p className={c.kicker} id="where-h">Your khatm</p>
          <p className={c.personName} style={{ margin: 0 }}>Page {from} of 604</p>
          <div className={s.bar} aria-hidden="true"><span style={{ width: `${Math.round((from / 604) * 100)}%` }} /></div>
          <p className={s.meta}>{604 - from + 1} pages left · by Monday 8 March</p>
        </section>
        <p className={s.note}>Ticks &ldquo;Read the Qur&apos;an&rdquo; on Today when today&apos;s pages are read.</p>
      </main>
    </Screen>
  );
}

function Waits() {
  return (
    <Screen>
      <SubHeader title="Finish the Qur'an" subline="This Ramadan" backTo="/dev/quran?focus=plan" />
      <main className={s.page}>
        <span className={s.capsule}>Starts on 1 Ramadan</span>
        <section className={c.today} aria-labelledby="w-h">
          <p className={c.kicker}>Monday 8 February</p>
          <h2 id="w-h" className={c.todayTitle}>Pages 134 to {134 + perDay(29) - 1}</h2>
          <p className={s.meta}>{perDay(29)} pages a day for 29 days</p>
        </section>
        <div className={s.go}><button type="button" className={s.soft} style={{ width: '100%', minHeight: 48, borderRadius: 18 }}>Start today</button></div>
        <p className={s.note}>Until then, what you read in the Mushaf moves your khatm place as now, and the plan starts from there.</p>
      </main>
    </Screen>
  );
}

function Finished() {
  return (
    <Screen>
      <SubHeader title="Finish the Qur'an" subline="This Ramadan" backTo="/dev/quran?focus=plan" />
      <main className={s.page}>
        <Photo title="The Qur'an, finished" line="Monday 8 February to Saturday 6 March" />
        <p className={s.label}>What next</p>
        <div className={s.go}><Button>Start another khatm</Button></div>
        <div className={s.go}><button type="button" className={s.soft} style={{ width: '100%', minHeight: 48, borderRadius: 18 }}>Back to the Qur&apos;an</button></div>
        <p className={s.note}>Your khatm place goes back to page 1 when you start again.</p>
      </main>
    </Screen>
  );
}

/** The way in, on the Qur'an home: the plan running, or a quiet way to start one. */
export function PlanOnHome({ running }: { running: boolean }) {
  if (!running) {
    return (
      <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-plan">
        <div className={s.homeHead}><h2 id="home-plan">Finish the Qur&apos;an</h2></div>
        <p className={s.meta}>Choose a day, and see the pages for each day</p>
        <div className={s.go}><Button variant="secondary">Make a plan</Button></div>
      </section>
    );
  }
  return (
    <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-plan">
      <div className={s.homeHead}><h2 id="home-plan">This Ramadan</h2><span className={s.capsule}>Day 1 of 29</span></div>
      <p className={s.meta}>Today: pages 134 to {134 + perDay(29) - 1} · 5 of {perDay(29)} read</p>
      <div className={s.bar} aria-hidden="true"><span style={{ width: `${Math.round((5 / perDay(29)) * 100)}%` }} /></div>
      <div className={s.go}><Button>Continue at page 139</Button></div>
    </section>
  );
}
