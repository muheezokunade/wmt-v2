import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, ButtonLink, Hero, Row, TextLink, skyEnd, useThemed } from '../../components/ui';
import { juzAt, quranDay, readForm, revisionBank, type CircleDetails, type HifdhLog, type QuranProgress, type QuranWrite } from '../../lib/quran';
import { memorisePath, practicePortion } from '../../lib/quranMemorise';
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

export function QuranPersonal({ progress, save, revisionTo, readerTo = '/grow/quran/read', place, khatm, sample }: {
  progress: QuranProgress; save: QuranWrite; revisionTo: string; readerTo?: string; place?: ReaderPlace;
  /** CARD-02: a khatm she finished in the last two weeks, if she's happy to be offered worship cards. */
  khatm?: MyShareCards['khatm'];
  sample?: CardPerson;
}) {
  const { share, sheet } = useShareCard(sample);
  const [reading, setReading] = useState(false);
  const themed = useThemed();
  const bookmarks = bookmarkedAyahs(place?.reader_bookmarks ?? {});
  const readLabel = place?.reader_page
    ? readerPlaceLabel(place.reader_page, place.reader_ayah) : 'Open Mushaf';
  const [hifdhId, setHifdhId] = useState(() => crypto.randomUUID());
  const start = quranDay(progress.today, -30);
  const figure = Math.min(100, Math.floor(progress.memorised * 100 / progress.target));

  return (
    <>
      <div data-sky-end="" ref={skyEnd} className={s.hero}>
        {/* UI audit finding 38: the number alone (no "Page 1 1"), with the words in the label. */}
        <Hero tint="quran" headingDecoration={<p className={s.bismillah} lang="ar" dir="rtl">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</p>} label={'PAGE · JUZ ' + juzAt(progress.page) + ' OF 30'} value={progress.page}
          line="of 604 in your khatm"
          progress={progress.page / 604 * 100} progressLabel="Khatm progress">
          <p>{progress.month_pages} pages this month · goal {progress.monthly_goal}</p>
          <div className={s.line}>
            {/* Dawn and Dusk lead with reading, as in the pictures. */}
            {themed && <ButtonLink to={readerTo}>{readLabel}</ButtonLink>}
            <Button variant={themed ? 'secondary' : 'primary'} aria-expanded={reading} aria-controls="quran-reading-form" onClick={() => setReading(!reading)}>Log today’s pages</Button>
            {!themed && <Link className={s.mushaf} to={readerTo}>{readLabel}</Link>}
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
          <TextLink to={readerTo + '?bookmark=' + encodeURIComponent(ayah)}>Ayah {ayah} · Page {page}</TextLink>
        </li>)}</ul>
      </section>}
      <section className={`${s.lookPanel} ${s.lookRows}`} aria-label="Memorisation">
        <Row title={progress.focus ? 'Memorising ' + progress.focus : 'Memorisation'} value={progress.focus ? figure + '%' : undefined}
          subline={progress.memorised + ' of ' + progress.target + ' ' + progress.unit + ' · '
            + (progress.streak > 0 ? progress.streak + '-day practice streak' : 'No practice streak yet.')} />
        <details className={s.details}>
          <summary>Log memorisation</summary>
          <QuranForm button="Save memorisation" save={async (data) => {
            await save('log_quran_hifdh', {
              p_id: hifdhId, p_day: readForm(data, 'day'), p_portion: readForm(data, 'portion'),
              p_units: Number(readForm(data, 'count')), p_unit: progress.unit, p_firmness: Number(readForm(data, 'rating')),
            });
            setHifdhId(crypto.randomUUID());
          }}>
            <Field label="Portion memorised" help="Name the surah and the ayat or pages you memorised. This adds the portion to your revision bank.">
              {(id) => <input id={id} name="portion" required maxLength={120} />}
            </Field>
            <Field label={'Amount in ' + progress.unit} help="Record the amount using your chosen memorisation unit.">
              {(id) => <input id={id} name="count" type="number" min={1} max={10000} required />}
            </Field>
            <Field label="Practice date" help="Use the day you memorised the portion. You can log the previous 30 days.">
              {(id) => <input id={id} name="day" type="date" min={start} max={progress.today} defaultValue={progress.today} required />}
            </Field>
            <Rating />
          </QuranForm>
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
            <Field label="Memorisation unit" help="Use any unit that fits your plan, such as ayat, pages or lines.">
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

