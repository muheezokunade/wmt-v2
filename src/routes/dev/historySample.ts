import type { QueryClient } from '@tanstack/react-query';
import { coinHistoryKey, historyKey, type HistoryDay, type HistoryStatus, type LedgerRow, type MyHistory } from '../../lib/history';

/**
 * FINISH-YOU: made-up history for /dev/you/history and the coins on /dev/you/shop. From 1 Aug 2026 (old-app days,
 * as a moved member has) to 18 Dec 2026: mostly on track, Fridays harder, a few free days, two leave days and one
 * slept-off day. ?zero: a member with no closed day yet.
 */
const STATUS_AT = (i: number, weekday: number): HistoryStatus => {
  if (i === 40 || i === 41) return 'leave';
  if (i % 37 === 5) return 'free';
  if (weekday === 4 && i % 3 !== 0) return 'missed'; // Fridays
  if (i % 11 === 3) return 'missed';
  return i % 4 === 0 ? 'perfect' : 'met';
};

export function sampleHistory(): MyHistory {
  const days: HistoryDay[] = [];
  const coins: LedgerRow[] = [];
  const xp: LedgerRow[] = [];
  const start = Date.UTC(2026, 7, 1);
  for (let i = 0; ; i++) {
    const at = new Date(start + i * 86_400_000);
    const day = at.toISOString().slice(0, 10);
    if (day > '2026-12-18') break;
    const status = STATUS_AT(i, (at.getUTCDay() + 6) % 7);
    days.push({ day, status, pct: status === 'perfect' ? 100 : status === 'met' ? 80 : status === 'missed' ? 40 : 0 });
    const old = day < '2026-12-15';
    const created = `${day}T23:05:00Z`;
    if (status === 'perfect' || status === 'met') {
      coins.push({ amount: status === 'perfect' ? 3 : 1, key: old ? `legacy:${i}` : `day:${day}`, day, created_at: created, reason: old ? 'Old app: daily check-in' : `Day ${status}` });
      xp.push({ amount: status === 'perfect' ? 20 : 10, key: old ? `legacy:${i}` : `day:${day}`, day, created_at: created });
    }
    if (i % 9 === 2) coins.push({ amount: 1, key: `buddy:sana:${day}`, day, created_at: created });
  }
  // A correction (a late tick made 16 Dec perfect), a bail-out and a coin shop reward.
  coins.push({ amount: 2, key: 'day:2026-12-16:c1', day: '2026-12-16', created_at: '2026-12-17T08:00:00Z' });
  coins.push({ amount: -10, key: 'bail:item-1', day: '2026-12-11', created_at: '2026-12-12T09:00:00Z' });
  coins.push({ amount: -60, key: 'shop:red-1', day: null, created_at: '2026-12-05T10:00:00Z' });
  return { days, sleptOff: ['2026-12-09'], xp, coins, streak: 4, bestStreak: 19 };
}

export function seedHistory(qc: QueryClient, spaceId: string, userId: string, params: URLSearchParams) {
  const h: MyHistory = params.has('zero') ? { days: [], sleptOff: [], xp: [], coins: [], streak: 0, bestStreak: 0 } : sampleHistory();
  qc.setQueryData(historyKey(spaceId, userId), h);
  qc.setQueryData(coinHistoryKey(spaceId, userId), h.coins);
}
