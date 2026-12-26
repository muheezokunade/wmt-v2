import { useParams } from 'react-router-dom';
import { BottomNav, Button, SubHeader } from '../../components/ui';
import { firstAyahOfPage, juzPages } from '../../lib/quranIndex';
import { surahName } from '../../lib/surahNames';
import { Photo } from '../quran/FocusNight';
import q from '../quran/Quran.module.css';
import s from './FocusNightPreview.module.css';
import c from '../quran/Challenges.module.css';

/**
 * FOCUS part 4 pictures (c4-ramadan; plan be67dc81, Reviewer #830 26 Dec): Ramadan, before any code. Made-up members of
 * a made-up family, no sign-in, nothing saved; the look is the challenges'. Today is Thursday 7 January 2027 for the
 * countdown, and a day in Ramadan for the rest. Ramadan 1448 is expected Monday 8 February to Monday 8 March
 * (private.ramadan_periods; it moves with the moon). No streak, no reward words. In the family khatm, the family sees
 * who has finished each juz, never who hasn't, and never who took a juz that isn't finished.
 *   /dev/ramadan                 Ramadan: the countdown, your plan, the family khatm, the last ten nights
 *   /dev/ramadan/khatm           The family khatm: 30 juz, finished by name, being read, or open
 *   /dev/ramadan/take            Taking an open juz
 *   /dev/ramadan/mine            Her own juz: 6 of 20 pages read
 *   /dev/ramadan/open-again      Her juz freed after 3 days with nothing read: only she sees it
 *   /dev/ramadan/nights          The last ten nights
 *   /dev/ramadan/together        The family finished the Qur'an together
 * The way in, on the Qur'an home: /dev/quran?focus=ramadan.
 */
export function Component() {
  const { screen } = useParams();
  if (screen === 'khatm') return <Khatm />;
  if (screen === 'take') return <Khatm take />;
  if (screen === 'mine') return <Mine />;
  if (screen === 'open-again') return <Mine freed />;
  if (screen === 'nights') return <Nights />;
  if (screen === 'together') return <Together />;
  return <Ramadan />;
}

function Screen({ children }: { children: React.ReactNode }) {
  return <div className={s.shell}>{children}<div className={s.dock}><BottomNav at="/grow" /></div></div>;
}
const Soft = ({ children }: { children: React.ReactNode }) =>
  <button type="button" className={s.soft} style={{ width: '100%', minHeight: 48, borderRadius: 18 }}>{children}</button>;
const Check = ({ size = 16 }: { size?: number }) =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>;

function Ramadan() {
  return (
    <Screen>
      <SubHeader title="Ramadan" subline="Expected Monday 8 February" backTo="/dev/quran?focus=ramadan" />
      <main className={s.page}>
        <Photo photo="crescent" title="32 days to Ramadan" line="Expected Monday 8 February, if the moon is seen" />
        <section className={c.today} aria-labelledby="plan-h">
          <p className={c.kicker}>Your plan</p>
          <h2 id="plan-h" className={c.todayTitle}>Finish the Qur&apos;an this Ramadan</h2>
          <p className={s.meta}>From page 134 · about 17 pages a day</p>
          <div className={s.go}><Soft>Make a plan</Soft></div>
        </section>
        <section className={c.today} aria-labelledby="fam-h">
          <p className={c.kicker}>With Falah</p>
          <h2 id="fam-h" className={c.todayTitle}>A khatm together</h2>
          <p className={s.meta}>30 juz shared between you. Each of you takes one or more.</p>
          <div className={s.go}><Soft>Open the family khatm</Soft></div>
        </section>
        <section className={c.today} aria-labelledby="nights-h">
          <p className={c.kicker}>Expected from Saturday 27 February</p>
          <h2 id="nights-h" className={c.todayTitle}>The last ten nights</h2>
          <p className={s.meta}>Tonight&apos;s recitation each night, then your khatm</p>
        </section>
        <p className={s.note}>The dates follow the moon: if Ramadan starts a day earlier or later, everything here moves with it.</p>
      </main>
    </Screen>
  );
}

