import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Chip, LoadError, ScreenSkeleton, SegmentedControl, SubHeader, Tabs, Toggle } from '../../components/ui';
import { useAboveTabBar } from '../../components/ui/useAboveTabBar';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { initials } from '../../lib/families';
import { PAGE, boardDates, useLeaderboard, type Board, type BoardAsk, type BoardRow, type BoardScope, type BoardView, type ClosedBoard, type OpenBoard } from '../../lib/leaderboard';
import { addDays } from '../../lib/leaderboardDates';
import { notLoaded } from '../../lib/loaded';
import { leaderboardKey, ordinal, setLeaderboardHidden, todayIn, useLeaderboardHidden } from '../../lib/seasons';
import { useProfile } from '../../lib/you';
import { TabletColumn } from './TabletColumn';
import s from './Leaderboard.module.css';

// The first tab shows a day, a week or a month, so it isn't called Today; the day chip is.
const VIEWS = [{ id: 'today', label: 'Results' }, { id: 'streak', label: 'Streak' }, { id: 'misses', label: 'Misses' }, { id: 'defaulters', label: 'Defaulters' }];
const SCOPES = [{ id: 'day', name: 'Day' }, { id: 'week', name: 'Week' }, { id: 'month', name: 'Month' }] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * LEADERBOARD (Muheez, 23 Dec; changed design agreed 24 Dec): today, while it's open, names nobody: counts, your own place and the
 * group's dots. Names come once a day has closed, in bands of 10%.
 * The tab, the period and the date are in the address, so Back returns to them.
 */
export function Component() {
  const space = useSpace();
  const user = useAuth().user?.id ?? null;
  const today = todayIn(useProfile(user).data?.time_zone);
  const [params, setParams] = useSearchParams();
  const view = (VIEWS.some((v) => v.id === params.get('tab')) ? params.get('tab') : 'today') as BoardView;
  const scope = (SCOPES.some((x) => x.id === params.get('by')) ? params.get('by') : 'day') as BoardScope;
  const day = params.get('day') ?? '';
  const ask: BoardAsk = { view, scope, day: DATE.test(day) && day < today ? day : undefined };
  const [limit, setLimit] = useState(PAGE);
  const board = useLeaderboard(space.id, ask, limit);
  const queryClient = useQueryClient();
  const hidden = useLeaderboardHidden(user);
  const [failed, setFailed] = useState(false);

  function change(next: Partial<BoardAsk>) {
    const to = { ...ask, ...next };
    setLimit(PAGE);
    setParams({ ...(to.view !== 'today' && { tab: to.view }), ...(to.scope !== 'day' && { by: to.scope }), ...(to.day && to.day < today && { day: to.day }) }, { replace: true });
  }
  async function showName(show: boolean) {
    if (!user) return;
    setFailed(false);
    try {
      await setLeaderboardHidden(user, !show);
      await queryClient.invalidateQueries({ queryKey: leaderboardKey(user) });
    } catch { setFailed(true); }
  }
  return (
    <LeaderboardView ask={ask} today={today} onAsk={change} board={board.data} more={board.isPlaceholderData}
      waiting={notLoaded(board) ? <LoadError what="the leaderboard" reads={[board]} /> : <ScreenSkeleton label="Loading the leaderboard" hero={false} rows={8} />}
      onMore={() => setLimit((n) => n + PAGE)} hidden={hidden.data} onShowName={(show) => void showName(show)} nameFailed={failed} />
  );
}

