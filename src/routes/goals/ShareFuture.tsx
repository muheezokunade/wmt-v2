import { useMemo, useState } from 'react';
import { Button, Sheet } from '../../components/ui';
import { useShareCard } from '../../components/useShareCard';
import type { CardPerson } from '../../lib/cardCanvas';
import { futureCard, MOST_ON_CARD, shareables } from '../../lib/simulator/shareable';
import type { Projection } from '../../lib/simulator/projection';
import sim from './Simulator.module.css';

/**
 * GOAL-SIM 3: a card of where they're heading. They tick what goes on it, see the picture, and only then can they share it.
 * Faith, money and health start unticked. Nothing is sent or kept by the app.
 */
export function ShareFuture({ lines, today, worshipHidden, sample }: {
  lines: readonly Projection[];
  today: string;
  worshipHidden: boolean;
  /** A made-up person, on a preview page. */
  sample?: CardPerson;
}) {
  const list = useMemo(() => shareables(lines, worshipHidden), [lines, worshipHidden]);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const { share, sheet } = useShareCard(sample);
  if (!list.length) return null;
  const full = chosen.length >= MOST_ON_CARD;
  const card = futureCard(list.filter((l) => chosen.includes(l.key)), today);

  function start() {
    setChosen(list.filter((l) => l.ticked).slice(0, MOST_ON_CARD).map((l) => l.key));
    setOpen(true);
  }
  return (
    <>
      <Button variant="secondary" block onClick={start}>Share where I’m heading</Button>
      {open && (
        <Sheet title="What goes on your card" closeLabel="Not now" onClose={() => setOpen(false)}>
          <p className={sim.simLine}>Only what you tick is on it. You’ll see the card before you share it.</p>
          <div className={sim.picks}>
            {list.map((l) => (
              <label key={l.key} className={sim.pick}>
                <input type="checkbox" checked={chosen.includes(l.key)} disabled={full && !chosen.includes(l.key)}
                  onChange={(e) => setChosen(e.target.checked ? [...chosen, l.key] : chosen.filter((k) => k !== l.key))} />
                <span>{l.title}<small>{l.words}</small></span>
              </label>
            ))}
          </div>
          {list.length > MOST_ON_CARD && <p className={sim.simNote} style={{ marginBottom: 16 }}>Up to {MOST_ON_CARD} fit on a card.</p>}
          <Button block disabled={!card} onClick={() => { if (card) { setOpen(false); share(card); } }}>Make my card</Button>
        </Sheet>
      )}
      {sheet}
    </>
  );
}