// The family khatm, on Ramadan's 12th day: 12 juz finished, 9 being read, 9 open. Names only on finished juz.
const FINISHED: Record<number, string> = { 1: 'Khadija', 2: 'Aisha', 3: 'Umar', 4: 'Khadija', 5: 'Aisha', 6: 'Yusuf', 8: 'Umar', 9: 'Aisha', 10: 'Khadija', 11: 'Yusuf', 12: 'Aisha', 13: 'Umar' };
const READING = new Set([14, 15, 16, 17, 18, 19, 20, 21]);
const MINE = 7;
/** A juz's pages, from the Mushaf's own table: never typed. */
const juz = (j: number) => { const from = juzPages[j - 1]!; const to = j < 30 ? juzPages[j]! - 1 : 604; return { from, to, pages: to - from + 1 }; };
const surahAt = (page: number) => surahName(firstAyahOfPage(page) ?? '1:1');
const M = juz(MINE);
const AT = M.from + 6;

function Khatm({ take = false }: { take?: boolean }) {
  const done = Object.keys(FINISHED).length;
  return (
    <Screen>
      <SubHeader title="A khatm together" subline="With Falah · Ramadan" backTo="/dev/ramadan" />
      <main className={s.page}>
        <span className={s.capsule}>{done} of 30 juz finished</span>
        <section className={c.today} aria-labelledby="mine-h">
          <p className={c.kicker}>Your juz</p>
          <h2 id="mine-h" className={c.todayTitle}>Juz {MINE}</h2>
          <p className={s.meta}>Pages {M.from} to {M.to} · 6 of {M.pages} read</p>
          <div className={s.bar} aria-hidden="true"><span style={{ width: `${Math.round((6 / M.pages) * 100)}%` }} /></div>
          <div className={s.go}><Button>Continue at page {AT}</Button></div>
        </section>
        <p className={s.label}>All 30</p>
        <ol className={c.days7} aria-label="All 30 juz">
          {Array.from({ length: 30 }, (_, i) => i + 1).map((j) => {
            const who = FINISHED[j];
            const state = who ? 'done' : j === MINE ? 'today' : READING.has(j) ? 'later' : 'open';
            return (
              <li key={j} className={c.day} data-state={state === 'open' ? 'later' : state}>
                <span className={c.dayMark}>{who ? <Check /> : j}</span>
                <span className={c.dayWords}>
                  <span className={c.dayName}>Juz {j}</span>
                  <span className={s.meta}>{who ? `Finished by ${who}` : j === MINE ? 'You are reading it' : READING.has(j) ? 'Being read' : 'Open'}</span>
                </span>
              </li>
            );
          }).slice(0, take ? 30 : 30)}
        </ol>
        <p className={s.note}>Only finished juz show a name.</p>
      </main>
      {take && (
        <div className={c.sheetBack}>
          <section className={c.sheet} role="dialog" aria-modal="true" aria-labelledby="take-h">
            <span className={c.grip} aria-hidden="true" />
            <h2 id="take-h" className={c.sheetTitle}>Juz 22</h2>
            <p className={s.meta}>Pages {juz(22).from} to {juz(22).to} · {juz(22).pages} pages</p>
            <div className={s.wide}><Button>Take juz 22</Button></div>
            <p className={c.sheetNote}>It&apos;s yours to read. If 3 days pass with nothing read, not counting days you&apos;re excused, it opens again for the family.</p>
            <button type="button" className={c.leave}>Not now</button>
          </section>
        </div>
      )}
    </Screen>
  );
}

function Mine({ freed = false }: { freed?: boolean }) {
  return (
    <Screen>
      <SubHeader title={`Juz ${MINE}`} subline="With Falah · Ramadan" backTo="/dev/ramadan/khatm" />
      <main className={s.page}>
        {freed && (
          <section className={c.private} aria-label="Only you see this">
            <span className={c.icon} aria-hidden="true">i</span>
            <div>
              <p className={c.privateTitle}>This juz is open again</p>
              <p className={s.meta}>What you read is kept: 6 of {M.pages} pages. Take it back to carry on, if nobody else has. Only you see this.</p>
            </div>
          </section>
        )}
        <section className={c.today} aria-labelledby="j-h">
          <p className={c.kicker}>{freed ? 'Open' : 'Your juz'}</p>
          <h2 id="j-h" className={c.todayTitle}>Pages {M.from} to {M.to}</h2>
          <p className={s.meta}>{M.pages} pages · 6 read · Surah {surahAt(AT)}</p>
          <div className={s.bar} aria-hidden="true"><span style={{ width: `${Math.round((6 / M.pages) * 100)}%` }} /></div>
          <div className={s.go}><Button>{freed ? 'Take it back' : `Continue at page ${AT}`}</Button></div>
        </section>
        {!freed && <div className={s.go}><Soft>Give it back to the family</Soft></div>}
        <p className={s.note}>Reading your juz doesn&apos;t move your own khatm place.</p>
      </main>
    </Screen>
  );
}

