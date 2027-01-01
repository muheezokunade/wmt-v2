import { useEffect, useRef, useState } from 'react';
import { Button, LoadError } from '../../components/ui';
import { findMembers, type Person } from '../../lib/findMembers';
import { notLoaded, type Read } from '../../lib/loaded';
import s from './Admin.module.css';
import f from './MemberFinder.module.css';

const SHOWN = 8;

/**
 * FIND-MEMBER (Muheez, 1 January): the one way an admin chooses a member from a long list: type a few letters, tap one.
 * Who's found are buttons, so Tab, Enter and a screen reader work as on any other page, and how many there are is read
 * out. The chosen one stays shown in place of the box, with "Change". Each page gives its own `people`: who may be chosen,
 * in its own order and words. `browse`: where the order itself helps (who has no buddy comes first), they can also be looked
 * through without typing. `refocus`: opened again to choose the next one. `onTyped`: whether letters are typed and nobody
 * chosen, for a page that can go on without one.
 */
export function MemberFinder({ id, label = 'Find a member', chosenLabel = 'Member', people, chosen, hint, read, browse = false, refocus = false, onChoose, onTyped }: {
  id: string; label?: string; chosenLabel?: string; people: Person[]; chosen: Person | undefined; hint?: string; read?: Read;
  browse?: boolean; refocus?: boolean; onChoose: (id: string) => void; onTyped?: (typed: boolean) => void;
}) {
  const [typed, setTyped] = useState('');
  const [all, setAll] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const card = useRef<HTMLDivElement>(null);
  // The button just used here is gone: after choosing, the keyboard goes to "Change"; after "Change", back to the box.
  const usedHere = useRef(false);
  const chosenId = chosen?.id;
  useEffect(() => {
    if (chosenId && usedHere.current) card.current?.querySelector('button')?.focus();
    else if (!chosenId && (refocus || usedHere.current)) box.current?.focus();
    usedHere.current = false;
  }, [chosenId, refocus]);
  const write = (letters: string) => { setTyped(letters); setAll(false); onTyped?.(Boolean(letters.trim())); };
  const choose = (who: string) => { usedHere.current = true; write(''); onChoose(who); };

  if (chosen) {
    return (
      <div role="group" aria-labelledby={`${id}-label`}>
        <p className={s.label} id={`${id}-label`}>{chosenLabel}</p>
        <div className={f.chosen} ref={card}>
          <span className={f.name} id={`${id}-chosen`}>{chosen.label()}</span>
          <Button variant="secondary" aria-describedby={`${id}-chosen`} onClick={() => choose('')}>Change</Button>
        </div>
      </div>
    );
  }

  const missing = read && notLoaded(read);
  const looking = Boolean(typed.trim());
  const found = looking ? findMembers(typed, people) : browse && all ? people : [];
  const shown = all ? found : found.slice(0, SHOWN);
  const said = !looking ? hint ?? '' : read && read.data === undefined ? 'Loading the members…'
    : found.length === 0 ? 'Nobody by that name. Check the spelling, or type fewer letters.'
      : found.length === 1 ? '1 member' : `${found.length} members`;
  const more = found.length - shown.length;
  return (
    <div>
      <label className={s.label} htmlFor={id}>{label}</label>
      <input id={id} ref={box} className={s.input} value={typed} placeholder="Type a few letters of their name" autoComplete="off" autoCorrect="off"
        autoCapitalize="off" spellCheck={false} aria-describedby={missing ? undefined : `${id}-said`} onChange={(e) => write(e.target.value)} />
      {missing ? <LoadError what="the members" reads={[read]} strip /> : <p className={f.said} id={`${id}-said`} role="status">{said}</p>}
      {shown.length > 0 && (
        <ul className={f.list} aria-label={looking ? 'Members found' : 'Members to choose from'}>
          {shown.map((p) => <li key={p.id}><button type="button" className={f.pick} onClick={() => choose(p.id)}>{p.label()}</button></li>)}
        </ul>
      )}
      {more > 0 && <Button variant="secondary" block className={f.more} onClick={() => setAll(true)}>Show {more} more</Button>}
      {!looking && browse && !all && (
        <Button variant="secondary" block className={f.more} onClick={() => setAll(true)}>Show everyone ({people.length})</Button>
      )}
    </div>
  );
}
