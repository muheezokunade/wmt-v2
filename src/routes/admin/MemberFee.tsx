import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Sheet } from '../../components/ui';
import type { AdminMember } from '../../lib/adminMembers';
import { naira } from '../../lib/membership';
import { longDate } from '../../lib/membershipWords';
import { noFeeKey, noFeeMessage, setNoFee, useNoFee } from '../../lib/noFee';
import s from './Admin.module.css';

/**
 * NO-FEE (930000): on the member's sheet. Everyone who opens it sees "No fee" when it's on; only the owner sees the reason
 * and changes it, and the sheet says what it does first.
 */
export function MemberFee({ member: m, spaceId, owner, onChanged }: { member: AdminMember; spaceId: string; owner: boolean; onChanged: () => Promise<void> }) {
  const queryClient = useQueryClient();
  const staff = m.role === 'owner' || m.role === 'admin';
  const detail = useNoFee(spaceId, m.user_id, owner && !staff);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const name = m.first_name ?? 'This member';
  const on = Boolean(m.fee_free);
  // Admins read "No fee" in the sheet's Membership row (membershipLabel); the rest is the owner's.
  if (staff || !owner) return null;
  const d = detail.data;

  async function change() {
    setBusy(true);
    setError(null);
    try {
      await setNoFee(spaceId, m.user_id, !on, reason.trim());
      await Promise.all([onChanged(), queryClient.invalidateQueries({ queryKey: noFeeKey(spaceId, m.user_id) })]);
      setAsking(false);
      setReason('');
      setNotice(on ? `${name} pays the membership fee again from ${d ? longDate(d.starts_on) : 'today'}.` : `${name} doesn’t pay a membership fee now.`);
    } catch (err) {
      setError(noFeeMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <span className={s.label}>Membership fee</span>
      <p className={s.summary}>
        {on ? <>No fee{d?.since ? ` since ${longDate(d.since)}` : ''}.{d?.reason ? <> Your reason: “{d.reason}”</> : null}</> : 'Pays the membership fee, like every member.'}
      </p>
      <div className={s.inline}>
        <Button variant="secondary" disabled={!d} onClick={() => { setError(null); setNotice(null); setAsking(true); }}>
          {on ? 'Start the fee again' : 'Make membership free'}
        </Button>
      </div>
      {notice && <p className={s.summary} role="status">{notice}</p>}
      {asking && d && (
        <Sheet
          title={on ? `Start ${name}’s fee again?` : `Make ${name}’s membership free?`}
          onClose={() => setAsking(false)}
          closeLabel={on ? 'Keep it free' : 'Keep the fee'}
        >
          {on ? (
            <ul className={s.effects}>
              <li>The fee starts on {longDate(d.starts_on)}{d.amount_kobo ? `: ${naira(d.amount_kobo)} a month` : ''}, due that day.</li>
              <li>Nothing is charged now, and nothing is owed for the free time.</li>
              <li>{name} has the usual 5 days to pay, to {longDate(d.grace_until)}.</li>
            </ul>
          ) : (
            <>
              <ul className={s.effects}>
                <li>{name} stops paying: the membership ends without a charge, and a saved card is never charged again.</li>
                {d.paid_until && <li>{name} has paid up to {longDate(d.paid_until)}. This doesn’t refund it: a refund is still yours to give on Payments.</li>}
                {d.open_request && <li>Their request for more time to pay closes.</li>}
                {d.fee_block && <li>Their ticking, paused for the unpaid fee, starts again now.</li>}
                <li>Nothing else changes: {name} gets no admin right, and everything else is as for every member.</li>
              </ul>
              <label className={s.label} htmlFor="no-fee-reason">Why (only you see it here)</label>
              <textarea id="no-fee-reason" className={s.textarea} maxLength={200} rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
                aria-describedby="no-fee-reason-hint" />
              {/* NO-FEE-DOWNLOAD (20270223013000): the reason is in their Download my data. Words for Muheez to approve. */}
              <p id="no-fee-reason-hint" className={`${s.hint} ${s.underBox}`}>They can read this if they download their data.</p>
            </>
          )}
          {error && <p className={s.errors} role="alert">{error}</p>}
          <Button block disabled={busy || (!on && reason.trim().length < 3)} onClick={() => void change()}>
            {busy ? 'Saving…' : on ? 'Start the fee again' : 'Make it free'}
          </Button>
        </Sheet>
      )}
    </>
  );
}
