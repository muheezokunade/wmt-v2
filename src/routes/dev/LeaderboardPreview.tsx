import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LoadError, ScreenSkeleton } from '../../components/ui';
import { PAGE, type Board, type BoardAsk, type BoardRow, type BoardScope, type BoardView } from '../../lib/leaderboard';
import { addDays } from '../../lib/leaderboardDates';
import { LeaderboardView } from '../community/Leaderboard';

const TODAY = '2026-12-23';
const NAMES = 'Halimah,Yusuf,Aisha,Bilal,Zainab,Tunde,Maryam,Ibrahim,Khadijah,Abdullah,Safiyyah,Umar,Ruqayyah,Musa,Sumayyah,Idris,Hafsah,Sulaiman,Asma,Dawud,Faridah,Hamzah,Nafisah,Ismail,Rahmah,Zakariyya,Jamilah,Kabir,Latifah,Mustapha'.split(',');
/** Made-up people: a third done, most of the rest on their way, a few not started and two with no number. */
function people(n: number): Array<{ name: string; hidden: boolean; me: boolean; pct: number | undefined; finished: string | undefined; streak: number; missed: number; late: boolean }> {
  return Array.from({ length: n }, (_, i) => {
    const roll = (i * 37 + 11) % 100;
    const pct = n > 5 && i % 31 === 17 ? undefined : roll < 30 ? 100 : roll < 92 ? 40 + ((i * 13) % 56) : 0;
    const at = 330 + ((i * 97) % 1000);
    return { name: NAMES[i % 30]! + (i >= 30 ? ' ' + 'ABCDEFGHJKLMNOPQRS'[(i * 7) % 18] : ''), hidden: i % 19 === 9, me: i === (n > 40 ? 63 : Math.min(n - 1, 6)), pct,
      finished: pct === 100 ? `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}` : undefined, streak: (i * 5) % 24, missed: i % 4 === 1 ? 1 + (i % 3) : 0, late: i % 9 === 4 };
  });
}
function sample(n: number, { view, scope, day }: BoardAsk, limit: number): Board {
  const list = people(n).filter((p) => (view === 'misses' ? p.missed : view === 'defaulters' ? p.late : true));
  const value = (p: (typeof list)[number]) => (view === 'today' ? (scope === 'day' ? p.pct : p.pct === undefined ? 71 : 50 + ((p.name.length * 17 + p.streak * 7 + p.pct) % 51)) : view === 'streak' ? p.streak : view === 'misses' ? (scope === 'day' ? 1 : p.missed) : undefined);
  const finish = (p: (typeof list)[number]) => (view === 'today' && scope === 'day' ? p.finished : undefined);
  const before = (a: (typeof list)[number], b: (typeof list)[number]) => (value(b) ?? -1) - (value(a) ?? -1) || (finish(a) ?? '99').localeCompare(finish(b) ?? '99');
  list.sort((a, b) => before(a, b) || a.name.localeCompare(b.name));
  const rows = list.map((p): BoardRow => ({
    ...(value(p) ? { place: list.findIndex((x) => before(x, p) === 0) + 1 } : {}), ...(p.hidden && !p.me ? {} : { name: p.name }),
    ...(value(p) !== undefined ? { value: value(p)! } : {}), ...(finish(p) ? { finished: finish(p)! } : {}), ...(p.me ? { me: true } : {}),
  }));
  const at = day ?? TODAY;
  return { today: TODAY, day: at, from: at, to: at, standard: 80, total: rows.length, any: rows.some((r) => r.value), rows: rows.slice(0, limit), me: rows.find((r) => r.me) ?? null };
}

/** /dev/community/leaderboard: ?people=1, 12, 80 (80 without it) or 0 for nobody yet; ?tab=, ?by= and ?day= as on the page; ?failed, ?loading. */
export function LeaderboardPreview() {
  const [params, setParams] = useSearchParams();
  const n = Number(params.get('people') ?? 80);
  const [limit, setLimit] = useState(PAGE);
  const [hidden, setHidden] = useState(false);
  const ask: BoardAsk = { view: (params.get('tab') ?? 'today') as BoardView, scope: (params.get('by') ?? 'day') as BoardScope, day: params.get('day') ?? undefined };
  const board = sample(n || 12, ask, limit);
  if (!n) Object.assign(board, { any: false, ...(ask.view === 'misses' || ask.view === 'defaulters' ? { rows: [], total: 0, me: null } : {}) });
  return (
    <LeaderboardView ask={ask} today={TODAY} board={params.has('failed') || params.has('loading') ? undefined : board} hidden={hidden} onShowName={(show) => setHidden(!show)}
      waiting={params.has('failed') ? <LoadError what="the leaderboard" reads={[]} /> : <ScreenSkeleton label="Loading the leaderboard" hero={false} rows={8} />}
      onMore={() => setLimit((x) => x + PAGE)} backTo="/dev/community"
      onAsk={(next) => { const to = { ...ask, ...next }; setLimit(PAGE); setParams({ people: String(n), tab: to.view, by: to.scope, ...(to.day && addDays(to.day, 0) < TODAY && { day: to.day }) }, { replace: true }); }} />
  );
}
