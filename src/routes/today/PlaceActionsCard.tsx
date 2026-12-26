import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Chip } from '../../components/ui/Chip';
import { Sheet } from '../../components/ui/Sheet';
import { TIME_CHIPS } from '../../lib/actionTime';
import type { Anchor } from '../../lib/goals';
import s from './PlaceActionsCard.module.css';

// "Any time" (where every moved action starts) first.
const CARD_CHIPS = [...TIME_CHIPS.filter((c) => c.id === 'any_time'), ...TIME_CHIPS.filter((c) => c.id !== 'any_time')];

/**
 * PLACE-ACTIONS: the one-time "8 actions have no time yet" row, and its sheet (M-30). Moved members' actions all came across as "Any time", so
 * Today put them in one block. She picks a time for each (no guessing from names; "Any time" stays a choice) and
 * saves once. "Not now" hides it for today; it's gone after saving or a second "Not now".
 */
export function PlaceActionsCard({ actions, onSave, onNotNow }: {
  actions: Array<{ id: string; title: string }>;
  onSave: (choices: Array<{ id: string; anchor: Anchor }>) => Promise<void>;
  onNotNow: () => void;
}) {
  const [choice, setChoice] = useState<Record<string, Anchor>>({});
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await onSave(actions.map((a) => ({ id: a.id, anchor: choice[a.id] ?? 'any_time' })));
    } catch {
      setProblem("Couldn't save them all. Try again.");
      setBusy(false);
    }
  }

  return (
    <section className={s.card} aria-label="Actions with no time yet">
      <p className={s.count}>{actions.length} actions have no time yet.</p>
      <div className={s.actions}>
        <Button variant="secondary" onClick={() => setOpen(true)}>Set times</Button>
        <Button variant="soft" onClick={onNotNow}>Not now</Button>
      </div>
      {open && (
        <Sheet title="When do you do these?" onClose={() => { if (!busy) setOpen(false); }} closeLabel="Cancel">
          <p className={s.text}>Pick a time for each so Today shows them in order. Your score doesn&apos;t change.</p>
          <ul className={s.list}>
            {actions.map((a) => (
              <li key={a.id} className={s.item}>
                <span className={s.name} id={`place-${a.id}`}>{a.title}</span>
                <div className={s.chips} role="radiogroup" aria-labelledby={`place-${a.id}`}>
                  {CARD_CHIPS.map((c) => (
                    <Chip key={c.id} mode="radio" selected={(choice[a.id] ?? 'any_time') === c.id}
                      onClick={() => setChoice((m) => ({ ...m, [a.id]: c.id }))}>
                      {c.label}
                    </Chip>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {/* In view however long the list is (Sheet.module.css). */}
          <div data-foot>
            {problem && <p className={s.problem} role="alert">{problem}</p>}
            <Button block onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
          </div>
        </Sheet>
      )}
    </section>
  );
}
