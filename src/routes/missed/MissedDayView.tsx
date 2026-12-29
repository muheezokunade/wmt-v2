import { ButtonLink, Hero, Tag } from '../../components/ui';
import { AGREEMENT_LINE, clockOn, isApartPrayer, isCompulsoryForm, leftUndone, missedDayName, whyLine, type MissedDayPage, type MissedDayTask } from '../../lib/missedDay';
import { noteVerb } from '../../lib/missed';
import { PRAYER_KEYS, type PrayerName } from '../../lib/prayersApartDay';
import s from './MissedDay.module.css';

/**
 * One missed day (MISSED-DAY-PAGE): the score and why, what was left, then what was done and when. The member's own and an
 * admin's are the same page; what only the member may see comes only in their own answer. `items` is where a voice note
 * still owed is recorded: only on the member's own page, since an admin's is to read.
 */
/** Where a prayer falls in the day: Fajr first, Isha last. */
const prayerOrder = (t: MissedDayTask) => PRAYER_KEYS.indexOf(t.builtin as PrayerName);

export function MissedDayView({ page, items }: { page: MissedDayPage; items?: string }) {
  const left = leftUndone(page);
  const done = page.tasks.filter((t) => t.state === 'done' && !isApartPrayer(page, t));
  // PRAYERS-APART: on her own page, the prayers as their own short list; an admin never sees them.
  // The ones left first, each with "Not ticked" where the time goes (Reviewer, c679); within each, the day's own order,
  // Fajr to Isha, not the order the page's answer happens to give (ADMIN-WORDS: it came alphabetical).
  const prayers = page.prayers ? page.tasks.filter((t) => isApartPrayer(page, t))
    .sort((a, b) => Number(a.state === 'done') - Number(b.state === 'done') || prayerOrder(a) - prayerOrder(b)) : [];
  const compulsory = isCompulsoryForm(page);
  const aside = page.set_aside ?? [];
  const pardoned = page.status === 'pardoned';
  const why = whyLine(page);
  return (
    <>
      <div className={s.top}>
        {compulsory
          ? <Hero sky tint="neutral" label={pardoned ? 'NO LONGER MISSED' : 'MISSED'} value={missedDayName(page.day)} />
          : <Hero sky tint="neutral" label={pardoned ? 'NO LONGER MISSED' : 'MISSED'} value={page.pct} unit="%"
              line={page.prayers ? `${page.done} of ${page.total} actions done` : `${page.done} of ${page.total} done`} />}
      </div>
      <div className={s.body}>
        {why && <p className={s.why}>{why}</p>}
        {pardoned && <p className={s.since}>{page.undone ? 'An admin undid this since, so it no longer counts as missed.' : 'It was pardoned since, so it no longer counts as missed.'}</p>}

        {prayers.length > 0 && (
          <section aria-labelledby="prayers-h">
            <h2 id="prayers-h" className={s.h2}>{page.excused ? 'Remember Allaah' : `Prayers · ${prayers.filter((t) => t.state === 'done').length} of ${prayers.length}`}</h2>
            <ul className={s.list}>{prayers.map((t, i) => <Line key={i} task={{ ...t, must: false }} page={page} />)}</ul>
          </section>
        )}

        {compulsory ? null : page.total === 0 ? (prayers.length ? null : <p className={s.since}>There were no actions that day.</p>) : (
          <>
            {left.length > 0 && (
              <section aria-labelledby="left-h">
                <h2 id="left-h" className={s.h2}>Left undone · {left.length}</h2>
                <ul className={s.list}>{left.map((t, i) => <Line key={i} task={t} page={page} />)}</ul>
              </section>
            )}
            {done.length > 0 && (
              <section aria-labelledby="done-h">
                <h2 id="done-h" className={s.h2}>Done · {done.length}</h2>
                <ul className={s.list}>{done.map((t, i) => <Line key={i} task={t} page={page} />)}</ul>
              </section>
            )}
          </>
        )}

        {aside.length > 0 && (
          <section aria-labelledby="aside-h">
            <h2 id="aside-h" className={s.h2}>Set aside · {aside.length}</h2>
            <ul className={s.list}>{aside.map((t, i) => <li key={i} className={`${s.row} ${s.aside}`}><span className={s.title}>{t.title}</span></li>)}</ul>
            <p className={s.note}>These didn’t count that day.{aside.some((t) => t.why === 'excused') ? ' Only you see them here.' : ''}</p>
          </section>
        )}

        {items && page.owed && (
          <div className={s.owed}>
            <ButtonLink block relative="path" to={`${items}/${page.owed.id}`}>{page.owed.kind === 'donation' ? 'Upload proof' : `${noteVerb()} voice note`}</ButtonLink>
            {page.reason === 'prayer' && <p className={s.note}>{AGREEMENT_LINE}</p>}
          </div>
        )}
      </div>
    </>
  );
}

function Line({ task: t, page }: { task: MissedDayTask; page: MissedDayPage }) {
  // As on Today: on excused days the five prayers are "Remember Allaah", for the member alone.
  const remember = Boolean(t.builtin && page.excused);
  const small = t.state === 'late' && t.ticked_at ? `Ticked at ${clockOn(t.ticked_at, page)}, after ticking closed, so it didn’t count`
    : t.state === 'done' && t.saved_at ? `saved at ${clockOn(t.saved_at, page)}` : null;
  return (
    <li className={s.row}>
      {t.state === 'done' && t.ticked_at && <span className={s.when}>{clockOn(t.ticked_at, page)}</span>}
      {t.state !== 'done' && isApartPrayer(page, t) && !page.excused && <span className={s.when}>Not ticked</span>}
      <span className={s.what}>
        <span className={s.title}>{remember ? 'Remember Allaah' : t.title}</span>
        {remember && <span className={s.sub}>{t.title} time</span>}
        {small && <span className={s.sub}>{small}</span>}
      </span>
      {t.must && <Tag kind="must" />}
    </li>
  );
}
