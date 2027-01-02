import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button, EmptyState, Hero, Row, skyEnd } from '../../components/ui';
import { counterAt, doneToday, entriesOf, isDone, placeIn, saidCount, setForNow, SET_NAME, type AdhkaarSet } from '../../lib/adhkaar';
import { findDuas } from '../../lib/adhkaarSearch';
import { adhkaarOwnerOnly } from '../../lib/adhkaarOpen';
import { useAdhkaarAyat } from '../../lib/adhkaarAyat';
import type { readerContent } from '../../lib/quranReader';
import { ayatIn } from './ayatIn';
import s from './Adhkaar.module.css';

const Icon = ({ children }: { children: ReactNode }) => (
  <span className={s.icon} aria-hidden="true">
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
  </span>
);
const ICONS: Record<AdhkaarSet, ReactNode> = {
  morning: <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.600L7 7M17 17l1.4 1.400M18.4 5.600L17 7M7 17l-1.4 1.4" /></>,
  evening: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.500z" />,
  salah: <><path d="M4 20h16" /><path d="M6 20v-6h12v6" /><path d="M7 14c0-3 2.2-4.5 5-6.5 2.8 2 5 3.5 5 6.5" /><path d="M12 7.500v-3" /></>,
  everyday: <><path d="M4 11l8-7 8 7" /><path d="M6 10v10h12V10" /><path d="M10 20v-5h4v5" /></>,
};

type Props = { user: string; base?: string; now?: Date; live?: boolean; load?: typeof readerContent; alone?: boolean };

/** Grow › Adhkaar: the set for the time of day, then the others. */
export function Adhkaar({ user, base = '/grow/adhkaar', now: at, live, load, alone = adhkaarOwnerOnly }: Props) {
  const go = useNavigate();
  const [now] = useState(() => at ?? new Date());
  // Asked for as the tab opens, so the ayat are on the phone before anyone needs them with no connection.
  useAdhkaarAyat(ayatIn(live), load);
  const first = setForNow(now);
  const others = ([first === 'morning' ? 'evening' : 'morning', 'salah', 'everyday'] as const).filter((set) => entriesOf(set, live).length);
  const entries = entriesOf(first, live);
  const place = placeIn(user, first, now);
  const done = doneToday(entries, place);
  const said = done ? entries.length : saidCount(entries, place);
  const begun = !isDone(entries, place) && entries.some((entry) => place.counts[entry.id]);
  if (!entries.length && !others.length) return <div className={s.body}><EmptyState art="saved">The adhkaar aren’t here yet.</EmptyState></div>;
  const line = (set: AdhkaarSet) => {
    if (set === 'everyday') return 'Eating, leaving home, travel, sleep';
    const list = entriesOf(set, live);
    const got = placeIn(user, set, now);
    const n = saidCount(list, got);
    return n && !doneToday(list, got) ? `${n} of ${list.length} said` : `${list.length} adhkaar`;
  };
  return (
    <div className={s.page}>
      {entries.length > 0 && (
        <div data-sky-end="" ref={skyEnd} className={s.hero}>
          <Hero tint="quran" label={SET_NAME[first]} value={said} unit={` of ${entries.length}`} progress={said / entries.length * 100}
            progressLabel={`${SET_NAME[first]}: ${said} of ${entries.length} said`} tone="good" line={done ? 'Done for today' : undefined}>
            <Button block className={done ? s.soft : s.big} variant={done ? 'soft' : 'primary'} onClick={() => go(`${base}/${first}`)}>
              {begun ? 'Carry on' : done ? 'Say them again' : 'Start'}
            </Button>
          </Hero>
        </div>
      )}
      <div className={s.body}>
        <section className={s.panel} aria-label="More adhkaar">
          {others.map((set) => (
            <Row key={set} leading={<Icon>{ICONS[set]}</Icon>} title={SET_NAME[set]} subline={line(set)} chevron
              {...(set !== 'everyday' && doneToday(entriesOf(set, live), placeIn(user, set, now)) ? { tag: 'done' as const } : {})} onClick={() => go(`${base}/${set}`)} />
          ))}
        </section>
        {alone && <p className={s.source}>Only a few people can see Adhkaar for now, to check it. If something isn’t right, tell Muheez which one and what it should say.</p>}
      </div>
    </div>
  );
}

/**
 * Everyday du'as, by what they're for. Which one somebody opens ("When in debt") isn't in the address, so it's in no report of
 * a fault either, and nor is what was typed to find it: that's kept with this page's place in the history, so it's still there on the way back.
 */
export function Everyday({ user, base, live }: { user: string; base: string; live?: boolean }) {
  const go = useNavigate();
  const { state } = useLocation() as { state: { find?: string } | null };
  const [typed, setTyped] = useState(state?.find ?? '');
  const box = useRef<HTMLInputElement>(null);
  const find = typed.trim();
  const counted = counterAt(user);
  const found = find ? findDuas(find, live) : entriesOf('everyday', live);
  const see = (dua: string) => {
    if (find) go('.', { replace: true, state: { find } });
    go(`${base}/everyday/one`, { state: find ? { dua, find } : { dua } });
  };
  /** Out of this page's place in the history too, so it isn't back after the counter. */
  const clear = () => { setTyped(''); if (state?.find) go('.', { replace: true, state: null }); box.current?.focus(); };
  return (
    <div className={s.body}>
      <div className={s.search} role="search">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.500" /><path d="M16 16l4.500 4.500" /></svg>
        <input ref={box} type="search" aria-label="Search the du’as" placeholder="Search: sleep, travel, rain" value={typed} enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false}
          onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        {typed && <button type="button" aria-label="Clear" onClick={clear}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>}
      </div>
      {!find && <section className={s.panel} aria-label="Counter">
        <Row leading={<Icon><circle cx="12" cy="12" r="8.500" /><path d="M12 8.500v7M8.500 12h7" /></Icon>} title="Counter" subline={counted ? `You’re at ${counted}` : 'Count any dhikr you say'} chevron onClick={() => go(`${base}/everyday/counter`)} />
      </section>}
      <p className={s.found} role="status">{!find ? '' : found.length === 0 ? 'Nothing found. Try one word, like “sleep” or “rain”.' : `${found.length} found`}</p>
      {found.length > 0 && <section className={`${s.panel} ${s.list}`} aria-label={SET_NAME.everyday}>
        {found.map((entry) => <Row key={entry.id} title={entry.title} onClick={() => see(entry.id)} />)}
      </section>}
    </div>
  );
}

