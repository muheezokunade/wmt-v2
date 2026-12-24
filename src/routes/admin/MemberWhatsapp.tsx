import { useState } from 'react';
import { Button } from '../../components/ui';
import { showMemberWhatsapp, whatsappMessage, type ShownNumber } from '../../lib/memberWhatsapp';
import s from './Admin.module.css';

/** OWNER-ONLY: one member's WhatsApp number, shown when asked. The owner can read who looked, at whom and when. */
export function MemberWhatsapp({ spaceId, userId, name, owner }: { spaceId: string; userId: string; name: string; owner: boolean }) {
  const [shown, setShown] = useState<ShownNumber | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function show() {
    setBusy(true);
    setError(null);
    try {
      setShown(await showMemberWhatsapp(spaceId, userId));
    } catch (err) {
      setError(whatsappMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (shown) {
    return (
      <div className={s.detailLine} role="status">
        {shown.whatsapp
          ? <>WhatsApp: <a className={s.link} href={`https://wa.me/${shown.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">{shown.whatsapp}</a></>
          : `${name} hasn’t added a WhatsApp number.`}
        {!owner && shown.leftToday !== null && (
          <span className={s.itemLine}> The owner can see that you looked. {shown.leftToday === 1 ? '1 more number' : `${shown.leftToday} more numbers`} today.</span>
        )}
      </div>
    );
  }
  return (
    <div>
      <Button variant="soft" disabled={busy} onClick={() => void show()}>{busy ? 'Showing…' : 'Show WhatsApp number'}</Button>
      {!owner && !error && <p className={s.itemLine}>One member at a time. The owner can see who looked.</p>}
      {error && <p className={s.errors} role="alert">{error}</p>}
    </div>
  );
}
