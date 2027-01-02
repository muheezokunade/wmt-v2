import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Toggle } from '../../components/ui';
import { offers, useCoach, useCoachButton } from '../../lib/coach';
import s from './You.module.css';

/**
 * COACH-BUTTON-OFF (Muheez, 28 Dec): whether the coach's round button is on their pages. Only for people the coach is offered
 * to. It's apart from Stop and delete my chats (CoachStop, further down): this one never touches their chats.
 */
export function CoachButton({ userId }: { userId: string }) {
  const coach = useCoach(userId).data;
  const button = useCoachButton(userId, Boolean(coach && offers(coach)));
  const [state, setState] = useState<'' | 'busy' | 'bad'>('');
  const { hash } = useLocation();
  const box = useRef<HTMLElement>(null);
  const there = Boolean(coach && offers(coach)) && button.known;
  // From the coach's own page (About): straight to this switch, after the page has put itself at the top.
  useEffect(() => {
    if (!there || hash !== '#coach-button') return;
    const soon = window.setTimeout(() => {
      box.current?.scrollIntoView?.({ block: 'center' });
      box.current?.querySelector<HTMLElement>('[role="switch"]')?.focus({ preventScroll: true });
    }, 50);
    return () => window.clearTimeout(soon);
  }, [there, hash]);
  if (!there) return null;
  async function change(on: boolean) {
    setState('busy');
    try {
      await button.setOff(!on);
      setState('');
    } catch {
      setState('bad');
    }
  }
  return (
    <section ref={box} id="coach-button" className={s.section} aria-label="The coach button">
      <Toggle title="Show the coach button" subline="It’s the round button on your pages. You can always open the coach from Goals."
        checked={!button.off} disabled={state === 'busy'} onChange={(on) => void change(on)} />
      {state === 'bad' && <p className={s.error} role="alert">Not saved. Check your connection and try again.</p>}
    </section>
  );
}
