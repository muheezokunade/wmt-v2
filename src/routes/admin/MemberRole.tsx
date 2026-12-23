import { useState } from 'react';
import { Button, Sheet } from '../../components/ui';
import type { AdminMember } from '../../lib/adminMembers';
import { GIVABLE, ROLE_WORD, roleEffects, roleMessage, setMemberRole, type GivableRole } from '../../lib/memberRole';
import s from './Admin.module.css';

/** ADMIN-ROLE: the owner changes a member's role on Admin › Members. The sheet says what it does first. */
export function MemberRole({ member: m, spaceId, onChanged }: { member: AdminMember; spaceId: string; onChanged: () => Promise<void> }) {
  const [to, setTo] = useState<GivableRole | ''>('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const name = m.first_name ?? 'This member';

  async function change(role: GivableRole) {
    setBusy(true);
    setError(null);
    try {
      await setMemberRole(spaceId, m.user_id, role);
      await onChanged();
      setAsking(false);
      setTo('');
      setNotice(`${name} is now ${role === 'admin' ? 'an admin' : `a ${role}`}.`);
    } catch (err) {
      setError(roleMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <label className={s.label} htmlFor="member-role">Change role (now {ROLE_WORD[m.role]})</label>
      <div className={s.inline}>
        <select id="member-role" className={s.select} value={to} onChange={(e) => { setTo(e.target.value as GivableRole | ''); setNotice(null); }}>
          <option value="">Choose a role</option>
          {GIVABLE.filter((r) => r !== m.role).map((r) => <option key={r} value={r}>{ROLE_WORD[r]}</option>)}
        </select>
        <Button variant="secondary" disabled={!to} onClick={() => { setError(null); setAsking(true); }}>Change</Button>
      </div>
      {notice && <p className={s.summary} role="status">{notice}</p>}
      {asking && to && (
        <Sheet title={`Make ${name} ${to === 'admin' ? 'an admin' : `a ${to}`}?`} onClose={() => setAsking(false)} closeLabel={`Keep as ${ROLE_WORD[m.role].toLowerCase()}`}>
          <ul className={s.effects}>{roleEffects(m, to).map((line) => <li key={line}>{line}</li>)}</ul>
          {error && <p className={s.errors} role="alert">{error}</p>}
          <Button block disabled={busy} onClick={() => void change(to)}>{busy ? 'Changing…' : `Make ${to === 'admin' ? 'admin' : to}`}</Button>
        </Sheet>
      )}
    </>
  );
}
