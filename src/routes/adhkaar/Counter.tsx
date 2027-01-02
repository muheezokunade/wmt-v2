import { useState } from 'react';
import { SubHeader } from '../../components/ui';
import { counterAt, keepCounter } from '../../lib/adhkaar';
import s from './Adhkaar.module.css';

/** ADHKAAR-COUNTER (Muheez, 2 Jan 2027): a plain counter for any dhikr. It's kept on the phone until they start again. */
export function Counter({ user, base }: { user: string; base: string }) {
  const [count, setCount] = useState(() => counterAt(user));
  /** What "Start again" cleared, to put back. Gone with the next tap. */
  const [was, setWas] = useState(0);
  const set = (to: number, before = 0) => { setCount(to); setWas(before); keepCounter(user, to); };
  return (
    <div className={s.read}>
      <SubHeader title="Counter" backTo={`${base}/everyday`} />
      <div className={s.tally}>
        <p>Tap each time you say it.</p>
        <button type="button" className={s.tap} data-long={count > 999 || undefined} aria-label={`${count} said. Tap each time you say it.`} onClick={() => set(Math.min(count + 1, 99_999))}>{count}</button>
        <button type="button" className={s.side} style={{ visibility: count || was ? 'visible' : 'hidden' }} onClick={() => (count ? set(0, count) : set(was))}>{count ? 'Start again' : `Put back ${was}`}</button>
      </div>
    </div>
  );
}
