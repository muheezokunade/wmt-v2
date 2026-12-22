import { useState } from 'react';
import { Button, ButtonLink, Hero, Row, TextLink, skyEnd } from '../../components/ui';
import { juzAt, nextMemorisationStep, quranDay, readForm, useReadingWeek, type HifdhLog, type QuranProgress, type QuranWrite } from '../../lib/quran';
import { surahName } from '../../lib/surahNames';
import { bookmarkedAyahs, readerPlaceLabel, type ReaderPlace } from '../../lib/quranReaderPlace';
import { CardOffer } from '../../components/CardOffer';
import { useShareCard } from '../../components/useShareCard';
import type { CardPerson } from '../../lib/cardCanvas';
import { khatmCard } from '../../lib/shareCard';
import type { MyShareCards } from '../../lib/shareCards';
import { Field, QuranForm, Rating } from './QuranForms';
import './quranFont.css';
import s from './Quran.module.css';

const longDay = (day: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));

/** Adds a portion to the revision bank. On the Qur'an tab, and on Revision when the bank is empty (N-71). */
export function LogMemorisation({ progress, save }: { progress: QuranProgress; save: QuranWrite }) {
  const [hifdhId, setHifdhId] = useState(() => crypto.randomUUID());
  const start = quranDay(progress.today, -30);
  return <QuranForm button="Save memorisation" save={async (data) => {
      await save('log_quran_hifdh', {
        p_id: hifdhId, p_day: readForm(data, 'day'), p_portion: readForm(data, 'portion'),
        p_units: Number(readForm(data, 'count')), p_unit: progress.unit, p_firmness: Number(readForm(data, 'rating')),
      });
      setHifdhId(crypto.randomUUID());
    }}>
      <Field label="Portion memorised" help="Name the surah and the verses or pages you memorised. This adds the portion to your revision bank.">
        {(id) => <input id={id} name="portion" required maxLength={120} />}
      </Field>
      <Field label={'Amount in ' + progress.unit} help="Record the amount using your chosen memorisation unit.">
        {(id) => <input id={id} name="count" type="number" min={1} max={10000} required />}
      </Field>
      <Field label="Practice date" help="Use the day you memorised the portion. You can log the previous 30 days.">
        {(id) => <input id={id} name="day" type="date" min={start} max={progress.today} defaultValue={progress.today} required />}
      </Field>
      <Rating />
    </QuranForm>;
}

/** UX-GROW (Qur'an home): a bookmark by its surah's name, "Al-Baqarah, verse 255 · page 42", never "2:255". */
const bookmarkName = (ayah: string, page: number) => `${surahName(ayah) || 'Verse'}, verse ${ayah.split(':')[1] ?? ayah} · page ${page}`;
const weekday = (day: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));

