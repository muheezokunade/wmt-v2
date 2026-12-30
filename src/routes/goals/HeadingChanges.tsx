import { change, NEXT_MONTH, snapshotOf, type Snapshot } from '../../lib/simulator/change';
import type { Projection } from '../../lib/simulator/projection';
import sim from './Simulator.module.css';

/**
 * GOAL-SIM 3: "Where you're heading" in the month review: each goal's number at the start of the month, its number now, and one
 * line of why. Only on the member's own screen. The same look whether it went up or down, and nothing to do about it.
 */
export function HeadingChanges({ lines, snapshots }: { lines: readonly Projection[]; snapshots: readonly Snapshot[] }) {
  const rows = lines.flatMap((p) => {
    const now = snapshotOf(p);
    if (!now) return [];
    const daily = p.counts.every((c) => c.schedule.kind === 'daily');
    return [{ id: now.goal, title: p.goal!.title, words: change(snapshots.find((s) => s.goal === now.goal), now, daily) }];
  });
  if (!rows.length) return null;
  return (
    <section className={sim.heading} aria-labelledby="heading-to">
      <h2 id="heading-to" className={sim.headingTitle}>Where you’re heading</h2>
      {rows.some((r) => r.words) ? (
        <ul className={sim.headingList}>
          {rows.map((r) => (
            <li key={r.id}>
              <h3>{r.title}</h3>
              {r.words ? (
                <>
                  <p>{r.words.then}</p>
                  <p><strong>{r.words.now}</strong></p>
                  <p className={sim.simNote}>{r.words.why}</p>
                </>
              ) : <p className={sim.simNote}>{NEXT_MONTH}</p>}
            </li>
          ))}
        </ul>
      ) : <p className={sim.simNote}>{NEXT_MONTH}</p>}
    </section>
  );
}
