import { useState } from 'react';
import { Button, Chip, ChipGroup, Sheet } from './ui';
import { TIME_CHIPS, ActionTimeError } from '../lib/actionTime';
import type { Anchor } from '../lib/goals';
import s from './ActionTimeSheet.module.css';

/**
 * PLACE-ACTIONS: "When do you usually do this?" for one action, from Today (··· or a long press) or the goal page.
 * The same choices as New goal › When. It applies from today and changes only where the action sits on Today.
 */
export function ActionTimeSheet({ title, anchor, atTime, onSave, onClose }: {
  title: string;
  anchor: Anchor;
  atTime: string | null;
  onSave: (anchor: Anchor, atTime: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState<Anchor>(anchor);
  const [time, setTime] = useState(atTime ?? '21:30');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await onSave(choice, choice === 'at_time' ? time : null);
      onClose();
    } catch (err) {
      setProblem(err instanceof ActionTimeError ? err.message : "Couldn't save. Try again.");
      setBusy(false);
    }
  }

  return (
    <Sheet title="When do you usually do this?" onClose={onClose} closeLabel="Cancel">
      <p className={s.action}>{title}</p>
      <ChipGroup label="When" single>
        {[...TIME_CHIPS, { id: 'at_time' as const, label: 'At a time' }].map((c) => (
          <Chip key={c.id} mode="radio" selected={choice === c.id} onClick={() => setChoice(c.id)}>
            {c.label}
          </Chip>
        ))}
      </ChipGroup>
      {choice === 'at_time' && (
        <input aria-label="Time" type="time" className={s.time} value={time} onChange={(e) => setTime(e.target.value)} />
      )}
      <p className={s.note}>From today. It only moves it on Today; what counts doesn&apos;t change.</p>
      {problem && <p className={s.problem} role="alert">{problem}</p>}
      <Button block onClick={() => void save()} disabled={busy || (choice === 'at_time' && !time)}>
        {busy ? 'Saving…' : 'Save'}
      </Button>
    </Sheet>
  );
}
