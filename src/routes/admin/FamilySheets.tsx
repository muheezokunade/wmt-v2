import { useState } from 'react';
import { Button, Sheet } from '../../components/ui';
import { adminName as nameOf, buddyOf, familyTitle, pairsEnded, type Family, type FamilyMember } from '../../lib/families';
import s from './Admin.module.css';

type Kind = 'buddy' | 'support';
/** In a sentence, someone with no name is "this member"; the list above it already says which. */
const said = (m: FamilyMember | undefined, first = false) => m?.firstName ?? (first ? 'This member' : 'this member');
const option = (m: FamilyMember) => `${nameOf(m)} (${m.gender ?? 'brother or sister not set'})`;

function Problem({ text }: { text: string | null }) {
  return text ? <p className={s.errors} role="alert">{text}</p> : null;
}

/** N-109: "Add member" on a family's card. Stays open for the next one; the card behind shows who was added. */
export function AddMemberSheet({ family, unassigned, busy, onAdd, onClose }: {
  family: Family; unassigned: FamilyMember[]; busy: boolean; onAdd: (userId: string) => Promise<string | null>; onClose: () => void;
}) {
  const [who, setWho] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const full = family.members.length >= 10;
  const none = full ? `${familyTitle(family.name)} is full.` : unassigned.length === 0 ? 'Every member already has a family.' : null;

  async function add() {
    const name = said(unassigned.find((m) => m.userId === who), true);
    setAdded(null);
    const failed = await onAdd(who);
    setProblem(failed);
    if (failed) return;
    setWho('');
    setAdded(name);
  }

  return (
    <Sheet title={`Add a member to ${familyTitle(family.name)}`} closeLabel="Done" onClose={onClose}>
      {added && <p role="status">{added} added.</p>}
      {none ? <p>{none}</p> : (
        <div className={s.form}>
          <label htmlFor="add-who">Member with no family yet</label>
          <select id="add-who" className={s.select} value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Choose a member</option>
            {unassigned.map((m) => <option key={m.userId} value={m.userId}>{option(m)}</option>)}
          </select>
          {/* SOLO: no question here, so a buddy is kept (add_family_member), wherever they are. */}
          <p className={s.muted}>Anyone with a buddy keeps them.</p>
          <Button disabled={busy || !who} onClick={() => void add()}>Add</Button>
        </div>
      )}
      <Problem text={problem} />
    </Sheet>
  );
}

/**
 * N-109: "Pair two members". Buddies must be the same gender (DEC-25), so only those are offered; a support link joins
 * any two and never owes a voice note (DEC-16). A new buddy ends the one before (set_buddy_pair), so it says so first.
 */
export function PairSheet({ family, busy, onPair, onClose }: {
  family: Family; busy: boolean; onPair: (one: string, two: string, kind: Kind, ends: string[]) => Promise<string | null>; onClose: () => void;
}) {
  const [kind, setKind] = useState<Kind>('buddy');
  const [one, setOne] = useState('');
  const [two, setTwo] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const first = family.members.find((m) => m.userId === one);
  const already = (a: string, b: string) => family.pairs.some((p) => p.kind === kind && [p.a, p.b].includes(a) && [p.a, p.b].includes(b));
  const firsts = family.members.filter((m) => kind === 'support' || m.gender);
  const seconds = family.members.filter((m) => m.userId !== one && (kind === 'support' || (m.gender && m.gender === first?.gender)) && !already(one, m.userId));
  const second = seconds.find((m) => m.userId === two);
  // The pairs this one ends, each named once.
  const ends = kind === 'buddy' && first && second
    ? [first, second].flatMap((m) => { const b = buddyOf(family, m.userId); return b ? [`${said(m, true)} and ${said(b)}`] : []; })
    : [];

  async function pair() {
    // The pairs it says will end: set_buddy_pair refuses to end any other (another admin's, made since).
    const failed = await onPair(one, two, kind, kind === 'buddy' ? pairsEnded(family, one, two) : []);
    setProblem(failed);
    if (!failed) onClose();
  }

  return (
    <Sheet title={`Pair two members of ${familyTitle(family.name)}`} closeLabel="Cancel" onClose={onClose}>
      <div className={s.form}>
        <label htmlFor="pair-kind">Kind of pair</label>
        <select id="pair-kind" className={s.select} value={kind} aria-describedby="pair-help" onChange={(e) => { setKind(e.target.value as Kind); setOne(''); setTwo(''); setProblem(null); }}>
          <option value="buddy">Buddies (same gender)</option>
          <option value="support">Support link (any two members)</option>
        </select>
        <p id="pair-help" className={s.hint}>
          {kind === 'buddy' ? 'When one misses a day, the other sends a voice note.' : 'An extra link inside the family. Nobody owes a voice note for it.'}
        </p>
        <label htmlFor="pair-one">First member</label>
        <select id="pair-one" className={s.select} value={one} onChange={(e) => { setOne(e.target.value); setTwo(''); }}>
          <option value="">Choose a member</option>
          {firsts.map((m) => <option key={m.userId} value={m.userId}>{option(m)}</option>)}
        </select>
        <label htmlFor="pair-two">Second member</label>
        <select id="pair-two" className={s.select} value={second ? two : ''} disabled={!one} onChange={(e) => setTwo(e.target.value)}>
          <option value="">{one ? 'Choose a member' : 'Choose the first member'}</option>
          {one && seconds.map((m) => <option key={m.userId} value={m.userId}>{option(m)}</option>)}
        </select>
        {first && seconds.length === 0 && <p className={s.hint}>There’s nobody else here to pair {said(first)} with.</p>}
        {ends.length > 0 && <p className={s.hint}>{ends.map((e) => `${e} stop being buddies today.`).join(' ')}</p>}
        <Button disabled={busy || !second} onClick={() => void pair()}>Pair them</Button>
      </div>
      <Problem text={problem} />
    </Sheet>
  );
}
