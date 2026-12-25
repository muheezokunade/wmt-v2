import { useParams } from 'react-router-dom';
import { BottomNav, Button, SubHeader } from '../../components/ui';
import s from './FocusNightPreview.module.css';

/**
 * FOCUS part 1 (Reviewer, #830 25 Dec 22:26): the night and Friday's Al-Kahf, as pictures for Muheez before any code.
 * Made-up progress, no sign-in, nothing saved. The look is the app's own (c452). Photos are placeholders (no living
 * things) until Muheez gives licensed originals. No ayah is typed here: where an ayah goes, a grey block stands in,
 * and the real page shows it from our source, unchanged.
 *   /dev/focus-night            Tonight's recitation: done (with its time), next, later
 *   /dev/focus-night/ayah       One ayah at a time
 *   /dev/focus-night/finished   The finish page, with the action ticked
 *   /dev/focus-night/kahf       Friday: Al-Kahf
 */
export default function FocusNightPreview() {
  const { screen } = useParams();
  if (screen === 'ayah') return <OneAyah />;
  if (screen === 'finished') return <Finished />;
  if (screen === 'kahf') return <Kahf />;
  return <Tonight />;
}

function Tick() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>;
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

function Tonight() {
  return (
    <>
      <SubHeader title="Tonight" subline="Thursday 7 January" backTo="/dev/quran" />
      <main className={s.page}>
        <Photo title="Before you sleep" line="Two surahs, 3 to 4 pages" />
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
      <BottomNav />
    </>
  );
}

function OneAyah() {
  return (
    <>
      <SubHeader title="As-Sajdah" subline="Ayah 13 of 30" backTo="/dev/focus-night" />
      <main className={s.page}>
        <div className={s.bar} role="progressbar" aria-label="As-Sajdah" aria-valuemin={0} aria-valuemax={30} aria-valuenow={13}><span style={{ width: '43%' }} /></div>
        <section className={s.ayahBox} aria-label="Ayah 13">
          <div className={s.arabic} aria-hidden="true">
            <span style={{ width: '96%' }} /><span style={{ width: '88%' }} /><span style={{ width: '54%' }} />
          </div>
          <p className={s.source}>The ayah, from our source, unchanged</p>
          <div className={s.translation} aria-hidden="true">
            <span style={{ width: '100%' }} /><span style={{ width: '92%' }} /><span style={{ width: '60%' }} />
          </div>
          <p className={s.source}>Its translation, from our source</p>
        </section>
        <div className={s.row2}>
          <button type="button" className={s.soft}><Play /> Listen</button>
          <button type="button" className={s.soft}>Previous</button>
        </div>
        <div className={s.wide}><Button>Next ayah</Button></div>
      </main>
    </>
  );
}

function Finished() {
  return (
    <>
      <SubHeader title="Tonight" subline="Thursday 7 January" backTo="/dev/focus-night" />
      <main className={s.page}>
        <section className={s.finish} aria-labelledby="finished-h">
          <span className={s.finishMark}><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span>
          <h2 id="finished-h">As-Sajdah, finished</h2>
          <p>Read at 9:58pm</p>
        </section>
        <div className={s.ticked} role="status"><Tick /> Ticked on Today: Night recitation</div>
        <div className={s.wide}><Button>Next: the last two ayat of Al-Baqarah</Button></div>
        <div className={s.wide}><button type="button" className={s.soft}>Back to Tonight</button></div>
      </main>
    </>
  );
}

function Kahf() {
  return (
    <>
      <SubHeader title="Friday" subline="Friday 8 January" backTo="/dev/quran" />
      <main className={s.page}>
        <Photo title="Al-Kahf" line="110 ayat, about 11 pages" />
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
      <BottomNav />
    </>
  );
}
