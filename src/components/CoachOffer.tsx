import { useState } from 'react';
import { Row } from './ui';
import { useAuth } from '../lib/auth';
import { useCoach } from '../lib/coach';
import { useCoachPanel } from '../lib/coachPanel';
import s from './CoachOffer.module.css';

/**
 * COACH: the way in, on Goals, New goal and Plan the month. Nothing at all while the coach is off, unread or broken.
 * `atOnce`: above a form, so it shows only when it's known as the page opens. Coming later, it would push the form down.
 * `line`: one quiet line in place of the card (the goal steps).
 */
export function CoachOffer({ month, from, atOnce, line }: { month?: string | null; from?: string | null; atOnce?: boolean; line?: string }) {
  const coach = useCoach(useAuth().user?.id ?? null).data;
  const [known] = useState(Boolean(coach));
  const { open } = useCoachPanel();
  if (!coach?.open || (coach.full && !coach.agreed) || (atOnce && !known)) return null;
  const going = Boolean(coach.session?.turns.length);
  if (line) return <button type="button" className={line} onClick={() => open({ month, plan: from === 'plan' })}>{going ? 'Carry on with the coach' : 'Not sure yet? Plan it with the coach'}</button>;
  return (
    <div className={s.card}>
      <Row title={going ? 'Carry on with the coach' : 'Plan with me'}
        subline="Say what you want. The coach suggests small daily actions." onClick={() => open({ month, plan: from === 'plan' })} chevron />
    </div>
  );
}