function Nights() {
  const nights = [21, 22, 23, 24, 25, 26, 27, 28, 29, 30];
  return (
    <Screen>
      <SubHeader title="The last ten nights" subline="Ramadan" backTo="/dev/ramadan" />
      <main className={s.page}>
        <span className={s.capsule}>Night 23</span>
        <section className={c.today} aria-labelledby="t-h">
          <p className={c.kicker}>Tonight</p>
          <h2 id="t-h" className={c.todayTitle}>Tonight&apos;s recitation</h2>
          <p className={s.meta}>Al-Mulk · As-Sajdah · the last two ayat of Al-Baqarah</p>
          <div className={s.go}><Button>Start Al-Mulk</Button></div>
        </section>
        <section className={c.today} aria-labelledby="k-h">
          <p className={c.kicker}>Then</p>
          <h2 id="k-h" className={c.todayTitle}>Carry on with your khatm</h2>
          <p className={s.meta}>Juz {MINE} with Falah · pages {AT} to {M.to}</p>
          <div className={s.go}><Soft>Continue at page {AT}</Soft></div>
        </section>
        <p className={s.label}>The ten nights</p>
        <p className={s.meta} style={{ margin: 0 }}>The odd nights are marked.</p>
        <ol className={c.days7} aria-label="The ten nights">
          {nights.map((n) => (
            <li key={n} className={c.day} data-state={n < 23 ? 'done' : n === 23 ? 'today' : 'later'}>
              <span className={c.dayMark}>{n < 23 ? <Check /> : n}</span>
              <span className={c.dayWords} style={{ gridAutoFlow: 'column', justifyContent: 'start', alignItems: 'center', gap: 8 }}>
                <span className={c.dayName}>{n === 23 ? 'Tonight' : `Night ${n}`}</span>
                {n % 2 === 1 && <span role="img" aria-label="an odd night" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)', display: 'inline-block' }} />}
              </span>
            </li>
          ))}
        </ol>
        <p className={s.note}>If you miss a night, carry on with the next one.</p>
      </main>
    </Screen>
  );
}

function Together() {
  // The family's 30, then those who read, in alphabetical order: no counts, so no ranking and no last place.
  return (
    <Screen>
      <SubHeader title="A khatm together" subline="With Falah · Ramadan" backTo="/dev/ramadan" />
      <main className={s.page}>
        <Photo photo="crescent" title="The Qur'an, finished together" line="Falah · all 30 juz" />
        <section className={c.people} aria-labelledby="who-h">
          <p className={c.kicker} id="who-h">Read by</p>
          {['Aisha', 'Khadija', 'Umar', 'You', 'Yusuf'].map((name) => (
            <div className={c.person} key={name}>
              <span className={c.face} aria-hidden="true">{name.slice(0, 2).toUpperCase()}</span>
              <div className={c.personWords}><p className={c.personName}>{name}</p></div>
            </div>
          ))}
        </section>
        <div className={s.go}><Soft>Back to Ramadan</Soft></div>
      </main>
    </Screen>
  );
}

/** The way in, on the Qur'an home, in the Focus slot. */
export function RamadanOnHome() {
  return (
    <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-ramadan">
      <div className={s.homeHead}><h2 id="home-ramadan">Ramadan</h2><span className={s.capsule}>In 32 days</span></div>
      <p className={s.meta}>Expected Monday 8 February · a plan, a khatm with Falah, and the last ten nights</p>
      <div className={s.go}><Soft>Get ready for Ramadan</Soft></div>
    </section>
  );
}
