import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Failure } from '../../components/ui';
import { confirmWhatsapp, maskPhone, startWhatsapp, turnOffWhatsapp, useWhatsapp, whatsappKey, whatsappMessage } from '../../lib/whatsapp';
import s from './You.module.css';

/**
 * MT-07: deadline reminders on WhatsApp, for a member who asks. Three steps: give a number and agree, type the code
 * sent to it, done. Nothing shows until the platform switch whatsapp_messages is on, unless she already has a number
 * here: she can always take that off.
 */
export function WhatsappReminders({ userId }: { userId: string }) {
  const state = useWhatsapp(userId);
  const client = useQueryClient();
  const id = useId();
  const [phone, setPhone] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const it = state.data;
  // N-96 (UX audit): never the heading on its own.
  if (!it || !['off', 'waiting', 'on'].includes(it.status) || (!it.open && it.status === 'off')) return null;

  async function run(step: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      if ((await step()) === false) setError("That code isn't right, or it has run out. Check it, or send another.");
      await client.invalidateQueries({ queryKey: whatsappKey(userId) });
    } catch (err) {
      setError(whatsappMessage(err));
    } finally {
      setBusy(false);
      setCode('');
    }
  }

  return (
    <section className={s.section} aria-labelledby={`${id}-h`}>
      <h3 id={`${id}-h`}>WhatsApp reminders</h3>
      {it.status === 'off' && (
        <form onSubmit={(e) => { e.preventDefault(); void run(() => startWhatsapp(phone)); }}>
          <p className={s.help}>Get your deadline reminders and the last call before the day closes on WhatsApp too.</p>
          <label className={s.label} htmlFor={`${id}-phone`}>WhatsApp number</label>
          <input id={`${id}-phone`} className={s.input} type="tel" inputMode="tel" autoComplete="tel" maxLength={24} placeholder="0803 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <label className={s.whatsappAgree}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>WMT can send me reminders on WhatsApp. I can stop them here, or by replying STOP.</span>
          </label>
          <div className={s.actions}><Button type="submit" disabled={busy || !agreed || phone.trim().length < 8}>{busy ? 'Sending…' : 'Send me a code'}</Button></div>
        </form>
      )}
      {it.status === 'waiting' && (
        <form onSubmit={(e) => { e.preventDefault(); void run(() => confirmWhatsapp(code)); }}>
          <p className={s.help}>We sent a 6-digit code to {it.phone} on WhatsApp. It works for 10 minutes.</p>
          <label className={s.label} htmlFor={`${id}-code`}>Code</label>
          <input id={`${id}-code`} className={s.input} inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} />
          <div className={s.actions}>
            <Button type="submit" disabled={busy || code.trim().length < 6}>{busy ? 'Checking…' : 'Turn on'}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => void run(() => startWhatsapp(it.phone ?? ''))}>Send another code</Button>
            <Button variant="secondary" disabled={busy} onClick={() => void run(turnOffWhatsapp)}>Use another number</Button>
          </div>
        </form>
      )}
      {it.status === 'on' && (
        <>
          <p className={s.help}>On, for {maskPhone(it.phone ?? '')}. Deadline reminders and the last call before the day closes.</p>
          <div className={s.actions}><Button variant="secondary" disabled={busy} onClick={() => void run(turnOffWhatsapp)}>{busy ? 'Turning off…' : 'Turn off'}</Button></div>
          <p className={s.help}>Turning it off also removes your number.</p>
        </>
      )}
      {error && <Failure className={s.error}>{error}</Failure>}
    </section>
  );
}
