import type { QueryClient } from '@tanstack/react-query';
import { undoMissedKey, type MissedDay, type MissedDays } from '../../lib/undoMissed';

/** UNDO-MISS: made-up missed days for /dev/you/missed-days/undo (?none for an empty list). */
export function seedUndoMissed(qc: QueryClient, spaceId: string, params: URLSearchParams) {
  const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  const row = (id: string, first_name: string, days: number, more: Partial<MissedDay> = {}): MissedDay => ({
    day: ago(days), done: 1, total: 6, pct: 16, reason: 'under', blocked: false, must_missed: false, pardon_open: false, own: false, member: { id, first_name }, ...more,
  });
  const data: MissedDays = params.has('none') ? { missed: [], undone: [] } : {
    missed: [
      row('h', 'Halimah', 1, { done: 0, pct: 0, reason: 'overdue', blocked: true }),
      row('h', 'Halimah', 2),
      row('t', 'Tunde', 2, { done: 12, total: 15, pct: 80, reason: 'must', must_missed: true }),
      row('me', 'Amina', 3, { own: true }),
      row('k', 'Kareem', 5, { done: 3, pct: 50, pardon_open: true }),
    ],
    undone: [
      { day: ago(9), reason: 'The app was down that evening and ticks did not save.', followed: false, undone_at: new Date(Date.now() - 8 * 86_400_000).toISOString(), by: 'Muheez', member: { id: 'z', first_name: 'Zainab' } },
      { day: ago(8), reason: 'The app was down that evening and ticks did not save.', followed: true, undone_at: new Date(Date.now() - 8 * 86_400_000).toISOString(), by: 'Muheez', member: { id: 'z', first_name: 'Zainab' } },
    ],
  };
  qc.setQueryData(undoMissedKey(spaceId), data);
}
