import { Fragment, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, LoadError, Row, Sheet, SubHeader } from '../../components/ui';
import { notLoaded } from '../../lib/loaded';
import { useSpace } from '../../app/space';
import {
  addFamilyMember,
  adminName,
  createFamily,
  familyMessage,
  familyName,
  familyTitle,
  removeFamilyMember,
  setBuddyPair,
  useFamiliesAdmin,
  type Family,
  type FamilyMember,
} from '../../lib/families';
import { AddMemberSheet, PairSheet } from './FamilySheets';
import { toFind } from '../../lib/findMembers';
import { pairBuddies, useAdminMembers, type AdminMember } from '../../lib/adminMembers';
import { MemberFinder } from './MemberFinder';
import { PlaceMembers } from './PlaceMembers';
import s from './Admin.module.css';

/**
 * /admin/families (D-07): owners and admins build Buddy Families of up to 10 and pair same-gender
 * buddies (DEC-25). Each family is a card: who is in it, who is paired with whom, and two buttons (N-109).
 */
export function Component() {
  const space = useSpace();
  const queryClient = useQueryClient();
  const data = useFamiliesAdmin(space.id);
  // SOLO: who each member's buddy is, across the group (a buddy in another family, or a solo one).
  const everyone = useAdminMembers(space.id, space.role === 'owner' || space.role === 'admin').data ?? [];
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (space.role !== 'owner' && space.role !== 'admin') {
    return (
      <>
        <SubHeader title="Families" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>
          Only the group owner and admins can build families.
        </p>
      </>
    );
  }

  /** Does it and reloads the page. Null when it worked, or what to tell the admin. */
  async function attempt(action: () => Promise<unknown>): Promise<string | null> {
    setBusy(true);
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ['families-admin'] });
      await queryClient.invalidateQueries({ queryKey: ['my-family'] });
      return null;
    } catch (err) {
      // Another admin was here first: show what they did, so the message's "what it says now" is true.
      if (err instanceof Error && err.message.includes('pair_changed')) await queryClient.invalidateQueries({ queryKey: ['families-admin'] });
      return familyMessage(err);
    } finally {
      setBusy(false);
    }
  }
  const run = async (action: () => Promise<unknown>) => setError(await attempt(action));

  const unassigned = data.data?.unassigned ?? [];

  return (
    <>
      <SubHeader title="Families" subline={`${space.name} · up to 10 in each`} backTo="/you" />
      <div className={s.body}>
        {error && (
          <p className={s.errors} role="alert">
            {error}
          </p>
        )}
        {/* M-59: what needs the admin comes before the forms. */}
        {data.data && (
          <PlaceMembers spaceId={space.id} members={unassigned} families={data.data.families} />
        )}
        <label className={s.label} htmlFor="family-name">
          New family
        </label>
        <div className={s.inline}>
          <input id="family-name" className={s.input} placeholder="e.g. Ihsan" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          <Button
            disabled={busy || name.trim().length < 2}
            onClick={() =>
              void run(async () => {
                await createFamily(space.id, name.trim());
                setName('');
              })
            }
          >
            Create
          </Button>
        </div>

        {notLoaded(data) && <LoadError what="the families" reads={[data]} />}
        {data.isLoading && <div aria-busy="true" style={{ minHeight: 120 }} />}
        {/* N-110: side by side when the column has room, instead of one card the width of a laptop. */}
        <div className={s.families}>
          {(data.data?.families ?? []).map((family) => (
            <FamilyCard key={family.id} family={family} unassigned={unassigned} busy={busy} run={run} attempt={attempt} everyone={everyone} />
          ))}
        </div>
        {data.data && (data.data.solo?.length ?? 0) > 0 && (
          <SoloMembers solo={data.data.solo ?? []} everyone={everyone} busy={busy}
            onPair={(one, two, was) => attempt(() => pairBuddies(space.id, one, two, was))} />
        )}
      </div>
    </>
  );
}

