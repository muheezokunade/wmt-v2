import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LoadError, ScreenSkeleton } from '../../components/ui';
import { BOARD_START, PAGE, type Board, type BoardAsk, type BoardRow, type BoardScope, type BoardView } from '../../lib/leaderboard';
import { addDays } from '../../lib/leaderboardDates';
import { LeaderboardView } from '../community/Leaderboard';

const NAMES = 'Halimah,Yusuf,Aisha,Bilal,Zainab,Tunde,Maryam,Ibrahim,Khadijah,Abdullah,Safiyyah,Umar,Ruqayyah,Musa,Sumayyah,Idris,Hafsah,Sulaiman,Asma,Dawud,Faridah,Hamzah,Nafisah,Ismail,Rahmah,Zakariyya,Jamilah,Kabir,Latifah,Mustapha'.split(',');
/** Made-up people: a third done, most of the rest on their way, a few not started and two with no result. */
function people(n: number): Array<{ name: string; hidden: boolean; me: boolean; pct: number | undefined; streak: number; missed: number; late: boolean }> {
  return Array.from({ length: n }, (_, i) => {
    const roll = (i * 37 + 11) % 100;
    const pct = n > 5 && i % 31 === 17 ? undefined : roll < 30 ? 100 : roll < 92 ? 40 + ((i * 13) % 56) : 0;
    return { name: NAMES[i % 30]! + (i >= 30 ? ' ' + 'ABCDEFGHJKLMNOPQRS'[(i * 7) % 18] : ''), hidden: i % 9 === 3, me: i === (n > 40 ? 63 : Math.min(n - 1, 6)), pct,
      streak: (i * 5) % 24, missed: i % 4 === 1 ? 1 + (i % 3) : 0, late: pct !== undefined && pct < 80 && i % 2 === 1 }; // everyone owing something is also under 80%
  });
}
/** As the function answers (997635): exact %, best first; a letter for a hidden name, or the name for an admin; `steps`: bands of 10%. */
function sample(n: number, { view, scope, day }: BoardAsk, limit: number, admin: boolean, steps: boolean, today: string): Board {
  const at = day ?? today;
  const dates = { today, day: at, from: at, to: at, standard: 80, ...(admin && { admin }), ...(steps && { steps }) };
  if (view === 'today' && scope === 'day' && at === today) {
    const counted = people(n).filter((p) => p.pct !== undefined) as Array<ReturnType<typeof people>[number] & { pct: number }>;
    const named = admin ? [...counted].sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name)) : [];
    const me = counted.find((p) => p.me);
    const next = me && me.pct < 100 ? Math.min(100, me.pct + 20) : undefined;
    return { ...dates, open: true, counted: counted.length, finished: counted.filter((p) => p.pct === 100).length, started: counted.filter((p) => p.pct > 0).length,
      dots: counted.length >= 20 ? counted.map((p) => p.pct).sort((a, b) => a - b) : null,
      me: me ? { value: me.pct, ...(me.pct > 0 && { place: 1 + counted.filter((p) => p.pct > me.pct).length }), ...(next !== undefined && { next, passes: counted.filter((p) => !p.me && p.pct >= me.pct && p.pct < next).length }) } : null,
      total: named.length, rows: named.slice(0, limit).map((p) => ({ place: 1 + counted.filter((c) => c.pct > p.pct).length, name: p.name, value: p.pct, ...(p.hidden && { hidden: true }), ...(p.me && { me: true }) })) };
  }
  const list = people(n).filter((p) => (view === 'misses' ? p.missed : view === 'defaulters' ? p.late : view === 'streak' ? p.streak > 0 : p.pct !== undefined));
  const value = (p: (typeof list)[number]) => (view === 'today' ? (steps ? 10 : 1) * Math.floor((scope === 'day' ? p.pct! : 50 + ((p.name.length * 17 + p.streak * 7 + p.pct!) % 51)) / (steps ? 10 : 1))
    : view === 'streak' ? p.streak : view === 'misses' ? (scope === 'day' ? 1 : p.missed) : undefined);
  list.sort((a, b) => (value(b) ?? 0) - (value(a) ?? 0) || Number(a.hidden) - Number(b.hidden) || a.name.localeCompare(b.name));
  const letters = list.filter((p) => p.hidden);
  const rows = list.map((p): BoardRow => ({
    ...(view !== 'defaulters' && !(view === 'today' && steps) ? { place: 1 + list.filter((x) => (value(x) ?? 0) > (value(p) ?? 0)).length } : {}),
    ...(admin || p.me || !p.hidden ? { name: p.name } : {}), ...(p.hidden && (p.me || !admin) ? { letter: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[letters.indexOf(p)]! } : {}), ...(p.hidden && (admin || p.me) ? { hidden: true } : {}), ...(value(p) !== undefined ? { value: value(p)! } : {}), ...(p.me ? { me: true } : {}),
  }));
  return { ...dates, open: false, total: rows.length, rows: rows.slice(0, limit), me: rows.find((r) => r.me) ?? null };
}

/** /dev/community/leaderboard: ?people=1, 12, 80 (80 without it) or 0 for nobody yet; ?admin, as the owner and admins
 *  see it; ?steps, bands of 10%; ?on=, another day as today; ?tab=, ?by= and ?day= as on the page; ?failed, ?loading. */
export function LeaderboardPreview() {
  const [params, setParams] = useSearchParams();
  const n = Number(params.get('people') ?? 80);
  const today = params.get('on') ?? '2027-01-13';
  const [limit, setLimit] = useState(PAGE);
  const [hidden, setHidden] = useState(false);
  const ask: BoardAsk = { view: (params.get('tab') ?? 'today') as BoardView, scope: (params.get('by') ?? 'day') as BoardScope, day: params.get('day') ?? undefined };
  const board = sample(n || 12, ask, limit, params.has('admin'), params.has('steps'), today);
  if (!n || (!board.open && ask.view === 'today' && today === BOARD_START)) Object.assign(board, board.open ? { counted: 0, finished: 0, started: 0, dots: null, me: null, rows: [], total: 0 } : { rows: [], total: 0, me: null });
  return (
    <LeaderboardView ask={ask} today={today} board={params.has('failed') || params.has('loading') ? undefined : board} hidden={hidden} onShowName={(show) => setHidden(!show)}
      waiting={params.has('failed') ? <LoadError what="the leaderboard" reads={[]} /> : <ScreenSkeleton label="Loading the leaderboard" hero={false} rows={8} />}
      onMore={() => setLimit((x) => x + PAGE)} backTo="/dev/community"
      onAsk={(next) => { const to = { ...ask, ...next }; setLimit(PAGE); setParams({ people: String(n), ...(params.has('on') && { on: today }), ...(params.has('admin') && { admin: '' }), ...(params.has('steps') && { steps: '' }), tab: to.view, by: to.scope, ...(to.day && addDays(to.day, 0) < today && { day: to.day }) }, { replace: true }); }} />
  );
}
