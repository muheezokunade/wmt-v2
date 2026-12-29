import { useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui';
import { CoachApiContext, coachKey, keepWords, useCoach, type CoachState } from '../../lib/coach';
import s from './You.module.css';

/** COACH: stop and delete, for anyone who agreed, whether the coach is open today or not. Nothing for everyone else. */
export function CoachStop({ userId }: { userId: string }) {
  const api = useContext(CoachApiContext);
  const queryClient = useQueryClient();
  const agreed = useCoach(userId).data?.agreed;
  const [now, setNow] = useState<'' | 'busy' | 'done' | 'bad'>('');
  // The answer was lost, and a later look says they no longer agree: it had worked.
  const worked = now === 'bad' && agreed === null;
  const done = now === 'done' || worked;
  useEffect(() => { if (worked) keepWords(userId, ''); }, [worked, userId]);
  if (!agreed && !done) return null;
  async function stop() {
    setNow('busy');
    try {
      await api.stop();
      keepWords(userId, '');
      setNow('done');
      queryClient.setQueryData<CoachState>(coachKey(userId), (was) => (was ? { ...was, agreed: null, session: null } : was));
    } catch {
      setNow('bad');
    }
  }
  return (
    <section className={s.section} aria-labelledby="coach-h">
      <h3 id="coach-h">Plan with me</h3>
      {done ? <p className={s.notice} role="status">Stopped. Your chats are deleted, and nothing more is sent.</p> : (
        <>
          <p className={s.help}>You agreed that what you type to the coach is sent to Anthropic. Stopping deletes your chats at once. Goals you saved stay.</p>
          <div className={s.actions}>
            <Button variant="secondary" disabled={now === 'busy'} onClick={() => void stop()}>{now === 'busy' ? 'Stopping…' : 'Stop and delete my chats'}</Button>
          </div>
          {now === 'bad' && <p className={s.notice} role="alert">We couldn’t check that it went through. Try again.</p>}
        </>
      )}
    </section>
  );
}
