import { useContext, useState } from 'react';
import { Button, Sheet } from '../../components/ui';
import { ChevronIcon } from '../../components/ui/icons';
import { CoachApiContext } from '../../lib/coach';
import { SUMS_VERSION } from '../../lib/coachSums';
import { CoachIcon } from './CoachParts';
import { PastLines } from './CoachPast';
import g from './Goals.module.css';
import s from './Coach.module.css';

/** GOAL-SIM 3: under past goals, and only while that is on. Off until they agree on its own sheet. */
export function SumsRow({ spaceId, on, onChange }: { spaceId: string; on: boolean; onChange: (on: boolean) => void }) {
  const api = useContext(CoachApiContext);
  const [opened, setOpened] = useState(false);
  const [yes, setYes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
  function open() {
    setYes(false);
    setBad(false);
    setOpened(true);
  }
  async function change() {
    setBusy(true);
    setBad(false);
    try {
      await api.setSums(spaceId, !on, SUMS_VERSION);
      setOpened(false);
      onChange(!on);
    } catch {
      setBad(true);
    }
    setBusy(false);
  }
  return (
    <>
      <button type="button" className={s.row} onClick={open}>
        <span className={s.icon}><CoachIcon name="past" /></span>
        <span><strong>Use what the simulator worked out</strong><span>{on ? 'On.' : 'Off.'} Only for the goals you tick.</span></span>
        <ChevronIcon size={18} />
      </button>
      {opened && (
        <Sheet title={on ? 'What the simulator worked out' : 'Let the coach see what the simulator worked out?'} closeLabel={on ? 'Close' : 'Not now'} closeRow onClose={() => setOpened(false)}><div className={`${s.look} ${s.stack}`}>
          <p className={s.text}>For each goal you tick, we send Anthropic one line, such as “Read more”: about 9 books by the end of the year. It has the goal’s name, the number, and the day it was worked out in your app.</p>
          <p className={s.text}>You see every line first, and you can leave any of them out.</p>
          <p className={s.text}>We never send how often you keep a goal, excused days, pauses, your prayers, or anything about money or weight.</p>
          {!on && (
            <label className={s.agree}>
              <input type="checkbox" checked={yes} onChange={(e) => setYes(e.target.checked)} />
              <span>I agree that these lines, including any about my religion or my health, are sent to Anthropic outside Nigeria.</span>
            </label>
          )}
          {bad && <p className={g.errors} role="alert">That didn’t save. Check your connection and try again.</p>}
          <Button block variant={on ? 'secondary' : undefined} disabled={(!on && !yes) || busy} onClick={() => void change()}>{busy ? 'Saving…' : on ? 'Turn it off' : 'Turn it on'}</Button>
        </div></Sheet>
      )}
    </>
  );
}

const WORKED = {
  name: 'What the simulator worked out', getting: 'Getting what the simulator worked out…', failed: 'We couldn’t load what the simulator worked out, so none of it is sent.',
  none: 'The simulator has nothing to send for the goals you ticked.', go: 'From the simulator, these go too:',
};
/** The simulator's lines above the message box. `ticked`: how many goals they chose to send. */
export function SumsLines({ ticked, ...lines }: { ticked: number; lines: string[] | null | undefined; left: string[]; onLeft: (left: string[]) => void }) {
  if (!ticked) return <p className={s.pastNote}>Tick your goals under “Goals I already have” to send what the simulator worked out for them.</p>;
  return <PastLines {...lines} says={WORKED} />;
}
