import type { QueryClient } from '@tanstack/react-query';
import { undoMissedKey, type MissedDay, type MissedDays } from '../../lib/undoMissed';

/** UNDO-MISS: made-up missed days for /dev/you/missed-days/undo (?none for an empty list). */
export function seedUndoMissed(qc: QueryClient, spaceId: string, params: URLSearchParams) {
  const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  const row = (id: string, first_name: string, days: number, more: Partial<MissedDay> = {}): MissedDay => ({
    day: ago(days), pct: 16, reason: 'under', blocked: false, must_missed: false, pardon_open: false, own: false, member: { id, first_name }, ...more,
  });
  const data: MissedDays = params.has('none') ? { missed: [], undone: [] } : {
    missed: [
      row('h', 'Halimah', 1, { pct: 0, reason: 'overdue', blocked: true }),
      row('h', 'Halimah', 2),
      row('t', 'Tunde', 2, { pct: 80, reason: 'must', must_missed: true }),
      row('me', 'Amina', 3, { own: true }),
      row('k', 'Kareem', 5, { pct: 50, pardon_open: true }),
    ],
    undone: [
      { day: ago(6), reason: null, followed: true, undone_at: new Date(Date.now() - 5 * 86_400_000).toISOString(), by: null, member: { id: 'y', first_name: 'Yusuf' } },
      { day: ago(9), reason: 'The app was down that evening and ticks did not save.', followed: false, undone_at: new Date(Date.now() - 8 * 86_400_000).toISOString(), by: 'Muheez', member: { id: 'z', first_name: 'Zainab' } },
      { day: ago(8), reason: 'The app was down that evening and ticks did not save.', followed: true, undone_at: new Date(Date.now() - 8 * 86_400_000).toISOString(), by: 'Muheez', member: { id: 'z', first_name: 'Zainab' } },
    ],
    // SYNC-LATER part B: ?late shows ticks that reached us after their day's lock.
    late: params.has('late') ? [
      { day: ago(2), ticks: 4, made_from: `${ago(2)}T18:10:00Z`, made_to: `${ago(2)}T20:40:00Z`, arrived: new Date(Date.now() - 3 * 3_600_000).toISOString(), status: 'counts', member: { id: 'y', first_name: 'Yusuf' } },
      { day: ago(4), ticks: 1, made_from: `${ago(4)}T21:30:00Z`, made_to: `${ago(4)}T21:30:00Z`, arrived: new Date(Date.now() - 2 * 86_400_000).toISOString(), status: 'missed', member: { id: 'h', first_name: 'Halimah' } },
    ] : [],
  };
  qc.setQueryData(undoMissedKey(spaceId), data);
}
