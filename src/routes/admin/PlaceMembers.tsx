import { useState } from 'react';
import { Button, Sheet } from '../../components/ui';
import type { Family, FamilyMember } from '../../lib/families';
import s from './Admin.module.css';

const FULL = 10;

/** M-59: the members with no family yet, at the top of Families, each with a family to pick. It was a grey line at the end. */
export function PlaceMembers({ members, families, busy, error, onPlace }: {
  members: FamilyMember[]; families: Family[]; busy: boolean; error: string | null; onPlace: (familyId: string, userId: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  if (members.length === 0 && !open) return null;
  const n = members.length;
  const withRoom = families.filter((f) => f.members.length < FULL);

  return (
    <>
      {n > 0 && (
        <div className={s.need}>
          <p>{n} {n === 1 ? 'member has' : 'members have'} no family yet</p>
          <Button onClick={() => setOpen(true)}>Place {n === 1 ? 'this member' : 'them'}</Button>
        </div>
      )}
      {open && (
        <Sheet title={n ? `${n} ${n === 1 ? 'member has' : 'members have'} no family yet` : 'Everyone has a family'} closeLabel="Done" onClose={() => setOpen(false)}>
          {withRoom.length === 0 && n > 0 && <p>Every family is full. Close this and create a new one first.</p>}
          {error && <p className={s.errors} role="alert">{error}</p>}
          <ul className={s.place}>
            {members.map((m, i) => {
              const name = m.firstName ?? `No name yet (${i + 1})`;
              return (
                <li key={m.userId}>
                  <label htmlFor={`place-${m.userId}`}><strong>{name}</strong><span className={s.muted}>{m.gender === 'brother' ? 'Brother' : m.gender === 'sister' ? 'Sister' : 'Brother or sister not set'}</span></label>
                  <span className={s.inline}>
                    <select id={`place-${m.userId}`} className={s.select} value={chosen[m.userId] ?? ''} onChange={(e) => setChosen((c) => ({ ...c, [m.userId]: e.target.value }))}>
                      <option value="">Choose a family</option>
                      {withRoom.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.members.length} of {FULL})</option>)}
                    </select>
                    <Button variant="secondary" aria-label={`Place ${name}`} disabled={busy || !chosen[m.userId]} onClick={() => void onPlace(chosen[m.userId]!, m.userId)}>Place</Button>
                  </span>
                </li>
              );
            })}
          </ul>
        </Sheet>
      )}
    </>
  );
}
