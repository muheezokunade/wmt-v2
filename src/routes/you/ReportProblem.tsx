import { useId, useState } from 'react';
import { Button, FieldHelp, Sheet } from '../../components/ui';
import { screenName } from '../../app/screenName';
import { lastScreen, problemMessage, reportProblem } from '../../lib/problems';
import { LongText } from '../../components/LongText';
import { overLong } from '../../lib/longWords';
import s from './You.module.css';
import look from './Account.module.css';

/**
 * Dec-58: "Report a problem" in You → Settings. A short message; the app adds the screen the member
 * came from, its version and the time. Admins read them in Admin → Problems.
 */
export function ReportProblem({ spaceId }: { spaceId: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const fieldId = useId();
  const screen = lastScreen();

  function close() {
    setOpen(false);
    setError(null);
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await reportProblem(spaceId, message.trim(), screen);
      setMessage('');
      setSent(true);
      setOpen(false);
    } catch (err) {
      setError(problemMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={s.section} aria-labelledby="problem-h">
      <h3 id="problem-h">Something not working?</h3>
      <p className={s.help}>Tell us what went wrong. An admin reads every report.</p>
      <div className={s.actions}>
        <Button variant="secondary" onClick={() => { setSent(false); setOpen(true); }}>
          Report a problem
        </Button>
      </div>
      {sent && (
        <p className={s.notice} role="status">
          Thank you. An admin will look at it.
        </p>
      )}
      {open && (
        <Sheet title="Report a problem" onClose={close} closeLabel="Cancel">
          <div className={s.problemHelp}>
            <FieldHelp label={<label className={`${s.problemLabel} ${s.inHelp}`} htmlFor={fieldId}>What happened?</label>}
              help="Say what you did and what went wrong. We add the screen you were on, the app version and the time, nothing else. Your owner and admins read every report." />
          </div>
          <LongText
            id={fieldId}
            className={`${s.problemField} ${look.field}`}
            rows={5}
            placeholder="For example: I ticked Fajr, but it wasn't ticked after I opened the app again."
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <p className={s.help}>
            {screen ? `We'll add the screen you were on (${screenName(screen)}), ` : "We'll add "}the app version and the time. Nothing else.
          </p>
          {error && (
            <p className={s.error} role="alert">
              {error}
            </p>
          )}
          <div className={s.actions}>
            <Button block disabled={busy || message.trim().length < 3 || overLong(message) > 0} onClick={() => void send()}>
              {busy ? 'Sending…' : 'Send report'}
            </Button>
          </div>
        </Sheet>
      )}
    </section>
  );
}
