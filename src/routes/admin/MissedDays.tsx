import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { Button, LoadError, Row, ScreenSkeleton, SegmentedControl, SubHeader, TextButton } from '../../components/ui';
import { BackIcon } from '../../components/ui/icons';
import { notLoaded } from '../../lib/loaded';
import { StillTaps } from '../../components/StillTaps';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { clearable, groupQueue, isOwnItem, itemState, namesOnce, settledLists, toConfirm, toDo, unsettled, useMissedQueue, type QueueItem } from '../../lib/adminMissed';
import { initials } from '../../lib/families';
import { formatDateTimeIn } from '../../lib/time';
import { lateThisWeek } from '../../lib/lateTicks';
import { ClearOwedSheet } from './ClearOwedSheet';
import { MissItemDetail, SeeDay } from './MissItemDetail';
import { useMissedDays } from '../../lib/undoMissed';
import { missedHeading, shortDay, whatOwed } from './missedWords';
import { SettledList } from './SettledList';
import { blockedCount, useAdminMembers } from '../../lib/adminMembers';
import s from './Admin.module.css';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * /admin/missed-days (A-01; 07 C5, C21; canvas "Admin console · Missed days"): every item a missed
 * day opened, with its deadline in the member's own time. Play the voice note or open the proof,
 * then Confirm or Ask again (with a note). Both go to the audit log (D-05's review_miss_item).
 */
/** MISSED-TABS (Muheez, 2 Jan): what's done has tabs of its own, so every number on To do is something still to do. */
type Tab = 'todo' | 'confirmed' | 'cleared';
type Filter = 'to_confirm' | 'all' | 'reflection_note' | 'buddy_note' | 'donation' | 'overdue';

// #27, 12 Dec (Reviewer): grouped by member and missed day, most urgent first, 20 groups a page.
const PAGE = 20;

/**
 * MISSED-DAY-PAGE: an admin goes through several people one after the other, so Back brings the same list back: the tab, the filter,
 * how much of it was shown, how far down they were, and focus on the "See what happened" they opened. Kept in memory, never
 * in the address, and only for Back: opened afresh, the list starts afresh.
 */
type Place = { space: string; tab: Tab; chosen: Filter | null; pages: number; listAt: number; opened?: { from: string; at: number } | undefined };
let kept: Place | null = null;

const clock = (at: string, tz: string) => formatDateTimeIn(new Date(at), tz);
const mmss = (sec: number | null) => (sec === null ? '' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);

/** N-123: late is amber and on time is green, so neither needs reading twice. */
function badge(item: QueueItem, now: number): { text: string; tone: string | undefined } {
  const st = itemState(item, now);
  if (st === 'overdue') return { text: 'Overdue', tone: s.chipBad };
  if (st === 'to_confirm') {
    return item.submitted_at && Date.parse(item.submitted_at) > Date.parse(item.due_at) ? { text: 'Late', tone: s.chipWarn } : { text: 'On time', tone: s.chipGood };
  }
  return { text: `Due in ${Math.max(1, Math.round((Date.parse(item.due_at) - now) / 3_600_000))}h`, tone: s.chipQuiet };
}

/** The facts under an item. Each stays whole when the line wraps. */
function facts(item: QueueItem): string[] {
  const sent = `sent ${clock(item.submitted_at ?? item.due_at, item.owner.time_zone)}`;
  if (item.status === 'open') return [item.note ? `Asked again: ${item.note}` : item.kind === 'donation' ? 'No proof yet' : 'Not recorded yet'];
  if (item.kind === 'donation') return ['Proof uploaded', sent];
  if (item.submitted_via === 'whatsapp') return ['Sent on WhatsApp: check the group', sent];
  // The member can delete her note, and an admin can remove it, from Community → Voice notes.
  if (!item.file_id) return ['Voice note deleted', sent];
  return [`${mmss(item.file?.duration_seconds ?? null)} recorded`, sent];
}

export function Component() {
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const queue = useMissedQueue(space.id);
  // WHY-MISSED: the reason, from the admins' own list of missed days (31 days). Without it a row reads as before.
  const missedRead = useMissedDays(space.id, space.role === 'owner' || space.role === 'admin');
  // ADMIN-WORDS: the Members screen's own list (Admin home reads the same), so "can't tick" is the number Members shows.
  const membersRead = useAdminMembers(space.id, space.role === 'owner' || space.role === 'admin');
  const blocked = membersRead.data ? blockedCount(membersRead.data) : null;
  const missedDays = missedRead.data?.missed;
  // SYNC-LATER part B: ticks that reached us after their day's lock (by the phone's own clock), newest first.
  const late = missedRead.data?.late ?? [];
  const reasons = useMemo(() => new Map((missedDays ?? []).map((d) => [`${d.member.id}:${d.day}`, d.reason ?? null])), [missedDays]);
  const whyOf = (i: QueueItem) => reasons.get(`${i.member_id}:${i.day}`) ?? null;
  const arrived = useNavigationType();
  const [back] = useState(() => (arrived === 'POP' && kept?.space === space.id ? kept : null));
  const [tab, setTab] = useState<Tab>(back?.tab ?? 'todo');
  const [chosen, setChosen] = useState<Filter | null>(back?.chosen ?? null);
  const [pages, setPages] = useState(back?.pages ?? 1);
  const [notice, setNotice] = useState<string | null>(null);
  // After Clear, the page goes to the line that says what was cleared. A closing sheet gives focus back to the button that
  // opened it, far down the list, so this comes after that.
  const said = useRef<HTMLParagraphElement>(null);
  const goToNotice = useRef(false);
  useEffect(() => {
    if (!notice || !goToNotice.current) return;
    goToNotice.current = false;
    said.current?.focus();
    said.current?.scrollIntoView?.({ block: 'center' }); // at the top of the page it was below a short phone's screen
  }, [notice]);
  const [clearing, setClearing] = useState<{ name: string; items: QueueItem[]; own: QueueItem[] } | null>(null);
  // M-64: on a phone or tablet the item opens as a page of its own, so Back leads to the list and the same place in
  // it. Beside the list on a laptop, where the first one waiting is already open. The item isn't in the address.
  const navigate = useNavigate();
  const location = useLocation();
  const selected = (location.state as { item?: string } | null)?.item;
  const place = useRef(back?.listAt ?? 0);
  const detail = useRef<HTMLElement>(null);
  const now = Date.now();

  const everything = useMemo(() => queue.data?.items ?? [], [queue.data]);
  const items = useMemo(() => everything.filter(toDo), [everything]);
  const settled = useMemo(() => settledLists(everything, missedRead.data?.undone ?? []), [everything, missedRead.data]);
  const fits = (i: QueueItem, f: Filter) =>
    f === 'all' ? true : f === 'to_confirm' ? toConfirm(i, userId) : f === 'overdue' ? itemState(i, now) === 'overdue' : i.kind === f;
  const many = (f: Filter) => items.filter((i) => fits(i, f)).length;
  // A filter that has run out isn't offered, so the list goes back to what waits for Confirm, or to all of it.
  const offered = (f: Filter) => f === 'to_confirm' || f === 'all' || many(f) > 0;
  const filter: Filter = chosen && offered(chosen) ? chosen : many('to_confirm') > 0 ? 'to_confirm' : 'all';
  const shown = items.filter((i) => fits(i, filter));
  const groups = groupQueue(shown, now);
  const visible = groups.slice(0, pages * PAGE);
  const waiting = (i: QueueItem) => i.status === 'submitted';
  const chosenItem = tab === 'todo' ? items.find((i) => i.id === selected && waiting(i)) : undefined;
  const current = tab === 'todo' ? (chosenItem ?? visible.flatMap((g) => g.items).find(waiting) ?? null) : null;
  const openId = chosenItem?.id;

  function open(id: string) {
    setNotice(null);
    if (!openId) place.current = window.scrollY;
    void navigate({ pathname: location.pathname, search: location.search }, { state: { item: id }, replace: Boolean(selected), preventScrollReset: true });
  }
  function done(text: string) {
    setNotice(text);
    if (selected) void navigate(-1);
  }
  // N-124: a page of its own when the page's column is narrow (the CSS splits at 900px of column, not window).
  const column = useRef<HTMLDivElement>(null);
  const narrow = () => (column.current?.clientWidth ?? window.innerWidth) < 900;
  useEffect(() => {
    if (!narrow()) return;
    if (openId) detail.current?.scrollIntoView?.({ block: 'start' });
    else if (place.current) window.scrollTo(0, place.current);
  }, [openId]);
  useEffect(() => { kept = { space: space.id, tab, chosen, pages, listAt: place.current }; }, [space.id, tab, chosen, pages]);
  // After the effect above, and once the rows are there: the queue may have to be read again.
  const returned = useRef(false);
  const ready = Boolean(queue.data);
  useEffect(() => {
    if (returned.current || !ready || !back?.opened) return;
    returned.current = true;
    window.scrollTo?.(0, back.opened.at);
    column.current?.querySelector<HTMLElement>('[data-back-here]')?.focus({ preventScroll: true });
  }, [ready, back]);
  const see = (from: string) => ({
    back: back?.opened?.from === from,
    onOpen: () => { kept = { space: space.id, tab, chosen, pages, listAt: place.current, opened: { from, at: window.scrollY } }; },
  });

  if (space.role !== 'owner' && space.role !== 'admin') {
    return (
      <>
        <SubHeader title="Missed days" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>
          Only the group owner and admins can confirm missed-day items.
        </p>
      </>
    );
  }

  // Never "0 to confirm" and "Every missed day is dealt with" when the queue couldn't be read.
  if (notLoaded(queue)) {
    return (
      <>
        <SubHeader title="Missed days" backTo="/you" />
        <div className={s.body}><LoadError what="the missed days" reads={[queue]} /></div>
      </>
    );
  }

  const count = (k: QueueItem['kind']) => items.filter((i) => toConfirm(i, userId) && i.kind === k).length;
  const NAMES: Array<[Filter, string]> = [['to_confirm', 'To confirm'], ['overdue', 'Overdue'], ['all', 'All'],
    ['reflection_note', 'Voice notes'], ['buddy_note', 'Buddy notes'], ['donation', 'Donations']];
  // No number until it's known: days undone are read apart, and "Cleared 2" mustn't turn into "Cleared 5" on a slow line.
  const tabName = (name: string, n: number, known: boolean) => (known ? `${name} ${n}` : name);
  const TABS: Array<{ id: Tab; name: string }> = [
    { id: 'todo', name: tabName('To do', items.length, ready) },
    { id: 'confirmed', name: tabName('Confirmed', settled.confirmed.length, ready) },
    { id: 'cleared', name: tabName('Cleared', settled.cleared.length, ready && Boolean(missedRead.data)) },
  ];

  return (
    <>
      <SubHeader title="Missed days" subline="What members owe for missed days. Deadlines are in each member's own time."
        onBack={() => void (openId && narrow() ? navigate(-1) : navigate('/you'))} />
      <div ref={column} className={`${s.body} ${s.wide} ${s.pages}`} data-open={openId ? '' : undefined}>
        <div className={`${s.tiles} ${s.tilesThree}`}>
          <div className={s.tile}>
            <div className={s.tileLabel}>TO CONFIRM</div>
            <div className={s.tileNum}>{many('to_confirm')}</div>
            <div className={s.tileLine}>
              {plural(count('reflection_note'), 'voice note')} · {plural(count('buddy_note'), 'buddy note')} · {plural(count('donation'), 'donation')}
            </div>
          </div>
          {/* ADMIN-WORDS: how many people can't tick (the Members screen's own "Blocked"), then the things overdue. */}
          <div className={s.tile}>
            <div className={s.tileLabel}>CAN’T TICK</div>
            <div className={s.tileNum}>{blocked ?? '—'}</div>
            <div className={s.tileLine}>{blocked === 1 ? 'member' : 'members'} · {plural(many('overdue'), 'thing')} overdue</div>
          </div>
          <div className={s.tile}>
            <div className={s.tileLabel}>BLOCKED 3 DAYS RUNNING</div>
            <div className={s.tileNum}>{queue.data?.blocked3.length ?? 0}</div>
            <div className={s.tileLine}>
              {namesOnce((queue.data?.blocked3 ?? []).map((b) => b.first_name)) || 'Nobody'}
              {(queue.data?.blocked3.length ?? 0) > 0 ? ' · contact them today' : ''}
            </div>
          </div>
        </div>

        {/* UNDO-MISS: a day that wrongly counted, whatever its items say. */}
        <div className={s.undoRow}><div className={s.lookGroup}>
          <Row title="Undo a missed day" subline="For a day that wrongly counted, such as ticks that didn't save" to="/admin/missed-days/undo" />
          {/* SYNC-LATER part B: one row, opening its own page; none when nothing arrived late in the last 90 days. */}
          {late.length > 0 && <Row title="Ticks that arrived late" subline={`${lateThisWeek(late)} this week`} to="/admin/missed-days/late" />}
        </div></div>


        <div className={s.tabsRow}>
          <SegmentedControl label="Which missed days" value={tab} options={TABS} onChange={(next) => { setTab(next); setPages(1); setNotice(null); }} />
        </div>

        {tab === 'todo' && (
          <div className={s.filters} role="group" aria-label="Show">
            {NAMES.filter(([id]) => offered(id)).map(([id, name]) => (
              <button key={id} type="button" aria-pressed={filter === id} className={`${s.filter} ${filter === id ? s.filterOn : ''}`} onClick={() => { setChosen(id); setPages(1); }}>
                {name} {many(id)}
              </button>
            ))}
          </div>
        )}

        {notice && (
          <p ref={said} tabIndex={-1} className={s.summary} role="status">
            {notice}
          </p>
        )}

        {tab === 'confirmed' && <SettledList lines={settled.confirmed} pages={pages} onMore={() => setPages((n) => n + 1)} empty="Nothing confirmed in the last 30 days." />}
        {tab === 'cleared' && (
          <SettledList lines={settled.cleared} pages={pages} onMore={() => setPages((n) => n + 1)} empty={missedRead.data ? 'Nothing cleared in the last 30 days.' : null}
            broken={missedRead.isError ? () => void missedRead.refetch() : undefined} />
        )}

        {tab === 'todo' && <div className={s.split}>
          <div className={s.lookList}>
            {queue.isLoading && <ScreenSkeleton label="Loading the queue" hero={false} rows={6} />}
            {!queue.isLoading && shown.length === 0 && <p className={s.empty}>{items.length === 0 ? 'Nothing to do. Every missed day is dealt with.' : 'Nothing to confirm.'}</p>}
            {visible.map((g) => {
              // CLEAR-OWED: all of that day's, whichever filter is on.
              const owed = clearable(items, g.items[0]!.member_id, g.day, userId);
              const why = whyOf(g.items[0]!);
              // Partly done: how much of the day is left. Only what an admin or coins settled counts as done (settledLists).
              const left = unsettled(items, g.items[0]!.member_id, g.day).length;
              const done = [...settled.confirmed, ...settled.cleared].filter((l) => l.item?.member_id === g.items[0]!.member_id && l.day === g.day).length;
              return (<section key={g.key} className={s.group} aria-label={`${g.name}, missed ${shortDay(g.day)}`}>
                <h2 className={s.groupHead}>
                  <span className={s.ini} aria-hidden="true">
                    {initials(g.name)}
                  </span>
                  <span className={s.itemBody}>
                    <span className={s.itemName}>{g.name}</span>
                    <span className={s.itemLine} style={{ display: 'block' }}>
                      {missedHeading(g.day, g.pct, why)} · {(done > 0 ? `${left} of ${left + done} left` : plural(g.items.length, 'item')).replaceAll(' ', '\u00a0')}
                    </span>
                  </span>
                </h2>
                {owed.length > 0 && (
                  <button type="button" className={s.clearDay} aria-label={`Clear ${shortDay(g.day)} for ${g.name}`} onClick={() => { setNotice(null); setClearing({ name: g.name, items: owed, own: unsettled(items, g.items[0]!.member_id, g.day).filter((i) => isOwnItem(i, userId)) }); }}>
                    Clear
                  </button>
                )}
                <div className={s.seeRow}><SeeDay member={g.items[0]!.member_id} name={g.name} day={g.day} {...see(g.key)} /></div>
                {g.items.map((i) => {
                  const b = badge(i, now);
                  const body = (
                    <>
                      <span className={s.itemBody}>
                        <span className={s.itemName}>
                          {whatOwed(i)}
                        </span>
                        <span className={`${s.itemLine} ${s.dotted}`}>
                          {facts(i).map((f) => <Fragment key={f}><span>{f}</span>{' '}</Fragment>)}
                        </span>
                      </span>
                      <span className={`${s.status} ${b.tone}`}>{b.text}</span>
                    </>
                  );
                  // Only what was sent opens: the rest has nothing to play, see or confirm.
                  return waiting(i) ? (
                    <button key={i.id} type="button" className={`${s.item} ${s.groupItem} ${current?.id === i.id ? s.itemOn : ''}`} onClick={() => open(i.id)}>{body}</button>
                  ) : (
                    <div key={i.id} className={`${s.item} ${s.groupItem} ${s.itemStill}`}>{body}</div>
                  );
                })}
              </section>);
            })}
            {groups.length > visible.length && (
              <Button variant="secondary" block onClick={() => setPages((n) => n + 1)}>
                Show {Math.min(PAGE, groups.length - visible.length)} more of {groups.length - visible.length}
              </Button>
            )}
          </div>

          {current && (
            <section ref={detail} className={s.detail} aria-label="Item to confirm">
              <div className={s.toList}><TextButton onClick={() => void navigate(-1)}><BackIcon size={18} />Back to the list</TextButton></div>
              {/* On a laptop the next person's opens by itself once this one is answered. */}
              <StillTaps of={current.id}>
                <MissItemDetail key={current.id} item={current} why={whyOf(current)} see={see(`item ${current.id}`)} userId={userId} onDone={done} />
              </StillTaps>
            </section>
          )}
        </div>}
      </div>
      {clearing && (
        <ClearOwedSheet name={clearing.name} items={clearing.items} own={clearing.own} onClose={() => setClearing(null)}
          onDone={(words) => { goToNotice.current = true; setClearing(null); setNotice(words); }} />
      )}
    </>
  );
}
