import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Sheet } from '../../components/ui';
import type { AdminMember } from '../../lib/adminMembers';
import { familyMessage, setMemberGender } from '../../lib/families';
import s from './Admin.module.css';

/** DEC-33, moved here from Families (UX audit M-21): correct a member's brother or sister, on their own panel. */
export function MemberGender({ member: m, spaceId, onChanged }: { member: AdminMember; spaceId: string; onChanged: () => Promise<void> }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!m.gender) return null; // They choose it themselves when they join.
  const to = m.gender === 'brother' ? 'sister' : 'brother';
  const name = m.first_name ?? 'this member';

  async function change() {
    setBusy(true);
    setError(null);
    try {
      await setMemberGender(spaceId, m.user_id, to);
      await queryClient.invalidateQueries({ queryKey: ['my-family'] });
      await onChanged();
      setAsking(false);
    } catch (err) {
      setError(familyMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <span className={s.label}>Brother or sister</span>
      <Button variant="secondary" onClick={() => { setError(null); setAsking(true); }}>Change to {to}</Button>
      {asking && (
        <Sheet title={`Change ${name} to ${to}?`} closeLabel={`Keep as ${m.gender}`} onClose={() => setAsking(false)}>
          <p>For correcting a mistake. Buddies are both brothers or both sisters, so {m.buddy_name ? `the pair with ${m.buddy_name}` : 'a buddy pair that would be mixed'} ends today.</p>
          {error && <p className={s.errors} role="alert">{error}</p>}
          <div className={s.sheetAct}><Button block disabled={busy} onClick={() => void change()}>{busy ? 'Changing…' : `Change to ${to}`}</Button></div>
        </Sheet>
      )}
    </>
  );
}
