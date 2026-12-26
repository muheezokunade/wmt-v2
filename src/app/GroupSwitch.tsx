import { useEffect, useState } from 'react';
import { Sheet } from '../components/ui/Sheet';
import { useAuth } from '../lib/auth';
import { forgetLeft, justLeft, openGroup } from '../lib/openGroup';
import { useMySpaces } from '../lib/spaces';
import { LeftNote } from './LeftNote';
import { useSpace } from './space';
import s from './GroupSwitch.module.css';

/**
 * SPACES-EXIT (Muheez, 21 Dec: they couldn't find their way back to WMT): the group's name at the top of Today and You.
 * Tap it to open another. Someone in one group sees nothing here, except once, just after leaving another.
 */
export function GroupSwitch() {
  const space = useSpace();
  const groups = useMySpaces(useAuth().user?.id ?? null).data ?? [];
  const [open, setOpen] = useState(false);
  const [left] = useState(justLeft);
  useEffect(forgetLeft, []);
  const said = left && <LeftNote>You’ve left {left}.</LeftNote>;
  if (groups.length < 2) return said || null;
  return (
    <>
      {said}
      <button type="button" className={s.open} aria-haspopup="dialog" aria-label={`${space.name}. Switch group`} onClick={() => setOpen(true)}>
        <span>{space.name}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <Sheet title="Your groups" closeLabel="Close" onClose={() => setOpen(false)}>
          <ul className={s.list}>
            {groups.map((g) => (
              <li key={g.id}>
                <button type="button" className={s.pick} aria-current={g.id === space.id ? 'true' : undefined} onClick={() => (g.id === space.id ? setOpen(false) : openGroup(g))}>
                  <span>{g.name}</span>
                  {g.id === space.id ? <span className={s.note}>Open now</span> : g.status === 'suspended' ? <span className={s.note}>Paused</span> : g.status === 'archived' ? <span className={s.note}>Closed</span> : <span className={s.go} aria-hidden="true">Switch</span>}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </>
  );
}
