import { useState } from 'react';
import { Row } from './ui';
import { useAuth } from '../lib/auth';
import { useCoach } from '../lib/coach';
import { useCoachPanel } from '../lib/coachPanel';
import s from './CoachOffer.module.css';

/**
 * COACH: the way in, on Goals, New goal and Plan the month. Nothing at all while the coach is off, unread or broken.
 * `atOnce`: above a form, so it shows only when it's known as the page opens. Coming later, it would push the form down.
 */
export function CoachOffer({ month, from, atOnce }: { month?: string | null; from?: string | null; atOnce?: boolean }) {
  const coach = useCoach(useAuth().user?.id ?? null).data;
  const [known] = useState(Boolean(coach));
  const { open } = useCoachPanel();
  if (!coach?.open || (coach.full && !coach.agreed) || (atOnce && !known)) return null;
  return (
    <div className={s.card}>
      <Row title={coach.session?.turns.length ? 'Carry on with the coach' : 'Plan with me'}
        subline="Say what you want. The coach suggests small daily actions." onClick={() => open({ month, plan: from === 'plan' })} chevron />
    </div>
  );
}