/** M-21: Remove used to act on one tap. It says who it affects, and asks. */
function RemoveSheet({ family, member, busy, onRemove, onKeep }: { family: Family; member: FamilyMember; busy: boolean; onRemove: (keepPair: boolean) => void; onKeep: () => void }) {
  // SOLO: one question, as when moving someone: keep them as buddies, or end the pair (as before).
  const name = member.firstName ?? 'this member';
  const Name = member.firstName ?? 'This member';
  const buddies = family.pairs.filter((p) => p.a === member.userId || p.b === member.userId)
    .map((p) => family.members.find((x) => x.userId === (p.a === member.userId ? p.b : p.a))?.firstName ?? 'another member');
  const [keep, setKeep] = useState(false);
  return (
    <Sheet title={`Remove ${name} from ${familyTitle(family.name)}?`} closeLabel="Keep" onClose={onKeep}>
      <ul className={s.effects}>
        <li>{Name} leaves from tomorrow, and has no family until you add them to one.</li>
        {buddies.length > 0 && keep && <li>{buddies.length === 1 ? `The pair with ${buddies[0]} stays` : `The pairs with ${buddies.join(' and ')} stay`}: they&apos;re still buddies.</li>}
        {buddies.length === 1 && !keep && <li>The pair with {buddies[0]} ends tomorrow too, so both will need a new buddy.</li>}
        {buddies.length > 1 && !keep && <li>The pairs with {buddies.join(' and ')} end tomorrow too, so each will need a new buddy.</li>}
        <li>{Name} stays in WMT, and keeps the streak, coins and history.</li>
      </ul>
      {buddies.length > 0 && (
        <label className={s.check}>
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep them as buddies
        </label>
      )}
      <Button block className={s.dangerBtn} disabled={busy} onClick={() => onRemove(keep)}>{busy ? 'Removing…' : 'Remove'}</Button>
    </Sheet>
  );
}

/** "Sister", "Buddy: Zainab", "Support: Maryam": who someone is linked to, on their own row. */
function linksOf(family: Family, m: FamilyMember, everyone: AdminMember[] = []): string[] {
  const names = (kind: 'buddy' | 'support') => family.pairs.filter((p) => p.kind === kind && (p.a === m.userId || p.b === m.userId))
    .map((p) => adminName(family.members.find((x) => x.userId === (p.a === m.userId ? p.b : p.a))));
  const buddy = names('buddy');
  const support = names('support');
  // SOLO: a buddy outside this family: in another family, or solo.
  if (!buddy.length) {
    const me = everyone.find((x) => x.user_id === m.userId);
    const other = me?.buddy_id ? everyone.find((x) => x.user_id === me.buddy_id) : undefined;
    if (me?.buddy_id) buddy.push(`${me.buddy_name ?? 'someone'} (${other?.solo ? 'solo' : other?.family_name ? familyTitle(other.family_name) : 'another family'})`);
  }
  return [
    m.gender === 'brother' ? 'Brother' : m.gender === 'sister' ? 'Sister' : 'Brother or sister not set',
    buddy.length ? `Buddy: ${buddy.join(', ')}` : 'No buddy',
    ...(support.length ? [`Support: ${support.join(', ')}`] : []),
  ];
}

function FamilyCard({
  family,
  unassigned,
  busy,
  run,
  attempt,
  everyone,
}: {
  family: Family;
  unassigned: FamilyMember[];
  everyone: AdminMember[];
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
  attempt: (action: () => Promise<unknown>) => Promise<string | null>;
}) {
  /** N-109: the forms open in a sheet when they're wanted, not in every card. */
  const [sheet, setSheet] = useState<'add' | 'pair' | null>(null);
  /** M-21: whoever is about to be removed, while the sheet asks. */
  const [removing, setRemoving] = useState<FamilyMember | null>(null);
  const full = family.members.length >= 10;

  return (
    <section className={s.lookCard} aria-label={familyTitle(family.name)}>
      <div className={s.sectionHead}>
        <h2>{familyName(family.name)}</h2>
        <span className={s.muted}>{family.members.length} of 10</span>
      </div>
      {family.members.map((m) => (
        <Row
          key={m.userId}
          title={adminName(m)}
          subline={<span className={s.dotted}>{linksOf(family, m, everyone).map((t) => <Fragment key={t}><span>{t}</span>{' '}</Fragment>)}</span>}
          value={
            <button type="button" className={s.rowAct} disabled={busy} aria-label={`Remove ${adminName(m)}`} onClick={() => setRemoving(m)}>
              Remove
            </button>
          }
        />
      ))}
      {removing && <RemoveSheet family={family} member={removing} busy={busy} onKeep={() => setRemoving(null)}
        onRemove={(keep) => void run(() => removeFamilyMember(family.id, removing.userId, keep)).then(() => setRemoving(null))} />}

      {family.members.length === 0 && <p className={s.muted}>Nobody yet.</p>}

      <div className={s.cardActs}>
        {!full && <Button variant="secondary" disabled={busy} onClick={() => setSheet('add')}>Add member</Button>}
        {family.members.length > 1 && <Button variant="secondary" disabled={busy} onClick={() => setSheet('pair')}>Pair two members</Button>}
      </div>
      {sheet === 'add' && (
        <AddMemberSheet family={family} unassigned={unassigned} busy={busy} onClose={() => setSheet(null)}
          onAdd={(userId) => attempt(() => addFamilyMember(family.id, userId))} />
      )}
      {sheet === 'pair' && (
        <PairSheet family={family} busy={busy} onClose={() => setSheet(null)}
          onPair={(one, two, kind, ends) => attempt(() => setBuddyPair(family.id, one, two, kind, ends))} />
      )}
    </section>
  );
}

