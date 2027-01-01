import { useEffect, useRef, useState } from 'react';
import { Button, LoadError } from '../../components/ui';
import type { AdminMember } from '../../lib/adminMembers';
import { findMembers } from '../../lib/findMembers';
import { notLoaded, type Read } from '../../lib/loaded';
import s from './Admin.module.css';
import f from './MemberFinder.module.css';

const SHOWN = 8;

/**
 * PAUSE-FIND: choose one member by typing a few letters, instead of one long list. Who's found are buttons, so Tab, Enter
 * and a screen reader work as on any other page, and how many there are is read out. The chosen one stays shown in place of
 * the box, with "Change". `label` is the words for a member, which also tell two alike apart. `refocus`: opened again to
 * choose someone else, so typing starts at once.
 */
export function MemberFinder({ id, members, read, chosen, label, refocus = false, onChoose, onChange }: {
  id: string; members: AdminMember[]; read: Read; chosen: AdminMember | undefined; label: (m: AdminMember) => string; refocus?: boolean;
  onChoose: (userId: string) => void; onChange: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [all, setAll] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const card = useRef<HTMLDivElement>(null);
  // Someone was just chosen here: the button tapped is gone, so the keyboard goes to "Change" beside them.
  const justChosen = useRef(false);
  const chosenId = chosen?.user_id;
  useEffect(() => {
    if (chosenId && justChosen.current) card.current?.querySelector('button')?.focus();
    else if (!chosenId && refocus) box.current?.focus();
    justChosen.current = false;
  }, [chosenId, refocus]);

  if (chosen) {
    return (
      <div role="group" aria-labelledby={`${id}-label`}>
        <p className={s.label} id={`${id}-label`}>Member</p>
        <div className={f.chosen} ref={card}>
          <span className={f.name} id={`${id}-chosen`}>{label(chosen)}</span>
          <Button variant="secondary" aria-describedby={`${id}-chosen`} onClick={onChange}>Change</Button>
        </div>
      </div>
    );
  }

  const found = findMembers(typed, members);
  const shown = all ? found : found.slice(0, SHOWN);
  const more = found.length - shown.length;
  const said = !typed.trim() ? '' : read.data === undefined ? 'Loading the members…'
    : found.length === 0 ? 'Nobody by that name. Check the spelling, or type fewer letters.'
      : found.length === 1 ? '1 member' : `${found.length} members`;
  return (
    <div>
      <label className={s.label} htmlFor={id}>Find a member</label>
      <input id={id} ref={box} className={s.input} value={typed} placeholder="Type a few letters of their name" autoComplete="off" autoCorrect="off"
        autoCapitalize="off" spellCheck={false} aria-describedby={notLoaded(read) ? undefined : `${id}-said`} onChange={(e) => { setTyped(e.target.value); setAll(false); }} />
      {notLoaded(read) ? <LoadError what="the members" reads={[read]} strip /> : <p className={f.said} id={`${id}-said`} role="status">{said}</p>}
      {shown.length > 0 && (
        <ul className={f.list} aria-label="Members found">
          {shown.map((m) => (
            <li key={m.user_id}>
              <button type="button" className={f.pick} onClick={() => { justChosen.current = true; setTyped(''); setAll(false); onChoose(m.user_id); }}>{label(m)}</button>
            </li>
          ))}
        </ul>
      )}
      {more > 0 && <Button variant="secondary" block className={f.more} onClick={() => setAll(true)}>Show {more} more</Button>}
    </div>
  );
}
