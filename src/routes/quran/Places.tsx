import { useEffect, useRef, useState } from 'react';
import { Button, Row, SegmentedControl, Sheet, SubHeader, LoadError } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useQuran, type HifdhLog } from '../../lib/quran';
import { byJuz, bySurah, memorisedCount, memorisedRanges, partLine } from '../../lib/memorised';
import { COUNTED_ONCE, notNow, placeName, setNotNow, suggestedPlace, type Place } from '../../lib/memorisePlaces';
import { mushafAyah } from '../../lib/quranFocusMetadata';
import { SURAH_NAMES } from '../../lib/surahNames';
import s from './Quran.module.css';

/**
 * MEMORISE-PLACES (Reviewer, #830 29 Dec 00:12 and 01:55): where a memorised portion is, chosen by the member, and what
 * they've memorised by surah and by juz. Only while VITE_MEMORISE_PLACES is on; the callers check.
 */

function AyahPicker({ legend, value, onChange, autoFocus = false }: { legend: string; value: { surah: number; ayah: number } | null; onChange: (v: { surah: number; ayah: number } | null) => void; autoFocus?: boolean }) {
  const surah = value?.surah ?? 0;
  const max = surah ? mushafAyah(surah, 1)!.total : 286;
  const first = useRef<HTMLSelectElement>(null);
  // "Not quite" opens these: the focus goes to From, not back to the top of the page (Reviewer, #830 29 Dec 06:06).
  useEffect(() => { if (autoFocus) first.current?.focus(); }, [autoFocus]);
  return <fieldset className={s.placePick}>
    <legend>{legend}</legend>
    <select ref={first} aria-label={`${legend}: surah`} value={surah || ''} onChange={(e) => {
      const next = Number(e.target.value);
      onChange(next ? { surah: next, ayah: Math.min(value?.ayah ?? 1, mushafAyah(next, 1)!.total) } : null);
    }}>
      <option value="">Surah</option>
      {SURAH_NAMES.map((name, i) => <option key={name} value={i + 1}>{i + 1}. {name}</option>)}
    </select>
    <input aria-label={`${legend}: verse`} type="number" inputMode="numeric" min={1} max={max} placeholder="Verse" disabled={!surah}
      value={surah ? value?.ayah ?? '' : ''} onChange={(e) => surah && onChange({ surah, ayah: Math.max(1, Math.min(max, Number(e.target.value) || 1)) })} />
  </fieldset>;
}

const split = (key: string) => { const [surah, ayah] = key.split(':').map(Number); return { surah: surah!, ayah: ayah! }; };
const join = (v: { surah: number; ayah: number }) => `${v.surah}:${v.ayah}`;

/** From and To. A place is passed up only when both are there and From doesn't come after To. */
export function PlacePickers({ place, onChange, focusFirst = false }: { place: Place | null; onChange: (p: Place | null) => void; focusFirst?: boolean }) {
  const [from, setFrom] = useState<{ surah: number; ayah: number } | null>(place ? split(place.first) : null);
  const [to, setTo] = useState<{ surah: number; ayah: number } | null>(place ? split(place.last) : null);
  const set = (f: typeof from, t: typeof to) => {
    setFrom(f); setTo(t);
    const ok = f && t && mushafAyah(f.surah, f.ayah)!.ordinal <= mushafAyah(t.surah, t.ayah)!.ordinal;
    onChange(ok ? { first: join(f), last: join(t) } : null);
  };
  const backwards = from && to && mushafAyah(from.surah, from.ayah)!.ordinal > mushafAyah(to.surah, to.ayah)!.ordinal;
  return <div className={s.placeFields} data-places="">
    <div className={s.placePair}>
      <AyahPicker legend="From" value={from} onChange={(v) => set(v, to)} autoFocus={focusFirst} />
      <AyahPicker legend="To" value={to} onChange={(v) => set(from, v)} />
    </div>
    {backwards && <small role="alert">“From” comes after “To”. Swap them, or change one.</small>}
  </div>;
}

/**
 * In Log memorisation: one row, "Surah and verses (optional)", that opens a bottom sheet with From and To (Reviewer,
 * #830 29 Dec 06:06: the form stays four boxes). The portion's words can suggest a place, shown as a question with Use:
 * nothing is filled in or saved until they tap it. Once there's a place, the row says it, with Change.
 */
