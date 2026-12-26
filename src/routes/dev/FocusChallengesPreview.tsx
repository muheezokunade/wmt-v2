import { useParams } from 'react-router-dom';
import { BottomNav, Button, SubHeader } from '../../components/ui';
import { pageForAyah } from '../../lib/quranIndex';
import q from '../quran/Quran.module.css';
import s from './FocusNightPreview.module.css';
import c from './FocusChallengesPreview.module.css';

/**
 * FOCUS part 2 pictures (Reviewer, #830 26 Dec 03:56): Qur'an challenges, alone, with a buddy or with a family, before
 * any code. Made-up people and progress, no sign-in, nothing saved; the look is focus-night's (the app's own colours and
 * sky, shades and no lines, 18px corners). Photos are placeholders (no living things). No ayah is shown, only names and
 * numbers; pages come from the Mushaf's own page numbers. No coins, no reward words, no streak that falls back.
 *   /dev/focus-challenges              Choose a challenge
 *   /dev/focus-challenges/who          …then who it's with (one choice at a time)
 *   /dev/focus-challenges/alone        Day 4 of 7, today's part first
 *   /dev/focus-challenges/buddy        With a buddy who finished today, and "Say salaam"
 *   /dev/focus-challenges/buddy-quiet  The same buddy before they've read: nothing in its place
 *   /dev/focus-challenges/family       With a family: who has finished, never who hasn't
 *   /dev/focus-challenges/waited       A day that waited for her: only she sees it
 *   /dev/focus-challenges/finished     Finished, and what comes next
 * The way in, on the Qur'an home: /dev/quran?focus=challenge (one running) and /dev/quran?focus=no-challenge.
 */
export default function FocusChallengesPreview() {
  const { screen } = useParams();
  if (screen === 'who') return <Choose who />;
  if (screen === 'alone') return <Running with="alone" />;
  if (screen === 'buddy') return <Running with="buddy" />;
  if (screen === 'buddy-quiet') return <Running with="buddy-quiet" />;
  if (screen === 'family') return <Running with="family" />;
  if (screen === 'waited') return <Running with="waited" />;
  if (screen === 'finished') return <Finished />;
  return <Choose />;
}

function pages(from: string, to: string) {
  const first = pageForAyah(from)?.page ?? 0;
  const last = pageForAyah(to)?.page ?? first;
  return last - first + 1;
}

/** Each challenge: what it asks, in one line, and for how many days. Pages from the Mushaf, never typed. */
const CHALLENGES = [
  { id: 'baqarah', name: 'Al-Baqarah in 7 days', line: `About ${Math.ceil(pages('2:1', '2:286') / 7)} pages a day`, days: 7, icon: 'book' },
  { id: 'mulk', name: 'Al-Mulk every night', line: 'Before you sleep, 30 ayat', days: 7, icon: 'moon' },
  { id: 'amma', name: 'Juz Amma in 30 days', line: pages('78:1', '114:6') < 30 ? 'Less than a page a day' : 'About a page a day', days: 30, icon: 'book' },
  { id: 'page', name: 'A page a day', line: 'One page, from where you choose', days: 30, icon: 'sun' },
] as const;
const BAQARAH_TODAY = { from: '2:142', to: '2:202' };

