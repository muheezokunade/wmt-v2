import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button, SubHeader } from '../../components/ui';
import {
  entriesOf, isDone, isSaid, keepPlace, placeIn, saidCount, saidOf, SET_NAME, shownSource, startAt, type AdhkaarSet, type Dhikr, type Place,
} from '../../lib/adhkaar';
import { filled, useAdhkaarAyat, type KeptAyat } from '../../lib/adhkaarAyat';
import { forAmiri } from '../../lib/quranFont';
import type { readerContent } from '../../lib/quranReader';
import { mushafNumber, surahName } from '../../lib/surahNames';
import { ayatIn } from './ayatIn';
import '../quran/quranFont.css';
import s from './Adhkaar.module.css';

/** A second tap by accident, just as the next one opens, isn't counted on it. */
const SETTLE_MS = 450;

/** The ayah's number, in its brackets, in place of the bare one our source may end with. */
const withNumber = (text: string, key: string) => `${text.replace(/[\s0-9٠-٩۰-۹﴾﴿۝]+$/u, '')} ﴿${mushafNumber(key.split(':')[1]!)}﴾`;
const nameOf = (keys: string[]) => `${surahName(keys[0]!)} ${keys[0]}${keys.length > 1 ? `–${keys.at(-1)!.split(':')[1]}` : ''}`;

/** What to show of the Arabic, or null while an ayah in it isn't on this phone. */
function arabicOf(entry: Dhikr, ayat: KeptAyat): string | null {
  if (entry.arabic) return filled(entry.arabic, ayat);
  return entry.ayat?.every((key) => ayat[key]) ? entry.ayat.map((key) => withNumber(ayat[key]!.arabic, key)).join(' ') : null;
}

/** The meaning. Where an ayah stands, that ayah's own meaning in full, on its own and named: a translation is never cut. */
function Meaning({ entry, ayat }: { entry: Dhikr; ayat: KeptAyat }) {
  const quran = entry.ayat?.map((key) => ayat[key]?.meaning).filter(Boolean).join(' ');
  const [before = '', after = ''] = (entry.meaning ?? '{ayah}').split(/\{ayah\}\.?/).map((part) => part.trim());
  if (!entry.ayat) return <p className={s.meaning}>{entry.meaning}</p>;
  return <>
    {before && <p className={s.meaning}>{before}</p>}
    {quran && <div><p className={s.meaning}>{quran}</p><p className={s.source}>Qur’an · {nameOf(entry.ayat)}</p></div>}
    {!quran && <p className={s.source}>Qur’an · {nameOf(entry.ayat)}</p>}
    {after && <p className={s.meaning}>{after}</p>}
  </>;
}

function Words({ entry, arabic, ayat, failed }: { entry: Dhikr; arabic: string | null; ayat: KeptAyat; failed: boolean }) {
  const bismillah = entry.arabic ? undefined : ayat[entry.ayat?.[0] ?? '']?.bismillah;
  const source = shownSource(entry.source);
  return (
    <div className={s.words} key={entry.id}>
      <h2 tabIndex={-1} data-dhikr-title="">{entry.title}</h2>
      {arabic === null ? (
        <p className={s.latin} role="status">{failed || navigator.onLine === false
          ? `This one ${entry.latin ? 'has an ayah in it that' : 'is from the Qur’an and'} isn’t on this phone yet. It opens when you’re online. You can skip it for now.`
          : 'Loading the ayat…'}</p>
      ) : <>
        {bismillah && <p className={s.bismillah} lang="ar" dir="rtl">{forAmiri(bismillah)}</p>}
        <p className={s.arabic} lang="ar" dir="rtl" data-long={arabic.length > 220 ? '' : undefined}>{forAmiri(arabic)}</p>
        {entry.latin && <p className={s.latin}>{entry.latin.replace('{ayah}', '(the ayah)')}</p>}
        <Meaning entry={entry} ayat={ayat} />
      </>}
      {entry.note && <p className={s.source}>{entry.note}</p>}
      {source && <p className={s.source}>{source}</p>}
    </div>
  );
}

function Tick() {
  return (
    <span className={s.tick} aria-hidden="true">
      <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.500l4.5 4.500L19 7.5" /></svg>
    </span>
  );
}

/** The end of a set: done when every one was said; otherwise it says how many are left for later and offers them. */
export function Finished({ set, said, total, onSkipped, onBack }: { set: AdhkaarSet; said: number; total: number; onSkipped: () => void; onBack: () => void }) {
  const left = total - said;
  return (
    <div className={s.done}>
      {left === 0 && <Tick />}
      <h1 tabIndex={-1} data-dhikr-title="">{left === 0 ? `${SET_NAME[set]}, done` : `${said} of ${total} said`}</h1>
      <p>{left === 0 ? 'May Allaah accept it from you.' : `${left} left for later.`}</p>
      <div className={s.lead}>
        {left > 0 && <Button block className={s.big} onClick={onSkipped}>{left === 1 ? 'Say it now' : 'Say them now'}</Button>}
        <Button block className={left > 0 ? s.soft : s.big} variant={left > 0 ? 'soft' : 'primary'} onClick={onBack}>Back to Adhkaar</Button>
      </div>
    </div>
  );
}

