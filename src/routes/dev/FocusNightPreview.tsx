import { useParams } from 'react-router-dom';
import { BottomNav, Button } from '../../components/ui';
import { SubHeader } from '../../components/ui';
import { pageForAyah } from '../../lib/quranIndex';
import q from '../quran/Quran.module.css';
import s from './FocusNightPreview.module.css';

/**
 * FOCUS part 1 (Reviewer, #830 25 Dec 22:26 and 22:56): the night and Friday's Al-Kahf, as pictures for Muheez before any
 * code. Made-up progress, no sign-in, nothing saved. The look is the app's own (c452). Photos are placeholders (no living
 * things) until Muheez gives licensed originals. No ayah is typed: the sample ayah comes from focusNightAyat.ts, which
 * scripts/quran/fetch-preview-ayat.mjs copies from the source; until it has been run, a grey block stands in its place.
 *   /dev/focus-night             Tonight's recitation: done (with its time), next, later
 *   /dev/focus-night/ayah        One ayah at a time
 *   /dev/focus-night/finished    One part finished: just "Next"
 *   /dev/focus-night/all-done    Tonight's list finished: the action is ticked, and only now
 *   /dev/focus-night/kahf        Friday: Al-Kahf
 * The way in, on the Qur'an home: /dev/quran?focus=night and /dev/quran?focus=friday.
 */
export default function FocusNightPreview() {
  const { screen } = useParams();
  if (screen === 'ayah') return <OneAyah />;
  if (screen === 'finished') return <Finished />;
  if (screen === 'all-done') return <AllDone />;
  if (screen === 'kahf') return <Kahf />;
  return <Tonight />;
}

/** Tonight's list, and how many pages it is, from the Mushaf's own page numbers. */
const TONIGHT = [
  { name: 'Al-Mulk', from: '67:1', to: '67:30' },
  { name: 'As-Sajdah', from: '32:1', to: '32:30' },
  { name: 'The last two ayat of Al-Baqarah', from: '2:285', to: '2:286' },
];
const KAHF = { from: '18:1', to: '18:110' };
function pagesOf(parts: Array<{ from: string; to: string }>) {
  const pages = new Set<number>();
  for (const part of parts) {
    const first = pageForAyah(part.from)?.page ?? 0;
    const last = pageForAyah(part.to)?.page ?? first;
    for (let page = first; page <= last; page++) pages.add(page);
  }
  return pages.size;
}
const tonightPages = pagesOf(TONIGHT);
const kahfPages = pagesOf([KAHF]);

function Tick({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>;
}
function Play() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>;
}

function Photo({ title, line }: { title: string; line: string }) {
  return (
    <div className={s.photo} role="img" aria-label={`${title}. ${line}`}>
      <span className={s.photoTag}>Photo to come</span>
      <div className={s.photoWords}><h2>{title}</h2><p>{line}</p></div>
    </div>
  );
}

/** A screen with the tab bar at the bottom, as the app's shell puts it. */
function Screen({ children, tabs = true }: { children: React.ReactNode; tabs?: boolean }) {
  return (
    <div className={s.shell}>
      {children}
      {tabs && <div className={s.dock}><BottomNav /></div>}
    </div>
  );
}

function Tonight() {
  return (
    <Screen>
      <SubHeader title="Tonight" subline="Thursday 7 January" backTo="/dev/quran?focus=night" />
      <main className={s.page}>
        <Photo title="Before you sleep" line={`Two surahs and two ayat, about ${tonightPages} pages`} />
        <p className={s.label}>Tonight&apos;s recitation</p>
        <section className={s.card} aria-label="Tonight's recitation">
          <ol className={s.timeline}>
            <li className={`${s.step} ${s.done}`}>
              <span className={s.mark}><Tick /></span>
              <div><p className={s.name}>Al-Mulk</p><p className={s.meta}>Read at 9:42pm · 30 ayat</p></div>
            </li>
            <li className={`${s.step} ${s.next}`}>
              <span className={s.mark}>2</span>
              <div>
                <p className={s.name}>As-Sajdah</p>
                <p className={s.meta}>12 of 30 ayat</p>
                <div className={s.bar} role="progressbar" aria-label="As-Sajdah" aria-valuemin={0} aria-valuemax={30} aria-valuenow={12}><span style={{ width: '40%' }} /></div>
                <div className={s.go}><Button>Continue at ayah 13</Button></div>
              </div>
            </li>
            <li className={`${s.step} ${s.later}`}>
              <span className={s.mark}>3</span>
              <div><p className={s.name}>The last two ayat of Al-Baqarah</p><p className={s.meta}>Later</p></div>
            </li>
          </ol>
        </section>
        <p className={s.note}>Your khatm place stays where it is: these don&apos;t move it.</p>
      </main>
    </Screen>
  );
}

function OneAyah() {
  return (
    <Screen tabs={false}>
      <SubHeader title="As-Sajdah" subline="Ayah 13 of 30" backTo="/dev/focus-night" />
      <main className={s.page}>
        <div className={s.bar} role="progressbar" aria-label="As-Sajdah" aria-valuemin={0} aria-valuemax={30} aria-valuenow={13}><span style={{ width: '43%' }} /></div>
        <AyahBox ayahKey="32:13" />
        <div className={s.row2}>
          <button type="button" className={s.soft}><Play /> Listen</button>
          <button type="button" className={s.soft}>Previous</button>
        </div>
        <div className={s.wide}><Button>Next ayah</Button></div>
      </main>
    </Screen>
  );
}

