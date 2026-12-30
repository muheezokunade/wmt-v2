import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ScreenSkeleton, Sheet } from '../../components/ui';
import type { AdminMember } from '../../lib/adminMembers';
import { familyName } from '../../lib/families';
import { MIN_DEACTIVATE_REASON, deactivateMember, deactivateMessage, deactivationKey, reactivateMember, useDeactivation } from '../../lib/deactivate';
import { LongText } from '../../components/LongText';
import { overLong } from '../../lib/longWords';
import { Fold } from '../../components/ui/Fold';
import s from './Admin.module.css';

type Family = { id: string; name: string; members: unknown[] };
const LIVE = ['trialing', 'active', 'past_due', 'blocked', 'paused'];
const longDay = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));

/** Runs one change, then says what happened or why not. */
function useChange(onChanged: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(change: () => Promise<void>, after: () => void) {
    setBusy(true);
    setError(null);
    try {
      await change();
      await onChanged();
      after();
    } catch (err) {
      setError(deactivateMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, clear: () => setError(null) };
}

/** DEACTIVATE: the last thing on an active member's panel. */
export function DeactivateMember({ member: m, spaceId, onChanged }: { member: AdminMember; spaceId: string; onChanged: () => Promise<void> }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const { busy, error, run, clear } = useChange(onChanged);
  const name = m.first_name ?? 'This member';
  const left = MIN_DEACTIVATE_REASON - reason.trim().length;
  const fee = m.subscription_status !== null && LIVE.includes(m.subscription_status);

  return (
    <div className={s.lastAction}>
      <Button variant="secondary" onClick={() => { clear(); setOpen(true); }}>Deactivate {m.first_name ?? 'member'}</Button>
      <p className={s.muted}>For someone taking a break or gone quiet. You can bring them back any time.</p>
      {open && (
        <Sheet title={`Deactivate ${m.first_name ?? 'this member'}?`} onClose={() => setOpen(false)} closeLabel="Keep active">
          <ul className={s.effects}>
            <li>Days stop counting now. Nothing is missed, nothing new is owed and the streak is kept.</li>
            {fee && <li>Nothing is charged while {name} is away. Paid or trial days left are kept for the return.</li>}
            {m.family_name && <li>{name} leaves {familyName(m.family_name)}{m.buddy_name ? `, and ${m.buddy_name} is told only that their pair has ended` : ''}.</li>}
            <li>Anything already owed stays as it is, and isn&apos;t chased.</li>
            <li>In the app, {name} sees only that the membership is inactive and how to contact WMT. No messages are sent.</li>
          </ul>
          <label className={s.label} htmlFor="deactivate-reason">Why?</label>
          <LongText id="deactivate-reason" className={s.textarea} value={reason} aria-describedby="deactivate-reason-help" onChange={(e) => setReason(e.target.value)} />
          <p id="deactivate-reason-help" className={s.itemLine}>
            Admins see this, and it&apos;s in {name}&apos;s own data download{reason.trim() && left > 0 ? ` (${left} more ${left === 1 ? 'character' : 'characters'})` : ''}.
          </p>
          <div className={s.sheetFoot} data-foot>
            {error && <p className={s.errors} role="alert">{error}</p>}
            <Button block disabled={busy || left > 0 || overLong(reason) > 0} onClick={() => void run(async () => {
              await deactivateMember(spaceId, m.user_id, reason);
              await queryClient.invalidateQueries({ queryKey: deactivationKey(spaceId, m.user_id) });
            }, () => setOpen(false))}>
              {busy ? 'Deactivating…' : 'Deactivate'}
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** DEACTIVATE: a deactivated member's panel says since when, by whom and why, and brings them back. */
export function ReactivateMember({ member: m, spaceId, families, allowed, onChanged }: { member: AdminMember; spaceId: string; families: Family[]; allowed: boolean; onChanged: () => Promise<void> }) {
  const record = useDeactivation(spaceId, m.user_id);
  const [open, setOpen] = useState(false);
  const [toFamily, setToFamily] = useState(true);
  const { busy, error, run, clear } = useChange(onChanged);
  const name = m.first_name ?? 'This member';

  if (record.isLoading) return <ScreenSkeleton label="Loading the member" hero={false} rows={2} />;
  if (record.isError) {
    return (
      <div className={s.lastAction}>
        <p className={s.errors} role="alert">Couldn&apos;t load why this member is inactive. Check your connection.</p>
        <Button variant="secondary" onClick={() => void record.refetch()}>Try again</Button>
      </div>
    );
  }
  const d = record.data;
  if (!d) return null;
  const old = families.find((f) => f.id === d.family_id);
  const room = old !== undefined && old.members.length < 10;

  return (
    <div className={s.lastAction}>
      <div className={s.detailLabel}>INACTIVE</div>
      <p className={s.detailLine}><Fold>Away since {longDay(d.deactivated_at)}{d.by?.first_name ? `, by ${d.by.first_name}` : ''}: “{d.reason}”</Fold></p>
      {allowed
        ? <div style={{ marginTop: 12 }}><Button onClick={() => { clear(); setOpen(true); }}>Reactivate {m.first_name ?? 'member'}</Button></div>
        : <p className={s.muted}>Only the group&apos;s owner can bring an admin back.</p>}
      {open && (
        <Sheet title={`Bring ${m.first_name ?? 'this member'} back?`} onClose={() => setOpen(false)} closeLabel="Not now">
          <ul className={s.effects}>
            <li>{name} can use WMT straight away, and days count from tomorrow.</li>
            <li>The days away stay neutral: none of them is missed.</li>
            {m.subscription_status === 'paused' && <li>The membership carries on with the days it had left.</li>}
            <li>Anything owed before the break is still owed. A deadline that hadn&apos;t passed keeps the time it had left.</li>
            <li>{name} gets one notification: “Welcome back”.</li>
          </ul>
          {old && room && (
            <label className={s.check}>
              <input type="checkbox" checked={toFamily} onChange={(e) => setToFamily(e.target.checked)} />
              <span>Back into {familyName(old.name)} ({old.members.length} of 10)</span>
            </label>
          )}
          {old && !room && <p className={s.itemLine}>{familyName(old.name)}, the old family, is full now.</p>}
          {!(old && room && toFamily) && <p className={s.itemLine}>{name} comes back with no family. Add them to one from Move family.</p>}
          {old && room && toFamily && <p className={s.itemLine}>The old buddy pair doesn&apos;t come back by itself. Pair {name} again here once the family has started.</p>}
          <div className={s.sheetFoot} data-foot>
            {error && <p className={s.errors} role="alert">{error}</p>}
            <Button block disabled={busy} onClick={() => void run(() => reactivateMember(spaceId, m.user_id, room && toFamily ? old.id : null), () => setOpen(false))}>
              {busy ? 'Bringing back…' : 'Reactivate'}
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