/** UX-GROW (Qur'an home, N-66): the last 7 days as seven dots, today last; a filled dot is a day with pages logged. */
function ReadingWeek({ space, user, today }: { space: string; user: string; today: string }) {
  const week = useReadingWeek(space, user, today);
  return week.data ? <LastSevenDays week={week.data} /> : null;
}
function LastSevenDays({ week }: { week: Array<{ day: string; pages: number }> }) {
  const read = week.filter((d) => d.pages > 0).length;
  return (
    <section className={`${s.lookPanel} ${s.week}`} aria-label="Last 7 days">
      <div className={s.weekHead}><h2>Last 7 days</h2><span className={s.muted}>{read} of 7 days read</span></div>
      <ol className={s.dots}>
        {week.map((d, i) => (
          <li key={d.day} className={d.pages > 0 ? s.dotOn : s.dot} aria-label={`${i === 6 ? 'Today' : weekday(d.day)}: ${d.pages ? `${d.pages} ${d.pages === 1 ? 'page' : 'pages'}` : 'none'}`}>
            <span aria-hidden="true">{i === 6 ? 'Today' : weekday(d.day).slice(0, 1)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function QuranPersonal({ progress, save, revisionTo, readerTo = '/grow/quran/read', place, khatm, sample, logs = [], space = '', user = '', week }: {
  progress: QuranProgress; save: QuranWrite; revisionTo: string; readerTo?: string; place?: ReaderPlace;
  /** For the next memorisation step and the last 7 days. */
  logs?: HifdhLog[]; space?: string; user?: string;
  /** A sample week, for the preview. */
  week?: Array<{ day: string; pages: number }>;
  /** CARD-02: a khatm she finished in the last two weeks, if she's happy to be offered worship cards. */
  khatm?: MyShareCards['khatm'];
  sample?: CardPerson;
}) {
  const { share, sheet } = useShareCard(sample);
  const [reading, setReading] = useState(false);
  const bookmarks = bookmarkedAyahs(place?.reader_bookmarks ?? {});
  // UX-GROW (Qur'an home): one main button, "Continue from page 134".
  const readLabel = place?.reader_page ? readerPlaceLabel(place.reader_page) : 'Open the Mushaf';
  const figure = Math.min(100, Math.floor(progress.memorised * 100 / progress.target));

  return (
    <>
      <div data-sky-end="" ref={skyEnd} className={s.hero}>
        {/* UI audit finding 38: the number alone (no "Page 1 1"), with the words in the label. */}
        <Hero tint="quran" headingDecoration={<p className={s.bismillah} lang="ar" dir="rtl">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</p>} label={'PAGE · JUZ ' + juzAt(progress.page) + ' OF 30'} value={progress.page}
          line="of 604 in your khatm"
          progress={progress.page / 604 * 100} progressLabel="Khatm progress">
          <p>{progress.month_pages} pages this month · goal {progress.monthly_goal}</p>
          {/* UX-GROW (Qur'an home): one main button, and logging pages read elsewhere as a full-width outlined button
              right under it, in every look. */}
          <div className={s.lead}>
            <ButtonLink to={readerTo} block>{readLabel}</ButtonLink>
            <Button variant="secondary" block aria-expanded={reading} aria-controls="quran-reading-form" onClick={() => setReading(!reading)}>Log pages read elsewhere</Button>
          </div>
        </Hero>
      </div>
      {khatm && <CardOffer text={'You finished the Qur’an on ' + longDay(khatm.finished_on) + ', alhamdulillah. May Allaah accept it.'}
        label="Share your khatm" onShare={() => share(khatmCard(khatm.days))} />}
      {sheet}
      {reading && (
        <section id="quran-reading-form" className={s.lookPanel} aria-label="Log today’s pages">
          <QuranForm button="Save pages" save={(data) => save('log_quran_pages', { p_pages: Number(readForm(data, 'pages')) })}>
            <Field label="Pages read today" help="Enter today’s full total. You can come back and update it after reading more.">
              {(id) => <input id={id} name="pages" type="number" min={0} max={604} defaultValue={progress.today_pages} required />}
            </Field>
          </QuranForm>
        </section>
      )}
      {bookmarks.length > 0 && <section className={s.lookPanel} aria-label="Bookmarks">
        <h2>Bookmarks</h2>
        <ul>{bookmarks.map(([ayah, page]) => <li key={ayah}>
          <TextLink to={readerTo + '?bookmark=' + encodeURIComponent(ayah)}>{bookmarkName(ayah, page)}</TextLink>
        </li>)}</ul>
      </section>}
      {week ? <LastSevenDays week={week} /> : space && user && <ReadingWeek space={space} user={user} today={progress.today} />}
      <section className={`${s.lookPanel} ${s.lookRows}`} aria-label="Memorisation">
        {/* UX-GROW (Qur'an home, N-67): Memorising as one card, with the next step named. */}
        <Row title={progress.focus ? 'Memorising ' + progress.focus : 'Memorisation'} value={progress.focus ? figure + '%' : undefined}
          subline={progress.memorised + ' of ' + progress.target + ' ' + progress.unit + ' · '
            + (progress.streak > 0 ? progress.streak + '-day practice streak' : 'No practice streak yet.')} />
        <p className={s.nextStep}>{nextMemorisationStep(progress, logs)}</p>
        <details className={s.details}>
          <summary>Log memorisation</summary>
          <LogMemorisation progress={progress} save={save} />
        </details>
        {/* Finding 15: a list row with a chevron, not an underlined link. */}
        <Row title="Revision bank" subline="Portions you've memorised, due for review" to={revisionTo} />
        <details className={s.details}>
          <summary>Reading and memorisation goals</summary>
          <QuranForm button="Save goals" save={(data) => save('save_quran_profile', {
            p_start_page: Number(readForm(data, 'page')), p_goal: Number(readForm(data, 'goal')),
            p_focus: readForm(data, 'focus'), p_unit: readForm(data, 'unit'), p_target: Number(readForm(data, 'target')),
          })}>
            <Field label="Starting page" help="This is where you began. WMT adds the pages you log to find your current page.">
              {(id) => <input id={id} name="page" type="number" min={1} max={604} defaultValue={progress.start_page} required />}
            </Field>
            <Field label="Monthly page goal" help="The number of pages you want to read each month.">
              {(id) => <input id={id} name="goal" type="number" min={1} max={18604} defaultValue={progress.monthly_goal} required />}
            </Field>
            <Field label="Memorisation focus (optional)" help="The surah or section you want to memorise.">
              {(id) => <input id={id} name="focus" defaultValue={progress.focus} maxLength={120} />}
            </Field>
            <Field label="Memorisation unit" help="Use any unit that fits your plan, such as verses, pages or lines.">
              {(id) => <input id={id} name="unit" defaultValue={progress.unit} maxLength={30} required />}
            </Field>
            <Field label="Memorisation target" help="How many of your chosen units you want to memorise for this focus.">
              {(id) => <input id={id} name="target" type="number" min={1} max={10000} defaultValue={progress.target} required />}
            </Field>
          </QuranForm>
        </details>
      </section>
    </>
  );
}
