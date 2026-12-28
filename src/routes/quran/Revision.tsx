import { useState, type ReactNode, type FormEvent } from 'react';
import { Button, ButtonLink, Hero, Row, Sheet } from '../../components/ui';
import { quranDay, readForm, revisionBank, type CircleDetails, type HifdhLog, type QuranProgress, type QuranWrite } from '../../lib/quran';
import { memorisePath, practicePortion } from '../../lib/quranMemorise';
import { ayahName } from '../../lib/surahNames';
import { LogMemorisation } from './Personal';
import { Field } from './QuranForms';
import s from './Quran.module.css';

const shortDay = (day: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));
const FIRMNESS = ['Needs practice', 'Still learning', 'Getting firmer', 'Firm', 'Very firm'];

/** N-64: asked once they've revised a portion: how firm it felt, in one tap, and Log revision. */
export function LogRevision({ log, today, save, onLogged }: {
  log: Pick<HifdhLog, 'id' | 'portion' | 'unit'>; today: string; save: QuranWrite; onLogged?: () => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [firmness, setFirmness] = useState(0);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!firmness || state === 'saving') return;
    const day = readForm(new FormData(event.currentTarget), 'day');
    setState('saving');
    try {
      await save('log_quran_hifdh', { p_id: id, p_revises: log.id, p_day: day, p_firmness: firmness, p_portion: '', p_units: 1, p_unit: log.unit });
      setState('saved');
      onLogged?.();
    } catch { setState('error'); }
  }
  if (state === 'saved') return <p role="status">Revision logged. We’ll bring {log.portion} back when it’s due.</p>;
  return <form className={s.logRevision} onSubmit={(event) => void submit(event)}>
    <fieldset disabled={state === 'saving'}>
      <legend>How firm did it feel?</legend>
      <div className={s.firmness}>
        {FIRMNESS.map((label, index) => <label key={label}>
          <input type="radio" name="firmness" value={index + 1} checked={firmness === index + 1} onChange={() => setFirmness(index + 1)} />
          <strong aria-hidden="true">{index + 1}</strong>{label}
        </label>)}
      </div>
    </fieldset>
    <details className={s.otherDay}>
      <summary>Revised on another day?</summary>
      <Field label="Revision date" help="You can log the previous 30 days.">
        {(field) => <input id={field} name="day" type="date" min={quranDay(today, -30)} max={today} defaultValue={today} required />}
      </Field>
    </details>
    <Button type="submit" block disabled={!firmness || state === 'saving'}>{state === 'saving' ? 'Saving…' : 'Log revision'}</Button>
    {state === 'error' && <p role="alert">We couldn’t save your revision. Check your connection and try again.</p>}
  </form>;
}

