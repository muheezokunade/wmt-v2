import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Row, SubHeader } from '../../components/ui';
import { useSpace } from '../../app/space';
import {
  addFamilyMember,
  createFamily,
  familyMessage,
  familyTitle,
  removeFamilyMember,
  setBuddyPair,
  setMemberGender,
  useFamiliesAdmin,
  type Family,
  type FamilyMember,
} from '../../lib/families';
import { PlaceMembers } from './PlaceMembers';
import s from './Admin.module.css';

const label = (m: FamilyMember | undefined) =>
  m ? `${m.firstName ?? 'No name yet'}${m.gender ? ` · ${m.gender}` : ' · brother or sister not set'}` : '';

/**
 * /admin/families (D-07): owners and admins build Buddy Families of up to 10 and pair same-gender
 * buddies (DEC-25). A plain working page; the admin console design (canvas AdminMembers) is A-02.
 */
export function Component() {
  const space = useSpace();
  const queryClient = useQueryClient();
  const data = useFamiliesAdmin(space.id);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (space.role !== 'owner' && space.role !== 'admin') {
    return (
      <>
        <SubHeader title="Families" backTo="/you" />
        <p className={s.empty} style={{ padding: '0 var(--page-x)' }}>
          Only the Space owner and admins can build families.
        </p>
      </>
    );
  }

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ['families-admin'] });
      await queryClient.invalidateQueries({ queryKey: ['my-family'] });
    } catch (err) {
      setError(familyMessage(err));
    } finally {
      setBusy(false);
    }
  }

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
          <PlaceMembers members={unassigned} families={data.data.families} busy={busy} error={error}
            onPlace={(familyId, userId) => run(() => addFamilyMember(familyId, userId))} />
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

        {data.isLoading && <div aria-busy="true" style={{ minHeight: 120 }} />}
        {(data.data?.families ?? []).map((family) => (
          <FamilyCard key={family.id} family={family} unassigned={unassigned} busy={busy} run={run} />
        ))}
      </div>
    </>
  );
}

function FamilyCard({
  family,
  unassigned,
  busy,
  run,
}: {
  family: Family;
  unassigned: FamilyMember[];
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
}) {
  const [adding, setAdding] = useState('');
  const [one, setOne] = useState('');
  const [two, setTwo] = useState('');
  const [kind, setKind] = useState<'buddy' | 'support'>('buddy');
  const space = useSpace();
  const byId = new Map(family.members.map((m) => [m.userId, m]));
  const full = family.members.length >= 10;

  return (
    <section className={s.lookCard} aria-label={familyTitle(family.name)}>
      <div className={s.sectionHead}>
        <h2>{family.name}</h2>
        <span className={s.muted}>{family.members.length} of 10</span>
      </div>
      {family.members.map((m) => (
        <Row
          key={m.userId}
          title={m.firstName ?? 'No name yet'}
          subline={m.gender ?? 'brother or sister not set'}
          value={
            <span className={s.inline}>
              {m.gender && (
                <button
                  type="button"
                  className={s.link}
                  disabled={busy}
                  onClick={() => {
                    const to = m.gender === 'brother' ? 'sister' : 'brother';
                    const name = m.firstName ?? 'this member';
                    if (window.confirm(`Change ${name} to ${to}? A buddy pair that would be mixed ends today.`)) {
                      void run(() => setMemberGender(space.id, m.userId, to));
                    }
                  }}
                >
                  Make {m.gender === 'brother' ? 'sister' : 'brother'}
                </button>
              )}
              <button type="button" className={s.link} disabled={busy} onClick={() => void run(() => removeFamilyMember(family.id, m.userId))}>
                Remove
              </button>
            </span>
          }
        />
      ))}

      {!full && (
        <div className={s.inline} style={{ marginTop: 12 }}>
          <select aria-label={`Add a member to ${family.name}`} className={s.select} value={adding} onChange={(e) => setAdding(e.target.value)}>
            <option value="">Add a member…</option>
            {unassigned.map((m) => (
              <option key={m.userId} value={m.userId}>
                {label(m)}
              </option>
            ))}
          </select>
          <Button
            variant="secondary"
            disabled={busy || !adding}
            onClick={() =>
              void run(async () => {
                await addFamilyMember(family.id, adding);
                setAdding('');
              })
            }
          >
            Add
          </Button>
        </div>
      )}

      <span className={s.label}>Buddies (same gender) and support links</span>
      {family.pairs.length === 0 && <p className={s.muted}>No pairs yet.</p>}
      {family.pairs.map((p) => (
        <div key={p.id} className={s.line}>
          <span>
            {byId.get(p.a)?.firstName ?? 'Member'} & {byId.get(p.b)?.firstName ?? 'Member'}
          </span>
          <span className={s.muted}>{p.kind === 'buddy' ? 'Buddies' : 'Support'}</span>
        </div>
      ))}
      <div className={s.stack}>
        <select aria-label="First member" className={s.select} value={one} onChange={(e) => setOne(e.target.value)}>
          <option value="">First member…</option>
          {family.members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {label(m)}
            </option>
          ))}
        </select>
        <select aria-label="Second member" className={s.select} value={two} onChange={(e) => setTwo(e.target.value)}>
          <option value="">Second member…</option>
          {family.members
            .filter((m) => m.userId !== one)
            .map((m) => (
              <option key={m.userId} value={m.userId}>
                {label(m)}
              </option>
            ))}
        </select>
        <select aria-label="Kind of pair" className={s.select} value={kind} onChange={(e) => setKind(e.target.value as 'buddy' | 'support')}>
          <option value="buddy">Buddies</option>
          <option value="support">Support link</option>
        </select>
        <Button
          variant="secondary"
          disabled={busy || !one || !two}
          onClick={() =>
            void run(async () => {
              await setBuddyPair(family.id, one, two, kind);
              setOne('');
              setTwo('');
            })
          }
        >
          Pair them
        </Button>
      </div>
    </section>
  );
}