export function LeaderboardView({ ask, today, onAsk, board, waiting, more, onMore, hidden, onShowName, nameFailed, backTo = '/community' }: {
  ask: BoardAsk;
  today: string;
  onAsk: (next: Partial<BoardAsk>) => void;
  board: Board | undefined;
  waiting: ReactNode;
  /** The next names are on their way. */
  more?: boolean;
  onMore: () => void;
  hidden: boolean | undefined;
  onShowName: (show: boolean) => void;
  nameFailed?: boolean;
  backTo?: string;
}) {
  const { view } = ask;
  const day = ask.day ?? today;
  const yesterday = addDays(today, -1);
  // Streak and Defaulters are by day; Results and Misses can be a week (the 7 days to a date) or a month.
  const scope = view === 'today' || view === 'misses' ? ask.scope : 'day';
  const lastWeek = addDays(today, -7);
  const lastMonth = addDays(`${today.slice(0, 7)}-01`, -1);
  const mine = useRef<HTMLLIElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(true);
  useAboveTabBar(page);
  // My place stays on the screen: in the list, or pinned under it while my own row is out of view.
  useEffect(() => {
    const row = mine.current;
    if (!row || typeof IntersectionObserver === 'undefined') { setSeen(!board?.me || board.open || Boolean(row)); return; }
    const watch = new IntersectionObserver(([e]) => setSeen(Boolean(e?.isIntersecting)), { rootMargin: '0px 0px -110px 0px' });
    watch.observe(row);
    return () => watch.disconnect();
  }, [board]);
  const nobody = board && (board.open ? board.counted === 0 : board.rows.length === 0);
  const closed = board && !board.open ? board : null;

  return (
    <TabletColumn>
      <SubHeader title="Leaderboard" subline={boardDates(ask, day, today)} backTo={backTo} />
      <div className={s.tabs}><Tabs label="Leaderboard" tabs={VIEWS} value={view} onChange={(id) => onAsk({ view: id as BoardView })} /></div>
      <div ref={page} className={s.body}>
        {(view === 'today' || view === 'misses') && <SegmentedControl label="Period" options={SCOPES} value={ask.scope} onChange={(scope) => onAsk({ scope, day: undefined })} />}
        {view !== 'defaulters' && (
          <div className={s.dates} role="group" aria-label="Date">
            {scope === 'day' ? (
              <>
                <Chip selected={day === today} onClick={() => onAsk({ day: undefined })}>Today</Chip>
                <Chip selected={day === yesterday} onClick={() => onAsk({ day: yesterday })}>Yesterday</Chip>
                <label className={s.pick} data-on={day < yesterday || undefined}>
                  <span className={s.srOnly}>Pick a date</span>
                  <input type="date" max={today} value={day} onChange={(e) => { if (DATE.test(e.target.value)) onAsk({ day: e.target.value }); }} />
                </label>
              </>
            ) : scope === 'week' ? (
              <>
                <Chip selected={day === today} onClick={() => onAsk({ day: undefined })}>This week</Chip>
                <Chip selected={day === lastWeek} onClick={() => onAsk({ day: lastWeek })}>Last week</Chip>
              </>
            ) : (
              <>
                <Chip selected={day.slice(0, 7) === today.slice(0, 7)} onClick={() => onAsk({ day: undefined })}>This month</Chip>
                <Chip selected={day.slice(0, 7) === lastMonth.slice(0, 7)} onClick={() => onAsk({ day: lastMonth })}>Last month</Chip>
              </>
            )}
          </div>
        )}
        {!board ? waiting : nobody ? <p className={s.empty} role="status">{emptyWords(ask, day === today)}</p> : board.open ? <TodaySoFar board={board} /> : (
          <>
            {view === 'today' && ask.scope !== 'day' && <p className={s.note}>The average of the days that have closed, in steps of 10%.</p>}
            {view === 'today' ? <Bands board={board} mine={mine} hidden={hidden} /> : (
              <ol className={s.list} aria-label={VIEWS.find((v) => v.id === view)?.label}>
                {board.rows.map((r, i) => <li key={i} ref={r.me ? mine : undefined} className={r.me ? `${s.row} ${s.mine}` : s.row}><Line row={r} view={view} hidden={hidden} /></li>)}
              </ol>
            )}
            {board.rows.length < board.total && <Button variant="secondary" block className={s.more} disabled={more} onClick={onMore}>Show more</Button>}
          </>
        )}
        <div className={s.name}>
          <Toggle title="Show my name on leaderboards" subline="Off: you still take part, shown as “A member”." checked={hidden === false} disabled={hidden === undefined} onChange={onShowName} />
          {nameFailed && <p className={s.note} role="alert">We couldn&apos;t save that. Check your connection and try again.</p>}
        </div>
        {closed?.me && !nobody && !seen && (
          <div className={s.pinned} aria-label="Your place" role="group"><Line row={closed.me} view={view} hidden={hidden} pinned /></div>
        )}
      </div>
    </TabletColumn>
  );
}

/** Today, while it's open: nobody's name, only how the group is doing and where you are in it. */
function TodaySoFar({ board }: { board: OpenBoard }) {
  const { me, counted, finished, started, dots } = board;
  return (
    <section className={s.now} aria-label="Today so far">
      {me && (
        <div className={s.yours}>
          <p className={s.big}>{me.place ? <>You&apos;re <strong>{ordinal(me.place)}</strong> of {counted}</> : 'Tick your first action to get a place.'}</p>
          <p className={s.line}>
            <span className={s.value}>{me.value}%</span> done today
            {me.next !== undefined && <>. One more tick takes you to {me.next}%{me.passes ? <>, past {me.passes} {me.passes === 1 ? 'person' : 'people'}</> : ''}.</>}
          </p>
        </div>
      )}
      <p className={s.counts}>
        <span><strong>{finished}</strong> of {counted} have finished</span>
        <span><strong>{started}</strong> have started</span>
      </p>
      {dots && <Dots dots={dots} standard={board.standard} />}
      <p className={s.note}>Names show once the day has closed: see Yesterday.</p>
    </section>
  );
}

