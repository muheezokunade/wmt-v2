import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, SubHeader, LoadError } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { graceMessage, startComeback } from '../../lib/grace';
import { taskHour, useMyDay } from '../../lib/today';
import s from './Grace.module.css';

/**
 * Comeback mode (D-06, 07 C6): a 3-day plan with up to 3 focus actions after a bad run. A focus
 * plan, not a pardon: the 80% scoring and every missed-day consequence still apply.
 */
export function Component() {
  const space = useSpace();
  const auth = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const day = useMyDay(space.id, auth.user?.id ?? null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The order of the day, as on Today.
  const tasks = [...(day.data?.tasks ?? [])].sort((a, b) => taskHour(a) - taskHour(b) || a.title.localeCompare(b.title));

  async function start() {
    setBusy(true);
    setError(null);
    try {
      await startComeback(space.id, chosen);
      await queryClient.invalidateQueries({ queryKey: ['my-day'] });
      navigate('/today', { replace: true });
    } catch (err) {
      setError(graceMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <SubHeader title="Comeback mode" subline="Three days, three things" backTo="/you/grace" />
      <div className={s.body}>
        <p className={s.help}>
          Pick up to 3 things to put first for the next 3 days. They move to the top of Today. Everything else still counts as normal.
        </p>
        <h2 className={s.h2}>Focus on</h2>
        {notLoaded(day) && <LoadError what="today's actions" reads={[day]} />}
        {day.data && tasks.length === 0 && <p className={s.help}>{day.data.has_goals ? 'Nothing to tick today. Come back on a day with actions.' : 'You have no actions today. Add a goal first.'}</p>}
        {tasks.length > 0 && <div className={s.lookGroup}>{tasks.map((t) => {
          const on = chosen.includes(t.id);
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              className={s.choice}
              disabled={!on && chosen.length >= 3}
              onClick={() => setChosen(on ? chosen.filter((x) => x !== t.id) : [...chosen, t.id])}
            >
              <span className={`${s.box} ${on ? s.boxOn : ''}`} aria-hidden="true" />
              <span>{t.title}</span>
            </button>
          );
        })}</div>}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        {tasks.length > 0 && (
          <p className={s.count} role="status">{chosen.length === 0 ? 'Pick 1 to 3 things to start.' : `${chosen.length} of 3 picked`}</p>
        )}
        {/* With the list: before it, the button stood where the first action was about to be. */}
        {day.data && <div style={{ marginTop: 12 }}>
          <Button block className={s.start} disabled={busy || chosen.length === 0} onClick={() => void start()}>
            Start comeback mode
          </Button>
        </div>}
      </div>
    </>
  );
}
