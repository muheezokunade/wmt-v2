import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { BottomNav, Button, SubHeader, Toggle } from '../../components/ui';
import { firstAyahOfPage } from '../../lib/quranIndex';
import { surahName } from '../../lib/surahNames';
import { Photo } from '../quran/FocusNight';
import q from '../quran/Quran.module.css';
import s from './FocusNightPreview.module.css';
import c from '../quran/Challenges.module.css';

/**
 * FOCUS part 3 pictures (c4-quran-plan; Reviewer, #830 26 Dec 15:00, 17:27 and 18:00): a plan to finish the Qur'an,
 * before any code. Made-up progress, no sign-in, nothing saved; the look is the challenges'. Unlike a challenge, a plan
 * reads on from her khatm place and moves it. No streak, no reward words, and the words never say why a share changed.
 *   /dev/quran-plan              Choose when to finish: This Ramadan (expected 1 Ramadan), in 30 days, or by a date
 *   /dev/quran-plan/split        …with "Read it after the prayers" on
 *   /dev/quran-plan/today        The plan: today's pages from her khatm place, 5 read
 *   /dev/quran-plan/prayers      The same, in five parts after the prayers
 *   /dev/quran-plan/behind       The days left take a page more each; the end stays (This Ramadan, By a date)
 *   /dev/quran-plan/change       Change the finish day, so a heavy share can be made lighter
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
  if (screen === 'change') return <Change />;
  if (screen === 'waits') return <Waits />;
  if (screen === 'finished') return <Finished />;
  return <Choose />;
}

// Her khatm place is page 134 when she makes the plan, so 471 pages are left. 1 Ramadan 1448 is expected on Monday
// 8 February and the month to end on Monday 8 March (private.ramadan_periods; it moves with the moon): 29 days.
// Today, Day 1, she has read 5 of today's 17, so her khatm place is page 139 with 466 left.
const START = 134;
const LEFT = 604 - START + 1;
const perDay = (pages: number, days: number) => Math.ceil(pages / days);
const READ = 5;
const AT = START + READ;
/** The surah of a page, from the Mushaf's own table: page 139 is still Al-An'am; Al-A'raf starts on 151. */
const surahOf = (page: number) => surahName(firstAyahOfPage(page) ?? '1:1');

function Screen({ children }: { children: React.ReactNode }) {
  return <div className={s.shell}>{children}<div className={s.dock}><BottomNav at="/grow" /></div></div>;
}
const Soft = ({ children }: { children: React.ReactNode }) =>
  <button type="button" className={s.soft} style={{ width: '100%', minHeight: 48, borderRadius: 18 }}>{children}</button>;

function Choose({ split = false }: { split?: boolean }) {
  const [prayers, setPrayers] = useState(split);
  const options = [
    { id: 'ramadan', name: 'This Ramadan', line: `From 1 Ramadan, expected Monday 8 February · about ${perDay(LEFT, 29)} pages a day`, chosen: true },
    { id: 'thirty', name: 'In 30 days', line: `By Saturday 6 February · about ${perDay(LEFT, 30)} pages a day` },
    { id: 'date', name: 'By a date', line: 'You choose the day' },
  ];
  return (
    <Screen>
      <SubHeader title="Finish the Qur'an" subline={`From page ${START}, where you are`} backTo="/dev/quran?focus=no-plan" />
      <main className={s.page}>
        <Photo title="Your khatm" line={`${LEFT} pages left, from Surah ${surahOf(START)}`} />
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
        <div className={c.today}>
          <Toggle title="Read it after the prayers" subline="Today’s pages in five parts, after each prayer" checked={prayers} onChange={setPrayers} />
        </div>
        <div className={s.go}><Button>Start on 1 Ramadan</Button></div>
        <div className={s.go}><Soft>Start today</Soft></div>
        <p className={c.status}>Finish by 8 March, starting now.</p>
        <p className={s.note}>Reading here moves your khatm place, as the Mushaf does.</p>
      </main>
    </Screen>
  );
}

const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
const Check = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>;

