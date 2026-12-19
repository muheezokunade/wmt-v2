import { useState } from 'react';
import { Button, Chip } from '../../components/ui';
import { TIME_CHIPS } from '../../lib/actionTime';
import type { Anchor } from '../../lib/goals';
import s from './PlaceActionsCard.module.css';

// "Any time" (where every moved action starts) first, so what's chosen shows before the row scrolls sideways.
const CARD_CHIPS = [...TIME_CHIPS.filter((c) => c.id === 'any_time'), ...TIME_CHIPS.filter((c) => c.id !== 'any_time')];

/**
 * PLACE-ACTIONS: the one-time "Place your actions" card. Moved members' actions all came across as "Any time", so
 * Today put them in one block. She picks a time for each (no guessing from names; "Any time" stays a choice) and
 * saves once. "Not now" hides it for today; it's gone after saving or a second "Not now".
 */
export function PlaceActionsCard({ actions, onSave, onNotNow }: {
  actions: Array<{ id: string; title: string }>;
  onSave: (choices: Array<{ id: string; anchor: Anchor }>) => Promise<void>;
  onNotNow: () => void;
}) {
  const [choice, setChoice] = useState<Record<string, Anchor>>({});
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
    <section className={s.card} aria-labelledby="place-title">
      <h3 id="place-title" className={s.title}>Place your actions</h3>
      <p className={s.text}>When do you usually do each one? Today will sort them by your day. It doesn&apos;t change what counts.</p>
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
      {problem && <p className={s.problem} role="alert">{problem}</p>}
      <div className={s.actions}>
        <Button onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        <Button variant="soft" onClick={onNotNow} disabled={busy}>Not now</Button>
      </div>
    </section>
  );
}
