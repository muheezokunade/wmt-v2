import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Chip, ChipGroup, Sheet } from '../../components/ui';
import { adminName, createFamily, familyMessage, familyName, familyTitle, type Family, type FamilyMember } from '../../lib/families';
import { FAMILY_SIZE, mixed, nextOnes, pairTogether, placeTogether, roomIn, suggestPairs, unpairedAfter, waiting, type Who } from '../../lib/placeTogether';
import { findMembers } from '../../lib/findMembers';
import s from './Admin.module.css';

const NEW = 'new';
/** A list this short is read at a glance, so it has no box to find someone in. */
const FEW = 8;
type Data = { families: Family[]; unassigned: FamilyMember[] };
const people = (n: number) => (n === 1 ? '1 member' : `${n} members`);

/**
 * How many there are to place, said the same way as on Admin home: those who run the group aren't counted, though they stay
 * in the list and can join a family.
 */
const toPlace = (members: FamilyMember[]) => members.filter((m) => !m.runs).length;
const waitingLine = (members: FamilyMember[]) => {
  const n = toPlace(members);
  if (n > 0) return `${n} ${n === 1 ? 'member has' : 'members have'} no family yet`;
  return members.length ? 'Only people who run the group have no family.' : 'Everyone has a family';
};

/**
 * M-59: the members with no family yet, at the top of Families. PLACE-TOGETHER (launch night): several are chosen and put
 * in a family with one tap, a new one if the admin names it, and then buddies are suggested. Nothing is saved without a tap.
 */
export function PlaceMembers({ spaceId, members, families }: { spaceId: string; members: FamilyMember[]; families: Family[] }) {
  const [open, setOpen] = useState(false);
  if (members.length === 0 && !open) return null;
  return (
    <>
      {members.length > 0 && (
        <div className={s.need}>
          <p>{waitingLine(members)}</p>
          <Button onClick={() => setOpen(true)}>Place {toPlace(members) === 1 ? 'this member' : 'them'}</Button>
        </div>
      )}
      {open && <PlaceSheet spaceId={spaceId} members={members} families={families} onClose={() => setOpen(false)} />}
    </>
  );
}

