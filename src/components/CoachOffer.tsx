import { useState } from 'react';
import { Row } from './ui';
import { useAuth } from '../lib/auth';
import { useCoach } from '../lib/coach';
import s from './CoachOffer.module.css';

/**
 * COACH: the way in, on Goals, New goal and Plan the month. Nothing at all while the coach is off, unread or broken.
 * `atOnce`: above a form, so it shows only when it's known as the page opens. Coming later, it would push the form down.
 */
export function CoachOffer({ month, from, atOnce, goal }: { month?: string | null; from?: string | null; atOnce?: boolean; /** COACH-CHANGE: on this goal's own page. */ goal?: string }) {
  const coach = useCoach(useAuth().user?.id ?? null).data;
  const [known] = useState(Boolean(coach));
  if (!coach?.open || (coach.full && !coach.agreed) || (atOnce && !known) || (goal && !coach.change)) return null;
  const query = new URLSearchParams({ ...(month ? { month } : {}), ...(from === 'plan' ? { from } : {}), ...(goal ? { goal } : {}) }).toString();
  const going = goal ? coach.session?.goal === goal : coach.session;
  return (
    <div className={s.card}>
      <Row title={going && coach.session?.turns.length ? 'Carry on with the coach' : goal ? 'Get ideas from the coach' : 'Plan with me'}
        subline={goal ? 'Say what would help. It suggests small new actions.' : 'Say what you want. The coach suggests small daily actions.'} to={`/goals/coach${query ? `?${query}` : ''}`} chevron />
    </div>
  );
}
