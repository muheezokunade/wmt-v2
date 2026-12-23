import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Chip, LoadError, ScreenSkeleton, SegmentedControl, SubHeader, Tabs, Toggle } from '../../components/ui';
import { useAboveTabBar } from '../../components/ui/useAboveTabBar';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { initials } from '../../lib/families';
import { PAGE, boardDates, useLeaderboard, type Board, type BoardAsk, type BoardRow, type BoardScope, type BoardView } from '../../lib/leaderboard';
import { addDays } from '../../lib/leaderboardDates';
import { notLoaded } from '../../lib/loaded';
import { leaderboardKey, ordinal, setLeaderboardHidden, todayIn, useLeaderboardHidden } from '../../lib/seasons';
import { formatHHMM } from '../../lib/time';
import { useProfile } from '../../lib/you';
import { TabletColumn } from './TabletColumn';
import s from './Leaderboard.module.css';

const VIEWS = [{ id: 'today', label: 'Today' }, { id: 'streak', label: 'Streak' }, { id: 'misses', label: 'Misses' }, { id: 'defaulters', label: 'Defaulters' }];
const SCOPES = [{ id: 'day', name: 'Day' }, { id: 'week', name: 'Week' }, { id: 'month', name: 'Month' }] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** LEADERBOARD (Muheez, 23 Dec): the old app's leaderboard. The tab, the period and the date are in the address, so Back returns to them. */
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
  const mine = useRef<HTMLLIElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(true);
  useAboveTabBar(page);
  // My place stays on the screen: in the list, or pinned under it while my own row is out of view.
  useEffect(() => {
    const row = mine.current;
    if (!row || typeof IntersectionObserver === 'undefined') { setSeen(!board?.me || Boolean(row)); return; }
    const watch = new IntersectionObserver(([e]) => setSeen(Boolean(e?.isIntersecting)), { rootMargin: '0px 0px -110px 0px' });
    watch.observe(row);
    return () => watch.disconnect();
  }, [board]);
  const nobody = board && (view === 'today' || view === 'streak' ? !board.any : board.rows.length === 0);

  return (
    <TabletColumn>
      <SubHeader title="Leaderboard" subline={boardDates(ask, day, today)} backTo={backTo} />
      <div className={s.tabs}><Tabs label="Leaderboard" tabs={VIEWS} value={view} onChange={(id) => onAsk({ view: id as BoardView })} /></div>
      <div ref={page} className={s.body}>
        {(view === 'today' || view === 'misses') && <SegmentedControl label="Period" options={SCOPES} value={ask.scope} onChange={(scope) => onAsk({ scope })} />}
        {view !== 'defaulters' && (
          <div className={s.dates} role="group" aria-label="Date">
            <Chip selected={day === today} onClick={() => onAsk({ day: undefined })}>Today</Chip>
            <Chip selected={day === yesterday} onClick={() => onAsk({ day: yesterday })}>Yesterday</Chip>
            <label className={s.pick} data-on={day < yesterday || undefined}>
              <span className={s.srOnly}>Pick a date</span>
              <input type="date" max={today} value={day} onChange={(e) => { if (DATE.test(e.target.value)) onAsk({ day: e.target.value }); }} />
            </label>
          </div>
        )}
        {!board ? waiting : nobody ? <p className={s.empty} role="status">{emptyWords(ask, day === today)}</p> : (
          <>
            {view === 'today' && ask.scope !== 'day' && <p className={s.note}>The average of the days that have closed.</p>}
            <ol className={s.list} aria-label={VIEWS.find((v) => v.id === view)?.label}>
              {board.rows.map((r, i) => <li key={i} ref={r.me ? mine : undefined} className={r.me ? `${s.row} ${s.mine}` : s.row}><Line row={r} view={view} standard={board.standard} hidden={hidden} /></li>)}
            </ol>
            {board.rows.length < board.total && <Button variant="secondary" block className={s.more} disabled={more} onClick={onMore}>Show more</Button>}
          </>
        )}
        <div className={s.name}>
          <Toggle title="Show my name on leaderboards" subline="Off: you still take part, shown as “A member”." checked={hidden === false} disabled={hidden === undefined} onChange={onShowName} />
          {nameFailed && <p className={s.note} role="alert">We couldn&apos;t save that. Check your connection and try again.</p>}
        </div>
        {board?.me && !nobody && !seen && (
          <div className={s.pinned} aria-label="Your place" role="group"><Line row={board.me} view={view} standard={board.standard} hidden={hidden} /></div>
        )}
      </div>
    </TabletColumn>
  );
}

function Line({ row, view, standard, hidden }: { row: BoardRow; view: BoardView; standard: number; hidden: boolean | undefined }) {
  const name = row.me ? 'You' : (row.name ?? 'A member');
  const medal = view === 'today' && row.place !== undefined && row.place <= 3;
  return (
    <>
      {view !== 'defaulters' && (
        <span className={s.place} data-medal={medal ? row.place : undefined}>
          {row.place !== undefined && <><span aria-hidden="true">{row.place}</span><span className={s.srOnly}>{ordinal(row.place)}{medal ? ', medal' : ''}</span></>}
        </span>
      )}
      <span className={s.face} aria-hidden="true">{row.name || row.me ? initials(row.name ?? 'You') : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><circle cx="12" cy="8.500" r="3.500" /><path d="M5 20c.8-3.600 3.500-5.500 7-5.500s6.200 1.900 7 5.500" /></svg>}</span>
      <span className={s.who}>
        <strong>{name}</strong>
        {row.me && hidden && <small>Others see “A member”</small>}
        {row.finished && <small>Finished at {formatHHMM(row.finished)}</small>}
        {view === 'today' && row.value !== undefined && <span className={s.bar} aria-hidden="true"><span data-on={row.value >= standard || undefined} style={{ width: `${row.value}%` }} /></span>}
      </span>
      {view !== 'defaulters' && (row.value === undefined
        ? <span className={s.none}><span aria-hidden="true">–</span><span className={s.srOnly}>No number</span></span>
        : <span className={s.value}>{view === 'today' ? `${row.value}%` : <>{row.value} <small>{row.value === 1 ? 'day' : 'days'}</small></>}</span>)}
    </>
  );
}

function emptyWords({ view, scope }: BoardAsk, today: boolean): string {
  if (view === 'streak') return 'No streaks yet. A day on track starts one.';
  if (view === 'defaulters') return 'Nobody has anything overdue. Alhamdulillah.';
  if (view === 'misses') return scope === 'day' && today ? 'Today isn’t over yet. Missed days show here once it closes.' : 'No missed days. Alhamdulillah.';
  if (scope !== 'day') return 'No day has closed here yet. Percentages show after the first one.';
  return today ? 'No ticks yet today. The first one goes to the top.' : 'Nothing was ticked that day.';
}
