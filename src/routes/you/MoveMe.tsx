import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../components/ui';
import { moveKey, moveMeOpen, moveOpenKey, moveState, requestMove, type MoveStatus } from '../../lib/move';
import s from './You.module.css';

const COPY: Record<Exclude<MoveStatus, 'none'>, string> = {
  queued: "Moving you… This usually takes a few minutes. Keep using the old app until it's done.",
  moving: "Moving you… This usually takes a few minutes. Keep using the old app until it's done.",
  moved: 'You have moved. Your old account is now read-only.',
  kept_on_old_app: "We couldn't move you yet, so nothing has changed. Keep using the old app; we've told the team.",
  no_old_account: "We couldn't find an old-app account with this email. If you used another email there, report a problem below.",
};

/**
 * MG-04: "Move me to the new app", for WMT members still on the old app, once the team turns on the
 * move_me flag. One tap queues the move;
 * it goes through only if her totals match the old app's (MG-02), and then her old account is
 * read-only. Nothing here writes to the old app.
 */
export function MoveMe({ spaceId, userId }: { spaceId: string; userId: string }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = useQuery({ queryKey: moveOpenKey(spaceId), queryFn: () => moveMeOpen(spaceId), staleTime: 5 * 60_000 });
  const state = useQuery({
    queryKey: moveKey(spaceId, userId),
    queryFn: () => moveState(spaceId, userId),
    enabled: open.data === true,
    refetchInterval: (q) => (q.state.data?.status === 'queued' || q.state.data?.status === 'moving' ? 15_000 : false),
  });
  const status = state.data?.status;
  // Nothing at all until the team opens moves (the move_me flag), so no one waits on a tap.
  if (open.data !== true || !status) return null;

  async function move() {
    setBusy(true);
    setError(null);
    try {
      const next = await requestMove(spaceId);
      qc.setQueryData(moveKey(spaceId, userId), { status: next, readOnlyAt: null });
    } catch {
      setError("That didn't go through. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const canAsk = status === 'none';
  return (
    <section className={s.section} aria-labelledby="move-h">
      <h3 id="move-h">{status === 'moved' ? 'The old app' : 'Still on the old app?'}</h3>
      {status === 'none' && (
        <p className={s.help}>
          Move your goals, coins, belt and history here in one tap. Your old account then becomes read-only, so
          there's only one place to tick.
        </p>
      )}
      {status !== 'none' && (
        <p className={s.notice} role="status">
          {COPY[status]}
        </p>
      )}
      {canAsk && (
        <div className={s.actions}>
          <Button disabled={busy} onClick={() => void move()}>
            {busy ? 'Asking…' : 'Move me to the new app'}
          </Button>
        </div>
      )}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
