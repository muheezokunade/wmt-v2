import { type ReactNode, useState } from 'react';
import { pagesWords, uncounted } from '../../lib/quranCatchUp';
import { notLoaded } from '../../lib/loaded';
import { Button, ButtonLink, Hero, Row, TextLink, skyEnd } from '../../components/ui';
import { juzAt, quranDay, readForm, revisionDue, surahAtPage, useReadingWeek, weekSummary, type HifdhLog, type QuranProgress, type QuranWrite } from '../../lib/quran';
import { memorisePath, practiceRange } from '../../lib/quranMemorise';
import { searchSurahs } from '../../lib/quranIndex';
import { surahName } from '../../lib/surahNames';
import { bookmarkedAyahs, type ReaderPlace } from '../../lib/quranReaderPlace';
import { CardOffer } from '../../components/CardOffer';
import { useShareCard } from '../../components/useShareCard';
import type { CardPerson } from '../../lib/cardCanvas';
import { khatmCard } from '../../lib/shareCard';
import type { MyShareCards } from '../../lib/shareCards';
import { Field, QuranForm, Rating } from './QuranForms';
import './quranFont.css';
import s from './Quran.module.css';

const BookIcon = () => (
  <svg className={s.icon} viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5V19c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /><path d="M12 6v13.5" stroke="currentColor" strokeWidth="1.8" /></svg>
);
const PlusIcon = () => (
  <svg className={s.icon} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
);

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
  if (week.data) return <LastSevenDays week={week.data} />;
  // Reviewer: never a card that silently disappears.
  if (notLoaded(week)) return (
    <section className={`${s.lookPanel} ${s.week}`} aria-label="Last 7 days">
      <h2>Last 7 days</h2>
      <p role="alert" className={s.muted}>We couldn’t load your last 7 days. Check your connection and try again.</p>
      <Button variant="secondary" disabled={week.isFetching} onClick={() => void week.refetch()}>Try again</Button>
    </section>
  );
  return null;
}
function LastSevenDays({ week }: { week: Array<{ day: string; pages: number }> }) {
  const { inARow, pages } = weekSummary(week);
  return (
    <section className={`${s.lookPanel} ${s.week}`} aria-label="Last 7 days">
      <div className={s.weekHead}>
        <h2>Last 7 days</h2>
        <span className={s.muted}>{inARow > 1 ? `${inARow} days in a row · ` : ''}{pages} {pages === 1 ? 'page' : 'pages'}</span>
      </div>
      <ol className={s.dots}>
        {week.map((d, i) => (
          <li key={d.day} className={d.pages > 0 ? s.dotOn : i === 6 ? s.dotToday : s.dot}
            aria-label={`${i === 6 ? 'Today' : weekday(d.day)}: ${d.pages ? `${d.pages} ${d.pages === 1 ? 'page' : 'pages'}` : 'none'}`}>
            <span className={s.dotFigure} aria-hidden="true">{d.pages}</span>
            <span aria-hidden="true">{i === 6 ? 'Today' : weekday(d.day)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The memorisation ring: how much of the focus is memorised. */
function Ring({ pct }: { pct: number }) {
  return (
    <span className={s.ring} role="img" aria-label={`${pct}% memorised`} style={{ ['--pct' as string]: pct }}>
      <span aria-hidden="true">{pct}%</span>
    </span>
  );
}

/** "Practise verse 13": the next verse of the focus, when it's a surah counted in verses. */
/** Verses, whatever her unit calls them (UX-GROW: "verses", never "ayat"). */
const unitName = (unit: string) => (/^(ayat|ayahs?|aayaat|verses?)$/i.test(unit.trim()) ? 'verses' : unit);

/** The surah her focus names, if it names exactly one ("Al-Mulk" or "Surah Al-Mulk"). */
function focusSurah(focus: string) {
  const found = focus.trim() ? searchSurahs(focus.trim().replace(/^surah\s+/i, '')) : [];
  return found.length === 1 ? found[0]! : null;
}

function nextVerse(progress: QuranProgress, memoriseTo: string) {
  const surah = focusSurah(progress.focus);
  if (!surah || !/^(verses?|ayahs?|ayat)$/i.test(progress.unit.trim()) || progress.memorised >= progress.target) return null;
  const verse = progress.memorised + 1;
  const range = practiceRange(surah.surah, verse);
  return range ? { label: `Practise verse ${verse}`, to: memorisePath(memoriseTo, range) } : null;
}

/** PAGES-READ: they read on in the Mushaf without "Done reading", so those pages never counted. One tap counts them. */
function PagesNotCounted({ progress, place, save }: { progress: QuranProgress; place?: ReaderPlace; save: QuranWrite }) {
  const [session] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pages = uncounted(progress.page, place?.reader_page);
  if (!pages || progress.today_pages + pages > 604) return null;
  async function send(action: string, args: Record<string, unknown>) {
    setBusy(true);
    setFailed(false);
    try { await save(action, args); } catch { setFailed(true); } finally { setBusy(false); }
  }
  const many = pages > 1;
  return (
    <section className={`${s.lookPanel} ${s.notCounted}`} aria-labelledby="quran-not-counted">
      <h2 id="quran-not-counted">{pages} {many ? 'pages aren’t' : 'page isn’t'} counted yet</h2>
      <p>You’re on page {place!.reader_page} in the Mushaf, but your khatm is at page {progress.page}. Did you read {pagesWords(progress.page, progress.page + pages - 1).toLowerCase()}?</p>
      <Button block disabled={busy} onClick={() => void send('complete_quran_reading', {
        p_session: session, p_day: progress.today, p_start: progress.page, p_before: progress.today_pages, p_pages: pages,
      })}>{busy ? 'Saving…' : `Yes, count ${pages} ${many ? 'pages' : 'page'}`}</Button>
      <Button variant="secondary" block disabled={busy} onClick={() => void send('save_quran_reader_place', { p_page: progress.page, p_ayah: null })}>No, go back to page {progress.page}</Button>
      {failed && <p role="alert">Couldn’t save that. Check your connection and try again.</p>}
    </section>
  );
}

export function QuranPersonal({ progress, save, revisionTo, readerTo = '/grow/quran/read', memoriseTo = '/grow/quran/memorise', place, khatm, sample, logs = [], space = '', user = '', week, focus }: {
  progress: QuranProgress; save: QuranWrite; revisionTo: string; readerTo?: string; memoriseTo?: string; place?: ReaderPlace;
  /** For the next memorisation step and the last 7 days. */
  logs?: HifdhLog[]; space?: string; user?: string;
  /** A sample week, for the preview. */
  week?: Array<{ day: string; pages: number }>;
  /** CARD-02: a khatm she finished in the last two weeks, if she's happy to be offered worship cards. */
  khatm?: MyShareCards['khatm'];
  sample?: CardPerson;
  /** FOCUS part 1 pictures: tonight's recitation (and Al-Kahf on a Friday), under the khatm. Previews only, for now. */
  focus?: ReactNode;
}) {
  const { share, sheet } = useShareCard(sample);
  const [reading, setReading] = useState(false);
  const bookmarks = bookmarkedAyahs(place?.reader_bookmarks ?? {});
  const figure = Math.min(100, Math.floor(progress.memorised * 100 / progress.target));
  const [logging, setLogging] = useState(false);
  const [goals, setGoals] = useState(false);
  const practise = nextVerse(progress, memoriseTo);
  const due = revisionDue(logs, progress.today);
  const surah = surahAtPage(progress.page);

  return (
    <>
      <div data-sky-end="" ref={skyEnd} className={s.hero}>
        {/* UI audit finding 38: the number alone (no "Page 1 1"), with the words in the label. */}
        <Hero tint="quran" headingDecoration={<p className={s.bismillah} lang="ar" dir="rtl">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</p>} label={'YOUR KHATM · JUZ ' + juzAt(progress.page) + ' OF 30'} value={<>{progress.page}<span className={s.heroUnit}>of 604 pages</span></>} tone="good"
          progress={progress.page / 604 * 100} progressLabel={`${Math.floor(progress.page / 604 * 100)}% of the Qur’an read`}>
          {/* UX-GROW (Qur'an home board): where she is, then this month against her goal. */}
          <p>{surah ? `Surah ${surah} · ` : ''}{progress.month_pages} of {progress.monthly_goal} pages this month</p>
          {/* UX-GROW (Qur'an home): one main button, and logging pages read elsewhere as a full-width outlined button
              right under it, in every look. */}
          <div className={s.lead}>
            <ButtonLink to={readerTo} block className={s.mainButton} aria-describedby={place?.reader_page ? 'quran-last-page' : undefined}><BookIcon />Open the Mushaf</ButtonLink>
            {/* It opens where they left it, which can be far from the khatm's page above: that one counts pages logged. */}
            {place?.reader_page ? <p id="quran-last-page" className={s.lastPage}>You were last on page {place.reader_page}</p> : null}
            <Button variant="secondary" block className={s.elsewhere} aria-expanded={reading} aria-controls="quran-reading-form" onClick={() => setReading(!reading)}><PlusIcon />Log pages read elsewhere</Button>
          </div>
        </Hero>
      </div>
      <PagesNotCounted progress={progress} place={place} save={save} />
      {khatm && <CardOffer text={'You finished the Qur’an on ' + longDay(khatm.finished_on) + ', alhamdulillah. May Allaah accept it.'}
        label="Share your khatm" onShare={() => share(khatmCard(khatm.days))} />}
      {sheet}
      {focus}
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
      <h2 className={s.sectionLabel} id="quran-memorising">Memorising</h2>
      <section className={`${s.lookPanel} ${s.lookRows}`} aria-labelledby="quran-memorising">
        {/* UX-GROW (Qur'an home board, N-67): the focus with its ring, its next verse to practise, then Revision and Goals. */}
        <div className={s.focus}>
          {progress.focus && <Ring pct={figure} />}
          <div>
            <h3 className={s.focusTitle}>{progress.focus ? (focusSurah(progress.focus) ? 'Surah ' + focusSurah(progress.focus)!.name : progress.focus) : 'Nothing chosen yet'}</h3>
            <p className={s.muted}>
              {progress.focus ? `${progress.memorised} of ${progress.target} ${unitName(progress.unit)}` : 'Choose what to memorise in Goals.'}
              {progress.focus && progress.streak > 1 ? ` · ${progress.streak} days in a row` : ''}
            </p>
          </div>
        </div>
        <div className={s.pair}>
          {practise && <ButtonLink to={practise.to}>{practise.label}</ButtonLink>}
          <Button variant="secondary" aria-expanded={logging} aria-controls="quran-memorisation-form" onClick={() => setLogging(!logging)}>Log progress</Button>
        </div>
        {logging && <div id="quran-memorisation-form"><LogMemorisation progress={progress} save={save} /></div>}
        {/* Finding 15: a list row with a chevron, not an underlined link. */}
        <Row title="Revision" subline={due ? `${due} ${due === 1 ? 'portion' : 'portions'} due today` : 'Nothing due today'}
          value={due ? <span className={s.due}>DUE</span> : undefined} chevron to={revisionTo} />
        <Row title="Goals" subline={`${progress.monthly_goal} pages a month${progress.focus ? ' · ' + (focusSurah(progress.focus)?.name ?? progress.focus) : ''}`}
          onClick={() => setGoals(!goals)} expanded={goals} controls="quran-goals-form" />
        {goals && <div id="quran-goals-form">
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
        </div>}
      </section>
    </>
  );
}