export function PlaceRow({ portion, place, onChange }: { portion: string; place: Place | null; onChange: (p: Place | null) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Place | null>(place);
  const suggestion = suggestedPlace(portion);
  const same = suggestion && place && suggestion.first === place.first && suggestion.last === place.last;
  return <div className={s.placeFields} data-place-row="">
    {suggestion && !place && !same && <p className={s.placeSuggest}>
      <span>{placeName(suggestion)}?</span>
      <Button variant="secondary" onClick={() => onChange(suggestion)}>Use</Button>
    </p>}
    {place
      ? <Row title={placeName(place)} value="Change" onClick={() => { setDraft(place); setOpen(true); }} />
      : <Row title="Surah and verses (optional)" subline="So each verse counts once" chevron onClick={() => { setDraft(null); setOpen(true); }} />}
    {open && <Sheet title="Surah and verses" closeLabel="Done" onClose={() => { if (draft) onChange(draft); setOpen(false); }}>
      <PlacePickers place={draft} onChange={setDraft} />
    </Sheet>}
  </div>;
}

/**
 * On Revision, at the top, one old portion without a place at a time (Reviewer 06:06: 40 old portions mustn't mean
 * 40 cards). Its words read as one surah's verses -> "Is this Surah Al-Mulk, verses 1 to 9?" with Yes and Not quite;
 * words that don't -> "Which surah and verses is “…”?" with Add them. Never guessed, never filled in silently. After an
 * answer (or Not now, on this device only) the next one comes.
 */
export function PlaceQuestions({ logs, save }: { logs: HifdhLog[]; save: (id: string, place: Place) => Promise<void> }) {
  const [done, setDone] = useState<Set<string>>(() => notNow());
  const waiting = logs.filter((l) => !l.revises && !l.first_ayah && !done.has(l.id));
  const next = waiting[0];
  if (!next) return null;
  const finish = (id: string, later: boolean) => { if (later) setNotNow(id); setDone((d) => new Set([...d, id])); };
  return <section className={s.placeQuestion} aria-label="Where your portions are" data-place-question={next.id}>
    <PlaceQuestion key={next.id} log={next} left={waiting.length} save={(p) => save(next.id, p)} onDone={(later) => finish(next.id, later)} />
  </section>;
}

function PlaceQuestion({ log, left, save, onDone }: { log: HifdhLog; left: number; save: (place: Place) => Promise<void>; onDone: (later: boolean) => void }) {
  const [editing, setEditing] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  const [state, setState] = useState<'idle' | 'saving' | 'error'>('idle');
  const suggestion = suggestedPlace(log.portion);
  const send = async (p: Place) => {
    setState('saving');
    try { await save(p); onDone(false); } catch { setState('error'); }
  };
  return <>
    {left > 1 && <p className={s.muted}>{left} portions to add</p>}
    {!editing && suggestion
      ? <>
        <p>“{log.portion}”: is this <strong>{placeName(suggestion)}</strong>?</p>
        <div className={s.pair}>
          <Button disabled={state === 'saving'} onClick={() => void send(suggestion)}>Yes</Button>
          <Button variant="secondary" onClick={() => setEditing(true)}>Not quite</Button>
        </div>
      </>
      : !editing
        ? <>
          <p>Which surah and verses is “{log.portion}”?</p>
          <div><Button variant="secondary" onClick={() => setEditing(true)}>Add them</Button></div>
        </>
        : <>
          <p>Which surah and verses is “{log.portion}”?</p>
          <PlacePickers place={null} onChange={setPlace} focusFirst />
          <Button disabled={!place || state === 'saving'} onClick={() => place && void send(place)}>Save</Button>
        </>}
    <button type="button" className={s.notNow} onClick={() => onDone(true)}>Not now</button>
    {state === 'error' && <p role="alert">We couldn’t save it. Check your connection and try again.</p>}
  </>;
}

/** The one row under the memorisation total on the Qur'an tab. */
export function MemorisedRow({ logs, to }: { logs: HifdhLog[]; to: string }) {
  const originals = logs.filter((l) => !l.revises);
  const count = memorisedCount(memorisedRanges(originals));
  const unplaced = originals.filter((l) => !l.first_ayah).length;
  return <Row title="By surah and juz" to={to} chevron
    subline={count ? `${count} ${count === 1 ? 'verse' : 'verses'}, counted once` : unplaced ? 'Add the surah and verses on Revision' : 'Nothing added yet'} />;
}

/** The page it opens: By surah and By juz, for the member alone. A whole surah reads "all 30": no badge, no share. */
export function MemorisedPage({ logs, backTo = '/grow/quran', revisionTo = '/grow/quran/revision' }: { logs: HifdhLog[]; backTo?: string; revisionTo?: string }) {
  const [view, setView] = useState<'surah' | 'juz'>('surah');
  const originals = logs.filter((l) => !l.revises);
  const ranges = memorisedRanges(originals);
  const count = memorisedCount(ranges);
  const parts = view === 'surah' ? bySurah(ranges) : byJuz(ranges);
  const unplaced = originals.filter((l) => !l.first_ayah).length;
  return <>
    <SubHeader title="What you’ve memorised" backTo={backTo} />
    <div className={s.body} data-memorised-page="">
      <section className={s.lookPanel}>
        <p className={s.memorisedTotal}><strong>{count}</strong> {count === 1 ? 'verse' : 'verses'}</p>
        <p className={s.muted}>{COUNTED_ONCE}</p>
      </section>
      <SegmentedControl label="Show" value={view} onChange={setView} options={[{ id: 'surah', name: 'By surah' }, { id: 'juz', name: 'By juz' }]} />
      <section className={`${s.lookPanel} ${s.lookRows}`} aria-label={view === 'surah' ? 'By surah' : 'By juz'}>
        {parts.length ? parts.map((p) => <Row key={p.n} title={partLine(p)} />)
          : <p className={s.muted}>Nothing here yet. Add the surah and verses when you log a portion, or on Revision.</p>}
      </section>
      {unplaced > 0 && <Row title={`${unplaced} ${unplaced === 1 ? 'portion' : 'portions'} without a surah and verse`}
        subline="Add them on Revision to count them here." to={revisionTo} chevron />}
    </div>
  </>;
}

/** The route: its own page, lazy, so the Qur'an tab only gains one row. */
export function Component() {
  const quran = useQuran();
  if (notLoaded(quran)) return <div className={s.body}><LoadError what="what you’ve memorised" reads={[quran]} /></div>;
  if (!quran.data) return <p className={s.body} role="status">Loading…</p>;
  return <MemorisedPage logs={quran.data.logs} />;
}