/** The ayah and its translation exactly as the source gives them, or a grey block until the script has copied them. */
function AyahBox({ ayahKey }: { ayahKey: string }) {
  const ayah = SAMPLE_AYAT[ayahKey];
  return (
    <section className={s.ayahBox} aria-label={`Ayah ${ayahKey}`}>
      {ayah ? <p className={s.arabicText} lang="ar" dir="rtl">{ayah.text}</p> : (
        <>
          <div className={s.arabic} aria-hidden="true"><span style={{ width: '96%' }} /><span style={{ width: '88%' }} /><span style={{ width: '54%' }} /></div>
          <p className={s.source}>The ayah, from our source, unchanged</p>
        </>
      )}
      {ayah ? <>
        <p className={s.translationText}>{ayah.translation}</p>
        {ayah.translation_id && TRANSLATION_NAMES[ayah.translation_id] && <p className={s.source}>{TRANSLATION_NAMES[ayah.translation_id]} · Quran Foundation</p>}
      </> : (
        <>
          <div className={s.translation} aria-hidden="true"><span style={{ width: '100%' }} /><span style={{ width: '92%' }} /><span style={{ width: '60%' }} /></div>
          <p className={s.source}>Its translation, from our source</p>
        </>
      )}
    </section>
  );
}

function Finished() {
  return (
    <Screen>
      <SubHeader title="Tonight" subline="Thursday 7 January" backTo="/dev/focus-night" />
      <main className={s.page}>
        <section className={s.finish} aria-labelledby="finished-h">
          <span className={s.finishMark}><Tick size={30} /></span>
          <h2 id="finished-h">As-Sajdah, finished</h2>
          <p>Read at 9:58pm</p>
        </section>
        <div className={s.wide}><Button>Next: the last two ayat of Al-Baqarah</Button></div>
      </main>
    </Screen>
  );
}

function AllDone() {
  return (
    <Screen>
      <SubHeader title="Tonight" subline="Thursday 7 January" backTo="/dev/focus-night" />
      <main className={s.page}>
        <section className={s.finish} aria-labelledby="all-done-h">
          <span className={s.finishMark}><Tick size={30} /></span>
          <h2 id="all-done-h">Tonight&apos;s recitation, finished</h2>
          <p>Al-Mulk, As-Sajdah and the last two ayat of Al-Baqarah · 10:04pm</p>
        </section>
        <div className={s.ticked} role="status"><Tick /> Ticked on Today: Night recitation</div>
        <div className={s.wide}><button type="button" className={s.soft}>Back to the Qur&apos;an</button></div>
      </main>
    </Screen>
  );
}

function Kahf() {
  return (
    <Screen>
      <SubHeader title="Friday" subline="Friday 8 January" backTo="/dev/quran?focus=friday" />
      <main className={s.page}>
        <Photo title="Al-Kahf" line={`110 ayat, about ${kahfPages} pages`} />
        <span className={s.capsule}>Today is Friday</span>
        <section className={s.card} aria-label="Al-Kahf">
          <ol className={s.timeline}>
            <li className={`${s.step} ${s.done}`}>
              <span className={s.mark}><Tick /></span>
              <div><p className={s.name}>Ayat 1 to 45</p><p className={s.meta}>Read at 6:20am</p></div>
            </li>
            <li className={`${s.step} ${s.next}`}>
              <span className={s.mark}>2</span>
              <div>
                <p className={s.name}>Ayat 46 to 110</p>
                <p className={s.meta}>45 of 110 ayat read</p>
                <div className={s.bar} role="progressbar" aria-label="Al-Kahf" aria-valuemin={0} aria-valuemax={110} aria-valuenow={45}><span style={{ width: '41%' }} /></div>
                <div className={s.go}><Button>Continue at ayah 46</Button></div>
              </div>
            </li>
          </ol>
        </section>
        <p className={s.note}>Al-Kahf doesn&apos;t move your khatm place, and it ticks your Friday action when you finish.</p>
      </main>
    </Screen>
  );
}

/** The way in: on the Qur'an home, under the khatm, tonight's list (and on a Friday, Al-Kahf). */
export function FocusOnHome({ friday }: { friday: boolean }) {
  return (
    <>
      {friday && (
        <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-kahf">
          <div className={s.homeHead}><h2 id="home-kahf">Al-Kahf</h2><span className={s.capsule}>Today is Friday</span></div>
          <p className={s.meta}>45 of 110 ayat · about {kahfPages} pages</p>
          <div className={s.bar} aria-hidden="true"><span style={{ width: '41%' }} /></div>
          <div className={s.go}><Button>Continue at ayah 46</Button></div>
        </section>
      )}
      <section className={`${q.lookPanel} ${s.homeCard}`} aria-labelledby="home-tonight">
        <div className={s.homeHead}><h2 id="home-tonight">Tonight</h2><span className={s.meta}>1 of 3 read</span></div>
        <p className={s.meta}>Al-Mulk <Tick size={12} /> · As-Sajdah next · then the last two ayat of Al-Baqarah</p>
        <div className={s.go}><Button variant="secondary">Continue at As-Sajdah, ayah 13</Button></div>
      </section>
    </>
  );
}

// The script's output, if it has been run (see the header).
type SampleAyah = { text: string; translation: string; translation_id?: number };
const found = import.meta.glob<{ FOCUS_PREVIEW_AYAT: Record<string, SampleAyah> }>('./focusNightAyat.ts', { eager: true });
const SAMPLE_AYAT: Record<string, SampleAyah> = Object.values(found)[0]?.FOCUS_PREVIEW_AYAT ?? {};
// The translation named under it as the reader names it (workers/quran/src/ayah.ts, with the reader's "· Quran Foundation").
const TRANSLATION_NAMES: Record<number, string> = { 131: 'The Clear Quran · Mustafa Khattab', 85: 'The Qur’an · M.A.S. Abdel Haleem' };
