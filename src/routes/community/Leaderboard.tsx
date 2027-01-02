import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Chip, LoadError, ScreenSkeleton, SegmentedControl, SubHeader, Tabs, Toggle } from '../../components/ui';
import { useAboveTabBar } from '../../components/ui/useAboveTabBar';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { initials } from '../../lib/families';
import { BOARD_START, PAGE, boardDates, useLeaderboard, type Board, type BoardAsk, type BoardRow, type BoardScope, type BoardView, type OpenBoard } from '../../lib/leaderboard';
import { addDays, dayMonth } from '../../lib/leaderboardDates';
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
 * LEADERBOARD (Muheez, 23 Dec; exact figures and letters, 2 January): a closed day, a week or a month by exact %, best first. Who
 * hides their name is "Member A" to members; the group's owner and admins see every name. Today, while it's open, names nobody
 * to members. The function decides all of it: what an admin sees is never sent to a member.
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
  const ask: BoardAsk = { view, scope, day: DATE.test(day) && day < today && day >= BOARD_START ? day : undefined };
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
      await Promise.all([queryClient.invalidateQueries({ queryKey: leaderboardKey(user) }), queryClient.invalidateQueries({ queryKey: ['leaderboard', space.id] })]);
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
  // Streak and Defaulters are as they stand now; Results and Misses can be a day, a week (the 7 days to a date) or a month.
  const dated = view === 'today' || view === 'misses';
  const scope = dated ? ask.scope : 'day';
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
        {dated && <SegmentedControl label="Period" options={SCOPES} value={ask.scope} onChange={(scope) => onAsk({ scope, day: undefined })} />}
        {dated && (
          <div className={s.dates} role="group" aria-label="Date">
            {scope === 'day' ? (
              <>
                <Chip selected={day === today} onClick={() => onAsk({ day: undefined })}>Today</Chip>
                {yesterday >= BOARD_START && <Chip selected={day === yesterday} onClick={() => onAsk({ day: yesterday })}>Yesterday</Chip>}
                {yesterday > BOARD_START && <label className={s.pick} data-on={day < yesterday || undefined}>
                  <span className={s.srOnly}>Pick a date</span>
                  <input type="date" min={BOARD_START} max={today} value={day} onChange={(e) => { if (DATE.test(e.target.value) && e.target.value >= BOARD_START) onAsk({ day: e.target.value }); }} />
                </label>}
              </>
            ) : scope === 'week' ? (
              <>
                <Chip selected={day === today} onClick={() => onAsk({ day: undefined })}>This week</Chip>
                {lastWeek >= BOARD_START && <Chip selected={day === lastWeek} onClick={() => onAsk({ day: lastWeek })}>Last week</Chip>}
              </>
            ) : (
              <>
                <Chip selected={day.slice(0, 7) === today.slice(0, 7)} onClick={() => onAsk({ day: undefined })}>This month</Chip>
                {lastMonth >= BOARD_START && <Chip selected={day.slice(0, 7) === lastMonth.slice(0, 7)} onClick={() => onAsk({ day: lastMonth })}>Last month</Chip>}
              </>
            )}
          </div>
        )}
        {dated && lastWeek < BOARD_START && <p className={s.note}>The leaderboard starts from {dayMonth(BOARD_START)}.</p>}
        {!board ? waiting : nobody ? <p className={s.empty} role="status">{emptyWords(ask, day === today)}</p> : board.open ? <><TodaySoFar board={board} />{board.admin && <Everyone board={board} more={more} onMore={onMore} />}</> : (
          <>
            {view === 'today' && ask.scope !== 'day' && <p className={s.note}>The average of the days that have closed{board.steps ? ', in steps of 10%' : ''}.</p>}
            {board.admin && <p className={s.note}>You see every name. Members see a letter, like “Member A”, for anyone who hides theirs.</p>}
            {view === 'today' && board.steps ? <Bands board={board} mine={mine} /> : (
              <ol className={s.list} aria-label={VIEWS.find((v) => v.id === view)?.label}>
                {board.rows.map((r, i) => <li key={i} ref={r.me ? mine : undefined} className={r.me ? `${s.row} ${s.mine}` : s.row}><Line row={r} view={view} /></li>)}
              </ol>
            )}
            <More board={board} more={more} onMore={onMore} />
          </>
        )}
        <div className={s.name}>
          <Toggle title="Show my name on leaderboards" subline="Off: members see a letter, like “Member A”, instead of your name. Your group’s owner and admins still see it." checked={hidden === false} disabled={hidden === undefined} onChange={onShowName} />
          {nameFailed && <p className={s.note} role="alert">We couldn&apos;t save that. Check your connection and try again.</p>}
        </div>
        {closed?.me && !nobody && !seen && (
          <div className={s.pinned} aria-label="Your place" role="group"><Line row={closed.me} view={view} /></div>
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
      {!board.admin && <p className={s.note}>Names show once the day has closed.</p>}
    </section>
  );
}

/** For the owner and admins: today by name, so they can reach out. Members are never sent it. */
function Everyone({ board, more, onMore }: { board: OpenBoard; more: boolean | undefined; onMore: () => void }) {
  return (
    <section className={s.everyone} aria-labelledby="everyone-h">
      <h2 id="everyone-h">Everyone today</h2>
      <p className={s.note}>Only your group&apos;s owner and admins see these names.</p>
      {board.steps ? <Bands board={board} /> : (
        <ol className={s.list} aria-label="Everyone today">
          {board.rows.map((r, i) => <li key={i} className={r.me ? `${s.row} ${s.mine}` : s.row}><Line row={r} view="today" /></li>)}
        </ol>
      )}
      <More board={board} more={more} onMore={onMore} />
    </section>
  );
}

const More = ({ board, more, onMore }: { board: Board; more: boolean | undefined; onMore: () => void }) =>
  board.rows.length < board.total ? <Button variant="secondary" block className={s.more} disabled={more} onClick={onMore}>Show more</Button> : null;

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

/** Percentages in steps of 10%: a band for each. */
function Bands({ board, mine }: { board: Board; mine?: RefObject<HTMLLIElement> }) {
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
            {band.rows.map((r, i) => <li key={i} ref={r.me ? mine : undefined} className={r.me ? `${s.row} ${s.mine}` : s.row}><Line row={r} view="today" banded /></li>)}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** `banded`: under its band's heading, which says the %. */
function Line({ row, view, banded = false }: { row: BoardRow; view: BoardView; banded?: boolean }) {
  const name = row.me ? 'You' : (row.name ?? `Member ${row.letter}`);
  return (
    <>
      {row.place !== undefined && <span className={s.place}><span aria-hidden="true">{row.place}</span><span className={s.srOnly}>{ordinal(row.place)}</span></span>}
      <span className={s.face} aria-hidden="true">{row.name ? initials(row.name) : row.letter}</span>
      <span className={s.who}>
        <strong>{name}</strong>
        {row.hidden && <small>{row.me && row.letter ? `Members see “Member ${row.letter}”` : 'Hidden from members'}</small>}
      </span>
      {view === 'today' && !banded && row.value !== undefined && <span className={s.value}>{row.value}%</span>}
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
