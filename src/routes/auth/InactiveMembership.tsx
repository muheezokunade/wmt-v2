import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { InactiveSpace } from '../../lib/deactivate';
import { buildMyDataZip } from '../../lib/you';
import { useLeavePhone } from '../offline/useLeavePhone';
import { AuthScreen } from './AuthScreen';
import s from './AuthScreen.module.css';

/** DEACTIVATE: what a deactivated member sees instead of the app. Their data and deleting the account stay open to them. */
export function InactiveMembership({ space, onRefresh }: { space: InactiveSpace; onRefresh: () => void }) {
  const navigate = useNavigate();
  const { leave, sheet } = useLeavePhone();
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  async function download() {
    setSaving(true);
    setSaid('Preparing your data…');
    try {
      const { blob, missing } = await buildMyDataZip();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wmt-my-data-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setSaid(missing ? `Downloaded. ${missing} file(s) couldn’t be added; try again later.` : 'Downloaded. Check your downloads folder.');
    } catch (err) {
      setSaid((err as { code?: unknown } | null)?.code === 'PT429'
        ? 'You’ve downloaded your data several times this hour. Please try again in an hour.'
        : 'We couldn’t build your download. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AuthScreen
      documentTitle="Membership inactive"
      title="Your membership is inactive"
      compactTitle
      lead={`Your place in ${space.name} is on hold. No days count, nothing new is owed and you aren’t charged. To come back, contact WMT.`}
      footer={<Link to="/you/delete">Delete my account</Link>}
    >
      <div className={s.actions}>
        <a className={s.button} href="/contact">Contact WMT</a>
        <button type="button" className={`${s.button} ${s.glassButton}`} onClick={onRefresh}>Check again</button>
        <button type="button" className={`${s.button} ${s.glassButton}`} disabled={saving} onClick={() => void download()}>Download my data</button>
        <button type="button" className={`${s.button} ${s.glassButton}`} onClick={() => void leave(() => navigate('/signin', { replace: true }))}>Sign out</button>
      </div>
      <p className={s.lead} role="status">{said}</p>
      {sheet}
    </AuthScreen>
  );
}