/**
 * SOLO (Muheez, 25 Dec): members with a buddy and no family, by an admin's choice. Not waiting for a family, so apart from
 * "not in a family yet". Pair one with anyone of the same kind in the group: in a family or solo.
 */
function SoloMembers({ solo, everyone, busy, onPair }: {
  solo: FamilyMember[]; everyone: AdminMember[]; busy: boolean; onPair: (one: string, two: string, was: string[]) => Promise<string | null>;
}) {
  const [pairing, setPairing] = useState<string | null>(null);
  const [with_, setWith] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  return (
    <section className={s.lookCard} aria-labelledby="solo-members" style={{ marginTop: 16 }}>
      <div className={s.sectionHead}>
        <h2 id="solo-members">Solo members</h2>
        <span className={s.muted}>{solo.length}</span>
      </div>
      <p className={s.muted}>A buddy and no family, by choice. They aren&apos;t waiting for a family. Set it on the member&apos;s page.</p>
      {solo.map((m) => {
        const me = everyone.find((x) => x.user_id === m.userId);
        const other = me?.buddy_id ? everyone.find((x) => x.user_id === me.buddy_id) : undefined;
        const where = other ? (other.solo ? 'solo' : other.family_name ? familyTitle(other.family_name) : '') : '';
        const options = everyone.filter((x) => x.user_id !== m.userId && x.membership_status === 'active' && x.gender && x.gender === m.gender
          && x.user_id !== me?.buddy_id && (x.family_id !== null || x.solo))
          .map((x) => toFind(x, everyone, x.buddy_name ? ` (buddy: ${x.buddy_name})` : ' (no buddy)'));
        return (
          <Fragment key={m.userId}>
            <Row title={adminName(m)}
              subline={<span className={s.dotted}><span>{m.gender === 'brother' ? 'Brother' : m.gender === 'sister' ? 'Sister' : 'Brother or sister not set'}</span>{' '}
                <span>{me?.buddy_id ? `Buddy: ${me.buddy_name ?? 'someone'}${where ? ` (${where})` : ''}` : 'No buddy'}</span></span>}
              value={<button type="button" className={s.rowAct} disabled={busy || !m.gender} onClick={() => { setPairing(m.userId); setWith(''); setSaid(null); }}>
                {me?.buddy_id ? 'Change buddy' : 'Pair'}
              </button>} />
            {pairing === m.userId && (
              <div className={s.findBuddy}>
                {options.length > 0 ? (
                  <MemberFinder id="solo-buddy" label={`Find a buddy for ${adminName(m)}`} chosenLabel={`Buddy for ${adminName(m)}`} people={options} browse
                    chosen={options.find((x) => x.id === with_)} onChoose={setWith} />
                ) : <p className={s.muted}>No other {m.gender ?? 'member'}</p>}
                <Button variant="secondary" disabled={busy || !with_} onClick={() => {
                  const other2 = everyone.find((x) => x.user_id === with_);
                  void onPair(m.userId, with_, [me?.buddy_id, other2?.buddy_id].filter((x): x is string => Boolean(x)))
                    .then((err) => { setSaid(err ?? 'Paired.'); if (!err) setPairing(null); });
                }}>Pair</Button>
              </div>
            )}
          </Fragment>
        );
      })}
      {said && <p className={s.summary} role="status">{said}</p>}
    </section>
  );
}