export function QuranRevision({ progress, logs, checks = [], user, save, savedAyahs = [], memoriseTo = "/grow/quran/memorise" }: {
  progress: QuranProgress; logs: HifdhLog[]; checks?: CircleDetails['checks']; user: string; save: QuranWrite;
  /** G-16: ayat the member added from the reader's ayah sheet. */
  memoriseTo?: string;
  savedAyahs?: { ayah_key: string; page: number }[];
}) {
  const [revisionId, setRevisionId] = useState(() => crypto.randomUUID());
  const bank = revisionBank(logs, progress.today);
  const start = quranDay(progress.today, -30);
  const myChecks = checks.filter((check) => check.member_id === user);
  function practiceLink(portion: string) {
    const range = practicePortion(portion);
    return range ? memorisePath(memoriseTo, range, undefined, 'revision') : undefined;
  }
  const latestChecks = new Map([...myChecks].reverse().map((check) => [check.portion.toLowerCase(), check]));
  const effectiveDue = (log: { portion: string; due: string; lastDay: string }) => {
    const assigned = latestChecks.get(log.portion.toLowerCase())?.revision_due_on;
    return assigned && assigned > log.lastDay && assigned < log.due ? assigned : log.due;
  };
  const allPortions = [...bank.recent, ...bank.older];
  const due = allPortions.filter((log) => effectiveDue(log) <= progress.today);
  return <>
    <div className={s.hero}>
      <Hero tint="quran" label="Today’s revision" value={due.length} unit={due.length === 1 ? ' portion' : ' portions'}
        line={due.length ? due.map((portion) => portion.portion).join(' · ') : 'You’re caught up on planned revision.'} />
    </div>
    {latestChecks.size > 0 && <section className={s.lookPanel}>
      <h2>Recitation</h2>
      {[...latestChecks.values()].map((check) => <Row key={check.id} title={check.portion} to={practiceLink(check.portion)}
        subline={check.rating === null ? 'Recitation due' : check.rating === 3 ? 'Passed recitation'
          : 'Revise from ' + check.revision_due_on} />)}
    </section>}
    {savedAyahs.length > 0 && <section className={s.block}>
      <h2>Saved ayat</h2>
      {savedAyahs.map((item) => <Row key={item.ayah_key} title={'Ayah ' + item.ayah_key} subline={'Page ' + item.page + ' · Practise this ayah'} to={practiceLink(item.ayah_key)} />)}
    </section>}
    <section className={s.block}>
      <h2>Revision bank</h2>
      {allPortions.length === 0 && <p className={s.muted}>Log a memorised portion to start your revision bank.</p>}
      {([
        ['Recent revision', bank.recent], ['Older revision', bank.older],
      ] as const).map(([name, portions]) => <section key={name}>
        <h3>{name}</h3>
        {portions.length ? portions.map((log) => <Row key={log.id} title={log.portion} to={practiceLink(log.portion)}
          subline={log.units + ' ' + log.unit + ' · Firmness ' + log.lastFirmness + '/5 · ' + (effectiveDue(log) <= progress.today ? 'Due' : 'Next ' + effectiveDue(log))} />) : <p className={s.muted}>No portions here yet.</p>}
      </section>)}
      {allPortions.length > 0 && <QuranForm button="Log revision" save={async (data) => {
        await save('log_quran_hifdh', {
          p_id: revisionId, p_revises: readForm(data, 'portion'), p_day: readForm(data, 'day'),
          p_firmness: Number(readForm(data, 'rating')), p_portion: '', p_units: 1, p_unit: progress.unit,
        });
        setRevisionId(crypto.randomUUID());
      }}>
        <Field label="Portion revised" help="Choose a portion from your revision bank. A revision updates how firm it feels without counting it as new memorisation.">
          {(id) => <select id={id} name="portion">{allPortions.map((log) => <option key={log.id} value={log.id}>{log.portion}</option>)}</select>}
        </Field>
        <Field label="Revision date" help="The day you practised this portion.">
          {(id) => <input id={id} name="day" type="date" min={start} max={progress.today} defaultValue={progress.today} required />}
        </Field>
        <Rating />
      </QuranForm>}
    </section>
  </>;
}