export function QuranRevision({ progress, logs, checks = [], user, save, savedAyahs = [], memoriseTo = '/grow/quran/memorise', testTo, watch }: {
  progress: QuranProgress; logs: HifdhLog[]; checks?: CircleDetails['checks']; user: string; save: QuranWrite;
  /** TEST YOURSELF (pictures only so far): where a portion's test opens. Left out in the app until the switch is on. */
  testTo?: (portion: string) => string | undefined;
  /** TEST YOURSELF: the first portion's words to watch, shown before the rest. */
  watch?: ReactNode;
  /** G-16: ayat the member added from the reader's ayah sheet. */
  memoriseTo?: string;
  savedAyahs?: { ayah_key: string; page: number }[];
}) {
  const [logging, setLogging] = useState<HifdhLog | null>(null);
  const [adding, setAdding] = useState(false);
  const [logged, setLogged] = useState('');
  const { today } = progress;
  const bank = revisionBank(logs, today);
  const latestChecks = new Map([...checks.filter((check) => check.member_id === user)].reverse().map((check) => [check.portion.toLowerCase(), check]));
  const dueOn = (log: { portion: string; due: string; lastDay: string }) => {
    const assigned = latestChecks.get(log.portion.toLowerCase())?.revision_due_on;
    return assigned && assigned > log.lastDay && assigned < log.due ? assigned : log.due;
  };
  const portions = [...bank.recent, ...bank.older];
  const due = portions.filter((log) => dueOn(log) <= today).sort((a, b) => dueOn(a).localeCompare(dueOn(b)));
  // A checker can ask for a portion that was never logged as memorised. It counts from the day they set.
  const inBank = new Set(portions.map((log) => log.portion.toLowerCase()));
  const asked = [...latestChecks.values()].filter((check) => (check.rating === 1 || check.rating === 2) && !inBank.has(check.portion.toLowerCase()));
  const askedDue = asked.filter((check) => (check.revision_due_on ?? today) <= today);
  const count = due.length + askedDue.length;
  /** A portion opens on its ayat, with Log revision under them. One we can't find in the Mushaf goes straight to Log revision. */
  function practiceLink(portion: string, log?: string) {
    const range = practicePortion(portion);
    return range ? memorisePath(memoriseTo, range, undefined, 'revision') + (log ? '&log=' + encodeURIComponent(log) : '') : undefined;
  }
  const portion = (log: (typeof portions)[number]) => {
    const to = practiceLink(log.portion, log.id);
    const isDue = dueOn(log) <= today;
    return <Row key={log.id} title={log.portion} {...(to ? { to } : { onClick: () => setLogging(log) })}
      subline={log.units + ' ' + log.unit + ' · Strength ' + log.lastFirmness + ' of 5' + (isDue ? '' : ' · Next ' + shortDay(dueOn(log)))}
      value={isDue ? <span className={s.chip}>Due today</span> : undefined} />;
  };
  const first = due[0];
  const firstTo = first && practiceLink(first.portion, first.id);
  const askedTo = askedDue.map((check) => [check.portion, practiceLink(check.portion)] as const).find(([, to]) => to);
  const empty = portions.length === 0;
  const nothing = empty && count === 0;
  const none = empty && latestChecks.size === 0 && savedAyahs.length === 0;
  const next = [...portions.map((log) => dueOn(log)), ...asked.map((check) => check.revision_due_on ?? today)].sort()[0];

  return <>
    <div className={s.hero}>
      <Hero tint="quran" label="Today’s revision" value={nothing ? <span className={s.nothing}>{none ? 'Nothing to revise yet' : 'Nothing due today'}</span> : count}
        unit={nothing ? undefined : count === 1 ? ' portion' : ' portions'}
        line={count ? [...due, ...askedDue].map((item) => item.portion).join(' · ') : next ? (empty ? '' : 'You’re caught up. ') + 'Next on ' + shortDay(next) + '.' : undefined}>
        {first && (firstTo ? <ButtonLink block className={s.start} to={firstTo}>Start with {first.portion}</ButtonLink>
          : <Button block className={s.start} onClick={() => setLogging(first)}>Start with {first.portion}</Button>)}
        {!first && askedTo && <ButtonLink block className={s.start} to={askedTo[1]!}>Start with {askedTo[0]}</ButtonLink>}
        {first && testTo?.(first.portion) && <>
          <ButtonLink block variant="secondary" className={s.start} to={testTo(first.portion)!}>Test yourself</ButtonLink>
          <p className={s.testHint}>See the start of each ayah and say the rest.</p>
        </>}
      </Hero>
    </div>
    {watch}
    {logged && <p role="status">{logged}</p>}
    {empty && <section className={s.block}>
      <p>Log what you’ve memorised and it will come back here for revision.</p>
      <Button block variant={none ? 'primary' : 'secondary'} onClick={() => setAdding(true)}>Log memorisation</Button>
    </section>}
    {latestChecks.size > 0 && <section className={s.lookPanel}>
      <h2>Recitation</h2>
      {[...latestChecks.values()].map((check) => <Row key={check.id} title={check.portion} to={practiceLink(check.portion)}
        subline={check.rating === null ? 'Recitation due' : check.rating === 3 ? 'Passed recitation'
          : 'Revise from ' + (check.revision_due_on ? shortDay(check.revision_due_on) : 'today')} />)}
    </section>}
    {!empty && <section className={s.block}>
      <h2>Revision bank</h2>
      {([['Recent revision', bank.recent], ['Older revision', bank.older]] as const).map(([name, list]) => list.length > 0 && <section key={name}>
        <h3>{name}</h3>
        {list.map(portion)}
      </section>)}
    </section>}
    {savedAyahs.length > 0 && <section className={s.block}>
      <h2>Saved ayat</h2>
      {savedAyahs.map((item) => <Row key={item.ayah_key} title={ayahName(item.ayah_key)} subline={'Page ' + item.page + ' · Practise this ayah'} to={practiceLink(item.ayah_key)} />)}
    </section>}
    {logging && <Sheet title={logging.portion} closeLabel="Close" onClose={() => setLogging(null)}>
      <p className={s.muted}>Revise it from your Mushaf, then log it here.</p>
      <LogRevision log={logging} today={today} save={save}
        onLogged={() => { setLogged('Revision logged: ' + logging.portion + '.'); setLogging(null); }} />
    </Sheet>}
    {adding && <Sheet title="Log memorisation" closeLabel="Close" onClose={() => setAdding(false)}>
      <LogMemorisation progress={progress} save={async (action, args) => {
        await save(action, args);
        setLogged('Saved to your revision bank.');
        setAdding(false);
      }} />
    </Sheet>}
  </>;
}