function PlaceSheet({ spaceId, members, families, onClose }: { spaceId: string; members: FamilyMember[]; families: Family[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [who, setWho] = useState<Who>('all');
  const [find, setFind] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [into, setInto] = useState(NEW);
  const [name, setName] = useState('');
  const [step, setStep] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** The family just placed in, while its buddies are suggested. */
  const [pairing, setPairing] = useState<string | null>(null);
  const busy = step !== null;

  const withRoom = families.filter((f) => roomIn(f) > 0);
  const family = families.find((f) => f.id === into);
  const room = family ? roomIn(family) : FAMILY_SIZE;
  // Someone another admin has placed since isn't in the list any more, so they aren't counted either.
  const chosen = picked.filter((id) => members.some((m) => m.userId === id));
  // FIND-MEMBER: while a name is typed, who it finds, then everyone else already ticked, so nobody ticked is out of sight.
  const listed = waiting(members, who);
  const looking = find.trim() !== '';
  const found = looking ? findMembers(find, listed.map((m) => ({ m, name: adminName(m) }))).map((x) => x.m) : listed;
  const shown = looking ? [...found, ...members.filter((m) => chosen.includes(m.userId) && !found.includes(m))] : listed;
  const count = (g: Who) => toPlace(waiting(members, g));
  const unnamed = into === NEW && name.trim().length < 2;
  const over = chosen.length - room;
  const joining = members.filter((m) => chosen.includes(m.userId));
  const both = mixed(joining);
  // Ticked under another of the three filters: still going in, so it says they're there.
  const hidden = joining.filter((m) => !shown.includes(m)).length;
  const alone = joining.length ? unpairedAfter(family, joining) : 0;
  const said = [
    (both || hidden > 0) && `You’ve chosen ${both ?? people(chosen.length)}${hidden ? `, and ${hidden} of them ${hidden === 1 ? 'isn’t' : 'aren’t'} shown in this list` : ''}.`,
    alone > 0 && `${alone} in ${family ? familyTitle(family.name) : 'the family'} will have no buddy yet.`,
  ].filter(Boolean).join(' ');

  async function reload(): Promise<Data | undefined> {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['families-admin', spaceId] }),
      queryClient.invalidateQueries({ queryKey: ['my-family'] }),
    ]);
    return queryClient.getQueryData<Data>(['families-admin', spaceId]);
  }

  async function place() {
    setProblem(null);
    setNote(null);
    setStep('Placing…');
    let target = into;
    try {
      if (into === NEW) target = await createFamily(spaceId, name.trim());
    } catch (err) {
      setProblem(familyMessage(err));
      setStep(null);
      return;
    }
    const total = chosen.length;
    const out = await placeTogether(target, chosen, (i) => setStep(`Placing ${i} of ${total}…`));
    await reload();
    setStep(null);
    setPicked([]);
    setFind('');
    setName('');
    setInto(out.problem ? target : NEW);
    setNote([`${people(out.done)} placed.`, out.taken ? `${people(out.taken)} already had a family.` : ''].filter(Boolean).join(' '));
    setProblem(out.problem);
    if (!out.problem && out.done > 0) setPairing(target);
  }

  const placed = pairing ? families.find((f) => f.id === pairing) : undefined;
  if (placed) {
    return (
      <PairSuggestions family={placed} note={note} more={toPlace(members)} onBack={() => { setPairing(null); setNote(null); }} onClose={onClose}
        onPair={async (pairs, onStep) => {
          const fresh = (await reload())?.families.find((f) => f.id === placed.id) ?? placed;
          const out = await pairTogether(fresh, pairs, onStep);
          await reload();
          return out;
        }} />
    );
  }

  return (
    <Sheet title={waitingLine(members)} closeLabel="Done" onClose={onClose}>
      {note && <p role="status">{note}</p>}
      {members.length > 0 && (
        <>
          <div className={s.pickForm}>
            <label htmlFor="place-into">Put them in</label>
            <select id="place-into" className={s.select} value={into} disabled={busy} onChange={(e) => setInto(e.target.value)}>
              <option value={NEW}>A new family</option>
              {withRoom.map((f) => <option key={f.id} value={f.id}>{familyName(f.name)} ({f.members.length} of {FAMILY_SIZE})</option>)}
            </select>
            {into === NEW && (
              <>
                <label htmlFor="place-name">Its name</label>
                <input id="place-name" className={s.input} placeholder="e.g. Ihsan" maxLength={40} value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
              </>
            )}
          </div>
          <ChipGroup label="Show">
            {([['all', 'Everyone'], ['sister', 'Sisters'], ['brother', 'Brothers']] as const).map(([id, label]) => (
              <Chip key={id} selected={who === id} disabled={busy} onClick={() => setWho(id)}>{label} {count(id)}</Chip>
            ))}
          </ChipGroup>
          <div className={s.cardActs}>
            <Button variant="secondary" disabled={busy || nextOnes(members, who, room).length === 0} onClick={() => { setFind(''); setPicked(nextOnes(members, who, room)); }}>
              Choose the next {Math.max(1, nextOnes(members, who, room).length)}
            </Button>
            {chosen.length > 0 && <Button variant="secondary" disabled={busy} onClick={() => setPicked([])}>Clear</Button>}
          </div>
          {(looking || members.length > FEW) && (
            <>
              <label className={s.label} htmlFor="place-find">Find a member</label>
              <input id="place-find" className={s.input} value={find} disabled={busy} placeholder="Type a few letters of their name" autoComplete="off" autoCorrect="off"
                autoCapitalize="off" spellCheck={false} aria-describedby="place-found" onChange={(e) => setFind(e.target.value)} />
              <p className={s.hint} id="place-found" role="status">{!looking ? '' : [found.length ? `${people(found.length)} found.` : 'Nobody by that name in this list.',
                shown.length > found.length ? 'Those you’ve ticked stay below.' : ''].filter(Boolean).join(' ')}</p>
            </>
          )}
          <ul className={s.pickList} aria-label="Members with no family yet">
            {shown.map((m) => (
              <li key={m.userId}>
                <label className={s.check}>
                  <input type="checkbox" checked={chosen.includes(m.userId)} disabled={busy}
                    onChange={(e) => setPicked(e.target.checked ? [...chosen, m.userId] : chosen.filter((id) => id !== m.userId))} />
                  <span>{adminName(m)}</span>
                  <span className={s.muted}>{m.runs ? 'Runs the group · ' : ''}{m.gender === 'brother' ? 'Brother' : m.gender === 'sister' ? 'Sister' : 'Brother or sister not set'}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className={s.pickFoot} data-foot>
            {problem && <p className={s.errors} role="alert">{problem}</p>}
            {over > 0 && <p role="status">{family ? familyTitle(family.name) : 'A family'} has room for {room}. Untick {over} to go on.{hidden > 0 ? ` ${hidden} of those you chose ${hidden === 1 ? 'isn’t' : 'aren’t'} shown in this list.` : ''}</p>}
            {said && over <= 0 && <p className={s.hint} role="status">{said}</p>}
            <Button block disabled={busy || chosen.length === 0 || unnamed || over > 0} onClick={() => void place()}>
              {step ?? (chosen.length === 0 ? 'Choose who to place' : unnamed ? 'Name the new family' : `Place ${people(chosen.length)} in ${family ? familyTitle(family.name) : familyTitle(name)}`)}
            </Button>
          </div>
        </>
      )}
    </Sheet>
  );
}

/** Sisters with sisters, brothers with brothers, in the order they joined. The admin says yes, or pairs them by hand later. */
function PairSuggestions({ family, note, more, onPair, onBack, onClose }: {
  family: Family; note: string | null; more: number; onBack: () => void; onClose: () => void;
  onPair: (pairs: Array<[string, string]>, onStep: (n: number) => void) => Promise<{ done: number; taken: number; problem: string | null }>;
}) {
  const [step, setStep] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { pairs, left } = suggestPairs(family);

  async function pair() {
    setProblem(null);
    setStep('Pairing…');
    const out = await onPair(pairs.map(([a, b]) => [a.userId, b.userId]), (i) => setStep(`Pairing ${i} of ${pairs.length}…`));
    setStep(null);
    setProblem(out.problem);
    setSaid([`${out.done} ${out.done === 1 ? 'pair' : 'pairs'} made.`, out.taken ? `${out.taken} left alone, because someone in ${out.taken === 1 ? 'it' : 'them'} already has a buddy.` : ''].filter(Boolean).join(' '));
  }

  const next = more > 0 && <Button block variant={pairs.length ? 'secondary' : undefined} disabled={step !== null} onClick={onBack}>Place the next ones ({more} left)</Button>;
  return (
    <Sheet title={`Buddies in ${familyTitle(family.name)}`} closeLabel="Done" onClose={onClose}>
      <p role="status">{said ?? note}</p>
      {pairs.length > 0 && (
        <>
          <p>When one misses a day, the other sends a voice note. You can change any pair later on the family’s card.</p>
          <ul className={s.pickList}>
            {pairs.map(([a, b]) => (
              <li key={a.userId} className={s.pairRow}><span>{adminName(a)} and {adminName(b)}</span><span className={s.muted}>{a.gender === 'sister' ? 'Sisters' : 'Brothers'}</span></li>
            ))}
          </ul>
        </>
      )}
      {left.length > 0 && (
        <>
          <p className={s.pickHead} id="no-buddy">No buddy yet</p>
          <ul className={s.pickList} aria-labelledby="no-buddy">
            {left.map((m) => (
              <li key={m.userId} className={s.pairRow}><span>{adminName(m)}</span><span className={s.muted}>{m.gender ? `No ${m.gender} free to pair with yet` : 'Brother or sister not set'}</span></li>
            ))}
          </ul>
          {left.some((m) => !m.gender) && <p className={s.hint}>Set Brother or Sister on their page in Members. Then you can pair them on the family’s card.</p>}
        </>
      )}
      {problem && <p className={s.errors} role="alert">{problem}</p>}
      <div className={s.pickFoot} data-foot>
        {pairs.length > 0 && <Button block disabled={step !== null} onClick={() => void pair()}>{step ?? `Make ${pairs.length === 1 ? 'this pair' : `these ${pairs.length} pairs`}`}</Button>}
        {next}
      </div>
    </Sheet>
  );
}
