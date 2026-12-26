import { useContext, useState } from 'react';
import { Button, Sheet, TextButton } from '../../components/ui';
import { ChevronIcon } from '../../components/ui/icons';
import { CoachApiContext } from '../../lib/coach';
import { PAST_VERSION } from '../../lib/coachPast';
import { CoachIcon } from './CoachParts';
import g from './Goals.module.css';
import s from './Coach.module.css';

/** COACH-PAST: the switch on the coach's first screen, off until they agree on its own sheet. */
export function PastRow({ spaceId, on, onChange }: { spaceId: string; on: boolean; onChange: (on: boolean) => void }) {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <button type="button" className={s.row} onClick={() => setOpened(true)}>
        <span className={s.icon}><CoachIcon name="dusk" /></span>
        <span><strong>Use how my past goals went</strong><span>{on ? 'On.' : 'Off.'} You see every line before it’s sent.</span></span>
        <ChevronIcon size={18} />
      </button>
      {opened && <PastSheet spaceId={spaceId} on={on} onClose={() => setOpened(false)} onDone={(now) => { setOpened(false); onChange(now); }} />}
    </>
  );
}

function PastSheet({ spaceId, on, onClose, onDone }: { spaceId: string; on: boolean; onClose: () => void; onDone: (on: boolean) => void }) {
  const api = useContext(CoachApiContext);
  const [yes, setYes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
  async function change() {
    setBusy(true);
    setBad(false);
    try {
      await api.setPast(spaceId, !on, PAST_VERSION);
      onDone(!on);
    } catch {
      setBad(true);
      setBusy(false);
    }
  }
  return (
    <Sheet title={on ? 'How your goals went' : 'Let the coach see how your goals went?'} closeLabel="Close" closeRow={on} onClose={onClose}><div className={`${s.look} ${s.stack}`}>
      <p className={s.text}>We send Anthropic a few short lines, such as “Read every day” went well in November. They have the goal’s name, and words like went well, about half the time or was hard. Sometimes they say which part of the day goes better, or which weekday is harder.</p>
      <p className={s.text}>You see every line first, and you can leave any of them out.</p>
      <p className={s.text}>We never send numbers or exact dates, excused days, pauses, the prayers you tick, penalties, payments, or anything you wrote in a rant or a reflection.</p>
      {!on && (
        <label className={s.agree}>
          <input type="checkbox" checked={yes} onChange={(e) => setYes(e.target.checked)} />
          <span>I agree that these lines, including any about my religion or my health, are sent to Anthropic outside Nigeria.</span>
        </label>
      )}
      {bad && <p className={g.errors} role="alert">That didn’t save. Check your connection and try again.</p>}
      <Button block variant={on ? 'secondary' : undefined} disabled={(!on && !yes) || busy} onClick={() => void change()}>{busy ? 'Saving…' : on ? 'Turn it off' : 'Turn it on'}</Button>
      {!on && <TextButton onClick={onClose}>Not now</TextButton>}
    </div></Sheet>
  );
}

/** Above the message box: exactly what goes with their first message. `lines` is undefined while we ask, null when we couldn't. */
export function PastLines({ lines, left, onLeft }: { lines: string[] | null | undefined; left: string[]; onLeft: (left: string[]) => void }) {
  if (lines === undefined) return <p className={s.pastNote} role="status">Getting how your goals went…</p>;
  if (lines === null) return <p className={s.pastNote} role="status">We couldn’t load how your goals went, so nothing about them is sent.</p>;
  if (!lines.length) return <p className={s.pastNote}>There isn’t enough to go on yet, so nothing is sent.</p>;
  return (
    <section className={s.past} aria-label="How your goals went">
      <p className={s.pastNote}>These go with your first message:</p>
      <ul>
        {lines.map((line) => {
          const out = left.includes(line);
          return (
            <li key={line} data-out={out || undefined}>
              <span>{line}{out && <span className={s.hidden}> Left out.</span>}</span>
              <button type="button" className={s.leaveOut} aria-label={`${out ? 'Put back' : 'Leave out'}: ${line}`} onClick={() => onLeft(out ? left.filter((l) => l !== line) : [...left, line])}>{out ? 'Put back' : 'Leave out'}</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