function Plan({ prayers = false, behind = false }: { prayers?: boolean; behind?: boolean }) {
  // Behind: on Day 4 her place is 151 (454 left over the 26 days left), so the days left take 18 instead of 17.
  const from = behind ? 151 : START;
  const today = behind ? perDay(604 - 151 + 1, 26) : perDay(LEFT, 29);
  const read = behind ? 0 : READ;
  const at = from + read;
  // In five parts, cut at page ends: 5, 3, 3, 3, 3 pages; the first (after Fajr) is the 5 she has read.
  const sizes = [5, 3, 3, 3, 3];
  const slices = sizes.map((n, i) => { const start = from + sizes.slice(0, i).reduce((a, b) => a + b, 0); return [start, start + n - 1] as const; });
  return (
    <Screen>
      <SubHeader title="Finish the Qur'an" subline="This Ramadan" backTo="/dev/quran?focus=plan" />
      <main className={s.page}>
        <span className={s.capsule}>{behind ? 'Day 4 of 29' : 'Day 1 of 29'}</span>
        <section className={c.today} aria-labelledby="today-h">
          <p className={c.kicker}>Today</p>
          <h2 id="today-h" className={c.todayTitle}>Pages {from} to {from + today - 1}</h2>
          <p className={s.meta}>{today} pages · {read} read · Surah {surahOf(at)}</p>
          <div className={s.bar} role="progressbar" aria-label="Today's pages" aria-valuemin={0} aria-valuemax={today} aria-valuenow={read}><span style={{ width: `${Math.round((read / today) * 100)}%` }} /></div>
          {!prayers && <div className={s.go}><Button>{read ? `Continue at page ${at}` : `Open the Mushaf at page ${at}`}</Button></div>}
        </section>

        {prayers && (
          <ol className={c.days7} aria-label="After the prayers">
            {PRAYERS.map((p, i) => (
              <li key={p} className={c.day} data-state={i === 0 ? 'done' : i === 1 ? 'today' : 'later'}>
                <span className={c.dayMark}>{i === 0 ? <Check /> : i + 1}</span>
                <span className={c.dayWords}><span className={c.dayName}>After {p}</span><span className={s.meta}>Pages {slices[i]![0]} to {slices[i]![1]}</span></span>
              </li>
            ))}
          </ol>
        )}
        {prayers && <div className={s.go}><Button>Read after Dhuhr: page {slices[1]![0]}</Button></div>}

        {behind && (
          <section className={c.private} aria-label="Only you see this">
            <span className={c.icon} aria-hidden="true">i</span>
            <p className={s.meta} style={{ margin: 0 }}>The days left take {today} pages instead of {perDay(LEFT, 29)}, so you still finish on Monday 8 March. Only you see this.</p>
          </section>
        )}

        <section className={c.people} aria-labelledby="where-h">
          <p className={c.kicker} id="where-h">Your khatm</p>
          <p className={c.personName} style={{ margin: 0 }}>Page {at} of 604</p>
          <div className={s.bar} aria-hidden="true"><span style={{ width: `${Math.round((at / 604) * 100)}%` }} /></div>
          <p className={s.meta}>{604 - at + 1} pages left · by Monday 8 March</p>
        </section>
        <p className={s.note}>Ticks &ldquo;Read the Qur&apos;an&rdquo; on Today when today&apos;s pages are read.</p>
        <div className={s.go}><Soft>Change the finish day</Soft></div>
      </main>
    </Screen>
  );
}

/** Change the finish day: a later day makes each day lighter. */
function Change() {
  const left = 604 - AT + 1;
  const options = [
    { name: 'Monday 8 March', line: `The end of Ramadan · ${perDay(left, 29)} pages a day`, chosen: true },
    { name: 'Thursday 18 March', line: `10 days later · ${perDay(left, 39)} pages a day` },
    { name: 'Another day', line: 'You choose the day' },
  ];
  return (
    <Screen>
      <SubHeader title="Change the finish day" subline={`Page ${AT}, ${left} pages left`} backTo="/dev/quran-plan/today" />
      <main className={s.page}>
        <ul className={c.list} aria-label="Finish by">
          {options.map((o) => (
            <li key={o.name}>
              <button type="button" className={c.choice} data-chosen={o.chosen ? '' : undefined} style={{ gridTemplateColumns: '1fr auto' }}>
                <span className={c.choiceWords}><span className={c.choiceName}>{o.name}</span><span className={s.meta}>{o.line}</span></span>
                {o.chosen && <span className={c.days}>Now</span>}
              </button>
            </li>
          ))}
        </ul>
        <div className={s.go}><Button>Save</Button></div>
        <p className={s.note}>What you&apos;ve read stays read. Only the pages for each day change.</p>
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
          <p className={c.kicker}>Expected Monday 8 February</p>
          <h2 id="w-h" className={c.todayTitle}>Pages {START} to {START + perDay(LEFT, 29) - 1}</h2>
          <p className={s.meta}>{perDay(LEFT, 29)} pages a day for 29 days</p>
        </section>
        <div className={s.go}><Soft>Start today</Soft></div>
        <p className={c.status}>Finish by 8 March, starting now.</p>
        <p className={s.note}>If 1 Ramadan comes a day earlier or later, the plan starts then. Until it starts, what you read in the Mushaf moves your khatm place as now, and the plan starts from there.</p>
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
        <div className={s.go}><Soft>Back to the Qur&apos;an</Soft></div>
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
  const today = perDay(LEFT, 29);
  return (
    <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-plan">
      <div className={s.homeHead}><h2 id="home-plan">This Ramadan</h2><span className={s.capsule}>Day 1 of 29</span></div>
      <p className={s.meta}>Today: pages {START} to {START + today - 1} · {READ} of {today} read</p>
      <div className={s.bar} aria-hidden="true"><span style={{ width: `${Math.round((READ / today) * 100)}%` }} /></div>
      <div className={s.go}><Button>Continue at page {AT}</Button></div>
    </section>
  );
}