/** `find`: what was typed to get to this one; back goes to what it found. */
type Props = { user: string; set: AdhkaarSet; only?: string; find?: string | undefined; base?: string; now?: () => Date; live?: boolean; load?: typeof readerContent };

/** Saying one: the words, and a big button that counts each tap and goes on by itself at the last one. */
export function Say({ user, set, only, find, base = '/grow/adhkaar', now = () => new Date(), live, load }: Props) {
  const go = useNavigate();
  const { pathname, state } = useLocation();
  const all = entriesOf(set, live);
  const entries = only ? all.filter((entry) => entry.id === only) : all;
  // Its last screen is kept with this page's place in the history. So it's still there when WMT itself opens around it, as the
  // connection comes back (AdhkaarAlone), or on the way back to it; the tab opens a new page, which starts again.
  const [finished, setFinished] = useState(() => !only && (state as { ended?: boolean } | null)?.ended === true && saidCount(entries, placeIn(user, set, now(), true)) > 0);
  const [place, setPlace] = useState<Place>(() => {
    const at = now();
    if (finished) return placeIn(user, set, at, true);
    const kept = only ? { ...placeIn(user, set, at), counts: {} } : placeIn(user, set, at);
    // "Say them again": a set already done today opens from its start, with nothing counted.
    return isDone(entries, kept) ? { ...kept, at: null, counts: {} } : kept;
  });
  const [index, setIndex] = useState(() => startAt(entries, place));
  const moved = useRef(0);
  const { ayat, failed } = useAdhkaarAyat(ayatIn(live), load);
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef(`${index}${finished}`);

  // Each new one starts at its top, and a screen reader reads its title.
  useEffect(() => {
    if (shown.current === `${index}${finished}`) return;
    shown.current = `${index}${finished}`;
    window.scrollTo(0, 0);
    root.current?.querySelector<HTMLElement>('[data-dhikr-title]')?.focus({ preventScroll: true });
  }, [index, finished]);

  const entry = entries[index];
  const leave = () => go(`${base}${only ? '/everyday' : ''}`, find ? { state: { find } } : undefined);
  if (!entry) return <SubHeader title={SET_NAME[set]} backTo={base} />;
  const keep = (to: Place) => {
    const next: Place = isDone(entries, to) ? { ...to, done: true } : to;
    setPlace(next);
    if (!only) keepPlace(user, set, next);
  };
  const end = (ended: boolean) => { setFinished(ended); go(pathname, { replace: true, state: ended ? { ended } : null }); };
  const open = (to: number, from: Place) => {
    moved.current = Date.now();
    if (only) { leave(); return; }
    if (to >= entries.length) { keep({ ...from, at: null, touched: now().getTime() }); end(true); return; }
    keep({ ...from, at: entries[to]!.id, touched: now().getTime() });
    setIndex(to);
  };
  const said = saidOf(entry, place);
  const arabic = arabicOf(entry, ayat);
  const tap = () => {
    if (Date.now() - moved.current < SETTLE_MS) return;
    if (isSaid(entry, place)) { open(index + 1, place); return; }
    const next: Place = { ...place, at: entry.id, counts: { ...place.counts, [entry.id]: said + 1 }, touched: now().getTime() };
    if (said + 1 >= entry.times) open(index + 1, next); else keep(next);
  };

  if (finished) {
    return <div ref={root}><Finished set={set} said={saidCount(entries, place)} total={entries.length} onBack={() => go(base)}
      onSkipped={() => { end(false); open(entries.findIndex((item) => !isSaid(item, place)), place); }} /></div>;
  }
  return (
    <div className={s.read} ref={root}>
      <SubHeader title={SET_NAME[set]} onBack={leave} />
      {!only && (
        <div className={s.where}>
          <span>{index + 1} of {entries.length}</span>
          <div className={s.track} aria-hidden="true"><span style={{ width: `${(index + 1) / entries.length * 100}%` }} /></div>
        </div>
      )}
      <Words entry={entry} arabic={arabic} ayat={ayat} failed={failed} />
      <div className={s.foot}>
        {!only && index > 0 ? <button type="button" className={s.side} aria-label="Back to the one before" onClick={() => open(index - 1, place)}>Back</button> : <span />}
        <button type="button" className={s.count} style={{ ['--said' as string]: said / entry.times * 100 }} onClick={tap} disabled={arabic === null}
          aria-label={entry.times === 1 ? 'Tap when you’ve said it' : `Said ${said} of ${entry.times}. Tap each time you say it.`}>
          <b>{said}</b><span>of {entry.times}</span>
        </button>
        {!only ? <button type="button" className={s.side} onClick={() => open(index + 1, place)}>{isSaid(entry, place) ? 'Next' : 'Skip'}</button> : <span />}
      </div>
    </div>
  );
}