/** Everyone's day so far, a dot per person (or per few people), in columns of 10%. No names. */
function Dots({ dots, standard }: { dots: number[]; standard: number }) {
  const columns = Array.from({ length: 11 }, (_, i) => dots.filter((pct) => Math.min(10, Math.round(pct / 10)) === i).length);
  const each = Math.max(1, Math.ceil(Math.max(...columns) / 10));
  const said = columns.map((n, i) => (n ? `${n} at ${i * 10}%` : '')).filter(Boolean).join(', ');
  return (
    <figure className={s.dots}>
      <div className={s.cols} role="img" aria-label={`Everyone so far: ${said}.`}>
        {columns.map((n, i) => (
          <span key={i} className={s.col} data-on={i * 10 >= standard || undefined}>
            {Array.from({ length: Math.ceil(n / each) }, (_, k) => <i key={k} />)}
          </span>
        ))}
      </div>
      <div className={s.axis} aria-hidden="true"><span>0%</span><span>50%</span><span>100%</span></div>
      {each > 1 && <figcaption className={s.note}>Each dot is up to {each} people.</figcaption>}
    </figure>
  );
}

/** A day or days that have closed: names in bands of 10%, by name inside a band. */
function Bands({ board, mine, hidden }: { board: ClosedBoard; mine: RefObject<HTMLLIElement>; hidden: boolean | undefined }) {
  const bands: Array<{ value: number; rows: BoardRow[] }> = [];
  for (const row of board.rows) {
    const last = bands.at(-1);
    if (last && last.value === row.value) last.rows.push(row);
    else bands.push({ value: row.value ?? 0, rows: [row] });
  }
  return (
    <div className={s.bands}>
      {bands.map((band) => (
        <section key={band.value} className={s.band} aria-label={`${band.value}%`}>
          <h2 className={s.bandHead}><span>{band.value}%</span><small>{band.rows.length === 1 ? '1 person' : `${band.rows.length} people`}</small></h2>
          <ul className={s.list}>
            {band.rows.map((r, i) => <li key={i} ref={r.me ? mine : undefined} className={r.me ? `${s.row} ${s.mine}` : s.row}><Line row={r} view="today" hidden={hidden} /></li>)}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** `pinned`: your own line kept in view. On Results its band isn't on screen, so it carries its own % (in steps of 10%). */
function Line({ row, view, hidden, pinned = false }: { row: BoardRow; view: BoardView; hidden: boolean | undefined; pinned?: boolean }) {
  const name = row.me ? 'You' : (row.name ?? 'A member');
  return (
    <>
      {(view === 'streak' || view === 'misses') && (
        <span className={s.place}>
          {row.place !== undefined && <><span aria-hidden="true">{row.place}</span><span className={s.srOnly}>{ordinal(row.place)}</span></>}
        </span>
      )}
      <span className={s.face} aria-hidden="true">{row.name || row.me ? initials(row.name ?? 'You') : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><circle cx="12" cy="8.500" r="3.500" /><path d="M5 20c.8-3.600 3.500-5.500 7-5.500s6.200 1.900 7 5.500" /></svg>}</span>
      <span className={s.who}>
        <strong>{name}</strong>
        {row.me && hidden && <small>Others see “A member”</small>}
      </span>
      {pinned && view === 'today' && row.value !== undefined && <span className={s.value}>{row.value}%</span>}
      {(view === 'streak' || view === 'misses') && row.value !== undefined && (
        <span className={s.value}>{row.value} <small>{row.value === 1 ? 'day' : 'days'}</small></span>
      )}
    </>
  );
}

function emptyWords({ view, scope }: BoardAsk, today: boolean): string {
  if (view === 'streak') return 'No streaks yet. A day on track starts one.';
  if (view === 'defaulters') return 'Nobody has anything overdue. Alhamdulillah.';
  if (view === 'misses') return scope === 'day' && today ? 'Today isn’t over yet. Missed days show here once it closes.' : 'No missed days. Alhamdulillah.';
  if (scope !== 'day') return 'No day has closed here yet. Percentages show after the first one.';
  return today ? 'Nobody is counted today yet.' : 'Nothing was ticked that day.';
}