function Icon({ name }: { name: 'book' | 'moon' | 'sun' | 'people' | 'person' | 'family' | 'salaam' | 'tick' | 'lock' }) {
  const p = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  if (name === 'book') return <svg {...p}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z" /><path d="M4 5.5v16" /></svg>;
  if (name === 'moon') return <svg {...p}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></svg>;
  if (name === 'sun') return <svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>;
  if (name === 'person') return <svg {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>;
  if (name === 'people') return <svg {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><circle cx="17" cy="9" r="3" /><path d="M16 14.2A5.5 5.5 0 0 1 22 19.5" /></svg>;
  if (name === 'family') return <svg {...p}><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /><path d="M10 20v-5h4v5" /></svg>;
  if (name === 'salaam') return <svg {...p}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>;
  if (name === 'lock') return <svg {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
  return <svg {...p} strokeWidth={3}><path d="M20 6 9 17l-5-5" /></svg>;
}

function Photo({ title, line }: { title: string; line: string }) {
  return (
    <div className={s.photo} role="img" aria-label={`${title}. ${line}`}>
      <span className={s.photoTag}>Photo to come</span>
      <div className={s.photoWords}><h2>{title}</h2><p>{line}</p></div>
    </div>
  );
}

function Screen({ children, tabs = true }: { children: React.ReactNode; tabs?: boolean }) {
  return (
    <div className={s.shell}>
      {children}
      {tabs && <div className={s.dock}><BottomNav at="/grow" /></div>}
    </div>
  );
}

function Face({ initials, tone = 0 }: { initials: string; tone?: number }) {
  return <span className={c.face} data-tone={tone} aria-hidden="true">{initials}</span>;
}

function Choose({ who = false }: { who?: boolean }) {
  return (
    <Screen>
      <SubHeader title="Challenges" subline="Read with a goal, for a few days" backTo="/dev/quran?focus=no-challenge" />
      <main className={s.page}>
        <p className={s.label}>Choose one</p>
        <ul className={c.list} aria-label="Challenges">
          {CHALLENGES.map((item) => (
            <li key={item.id}>
              <button type="button" className={c.choice} data-chosen={who && item.id === 'baqarah' ? '' : undefined}>
                <span className={c.icon}><Icon name={item.icon} /></span>
                <span className={c.choiceWords}><span className={c.choiceName}>{item.name}</span><span className={s.meta}>{item.line}</span></span>
                <span className={c.days}>{item.days} days</span>
              </button>
            </li>
          ))}
        </ul>
        <p className={s.note}>Challenges don&apos;t move your khatm place.</p>
      </main>
      {who && (
        <div className={c.sheetBack}>
          <section className={c.sheet} role="dialog" aria-labelledby="who-h">
            <span className={c.grip} aria-hidden="true" />
            <h2 id="who-h" className={c.sheetTitle}>Al-Baqarah in 7 days</h2>
            <p className={s.meta}>Who is it with?</p>
            <div className={c.who} role="radiogroup" aria-label="Who is it with?">
              <button type="button" role="radio" aria-checked="false" className={c.whoOption}><Icon name="person" /><span>Just me</span></button>
              <button type="button" role="radio" aria-checked="true" className={c.whoOption} data-chosen=""><Icon name="people" /><span>With Bilal</span><span className={c.whoSub}>Your buddy</span></button>
              <button type="button" role="radio" aria-checked="false" className={c.whoOption}><Icon name="family" /><span>With Falah</span><span className={c.whoSub}>Your family</span></button>
            </div>
            <div className={s.wide}><Button>Start on Monday 11 January</Button></div>
            <p className={c.sheetNote}>Bilal gets an invitation. It starts for each of you when you say yes.</p>
          </section>
        </div>
      )}
    </Screen>
  );
}

type With = 'alone' | 'buddy' | 'buddy-quiet' | 'family' | 'waited';

function Running({ with: w }: { with: With }) {
  // A day that waited for her has no number: her days stay 1 to 7, and today's part is the one that waited.
  const days = w === 'waited' ? [
    { n: '1', label: 'Monday', state: 'done', note: 'Ayat 1 to 46' },
    { n: '2', label: 'Tuesday', state: 'done', note: 'Ayat 47 to 91' },
    { n: '', label: 'Wednesday', state: 'waited', note: 'It waited for you' },
    { n: '3', label: 'Today', state: 'today', note: 'Ayat 92 to 141' },
    { n: '4', label: 'Friday', state: 'later', note: '' },
  ] : [
    { n: '1', label: 'Monday', state: 'done', note: 'Ayat 1 to 46' },
    { n: '2', label: 'Tuesday', state: 'done', note: 'Ayat 47 to 91' },
    { n: '3', label: 'Wednesday', state: 'done', note: 'Ayat 92 to 141' },
    { n: '4', label: 'Today', state: 'today', note: 'Ayat 142 to 202' },
    { n: '5', label: 'Friday', state: 'later', note: '' },
  ];
  const part = w === 'waited' ? { from: '2:92', to: '2:141', ayat: 50, read: 12, at: 104 } : { from: BAQARAH_TODAY.from, to: BAQARAH_TODAY.to, ayat: 61, read: 12, at: 154 };
  return (
    <Screen>
      <SubHeader title="Al-Baqarah in 7 days" subline={w === 'alone' ? 'Just you' : w === 'family' ? 'With Falah family' : 'With Bilal'} backTo="/dev/quran?focus=challenge" />
      <main className={s.page}>
        <span className={s.capsule}>{w === 'waited' ? 'Day 3 of 7' : 'Day 4 of 7'}</span>
        <section className={c.today} aria-labelledby="today-h">
          <p className={c.kicker}>Today</p>
          <h2 id="today-h" className={c.todayTitle}>Ayat {part.from.split(':')[1]} to {part.to.split(':')[1]}</h2>
          <p className={s.meta}>About {pages(part.from, part.to)} pages · {part.read} of {part.ayat} ayat read</p>
          <div className={s.bar} role="progressbar" aria-label="Today's part" aria-valuemin={0} aria-valuemax={part.ayat} aria-valuenow={part.read}><span style={{ width: `${Math.round((part.read / part.ayat) * 100)}%` }} /></div>
          <div className={s.go}><Button>Continue at ayah {part.at}</Button></div>
        </section>

        {w === 'waited' && (
          <section className={c.private} aria-label="Only you see this">
            <span className={c.icon}><Icon name="lock" /></span>
            <div>
              <p className={c.privateTitle}>Wednesday waited for you</p>
              <p className={s.meta}>Its part is today&apos;s, and you finish a day later. Only you see this: Bilal sees nothing about it.</p>
            </div>
          </section>
        )}

        {(w === 'buddy' || w === 'buddy-quiet' || w === 'waited') && (
          <section className={c.people} aria-labelledby="with-h">
            <p className={c.kicker} id="with-h">With you</p>
            <div className={c.person}>
              <Face initials="BA" tone={1} />
              <div className={c.personWords}>
                <p className={c.personName}>Bilal</p>
                {w === 'buddy' && <p className={c.finished}><Icon name="tick" /> Finished today</p>}
              </div>
              <button type="button" className={`${s.soft} ${c.salaam}`}><Icon name="salaam" /> Say salaam</button>
            </div>
          </section>
        )}

        {w === 'family' && (
          <section className={c.people} aria-labelledby="fam-h">
            <p className={c.kicker} id="fam-h">Finished today</p>
            {[['Aisha', 'AI', 2], ['Yusuf', 'YU', 3]].map(([name, initials, tone]) => (
              <div className={c.person} key={name as string}>
                <Face initials={initials as string} tone={tone as number} />
                <div className={c.personWords}><p className={c.personName}>{name}</p><p className={c.finished}><Icon name="tick" /> Finished today</p></div>
              </div>
            ))}
            <button type="button" className={`${s.soft} ${c.salaamWide}`}><Icon name="salaam" /> Say salaam to Falah</button>
          </section>
        )}

        <p className={s.label}>Your days</p>
        <ol className={c.days7} aria-label="Your days">
          {days.map((day) => (
            <li key={day.label} className={c.day} data-state={day.state}>
              <span className={c.dayMark}>{day.state === 'done' ? <Icon name="tick" /> : day.n || '·'}</span>
              <span className={c.dayWords}><span className={c.dayName}>{day.label}</span>{day.note && <span className={s.meta}>{day.note}</span>}</span>
            </li>
          ))}
          <li className={c.day} data-state="later"><span className={c.dayMark}>…</span><span className={c.dayWords}><span className={c.dayName}>{w === 'waited' ? 'Until Monday' : 'Until Sunday'}</span></span></li>
        </ol>
      </main>
    </Screen>
  );
}

function Finished() {
  return (
    <Screen>
      <SubHeader title="Al-Baqarah in 7 days" subline="With Bilal" backTo="/dev/quran?focus=challenge" />
      <main className={s.page}>
        <Photo title="Al-Baqarah, finished" line="Monday 11 to Sunday 17 January" />
        <section className={c.people} aria-label="Together">
          <div className={c.person}>
            <Face initials="BA" tone={1} />
            <div className={c.personWords}><p className={c.personName}>Bilal finished too</p><p className={s.meta}>On Saturday</p></div>
            <button type="button" className={`${s.soft} ${c.salaam}`}><Icon name="salaam" /> Say salaam</button>
          </div>
        </section>
        <p className={s.label}>What next</p>
        <div className={s.wide}><Button>Choose another challenge</Button></div>
        <div className={s.wide}><button type="button" className={s.soft}>Back to the Qur&apos;an</button></div>
        <p className={s.note}>Your khatm place is where you left it.</p>
      </main>
    </Screen>
  );
}

/** The way in, on the Qur'an home: one challenge running, or a quiet way to start one. */
export function ChallengeOnHome({ running }: { running: boolean }) {
  if (!running) {
    return (
      <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-challenge">
        <div className={c.homeRow}>
          <span className={c.icon}><Icon name="book" /></span>
          <div className={c.choiceWords}><h2 id="home-challenge" className={c.homeTitle}>Challenges</h2><span className={s.meta}>Read with a goal, alone or together</span></div>
        </div>
        <div className={s.go}><Button variant="secondary">Choose a challenge</Button></div>
      </section>
    );
  }
  return (
    <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-challenge">
      <div className={s.homeHead}><h2 id="home-challenge">Al-Baqarah in 7 days</h2><span className={s.capsule}>Day 4 of 7</span></div>
      <p className={s.meta}>Today: ayat 142 to 202 · with Bilal</p>
      <div className={s.bar} aria-hidden="true"><span style={{ width: '20%' }} /></div>
      <div className={s.go}><Button>Continue at ayah 154</Button></div>
    </section>
  );
}
