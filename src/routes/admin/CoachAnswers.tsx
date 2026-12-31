import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, LoadError } from '../../components/ui';
import { adminCountsKey } from '../../lib/adminPages';
import { coachAnswersKey, handleCoachAnswer, type useCoachAnswers } from '../../lib/coachAnswers';
import { REPORT_REASONS } from '../../lib/coachReport';
import { shortDay } from '../../lib/goals';
import { notLoaded } from '../../lib/loaded';
import s from './Admin.module.css';

/** COACH-REPORT: the owner's part of Admin → Problems. Who sent one is never here: the database doesn't say. */
export function CoachAnswers({ spaceId, reports, show }: { spaceId: string; reports: ReturnType<typeof useCoachAnswers>; show: 'open' | 'handled' }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const list = (reports.data ?? []).filter((r) => r.handled === (show === 'handled'));
  async function mark(id: string, handled: boolean) {
    setBusy(id);
    setBad(false);
    try {
      await handleCoachAnswer(id, handled);
      await Promise.all([queryClient.invalidateQueries({ queryKey: coachAnswersKey(spaceId) }), queryClient.invalidateQueries({ queryKey: adminCountsKey(spaceId) })]);
    } catch {
      setBad(true);
    }
    setBusy(null);
  }
  if (notLoaded(reports)) return <LoadError what="the coach answers" reads={[reports]} />;
  if (!list.length) return null;
  return (
    <section aria-labelledby="coach-answers">
      <h2 id="coach-answers" className={s.itemName} style={{ margin: '24px 0 4px' }}>Coach answers</h2>
      <p className={s.itemLine} style={{ marginBottom: 12 }}>Only you can read these. They go after 30 days.</p>
      {bad && <p className={s.errors} role="alert">Couldn&apos;t save that. Please try again.</p>}
      <ul className={s.stack} style={{ listStyle: 'none', padding: 0 }}>
        {list.map((r) => (
          <li key={r.id} className={s.tile}>
            <p className={s.itemName}>A member · {shortDay(new Date(`${r.day}T12:00:00`))}</p>
            <p style={{ margin: '6px 0' }}><strong>{REPORT_REASONS.find((x) => x.id === r.reason)?.label}</strong>{r.line && <span style={{ overflowWrap: 'anywhere' }}>: {r.line}</span>}</p>
            {r.answer ? (
              <>
                <p className={s.itemLine}>The coach said:</p>
                <blockquote style={{ margin: '4px 0 0', maxWidth: 680, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{r.answer}</blockquote>
              </>
            ) : <p className={s.itemLine}>They didn&apos;t send the answer.</p>}
            <div style={{ marginTop: 10 }}>
              <Button variant="secondary" disabled={busy === r.id} onClick={() => void mark(r.id, !r.handled)}>{r.handled ? 'Move back to look at' : 'Mark handled'}</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
